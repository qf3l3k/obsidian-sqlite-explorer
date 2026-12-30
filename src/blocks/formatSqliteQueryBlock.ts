/**
 * Writes a `sqlite-query` block that can be pasted into any note.
 *
 * @param databasePath - Vault path of the database file
 * @param sql - The query to run in the block
 * @returns The block as Markdown, including its fence
 */
export function formatSqliteQueryBlock(databasePath: string, sql: string): string {
  // A fence must be longer than any run of backticks inside it.
  const longestRun = Math.max(0, ...(sql.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  // The leading slash makes the path independent of the note's folder.
  const lines = [`source: /${databasePath}`, "sql: |", ...sql.trim().split(/\r?\n/).map((line) => `  ${line}`)];
  return [`${fence}sqlite-query`, ...lines, fence, ""].join("\n");
}
