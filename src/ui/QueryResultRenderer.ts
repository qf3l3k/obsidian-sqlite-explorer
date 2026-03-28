import type { QueryResult } from "../sqlite/SqliteService";
import type { SqliteQueryViewMode } from "../blocks/sqliteQueryBlockParser";

export function renderQueryResult(
  container: HTMLElement,
  result: QueryResult,
  view: SqliteQueryViewMode
): void {
  switch (view) {
    case "list":
      renderList(container, result);
      return;
    case "value":
      renderValue(container, result);
      return;
    case "table":
    default:
      renderTable(container, result);
  }
}

function renderTable(container: HTMLElement, result: QueryResult): void {
  const gridWrap = container.createDiv({ cls: "sqlite-poc-block-grid-wrap" });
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

  for (const values of result.rows) {
    const row = tbody.createEl("tr");
    for (const value of values) {
      row.createEl("td", { text: formatCell(value) });
    }
  }
}

function renderList(container: HTMLElement, result: QueryResult): void {
  if (result.rows.length === 0) {
    container.createEl("p", {
      text: "Query returned no rows.",
      cls: "sqlite-poc-muted"
    });
    return;
  }

  const list = container.createEl("ul", { cls: "sqlite-poc-block-list" });
  for (const row of result.rows) {
    const item = list.createEl("li", { cls: "sqlite-poc-block-list-item" });
    for (let index = 0; index < result.columns.length; index++) {
      const pair = item.createDiv({ cls: "sqlite-poc-block-list-pair" });
      pair.createEl("span", {
        text: `${result.columns[index]}:`,
        cls: "sqlite-poc-block-list-key"
      });
      pair.createEl("span", {
        text: formatCell(row[index]),
        cls: "sqlite-poc-block-list-value"
      });
    }
  }
}

function renderValue(container: HTMLElement, result: QueryResult): void {
  if (result.rows.length === 0 || result.columns.length === 0) {
    container.createEl("p", {
      text: "Query returned no value.",
      cls: "sqlite-poc-muted"
    });
    return;
  }

  container.createEl("div", {
    text: formatCell(result.rows[0][0]),
    cls: "sqlite-poc-block-value"
  });
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  if (value instanceof Uint8Array) {
    return `<blob ${value.byteLength} bytes>`;
  }

  return String(value);
}
