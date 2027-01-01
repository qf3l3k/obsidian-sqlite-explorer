import { Events, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import {
  EXTERNAL_DATABASE_VIEW_TYPE,
  SQLITE_DATABASE_VIEW_TYPE,
  SUPPORTED_EXTENSION_SET,
  SUPPORTED_EXTENSIONS
} from "./constants";
import { DEFAULT_SETTINGS, type SqlitePluginData, type SqlitePluginSettings } from "./settings";
import { getDesktopFileSystem } from "./sqlite/desktopFileSystem";
import { getChangeToken } from "./sqlite/ExternalDatabaseReader";
import { getExternalName, toExternalPath } from "./sqlite/externalPath";
import { type SqliteDatabaseSession, SqliteService } from "./sqlite/SqliteService";
import { SessionRegistry } from "./sqlite/SessionRegistry";
import { SqliteQueryBlockRenderer } from "./blocks/SqliteQueryBlockRenderer";
import { ExternalDatabaseStore, readExternalDatabases, type ExternalDatabaseEntry } from "./state/ExternalDatabaseStore";
import { PersistedStateService } from "./state/PersistedStateService";
import { readSavedQueries, SavedQueryStore, type SavedQuery } from "./state/SavedQueryStore";
import { ExternalDatabaseSuggestModal } from "./ui/ExternalDatabaseSuggestModal";
import { ExternalDatabaseView } from "./ui/ExternalDatabaseView";
import { SavedQueriesModal } from "./ui/SavedQueriesModal";
import { SqliteSettingTab } from "./ui/SqliteSettingTab";
import { SqliteDatabaseView } from "./ui/SqliteDatabaseView";

const LOCATIONS_STORAGE_KEY = "sqlite-explorer-external-databases";

export default class SqlitePlugin extends Plugin {
  settings: SqlitePluginSettings = DEFAULT_SETTINGS;
  sessionRegistry!: SessionRegistry;
  savedQueries!: SavedQueryStore;
  externalDatabases!: ExternalDatabaseStore;
  /** Triggers `saved-queries-changed` after a saved query was added, changed or removed. */
  readonly events = new Events();
  private sqliteService!: SqliteService;
  private stateService!: PersistedStateService;
  private pluginData: SqlitePluginData = {
    settings: DEFAULT_SETTINGS,
    databaseViewState: {},
    savedQueries: [],
    externalDatabases: []
  };

  override async onload(): Promise<void> {
    await this.loadSettings();

    this.sqliteService = new SqliteService(this.app.vault, (name) => ({
      ...this.externalDatabases.locate(name),
      getTimeLimitMs: () => this.settings.externalTimeLimit * 1000
    }));
    this.sessionRegistry = new SessionRegistry(this.sqliteService);
    this.registerView(
      SQLITE_DATABASE_VIEW_TYPE,
      (leaf) => new SqliteDatabaseView(leaf, this)
    );
    this.registerView(
      EXTERNAL_DATABASE_VIEW_TYPE,
      (leaf) => new ExternalDatabaseView(leaf, this)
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
      id: "open-external-database",
      name: "Open external database",
      checkCallback: (isChecking) => {
        if (!this.externalDatabases.fileSystem) return false;
        if (!isChecking) new ExternalDatabaseSuggestModal(this).open();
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
    this.events.trigger("saved-queries-changed");
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<SqlitePluginData> | null;
    this.pluginData = {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(loaded?.settings ?? loaded ?? {})
      },
      databaseViewState: loaded?.databaseViewState ?? {},
      savedQueries: readSavedQueries(loaded?.savedQueries),
      externalDatabases: readExternalDatabases(loaded?.externalDatabases)
    };
    this.settings = this.pluginData.settings;
    this.stateService = new PersistedStateService(this.pluginData.databaseViewState);
    this.savedQueries = new SavedQueryStore(this.pluginData.savedQueries, async () => {
      await this.saveSettings();
      this.events.trigger("saved-queries-changed");
    });
    this.externalDatabases = new ExternalDatabaseStore(
      this.pluginData.externalDatabases,
      () => this.saveSettings(),
      {
        load: () => this.app.loadLocalStorage(LOCATIONS_STORAGE_KEY) as unknown,
        save: (locations) => this.app.saveLocalStorage(LOCATIONS_STORAGE_KEY, locations)
      },
      getDesktopFileSystem()
    );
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

  async openSession(databasePath: string): Promise<SqliteDatabaseSession> {
    return this.sqliteService.openDatabasePath(databasePath);
  }

  /** Whether a database can be opened on this device. */
  isDatabaseAvailable(databasePath: string): boolean {
    const externalName = getExternalName(databasePath);
    return externalName === null
      ? this.app.vault.getFileByPath(databasePath) !== null
      : this.externalDatabases.isAvailable(externalName);
  }

  /** Describes the state of an external database file, to notice when it changes. */
  getExternalChangeToken(name: string): string {
    if (!this.externalDatabases.isAvailable(name)) return "";
    const { fileSystem, path } = this.externalDatabases.locate(name);
    return getChangeToken(fileSystem, path);
  }

  /** Changes an external database. Its saved queries follow a new name. */
  async updateExternalDatabase(entry: ExternalDatabaseEntry, name: string, location: string): Promise<void> {
    const oldPath = toExternalPath(entry.name);
    await this.externalDatabases.update(entry, name, location);
    const newPath = toExternalPath(name.trim());
    if (newPath !== oldPath) await this.savedQueries.movePath(oldPath, newPath);

    for (const leaf of this.app.workspace.getLeavesOfType(EXTERNAL_DATABASE_VIEW_TYPE)) {
      const openName = leaf.getViewState().state?.database;
      if (typeof openName === "string" && toExternalPath(openName) === oldPath) await this.showDatabase(newPath, leaf);
    }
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
    const leaf = await this.openDatabase(databasePath);
    const view = leaf?.view;
    if (view instanceof SqliteDatabaseView || view instanceof ExternalDatabaseView) {
      await view.browser.openQuery(sql, name);
    }
  }

  /** Shows a database, in its own tab if it is already open there. */
  async openDatabase(databasePath: string): Promise<WorkspaceLeaf | null> {
    const externalName = getExternalName(databasePath);
    if (externalName === null && !this.app.vault.getFileByPath(databasePath)) {
      new Notice(`Database file not found: ${databasePath}`);
      return null;
    }

    const { workspace } = this.app;
    const openLeaf = externalName === null
      ? workspace.getLeavesOfType(SQLITE_DATABASE_VIEW_TYPE)
        .find((leaf) => leaf.getViewState().state?.file === databasePath)
      : workspace.getLeavesOfType(EXTERNAL_DATABASE_VIEW_TYPE)
        .find((leaf) => leaf.getViewState().state?.database === externalName);
    const leaf = openLeaf ?? workspace.getLeaf();
    if (!openLeaf) await this.showDatabase(databasePath, leaf);
    await workspace.revealLeaf(leaf);
    return leaf;
  }

  private getActiveDatabasePath(): string | undefined {
    const externalView = this.app.workspace.getActiveViewOfType(ExternalDatabaseView);
    if (externalView) return toExternalPath(externalView.databaseName);
    const file = this.app.workspace.getActiveFile();
    return file && this.isSupportedDatabaseFile(file) ? file.path : undefined;
  }

  private async showDatabase(databasePath: string, leaf: WorkspaceLeaf): Promise<void> {
    const externalName = getExternalName(databasePath);
    await leaf.setViewState(
      externalName === null
        ? { type: SQLITE_DATABASE_VIEW_TYPE, active: true, state: { file: databasePath } }
        : { type: EXTERNAL_DATABASE_VIEW_TYPE, active: true, state: { database: externalName } }
    );
  }

  async openDatabaseFile(file: TFile, leaf?: WorkspaceLeaf): Promise<void> {
    let targetLeaf: WorkspaceLeaf | null = leaf ?? this.app.workspace.getMostRecentLeaf();

    if (!targetLeaf) {
      targetLeaf = this.app.workspace.getLeaf(true);
    }

    if (!targetLeaf) {
      throw new Error("Could not create a workspace leaf for the database browser.");
    }

    await this.showDatabase(file.path, targetLeaf);
    await this.app.workspace.revealLeaf(targetLeaf);
    new Notice(`Opened ${file.path} in the database browser.`);
  }
}

export type { SqlitePlugin };
