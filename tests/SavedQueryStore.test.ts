import assert from "node:assert/strict";
import { test } from "node:test";
import { readSavedQueries, SavedQueryStore, type SavedQuery } from "../src/state/SavedQueryStore";

function createStore() {
  const queries: SavedQuery[] = [];
  let saves = 0;
  const store = new SavedQueryStore(queries, () => {
    saves++;
    return Promise.resolve();
  });
  return { store, queries, countSaves: () => saves };
}

test("saves queries and lists them by name", async () => {
  const { store, countSaves } = createStore();
  await store.save("a.db", " Query 10 ", " SELECT 10\n");
  await store.save("a.db", "query 2", "SELECT 2");

  assert.deepEqual(store.list().map(({ name, sql }) => [name, sql]), [["query 2", "SELECT 2"], ["Query 10", "SELECT 10"]]);
  assert.ok(!Number.isNaN(Date.parse(store.list()[0].createdAt)));
  assert.equal(countSaves(), 2);
});

test("saving under an existing name replaces the query but keeps its date", async () => {
  const { store, queries } = createStore();
  await store.save("a.db", "Books", "SELECT 1");
  queries[0].createdAt = "2026-01-01T00:00:00.000Z";
  await store.save("a.db", "BOOKS", "SELECT 2");

  assert.deepEqual(queries, [
    { name: "BOOKS", databasePath: "a.db", sql: "SELECT 2", createdAt: "2026-01-01T00:00:00.000Z" }
  ]);
});

test("the same name can be used for different databases", async () => {
  const { store } = createStore();
  await store.save("a.db", "Books", "SELECT 1");
  await store.save("b.db", "Books", "SELECT 2");
  await store.delete("a.db", "Books");

  assert.equal(store.find("a.db", "Books"), null);
  assert.equal(store.find("b.db", "books")?.sql, "SELECT 2");
});

test("names and queries cannot be empty", async () => {
  const { store, countSaves } = createStore();
  await assert.rejects(store.save("a.db", "  ", "SELECT 1"), /needs a name/);
  await assert.rejects(store.save("a.db", "Empty", " \n"), /no query/);
  assert.equal(countSaves(), 0);
});

test("renaming cannot overwrite another query", async () => {
  const { store } = createStore();
  await store.save("a.db", "One", "SELECT 1");
  await store.save("a.db", "Two", "SELECT 2");

  await assert.rejects(store.rename("a.db", "One", "two"), /already called "Two"/);
  await store.rename("a.db", "One", "ONE");
  assert.deepEqual(store.list().map(({ name }) => name), ["ONE", "Two"]);
});

test("queries follow a moved database or folder", async () => {
  const { store, countSaves } = createStore();
  await store.save("data/a.db", "A", "SELECT 1");
  await store.save("data2/b.db", "B", "SELECT 2");
  await store.movePath("data", "archive/data");
  assert.deepEqual(store.list().map(({ databasePath }) => databasePath), ["archive/data/a.db", "data2/b.db"]);

  await store.movePath("notes.md", "other.md");
  assert.equal(countSaves(), 3);
});

test("moving a database keeps queries left over at the new path", async () => {
  const { store } = createStore();
  await store.save("old.db", "Books", "SELECT 1");
  await store.save("new.db", "Books", "SELECT 2");
  await store.movePath("old.db", "new.db");

  assert.equal(store.find("new.db", "Books")?.sql, "SELECT 2");
  assert.equal(store.find("new.db", "Books (2)")?.sql, "SELECT 1");
});

test("reads plugin data that has no or damaged saved queries", () => {
  const query = { name: "A", databasePath: "a.db", sql: "SELECT 1", createdAt: "2026-01-01T00:00:00.000Z" };
  assert.deepEqual(readSavedQueries(undefined), []);
  assert.deepEqual(readSavedQueries([null, "text", { name: "B" }, query]), [query]);
});
