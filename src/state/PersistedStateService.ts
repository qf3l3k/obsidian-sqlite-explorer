import type { DatabaseViewState } from "../settings";

export class PersistedStateService {
  constructor(private readonly databaseViewState: Record<string, DatabaseViewState>) {}

  getLastSelectedTable(databasePath: string): string | null {
    return this.databaseViewState[databasePath]?.lastSelectedTable ?? null;
  }

  setLastSelectedTable(databasePath: string, tableName: string | null): void {
    if (!tableName) {
      delete this.databaseViewState[databasePath];
      return;
    }

    this.databaseViewState[databasePath] = {
      ...(this.databaseViewState[databasePath] ?? {}),
      lastSelectedTable: tableName
    };
  }
}
