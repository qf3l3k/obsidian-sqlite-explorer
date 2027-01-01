import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from "sql.js";
import wasmBinary from "sql.js/dist/sql-wasm.wasm";
import { normalizePath, type DataAdapter, type Vault } from "obsidian";
import { SUPPORTED_EXTENSION_SET } from "../constants";
import { readDatabaseImage } from "./databaseFile";
import { ExternalDatabaseReader, QueryTimeoutError, type ExternalDatabaseFile } from "./ExternalDatabaseReader";
import { getExternalName } from "./externalPath";
import { validateReadOnlySql } from "./sqlValidation";

export type SqlParameterValue = string | number | null;

/** Values for `:name` parameters, keyed by lowercase name. */
export type SqlParameters = Map<string, SqlParameterValue>;

export interface DatabaseObject {
  name: string;
  type: "table" | "view";
}

export interface SortOrder {
  column: string;
  direction: "asc" | "desc";
}

export interface TablePageOptions {
  /** Rows to read. Leave out to read all of them. */
  limit?: number;
  /** Rows to skip. */
  offset?: number;
  sort?: SortOrder | null;
  /** Only reads rows containing this text in any column. */
  search?: string;
}

export interface QueryResult {
  columns: string[];
  rows: SqlValue[][];
  sql: string;
  truncated: boolean;
}

export interface TableSchemaColumn {
  name: string;
  type: string;
  primaryKey: boolean;
  notNull: boolean;
  defaultValue: string | null;
}

export interface TableSchema {
  tableName: string;
  columns: TableSchemaColumn[];
  sql: string;
  error?: string;
}

// Integers are read as BigInt to keep every digit. Those a number can hold
// exactly are converted back, so only very large ones stay BigInt.
function simplifyInteger(value: SqlValue): SqlValue {
  if (typeof value !== "bigint") return value;
  const asNumber = Number(value);
  return Number.isSafeInteger(asNumber) ? asNumber : value;
}

// Keeps counting the rows of a huge external table from delaying its first page.
const COUNT_TIME_LIMIT_MS = 1000;

/** Gives access to an open database, however its file is read. */
export interface DatabaseReader {
  /**
   * Runs an action that only reads. It may run more than once.
   *
   * @param timeLimitMs - Stops earlier than usual, if this kind of database has a time limit
   */
  read<T>(action: (database: Database) => T, timeLimitMs?: number): T;
  refresh(): Promise<void>;
  close(): void;
}

/** Reads a copy of a vault database that is completely in memory. */
class VaultDatabaseReader implements DatabaseReader {
  private database: Database | null;

  constructor(
    private readonly sqlJs: SqlJsStatic,
    private readonly adapter: DataAdapter,
    private readonly vaultPath: string,
    initialBytes: Uint8Array
  ) {
    this.database = this.openReadOnly(initialBytes);
  }

  read<T>(action: (database: Database) => T): T {
    if (!this.database) throw new Error("No database is open.");
    return action(this.database);
  }

  async refresh(): Promise<void> {
    // Read first, so that a failed read leaves the current session usable.
    const bytes = await readDatabaseImage(this.adapter, this.vaultPath);
    this.close();
    this.database = this.openReadOnly(bytes);
  }

  close(): void {
    this.database?.close();
    this.database = null;
  }

  private openReadOnly(bytes: Uint8Array): Database {
    const database = new this.sqlJs.Database(bytes);
    database.exec("PRAGMA query_only = ON");
    return database;
  }
}

export class SqliteDatabaseSession {
  constructor(private readonly reader: DatabaseReader) {}

  /** Lists user tables, followed by views, each sorted by name. */
  listTablesAndViews(): DatabaseObject[] {
    const { rows } = this.readRows(
      `SELECT name, type
       FROM sqlite_master
       WHERE type IN ('table', 'view')
         AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
       ORDER BY type, name`
    );

    return rows.map(([name, type]) => ({
      name: `${name as string}`,
      type: type === "view" ? "view" : "table"
    }));
  }

