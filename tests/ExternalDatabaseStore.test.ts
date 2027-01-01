import assert from "node:assert/strict";
import test from "node:test";
import type { DesktopFileSystem } from "../src/sqlite/desktopFileSystem";
import { ExternalDatabaseStore, readExternalDatabases, type ExternalDatabaseEntry } from "../src/state/ExternalDatabaseStore";

function createStore(entries: ExternalDatabaseEntry[] = [], fileSystem: DesktopFileSystem | null = {} as DesktopFileSystem) {
  const state = { saves: 0, locations: null as unknown };
  const store = new ExternalDatabaseStore(
    entries,
    () => {
      state.saves += 1;
      return Promise.resolve();
    },
    {
      load: () => state.locations,
      save: (locations) => {
        state.locations = locations;
      }
    },
    fileSystem
  );
  return { store, state, entries };
}

test("keeps file locations out of the synced data", async () => {
  const { store, state, entries } = createStore();
  await store.add(" Inventory ", "/data/inventory.db");
  assert.doesNotMatch(JSON.stringify(entries), /data/);
  assert.equal(store.find("INVENTORY")?.name, "Inventory");
  assert.equal(store.locate("inventory").path, "/data/inventory.db");
  assert.equal(state.saves, 1);
});

test("keeps the location when a database is renamed on another computer", async () => {
  const { store, entries } = createStore();
  await store.add("Old", "/data/x.db");
  entries[0].name = "New";
  assert.equal(store.locate("new").path, "/data/x.db");
});

test("says why a database cannot be used here", () => {
  const entry = { id: "1", name: "Inventory" };
  assert.throws(() => createStore([entry]).store.locate("Inventory"), /no file on this computer/);
  assert.throws(() => createStore().store.locate("Inventory"), /no external database called/);
  const mobile = createStore([entry], null).store;
  assert.throws(() => mobile.locate("Inventory"), /only work in the desktop version/);
  assert.equal(mobile.isAvailable("Inventory"), false);
});

test("rejects names that are empty, taken or contain slashes", async () => {
  const { store } = createStore();
  await store.add("One", "/1.db");
  await store.add("Two", "/2.db");
  await assert.rejects(store.add("one", "/3.db"), /already/);
  await assert.rejects(store.add("a/b", "/3.db"), /slashes/);
  await assert.rejects(store.add(" ", "/3.db"), /Enter a name/);
  const two = store.find("two");
  assert.ok(two);
  await assert.rejects(store.update(two, "ONE", "/2.db"), /already/);
  await store.update(two, "TWO", "/new.db");
  assert.equal(store.locate("two").path, "/new.db");
});

test("removing a database forgets its location", async () => {
  const { store, state } = createStore();
  await store.add("One", "/1.db");
  await store.remove(store.list()[0]);
  assert.deepEqual(store.list(), []);
  assert.deepEqual(state.locations, {});
});

test("skips incomplete stored entries", () => {
  assert.deepEqual(readExternalDatabases([null, { id: "1" }, { id: "1", name: "a" }]), [{ id: "1", name: "a" }]);
  assert.deepEqual(readExternalDatabases(undefined), []);
});
