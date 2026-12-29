// Packs the built plugin, the demo notes and a checklist into a vault that can
// be unzipped on a phone or tablet. Run it with: npm run build:test-vault
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createZip } from "./zip.mjs";

const OUTPUT_FOLDER = "dist";
const DEMO_FOLDER = "docs/demo";
const LARGE_DATABASE_SIZES_MB = [50, 200];

const runGit = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const isModified = runGit("status", "--porcelain") !== "";
const build = `${runGit("rev-parse", "--short", "HEAD")}${isModified ? "-modified" : ""}`;
const vaultName = `sqlite-test-${build}`;
const { id: pluginId } = JSON.parse(fs.readFileSync("manifest.json", "utf8"));

/** Creates a database of zeros, which is large on the device but not in the zip file. */
function createLargeDatabase(sizeMb) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-explorer-"));
  try {
    const file = path.join(folder, "large.sqlite");
    const database = new DatabaseSync(file);
    database.exec(`
      CREATE TABLE filler (id INTEGER PRIMARY KEY, data BLOB NOT NULL);
      INSERT INTO filler (data)
        WITH RECURSIVE counter(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM counter WHERE n < ${sizeMb * 256})
        SELECT zeroblob(4000) FROM counter;
    `);
    database.close();
    return fs.readFileSync(file);
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
}

const files = new Map();
const addFile = (name, content) => files.set(`${vaultName}/${name}`, Buffer.from(content));

for (const name of ["main.js", "manifest.json", "styles.css"]) {
  addFile(`.obsidian/plugins/${pluginId}/${name}`, fs.readFileSync(name));
}
addFile(".obsidian/community-plugins.json", JSON.stringify([pluginId]));
addFile(".obsidian/app.json", JSON.stringify({ defaultViewMode: "preview" }));

const checklist = fs.readFileSync("scripts/test-vault/Test checklist.md", "utf8");
addFile("Test checklist.md", checklist.replace("{{build}}", build));

for (const entry of fs.readdirSync(DEMO_FOLDER, { recursive: true, withFileTypes: true })) {
  const file = path.join(entry.parentPath, entry.name);
  const name = path.relative(DEMO_FOLDER, file).split(path.sep).join("/");
  if (entry.isFile() && name !== "README.md") addFile(name, fs.readFileSync(file));
}
for (const size of LARGE_DATABASE_SIZES_MB) addFile(`large/${size} MB.sqlite`, createLargeDatabase(size));

fs.mkdirSync(OUTPUT_FOLDER, { recursive: true });
const output = path.resolve(OUTPUT_FOLDER, `${vaultName}.zip`);
fs.writeFileSync(output, createZip(files));
console.log(`Wrote ${output} (${(fs.statSync(output).size / 1e6).toFixed(1)} MB)`);
