import type { SavedQuery } from "./state/SavedQueryStore";

export interface SqlitePluginSettings {
  previewLimit: number;
  maxQueryResultRows: number;
}

export const DEFAULT_SETTINGS: SqlitePluginSettings = {
  previewLimit: 100,
  maxQueryResultRows: 500
};

export interface DatabaseViewState {
  lastSelectedTable?: string;
}

export interface SqlitePluginData {
  settings: SqlitePluginSettings;
  databaseViewState: Record<string, DatabaseViewState>;
  savedQueries: SavedQuery[];
}
