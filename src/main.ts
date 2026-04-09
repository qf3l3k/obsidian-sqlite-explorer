import path from "node:path";
import { FileSystemAdapter, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE, SUPPORTED_EXTENSION_SET, SUPPORTED_EXTENSIONS } from "./constants";
import { DEFAULT_SETTINGS, type SqlitePluginData, type SqlitePluginSettings } from "./settings";
import { type SqliteDatabaseSession, SqliteService } from "./sqlite/SqliteService";
import { SessionRegistry } from "./sqlite/SessionRegistry";
import { SqliteQueryBlockRenderer } from "./blocks/SqliteQueryBlockRenderer";
import { PersistedStateService } from "./state/PersistedStateService";
import { SqliteSettingTab } from "./ui/SqliteSettingTab";
import { SqliteDatabaseView } from "./ui/SqliteDatabaseView";

export default class SqlitePlugin extends Plugin {
  settings: SqlitePluginSettings = DEFAULT_SETTINGS;
  sessionRegistry!: SessionRegistry;
  private sqliteService!: SqliteService;
  private stateService!: PersistedStateService;
  private pluginData: SqlitePluginData = {
    settings: DEFAULT_SETTINGS,
    databaseViewState: {}
  };

  async onload(): Promise<void> {
    await this.loadSettings();

    this.sqliteService = new SqliteService(this.app.vault, this.getPluginDir());
    this.sessionRegistry = new SessionRegistry(this.sqliteService);
    this.registerView(
      SQLITE_DATABASE_VIEW_TYPE,
      (leaf) => new SqliteDatabaseView(leaf, this)
    );
    this.registerExtensions([...SUPPORTED_EXTENSIONS], SQLITE_DATABASE_VIEW_TYPE);

    this.addSettingTab(new SqliteSettingTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor("sqlite-query", (source, el, ctx) => {
      const child = new SqliteQueryBlockRenderer(el, this, source, ctx);
      ctx.addChild(child);
    });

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
    this.sessionRegistry.closeAll();
    await this.app.workspace.detachLeavesOfType(SQLITE_DATABASE_VIEW_TYPE);
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<SqlitePluginData> | null;
    this.pluginData = {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(loaded?.settings ?? loaded ?? {})
      },
      databaseViewState: loaded?.databaseViewState ?? {}
    };
    this.settings = this.pluginData.settings;
    this.stateService = new PersistedStateService(this.pluginData.databaseViewState);
  }

  async saveSettings(): Promise<void> {
    this.pluginData.settings = this.settings;
    await this.saveData(this.pluginData);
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

  getLastSelectedTable(databasePath: string): string | null {
    return this.stateService.getLastSelectedTable(databasePath);
  }

  async setLastSelectedTable(databasePath: string, tableName: string | null): Promise<void> {
    this.stateService.setLastSelectedTable(databasePath, tableName);
    await this.saveSettings();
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
