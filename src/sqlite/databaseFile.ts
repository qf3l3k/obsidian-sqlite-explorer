import type { DataAdapter } from "obsidian";
import { applyWal } from "./walOverlay";

const MAX_READ_ATTEMPTS = 3;

/**
 * Reads a database file, including transactions still in its `-wal` file.
 *
 * @param adapter - File access of the vault, which works on desktop and mobile
 * @param path - Vault path of the main database file
 * @returns A database image that sql.js can open
 * @throws {Error} If the file is missing or keeps changing while it is being read
 */
export async function readDatabaseImage(adapter: DataAdapter, path: string): Promise<Uint8Array> {
  for (let attempt = 0; attempt < MAX_READ_ATTEMPTS; attempt++) {
    const before = await adapter.stat(path);
    if (before?.type !== "file") {
      throw new Error(`Database file not found: ${path}`);
    }
    const database = new Uint8Array(await adapter.readBinary(path));
    const wal = await readOptionalFile(adapter, `${path}-wal`);
    const after = await adapter.stat(path);

    // A checkpoint between the two reads would move pages out of the WAL and
    // into the part already read. It also changes the main file, so retry then.
    if (before.mtime === after?.mtime && before.size === after.size) {
      return wal ? applyWal(database, wal) : database;
    }
  }

  throw new Error("The database is being written to by another program. Refresh to try again.");
}

async function readOptionalFile(adapter: DataAdapter, path: string): Promise<Uint8Array | null> {
  if (!(await adapter.exists(path))) return null;
  try {
    return new Uint8Array(await adapter.readBinary(path));
  } catch (error) {
    // SQLite deletes the file when the last connection closes, maybe just now.
    if (!(await adapter.exists(path))) return null;
    throw error;
  }
}
