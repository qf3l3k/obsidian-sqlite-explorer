export interface SavedQuery {
  /** Unique within its database, ignoring case. */
  name: string;
  /** Vault path of the database the query belongs to. */
  databasePath: string;
  sql: string;
  /** ISO 8601 date and time. */
  createdAt: string;
}

/** Reads saved queries from the plugin data, skipping entries that are incomplete. */
export function readSavedQueries(value: unknown): SavedQuery[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry: Partial<Record<keyof SavedQuery, unknown>> | null): entry is SavedQuery =>
    [entry?.name, entry?.databasePath, entry?.sql, entry?.createdAt].every((field) => typeof field === "string")
  );
}

/** Manages the queries saved by the user. Changes are stored right away. */
export class SavedQueryStore {
  /**
   * @param queries - Saved queries, which the store changes in place
   * @param persist - Stores the plugin data. Called after every change
   */
  constructor(private readonly queries: SavedQuery[], private readonly persist: () => Promise<void>) {}

  /** Lists all queries sorted by name. */
  list(): SavedQuery[] {
    return [...this.queries].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
      || a.databasePath.localeCompare(b.databasePath)
    );
  }

  find(databasePath: string, name: string): SavedQuery | null {
    const key = name.trim().toLowerCase();
    return this.queries.find((query) => query.databasePath === databasePath && query.name.toLowerCase() === key) ?? null;
  }

  /** Saves a query, replacing the one with the same name. */
  async save(databasePath: string, name: string, sql: string): Promise<void> {
    const cleanName = this.cleanName(name);
    const cleanSql = sql.trim();
    if (!cleanSql) throw new Error("There is no query to save.");

    const existing = this.find(databasePath, cleanName);
    if (existing) {
      existing.name = cleanName;
      existing.sql = cleanSql;
    } else {
      this.queries.push({ name: cleanName, databasePath, sql: cleanSql, createdAt: new Date().toISOString() });
    }
    await this.persist();
  }

  async rename(databasePath: string, name: string, newName: string): Promise<void> {
    const query = this.find(databasePath, name);
    if (!query) throw new Error(`Saved query not found: ${name}`);

    const cleanName = this.cleanName(newName);
    const other = this.find(databasePath, cleanName);
    if (other && other !== query) throw new Error(`Another query for this database is already called "${other.name}".`);

    query.name = cleanName;
    await this.persist();
  }

  async delete(databasePath: string, name: string): Promise<void> {
    const query = this.find(databasePath, name);
    if (!query) return;
    this.queries.splice(this.queries.indexOf(query), 1);
    await this.persist();
  }

  /** Follows a database, or a folder containing databases, to its new path. */
  async movePath(oldPath: string, newPath: string): Promise<void> {
    const moved = this.queries.filter(({ databasePath }) =>
      databasePath === oldPath || databasePath.startsWith(`${oldPath}/`)
    );
    if (moved.length === 0) return;

    for (const query of moved) {
      const target = newPath + query.databasePath.slice(oldPath.length);
      // Queries of a deleted database may still use the new path and the same name.
      let { name } = query;
      for (let count = 2; this.find(target, name); count++) name = `${query.name} (${count})`;
      query.name = name;
      query.databasePath = target;
    }
    await this.persist();
  }

  private cleanName(name: string): string {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("A saved query needs a name.");
    return cleanName;
  }
}
