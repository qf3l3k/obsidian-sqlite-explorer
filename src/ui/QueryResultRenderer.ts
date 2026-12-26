import type { QueryResult } from "../sqlite/SqliteService";
import type { SqliteQueryViewMode } from "../blocks/sqliteQueryBlockParser";
import type { SqlValue } from "sql.js";
import { buildChartData } from "../charts/chartData";
import { renderBarChart } from "../charts/renderBarChart";
import { renderLineChart } from "../charts/renderLineChart";

/** Lets a caller render some values as links. Returns false to use the normal rendering. */
export interface CellLinks {
  renderLink(container: HTMLElement, value: SqlValue, columnIndex: number): boolean;
}

export function renderQueryResult(
  container: HTMLElement,
  result: QueryResult,
  view: SqliteQueryViewMode,
  links: CellLinks
): void {
  switch (view) {
    case "list":
      renderList(container, result, links);
      return;
    case "value":
      renderValue(container, result, links);
      return;
    case "bar":
    case "line":
      renderChart(container, result, view, links);
      return;
    case "table":
    default:
      renderTable(container, result, links);
  }
}

function renderChart(container: HTMLElement, result: QueryResult, view: "bar" | "line", links: CellLinks): void {
  if (result.rows.length === 0) {
    container.createEl("p", { text: "Query returned no rows.", cls: "sqlite-muted sqlite-block-note" });
    return;
  }

  // Read the data first, so that an unsuitable result leaves nothing half drawn.
  const data = buildChartData(result);
  const chart = container.createDiv({ cls: "sqlite-chart" });
  if (view === "bar") {
    renderBarChart(chart, data, links);
  } else {
    renderLineChart(chart, data);
  }

  const details = container.createEl("details", { cls: "sqlite-chart-data" });
  details.createEl("summary", { text: "Show data" });
  renderTable(details, result, links);
}

function renderTable(container: HTMLElement, result: QueryResult, links: CellLinks): void {
  const gridWrap = container.createDiv({ cls: "sqlite-block-grid-wrap" });
  const table = gridWrap.createEl("table", { cls: "sqlite-table" });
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
      cls: "sqlite-muted"
    });
    cell.colSpan = Math.max(result.columns.length, 1);
    return;
  }

  for (const values of result.rows) {
    const row = tbody.createEl("tr");
    for (const [index, value] of values.entries()) {
      const cell = row.createEl("td");
      if (!links.renderLink(cell, value, index)) renderCell(cell, value);
    }
  }
}

function renderList(container: HTMLElement, result: QueryResult, links: CellLinks): void {
  if (result.rows.length === 0) {
    container.createEl("p", {
      text: "Query returned no rows.",
      cls: "sqlite-muted"
    });
    return;
  }

  const list = container.createEl("ul", { cls: "sqlite-block-list" });
  for (const row of result.rows) {
    const item = list.createEl("li", { cls: "sqlite-block-list-item" });
    for (let index = 0; index < result.columns.length; index++) {
      const pair = item.createDiv({ cls: "sqlite-block-list-pair" });
      pair.createEl("span", {
        text: `${result.columns[index]}:`,
        cls: "sqlite-block-list-key"
      });
      const cell = pair.createEl("span", { cls: "sqlite-block-list-value" });
      if (!links.renderLink(cell, row[index], index)) cell.setText(formatCell(row[index]));
    }
  }
}

function renderValue(container: HTMLElement, result: QueryResult, links: CellLinks): void {
  if (result.rows.length === 0 || result.columns.length === 0) {
    container.createEl("p", {
      text: "Query returned no value.",
      cls: "sqlite-muted"
    });
    return;
  }

  const [value] = result.rows[0];
  const cell = container.createEl("div", { cls: "sqlite-block-value" });
  if (!links.renderLink(cell, value, 0)) cell.setText(formatCell(value));
}

/**
 * Populates a table cell element with type-aware content.
 * Exported so the database browser view can use the same rendering logic.
 */
export function renderCell(td: HTMLElement, value: SqlValue): void {
  if (value === null || value === undefined) {
    td.addClass("sqlite-cell-null");
    td.createEl("span", { text: "Null", cls: "sqlite-null-badge" });
    return;
  }

  if (value instanceof Uint8Array) {
    td.createEl("span", {
      text: `blob · ${formatByteSize(value.byteLength)}`,
      cls: "sqlite-blob-badge"
    });
    return;
  }

  if (typeof value === "number" || typeof value === "bigint") {
    td.addClass("sqlite-cell-num");
    td.setText(`${value}`);
    return;
  }

  td.setText(value);
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCell(value: SqlValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Uint8Array) return `blob · ${formatByteSize(value.byteLength)}`;
  return `${value}`;
}
