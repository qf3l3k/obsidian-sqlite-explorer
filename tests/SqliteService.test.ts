import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { FileSystemAdapter, type Vault } from "obsidian";
import { SqliteService, type DatabaseReader, type SqliteDatabaseSession } from "../src/sqlite/SqliteService";
import { applyWal } from "../src/sqlite/walOverlay";

const noExternal = (): never => {
  throw new Error("Not an external database.");
};

interface Fixture {
  file: string;
  writer: DatabaseSync;
  open: () => Promise<SqliteDatabaseSession>;
}

// The writer stays open during the test, since closing it would checkpoint the WAL.
function createFixture(t: TestContext, sql: string): Fixture {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-explorer-"));
  const file = path.join(folder, "test.db");
  const writer = new DatabaseSync(file);
  writer.exec(sql);
  t.after(() => {
    writer.close();
    fs.rmSync(folder, { recursive: true });
  });

  const adapter = new (FileSystemAdapter as unknown as new (basePath: string) => FileSystemAdapter)(folder);
  const service = new SqliteService({ adapter } as unknown as Vault, noExternal);
  return { file, writer, open: () => service.openDatabasePath("test.db") };
}

const WAL_SETUP = `
  PRAGMA journal_mode = WAL;
  PRAGMA wal_autocheckpoint = 0;
  CREATE TABLE t (id INTEGER, note TEXT);
  INSERT INTO t VALUES (1, 'checkpointed');
  PRAGMA wal_checkpoint(TRUNCATE);
`;

const ids = (session: SqliteDatabaseSession) =>
  session.runReadOnlyQuery("SELECT id FROM t ORDER BY id").rows.map(([id]) => id);

test("lists tables before views and hides internal tables", async (t) => {
  const session = await createFixture(t, `
    CREATE TABLE zebra (id INTEGER PRIMARY KEY AUTOINCREMENT);
    CREATE TABLE sqliteish (id INTEGER);
    CREATE VIEW alpha AS SELECT * FROM zebra;
  `).open();

  assert.deepEqual(session.listTablesAndViews(), [
    { name: "sqliteish", type: "table" },
    { name: "zebra", type: "table" },
    { name: "alpha", type: "view" }
  ]);
});

test("sorts whole tables, with empty values last", async (t) => {
  const session = await createFixture(t, `
    CREATE TABLE t (id INTEGER, name TEXT);
    INSERT INTO t VALUES (1, 'b'), (2, NULL), (3, 'C'), (4, 'a');
  `).open();
  const read = (direction: "asc" | "desc", limit?: number) =>
    session.readTable("t", { limit, sort: { column: "name", direction } }).rows.map(([id]) => id);

  assert.deepEqual(read("asc"), [4, 1, 3, 2]);
  assert.deepEqual(read("desc"), [3, 1, 4, 2]);
  assert.deepEqual(read("desc", 1), [3]);
});

test("searches all columns for the exact text", async (t) => {
  const session = await createFixture(t, `
    CREATE TABLE t (id INTEGER, "odd ""name" TEXT, amount REAL, data BLOB);
    INSERT INTO t VALUES (1, '100% sure', 7.25, NULL), (2, 'it''s_ok', NULL, x'616263'), (3, 'back\\slash', 12, NULL), (4, 'ABC', 0, NULL);
  `).open();
  const find = (search: string) => {
    const ids = session.readTable("t", { search }).rows.map(([id]) => id);
    assert.equal(session.countRows("t", search), ids.length);
    return ids;
  };

  assert.deepEqual(find("abc"), [4]);
  assert.deepEqual(find("%"), [1]);
  assert.deepEqual(find("_"), [2]);
  assert.deepEqual(find("it's"), [2]);
  assert.deepEqual(find("\\"), [3]);
  assert.deepEqual(find("7.2"), [1]);
  assert.deepEqual(find("' OR 1=1 --"), []);
  assert.deepEqual(find(""), [1, 2, 3, 4]);

  const { sql } = session.readTable("t", { search: "it's", limit: 5, sort: { column: "id", direction: "desc" } });
  assert.deepEqual(session.runReadOnlyQuery(sql).rows.map(([id]) => id), [2]);
});

