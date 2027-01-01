import { FuzzySuggestModal } from "obsidian";
import type { SqlitePlugin } from "../main";
import { toExternalPath } from "../sqlite/externalPath";
import type { ExternalDatabaseEntry } from "../state/ExternalDatabaseStore";

/** Lets the user choose an external database to open. */
export class ExternalDatabaseSuggestModal extends FuzzySuggestModal<ExternalDatabaseEntry> {
  constructor(private readonly plugin: SqlitePlugin) {
    super(plugin.app);
    this.setPlaceholder("Open an external database...");
    this.emptyStateText = "No external databases. Add one in the settings of SQLite Explorer.";
  }

  override getItems(): ExternalDatabaseEntry[] {
    return this.plugin.externalDatabases.list();
  }

  override getItemText({ name }: ExternalDatabaseEntry): string {
    return name;
  }

  override onChooseItem({ name }: ExternalDatabaseEntry): void {
    void this.plugin.openDatabase(toExternalPath(name));
  }
}