  /**
   * Counts the rows of a table or view, or only those containing the search text.
   *
   * @returns The number of rows, or null if counting them takes too long
   */
  countRows(tableName: string, search = ""): number | null {
    const sql = `SELECT COUNT(*) FROM ${this.quoteIdentifier(tableName)}${this.buildSearchClause(tableName, search)}`;
    try {
      return Number(this.readRows(sql, { timeLimitMs: COUNT_TIME_LIMIT_MS }).rows[0][0]);
    } catch (error) {
      if (error instanceof QueryTimeoutError) return null;
      throw error;
    }
  }

  /** Reads part of a table or view. Sorting applies to the whole table, not only to that part. */
  readTable(tableName: string, { limit, offset = 0, sort, search = "" }: TablePageOptions = {}): QueryResult {
    const sql = [
      `SELECT * FROM ${this.quoteIdentifier(tableName)}${this.buildSearchClause(tableName, search)}`,
      sort ? `ORDER BY ${this.buildSortTerms(tableName, sort)}` : "",
      limit === undefined ? "" : `LIMIT ${Math.max(1, Math.floor(limit))}`,
      limit !== undefined && offset > 0 ? `OFFSET ${Math.floor(offset)}` : ""
    ].filter(Boolean).join(" ");

    return { ...this.readRows(sql), sql };
  }

  inspectTableSchema(tableName: string): TableSchema {
    const sql = `PRAGMA table_info(${this.quoteIdentifier(tableName)})`;

    try {
      const result = this.reader.read((database) => database.exec(sql))[0];
      if (!result) {
        return {
          tableName,
          columns: [],
          sql
        };
      }

      const columns = result.values.map((row) => this.mapSchemaRow(result.columns, row));
      return {
        tableName,
        columns,
        sql
      };
    } catch (error) {
      return {
        tableName,
        columns: [],
        sql,
        error: error instanceof Error ? error.message : "Unknown schema inspection error."
      };
    }
  }

  /**
   * Runs a single SELECT statement.
   *
   * @param sql - The query, which may contain `:name` parameters
   * @param maxRows - Reading stops after this many rows
   * @param parameters - Parameter values. Leave out where parameters are not supported
   * @throws {Error} If the SQL is not allowed or a parameter has no value
   */
  runReadOnlyQuery(sql: string, maxRows = Number.POSITIVE_INFINITY, parameters?: SqlParameters): QueryResult {
    const { normalizedSql, parameterNames } = validateReadOnlySql(sql);
    const safeMaxRows = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : Number.POSITIVE_INFINITY;

    const bindings = this.resolveBindings(parameterNames, parameters);

    return { ...this.readRows(normalizedSql, { maxRows: safeMaxRows, bindings }), sql: normalizedSql };
  }

  async refresh(): Promise<void> {
    await this.reader.refresh();
  }

  close(): void {
    this.reader.close();
  }

  // SQLite treats parameters without a value as NULL, which would silently
  // return wrong results, so missing ones are reported instead.
  private resolveBindings(names: string[], parameters?: SqlParameters): Record<string, SqlParameterValue> {
    const bindings: Record<string, SqlParameterValue> = {};
    for (const name of names) {
      if (!parameters) {
        throw new Error(`:${name} has no value here. Parameters only work in sqlite-query blocks.`);
      }

      const value = parameters.get(name.toLowerCase());
      if (value === undefined) {
        throw new Error(`No value for :${name}. Add a "${name}" property to this note.`);
      }
      bindings[`:${name}`] = value;
    }
    return bindings;
  }

  // Steps through the statement instead of adding a LIMIT to the SQL, so the
  // cap holds for any query and columns are known even without rows.
  private readRows(sql: string, { maxRows = Number.POSITIVE_INFINITY, bindings = {}, timeLimitMs }: {
    maxRows?: number;
    bindings?: Record<string, SqlParameterValue>;
    timeLimitMs?: number;
  } = {}): Pick<QueryResult, "columns" | "rows" | "truncated"> {
    return this.reader.read((database) => {
      const statement = database.prepare(sql);

      try {
        statement.bind(bindings);
        const columns = statement.getColumnNames();
        const rows: SqlValue[][] = [];
        while (statement.step()) {
          if (rows.length >= maxRows) {
            return { columns, rows, truncated: true };
          }
          rows.push(statement.get(null, { useBigInt: true }).map(simplifyInteger));
        }
        return { columns, rows, truncated: false };
      } finally {
        statement.free();
      }
    }, timeLimitMs);
  }

