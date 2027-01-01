import { Notice, debounce } from "obsidian";
import type { SqlitePlugin } from "../main";
import type { DatabaseObject, QueryResult, SortOrder, SqliteDatabaseSession, SqlParameters } from "../sqlite/SqliteService";
import type { SqlValue } from "sql.js";
import { formatSqliteQueryBlock } from "../blocks/formatSqliteQueryBlock";
import { getExternalName } from "../sqlite/externalPath";
import { copyResultAsMarkdownTable, exportResultAsCsv } from "./exportHelpers";
import { renderSchemaPanel } from "./SchemaPanel";
import { readParameterInput, renderQueryRunnerPanel, uniqueParameterNames } from "./QueryRunnerPanel";
import { renderCell } from "./QueryResultRenderer";
import { openSaveQueryDialog } from "./openSaveQueryDialog";
import { SavedQueriesModal } from "./SavedQueriesModal";
import { RowDetailsModal } from "./RowDetailsModal";

// Searching reads the whole table, so wait for a pause in typing.
const SEARCH_DELAY_MS = 300;

/** Shows one database. Used for files in the vault and for external databases. */
export class DatabaseBrowser {
  /** Vault path, or `external:<name>`. */
  private databasePath: string | null = null;
  private session: SqliteDatabaseSession | null = null;
  private selectedTable: string | null = null;
  private isSchemaVisible = false;
  private isQueryRunnerVisible = false;
  private queryText = "";
  /** Text entered for the parameters of queries, kept until the view closes. */
  private readonly parameterInputs = new Map<string, string>();
  /** Name of the saved query that was opened or saved last. */
  private savedQueryName = "";
  private queryError: string | null = null;
  private queryResult: QueryResult | null = null;
  private sort: SortOrder | null = null;
  private pageStart = 0;
  /** Rows matching the search. Undefined until counted, null if counting takes too long. */
  private rowCount: number | null | undefined;
  private search = "";
  private latestLoadId = 0;
  private loading: Promise<void> = Promise.resolve();
  private activeQueryEl: HTMLElement | null = null;
  private resultsEl: HTMLElement | null = null;
  private readonly renderSearchResults = debounce(() => this.renderResults(), SEARCH_DELAY_MS, true);

  constructor(private readonly plugin: SqlitePlugin, private readonly contentEl: HTMLElement) {
    contentEl.addClass("sqlite-root");
    this.renderEmptyState("Open a database file from the vault.");
  }

  async open(databasePath: string): Promise<void> {
    this.databasePath = databasePath;
    this.loading = this.loadSession(databasePath);
    await this.loading;
  }

  close(): void {
    this.latestLoadId += 1;
    this.session?.close();
    this.session = null;
    this.databasePath = null;
    this.selectTable(null);
  }

  /** Follows a database that got another path. */
  async move(databasePath: string): Promise<void> {
    // The last selected table is stored by path, so take it along.
    await this.plugin.setLastSelectedTable(databasePath, this.selectedTable);
    await this.open(databasePath);
  }

  async refresh(): Promise<void> {
    if (!this.session) {
      this.renderEmptyState("No database file is open.");
      return;
    }

    try {
      await this.session.refresh();
      this.rowCount = undefined;
      await this.renderLoadedState();
    } catch (error) {
      this.renderError(error);
    }
  }

  /** Shows the query runner with a saved query and runs it, unless it needs values first. */
  async openQuery(sql: string, name: string): Promise<void> {
    await this.loading;
    // The database could not be opened, which the view already says.
    if (!this.session) return;

    this.selectTable(this.selectedTable);
    this.queryText = sql;
    this.savedQueryName = name;
    this.isQueryRunnerVisible = true;
    if (this.findMissingParameter() === null) {
      await this.runQuery();
      return;
    }

    await this.renderLoadedState();
    Array.from(this.contentEl.querySelectorAll<HTMLInputElement>(".sqlite-parameter input"))
      .find((input) => !input.value.trim())?.focus();
  }

  private async loadSession(databasePath: string): Promise<void> {
    const loadId = ++this.latestLoadId;
    this.session?.close();
    this.session = null;

    try {
      const session = await this.plugin.openSession(databasePath);
      // Another file was opened, or the view was closed, while reading this one.
      if (loadId !== this.latestLoadId) {
        session.close();
        return;
      }
      this.session = session;
      this.selectTable(this.plugin.getLastSelectedTable(databasePath));
      await this.renderLoadedState();
    } catch (error) {
      if (loadId === this.latestLoadId) this.renderError(error);
    }
  }

