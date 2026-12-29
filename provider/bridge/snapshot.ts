import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { regular, unavailable } from "./files.ts";

// Opening even a read-only SQLite connection on a live WAL store can create -shm.
// Read stable bytes, apply only committed frames, and let SQLite query a private memory image.
const maxBytes = 128 * 1024 * 1024;

async function revision(path: string) {
  try {
    const file = await regular(path);
    if (file.size > BigInt(maxBytes)) {
      throw unavailable();
    }
    return file.revision;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function snapshotVersion(path: string) {
  const [base, wal] = await Promise.all([revision(path), revision(`${path}-wal`)]);
  return base ? JSON.stringify([base, wal]) : null;
}

function committedImage(base: Buffer, wal: Buffer): Buffer {
  if (base.length < 100 || base.toString("ascii", 0, 15) !== "SQLite format 3") {
    throw unavailable();
  }
  const size = base.readUInt16BE(16) === 1 ? 65536 : base.readUInt16BE(16);
  if (size < 512 || (size & (size - 1)) !== 0 || base.length % size !== 0) {
    throw unavailable();
  }
  if (!wal.length) {
    return base;
  }
  const magic = wal.readUInt32BE(0);
  if (
    wal.length < 32 ||
    (magic !== 0x377f0682 && magic !== 0x377f0683) ||
    wal.readUInt32BE(4) !== 3007000 ||
    wal.readUInt32BE(8) !== size
  ) {
    throw unavailable();
  }
  const word =
    magic === 0x377f0682 ? (i: number) => wal.readUInt32LE(i) : (i: number) => wal.readUInt32BE(i);
  let a = 0,
    b = 0;
  function checksum(start: number, end: number) {
    for (let i = start; i < end; i += 8) {
      a = (a + word(i) + b) >>> 0;
      b = (b + word(i + 4) + a) >>> 0;
    }
  }
  checksum(0, 24);
  if (a !== wal.readUInt32BE(24) || b !== wal.readUInt32BE(28)) {
    throw unavailable();
  }
  const salt = wal.readBigUInt64BE(16);
  let last = 0,
    pages = 0;
  for (let i = 32; i + 24 + size <= wal.length; i += 24 + size) {
    // Reusing a WAL can leave frames from the previous generation after its new tail.
    if (wal.readBigUInt64BE(i + 8) !== salt) {
      break;
    }
    checksum(i, i + 8);
    checksum(i + 24, i + 24 + size);
    if (!wal.readUInt32BE(i) || a !== wal.readUInt32BE(i + 16) || b !== wal.readUInt32BE(i + 20)) {
      throw unavailable();
    }
    const count = wal.readUInt32BE(i + 4);
    if (count) {
      last = i;
      pages = count;
    }
  }
  if (!last) {
    return base;
  }
  if (pages * size > maxBytes) {
    throw unavailable();
  }
  const image = Buffer.alloc(pages * size);
  base.copy(image);
  for (let i = 32; i <= last; i += 24 + size) {
    const page = wal.readUInt32BE(i);
    if (page <= pages) {
      wal.copy(image, (page - 1) * size, i + 24, i + 24 + size);
    }
  }
  return image;
}

export async function queryCodexSnapshot<T>(
  path: string,
  query: (db: DatabaseSync) => T,
): Promise<T | null> {
  const log = `${path}-wal`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = await revision(path);
    if (!before) {
      return null;
    }
    const pending = await revision(log);
    const base = await readFile(path);
    const wal = pending ? await readFile(log) : Buffer.alloc(0);
    if (before !== (await revision(path)) || pending !== (await revision(log))) {
      continue;
    }
    const image = committedImage(base, wal);
    // sqlite3_deserialize requires rollback format. Change only our memory copy.
    image[18] = 1;
    image[19] = 1;
    const db = new DatabaseSync(":memory:");
    try {
      db.deserialize(image);
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA query_only=ON");
      return query(db);
    } finally {
      db.close();
    }
  }
  throw unavailable();
}
