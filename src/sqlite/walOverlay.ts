// Reads the write-ahead log of a SQLite database.
// sql.js only sees the main file, so without this, transactions that have not
// been checkpointed yet are silently missing.
// Format reference: https://www.sqlite.org/fileformat2.html#the_write_ahead_log

const WAL_HEADER_SIZE = 32;
const FRAME_HEADER_SIZE = 24;
const WAL_MAGIC_LITTLE_ENDIAN = 0x377f0682;
const WAL_MAGIC_BIG_ENDIAN = 0x377f0683;
const WRITE_VERSION_OFFSET = 18;
const READ_VERSION_OFFSET = 19;
const ROLLBACK_JOURNAL_VERSION = 1;

type Checksum = [number, number];

/** Where the committed pages of a WAL are. */
export interface WalIndex {
  pageSize: number;
  /** Number of pages in the database after the last commit. 0 if there is no commit. */
  pageCount: number;
  /** Page number -> offset of its newest committed content within the WAL. */
  pages: Map<number, number>;
  /** Number of valid frames, including those not committed yet. */
  frameCount: number;
}

/**
 * Finds the committed pages in a WAL.
 *
 * Like SQLite's own recovery, reading stops at the first frame with a wrong
 * salt or checksum, and frames after the last commit are ignored.
 *
 * @param read - Reads a part of the WAL. Returns fewer bytes at the end of the file
 * @returns The index, or null if this is not a valid WAL
 */
export function indexWal(read: (offset: number, length: number) => Uint8Array): WalIndex | null {
  const header = read(0, WAL_HEADER_SIZE);
  if (header.byteLength < WAL_HEADER_SIZE) return null;

  const headerView = toView(header);
  const magic = headerView.getUint32(0);
  if (magic !== WAL_MAGIC_LITTLE_ENDIAN && magic !== WAL_MAGIC_BIG_ENDIAN) return null;

  const isLittleEndian = magic === WAL_MAGIC_LITTLE_ENDIAN;
  const pageSize = headerView.getUint32(8);
  const isValidPageSize = pageSize >= 512 && pageSize <= 65536 && (pageSize & (pageSize - 1)) === 0;
  if (!isValidPageSize) return null;

  const salt1 = headerView.getUint32(16);
  const salt2 = headerView.getUint32(20);
  let checksum = extendChecksum([0, 0], headerView, 0, 24, isLittleEndian);
  if (!matchesChecksum(checksum, headerView, 24)) return null;

  const index: WalIndex = { pageSize, pageCount: 0, pages: new Map(), frameCount: 0 };
  let pendingPages = new Map<number, number>();

  const frameSize = FRAME_HEADER_SIZE + pageSize;
  for (let offset = WAL_HEADER_SIZE; ; offset += frameSize) {
    const frame = read(offset, frameSize);
    if (frame.byteLength < frameSize) break;

    const view = toView(frame);
    const pageNumber = view.getUint32(0);
    const hasCurrentSalt = view.getUint32(8) === salt1 && view.getUint32(12) === salt2;
    if (pageNumber === 0 || !hasCurrentSalt) break;

    checksum = extendChecksum(checksum, view, 0, 8, isLittleEndian);
    checksum = extendChecksum(checksum, view, FRAME_HEADER_SIZE, pageSize, isLittleEndian);
    if (!matchesChecksum(checksum, view, 16)) break;

    index.frameCount += 1;
    pendingPages.set(pageNumber, offset + FRAME_HEADER_SIZE);

    // Only the last frame of a transaction carries the resulting page count.
    const pageCountAfterCommit = view.getUint32(4);
    if (pageCountAfterCommit > 0) {
      for (const [page, pageOffset] of pendingPages) index.pages.set(page, pageOffset);
      pendingPages = new Map();
      index.pageCount = pageCountAfterCommit;
    }
  }

  return index;
}

/**
 * Applies all committed WAL frames to a database image.
 *
 * @param database - Contents of the main database file
 * @param wal - Contents of the matching `-wal` file
 * @returns A new image including the WAL, or `database` itself if the WAL holds no commits
 */
export function applyWal(database: Uint8Array, wal: Uint8Array): Uint8Array {
  const index = indexWal((offset, length) => wal.subarray(offset, offset + length));
  if (!index || index.pageCount === 0) return database;

  const { pageSize, pageCount, pages } = index;
  const merged = new Uint8Array(pageCount * pageSize);
  merged.set(database.subarray(0, merged.byteLength));
  for (const [page, offset] of pages) {
    // Pages past the end were dropped by a later commit that shrank the file.
    if (page <= pageCount) {
      merged.set(wal.subarray(offset, offset + pageSize), (page - 1) * pageSize);
    }
  }

  hideWalMode(merged, 0);
  return merged;
}

/**
 * Marks a database as not using a WAL, so that SQLite does not look for one.
 *
 * @param bytes - Part of a database, changed in place
 * @param start - Position of that part in the database
 */
export function hideWalMode(bytes: Uint8Array, start: number): void {
  for (const offset of [WRITE_VERSION_OFFSET, READ_VERSION_OFFSET]) {
    if (offset >= start && offset < start + bytes.byteLength) bytes[offset - start] = ROLLBACK_JOURNAL_VERSION;
  }
}

function toView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function extendChecksum(
  [initial0, initial1]: Checksum,
  view: DataView,
  offset: number,
  length: number,
  isLittleEndian: boolean
): Checksum {
  let sum0 = initial0;
  let sum1 = initial1;
  for (let position = offset; position < offset + length; position += 8) {
    sum0 = (sum0 + view.getUint32(position, isLittleEndian) + sum1) >>> 0;
    sum1 = (sum1 + view.getUint32(position + 4, isLittleEndian) + sum0) >>> 0;
  }
  return [sum0, sum1];
}

function matchesChecksum([sum0, sum1]: Checksum, view: DataView, offset: number): boolean {
  return view.getUint32(offset) === sum0 && view.getUint32(offset + 4) === sum1;
}
