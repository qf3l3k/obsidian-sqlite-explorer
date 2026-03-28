import path from "node:path";
import { FileSystemAdapter, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE, SUPPORTED_EXTENSION_SET, SUPPORTED_EXTENSIONS } from "./constants";
import { DEFAULT_SETTINGS, type SqlitePluginSettings } from "./settings";
import { type SqliteDatabaseSession, SqliteService } from "./sqlite/SqliteService";
import { SqliteSettingTab } from "./ui/SqliteSettingTab";
import { SqliteDatabaseView } from "./ui/SqliteDatabaseView";

export default class SqlitePlugin extends Plugin {
  settings: SqlitePluginSettings = DEFAULT_SETTINGS;
  private sqliteService!: SqliteService;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.sqliteService = new SqliteService(this.app.vault, this.getPluginDir());
    this.registerView(
      SQLITE_DATABASE_VIEW_TYPE,
      (leaf) => new SqliteDatabaseView(leaf, this)
    );
    this.registerExtensions([...SUPPORTED_EXTENSIONS], SQLITE_DATABASE_VIEW_TYPE);

    this.addSettingTab(new SqliteSettingTab(this.app, this));

    this.addCommand({
      id: "open-current-sqlite-file",
      name: "Open current SQLite file in database browser",
      callback: async () => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.isSupportedDatabaseFile(file)) {
          throw new Error("Open a supported .sqlite, .sqlite3, or .db file first.");
        }

        await this.openDatabaseFile(file);
      }
    });
  }

  async onunload(): Promise<void> {
    await this.app.workspace.detachLeavesOfType(SQLITE_DATABASE_VIEW_TYPE);
  }

  async loadSettings(): Promise<void> {
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(await this.loadData())
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  isSupportedDatabaseExtension(extension: string): boolean {
    return SUPPORTED_EXTENSION_SET.has(extension.toLowerCase());
  }

  isSupportedDatabaseFile(file: TFile): boolean {
    return this.isSupportedDatabaseExtension(file.extension);
  }

  async openSessionForFile(file: TFile): Promise<SqliteDatabaseSession> {
    return await this.sqliteService.openDatabaseFile(file);
  }

  async openDatabaseFile(file: TFile, leaf?: WorkspaceLeaf): Promise<void> {
    let targetLeaf: WorkspaceLeaf | null = leaf ?? this.app.workspace.getMostRecentLeaf();

    if (!targetLeaf) {
      targetLeaf = this.app.workspace.getLeaf(true);
    }

    if (!targetLeaf) {
      throw new Error("Could not create a workspace leaf for the SQLite database browser.");
    }

    await targetLeaf.setViewState({
      type: SQLITE_DATABASE_VIEW_TYPE,
      active: true,
      state: {
        file: file.path
      }
    });
    await this.app.workspace.revealLeaf(targetLeaf);
    new Notice(`Opened ${file.path} in the SQLite database browser.`);
  }

  private getPluginDir(): string {
    const adapter = this.app.vault.adapter;

    if (!(adapter instanceof FileSystemAdapter)) {
      throw new Error("This proof of concept requires the desktop file system adapter.");
    }

    if (this.manifest.dir) {
      return path.join(adapter.getBasePath(), this.manifest.dir);
    }

    return path.join(adapter.getBasePath(), this.app.vault.configDir, "plugins", this.manifest.id);
  }
}

export type { SqlitePlugin };