test("pages show every row once, even if many have equal values", async (t) => {
  const numbers = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)";
  const session = await createFixture(t, `
    CREATE TABLE plain (id INTEGER, category TEXT);
    CREATE TABLE "no ""rowid" (id INTEGER, part INTEGER, category TEXT, PRIMARY KEY (part, id)) WITHOUT ROWID;
    INSERT INTO plain ${numbers} SELECT i, i % 3 FROM n;
    INSERT INTO "no ""rowid" ${numbers} SELECT i, i % 2, i % 3 FROM n;
    CREATE VIEW filtered AS SELECT * FROM plain WHERE id <= 100;
  `).open();

  for (const table of ["plain", 'no "rowid']) {
    assert.equal(session.countRows(table), 250);
    const seen = [0, 100, 200].flatMap((offset) =>
      session.readTable(table, { limit: 100, offset, sort: { column: "category", direction: "desc" } }).rows
    );
    assert.equal(seen.length, 250);
    assert.equal(new Set(seen.map(([id]) => id)).size, 250);
  }

  assert.equal(session.countRows("filtered"), 100);
  assert.equal(session.readTable("filtered", { limit: 1, sort: { column: "id", direction: "desc" } }).rows[0][0], 100);
});

test("returns columns for empty tables", async (t) => {
  const session = await createFixture(t, "CREATE TABLE t (a, b)").open();
  assert.deepEqual(session.readTable("t").columns, ["a", "b"]);
  assert.deepEqual(session.runReadOnlyQuery("SELECT a FROM t").columns, ["a"]);
});

test("keeps large integers exact and small ones as numbers", async (t) => {
  const session = await createFixture(t, `
    CREATE TABLE t (n);
    INSERT INTO t VALUES (9007199254740993), (-9223372036854775808), (42), (1.5), (NULL);
  `).open();
  const { rows } = session.runReadOnlyQuery("SELECT n FROM t");
  assert.deepEqual(rows, [[9007199254740993n], [-9223372036854775808n], [42], [1.5], [null]]);
});

test("caps rows without reading the rest, whatever the query looks like", async (t) => {
  const session = await createFixture(t, "CREATE TABLE t (a)").open();
  // Endless on purpose: this only returns if reading stops at the cap.
  const endless = "WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c) SELECT i FROM c, (SELECT 1 LIMIT 1) -- all";
  const result = session.runReadOnlyQuery(endless, 5);
  assert.equal(result.rows.length, 5);
  assert.equal(result.truncated, true);
});

test("does not report truncation when the row count equals the cap", async (t) => {
  const session = await createFixture(t, "CREATE TABLE t (a); INSERT INTO t VALUES (1), (2)").open();
  assert.equal(session.runReadOnlyQuery("SELECT a FROM t", 2).truncated, false);
});

test("SQLite itself rejects writes", async (t) => {
  const session = await createFixture(t, "CREATE TABLE t (a)").open();
  const { reader } = session as unknown as { reader: DatabaseReader };
  assert.throws(() => reader.read((database) => database.exec("INSERT INTO t VALUES (1)")), /readonly/i);
});

test("reads uncheckpointed WAL commits and leaves the files untouched", async (t) => {
  const { file, writer, open } = createFixture(t, WAL_SETUP);
  writer.exec("INSERT INTO t VALUES (2, 'wal only')");
  const before = [fs.readFileSync(file), fs.readFileSync(`${file}-wal`)];

  const session = await open();
  assert.deepEqual(ids(session), [1, 2]);

  writer.exec("INSERT INTO t VALUES (3, 'after open')");
  const walBeforeRefresh = fs.readFileSync(`${file}-wal`);
  await session.refresh();
  assert.deepEqual(ids(session), [1, 2, 3]);

  assert.deepEqual(fs.readFileSync(file), before[0]);
  assert.deepEqual(fs.readFileSync(`${file}-wal`), walBeforeRefresh);
});

