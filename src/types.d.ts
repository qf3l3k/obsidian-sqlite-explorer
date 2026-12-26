declare module "*.wasm" {
  const wasmBinary: Uint8Array;
  export default wasmBinary;
}

declare module "sql.js" {
  export type SqlValue = string | number | bigint | Uint8Array | null;

  export interface QueryExecResult {
    columns: string[];
    values: SqlValue[][];
  }

  export interface Statement {
    bind(values: Record<string, SqlValue>): boolean;
    step(): boolean;
    get(params?: null, config?: { useBigInt?: boolean }): SqlValue[];
    getColumnNames(): string[];
    free(): boolean;
  }

  export interface Database {
    exec(sql: string): QueryExecResult[];
    prepare(sql: string): Statement;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }

  export interface InitSqlJsConfig {
    wasmBinary?: Uint8Array;
  }

  export default function initSqlJs(config?: InitSqlJsConfig): Promise<SqlJsStatic>;
}