  private async renderLoadedState(): Promise<void> {
    const { session, databasePath } = this;

    if (!session || !databasePath) {
      this.renderEmptyState("No database file is open.");
      return;
    }

    const { contentEl } = this;
    contentEl.empty();

    const tables = session.listTablesAndViews();
    const availableTable = this.resolveSelectedTable(tables);
    if (availableTable !== this.selectedTable) this.selectTable(availableTable);
    if (this.selectedTable) {
      await this.plugin.setLastSelectedTable(databasePath, this.selectedTable);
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

    this.activeQueryEl = chrome.createDiv({ cls: "sqlite-active-query" });

    if (this.isQueryRunnerVisible) {
      renderQueryRunnerPanel(chrome, {
        sql: this.queryText,
        parameterInputs: this.parameterInputs,
        error: this.queryError,
        onChange: (value) => {
          this.queryText = value;
        },
        onRun: async () => {
          await this.runQuery();
        },
        onReset: async () => {
          await this.resetQuery();
        },
        onSave: () => this.saveQuery(databasePath),
        onShowSaved: () => new SavedQueriesModal(this.plugin, { databasePath }).open()
      });
    }

    if (this.isSchemaVisible) {
      renderSchemaPanel(body, session.inspectTableSchema(this.selectedTable));
    }

    this.resultsEl = body.createDiv({ cls: "sqlite-results" });
    this.renderResults();
  }

  // Renders only the rows and what belongs to them. The toolbar stays, so the
  // search box keeps its focus and the keyboard stays open on mobile.
  private renderResults(): void {
    const { session, selectedTable, databasePath, resultsEl, activeQueryEl } = this;
    if (!session || !selectedTable || !databasePath || !resultsEl || !activeQueryEl) return;

    resultsEl.empty();
    activeQueryEl.empty();

    // A view over a missing table, or a virtual table sql.js has no module for,
    // cannot be read. Keep the toolbar usable so another table can be selected.
    let result: QueryResult;
    try {
      // Tables are sorted by SQLite, so that sorting covers more than this page.
      result = this.queryResult
        ? { ...this.queryResult, rows: this.sortRows(this.queryResult.rows, this.queryResult.columns) }
        : this.readPage(session, selectedTable);
    } catch (error) {
      resultsEl.createEl("p", {
        text: `Could not read ${selectedTable}: ${this.toMessage(error)}`,
        cls: "sqlite-query-error"
      });
      return;
    }

    this.renderActiveQuery(activeQueryEl, result);
    const { copyButton, copyBlockButton, exportButton } = this.renderResultHeader(resultsEl, result);

    copyButton.onclick = async () => {
      try {
        await copyResultAsMarkdownTable(result);
        new Notice("Copied current result as a Markdown table.");
      } catch (error) {
        new Notice(`Copy failed: ${this.toMessage(error)}`);
      }
    };

    copyBlockButton.onclick = async () => {
      try {
        await navigator.clipboard.writeText(formatSqliteQueryBlock(databasePath, result.sql));
        new Notice("Copied. Paste it into a note to show these rows there.");
      } catch (error) {
        new Notice(`Copy failed: ${this.toMessage(error)}`);
      }
    };

    exportButton.onclick = async () => {
      try {
        const { queryResult, sort, search } = this;
        const exported = queryResult ? result : session.readTable(selectedTable, { sort, search });
        const exportedPath = await exportResultAsCsv(
          this.plugin.app,
          databasePath,
          exported,
          queryResult ? "custom-query" : selectedTable
        );
        new Notice(`Exported ${exported.rows.length.toLocaleString()} rows to ${exportedPath}`);
      } catch (error) {
        new Notice(`Export failed: ${this.toMessage(error)}`);
      }
    };

    const { columns } = session.inspectTableSchema(selectedTable);
    this.renderResultGrid(resultsEl, result, new Map(columns.map(({ name, type }) => [name, type])));
  }

  /** Selects a table and forgets everything that belonged to the previous one. */
  private selectTable(tableName: string | null): void {
    this.selectedTable = tableName;
    this.queryText = tableName ? this.buildDefaultQuery(tableName) : "";
    this.savedQueryName = "";
    this.queryError = null;
    this.queryResult = null;
    this.sort = null;
    this.pageStart = 0;
    this.rowCount = undefined;
    this.search = "";
  }

  private readPage(session: SqliteDatabaseSession, tableName: string): QueryResult {
    const pageSize = this.plugin.settings.previewLimit;
    if (this.rowCount === undefined) this.rowCount = session.countRows(tableName, this.search);
    // The table may have become shorter since the page was opened.
    if (this.rowCount !== null && this.pageStart >= this.rowCount) {
      this.pageStart = Math.max(0, Math.ceil(this.rowCount / pageSize) - 1) * pageSize;
    }
    return session.readTable(tableName, {
      limit: pageSize,
      offset: this.pageStart,
      sort: this.sort,
      search: this.search
    });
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
      text: this.getDatabaseName(),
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
      this.selectTable(selector.value || null);
      if (this.databasePath) {
        await this.plugin.setLastSelectedTable(this.databasePath, this.selectedTable);
      }
      await this.renderLoadedState();
    };
    selectorField.createEl("span", { text: "▾", cls: "sqlite-selector-chevron" });

    // Custom queries have their own conditions, so there is nothing to search then.
    if (this.selectedTable && !this.queryResult) {
      const searchInput = leftGroup.createEl("input", {
        cls: "sqlite-search",
        attr: { type: "search", placeholder: "Search rows...", "aria-label": "Search rows" }
      });
      searchInput.value = this.search;
      searchInput.oninput = () => {
        this.search = searchInput.value;
        this.pageStart = 0;
        this.rowCount = undefined;
        this.renderSearchResults();
      };
    }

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
    queryButton.setAttr("title", "Toggle the read-only query runner. Run queries with Ctrl+Enter or Cmd+Enter.");
    queryButton.setAttr("aria-pressed", this.isQueryRunnerVisible ? "true" : "false");
    queryButton.onclick = async () => {
      this.isQueryRunnerVisible = !this.isQueryRunnerVisible;
      if (!this.queryText && this.selectedTable) {
        this.queryText = this.buildDefaultQuery(this.selectedTable);
      }
      await this.renderLoadedState();
    };
  }

