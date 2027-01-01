import type { Database, SqlJsStatic } from "sql.js";
import type { DesktopFileSystem } from "./desktopFileSystem";
import type { DatabaseReader } from "./SqliteService";
import { hideWalMode, indexWal, type WalIndex } from "./walOverlay";

// Another program may write to the file while it is read, and its locks are not
// visible from here. So every read is checked afterwards, and repeated if the
// part of the file it relied on has changed.
//
// - Without a WAL, a program changes the file itself. Its rollback journal exists
//   while it does, and every commit changes a counter in the file header.
// - With a WAL, commits are only appended to the WAL, which does not disturb a
//   read. Copying them into the main file (a checkpoint) or restarting the WAL does.
//
// A program using `journal_mode = MEMORY` or `OFF` leaves no sign of an unfinished
// change, so that case cannot be detected.

const DATABASE_MAGIC = "SQLite format 3\0";
const DATABASE_HEADER_SIZE = 100;
const JOURNAL_MAGIC = "d9d505f920a163d7";
const WAL_HEADER_SIZE = 32;
const WAL_FRAME_HEADER_SIZE = 24;
// Position of the number of WAL frames that checkpoints have started to copy.
const SHM_CHECKPOINT_OFFSET = 128;
const BUSY_RETRY_MS = 1000;

export interface ExternalDatabaseFile {
  fileSystem: DesktopFileSystem;
  path: string;
  /** Returns how long one query may take. */
  getTimeLimitMs: () => number;
}

export class QueryTimeoutError extends Error {
  constructor(timeLimitMs: number) {
    super(
      `Stopped after ${Math.round(timeLimitMs / 1000)} seconds, because Obsidian is frozen while a query runs. ` +
      "Use a narrower query, add an index to the database, or raise the time limit in the settings."
    );
  }
}

/**
 * Checks that a file can be used as an external database.
 *
 * @throws {Error} If the file is missing or not a SQLite database
 */
export function checkDatabaseFile(fileSystem: DesktopFileSystem, path: string): void {
  const file = openFile(fileSystem, path);
  try {
    checkMagic(readPart(fileSystem, file, 0, DATABASE_HEADER_SIZE), path);
  } finally {
    fileSystem.closeSync(file);
  }
}

/** Describes the state of a database file and its WAL. It changes whenever one of them is written. */
export function getChangeToken(fileSystem: DesktopFileSystem, path: string): string {
  return [path, `${path}-wal`].map((name) => {
    try {
      const { size, mtimeNs } = fileSystem.statSync(name, { bigint: true });
      return `${size}:${mtimeNs}`;
    } catch {
      return "";
    }
  }).join("|");
}

/** Reads a database file in parts, without loading it into memory. */
export class ExternalDatabaseReader implements DatabaseReader {
  private database: Database | null = null;
  private snapshot: FileSnapshot | null = null;

  constructor(private readonly sqlJs: SqlJsStatic, private readonly file: ExternalDatabaseFile) {
    // Fails early if the file cannot be used.
    this.read((database) => database.exec("SELECT COUNT(*) FROM sqlite_master"));
  }

  read<T>(action: (database: Database) => T, timeLimitMs = Number.POSITIVE_INFINITY): T {
    const limit = Math.min(timeLimitMs, this.file.getTimeLimitMs());
    const startedAt = performance.now();
    do {
      const attempt = this.tryRead(action, limit, startedAt + limit);
      if (attempt) return attempt.value;
    } while (performance.now() - startedAt < BUSY_RETRY_MS);

    throw new Error(
      "Another program is changing the database, or stopped while changing it. Refresh to try again. " +
      "If this message stays, open the database once in the program it belongs to."
    );
  }

