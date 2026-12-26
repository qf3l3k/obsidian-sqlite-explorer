import path from "node:path";
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from "sql.js";
import wasmBinary from "sql.js/dist/sql-wasm.wasm";
import { FileSystemAdapter, TFile, normalizePath, Vault } from "obsidian";
import { DEFAULT_LIMIT, SUPPORTED_EXTENSION_SET } from "../constants";
import { readDatabaseImage } from "./databaseFile";
import { validateReadOnlySql } from "./sqlValidation";

export type SqlParameterValue = string | number | null;

/** Values for `:name` parameters, keyed by lowercase name. */
export type SqlParameters = Map<string, SqlParameterValue>;

export interface DatabaseObject {
  name: string;
  type: "table" | "view";
}

export interface TablePreview {
  tableName: string;
  columns: string[];
  rows: SqlValue[][];
  sql: string;
  truncated: boolean;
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

export class SqliteDatabaseSession {
  private database: Database | null;

  constructor(
    private readonly sqlJs: SqlJsStatic,
    private readonly absolutePath: string,
    readonly vaultPath: string,
    readonly displayName: string,
    initialBytes: Uint8Array
  ) {
    this.database = this.openReadOnly(initialBytes);
  }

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

  previewTable(tableName: string, limit = DEFAULT_LIMIT): TablePreview {
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
    const selectSql = `SELECT * FROM ${this.quoteIdentifier(tableName)}`;

    return {
      tableName,
      ...this.readRows(selectSql, safeLimit),
      sql: `${selectSql} LIMIT ${safeLimit}`
    };
  }

  inspectTableSchema(tableName: string): TableSchema {
    const database = this.getDatabase();

    const sql = `PRAGMA table_info(${this.quoteIdentifier(tableName)})`;

    try {
      const result = database.exec(sql)[0];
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

    return { ...this.readRows(normalizedSql, safeMaxRows, bindings), sql: normalizedSql };
  }

  async refresh(): Promise<void> {
    // Read first, so that a failed read leaves the current session usable.
    const bytes = await readDatabaseImage(this.absolutePath);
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
  private readRows(
    sql: string,
    maxRows = Number.POSITIVE_INFINITY,
    bindings: Record<string, SqlParameterValue> = {}
  ): Pick<QueryResult, "columns" | "rows" | "truncated"> {
    const statement = this.getDatabase().prepare(sql);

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

  private getDatabase(): Database {
    if (!this.database) {
      throw new Error("No database is open.");
    }

    return this.database;
  }
}

export class SqliteService {
  private sqlJsPromise: Promise<SqlJsStatic> | null = null;

  constructor(private readonly vault: Vault) {}

  async openDatabaseFile(file: TFile): Promise<SqliteDatabaseSession> {
    return await this.openDatabasePath(file.path, file.name);
  }

  async openDatabasePath(vaultPath: string, displayName?: string): Promise<SqliteDatabaseSession> {
    this.ensureSupportedExtension(vaultPath);

    const normalizedPath = normalizePath(vaultPath);
    const absolutePath = this.resolveVaultPath(normalizedPath);
    const bytes = await readDatabaseImage(absolutePath);
    const sqlJs = await this.getSqlJs();

    return new SqliteDatabaseSession(
      sqlJs,
      absolutePath,
      normalizedPath,
      displayName ?? path.basename(normalizedPath),
      bytes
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

  private resolveVaultPath(vaultRelativePath: string): string {
    const adapter = this.vault.adapter;

    if (!(adapter instanceof FileSystemAdapter)) {
      throw new Error("This plugin requires the desktop file system adapter.");
    }

    const basePath = adapter.getBasePath();
    const resolvedPath = path.resolve(basePath, vaultRelativePath);
    const relativePath = path.relative(basePath, resolvedPath);

    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      throw new Error("Database path must stay inside the vault.");
    }

    return resolvedPath;
  }

  private ensureSupportedExtension(vaultRelativePath: string): void {
    const extension = vaultRelativePath.split(".").pop()?.toLowerCase();

    if (!extension || !SUPPORTED_EXTENSION_SET.has(extension)) {
      throw new Error("Unsupported database extension. Use .sqlite, .sqlite3, or .db");
    }
  }
}
