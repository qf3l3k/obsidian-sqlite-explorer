import type { SqlParameters, SqlParameterValue } from "../sqlite/SqliteService";

/**
 * Collects the values a note offers to its queries as `:name` parameters:
 * its properties, plus `note_name`, `note_path` and `note_folder`.
 *
 * @param notePath - Vault path of the note containing the query
 * @param properties - The note's properties, if it has any
 */
export function buildNoteParameters(
  notePath: string,
  properties: Record<string, unknown> | undefined
): SqlParameters {
  const parameters = new Map<string, SqlParameterValue>();
  for (const [name, value] of Object.entries(properties ?? {})) {
    parameters.set(toParameterName(name), toParameterValue(value));
  }

  const separator = notePath.lastIndexOf("/");
  parameters.set("note_path", notePath);
  parameters.set("note_folder", separator < 0 ? "" : notePath.slice(0, separator));
  parameters.set("note_name", notePath.slice(separator + 1).replace(/\.md$/i, ""));
  return parameters;
}

// Property names may contain spaces and hyphens, SQL parameters may not.
function toParameterName(propertyName: string): string {
  return propertyName.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function toParameterValue(value: unknown): SqlParameterValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") return unwrapLink(value);
  // Lists become JSON so that queries can expand them with json_each().
  return JSON.stringify(Array.isArray(value) ? value.map(unwrapListItem) : value);
}

function unwrapListItem(item: unknown): unknown {
  return typeof item === "string" ? unwrapLink(item) : item;
}

// "[[Servers/web-01|Web]]" -> "Servers/web-01"
function unwrapLink(value: string): string {
  return /^\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|[^[\]]*)?\]\]$/.exec(value.trim())?.[1].trim() ?? value;
}
