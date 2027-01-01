import assert from "node:assert/strict";
import test from "node:test";
import { TFile, type App, type HoverParent, type MarkdownSectionInformation } from "obsidian";
import type { SqlValue } from "sql.js";
import { NoteLinks } from "../src/blocks/noteLinks";
import { parseSqliteQueryBlock } from "../src/blocks/sqliteQueryBlockParser";
import { embedSqliteQuerySnapshot } from "../src/blocks/sqliteQueryEmbed";

const NOTES: Record<string, string> = {
  "web-01": "Servers/web-01.md",
  "Servers/web-01": "Servers/web-01.md",
  "2026": "2026.md",
  "map.png": "map.png",
  // Obsidian resolves an empty link to the note itself.
  "": "Notes/a.md"
};

function createApp() {
  const opened: unknown[][] = [];
  const hovered: Record<string, unknown>[] = [];
  const note = Object.assign(new TFile(), { path: "Notes/a.md" });
  const state = { content: "" };
  const app = {
    metadataCache: { getFirstLinkpathDest: (link: string) => (NOTES[link] ? { path: NOTES[link] } : null) },
    fileManager: {
      generateMarkdownLink: (file: { path: string }, _source: string, _subpath?: string, alias?: string) => {
        const name = file.path.split("/").pop()?.replace(/\.md$/, "") ?? "";
        return `${file.path.endsWith(".md") ? "" : "!"}[[${name}${alias ? `|${alias}` : ""}]]`;
      }
    },
    workspace: {
      openLinkText: (...args: unknown[]) => Promise.resolve(opened.push(args)),
      trigger: (_name: string, details: Record<string, unknown>) => hovered.push(details)
    },
    vault: {
      getFileByPath: () => note,
      read: () => Promise.resolve(state.content),
      process: (_file: TFile, change: (content: string) => string) =>
        Promise.resolve((state.content = change(state.content)))
    }
  };
  return { app: app as unknown as App, opened, hovered, state };
}

const createLinks = (app: App, names: string[], columns: string[]) =>
  new NoteLinks(app, names, columns, "Notes/a.md", {} as HoverParent);

interface FakeLink {
  options: { text: string; href: string };
  onclick: (event: unknown) => void;
  onmouseover: (event: unknown) => void;
}

function render(links: NoteLinks, value: SqlValue, column = 0): FakeLink | null {
  let link: FakeLink | null = null;
  const container = {
    createEl: (_tag: string, options: FakeLink["options"]) => (link = { options } as FakeLink)
  };
  const isLinked = links.renderLink(container as unknown as HTMLElement, value, column);
  assert.equal(isLinked, link !== null);
  return link;
}

test("links only existing notes in the listed columns", () => {
  const links = createLinks(createApp().app, ["HOST"], ["host", "other"]);
  assert.deepEqual(render(links, "web-01")?.options.href, "Servers/web-01.md");
  assert.equal(render(links, "[[web-01|Web]]")?.options.text, "web-01");
  assert.equal(render(links, 2026)?.options.href, "2026.md");
  for (const value of ["missing", "", " ", null, new Uint8Array(1)]) {
    assert.equal(render(links, value), null);
  }
  assert.equal(render(links, "web-01", 1), null);
});

test("reports link columns that are not in the result", () => {
  assert.throws(() => createLinks(createApp().app, ["hsot"], ["host", "owner"]), /"hsot".*host, owner/);
});

test("opens the note once and shows a hover preview", () => {
  const { app, opened, hovered } = createApp();
  const link = render(createLinks(app, ["host"], ["host"]), "web-01");
  let stopped = 0;
  const event = { ctrlKey: true, preventDefault: () => {}, stopPropagation: () => (stopped += 1) };
  link?.onclick(event);
  link?.onmouseover(event);
  assert.deepEqual(opened, [["Servers/web-01.md", "Notes/a.md", true]]);
  assert.equal(hovered[0].linktext, "Servers/web-01.md");
  assert.equal(stopped, 2);
});

test("writes real links into snapshots and escapes them in tables", async () => {
  const { app, state } = createApp();
  const sql = "SELECT host, n FROM t";
  const block = { ...parseSqliteQueryBlock(`source: a.db\nlinks: host\nsql: ${sql}`), sql };
  const rows: SqlValue[][] = [["web-01", 1], ["Servers/web-01", 2], ["missing", 3], ["map.png", 4]];
  const text = "```sqlite-query\n...\n```";
  state.content = `before\n${text}\nafter`;

  await embedSqliteQuerySnapshot(
    app,
    "Notes/a.md",
    { text, lineStart: 1, lineEnd: 3 } as MarkdownSectionInformation,
    block,
    "a.db",
    { columns: ["host", "n"], rows, sql: "", truncated: false },
    new Map(),
    createLinks(app, block.links, ["host", "n"])
  );

  assert.ok(
    state.content.endsWith(
      [
        "| host | n |",
        "| --- | --- |",
        "| [[web-01]] | 1 |",
        "| [[web-01\\|Servers/web-01]] | 2 |",
        "| missing | 3 |",
        "| [[map.png]] | 4 |",
        "after"
      ].join("\n")
    ),
    state.content
  );
});
