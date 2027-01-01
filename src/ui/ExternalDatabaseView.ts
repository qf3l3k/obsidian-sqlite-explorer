import { ItemView, type ViewStateResult, type WorkspaceLeaf } from "obsidian";
import { EXTERNAL_DATABASE_VIEW_TYPE } from "../constants";
import type { SqlitePlugin } from "../main";
import { toExternalPath } from "../sqlite/externalPath";
import { DatabaseBrowser } from "./DatabaseBrowser";

/** Shows a database outside the vault. */
export class ExternalDatabaseView extends ItemView {
  readonly browser: DatabaseBrowser;
  /** Name of the external database. */
  databaseName = "";

  constructor(leaf: WorkspaceLeaf, plugin: SqlitePlugin) {
    super(leaf);
    this.navigation = true;
    this.containerEl.addClass("sqlite-view");
    this.browser = new DatabaseBrowser(plugin, this.contentEl);
  }

  override getViewType(): string {
    return EXTERNAL_DATABASE_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return this.databaseName || "External database";
  }

  override getIcon(): string {
    return "database";
  }

  override getState(): Record<string, unknown> {
    return { ...super.getState(), database: this.databaseName };
  }

  override async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    const name = (state as { database?: unknown } | null)?.database;
    if (typeof name !== "string" || !name) return;
    this.databaseName = name;
    // Obsidian fills in the title bar when it creates the view, before the name is known.
    this.containerEl.querySelector(".view-header-title")?.setText(name);
    await this.browser.open(toExternalPath(name));
  }

  override onClose(): Promise<void> {
    this.browser.close();
    return Promise.resolve();
  }
}
