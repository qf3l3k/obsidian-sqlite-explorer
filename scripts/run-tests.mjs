// Bundles the tests like the plugin itself, because Node cannot resolve the
// "obsidian" module or import .wasm files as bytes. Then runs them with node --test.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import esbuild from "esbuild";

const outdir = path.resolve("node_modules/.cache/sqlite-explorer-tests");
const testFiles = fs.readdirSync("tests").filter((name) => name.endsWith(".test.ts"));

fs.rmSync(outdir, { recursive: true, force: true });
await esbuild.build({
  entryPoints: testFiles.map((name) => path.join("tests", name)),
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "node24",
  sourcemap: "inline",
  outdir,
  outExtension: { ".js": ".cjs" },
  alias: { obsidian: path.resolve("tests/stubs/obsidian.ts") },
  loader: { ".wasm": "binary" },
  logLevel: "warning"
});

const bundles = testFiles.map((name) => path.join(outdir, name.replace(/\.ts$/, ".cjs")));
const { status } = spawnSync(process.execPath, ["--enable-source-maps", "--test", ...bundles], { stdio: "inherit" });
process.exit(status ?? 1);
