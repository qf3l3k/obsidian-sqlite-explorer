import { FileView, Notice, TFile, WorkspaceLeaf } from "obsidian";
import { SQLITE_DATABASE_VIEW_TYPE } from "../constants";
import type { SqlitePlugin } from "../main";
import type { DatabaseObject, QueryResult, SqliteDatabaseSession, TablePreview } from "../sqlite/SqliteService";
import type { SqlValue } from "sql.js";
import { copyResultAsMarkdownTable, exportResultAsCsv } from "./exportHelpers";
import { renderSchemaPanel } from "./SchemaPanel";
import { renderQueryRunnerPanel } from "./QueryRunnerPanel";
import { renderCell } from "./QueryResultRenderer";

export class SqliteDatabaseView extends FileView {
  private session: SqliteDatabaseSession | null = null;
  private selectedTable: string | null = null;
  private isSchemaVisible = false;
  private isQueryRunnerVisible = false;
  private queryText = "";
  private queryError: string | null = null;
  private queryResult: QueryResult | null = null;
  private sortColumn: string | null = null;
  private sortDirection: "asc" | "desc" = "asc";

  constructor(leaf: WorkspaceLeaf, private readonly plugin: SqlitePlugin) {
    super(leaf);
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

  override onOpen(): Promise<void> {
    this.containerEl.addClass("sqlite-view");
    this.contentEl.addClass("sqlite-root");
    this.renderEmptyState("Open a database file from the vault.");
    return Promise.resolve();
  }

  override async onLoadFile(file: TFile): Promise<void> {
    this.file = file;
    await this.loadSession(file);
  }

  override onUnloadFile(): Promise<void> {
    this.session?.close();
    this.session = null;
    this.selectedTable = null;
    this.queryError = null;
    this.queryResult = null;
    this.queryText = "";
    return Promise.resolve();
  }

  override async onRename(file: TFile): Promise<void> {
    this.file = file;
    await this.loadSession(file);
  }

  async refresh(): Promise<void> {
    if (!this.session) {
      this.renderEmptyState("No database file is open.");
      return;
    }

    try {
      await this.session.refresh();
      await this.renderLoadedState();
    } catch (error) {
      this.renderError(error);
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
      this.renderError(error);
    }
  }

  private async renderLoadedState(): Promise<void> {
    const session = this.session;

    if (!session || !this.file) {
      this.renderEmptyState("No database file is open.");
      return;
    }
    const file = this.file;

    const { contentEl } = this;
    contentEl.empty();

    const tables = session.listTablesAndViews();
    this.selectedTable = this.resolveSelectedTable(tables);
    if (this.selectedTable) {
      await this.plugin.setLastSelectedTable(file.path, this.selectedTable);
    }

    const chrome = contentEl.createDiv({ cls: "sqlite-chrome" });
    this.renderToolbar(chrome, tables);

    const body = contentEl.createDiv({ cls: "sqlite-body" });

    if (tables.length === 0 || !this.selectedTable) {
      body.createEl("p", {
        text: "No user tables or views were found in this database.",
        cls: "sqlite-muted"
      });
      return;
    }

    if (!this.queryText) {
      this.queryText = this.buildDefaultQuery(this.selectedTable);
    }

    // A view over a missing table, or a virtual table sql.js has no module for,
    // cannot be read. Keep the toolbar usable so another table can be selected.
    let result: QueryResult | null = this.queryResult;
    let previewError: string | null = null;
    if (!result) {
      try {
        result = session.previewTable(this.selectedTable, this.plugin.settings.previewLimit);
      } catch (error) {
        previewError = this.toMessage(error);
      }
    }

    if (result) {
      this.renderActiveQuery(chrome, result);
    }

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

    const schema = session.inspectTableSchema(this.selectedTable);
    const columnTypes = new Map(schema.columns.map((col) => [col.name, col.type]));

    if (this.isSchemaVisible) {
      renderSchemaPanel(body, schema);
    }

    if (!result) {
      body.createEl("p", {
        text: `Could not read ${this.selectedTable}: ${previewError ?? "unknown error"}`,
        cls: "sqlite-query-error"
      });
      return;
    }

    const { copyButton, exportButton } = this.renderResultHeader(body, result);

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
          file.path,
          result,
          this.queryResult ? "custom-query" : this.selectedTable ?? "preview"
        );
        new Notice(`Exported csv to ${exportedPath}`);
      } catch (error) {
        new Notice(`Export failed: ${this.toMessage(error)}`);
      }
    };

    this.renderResultGrid(body, result, columnTypes);
  }

  // Picks the current table from the available list, falling back to the
  // first table if the previously selected one is no longer present.
  private resolveSelectedTable(tables: DatabaseObject[]): string | null {
    return this.selectedTable && tables.some((table) => table.name === this.selectedTable)
      ? this.selectedTable
      : tables[0]?.name ?? null;
  }

  // Single toolbar row: file meta (name + table count) + table selector on
  // the left; Refresh + stable Schema/Query toggles on the right.
  // Copy and Export live in the result header instead, closer to the data.
  private renderToolbar(chrome: HTMLElement, tables: DatabaseObject[]): void {
    const toolbar = chrome.createDiv({ cls: "sqlite-toolbar" });
    const leftGroup = toolbar.createDiv({ cls: "sqlite-toolbar-group sqlite-toolbar-group-grow" });

    // File meta — folded from the old separate meta bar row
    leftGroup.createEl("span", {
      text: this.file?.name ?? "",
      cls: "sqlite-file-name"
    });
    const pill = leftGroup.createDiv({ cls: "sqlite-meta-pill" });
    pill.createEl("span", { text: "Tables", cls: "sqlite-meta-pill-label" });
    pill.createEl("span", { text: `${tables.filter((table) => table.type === "table").length}`, cls: "sqlite-meta-pill-value" });

    // Table selector
    const selectorWrap = leftGroup.createDiv({ cls: "sqlite-selector-wrap" });
    selectorWrap.setAttr("title", "Choose which table to preview.");
    selectorWrap.createEl("span", { text: "Table", cls: "sqlite-label" });
    const selectorField = selectorWrap.createDiv({ cls: "sqlite-selector-field" });
    const selector = selectorField.createEl("select", { cls: "sqlite-selector" });
    selector.disabled = tables.length === 0;
    for (const { name, type } of tables) {
      const option = selector.createEl("option", { text: type === "view" ? `${name} (view)` : name, value: name });
      option.selected = name === this.selectedTable;
    }
    selector.onchange = async () => {
      this.selectedTable = selector.value || null;
      this.queryText = this.selectedTable ? this.buildDefaultQuery(this.selectedTable) : "";
      this.queryError = null;
      this.queryResult = null;
      this.sortColumn = null;
      if (this.file) {
        await this.plugin.setLastSelectedTable(this.file.path, this.selectedTable);
      }
      await this.renderLoadedState();
    };
    selectorField.createEl("span", { text: "▾", cls: "sqlite-selector-chevron" });

    // View controls — Refresh + stable-label toggles with active state
    const rightGroup = toolbar.createDiv({ cls: "sqlite-toolbar-group" });

    const refreshButton = rightGroup.createEl("button", { text: "Refresh", cls: "sqlite-refresh" });
    refreshButton.setAttr("title", "Reload the current database file from disk.");
    refreshButton.onclick = async () => { await this.refresh(); };

    const schemaButton = rightGroup.createEl("button", {
      text: "Schema",
      cls: this.isSchemaVisible ? "sqlite-toggle mod-cta" : "sqlite-toggle"
    });
    schemaButton.setAttr("title", "Toggle schema details for the selected table.");
    schemaButton.setAttr("aria-pressed", this.isSchemaVisible ? "true" : "false");
    schemaButton.onclick = async () => {
      this.isSchemaVisible = !this.isSchemaVisible;
      await this.renderLoadedState();
    };

    const queryButton = rightGroup.createEl("button", {
      text: "Query",
      cls: this.isQueryRunnerVisible ? "sqlite-toggle mod-cta" : "sqlite-toggle"
    });
    queryButton.setAttr("title", "Toggle the read-only query runner. Run queries with Cmd+Enter.");
    queryButton.setAttr("aria-pressed", this.isQueryRunnerVisible ? "true" : "false");
    queryButton.onclick = async () => {
      this.isQueryRunnerVisible = !this.isQueryRunnerVisible;
      if (!this.queryText && this.selectedTable) {
        this.queryText = this.buildDefaultQuery(this.selectedTable);
      }
      await this.renderLoadedState();
    };
  }

  private renderActiveQuery(chrome: HTMLElement, result: QueryResult | TablePreview): void {
    if (!this.queryResult && !this.isQueryRunnerVisible) {
      return;
    }

    const activeQuery = chrome.createDiv({ cls: "sqlite-active-query" });
    activeQuery.createEl("div", {
      text: this.queryResult ? "Active query" : "Default preview",
      cls: "sqlite-active-query-label"
    });
    activeQuery.createEl("pre", { text: result.sql, cls: "sqlite-query" });
  }

  // Renders the result header and returns the Copy and Export buttons so their
  // onclick handlers can be wired once the current result is known.
  private renderResultHeader(
    body: HTMLElement,
    result: QueryResult | TablePreview
  ): { copyButton: HTMLButtonElement; exportButton: HTMLButtonElement } {
    const resultHeader = body.createDiv({ cls: "sqlite-result-header" });

    // Title reflects what is currently shown — table name or custom query
    resultHeader.createEl("div", {
      text: this.queryResult ? "Custom query" : this.selectedTable ?? "Table",
      cls: "sqlite-result-title"
    });

    const resultRight = resultHeader.createDiv({ cls: "sqlite-result-right" });

    const resultMeta = resultRight.createDiv({ cls: "sqlite-result-meta" });
    resultMeta.createEl("span", {
      text: result.truncated ? `${result.rows.length}+ results` : `${result.rows.length} results`,
      cls: "sqlite-result-count"
    });
    if (result.truncated) {
      resultMeta.createEl("span", { text: "Limited by max result size", cls: "sqlite-result-context" });
    }

    const copyButton = resultRight.createEl("button", { text: "Copy as Markdown", cls: "sqlite-result-action" });
    copyButton.setAttr("title", "Copy the currently displayed result as a markdown table.");

    const exportButton = resultRight.createEl("button", { text: "Export CSV", cls: "sqlite-result-action" });
    exportButton.setAttr("title", "Export the current result into a csv file inside the vault.");

    return { copyButton, exportButton };
  }

  private renderResultGrid(body: HTMLElement, result: QueryResult | TablePreview, columnTypes: Map<string, string> = new Map()): void {
    const gridWrap = body.createDiv({ cls: "sqlite-grid-wrap" });
    const table = gridWrap.createEl("table", { cls: "sqlite-table" });
    const thead = table.createEl("thead");
    const headRow = thead.createEl("tr");

    for (const column of result.columns) {
      const th = headRow.createEl("th", { cls: "sqlite-th-sortable" });
      const thWrap = th.createDiv({ cls: "sqlite-th-wrap" });
      const thLabels = thWrap.createDiv({ cls: "sqlite-th-labels" });
      thLabels.createEl("span", { text: column, cls: "sqlite-th-label" });

      const colType = columnTypes.get(column);
      if (colType) {
        thLabels.createEl("span", { text: colType.toLowerCase(), cls: "sqlite-th-type" });
      }

      const isActive = this.sortColumn === column;
      thWrap.createEl("span", {
        text: isActive ? (this.sortDirection === "asc" ? "↑" : "↓") : "↕",
        cls: isActive ? "sqlite-sort-icon sqlite-sort-icon-active" : "sqlite-sort-icon",
      });

      th.onclick = async () => {
        if (this.sortColumn === column) {
          this.sortDirection = this.sortDirection === "asc" ? "desc" : "asc";
        } else {
          this.sortColumn = column;
          this.sortDirection = "asc";
        }
        await this.renderLoadedState();
      };
    }

    const tbody = table.createEl("tbody");

    if (result.rows.length === 0) {
      const row = tbody.createEl("tr");
      const cell = row.createEl("td", {
        text: this.queryResult
          ? "The query completed successfully but returned no rows."
          : "This table preview returned no rows.",
        cls: "sqlite-muted"
      });
      cell.colSpan = Math.max(result.columns.length, 1);
      return;
    }

    const rows = this.sortRows(result.rows, result.columns);
    for (const rowValues of rows) {
      const row = tbody.createEl("tr");
      for (const value of rowValues) {
        renderCell(row.createEl("td"), value);
      }
    }
  }

  private sortRows(rows: SqlValue[][], columns: string[]): SqlValue[][] {
    if (!this.sortColumn) return rows;

    const colIndex = columns.indexOf(this.sortColumn);
    if (colIndex < 0) return rows;

    return [...rows].sort((a, b) => {
      const aVal = a[colIndex];
      const bVal = b[colIndex];

      // NULLs always sort last regardless of direction.
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;

      const cmp =
        this.isNumeric(aVal) && this.isNumeric(bVal)
          ? Number(aVal > bVal) - Number(aVal < bVal)
          : this.sortableText(aVal).localeCompare(this.sortableText(bVal), undefined, { numeric: true, sensitivity: "base" });

      return this.sortDirection === "desc" ? -cmp : cmp;
    });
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
      this.sortColumn = null;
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
    this.sortColumn = null;
    await this.renderLoadedState();
  }

  private buildDefaultQuery(tableName: string): string {
    return `SELECT * FROM "${tableName.replace(/"/g, "\"\"")}" LIMIT ${this.plugin.settings.previewLimit}`;
  }

  private renderEmptyState(message: string): void {
    const { contentEl } = this;
    contentEl.empty();
    const empty = contentEl.createDiv({ cls: "sqlite-empty-state" });
    empty.createEl("h3", { text: "Database browser" });
    empty.createEl("p", { text: message, cls: "sqlite-muted" });
  }

  private renderError(error: unknown): void {
    const message = this.toMessage(error);
    this.renderEmptyState(message);
    new Notice(message);
  }

  private isNumeric(value: SqlValue): value is number | bigint {
    return typeof value === "number" || typeof value === "bigint";
  }

  private sortableText(value: SqlValue): string {
    if (value instanceof Uint8Array) {
      return `blob ${value.byteLength}`;
    }

    return `${value}`;
  }

  private toMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown database browser error.";
  }
}