  refresh(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  close(): void {
    try {
      this.database?.close();
    } finally {
      this.database = null;
      this.snapshot = null;
    }
  }

  // Returns null if the file was changed meanwhile. The files are only open
  // during this call, so that other programs can replace or delete them.
  private tryRead<T>(action: (database: Database) => T, limit: number, deadline: number): { value: T } | null {
    const { fileSystem, path } = this.file;
    const files = new DatabaseFiles(fileSystem, path);
    try {
      if (files.isBeingWritten()) return null;
      if (!this.database || !this.snapshot?.isLatest(files)) {
        this.close();
        this.snapshot = new FileSnapshot(files);
      }
      const { snapshot } = this;
      if (!snapshot) return null;

      snapshot.startReading(files, deadline);
      let result: { value: T } | null = null;
      let failure: unknown = null;
      try {
        this.database ??= this.open(snapshot);
        result = { value: action(this.database) };
      } catch (error) {
        failure = error;
      }

      const isIntact = snapshot.isIntact(files);
      if (isIntact && result && !snapshot.readFailure) return result;

      // SQLite may have kept pages that are wrong.
      const { readFailure } = snapshot;
      const isStopped = readFailure === "timeout";
      if (!isIntact || readFailure) this.close();
      if (isStopped) throw new QueryTimeoutError(limit);
      if (!isIntact) return null;
      throw readFailure ?? failure;
    } finally {
      files.close();
    }
  }

  private open(snapshot: FileSnapshot): Database {
    // sql.js only uses these members of the bytes it is given, and only for parts
    // longer than 8 bytes. This is not documented, so the tests cover it.
    const database = new this.sqlJs.Database(snapshot as unknown as Uint8Array);
    database.exec("PRAGMA query_only = ON");
    return database;
  }
}

/** The open database file and the files SQLite keeps next to it. */
class DatabaseFiles {
  readonly main: number;
  readonly wal: number | null;
  private readonly path: string;

  constructor(readonly fileSystem: DesktopFileSystem, path: string) {
    this.main = openFile(fileSystem, path);
    try {
      // SQLite puts the other files next to the real file if this is a link.
      this.path = fileSystem.realpathSync(path);
      this.wal = openOptionalFile(fileSystem, `${this.path}-wal`);
    } catch (error) {
      fileSystem.closeSync(this.main);
      throw error;
    }
  }

  close(): void {
    this.fileSystem.closeSync(this.main);
    if (this.wal !== null) this.fileSystem.closeSync(this.wal);
  }

  /** The journal of an unfinished change starts with a fixed value. */
  isBeingWritten(): boolean {
    return toHex(this.readSideFile("-journal", 0, JOURNAL_MAGIC.length / 2)) === JOURNAL_MAGIC;
  }

  /** Changes when the main file is written, or replaced by another one. */
  describeMain(): string {
    const { ino, size, mtimeNs } = this.fileSystem.fstatSync(this.main, { bigint: true });
    const current = this.fileSystem.statSync(this.path, { bigint: true });
    return [current.ino, ino, size, mtimeNs, toHex(this.readMain(0, DATABASE_HEADER_SIZE))].join();
  }

  /** Changes when the WAL is restarted. */
  describeWal(): string {
    return toHex(this.readSideFile("-wal", 0, WAL_HEADER_SIZE));
  }

  countCheckpointedFrames(): number {
    const bytes = this.readSideFile("-shm", SHM_CHECKPOINT_OFFSET, 4);
    return bytes.byteLength < 4 ? 0 : new DataView(bytes.buffer).getUint32(0, true);
  }

  readMain(offset: number, length: number): Uint8Array {
    return readPart(this.fileSystem, this.main, offset, length);
  }

  readWal(offset: number, length: number): Uint8Array {
    return this.wal === null ? new Uint8Array(0) : readPart(this.fileSystem, this.wal, offset, length);
  }

  // Opened again each time, because these files come and go.
  private readSideFile(suffix: string, offset: number, length: number): Uint8Array {
    const file = openOptionalFile(this.fileSystem, `${this.path}${suffix}`);
    if (file === null) return new Uint8Array(0);
    try {
      return readPart(this.fileSystem, file, offset, length);
    } finally {
      this.fileSystem.closeSync(file);
    }
  }
}

/** One state of the database. Looks like an array of its bytes to sql.js. */
class FileSnapshot {
  readonly length: number;
  /** Why reading stopped. SQLite gets empty pages from then on. */
  readFailure: unknown = null;
  private readonly mainState: string;
  private readonly walState: string;
  private readonly wal: WalIndex | null;
  private readonly frameAfterWal: string;
  private deadline = Number.POSITIVE_INFINITY;