  // The text is part of the SQL instead of a parameter, because the browser shows
  // the statement and it should also work when copied.
  private buildSearchClause(tableName: string, search: string): string {
    if (!search) return "";
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`.replace(/'/g, "''");
    const { columns } = this.readRows(`SELECT * FROM ${this.quoteIdentifier(tableName)} LIMIT 0`);
    const conditions = columns.map((column) => {
      const name = this.quoteIdentifier(column);
      return `(typeof(${name}) != 'blob' AND ${name} LIKE '${pattern}' ESCAPE '\\')`;
    });
    return ` WHERE (${conditions.join(" OR ")})`;
  }

  private buildSortTerms(tableName: string, { column, direction }: SortOrder): string {
    const name = this.quoteIdentifier(column);
    const terms = [`${name} IS NULL`, `${name} COLLATE NOCASE ${direction.toUpperCase()}`];

    // Rows with equal values need a fixed order, or they could show up on two pages.
    const keys = this.inspectTableSchema(tableName).columns.filter((entry) => entry.primaryKey);
    if (keys.length > 0) {
      terms.push(...keys.map((key) => this.quoteIdentifier(key.name)));
    } else if (this.listTablesAndViews().some(({ name: table, type }) => table === tableName && type === "table")) {
      terms.push("rowid");
    }
    return terms.join(", ");
  }

  private quoteIdentifier(identifier: string): string {
    return `"${identifier.replace(/"/g, "\"\"")}"`;
  }

  private mapSchemaRow(columnNames: string[], row: SqlValue[]): TableSchemaColumn {
    const getValue = (name: string): SqlValue => {
      const index = columnNames.indexOf(name);
      return index >= 0 ? row[index] : null;
    };
    const name = getValue("name");
    const type = getValue("type");
    const defaultValue = getValue("dflt_value");

    return {
      name: typeof name === "string" || typeof name === "number" ? `${name}` : "",
      type: typeof type === "string" || typeof type === "number" ? `${type}` : "",
      primaryKey: Number(getValue("pk") ?? 0) > 0,
      notNull: Number(getValue("notnull") ?? 0) === 1,
      defaultValue: typeof defaultValue === "string" || typeof defaultValue === "number" ? `${defaultValue}` : null
    };
  }
}

export class SqliteService {
  private sqlJsPromise: Promise<SqlJsStatic> | null = null;

  /**
   * @param vault - Vault with the databases that are opened by path
   * @param locateExternal - Finds the file of an external database, or throws an error saying why it cannot be used
   */
  constructor(
    private readonly vault: Vault,
    private readonly locateExternal: (name: string) => ExternalDatabaseFile
  ) {}

  /** Opens a database by its vault path, or by `external:<name>`. */
  async openDatabasePath(databasePath: string): Promise<SqliteDatabaseSession> {
    const externalName = getExternalName(databasePath);
    if (externalName !== null) {
      const file = this.locateExternal(externalName);
      return new SqliteDatabaseSession(new ExternalDatabaseReader(await this.getSqlJs(), file));
    }

    this.ensureSupportedExtension(databasePath);

    const normalizedPath = normalizePath(databasePath);
    this.ensureInsideVault(normalizedPath);
    const { adapter } = this.vault;
    const bytes = await readDatabaseImage(adapter, normalizedPath);
    return new SqliteDatabaseSession(
      new VaultDatabaseReader(await this.getSqlJs(), adapter, normalizedPath, bytes)
    );
  }

  private async getSqlJs(): Promise<SqlJsStatic> {
    if (!this.sqlJsPromise) {
      this.sqlJsPromise = initSqlJs({
        wasmBinary
      });
    }

    return this.sqlJsPromise;
  }

  private ensureInsideVault(vaultPath: string): void {
    if (vaultPath.split("/").includes("..")) {
      throw new Error("Database path must stay inside the vault.");
    }
  }

  private ensureSupportedExtension(vaultRelativePath: string): void {
    const extension = vaultRelativePath.split(".").pop()?.toLowerCase();

    if (!extension || !SUPPORTED_EXTENSION_SET.has(extension)) {
      throw new Error("Unsupported database extension. Use .sqlite, .sqlite3, or .db");
    }
  }
}
