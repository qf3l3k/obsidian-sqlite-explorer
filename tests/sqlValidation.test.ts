import test from "node:test";
import assert from "node:assert/strict";
import { validateReadOnlySql } from "../src/sqlite/sqlValidation.ts";

test("accepts a simple SELECT query", () => {
  const result = validateReadOnlySql("SELECT * FROM servers");
  assert.equal(result.normalizedSql, "SELECT * FROM servers");
});

test("accepts WITH leading to SELECT", () => {
  const result = validateReadOnlySql(`
    WITH hosts AS (
      SELECT hostname FROM servers
    )
    SELECT * FROM hosts
  `);

  assert.match(result.normalizedSql, /^WITH hosts/i);
});

test("rejects multi statement SQL", () => {
  assert.throws(
    () => validateReadOnlySql("SELECT * FROM servers; SELECT * FROM users"),
    /single SQL statement/i
  );
});

test("rejects write statements", () => {
  assert.throws(
    () => validateReadOnlySql("DELETE FROM servers"),
    /only SELECT queries/i
  );
});

test("rejects blocked keywords inside query body", () => {
  assert.throws(
    () => validateReadOnlySql("WITH x AS (SELECT 1) SELECT * FROM x PRAGMA cache_size"),
    /blocked SQL keyword/i
  );
});

test("strips comments before validating", () => {
  const result = validateReadOnlySql(`
    -- note
    SELECT *
    FROM servers
    /* trailing comment */
  `);

  assert.match(result.normalizedSql, /SELECT \*/i);
});

test("accepts double-quoted identifier containing a blocked keyword", () => {
  const result = validateReadOnlySql(`SELECT * FROM "delete"`);
  assert.match(result.normalizedSql, /FROM "delete"/);
});

test("accepts backtick-quoted identifier containing a blocked keyword", () => {
  const result = validateReadOnlySql("SELECT * FROM `update`");
  assert.match(result.normalizedSql, /FROM `update`/);
});

test("accepts string literal containing a blocked keyword", () => {
  const result = validateReadOnlySql(`SELECT * FROM t WHERE action = 'drop'`);
  assert.match(result.normalizedSql, /action = 'drop'/);
});

test("accepts string literal containing a semicolon", () => {
  const result = validateReadOnlySql(`SELECT * FROM t WHERE note = 'hello; world'`);
  assert.match(result.normalizedSql, /note = 'hello; world'/);
});

test("still rejects a real blocked keyword outside quotes", () => {
  assert.throws(
    () => validateReadOnlySql(`SELECT * FROM t WHERE 'safe' = 'safe' AND 1=1; DROP TABLE t`),
    /single SQL statement/i
  );
});

test("still rejects DROP outside any quotes", () => {
  assert.throws(
    () => validateReadOnlySql(`SELECT * FROM t UNION ALL SELECT * FROM (DROP TABLE t)`),
    /blocked SQL keyword/i
  );
});
