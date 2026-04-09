import type { TableSchema } from "../sqlite/SqliteService";

export function renderSchemaPanel(container: HTMLElement, schema: TableSchema): void {
  const panel = container.createDiv({ cls: "sqlite-schema" });
  const header = panel.createDiv({ cls: "sqlite-schema-header" });
  header.createEl("h4", {
    text: `Schema: ${schema.tableName}`,
    cls: "sqlite-schema-title"
  });
  const summary = header.createDiv({ cls: "sqlite-schema-summary" });
  const countPill = summary.createDiv({ cls: "sqlite-meta-pill" });
  countPill.createEl("span", {
    text: "Columns",
    cls: "sqlite-meta-pill-label"
  });
  countPill.createEl("span", {
    text: String(schema.columns.length),
    cls: "sqlite-meta-pill-value"
  });

  panel.createEl("pre", {
    text: schema.sql,
    cls: "sqlite-schema-query"
  });

  if (schema.error) {
    panel.createEl("p", {
      text: `Could not inspect schema: ${schema.error}`,
      cls: "sqlite-muted"
    });
    return;
  }

  if (schema.columns.length === 0) {
    panel.createEl("p", {
      text: "No schema details were returned for this table.",
      cls: "sqlite-muted"
    });
    return;
  }

  const gridWrap = panel.createDiv({ cls: "sqlite-schema-grid-wrap" });
  const table = gridWrap.createEl("table", { cls: "sqlite-schema-table" });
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
