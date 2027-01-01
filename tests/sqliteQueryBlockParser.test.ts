import test from "node:test";
import assert from "node:assert/strict";
import { parseSqliteQueryBlock } from "../src/blocks/sqliteQueryBlockParser";

test("parses a complete sqlite-query block", () => {
  const block = parseSqliteQueryBlock(`
source: Assets/Data/infra.sqlite
view: table
refresh: manual
sql: |
  SELECT hostname, role
  FROM servers
  ORDER BY hostname
  `);

  assert.equal(block.source, "Assets/Data/infra.sqlite");
  assert.equal(block.view, "table");
  assert.equal(block.refresh, "manual");
  assert.match(block.sql ?? "", /SELECT hostname, role/);
});

test("defaults view to table and refresh to manual", () => {
  const block = parseSqliteQueryBlock(`
source: data/example.sqlite
sql: |
  SELECT 1
  `);

  assert.equal(block.view, "table");
  assert.equal(block.refresh, "manual");
});

test("rejects missing source", () => {
  assert.throws(
    () =>
      parseSqliteQueryBlock(`
sql: |
  SELECT 1
      `),
    /requires a source field/i
  );
});

test("rejects unsupported view", () => {
  assert.throws(
    () =>
      parseSqliteQueryBlock(`
source: data/example.sqlite
view: chart
sql: |
  SELECT 1
      `),
    /view must be one of/i
  );
});

test("rejects invalid top level lines", () => {
  assert.throws(
    () =>
      parseSqliteQueryBlock(`
source: data/example.sqlite
bad line
sql: |
  SELECT 1
      `),
    /invalid sqlite-query line/i
  );
});

test("accepts automatic refresh and rejects unknown modes", () => {
  const block = (refresh: string) => `source: a.db\nrefresh: ${refresh}\nsql: SELECT 1`;
  assert.equal(parseSqliteQueryBlock(block("auto")).refresh, "auto");
  assert.throws(() => parseSqliteQueryBlock(block("hourly")), /refresh must be one of/i);
});

test("splits link columns and defaults to none", () => {
  const block = (extra: string) => parseSqliteQueryBlock(`source: a.db\n${extra}\nsql: SELECT 1`);
  assert.deepEqual(block("links: hostname, Main owner,").links, ["hostname", "Main owner"]);
  assert.deepEqual(block("").links, []);
});

test("accepts a saved query instead of SQL, but not both", () => {
  const block = parseSqliteQueryBlock("source: a.db\nquery: Servers: by role");
  assert.equal(block.queryName, "Servers: by role");
  assert.equal(block.sql, null);
  assert.throws(() => parseSqliteQueryBlock("source: a.db\nquery: x\nsql: SELECT 1"), /not both/);
});
