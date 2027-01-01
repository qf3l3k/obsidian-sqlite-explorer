import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { FileSystemAdapter, type Vault } from "obsidian";
import { buildNoteParameters } from "../src/blocks/noteParameters";
import { parseSqliteQueryBlock } from "../src/blocks/sqliteQueryBlockParser";
import { buildChartData } from "../src/charts/chartData";
import { SqliteService } from "../src/sqlite/SqliteService";

// Stands in for a vault that has the demo folders at its top level.
const DEMO_VAULT = "docs/demo";

const demoNotes = fs
  .readdirSync(DEMO_VAULT, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".md") && name !== "README.md");

/** Reads simple `name: value` properties, which is all the examples use. */
function readProperties(text: string): Record<string, unknown> {
  const frontmatter = /^---\n([\s\S]*?)\n---$/m.exec(text)?.[1] ?? "";
  return Object.fromEntries(
    [...frontmatter.matchAll(/^(\w+): "?(.*?)"?$/gm)].map(([, name, value]) => [name, /^\d+$/.test(value) ? Number(value) : value])
  );
}

function findBlocks(text: string): string[] {
  return [...text.matchAll(/^```sqlite-query\n([\s\S]*?)^```$/gm)].map(([, block]) => block);
}

/** Runs every block in the text, as if it were a note at the given path in the demo vault. */
async function checkBlocks(text: string, notePath: string): Promise<void> {
  const adapter = new (FileSystemAdapter as unknown as new (basePath: string) => FileSystemAdapter)(DEMO_VAULT);
  const service = new SqliteService({ adapter } as unknown as Vault, () => assert.fail());
  const parameters = buildNoteParameters(notePath, readProperties(text));
  const blocks = findBlocks(text);
  assert.ok(blocks.length > 0, "no sqlite-query blocks found");

  for (const source of blocks) {
    const block = parseSqliteQueryBlock(source);
    const databasePath = block.source.startsWith("/")
      ? block.source.slice(1)
      : path.posix.join(path.posix.dirname(notePath), block.source);
    const session = await service.openDatabasePath(databasePath);
    assert.ok(block.sql);
    const result = session.runReadOnlyQuery(block.sql, undefined, parameters);
    assert.ok(result.rows.length > 0, `no rows for:\n${block.sql}`);
    for (const column of block.links) assert.ok(result.columns.includes(column), `no column ${column}`);
    if (block.view === "bar" || block.view === "line") buildChartData(result);
  }
}

for (const name of demoNotes) {
  test(`demo note "${name}" has working queries`, async () => {
    await checkBlocks(fs.readFileSync(path.join(DEMO_VAULT, name), "utf8"), name);
  });
}

test("README examples work with the demo database", async () => {
  // Each example is a note of its own, fenced with four backticks.
  const readme = fs.readFileSync("README.md", "utf8");
  const examples = [...readme.matchAll(/^````markdown\n([\s\S]*?)^````$/gm)].map(([, example]) => example);
  assert.equal(findBlocks(readme).length, examples.length);
  // External databases have no demo file, and saved queries are not part of the demo.
  const ownExamples = examples.filter((example) => !/^source: external:|^query: /m.test(example));
  assert.equal(ownExamples.length, examples.length - 2);
  for (const example of ownExamples) await checkBlocks(example, "Example.md");
});
