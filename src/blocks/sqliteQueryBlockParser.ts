const VIEW_MODES = ["table", "list", "value", "bar", "line"] as const;

export type SqliteQueryViewMode = (typeof VIEW_MODES)[number];
export type SqliteQueryRefreshMode = "manual" | "auto";

export interface SqliteQueryBlock {
  source: string;
  view: SqliteQueryViewMode;
  refresh: SqliteQueryRefreshMode;
  /** Result columns whose values link to notes. */
  links: string[];
  sql: string;
}

export function parseSqliteQueryBlock(source: string): SqliteQueryBlock {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const fields = new Map<string, string>();

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) {
      continue;
    }

    const match = /^([a-zA-Z_][a-zA-Z0-9_-]*):\s*(.*)$/.exec(line);
    if (!match) {
      throw new Error(`Invalid sqlite-query line: ${line}`);
    }

    const [, rawKey, rawValue] = match;
    const key = rawKey.toLowerCase();

    if (rawValue === "|") {
      const blockLines: string[] = [];
      index += 1;

      while (index < lines.length) {
        const blockLine = lines[index];
        if (/^\s/.test(blockLine) || blockLine === "") {
          blockLines.push(blockLine.replace(/^\s{2}/, ""));
          index += 1;
          continue;
        }

        index -= 1;
        break;
      }

      fields.set(key, blockLines.join("\n").trim());
      continue;
    }

    fields.set(key, rawValue.trim());
  }

  const sourcePath = fields.get("source");
  if (!sourcePath) {
    throw new Error("sqlite-query block requires a source field.");
  }

  const sql = fields.get("sql");
  if (!sql) {
    throw new Error("sqlite-query block requires a sql field.");
  }

  const requestedView = (fields.get("view") ?? "table").toLowerCase();
  const view = VIEW_MODES.find((mode) => mode === requestedView);
  if (!view) {
    throw new Error(`sqlite-query view must be one of: ${VIEW_MODES.join(", ")}.`);
  }

  const refresh = (fields.get("refresh") ?? "manual").toLowerCase();
  if (refresh !== "manual" && refresh !== "auto") {
    throw new Error("sqlite-query refresh must be one of: manual, auto.");
  }

  const links = (fields.get("links") ?? "").split(",").map((name) => name.trim()).filter(Boolean);

  return {
    source: sourcePath,
    view,
    refresh,
    links,
    sql
  };
}
