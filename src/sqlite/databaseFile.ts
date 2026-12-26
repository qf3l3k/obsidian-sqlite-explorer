import { promises as fs } from "node:fs";
import { applyWal } from "./walOverlay";

const MAX_READ_ATTEMPTS = 3;

/**
 * Reads a database file, including transactions still in its `-wal` file.
 *
 * @param absolutePath - Path to the main database file
 * @returns A database image that sql.js can open
 * @throws {Error} If the file keeps changing while it is being read
 */
export async function readDatabaseImage(absolutePath: string): Promise<Uint8Array> {
  for (let attempt = 0; attempt < MAX_READ_ATTEMPTS; attempt++) {
    const before = await fs.stat(absolutePath);
    const database = await fs.readFile(absolutePath);
    const wal = await readOptionalFile(`${absolutePath}-wal`);
    const after = await fs.stat(absolutePath);

    // A checkpoint between the two reads would move pages out of the WAL and
    // into the part already read. It also changes the main file, so retry then.
    if (before.mtimeMs === after.mtimeMs && before.size === after.size) {
      return wal ? applyWal(database, wal) : database;
    }
  }

  throw new Error("The database is being written to by another program. Refresh to try again.");
}

async function readOptionalFile(path: string): Promise<Uint8Array | null> {
  try {
    return await fs.readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
