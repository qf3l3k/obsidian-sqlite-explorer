# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Desktop-only Obsidian plugin that allows users to browse SQLite databases as first-class Obsidian files and embed live query results in notes.

## Development Commands

```bash
npm run build      # Bundle with esbuild → main.js
npm run dev        # Watch mode for development
npm test           # Run tests (Node built-in runner, no Jest)
```

Tests run with Node's built-in test module (requires Node 18+):
```bash
node --test --experimental-strip-types tests/*.test.ts
```

To run a single test file:
```bash
node --test --experimental-strip-types tests/sqlValidation.test.ts
```

There is **no linter or formatter configured** in this project.

## Architecture

### Two UX Modes

1. **Standalone database view** – opening `.sqlite`, `.sqlite3`, `.db` files routes to `SqliteDatabaseView` (a `FileView`). Full toolbar: table selector, schema inspector, query runner, CSV/Markdown export.

2. **Embedded query blocks** – fenced ` ```sqlite-query ``` ` blocks in notes, processed by `SqliteQueryBlockRenderer` (a `MarkdownRenderChild`). Renders a single read-only query result with optional "Embed as snapshot" that converts the live block to static Markdown.

### Key Files

| File | Role |
|------|------|
| `src/main.ts` | Plugin entry point: registers view, extensions, block processor, commands, settings tab |
| `src/sqlite/SqliteService.ts` | Lazy-initializes sql.js WASM; opens database files into memory as `Uint8Array`; manages `SqliteDatabaseSession` instances |
| `src/sqlite/sqlValidation.ts` | Whitelist-based read-only SQL validation (blocks all non-SELECT statements) |
| `src/ui/SqliteDatabaseView.ts` | Main database browser UI (`FileView`) |
| `src/blocks/SqliteQueryBlockRenderer.ts` | Embedded block renderer and snapshot logic |
| `src/blocks/sqliteQueryBlockParser.ts` | Parses fenced block fields (source, sql, view, refresh) |
| `src/state/PersistedStateService.ts` | Persists last-selected table per database file using Obsidian's `loadData`/`saveData` |

### SQLite Integration

Uses **sql.js** (WebAssembly), not native SQLite. The `.wasm` file is emitted to `assets/` by esbuild and loaded at runtime via `path.resolve(pluginDir, wasmAssetPath)`. The entire database file is read into RAM as a `Uint8Array` – there is no write-back to disk.

All user queries pass through `validateReadOnlySql()` before execution. Only `SELECT` and `WITH...SELECT` are permitted; multi-statement queries are rejected.

### UI Technology

Plain TypeScript + DOM manipulation via Obsidian's `createEl()` / `createDiv()` helpers. No React, Svelte, or Vue. The query editor is a plain `<textarea>` (no CodeMirror). CSS uses BEM-like `sqlite-poc-*` class naming in `styles.css`.

### Build System

`esbuild.config.mjs` bundles everything to CommonJS `main.js` (required by Electron/Obsidian). WASM files use esbuild's `file` loader and are copied to `assets/`. The post-build step copies `manifest.json` and `styles.css` to the output root.

## Git Workflow

Use **GitFlow**: branch from `develop` for features/bugfixes, hotfixes branch from `main`. Releases are tagged (existing: `v0.1.0`, `v0.2.0`). Never commit directly to `main` or `develop`.

```bash
git checkout develop
git checkout -b feature/your-feature-name
```

## Testing Conventions

Tests use Node's built-in `assert/strict` and `node:test`. Only business logic is tested (SQL validation, block parsing) — no UI or Obsidian API mocking. New tests go in `tests/*.test.ts`.
