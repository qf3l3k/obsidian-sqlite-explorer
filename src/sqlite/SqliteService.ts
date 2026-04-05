import path from "node:path";
import { promises as fs } from "node:fs";
import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import wasmAssetPath from "sql.js/dist/sql-wasm.wasm";
import { FileSystemAdapter, TFile, normalizePath, Vault } from "obsidian";
import { DEFAULT_LIMIT, SUPPORTED_EXTENSION_SET } from "../constants";
import { validateReadOnlySql } from "./sqlValidation";

export interface TablePreview {
  tableName: string;
  columns: string[];
  rows: unknown[][];
  sql: string;
  truncated: boolean;
}

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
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

    return result.map((value) => String(value));
  }

  previewTable(tableName: string, limit = DEFAULT_LIMIT): TablePreview {
    this.assertDatabaseOpen();

    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_LIMIT;
    // Fetch one extra row to detect truncation without loading the full table.
    const sql = `SELECT * FROM ${this.quoteIdentifier(tableName)} LIMIT ${safeLimit + 1}`;
    const result = this.database.exec(sql)[0];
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
    this.assertDatabaseOpen();

    const sql = `PRAGMA table_info(${this.quoteIdentifier(tableName)})`;

    try {
      const result = this.database.exec(sql)[0];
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
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  runReadOnlyQuery(sql: string, maxRows = Number.POSITIVE_INFINITY): QueryResult {
    this.assertDatabaseOpen();

    const { normalizedSql } = validateReadOnlySql(sql);
    const safeMaxRows = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : Number.POSITIVE_INFINITY;

    // Inject LIMIT safeMaxRows+1 when the query has no existing LIMIT and a
    // finite cap is configured. Fetching one extra row tells us whether more
    // rows exist without loading the entire result set into memory.
    const hasExistingLimit = /\blimit\b/i.test(normalizedSql);
    const shouldInjectLimit = !hasExistingLimit && Number.isFinite(safeMaxRows);
    const execSql = shouldInjectLimit ? `${normalizedSql} LIMIT ${safeMaxRows + 1}` : normalizedSql;

    const result = this.database.exec(execSql)[0];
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

  private execSingleColumn(sql: string): unknown[] {
    this.assertDatabaseOpen();

    const result = this.database.exec(sql)[0];
    return result?.values.map(([value]) => value) ?? [];
  }

  private quoteIdentifier(identifier: string): string {
    return `"${identifier.replaceAll("\"", "\"\"")}"`;
  }

  private mapSchemaRow(columnNames: string[], row: unknown[]): TableSchemaColumn {
    const getValue = (name: string): unknown => {
      const index = columnNames.indexOf(name);
      return index >= 0 ? row[index] : null;
    };

    return {
      name: String(getValue("name") ?? ""),
      type: String(getValue("type") ?? ""),
      primaryKey: Number(getValue("pk") ?? 0) > 0,
      notNull: Number(getValue("notnull") ?? 0) === 1,
      defaultValue: getValue("dflt_value") == null ? null : String(getValue("dflt_value"))
    };
  }

  private assertDatabaseOpen(): asserts this is this & { database: Database } {
    if (!this.database) {
      throw new Error("No SQLite database is open.");
    }
  }
}

export class SqliteService {
  private sqlJsPromise: Promise<SqlJsStatic> | null = null;

  constructor(private readonly vault: Vault, private readonly pluginDir: string) {}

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
      const resolvedWasmPath = path.resolve(this.pluginDir, wasmAssetPath);
      const wasmBinary = await fs.readFile(resolvedWasmPath);
      this.sqlJsPromise = initSqlJs({
        wasmBinary
      });
    }

    return this.sqlJsPromise;
  }

  private resolveVaultPath(vaultRelativePath: string): string {
    const adapter = this.vault.adapter;

    if (!(adapter instanceof FileSystemAdapter)) {
      throw new Error("This proof of concept requires the desktop file system adapter.");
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
