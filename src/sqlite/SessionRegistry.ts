import type { SqliteService, SqliteDatabaseSession } from "./SqliteService";

interface RegistryEntry {
  promise: Promise<SqliteDatabaseSession>;
  refCount: number;
}

/**
 * Shares open database sessions across concurrent consumers (e.g. multiple
 * sqlite-query blocks in the same note pointing at the same file).
 *
 * acquire() returns a promise for a session and increments a ref count.
 * release() decrements the ref count; when it reaches zero the session is
 * closed and the entry is removed so the next acquire opens a fresh copy.
 *
 * The promise is stored (not the resolved session) so that concurrent
 * acquire() calls for the same path wait on a single file-read operation
 * rather than each starting their own.
 */
export class SessionRegistry {
  private readonly entries = new Map<string, RegistryEntry>();

  constructor(private readonly service: SqliteService) {}

  async acquire(vaultPath: string): Promise<SqliteDatabaseSession> {
    let entry = this.entries.get(vaultPath);

    if (!entry) {
      const promise = this.service.openDatabasePath(vaultPath).catch((error: unknown) => {
        // Remove the failed entry so the next acquire starts a fresh open.
        this.entries.delete(vaultPath);
        throw error;
      });
      entry = { promise, refCount: 0 };
      this.entries.set(vaultPath, entry);
    }

    entry.refCount++;
    return entry.promise;
  }

  release(vaultPath: string): void {
    const entry = this.entries.get(vaultPath);
    if (!entry) return;

    entry.refCount--;

    if (entry.refCount <= 0) {
      entry.promise.then((s) => s.close()).catch(() => {});
      this.entries.delete(vaultPath);
    }
  }

  closeAll(): void {
    for (const entry of this.entries.values()) {
      entry.promise.then((s) => s.close()).catch(() => {});
    }
    this.entries.clear();
  }
}
