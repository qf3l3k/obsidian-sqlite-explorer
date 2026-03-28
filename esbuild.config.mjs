import esbuild from "esbuild";
import { builtinModules } from "node:module";
import fs from "node:fs";
import path from "node:path";

const watch = process.argv.includes("--watch");
const outdir = ".";
const external = [
  "obsidian",
  "electron",
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`)
];

const copyStaticFiles = () => ({
  name: "copy-static-files",
  setup(build) {
    build.onEnd(() => {
      for (const file of ["manifest.json", "styles.css"]) {
        fs.copyFileSync(path.join(process.cwd(), file), path.join(outdir, file));
      }
    });
  }
});

const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "es2020",
  sourcemap: "inline",
  outfile: path.join(outdir, "main.js"),
  external,
  loader: {
    ".wasm": "file"
  },
  assetNames: "assets/[name]",
  plugins: [copyStaticFiles()]
});

if (watch) {
  await ctx.watch();
  console.log("Watching for changes...");
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