  private renderActiveQuery(container: HTMLElement, result: QueryResult): void {
    if (!this.queryResult && !this.isQueryRunnerVisible) {
      return;
    }

    container.createEl("div", {
      text: this.queryResult ? "Active query" : "Default preview",
      cls: "sqlite-active-query-label"
    });
    container.createEl("pre", { text: result.sql, cls: "sqlite-query" });
  }

  // Renders the result header and returns its buttons so their
  // onclick handlers can be wired once the current result is known.
  private renderResultHeader(
    body: HTMLElement,
    result: QueryResult
  ): { copyButton: HTMLButtonElement; copyBlockButton: HTMLButtonElement; exportButton: HTMLButtonElement } {
    const resultHeader = body.createDiv({ cls: "sqlite-result-header" });

    // Title reflects what is currently shown — table name or custom query
    resultHeader.createEl("div", {
      text: this.queryResult ? "Custom query" : this.selectedTable ?? "Table",
      cls: "sqlite-result-title"
    });

    const resultRight = resultHeader.createDiv({ cls: "sqlite-result-right" });

    const resultMeta = resultRight.createDiv({ cls: "sqlite-result-meta" });
    if (this.queryResult) {
      resultMeta.createEl("span", {
        text: result.truncated ? `${result.rows.length}+ results` : `${result.rows.length} results`,
        cls: "sqlite-result-count"
      });
    } else {
      this.renderPager(resultMeta, result.rows.length);
    }
    if (result.truncated) {
      resultMeta.createEl("span", { text: "Limited by max result size", cls: "sqlite-result-context" });
    }

    const copyButton = resultRight.createEl("button", { text: "Copy as Markdown", cls: "sqlite-result-action" });
    copyButton.setAttr("title", "Copy the rows shown here as a Markdown table.");

    const copyBlockButton = resultRight.createEl("button", { text: "Copy as note block", cls: "sqlite-result-action" });
    copyBlockButton.setAttr("title", "Copy a sqlite-query block that shows these rows in a note and stays up to date.");

    const exportButton = resultRight.createEl("button", { text: "Export CSV", cls: "sqlite-result-action" });
    exportButton.setAttr("title", this.queryResult ? "Export these rows to a CSV file in the vault." : "Export the whole table, or all rows matching the search, to a CSV file in the vault.");

    return { copyButton, copyBlockButton, exportButton };
  }

  private renderPager(container: HTMLElement, shownRows: number): void {
    const { rowCount = null, pageStart } = this;
    const pageSize = this.plugin.settings.previewLimit;
    const pageEnd = pageStart + shownRows;
    const hasNextPage = rowCount === null ? shownRows === pageSize : pageEnd < rowCount;

    const range = shownRows > 0 ? `${(pageStart + 1).toLocaleString()}–${pageEnd.toLocaleString()}` : "";
    const total = rowCount === null
      ? (hasNextPage ? "many" : "")
      : `${rowCount.toLocaleString()} ${this.search ? "matching " : ""}${rowCount === 1 ? "row" : "rows"}`;
    const label = container.createEl("span", {
      text: [range, total].filter(Boolean).join(" of ") || "No more rows",
      cls: "sqlite-result-count"
    });
    if (rowCount === null) label.setAttr("title", "Counting the rows of this table takes too long.");
    if (pageStart === 0 && !hasNextPage) return;

    const addButton = (text: string, label: string, target: number, isEnabled: boolean): void => {
      const button = container.createEl("button", { text, cls: "sqlite-result-action", attr: { "aria-label": label } });
      button.disabled = !isEnabled;
      button.onclick = () => {
        this.pageStart = target;
        this.renderResults();
      };
    };
    addButton("‹", "Previous rows", Math.max(0, this.pageStart - pageSize), this.pageStart > 0);
    addButton("›", "Next rows", pageEnd, hasNextPage);
  }

