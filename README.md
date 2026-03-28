# SQLite POC for Obsidian

This repository contains a proof-of-concept desktop-only Obsidian plugin that:

- opens SQLite database files directly from the vault file tree
- supports `.sqlite`, `.sqlite3`, and `.db`
- lists user tables from `sqlite_master`
- executes `SELECT * FROM <table> LIMIT <n>` for preview
- renders a dedicated database browser view with a toolbar and preview grid
- renders `sqlite-query` fenced code blocks in reading view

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
- query output can also be large, so the plugin includes configurable row caps for previews and rendered query results

## Packaging notes

- `sql.js` requires shipping `sql-wasm.wasm` alongside `main.js`
- the provided `esbuild.config.mjs` emits the WASM asset into `assets/` and the plugin loads it from disk with `wasmBinary` at runtime
- this approach is materially simpler than packaging native modules for Obsidian's Electron version

## Build

1. Install dependencies with `npm install`
2. Run `npm run build`
3. Copy `manifest.json`, `main.js`, `styles.css`, and the emitted `assets/` directory into your vault plugin folder

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries, shared service rules, and testing scope.

## Usage

1. Enable the plugin in Obsidian desktop
2. Open any vault file ending in `.sqlite`, `.sqlite3`, or `.db`
3. Obsidian will open it in the custom SQLite database browser view
4. Use the toolbar to switch tables, inspect schema, run read-only SQL, copy results as Markdown, or export CSV

## sqlite-query Blocks

In reading view, the plugin also renders fenced `sqlite-query` blocks against a vault-relative SQLite source.

Example:

```sqlite-query
source: Assets/Data/infra.sqlite
view: table
refresh: manual
sql: |
  SELECT hostname, role, ip_address
  FROM servers
  ORDER BY hostname;
```

Supported fields:

- `source`: vault-relative path to a `.sqlite`, `.sqlite3`, or `.db` file
- `view`: `table`, `list`, or `value`
- `refresh`: currently `manual`
- `sql`: multiline SQL block

Notes:

- blocks render in reading view
- the same read-only SQL validation rules are used as in the database browser
- rendered blocks support `Refresh` and `Embed`
- `Embed` replaces the live block with a static markdown snapshot and embedded timestamp metadata

## Settings

The settings tab exposes desktop-first limits for:

- default table preview row limit
- maximum rendered rows for custom queries and `sqlite-query` blocks

The plugin also remembers the last selected table for each database file.
