import { TFile, normalizePath } from "obsidian";
import type { App, MarkdownSectionInformation } from "obsidian";
import type { QueryResult, SqlParameters } from "../sqlite/SqliteService";
import type { SqliteQueryBlock } from "./sqliteQueryBlockParser";
import type { NoteLinks } from "./noteLinks";

export async function embedSqliteQuerySnapshot(
  app: App,
  sourcePath: string,
  section: MarkdownSectionInformation,
  block: SqliteQueryBlock,
  resolvedSource: string,
  result: QueryResult,
  parameters: SqlParameters,
  links: NoteLinks
): Promise<void> {
  const file = app.vault.getAbstractFileByPath(normalizePath(sourcePath));
  if (!(file instanceof TFile)) {
    throw new Error("Could not locate the source note for embedding.");
  }

  const current = await app.vault.read(file);
  const replacement = buildEmbeddedMarkdown(block, resolvedSource, result, parameters, links);
  const updated = replaceSection(current, section, replacement);
  await app.vault.modify(file, updated);
}

function buildEmbeddedMarkdown(
  block: SqliteQueryBlock,
  resolvedSource: string,
  result: QueryResult,
  parameters: SqlParameters,
  links: NoteLinks
): string {
  const timestamp = new Date().toISOString();
  const parts = [
    "> [!info] Embedded SQLite Query",
    `> Source: \`${resolvedSource}\``,
    `> View: \`${block.view}\``,
    `> Embedded: \`${timestamp}\``,
    ...[...parameters].map(([name, value]) => `> Parameter: \`:${name} = ${JSON.stringify(value).replace(/`/g, "'")}\``),
    "> SQL:",
    "> ```sql",
    ...block.sql.split("\n").map((line) => `> ${line}`),
    "> ```",
    "",
    renderMarkdownResult(block.view, result, links)
  ];

  return parts.join("\n").trim();
}

function renderMarkdownResult(view: SqliteQueryBlock["view"], result: QueryResult, links: NoteLinks): string {
  switch (view) {
    case "list":
      return renderList(result, links);
    case "value":
      return renderValue(result, links);
    case "table":
    default:
      return renderTable(result, links);
  }
}

function renderTable(result: QueryResult, links: NoteLinks): string {
  if (result.columns.length === 0) {
    return "_No columns returned._";
  }

  const lines = [
    `| ${result.columns.join(" | ")} |`,
    `| ${result.columns.map(() => "---").join(" | ")} |`
  ];

  if (result.rows.length === 0) {
    lines.push(`| ${result.columns.map((_, index) => (index === 0 ? "_No rows_" : "")).join(" | ")} |`);
    return lines.join("\n");
  }

  for (const row of result.rows) {
    lines.push(`| ${row.map((value, index) => escapeMarkdownTableCell(links.toMarkdown(value, index))).join(" | ")} |`);
  }

  return lines.join("\n");
}

function renderList(result: QueryResult, links: NoteLinks): string {
  if (result.rows.length === 0) {
    return "_No rows returned._";
  }

  return result.rows
    .map((row) => {
      const lines = ["-"];
      for (let index = 0; index < result.columns.length; index++) {
        lines.push(`  - **${result.columns[index]}**: ${links.toMarkdown(row[index], index)}`);
      }
      return lines.join("\n");
    })
    .join("\n");
}

function renderValue(result: QueryResult, links: NoteLinks): string {
  if (result.rows.length === 0 || result.columns.length === 0) {
    return "_No value returned._";
  }

  return `**${links.toMarkdown(result.rows[0][0], 0)}**`;
}

function replaceSection(content: string, section: MarkdownSectionInformation, replacement: string): string {
  const normalizedContent = content.replace(/\r\n/g, "\n");
  const lines = normalizedContent.split("\n");
  const replacementLines = replacement.split("\n");

  const exclusiveCandidate = lines.slice(section.lineStart, section.lineEnd).join("\n");
  if (exclusiveCandidate === section.text) {
    lines.splice(section.lineStart, section.lineEnd - section.lineStart, ...replacementLines);
    return lines.join("\n");
  }

  const inclusiveCandidate = lines.slice(section.lineStart, section.lineEnd + 1).join("\n");
  if (inclusiveCandidate === section.text) {
    lines.splice(section.lineStart, section.lineEnd - section.lineStart + 1, ...replacementLines);
    return lines.join("\n");
  }

  const index = normalizedContent.indexOf(section.text);
  if (index >= 0) {
    return `${normalizedContent.slice(0, index)}${replacement}${normalizedContent.slice(index + section.text.length)}`;
  }

  throw new Error("Could not map the rendered sqlite-query block back to the note source.");
}

function escapeMarkdownTableCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
}
