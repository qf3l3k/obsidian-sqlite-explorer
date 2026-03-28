import { FileView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE } from "../constants";
import type { SqlitePlugin } from "../main";
import type { QueryResult, SqliteDatabaseSession, TablePreview } from "../sqlite/SqliteService";
import { renderSchemaPanel } from "./SchemaPanel";
import { renderQueryRunnerPanel } from "./QueryRunnerPanel";

export class SqliteDatabaseView extends FileView {
  private session: SqliteDatabaseSession | null = null;
  private selectedTable: string | null = null;
  private isSchemaVisible = false;
  private isQueryRunnerVisible = false;
  private queryText = "";
  private queryError: string | null = null;
  private queryResult: QueryResult | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: SqlitePlugin) {
    super(leaf);
  }

  getViewType(): string {
    return SQLITE_DATABASE_VIEW_TYPE;
  }

  getDisplayText(): string {
    return this.file?.name ?? "SQLite Database";
  }

  getIcon(): string {
    return "database";
  }

  canAcceptExtension(extension: string): boolean {
    return this.plugin.isSupportedDatabaseExtension(extension);
  }

  async onOpen(): Promise<void> {
    this.containerEl.addClass("sqlite-poc-view");
    this.contentEl.addClass("sqlite-poc-root");
    await this.renderEmptyState("Open a SQLite database file from the vault.");
  }

  async onLoadFile(file: TFile): Promise<void> {
    this.file = file;
    await this.loadSession(file);
  }

  async onUnloadFile(): Promise<void> {
    this.session?.close();
    this.session = null;
    this.selectedTable = null;
    this.queryError = null;
    this.queryResult = null;
  }

  async onRename(file: TFile): Promise<void> {
    this.file = file;
    await this.loadSession(file);
  }

  async refresh(): Promise<void> {
    if (!this.session) {
      await this.renderEmptyState("No database file is open.");
      return;
    }

    try {
      await this.session.refresh();
      await this.renderLoadedState();
    } catch (error) {
      await this.renderError(error);
    }
  }

  private async loadSession(file: TFile): Promise<void> {
    this.session?.close();
    this.session = null;
    this.selectedTable = null;

    try {
      this.session = await this.plugin.openSessionForFile(file);
      await this.renderLoadedState();
    } catch (error) {
      await this.renderError(error);
    }
  }

  private async renderLoadedState(): Promise<void> {
    const session = this.session;

    if (!session || !this.file) {
      await this.renderEmptyState("No database file is open.");
      return;
    }

    const { contentEl } = this;
    contentEl.empty();

    const tables = session.listUserTables();
    this.selectedTable =
      this.selectedTable && tables.includes(this.selectedTable) ? this.selectedTable : tables[0] ?? null;

    const chrome = contentEl.createDiv({ cls: "sqlite-poc-chrome" });
    const toolbar = chrome.createDiv({ cls: "sqlite-poc-toolbar" });
    toolbar.createEl("div", {
      text: this.file.name,
      cls: "sqlite-poc-file-name"
    });

    const selectorWrap = toolbar.createDiv({ cls: "sqlite-poc-selector-wrap" });
    selectorWrap.createEl("span", {
      text: "Table",
      cls: "sqlite-poc-label"
    });

    const selector = selectorWrap.createEl("select", { cls: "sqlite-poc-selector" });
    selector.disabled = tables.length === 0;

    for (const tableName of tables) {
      const option = selector.createEl("option", {
        text: tableName,
        value: tableName
      });
      option.selected = tableName === this.selectedTable;
    }

    selector.onchange = async () => {
      this.selectedTable = selector.value || null;
      this.queryText = this.selectedTable ? this.buildDefaultQuery(this.selectedTable) : "";
      this.queryError = null;
      this.queryResult = null;
      await this.renderLoadedState();
    };

    const refreshButton = toolbar.createEl("button", {
      text: "Refresh",
      cls: "sqlite-poc-refresh"
    });
    refreshButton.onclick = async () => {
      await this.refresh();
    };

    const schemaButton = toolbar.createEl("button", {
      text: this.isSchemaVisible ? "Hide Schema" : "Show Schema",
      cls: "sqlite-poc-schema-toggle"
    });
    schemaButton.onclick = async () => {
      this.isSchemaVisible = !this.isSchemaVisible;
      await this.renderLoadedState();
    };

    const queryButton = toolbar.createEl("button", {
      text: this.isQueryRunnerVisible ? "Hide Query" : "Show Query",
      cls: "sqlite-poc-query-toggle"
    });
    queryButton.onclick = async () => {
      this.isQueryRunnerVisible = !this.isQueryRunnerVisible;
      if (!this.queryText && this.selectedTable) {
        this.queryText = this.buildDefaultQuery(this.selectedTable);
      }
      await this.renderLoadedState();
    };

    const body = contentEl.createDiv({ cls: "sqlite-poc-body" });

    if (tables.length === 0 || !this.selectedTable) {
      body.createEl("p", {
        text: "No user tables found.",
        cls: "sqlite-poc-muted"
      });
      return;
    }

    if (!this.queryText) {
      this.queryText = this.buildDefaultQuery(this.selectedTable);
    }

    const preview = session.previewTable(this.selectedTable, this.plugin.settings.previewLimit);
    const result = this.queryResult ?? preview;
    chrome.createEl("pre", {
      text: result.sql,
      cls: "sqlite-poc-query"
    });

    if (this.isQueryRunnerVisible) {
      renderQueryRunnerPanel(chrome, {
        sql: this.queryText,
        error: this.queryError,
        onChange: (value) => {
          this.queryText = value;
        },
        onRun: async () => {
          await this.runQuery();
        },
        onReset: async () => {
          await this.resetQuery();
        }
      });
    }

    if (this.isSchemaVisible) {
      renderSchemaPanel(body, session.inspectTableSchema(this.selectedTable));
    }

    const resultHeader = body.createDiv({ cls: "sqlite-poc-result-header" });
    resultHeader.createEl("h4", {
      text: this.queryResult ? "Query Results" : `Preview: ${this.selectedTable}`,
      cls: "sqlite-poc-result-title"
    });

    const gridWrap = body.createDiv({ cls: "sqlite-poc-grid-wrap" });
    const table = gridWrap.createEl("table", { cls: "sqlite-poc-table" });
    const thead = table.createEl("thead");
    const headRow = thead.createEl("tr");

    for (const column of result.columns) {
      headRow.createEl("th", { text: column });
    }

    const tbody = table.createEl("tbody");

    if (result.rows.length === 0) {
      const row = tbody.createEl("tr");
      const cell = row.createEl("td", {
        text: "Query returned no rows.",
        cls: "sqlite-poc-muted"
      });
      cell.colSpan = Math.max(result.columns.length, 1);
      return;
    }

    for (const rowValues of result.rows) {
      const row = tbody.createEl("tr");
      for (const value of rowValues) {
        row.createEl("td", { text: this.formatCell(value) });
      }
    }
  }

  private async runQuery(): Promise<void> {
    if (!this.session) {
      this.queryError = "No database file is open.";
      await this.renderLoadedState();
      return;
    }

    try {
      this.queryResult = this.session.runReadOnlyQuery(this.queryText);
      this.queryError = null;
    } catch (error) {
      this.queryResult = null;
      this.queryError = this.toMessage(error);
    }

    await this.renderLoadedState();
  }

  private async resetQuery(): Promise<void> {
    if (!this.selectedTable) {
      this.queryText = "";
      this.queryError = null;
      this.queryResult = null;
      await this.renderLoadedState();
      return;
    }

    this.queryText = this.buildDefaultQuery(this.selectedTable);
    this.queryError = null;
    this.queryResult = null;
    await this.renderLoadedState();
  }

  private buildDefaultQuery(tableName: string): string {
    return `SELECT * FROM "${tableName.replaceAll("\"", "\"\"")}" LIMIT ${this.plugin.settings.previewLimit}`;
  }

  private async renderEmptyState(message: string): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("p", {
      text: message,
      cls: "sqlite-poc-muted"
    });
  }

  private async renderError(error: unknown): Promise<void> {
    const message = this.toMessage(error);
    await this.renderEmptyState(message);
    new Notice(message);
  }

  private formatCell(value: unknown): string {
    if (value === null || value === undefined) {
      return "";
    }

    if (value instanceof Uint8Array) {
      return `<blob ${value.byteLength} bytes>`;
    }

    return String(value);
  }

  private toMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