  constructor(private files: DatabaseFiles) {
    checkMagic(files.readMain(0, DATABASE_HEADER_SIZE), "This file");
    this.mainState = files.describeMain();
    // Taken from the open file, which is the one read below, in case it was just replaced.
    this.walState = toHex(files.readWal(0, WAL_HEADER_SIZE));

    // Remembers what followed the last valid frame when it was read, so that a
    // commit right afterwards is noticed.
    let lastRead = new Uint8Array(0);
    const index = indexWal((offset, length) => {
      const bytes = files.readWal(offset, length);
      lastRead = bytes.slice(0, WAL_FRAME_HEADER_SIZE);
      return bytes;
    });
    this.frameAfterWal = toHex(lastRead);
    this.wal = index;
    this.length = index && index.pageCount > 0
      ? index.pageCount * index.pageSize
      : Number(files.fileSystem.fstatSync(files.main, { bigint: true }).size);
  }

  startReading(files: DatabaseFiles, deadline: number): void {
    this.files = files;
    this.deadline = deadline;
    this.readFailure = null;
  }

  /** Whether everything this state consists of is still there. */
  isIntact(files: DatabaseFiles): boolean {
    return !files.isBeingWritten()
      && files.describeMain() === this.mainState
      && files.describeWal() === this.walState
      && (!this.wal || files.countCheckpointedFrames() <= this.wal.frameCount);
  }

  /** Whether this state is intact and nothing was committed after it. */
  isLatest(files: DatabaseFiles): boolean {
    if (!this.isIntact(files)) return false;
    if (!this.wal) return true;
    const end = WAL_HEADER_SIZE + this.wal.frameCount * (WAL_FRAME_HEADER_SIZE + this.wal.pageSize);
    return toHex(files.readWal(end, WAL_FRAME_HEADER_SIZE)) === this.frameAfterWal;
  }

  slice(start: number, end: number): Uint8Array {
    return this.subarray(start, end) as Uint8Array;
  }

  subarray(start: number, end: number): Uint8Array | this {
    // sql.js asks for everything once, to keep it as the contents of its file.
    if (start === 0 && end === this.length) return this;

    const bytes = new Uint8Array(end - start);
    if (this.readFailure) return bytes;
    // An error must not pass through SQLite, which could not clean up then. Empty
    // pages make it report a damaged database, and tryRead() replaces that message.
    if (performance.now() > this.deadline) {
      this.readFailure = "timeout";
      return bytes;
    }
    try {
      this.fill(bytes, start);
      hideWalMode(bytes, start);
    } catch (error) {
      this.readFailure = error ?? new Error("The database file could not be read.");
    }
    return bytes;
  }

  private fill(bytes: Uint8Array, start: number): void {
    const { files, wal } = this;
    if (!wal || wal.pageCount === 0) {
      bytes.set(files.readMain(start, bytes.byteLength));
      return;
    }

    for (let done = 0; done < bytes.byteLength;) {
      const position = start + done;
      const page = Math.floor(position / wal.pageSize) + 1;
      const offsetInPage = position % wal.pageSize;
      const length = Math.min(wal.pageSize - offsetInPage, bytes.byteLength - done);
      const walOffset = wal.pages.get(page);
      bytes.set(
        walOffset === undefined ? files.readMain(position, length) : files.readWal(walOffset + offsetInPage, length),
        done
      );
      done += length;
    }
  }
}

function openFile(fileSystem: DesktopFileSystem, path: string): number {
  const file = openOptionalFile(fileSystem, path);
  if (file === null) throw new Error(`Database file not found: ${path}`);
  return file;
}

function openOptionalFile(fileSystem: DesktopFileSystem, path: string): number | null {
  try {
    return fileSystem.openSync(path, "r");
  } catch (error) {
    if ((error as { code?: string } | null)?.code === "ENOENT") return null;
    throw error;
  }
}

function readPart(fileSystem: DesktopFileSystem, file: number, offset: number, length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let done = 0;
  while (done < length) {
    const count = fileSystem.readSync(file, bytes, done, length - done, offset + done);
    if (count === 0) return bytes.slice(0, done);
    done += count;
  }
  return bytes;
}

function checkMagic(header: Uint8Array, name: string): void {
  if (String.fromCharCode(...header.subarray(0, DATABASE_MAGIC.length)) !== DATABASE_MAGIC) {
    throw new Error(`${name} is not a SQLite database, or it is encrypted.`);
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
