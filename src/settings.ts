import type { ExternalDatabaseEntry } from "./state/ExternalDatabaseStore";
import type { SavedQuery } from "./state/SavedQueryStore";

export interface SqlitePluginSettings {
  previewLimit: number;
  maxQueryResultRows: number;
  /** Seconds a query on an external database may take. */
  externalTimeLimit: number;
}

export const DEFAULT_SETTINGS: SqlitePluginSettings = {
  previewLimit: 100,
  maxQueryResultRows: 500,
  externalTimeLimit: 10
};

export interface DatabaseViewState {
  lastSelectedTable?: string;
}

export interface SqlitePluginData {
  settings: SqlitePluginSettings;
  databaseViewState: Record<string, DatabaseViewState>;
  savedQueries: SavedQuery[];
  externalDatabases: ExternalDatabaseEntry[];
}
