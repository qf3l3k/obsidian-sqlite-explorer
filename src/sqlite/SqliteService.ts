import path from "node:path";
import { promises as fs } from "node:fs";
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from "sql.js";
import wasmBinary from "sql.js/dist/sql-wasm.wasm";
import { FileSystemAdapter, TFile, normalizePath, Vault } from "obsidian";
import { DEFAULT_LIMIT, SUPPORTED_EXTENSION_SET } from "../constants";
import { validateReadOnlySql } from "./sqlValidation";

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

export class SqliteDatabaseSession {
  private database: Database | null;

  constructor(
    private readonly sqlJs: SqlJsStatic,
    private readonly absolutePath: string,
    readonly vaultPath: string,
    readonly displayName: string,
    initialBytes: Uint8Array
  ) {
    this.database = new this.sqlJs.Database(initialBytes);
  }

  listUserTables(): string[] {
    const result = this.execSingleColumn(
      `SELECT name
       FROM sqlite_master
       WHERE type = 'table'
         AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    );

    return result.flatMap((value) => (typeof value === "string" ? [value] : []));
  }

  previewTable(tableName: string, limit = DEFAULT_LIMIT): TablePreview {
    const database = this.getDatabase();

    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
    // Fetch one extra row to detect truncation without loading the full table.
    const sql = `SELECT * FROM ${this.quoteIdentifier(tableName)} LIMIT ${safeLimit + 1}`;
    const result = database.exec(sql)[0];
    const allRows = result?.values ?? [];
    const truncated = allRows.length > safeLimit;

    return {
      tableName,
      columns: result?.columns ?? [],
      rows: truncated ? allRows.slice(0, safeLimit) : allRows,
      sql: `SELECT * FROM ${this.quoteIdentifier(tableName)} LIMIT ${safeLimit}`,
      truncated,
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

  runReadOnlyQuery(sql: string, maxRows = Number.POSITIVE_INFINITY): QueryResult {
    const database = this.getDatabase();

    const { normalizedSql } = validateReadOnlySql(sql);
    const safeMaxRows = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : Number.POSITIVE_INFINITY;

    // Inject LIMIT safeMaxRows+1 when the query has no existing LIMIT and a
    // finite cap is configured. Fetching one extra row tells us whether more
    // rows exist without loading the entire result set into memory.
    const hasExistingLimit = /\blimit\b/i.test(normalizedSql);
    const shouldInjectLimit = !hasExistingLimit && Number.isFinite(safeMaxRows);
    const execSql = shouldInjectLimit ? `${normalizedSql} LIMIT ${safeMaxRows + 1}` : normalizedSql;

    const result = database.exec(execSql)[0];
    const allRows = result?.values ?? [];
    const truncated = allRows.length > safeMaxRows;

    return {
      columns: result?.columns ?? [],
      rows: truncated ? allRows.slice(0, safeMaxRows) : allRows,
      sql: normalizedSql,
      truncated,
    };
  }

  async refresh(): Promise<void> {
    this.close();
    const bytes = await fs.readFile(this.absolutePath);
    this.database = new this.sqlJs.Database(bytes);
  }

  close(): void {
    this.database?.close();
    this.database = null;
  }

  private execSingleColumn(sql: string): SqlValue[] {
    const database = this.getDatabase();

    const result = database.exec(sql)[0];
    return result?.values.map(([value]) => value) ?? [];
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
      throw new Error("No SQLite database is open.");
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
    const bytes = await fs.readFile(absolutePath);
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
