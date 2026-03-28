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
