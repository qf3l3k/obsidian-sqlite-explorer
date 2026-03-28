import test from "node:test";
import assert from "node:assert/strict";
import { parseSqliteQueryBlock } from "../src/blocks/sqliteQueryBlockParser.ts";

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
  assert.match(block.sql, /SELECT hostname, role/);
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
