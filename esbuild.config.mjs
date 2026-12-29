import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";

const watch = process.argv.includes("--watch");
const outdir = ".";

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
  // Obsidian on phones has no Node.js, so importing its modules has to fail the build.
  platform: "browser",
  target: "es2020",
  sourcemap: "inline",
  outfile: path.join(outdir, "main.js"),
  external: ["obsidian"],
  loader: {
    ".wasm": "binary"
  },
  plugins: [copyStaticFiles()]
});

if (watch) {
  await ctx.watch();
  console.log("Watching for changes...");
} else {
  await ctx.rebuild();
  await ctx.dispose();
}
