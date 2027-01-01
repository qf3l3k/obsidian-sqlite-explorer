# Architecture

## Overview

The plugin is organized around a few clear module boundaries:

- `src/sqlite/`
  SQLite access, query execution, schema inspection, and SQL safety validation.
- `src/ui/`
  Obsidian view components and rendering helpers only. UI modules should not implement SQL policy.
- `src/blocks/`
  `sqlite-query` fenced code block parsing, rendering, and embedding.
- `src/charts/`
  Chart data preparation (`chartData.ts`, no DOM access) and drawing for `bar` and `line` blocks. No chart library is used.
- `src/state/`
  Persisted UI state such as the last selected table for a database file, saved queries (`SavedQueryStore`) and external databases (`ExternalDatabaseStore`). The locations of external files are kept in the local storage of each computer, not in the synced plugin data.
- `src/main.ts`
  Plugin wiring, registration, and shared service access.

## Packaging

- SQLite is provided by `sql.js`.
- The sql.js WebAssembly binary is imported with esbuild's `binary` loader and embedded into `main.js`.
- Runtime database files are still read from the vault filesystem, but the plugin no longer needs an `assets/sql-wasm.wasm` sidecar in released builds.

## Core Rules

- `SqliteDatabaseSession` is the source of truth for query execution.
- `validateReadOnlySql` is the single place for SQL rules shown to users. Sessions also set `PRAGMA query_only`, so SQLite itself rejects writes.
- The plugin also runs on mobile, which has no Node.js. Files are read through the vault adapter, and the build and lint fail if `src/` imports a Node module. Avoid Node globals such as `Buffer` too, and regular expression lookbehind, which iOS before 16.4 cannot parse.
- `readDatabaseImage` is the only way database files in the vault are read. It merges the `-wal` file in memory and never writes to disk.
- `ExternalDatabaseReader` is the only way files outside the vault are read, on desktop only. It gives sql.js an object that reads parts of the file on demand, and repeats a query if another program changed what it relied on. Its file functions come from `getDesktopFileSystem`, the only place that uses Node, which returns `null` on mobile.
- A database is identified by its vault path or by `external:<name>`. Only `externalPath.ts` knows this format.
- UI modules call shared SQLite/session methods instead of implementing their own SQL behavior.
- Reading-view `sqlite-query` blocks and the database browser share the same query safety rules and result limits.

## Data Flow

### Database browser view

1. `SqliteDatabaseView` (files in the vault) or `ExternalDatabaseView` tells its `DatabaseBrowser` which database to show, which asks the plugin for a session.
2. The session lists tables, previews rows, inspects schema, and runs validated queries.
3. UI state such as the last selected table is persisted via `PersistedStateService`.

### sqlite-query blocks

1. `sqliteQueryBlockParser` parses fenced block fields.
2. `SqliteQueryBlockRenderer` resolves the database path and, for a `query` field, the SQL of the saved query. The plugin triggers `saved-queries-changed` when saved queries change, and the block renders again if its own did.
3. `buildNoteParameters` turns the note's properties into values for `:name` parameters, which are bound and never inserted into the SQL text.
4. A shared session is opened via the plugin, the query is executed through `runReadOnlyQuery`, and the result is rendered.
5. `NoteLinks` turns values in the `links` columns into note links, for both the rendered block and the snapshot.
6. The block renders again when a property it uses changes and, with `refresh: auto`, when the database file changes.
7. `Embed` rewrites the note with a static markdown snapshot.

## Testing

The current tests focus on the most critical pure logic:

- SQL validator rules
- `sqlite-query` block parser behavior
- Database sessions and WAL merging, against real SQLite files
- External databases that are changed during a query, in every journal mode
- Every query in the README and the demo notes, against the databases in `docs/demo`

These tests live under `tests/` and run through Node's built-in test runner. `scripts/run-tests.mjs` bundles them first, replacing `obsidian` with a stub. They need Node 24 for `node:sqlite`.

### Testing on a phone or tablet

`npm run build:test-vault` writes a zip file to `dist/`, named after the current commit. It contains a complete vault with the plugin enabled, the demo notes, a checklist and two large databases.

- **Android:** unzip it into a folder such as `Documents`, then choose **Open folder as vault** in Obsidian.
- **iPad and iPhone:** in the Files app, move the zip file to **On My iPad → Obsidian** and tap it. The folder then appears in Obsidian's vault list.

Trust the vault when Obsidian asks about community plugins, then open **Test checklist**. Each build is a separate vault, so old ones can be deleted.
