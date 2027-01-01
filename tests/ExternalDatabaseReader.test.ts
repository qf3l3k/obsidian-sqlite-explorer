import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import type { Vault } from "obsidian";
import type { DesktopFileSystem } from "../src/sqlite/desktopFileSystem";
import { checkDatabaseFile, getChangeToken } from "../src/sqlite/ExternalDatabaseReader";
import { SqliteService, type DatabaseReader } from "../src/sqlite/SqliteService";

const realFs = fs as unknown as DesktopFileSystem;

interface FixtureOptions {
  fileSystem?: DesktopFileSystem;
  timeLimitMs?: number;
}

function createFixture(t: TestContext, sql: string) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-explorer-"));
  const file = path.join(folder, "outside.data");
  const writer = new DatabaseSync(file);
  writer.exec(sql);
  t.after(() => {
    writer.close();
    fs.rmSync(folder, { recursive: true });
  });

  const open = ({ fileSystem = realFs, timeLimitMs = 10_000 }: FixtureOptions = {}) => {
    const service = new SqliteService({} as Vault, (name) => {
      assert.equal(name, "test");
      return { fileSystem, path: file, getTimeLimitMs: () => timeLimitMs };
    });
    return service.openDatabasePath("external:test");
  };
  return { folder, file, writer, open };
}

/** Runs an action once, when a large part of the database is read after calling arm(). */
function interruptReads(action: () => void) {
  let isArmed = false;
  const fileSystem: DesktopFileSystem = {
    ...realFs,
    readSync: (file, buffer, offset, length, position) => {
      if (isArmed && length >= 512) {
        isArmed = false;
        action();
      }
      return realFs.readSync(file, buffer, offset, length, position);
    }
  };
  return { fileSystem, arm: () => { isArmed = true; } };
}

// Money only moves between accounts, so any other total is a mix of two states.
const ACCOUNTS = (journalMode: string) => `
  PRAGMA journal_mode = ${journalMode};
  PRAGMA wal_autocheckpoint = 0;
  CREATE TABLE accounts (id INTEGER PRIMARY KEY, balance INTEGER, filler TEXT);
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 2000)
    INSERT INTO accounts SELECT i, 100, hex(randomblob(100)) FROM n;
`;
const TRANSFER = `
  BEGIN;
  UPDATE accounts SET balance = balance - 50 WHERE id <= 1000;
  UPDATE accounts SET balance = balance + 50 WHERE id > 1000;
  COMMIT;
`;
const TOTALS = "SELECT SUM(balance), MAX(balance) FROM accounts";

for (const journalMode of ["DELETE", "TRUNCATE", "PERSIST", "WAL"]) {
  test(`sees commits of another program right away (${journalMode})`, async (t) => {
    const { writer, open } = createFixture(t, ACCOUNTS(journalMode));
    const session = await open();
    assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 100]]);
    writer.exec(TRANSFER);
    assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 150]]);
    session.close();
  });

  test(`never mixes two states when a commit happens during a query (${journalMode})`, async (t) => {
    const { writer, open } = createFixture(t, ACCOUNTS(journalMode));
    const { fileSystem, arm } = interruptReads(() => writer.exec(TRANSFER));
    const session = await open({ fileSystem });
    arm();
    const [[total, highest]] = session.runReadOnlyQuery(TOTALS).rows;
    assert.equal(total, 200_000);
    // A commit to a WAL does not disturb the query, which then shows the state before it.
    assert.equal(highest, journalMode === "WAL" ? 100 : 150);
    assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 150]]);
  });
}

for (const checkpoint of ["PASSIVE", "RESTART", "TRUNCATE"]) {
  test(`repeats a query when the WAL is copied into the file meanwhile (${checkpoint})`, async (t) => {
    const { writer, open } = createFixture(t, ACCOUNTS("WAL"));
    const { fileSystem, arm } = interruptReads(() => {
      writer.exec(TRANSFER);
      writer.exec(`PRAGMA wal_checkpoint(${checkpoint})`);
      writer.exec(TRANSFER);
    });
    const session = await open({ fileSystem });
    arm();
    assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 200]]);
  });
}

test("keeps uncommitted changes in a WAL out of the result", async (t) => {
  const { writer, open } = createFixture(t, ACCOUNTS("WAL"));
  writer.exec("PRAGMA cache_size = 1; BEGIN; UPDATE accounts SET balance = 0");
  assert.deepEqual((await open()).runReadOnlyQuery(TOTALS).rows, [[200_000, 100]]);
  writer.exec("ROLLBACK");
});

test("reports a file that another program is changing", async (t) => {
  const { writer, open } = createFixture(t, ACCOUNTS("DELETE"));
  const session = await open();
  writer.exec("PRAGMA cache_size = 1; BEGIN; UPDATE accounts SET balance = 0");
  assert.throws(() => session.runReadOnlyQuery(TOTALS), /Another program is changing the database/);
  writer.exec("ROLLBACK");
  assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 100]]);
});

