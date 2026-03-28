import type { TableSchema } from "../sqlite/SqliteService";

export function renderSchemaPanel(container: HTMLElement, schema: TableSchema): void {
  const panel = container.createDiv({ cls: "sqlite-poc-schema" });
  const header = panel.createDiv({ cls: "sqlite-poc-schema-header" });
  header.createEl("h4", {
    text: `Schema: ${schema.tableName}`,
    cls: "sqlite-poc-schema-title"
  });
  const summary = header.createDiv({ cls: "sqlite-poc-schema-summary" });
  const countPill = summary.createDiv({ cls: "sqlite-poc-meta-pill" });
  countPill.createEl("span", {
    text: "Columns",
    cls: "sqlite-poc-meta-pill-label"
  });
  countPill.createEl("span", {
    text: String(schema.columns.length),
    cls: "sqlite-poc-meta-pill-value"
  });

  panel.createEl("pre", {
    text: schema.sql,
    cls: "sqlite-poc-schema-query"
  });

  if (schema.error) {
    panel.createEl("p", {
      text: `Could not inspect schema: ${schema.error}`,
      cls: "sqlite-poc-muted"
    });
    return;
  }

  if (schema.columns.length === 0) {
    panel.createEl("p", {
      text: "No schema details were returned for this table.",
      cls: "sqlite-poc-muted"
    });
    return;
  }

  const gridWrap = panel.createDiv({ cls: "sqlite-poc-schema-grid-wrap" });
  const table = gridWrap.createEl("table", { cls: "sqlite-poc-schema-table" });
  const thead = table.createEl("thead");
  const headRow = thead.createEl("tr");

  for (const label of ["Column", "Type", "PK", "Not Null", "Default"]) {
    headRow.createEl("th", { text: label });
  }

  const tbody = table.createEl("tbody");
  for (const column of schema.columns) {
    const row = tbody.createEl("tr");
    row.createEl("td", { text: column.name || "-" });
    row.createEl("td", { text: column.type || "-" });
    row.createEl("td", { text: column.primaryKey ? "Yes" : "" });
    row.createEl("td", { text: column.notNull ? "Yes" : "" });
    row.createEl("td", { text: column.defaultValue ?? "" });
  }
}
