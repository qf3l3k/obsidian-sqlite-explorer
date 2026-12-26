// Merges a SQLite write-ahead log into an in-memory copy of its database.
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

/**
 * Applies all committed WAL frames to a database image.
 *
 * Like SQLite's own recovery, reading stops at the first frame with a wrong
 * salt or checksum, and frames after the last commit are ignored.
 *
 * @param database - Contents of the main database file
 * @param wal - Contents of the matching `-wal` file
 * @returns A new image including the WAL, or `database` itself if the WAL holds no commits
 */
export function applyWal(database: Uint8Array, wal: Uint8Array): Uint8Array {
  if (wal.byteLength < WAL_HEADER_SIZE) return database;

  const view = new DataView(wal.buffer, wal.byteOffset, wal.byteLength);
  const magic = view.getUint32(0);
  if (magic !== WAL_MAGIC_LITTLE_ENDIAN && magic !== WAL_MAGIC_BIG_ENDIAN) return database;

  const isLittleEndian = magic === WAL_MAGIC_LITTLE_ENDIAN;
  const pageSize = view.getUint32(8);
  const isValidPageSize = pageSize >= 512 && pageSize <= 65536 && (pageSize & (pageSize - 1)) === 0;
  if (!isValidPageSize) return database;

  const salt1 = view.getUint32(16);
  const salt2 = view.getUint32(20);
  let checksum = extendChecksum([0, 0], view, 0, 24, isLittleEndian);
  if (!matchesChecksum(checksum, view, 24)) return database;

  // Page number -> offset of its newest committed content within the WAL.
  const committedPages = new Map<number, number>();
  let pendingPages = new Map<number, number>();
  let committedPageCount = 0;

  const frameSize = FRAME_HEADER_SIZE + pageSize;
  for (let frame = WAL_HEADER_SIZE; frame + frameSize <= wal.byteLength; frame += frameSize) {
    const pageNumber = view.getUint32(frame);
    const hasCurrentSalt = view.getUint32(frame + 8) === salt1 && view.getUint32(frame + 12) === salt2;
    if (pageNumber === 0 || !hasCurrentSalt) break;

    const pageOffset = frame + FRAME_HEADER_SIZE;
    checksum = extendChecksum(checksum, view, frame, 8, isLittleEndian);
    checksum = extendChecksum(checksum, view, pageOffset, pageSize, isLittleEndian);
    if (!matchesChecksum(checksum, view, frame + 16)) break;

    pendingPages.set(pageNumber, pageOffset);

    // Only the last frame of a transaction carries the resulting page count.
    const pageCountAfterCommit = view.getUint32(frame + 4);
    if (pageCountAfterCommit > 0) {
      for (const [page, offset] of pendingPages) committedPages.set(page, offset);
      pendingPages = new Map();
      committedPageCount = pageCountAfterCommit;
    }
  }

  if (committedPageCount === 0) return database;

  const merged = new Uint8Array(committedPageCount * pageSize);
  merged.set(database.subarray(0, merged.byteLength));
  for (const [page, offset] of committedPages) {
    // Pages past the end were dropped by a later commit that shrank the file.
    if (page <= committedPageCount) {
      merged.set(wal.subarray(offset, offset + pageSize), (page - 1) * pageSize);
    }
  }

  // The image is complete now, so SQLite should not look for a WAL.
  merged[WRITE_VERSION_OFFSET] = ROLLBACK_JOURNAL_VERSION;
  merged[READ_VERSION_OFFSET] = ROLLBACK_JOURNAL_VERSION;
  return merged;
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
