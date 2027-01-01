import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { Events, type MarkdownPostProcessorContext } from "obsidian";
import { SqliteQueryBlockRenderer } from "../src/blocks/SqliteQueryBlockRenderer";
import type SqlitePlugin from "../src/main";
import type { SqlParameters } from "../src/sqlite/SqliteService";

class FakeElement {
  children: FakeElement[] = [];
  text: string;

  constructor(text = "") {
    this.text = text;
  }

  addClass(): void {}

  setAttr(): void {}

  querySelector(): null {
    return null;
  }

  empty(): void {
    this.children = [];
  }

  setText(text: string): void {
    this.text = text;
  }

  createDiv(options?: { text?: string }): FakeElement {
    return this.createEl("div", options);
  }

  createEl(_tag: string, options?: { text?: string }): FakeElement {
    const child = new FakeElement(options?.text);
    this.children.push(child);
    return child;
  }

  allText(): string {
    return [this.text, ...this.children.map((child) => child.allText())].join(" ");
  }
}

type Handler = (file: { path: string }) => void;

// Each query returns its run number and host parameter as the only row.
function renderBlock(fields: string, frontmatter: Record<string, unknown> = {}, savedQueries = new Map<string, string>()) {
  const events = new Events();
  const handlers = new Map<string, Handler>();
  const on = (name: string, handler: Handler) => handlers.set(name, handler);
  const pending: (() => void)[] = [];
  const state = { runs: 0, lastSql: "", frontmatter, isPaused: false, openSessions: 0, pending };
  const session = {
    runReadOnlyQuery: (sql: string, _maxRows: number, parameters: SqlParameters) => {
      state.runs += 1;
      state.lastSql = sql;
      return { columns: ["x"], rows: [[`run${state.runs} ${parameters.get("host") ?? "-"}`]], sql: "", truncated: false };
    }
  };
  const plugin = {
    app: {
      vault: { on, getFileByPath: (path: string) => ({ path }) },
      metadataCache: { on, getFileCache: () => ({ frontmatter: state.frontmatter }) }
    },
    settings: { maxQueryResultRows: 10 },
    events,
    savedQueries: {
      find: (databasePath: string, name: string) => {
        const sql = databasePath === "x.db" ? savedQueries.get(name) : undefined;
        return sql ? { sql } : null;
      }
    },
    externalDatabases: { find: (name: string) => (name.toLowerCase() === "inventory" ? { name: "Inventory" } : null) },
    sessionRegistry: {
      acquire: async () => {
        state.openSessions += 1;
        if (state.isPaused) await new Promise<void>((resolve) => pending.push(resolve));
        return session;
      },
      release: () => {
        state.openSessions -= 1;
      }
    }
  };
  const element = new FakeElement();
  const renderer = new SqliteQueryBlockRenderer(
    element as unknown as HTMLElement,
    plugin as unknown as SqlitePlugin,
    fields,
    { sourcePath: "Notes/a.md" } as unknown as MarkdownPostProcessorContext
  );
  renderer.onload();
  const emit = async (name: string, path: string) => {
    handlers.get(name)?.({ path });
    await setImmediate();
  };
  const changeSavedQueries = async () => {
    events.trigger("saved-queries-changed");
    await setImmediate();
  };
  return { element, renderer, state, emit, changeSavedQueries };
}

test("auto refresh reacts to the database and its WAL only", async () => {
  const { state, emit } = renderBlock("source: ../data/x.db\nrefresh: auto\nsql: SELECT 1");
  await setImmediate();
  assert.equal(state.runs, 1);
  await emit("modify", "data/x.db");
  await emit("modify", "data/x.db-wal");
  await emit("create", "data/x.db-wal");
  assert.equal(state.runs, 4);
  await emit("modify", "data/other.db");
  assert.equal(state.runs, 4);
});

test("manual refresh ignores database changes", async () => {
  const { state, emit } = renderBlock("source: /x.db\nsql: SELECT 1");
  await setImmediate();
  await emit("modify", "x.db");
  assert.equal(state.runs, 1);
});

test("renders again only when a property used in the query changes", async () => {
  const { element, state, emit } = renderBlock("source: /x.db\nsql: SELECT :host", { host: "a", other: 1 });
  await setImmediate();
  state.frontmatter = { host: "a", other: 2 };
  await emit("changed", "Notes/a.md");
  assert.equal(state.runs, 1);

  state.frontmatter = { host: "b" };
  await emit("changed", "Notes/other.md");
  assert.equal(state.runs, 1);
  await emit("changed", "Notes/a.md");
  assert.match(element.allText(), /run2 b/);
});

test("keeps the old result until the new one is ready and drops outdated renders", async () => {
  const { element, renderer, state } = renderBlock("source: /x.db\nsql: SELECT 1");
  await setImmediate();
  state.isPaused = true;
  void renderer.render();
  void renderer.render();
  assert.match(element.allText(), /run1/);

  // Finish the newer render first, then the outdated one.
  state.pending[1]();
  await setImmediate();
  state.pending[0]();
  await setImmediate();
  assert.match(element.allText(), /run2/);
  assert.doesNotMatch(element.allText(), /run1|run3/);
  assert.equal(state.openSessions, 0);
});

test("does not render after unloading and still releases the session", async () => {
  const { element, renderer, state } = renderBlock("source: /x.db\nsql: SELECT 1");
  renderer.onunload();
  await setImmediate();
  assert.equal(element.children.length, 0);
  assert.equal(state.openSessions, 0);
});

test("shows parse errors", () => {
  assert.match(renderBlock("source: /x.db").element.allText(), /requires a sql field/);
});

test("uses the stored spelling of an external database", async () => {
  const { element } = renderBlock("source: external: inventory\nsql: SELECT 1");
  await setImmediate();
  assert.match(element.allText(), /external:Inventory/);
  assert.doesNotMatch(element.allText(), /Notes/);
});

test("runs a saved query with the properties of the note", async () => {
  const { element, state } = renderBlock("source: /x.db\nquery: Q", { host: "a" }, new Map([["Q", "SELECT :host"]]));
  await setImmediate();
  assert.equal(state.lastSql, "SELECT :host");
  assert.match(element.allText(), /run1 a/);
  assert.doesNotMatch(element.allText(), /Save/);
});

test("follows changes of its saved query only", async () => {
  const queries = new Map([["Q", "SELECT 1"]]);
  const { element, state, changeSavedQueries } = renderBlock("source: /x.db\nquery: Q", {}, queries);
  await setImmediate();
  queries.set("Other", "SELECT 9");
  await changeSavedQueries();
  assert.equal(state.runs, 1);

  queries.set("Q", "SELECT 2");
  await changeSavedQueries();
  assert.equal(state.lastSql, "SELECT 2");

  queries.delete("Q");
  await changeSavedQueries();
  assert.match(element.allText(), /no saved query called "Q"/);

  queries.set("Q", "SELECT 3");
  await changeSavedQueries();
  assert.equal(state.lastSql, "SELECT 3");
  assert.doesNotMatch(element.allText(), /no saved query/);
});
