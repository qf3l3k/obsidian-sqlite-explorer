# SQLite POC for Obsidian

This repository contains a proof-of-concept desktop-only Obsidian plugin that:

- opens SQLite database files directly from the vault file tree
- supports `.sqlite`, `.sqlite3`, and `.db`
- lists user tables from `sqlite_master`
- executes `SELECT * FROM <table> LIMIT <n>` for preview
- renders a dedicated database browser view with a toolbar and preview grid

## Library choice

The implementation uses `sql.js` rather than `better-sqlite3` or `sqlite3`.

Why:

- it avoids native Node/Electron rebuild requirements inside Obsidian's desktop runtime
- it bundles cleanly into an Obsidian plugin with a single WASM sidecar
- it is sufficient for read-only inspection of a database file loaded from disk

Tradeoff:

- the plugin reads the database file bytes and opens them as an in-memory SQLite database
- that means the proof of concept is operationally read-only, but it is not using SQLite's on-disk `mode=ro` file handle semantics
- very large databases will increase memory use because the full file is loaded into memory

## Packaging notes

- `sql.js` requires shipping `sql-wasm.wasm` alongside `main.js`
- the provided `esbuild.config.mjs` emits the WASM asset into `assets/` and the plugin loads it from disk with `wasmBinary` at runtime
- this approach is materially simpler than packaging native modules for Obsidian's Electron version

## Build

1. Install dependencies with `npm install`
2. Run `npm run build`
3. Copy `manifest.json`, `main.js`, `styles.css`, and the emitted `assets/` directory into your vault plugin folder

## Usage

1. Enable the plugin in Obsidian desktop
2. Open any vault file ending in `.sqlite`, `.sqlite3`, or `.db`
3. Obsidian will open it in the custom SQLite database browser view
4. Use the toolbar to switch tables and refresh the preview