test("follows a file that is replaced by another one", async (t) => {
  const { folder, file, writer, open } = createFixture(t, "CREATE TABLE t (v); INSERT INTO t VALUES ('old')");
  const session = await open();
  const replacement = path.join(folder, "new.db");
  const other = new DatabaseSync(replacement);
  other.exec("CREATE TABLE t (v); INSERT INTO t VALUES ('new')");
  other.close();
  writer.close();
  fs.renameSync(replacement, file);
  assert.deepEqual(session.runReadOnlyQuery("SELECT v FROM t").rows, [["new"]]);
  writer.open();
});

test("reads only the needed parts of the file", async (t) => {
  const { file, open } = createFixture(t, ACCOUNTS("DELETE"));
  let bytes = 0;
  const session = await open({
    fileSystem: {
      ...realFs,
      readSync: (handle, buffer, offset, length, position) => {
        bytes += length;
        return realFs.readSync(handle, buffer, offset, length, position);
      }
    }
  });
  bytes = 0;
  assert.deepEqual(session.runReadOnlyQuery("SELECT balance FROM accounts WHERE id = 1500").rows, [[100]]);
  assert.ok(bytes < fs.statSync(file).size / 10, `read ${bytes} bytes`);
});

test("opens a database through a link, including its WAL", { skip: os.platform() === "win32" }, async (t) => {
  const { folder, file, writer } = createFixture(t, ACCOUNTS("WAL"));
  writer.exec("UPDATE accounts SET balance = 7");
  const link = path.join(folder, "link.db");
  fs.symlinkSync(file, link);
  const service = new SqliteService({} as Vault, () => ({ fileSystem: realFs, path: link, getTimeLimitMs: () => 1000 }));
  const session = await service.openDatabasePath("external:link");
  assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[14_000, 7]]);
});

test("stops at the time limit and stays usable", async (t) => {
  const { open } = createFixture(t, ACCOUNTS("DELETE"));
  let isSlow = false;
  const fileSystem: DesktopFileSystem = {
    ...realFs,
    readSync: (file, buffer, offset, length, position) => {
      const end = performance.now() + (isSlow ? 5 : 0);
      while (performance.now() < end);
      return realFs.readSync(file, buffer, offset, length, position);
    }
  };
  const session = await open({ fileSystem, timeLimitMs: 100 });
  isSlow = true;
  assert.throws(() => session.runReadOnlyQuery(TOTALS), /time limit/);
  assert.equal(session.countRows("accounts", "0"), null);
  isSlow = false;
  assert.equal(session.countRows("accounts"), 2000);
  assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 100]]);
});

test("passes on errors from the disk and stays usable", async (t) => {
  const { open } = createFixture(t, ACCOUNTS("DELETE"));
  let isBroken = false;
  const session = await open({
    fileSystem: {
      ...realFs,
      readSync: (file, buffer, offset, length, position) => {
        if (isBroken && length >= 512) throw new Error("EIO: drive is gone");
        return realFs.readSync(file, buffer, offset, length, position);
      }
    }
  });
  isBroken = true;
  assert.throws(() => session.runReadOnlyQuery(TOTALS), /drive is gone/);
  isBroken = false;
  assert.deepEqual(session.runReadOnlyQuery(TOTALS).rows, [[200_000, 100]]);
});

test("passes on SQL errors and rejects writes without touching the file", async (t) => {
  const { file, open } = createFixture(t, ACCOUNTS("DELETE"));
  const before = getChangeToken(realFs, file);
  const session = await open();
  assert.throws(() => session.runReadOnlyQuery("SELECT missing FROM accounts"), /no such column/);
  assert.throws(() => session.runReadOnlyQuery("DELETE FROM accounts"), /Only SELECT/);
  const { reader } = session as unknown as { reader: DatabaseReader };
  assert.throws(() => reader.read((database) => database.exec("DELETE FROM accounts")), /readonly/i);
  session.close();
  assert.equal(getChangeToken(realFs, file), before);
});

test("leaves no files open", async (t) => {
  const { open } = createFixture(t, ACCOUNTS("WAL"));
  let openFiles = 0;
  const session = await open({
    fileSystem: {
      ...realFs,
      openSync: (name, flags) => {
        const file = realFs.openSync(name, flags);
        openFiles += 1;
        return file;
      },
      closeSync: (file) => {
        openFiles -= 1;
        realFs.closeSync(file);
      }
    }
  });
  session.runReadOnlyQuery(TOTALS);
  assert.throws(() => session.runReadOnlyQuery("SELECT broken"));
  assert.equal(openFiles, 0);
});

test("the change token notices commits, also those only in the WAL", (t) => {
  const { file, writer } = createFixture(t, ACCOUNTS("WAL"));
  const before = getChangeToken(realFs, file);
  assert.equal(getChangeToken(realFs, file), before);
  writer.exec(TRANSFER);
  assert.notEqual(getChangeToken(realFs, file), before);
});

test("explains files that cannot be used", (t) => {
  const { folder } = createFixture(t, "CREATE TABLE t (v)");
  const text = path.join(folder, "notes.txt");
  fs.writeFileSync(text, "not a database");
  assert.throws(() => checkDatabaseFile(realFs, text), /not a SQLite database/);
  assert.throws(() => checkDatabaseFile(realFs, path.join(folder, "missing.db")), /not found/);
});
