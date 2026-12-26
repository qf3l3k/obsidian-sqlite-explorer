import test from "node:test";
import assert from "node:assert/strict";
import { validateReadOnlySql } from "../src/sqlite/sqlValidation";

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
    () => validateReadOnlySql("WITH x AS (SELECT 1) DELETE FROM servers"),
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

test("accepts words that are only keywords in other statements", () => {
  for (const sql of ["SELECT replace(name, 'a', 'b') FROM t", "SELECT 1 AS release", "SELECT begin FROM shifts"]) {
    assert.equal(validateReadOnlySql(sql).normalizedSql, sql);
  }
});

test("drops a trailing semicolon followed by a comment", () => {
  assert.equal(validateReadOnlySql("SELECT 1; -- done;").normalizedSql, "SELECT 1");
});

test("does not treat comment markers inside strings as comments", () => {
  assert.throws(() => validateReadOnlySql("SELECT '--'; DROP TABLE t"), /single SQL statement/i);
  assert.equal(validateReadOnlySql("SELECT '/*', '*/'").normalizedSql, "SELECT '/*', '*/'");
});

test("ignores quotes inside comments", () => {
  assert.throws(() => validateReadOnlySql("SELECT 1 -- don't\n; DROP TABLE t -- '"), /single SQL statement/i);
});

test("rejects REPLACE INTO after WITH", () => {
  assert.throws(() => validateReadOnlySql("WITH x AS (SELECT 1) REPLACE INTO t SELECT * FROM x"), /REPLACE INTO/);
});

test("finds named parameters outside strings and comments", () => {
  const { parameterNames } = validateReadOnlySql(
    "SELECT ':no', \":no\" FROM t WHERE a = :host AND b=:größe AND c = :host -- :no"
  );
  assert.deepEqual(parameterNames, ["host", "größe"]);
});

test("allows parameters named like blocked keywords", () => {
  assert.deepEqual(validateReadOnlySql("SELECT :update").parameterNames, ["update"]);
});

test("rejects parameter styles that would silently be NULL", () => {
  for (const sql of ["SELECT ?", "SELECT ?1", "SELECT @a", "SELECT $a"]) {
    assert.throws(() => validateReadOnlySql(sql), /Use :name/);
  }
  assert.doesNotThrow(() => validateReadOnlySql("SELECT a$b, data ->> '$.x' FROM t"));
});
