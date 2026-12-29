import { crc32, deflateRawSync } from "node:zlib";

const VERSION = 20;
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
const FIXED_DATE = 0x0021; // 1980-01-01, the earliest date a zip file can store

/**
 * Creates a zip archive.
 *
 * @param {Map<string, Uint8Array>} files - Contents by path within the archive
 * @returns {Buffer} The archive
 */
export function createZip(files) {
  const localParts = [];
  const directoryParts = [];
  let offset = 0;

  for (const [path, content] of files) {
    const name = Buffer.from(path);
    const compressed = deflateRawSync(content);

    // These fields are the same in both headers.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(VERSION, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(DEFLATE, 4);
    shared.writeUInt16LE(FIXED_DATE, 8);
    shared.writeUInt32LE(crc32(content), 10);
    shared.writeUInt32LE(compressed.length, 14);
    shared.writeUInt32LE(content.length, 18);
    shared.writeUInt16LE(name.length, 22);

    localParts.push(Buffer.from("PK\x03\x04", "latin1"), shared, name, compressed);

    const directoryStart = Buffer.from("PK\x01\x02\x14\x00", "latin1");
    const directoryEnd = Buffer.alloc(14);
    directoryEnd.writeUInt32LE(offset, 10);
    directoryParts.push(directoryStart, shared, directoryEnd, name);

    offset += 4 + shared.length + name.length + compressed.length;
  }

  const directory = Buffer.concat(directoryParts);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, directory, end]);
}
