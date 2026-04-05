import { FileView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE } from "../constants";
import type { SqlitePlugin } from "../main";
import type { QueryResult, SqliteDatabaseSession, TablePreview } from "../sqlite/SqliteService";
import { copyResultAsMarkdownTable, exportResultAsCsv } from "./exportHelpers";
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
    this.queryText = "";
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
      this.selectedTable = this.plugin.getLastSelectedTable(file.path);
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
    this.selectedTable = this.resolveSelectedTable(tables);
    if (this.selectedTable) {
      await this.plugin.setLastSelectedTable(this.file.path, this.selectedTable);
    }

    const chrome = contentEl.createDiv({ cls: "sqlite-poc-chrome" });
    this.renderMetaBar(chrome, tables.length);
    const { copyButton, exportButton } = this.renderToolbar(chrome, tables);

    const body = contentEl.createDiv({ cls: "sqlite-poc-body" });

    if (tables.length === 0 || !this.selectedTable) {
      body.createEl("p", {
        text: "No user tables were found in this database.",
        cls: "sqlite-poc-muted"
      });
      return;
    }

    if (!this.queryText) {
      this.queryText = this.buildDefaultQuery(this.selectedTable);
    }

    const preview = session.previewTable(this.selectedTable, this.plugin.settings.previewLimit);
    const result = this.queryResult ?? preview;

    this.renderActiveQuery(chrome, result);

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

    this.renderResultHeader(body, result);

    copyButton.onclick = async () => {
      try {
        await copyResultAsMarkdownTable(result);
        new Notice("Copied current result as a Markdown table.");
      } catch (error) {
        new Notice(`Copy failed: ${this.toMessage(error)}`);
      }
    };

    exportButton.onclick = async () => {
      try {
        const exportedPath = await exportResultAsCsv(
          this.plugin.app,
          this.file.path,
          result,
          this.queryResult ? "custom-query" : this.selectedTable ?? "preview"
        );
        new Notice(`Exported CSV to ${exportedPath}`);
      } catch (error) {
        new Notice(`CSV export failed: ${this.toMessage(error)}`);
      }
    };

    this.renderResultGrid(body, result);
  }

  // Picks the current table from the available list, falling back to the
  // first table if the previously selected one is no longer present.
  private resolveSelectedTable(tables: string[]): string | null {
    return this.selectedTable && tables.includes(this.selectedTable)
      ? this.selectedTable
      : tables[0] ?? null;
  }

  private renderMetaBar(chrome: HTMLElement, tableCount: number): void {
    const metaBar = chrome.createDiv({ cls: "sqlite-poc-meta-bar" });
    metaBar.createEl("div", {
      text: this.file?.name ?? "",
      cls: "sqlite-poc-file-name"
    });
    const pill = metaBar.createDiv({ cls: "sqlite-poc-meta-pill" });
    pill.createEl("span", { text: "Tables", cls: "sqlite-poc-meta-pill-label" });
    pill.createEl("span", { text: String(tableCount), cls: "sqlite-poc-meta-pill-value" });
  }

  // Renders the toolbar and returns the Copy and Export buttons so their
  // onclick handlers can be wired once the current result is known.
  private renderToolbar(
    chrome: HTMLElement,
    tables: string[]
  ): { copyButton: HTMLButtonElement; exportButton: HTMLButtonElement } {
    const toolbar = chrome.createDiv({ cls: "sqlite-poc-toolbar" });
    const leftTools = toolbar.createDiv({ cls: "sqlite-poc-toolbar-group sqlite-poc-toolbar-group-grow" });

    const selectorWrap = leftTools.createDiv({ cls: "sqlite-poc-selector-wrap" });
    selectorWrap.setAttr("title", "Choose which table to preview.");
    selectorWrap.createEl("span", { text: "Table", cls: "sqlite-poc-label" });

    const selectorField = selectorWrap.createDiv({ cls: "sqlite-poc-selector-field" });
    const selector = selectorField.createEl("select", { cls: "sqlite-poc-selector" });
    selector.disabled = tables.length === 0;

    for (const tableName of tables) {
      const option = selector.createEl("option", { text: tableName, value: tableName });
      option.selected = tableName === this.selectedTable;
    }

    selector.onchange = async () => {
      this.selectedTable = selector.value || null;
      this.queryText = this.selectedTable ? this.buildDefaultQuery(this.selectedTable) : "";
      this.queryError = null;
      this.queryResult = null;
      if (this.file) {
        await this.plugin.setLastSelectedTable(this.file.path, this.selectedTable);
      }
      await this.renderLoadedState();
    };
    selectorField.createEl("span", { text: "▾", cls: "sqlite-poc-selector-chevron" });

    const rightTools = toolbar.createDiv({ cls: "sqlite-poc-toolbar-group" });

    const refreshButton = rightTools.createEl("button", { text: "Refresh", cls: "sqlite-poc-refresh" });
    refreshButton.setAttr("title", "Reload the current database file from disk.");
    refreshButton.onclick = async () => { await this.refresh(); };

    const schemaButton = rightTools.createEl("button", {
      text: this.isSchemaVisible ? "Hide Schema" : "Show Schema",
      cls: "sqlite-poc-schema-toggle"
    });
    schemaButton.setAttr("title", "Toggle schema details for the selected table.");
    schemaButton.onclick = async () => {
      this.isSchemaVisible = !this.isSchemaVisible;
      await this.renderLoadedState();
    };

    const queryButton = rightTools.createEl("button", {
      text: this.isQueryRunnerVisible ? "Hide Query" : "Show Query",
      cls: "sqlite-poc-query-toggle"
    });
    queryButton.setAttr("title", "Toggle the read-only SQL runner.");
    queryButton.onclick = async () => {
      this.isQueryRunnerVisible = !this.isQueryRunnerVisible;
      if (!this.queryText && this.selectedTable) {
        this.queryText = this.buildDefaultQuery(this.selectedTable);
      }
      await this.renderLoadedState();
    };

    const copyButton = rightTools.createEl("button", { text: "Copy Markdown", cls: "sqlite-poc-result-action" });
    copyButton.setAttr("title", "Copy the currently displayed result as a Markdown table.");

    const exportButton = rightTools.createEl("button", { text: "Export CSV", cls: "sqlite-poc-result-action" });
    exportButton.setAttr("title", "Export the current result into a CSV file inside the vault.");

    return { copyButton, exportButton };
  }

  private renderActiveQuery(chrome: HTMLElement, result: QueryResult | TablePreview): void {
    if (!this.queryResult && !this.isQueryRunnerVisible) {
      return;
    }

    const activeQuery = chrome.createDiv({ cls: "sqlite-poc-active-query" });
    activeQuery.createEl("div", {
      text: this.queryResult ? "Active Query" : "Default Preview",
      cls: "sqlite-poc-active-query-label"
    });
    activeQuery.createEl("pre", { text: result.sql, cls: "sqlite-poc-query" });
  }

  private renderResultHeader(body: HTMLElement, result: QueryResult | TablePreview): void {
    const resultHeader = body.createDiv({ cls: "sqlite-poc-result-header" });
    resultHeader.createEl("div", { text: "Table", cls: "sqlite-poc-result-title" });

    const resultMeta = resultHeader.createDiv({ cls: "sqlite-poc-result-meta" });
    resultMeta.createEl("span", {
      text: result.truncated ? `${result.rows.length}+ results` : `${result.rows.length} results`,
      cls: "sqlite-poc-result-count"
    });
    resultMeta.createEl("span", {
      text: this.queryResult ? "Custom query" : this.selectedTable ?? "",
      cls: "sqlite-poc-result-context"
    });
    if (result.truncated) {
      resultMeta.createEl("span", { text: "limited by max result size", cls: "sqlite-poc-result-context" });
    }
  }

  private renderResultGrid(body: HTMLElement, result: QueryResult | TablePreview): void {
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
        text: this.queryResult
          ? "The query completed successfully but returned no rows."
          : "This table preview returned no rows.",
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
      this.queryError = "No database file is open, so the query cannot be run.";
      await this.renderLoadedState();
      return;
    }

    try {
      this.queryResult = this.session.runReadOnlyQuery(this.queryText, this.plugin.settings.maxQueryResultRows);
      this.queryError = null;
    } catch (error) {
      this.queryResult = null;
      this.queryError = this.toMessage(error);
    }

    await this.renderLoadedState();
  }

  private async resetQuery(): Promise<void> {
    this.queryText = this.selectedTable ? this.buildDefaultQuery(this.selectedTable) : "";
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
    const empty = contentEl.createDiv({ cls: "sqlite-poc-empty-state" });
    empty.createEl("h3", { text: "SQLite Browser" });
    empty.createEl("p", { text: message, cls: "sqlite-poc-muted" });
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
