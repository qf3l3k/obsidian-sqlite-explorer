import { normalizePath, type App } from "obsidian";
import { getExternalName } from "../sqlite/externalPath";
import type { QueryResult } from "../sqlite/SqliteService";
import type { SqlValue } from "sql.js";

export async function copyResultAsMarkdownTable(result: QueryResult): Promise<void> {
  await navigator.clipboard.writeText(toMarkdownTable(result));
}

export async function exportResultAsCsv(
  app: App,
  databasePath: string,
  result: QueryResult,
  label = "query-result"
): Promise<string> {
  const folder = databasePath.includes("/") ? databasePath.slice(0, databasePath.lastIndexOf("/")) : "";
  const fileName = buildExportFileName(databasePath, label);
  const targetPath = normalizePath(folder ? `${folder}/${fileName}` : fileName);
  const uniquePath = await getUniqueVaultPath(app, targetPath);
  await app.vault.create(uniquePath, toCsv(result));
  return uniquePath;
}

function toMarkdownTable(result: QueryResult): string {
  if (result.columns.length === 0) {
    return "_No columns returned._";
  }

  const lines = [
    `| ${result.columns.map(escapeMarkdownCell).join(" | ")} |`,
    `| ${result.columns.map(() => "---").join(" | ")} |`
  ];

  if (result.rows.length === 0) {
    lines.push(`| ${result.columns.map((_, index) => (index === 0 ? "_No rows_" : "")).join(" | ")} |`);
    return lines.join("\n");
  }

  for (const row of result.rows) {
    lines.push(`| ${row.map((value) => escapeMarkdownCell(formatCellAsText(value))).join(" | ")} |`);
  }

  return lines.join("\n");
}

function toCsv(result: QueryResult): string {
  const rows = [result.columns, ...result.rows.map((row) => row.map((value) => formatCellAsText(value)))];
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function buildExportFileName(databasePath: string, label: string): string {
  // Names of external databases may contain characters that files cannot have.
  const dbName = getExternalName(databasePath)?.replace(/[:*?"<>|#^[\]]/g, "-")
    ?? databasePath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "sqlite";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeLabel = label.replace(/[^a-z0-9_-]+/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "result";
  return `${dbName}-${safeLabel}-${timestamp}.csv`;
}

async function getUniqueVaultPath(app: App, candidate: string): Promise<string> {
  if (!(await app.vault.adapter.exists(candidate))) {
    return candidate;
  }

  const dotIndex = candidate.lastIndexOf(".");
  const base = dotIndex >= 0 ? candidate.slice(0, dotIndex) : candidate;
  const ext = dotIndex >= 0 ? candidate.slice(dotIndex) : "";

  let counter = 1;
  while (await app.vault.adapter.exists(`${base}-${counter}${ext}`)) {
    counter += 1;
  }

  return `${base}-${counter}${ext}`;
}

/**
 * Formats a cell value as plain text for export and embedding.
 * Exported so that other modules (embed, copy) can share this representation.
 */
export function formatCellAsText(value: SqlValue): string {
  if (value === null || value === undefined) {
    return "";
  }

  if (value instanceof Uint8Array) {
    return `<blob ${value.byteLength} bytes>`;
  }

  return `${value}`;
}

/** Escapes text for use in a Markdown table cell. */
export function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, "\"\"")}"`;
  }

  return value;
}
