import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSavedQueryBlock, formatSqliteQueryBlock } from "../src/blocks/formatSqliteQueryBlock";
import { parseSqliteQueryBlock } from "../src/blocks/sqliteQueryBlockParser";

function readBack(block: string) {
  const lines = block.trimEnd().split("\n");
  return parseSqliteQueryBlock(lines.slice(1, -1).join("\n"));
}

test("writes a block with a path from the vault root", () => {
  assert.equal(
    formatSqliteQueryBlock("data/my books.sqlite", "SELECT 1"),
    "```sqlite-query\nsource: /data/my books.sqlite\nsql: |\n  SELECT 1\n```\n"
  );
});

test("the parser reads back the same query", () => {
  const queries = [
    "SELECT *\nFROM books\n\n  WHERE title LIKE 'a: b%'\nORDER BY title",
    "SELECT 'first\n    indented\n\tsecond' AS text",
    "WITH a AS (SELECT 1)\nSELECT * FROM a -- sql: |"
  ];
  for (const sql of queries) {
    const block = readBack(formatSqliteQueryBlock("books.db", sql));
    assert.equal(block.sql, sql);
    assert.equal(block.source, "/books.db");
  }
});

test("backticks in the query cannot end the block", () => {
  const block = formatSqliteQueryBlock("a.db", "SELECT '\n```\n' FROM `t`");
  assert.ok(block.startsWith("````sqlite-query\n"));
  assert.ok(block.endsWith("\n````\n"));
  assert.equal(readBack(block).sql, "SELECT '\n```\n' FROM `t`");
});

test("refers to external databases by name", () => {
  const { source } = parseSqliteQueryBlock(formatSqliteQueryBlock("external:Inventory", "SELECT 1").replace(/^.*\n|```\n$/g, ""));
  assert.equal(source, "external:Inventory");
});

test("writes a block that uses a saved query", () => {
  const block = readBack(formatSavedQueryBlock("data/a.db", "By role"));
  assert.equal(block.source, "/data/a.db");
  assert.equal(block.queryName, "By role");
});
