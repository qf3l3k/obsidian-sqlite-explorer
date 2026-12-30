import { Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE, SUPPORTED_EXTENSION_SET, SUPPORTED_EXTENSIONS } from "./constants";
import { DEFAULT_SETTINGS, type SqlitePluginData, type SqlitePluginSettings } from "./settings";
import { type SqliteDatabaseSession, SqliteService } from "./sqlite/SqliteService";
import { SessionRegistry } from "./sqlite/SessionRegistry";
import { SqliteQueryBlockRenderer } from "./blocks/SqliteQueryBlockRenderer";
import { PersistedStateService } from "./state/PersistedStateService";
import { readSavedQueries, SavedQueryStore, type SavedQuery } from "./state/SavedQueryStore";
import { SavedQueriesModal } from "./ui/SavedQueriesModal";
import { SqliteSettingTab } from "./ui/SqliteSettingTab";
import { SqliteDatabaseView } from "./ui/SqliteDatabaseView";

export default class SqlitePlugin extends Plugin {
  settings: SqlitePluginSettings = DEFAULT_SETTINGS;
  sessionRegistry!: SessionRegistry;
  savedQueries!: SavedQueryStore;
  private sqliteService!: SqliteService;
  private stateService!: PersistedStateService;
  private pluginData: SqlitePluginData = {
    settings: DEFAULT_SETTINGS,
    databaseViewState: {},
    savedQueries: []
  };

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.sqliteService = new SqliteService(this.app.vault);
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
      name: "Open current database file in database browser",
      checkCallback: (isChecking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !this.isSupportedDatabaseFile(file)) return false;

        if (!isChecking) void this.openDatabaseFile(file);
        return true;
      }
    });

    this.addCommand({
      id: "open-saved-query",
      name: "Open saved query",
      callback: () => {
        new SavedQueriesModal(this, { databasePath: this.getActiveDatabasePath() }).open();
      }
    });

    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      void this.savedQueries.movePath(oldPath, file.path);
    }));
  }

  override onunload(): void {
    this.sessionRegistry.closeAll();
  }

  // Without this, data synced from another device would be overwritten by the next save.
  override async onExternalSettingsChange(): Promise<void> {
    await this.loadSettings();
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<SqlitePluginData> | null;
    this.pluginData = {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(loaded?.settings ?? loaded ?? {})
      },
      databaseViewState: loaded?.databaseViewState ?? {},
      savedQueries: readSavedQueries(loaded?.savedQueries)
    };
    this.settings = this.pluginData.settings;
    this.stateService = new PersistedStateService(this.pluginData.databaseViewState);
    this.savedQueries = new SavedQueryStore(this.pluginData.savedQueries, () => this.saveSettings());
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
    return this.sqliteService.openDatabaseFile(file);
  }

  getLastSelectedTable(databasePath: string): string | null {
    return this.stateService.getLastSelectedTable(databasePath);
  }

  async setLastSelectedTable(databasePath: string, tableName: string | null): Promise<void> {
    this.stateService.setLastSelectedTable(databasePath, tableName);
    await this.saveSettings();
  }

  /** Opens the database of a saved query in the browser and runs the query. */
  async openSavedQuery({ name, databasePath, sql }: SavedQuery): Promise<void> {
    const file = this.app.vault.getFileByPath(databasePath);
    if (!file) {
      new Notice(`Database file not found: ${databasePath}`);
      return;
    }

    const { workspace } = this.app;
    const openLeaf = workspace.getLeavesOfType(SQLITE_DATABASE_VIEW_TYPE)
      .find((leaf) => leaf.getViewState().state?.file === databasePath);
    const leaf = openLeaf ?? workspace.getLeaf();
    if (!openLeaf) await this.showDatabase(file, leaf);
    await workspace.revealLeaf(leaf);

    if (leaf.view instanceof SqliteDatabaseView) await leaf.view.openQuery(sql, name);
  }

  private getActiveDatabasePath(): string | undefined {
    const file = this.app.workspace.getActiveFile();
    return file && this.isSupportedDatabaseFile(file) ? file.path : undefined;
  }

  private async showDatabase(file: TFile, leaf: WorkspaceLeaf): Promise<void> {
    await leaf.setViewState({
      type: SQLITE_DATABASE_VIEW_TYPE,
      active: true,
      state: {
        file: file.path
      }
    });
  }

  async openDatabaseFile(file: TFile, leaf?: WorkspaceLeaf): Promise<void> {
    let targetLeaf: WorkspaceLeaf | null = leaf ?? this.app.workspace.getMostRecentLeaf();

    if (!targetLeaf) {
      targetLeaf = this.app.workspace.getLeaf(true);
    }

    if (!targetLeaf) {
      throw new Error("Could not create a workspace leaf for the database browser.");
    }

    await this.showDatabase(file, targetLeaf);
    await this.app.workspace.revealLeaf(targetLeaf);
    new Notice(`Opened ${file.path} in the database browser.`);
  }
}

export type { SqlitePlugin };
