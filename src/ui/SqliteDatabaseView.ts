import { FileView, type TFile, type WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE } from "../constants";
import type { SqlitePlugin } from "../main";
import { DatabaseBrowser } from "./DatabaseBrowser";

/** Shows a database file of the vault. */
export class SqliteDatabaseView extends FileView {
  readonly browser: DatabaseBrowser;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: SqlitePlugin) {
    super(leaf);
    this.containerEl.addClass("sqlite-view");
    this.browser = new DatabaseBrowser(plugin, this.contentEl);
  }

  override getViewType(): string {
    return SQLITE_DATABASE_VIEW_TYPE;
  }

  override getDisplayText(): string {
    return this.file?.name ?? "Database";
  }

  override getIcon(): string {
    return "database";
  }

  override canAcceptExtension(extension: string): boolean {
    return this.plugin.isSupportedDatabaseExtension(extension);
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.file = file;
    await this.browser.open(file.path);
  }

  override onUnloadFile(): Promise<void> {
    this.browser.close();
    return Promise.resolve();
  }

  override async onRename(file: TFile): Promise<void> {
    this.file = file;
    await this.browser.move(file.path);
  }
}
