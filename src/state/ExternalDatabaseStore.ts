import type { DesktopFileSystem } from "../sqlite/desktopFileSystem";

/** An external database as stored with the plugin data, which may be synced. */
export interface ExternalDatabaseEntry {
  id: string;
  /** Unique, ignoring case. Notes refer to the database by this name. */
  name: string;
}

/** File paths by database id. They differ between computers, so they are not synced. */
export type ExternalDatabaseLocations = Record<string, string>;

export interface LocationStorage {
  load(): unknown;
  save(locations: ExternalDatabaseLocations): void;
}

/** Reads external databases from the plugin data, skipping entries that are incomplete. */
export function readExternalDatabases(value: unknown): ExternalDatabaseEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry: Partial<Record<keyof ExternalDatabaseEntry, unknown>> | null): entry is ExternalDatabaseEntry =>
    typeof entry?.id === "string" && typeof entry.name === "string"
  );
}

/** Manages the databases outside the vault and where their files are on this computer. */
export class ExternalDatabaseStore {
  /**
   * @param entries - Databases, which the store changes in place
   * @param persist - Stores the plugin data
   * @param storage - Keeps the file paths on this computer
   * @param fileSystem - Null where files outside the vault cannot be read
   */
  constructor(
    private readonly entries: ExternalDatabaseEntry[],
    private readonly persist: () => Promise<void>,
    private readonly storage: LocationStorage,
    readonly fileSystem: DesktopFileSystem | null
  ) {}

  /** Lists all databases sorted by name. */
  list(): ExternalDatabaseEntry[] {
    return [...this.entries].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
  }

  find(name: string): ExternalDatabaseEntry | null {
    const key = name.trim().toLowerCase();
    return this.entries.find((entry) => entry.name.toLowerCase() === key) ?? null;
  }

  getLocation({ id }: ExternalDatabaseEntry): string | null {
    return this.loadLocations()[id] ?? null;
  }

  isAvailable(name: string): boolean {
    const entry = this.find(name);
    return this.fileSystem !== null && entry !== null && this.getLocation(entry) !== null;
  }

  /**
   * Finds the file of a database.
   *
   * @throws {Error} If it cannot be used here, with a message saying what to do
   */
  locate(name: string): { fileSystem: DesktopFileSystem; path: string } {
    if (!this.fileSystem) {
      throw new Error(`"${name}" is an external database. These only work in the desktop version of Obsidian.`);
    }
    const entry = this.find(name);
    if (!entry) {
      throw new Error(`There is no external database called "${name}". Add it in the settings of SQLite Explorer.`);
    }
    const path = this.getLocation(entry);
    if (!path) {
      throw new Error(`"${entry.name}" has no file on this computer yet. Choose it in the settings of SQLite Explorer.`);
    }
    return { fileSystem: this.fileSystem, path };
  }

  /** Says why a name cannot be used, or returns null if it can. */
  getNameProblem(name: string, current: ExternalDatabaseEntry | null = null): string | null {
    const cleanName = name.trim();
    if (!cleanName) return "Enter a name.";
    if (/[\\/\r\n]/.test(cleanName)) return "The name cannot contain slashes.";
    const other = this.find(cleanName);
    return other && other.id !== current?.id ? "Another external database already has this name." : null;
  }

  async add(name: string, location: string): Promise<void> {
    this.ensureValidName(name);
    const entry = { id: crypto.randomUUID(), name: name.trim() };
    this.entries.push(entry);
    this.saveLocation(entry.id, location);
    await this.persist();
  }

  async update(current: ExternalDatabaseEntry, name: string, location: string): Promise<void> {
    this.ensureValidName(name, current);
    const entry = this.entries.find(({ id }) => id === current.id);
    if (!entry) throw new Error("This external database was removed.");
    entry.name = name.trim();
    this.saveLocation(entry.id, location);
    await this.persist();
  }

  async remove({ id }: ExternalDatabaseEntry): Promise<void> {
    const index = this.entries.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    this.entries.splice(index, 1);
    this.saveLocation(id, null);
    await this.persist();
  }

  private ensureValidName(name: string, current: ExternalDatabaseEntry | null = null): void {
    const problem = this.getNameProblem(name, current);
    if (problem) throw new Error(problem);
  }

  private loadLocations(): ExternalDatabaseLocations {
    const value = this.storage.load();
    return value && typeof value === "object" ? value as ExternalDatabaseLocations : {};
  }

  private saveLocation(id: string, location: string | null): void {
    const locations = { ...this.loadLocations() };
    if (location === null) delete locations[id];
    else locations[id] = location;
    this.storage.save(locations);
  }
}