test("ignores uncommitted WAL frames", async (t) => {
  const { writer, open } = createFixture(t, WAL_SETUP);
  // A tiny cache forces SQLite to spill uncommitted pages into the WAL.
  writer.exec(`
    PRAGMA cache_size = 2;
    BEGIN;
    WITH RECURSIVE c(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM c WHERE i < 500)
    INSERT INTO t SELECT i, hex(randomblob(500)) FROM c;
  `);
  assert.deepEqual(ids(await open()), [1]);
  writer.exec("ROLLBACK");
});

test("matches SQLite after growing, shrinking and restarting the WAL", async (t) => {
  const { file, writer, open } = createFixture(t, `PRAGMA auto_vacuum = FULL; ${WAL_SETUP}`);
  writer.exec(`
    WITH RECURSIVE c(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM c WHERE i < 500)
    INSERT INTO t SELECT i, hex(randomblob(500)) FROM c;
  `);
  const grown = await open();
  assert.equal(ids(grown).length, 500);

  // RESTART keeps old frames in the file, which must be recognised as stale.
  writer.exec("PRAGMA wal_checkpoint(RESTART); DELETE FROM t WHERE id > 3");
  assert.ok(fs.statSync(`${file}-wal`).size > 0);
  const shrunk = await open();
  assert.deepEqual(ids(shrunk), [1, 2, 3]);
  const { reader } = shrunk as unknown as { reader: DatabaseReader };
  assert.equal(reader.read((database) => database.exec("PRAGMA integrity_check"))[0].values[0][0], "ok");
});

test("drops a corrupt WAL transaction but keeps earlier ones", (t) => {
  const { file, writer } = createFixture(t, WAL_SETUP);
  writer.exec("INSERT INTO t VALUES (2, 'good')");
  const main = fs.readFileSync(file);
  const goodWal = fs.readFileSync(`${file}-wal`);
  writer.exec("INSERT INTO t VALUES (3, 'torn')");
  const tornWal = fs.readFileSync(`${file}-wal`);
  tornWal[tornWal.length - 1] ^= 0xff;

  assert.deepEqual(applyWal(main, tornWal), applyWal(main, goodWal));
  assert.equal(applyWal(main, new Uint8Array(0)), main);
});

test("a failed refresh keeps the session usable", async (t) => {
  const { file, open } = createFixture(t, "CREATE TABLE t (id); INSERT INTO t VALUES (1)");
  const session = await open();
  fs.renameSync(file, `${file}.moved`);
  await assert.rejects(session.refresh(), /not found: test\.db/);
  assert.deepEqual(ids(session), [1]);
});

test("rejects paths outside the vault", async () => {
  const service = new SqliteService({ adapter: {} } as unknown as Vault, noExternal);
  await assert.rejects(service.openDatabasePath("../other.db"), /must stay inside the vault/);
  await assert.rejects(service.openDatabasePath("notes/../../other.db"), /must stay inside the vault/);
});

test("binds parameters as values, never as SQL", async (t) => {
  const session = await createFixture(t, `
    CREATE TABLE t (id INTEGER, name TEXT);
    INSERT INTO t VALUES (1, 'a'), (2, 'it''s'), (3, 'c');
  `).open();
  const run = (sql: string, values: Record<string, string | number | null>) =>
    session.runReadOnlyQuery(sql, 10, new Map(Object.entries(values))).rows.flat();

  assert.deepEqual(run("SELECT id FROM t WHERE name = :Name", { name: "it's" }), [2]);
  assert.deepEqual(run("SELECT id FROM t WHERE name = :name", { name: "a' OR 1=1 --" }), []);
  assert.deepEqual(run("SELECT id FROM t WHERE id = :id OR id = :id + 1", { id: 1 }), [1, 2]);
  assert.deepEqual(run("SELECT id FROM t WHERE name IN (SELECT value FROM json_each(:names))", { names: '["a","c"]' }), [1, 3]);
  assert.deepEqual(run("SELECT :x IS NULL", { x: null }), [1]);
});

test("reports parameters without a value", async (t) => {
  const session = await createFixture(t, "CREATE TABLE t (a)").open();
  assert.throws(() => session.runReadOnlyQuery("SELECT :host", 10, new Map()), /Add a "host" property/);
  assert.throws(() => session.runReadOnlyQuery("SELECT :host", 10), /only work in sqlite-query blocks/);
});