  private renderResultGrid(body: HTMLElement, result: QueryResult, columnTypes: Map<string, string> = new Map()): void {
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

      const direction = this.sort?.column === column ? this.sort.direction : null;
      thWrap.createEl("span", {
        text: direction ? { asc: "↑", desc: "↓" }[direction] : "↕",
        cls: direction ? "sqlite-sort-icon sqlite-sort-icon-active" : "sqlite-sort-icon",
      });

      th.onclick = () => {
        this.sort = { column, direction: direction === "asc" ? "desc" : "asc" };
        this.pageStart = 0;
        this.renderResults();
      };
    }

    const tbody = table.createEl("tbody");

    if (result.rows.length === 0) {
      const row = tbody.createEl("tr");
      const cell = row.createEl("td", {
        text: this.queryResult
          ? "The query completed successfully but returned no rows."
          : this.search
            ? "No rows contain this text."
            : "This table is empty.",
        cls: "sqlite-muted"
      });
      cell.colSpan = Math.max(result.columns.length, 1);
      return;
    }

    for (const [rowIndex, rowValues] of result.rows.entries()) {
      const row = tbody.createEl("tr", { cls: "sqlite-row", attr: { tabindex: "0" } });
      row.onclick = () => {
        // Selecting text in a cell ends with a click as well.
        if (activeWindow.getSelection()?.isCollapsed === false) return;
        this.openRowDetails(result, rowIndex, columnTypes);
      };
      row.onkeydown = (event) => {
        if (event.key === "Enter") this.openRowDetails(result, rowIndex, columnTypes);
      };
      for (const value of rowValues) {
        renderCell(row.createEl("td"), value);
      }
    }
  }

  private openRowDetails(result: QueryResult, rowIndex: number, columnTypes: Map<string, string>): void {
    new RowDetailsModal(this.plugin.app, {
      title: this.queryResult ? "Custom query" : this.selectedTable ?? "Table",
      result,
      columnTypes,
      rowIndex,
      firstRowNumber: this.queryResult ? 1 : this.pageStart + 1
    }).open();
  }

  private sortRows(rows: SqlValue[][], columns: string[]): SqlValue[][] {
    const { sort } = this;
    if (!sort) return rows;

    const colIndex = columns.indexOf(sort.column);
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

      return sort.direction === "desc" ? -cmp : cmp;
    });
  }

  private async runQuery(): Promise<void> {
    if (!this.session) {
      this.queryError = "No database file is open, so the query cannot be run.";
      await this.renderLoadedState();
      return;
    }

    try {
      const missing = this.findMissingParameter();
      if (missing !== null) throw new Error(`Enter a value for :${missing}.`);
      this.queryResult = this.session.runReadOnlyQuery(
        this.queryText,
        this.plugin.settings.maxQueryResultRows,
        this.readParameters()
      );
      this.queryError = null;
      this.sort = null;
    } catch (error) {
      this.queryResult = null;
      this.queryError = this.toMessage(error);
    }

    await this.renderLoadedState();
  }

  private findMissingParameter(): string | null {
    return uniqueParameterNames(this.queryText).find((name) => !this.parameterInputs.get(name)?.trim()) ?? null;
  }

  private readParameters(): SqlParameters {
    return new Map(
      uniqueParameterNames(this.queryText).map((name) => [name, readParameterInput((this.parameterInputs.get(name) ?? "").trim())])
    );
  }

  private saveQuery(databasePath: string): void {
    const sql = this.queryText;
    if (!sql.trim()) {
      new Notice("Write a query first.");
      return;
    }

    openSaveQueryDialog(this.plugin.app, this.plugin.savedQueries, {
      databasePath,
      sql,
      initialName: this.savedQueryName,
      onSaved: (name) => {
        this.savedQueryName = name;
      }
    });
  }

  private async resetQuery(): Promise<void> {
    this.selectTable(this.selectedTable);
    await this.renderLoadedState();
  }

  private getDatabaseName(): string {
    const path = this.databasePath ?? "";
    return getExternalName(path) ?? path.slice(path.lastIndexOf("/") + 1);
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
