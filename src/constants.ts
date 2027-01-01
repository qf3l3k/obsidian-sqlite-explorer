export const SQLITE_DATABASE_VIEW_TYPE = "sqlite-database-view";
export const EXTERNAL_DATABASE_VIEW_TYPE = "sqlite-external-database-view";

export const SUPPORTED_EXTENSIONS = ["sqlite", "sqlite3", "db"] as const;

export const SUPPORTED_EXTENSION_SET = new Set<string>(SUPPORTED_EXTENSIONS);
