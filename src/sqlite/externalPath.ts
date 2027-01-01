const EXTERNAL_PREFIX = "external:";

/** Reads the name from `external:<name>`, or returns null for a vault path. */
export function getExternalName(databasePath: string): string | null {
  if (!databasePath.toLowerCase().startsWith(EXTERNAL_PREFIX)) return null;
  return databasePath.slice(EXTERNAL_PREFIX.length).trim();
}

/** Builds the path that stands for an external database in notes and saved queries. */
export function toExternalPath(name: string): string {
  return `${EXTERNAL_PREFIX}${name}`;
}
