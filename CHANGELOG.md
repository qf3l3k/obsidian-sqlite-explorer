# Changelog

All notable changes to this project will be documented in this file.

## [1.4.1] - 2027-01-02

### Fixed

- Corrects two code comments that failed the automated review of the Obsidian plugin directory. The plugin works the same as 1.4.0.

## [1.4.0] - 2027-01-01

### Added

- Notes can use a saved query by its name, with `query:` instead of `sql:`. Changing the saved query updates all of them.
- The query runner has a field for each `:name` in a query. Queries that use note properties can now be saved and opened in the database browser.

### Changed

- **Copy as note block** in the list of saved queries copies a block that refers to the query by its name.

### Fixed

- The title bar above an external database shows its name.

## [1.3.0] - 2027-01-01

### Added

- **Desktop only:** databases outside the vault can be added in the settings and used by name, as in `source: external:Inventory`. They are read in parts, so very large files open right away. Phones and tablets cannot open them and show a message instead.

### Changed

- Requires Obsidian 1.8.7 or newer. Before, it was 1.8.3.

## [1.2.0] - 2026-12-30

### Added

- Queries can be saved under a name for each database, from the query runner or from a block in a note. Open them from the query runner, the settings, or the command palette with **Open saved query**.

### Fixed

- Settings changed by a sync service while Obsidian is open are no longer overwritten.

## [1.1.0] - 2026-12-30

### Added

- **Copy as note block** in the database browser copies a `sqlite-query` block that shows the current table, search or query in a note.
- Clicking a row in the database browser shows all its values in full.

### Fixed

- Copying or exporting the result of a custom query keeps the order chosen by clicking a column.

## [1.0.0] - 2026-12-29

### Added

- The database browser can page through whole tables and shows their number of rows. Before, only the first rows were reachable.
- A search box in the database browser finds rows containing a text in any column.

### Changed

- Sorting a table in the database browser sorts the whole table. Before, only the rows on screen were sorted.
- **Export CSV** exports the whole table instead of only the rows on screen.
- The **Preview row limit** setting is now called **Rows per page** and allows up to 500 rows.

### Fixed

- **Embed** no longer risks overwriting an edit made to the note at the same moment.
- On phones, the database browser keeps room for the rows when the query runner is open.
- Tables in `sqlite-query` blocks no longer have gaps around them or cramped rows.
- Copied and embedded tables stay intact when a column name contains `|`.
- Quickly switching between databases no longer shows the wrong one.
- **Open current database file in database browser** is only offered when a database is open, instead of failing silently.

## [0.9.0] - 2026-12-29

### Added

- The plugin works on phones and tablets, on both Android and iOS. Tap a line chart to read its values.

## [0.8.0] - 2026-12-26

### Added

- `view: bar` and `view: line` show `sqlite-query` results as charts.
- `docs/demo` has two sets of example notes with their own databases: a reading log, which the README examples also use, and an infrastructure inventory.

## [0.7.0] - 2026-12-26

### Added

- `sqlite-query` blocks can use note properties as `:name` parameters, and update when those properties change.
- `refresh: auto` re-runs a `sqlite-query` block when its database file changes.
- `links` turns values in the listed `sqlite-query` columns into links to notes, also in embedded snapshots.

### Changed

- Refreshing a `sqlite-query` block keeps the old result visible until the new one is ready.
- Queries using `?`, `@name` or `$name` now show an error. They were silently treated as `NULL` before.

## [0.6.1] - 2026-12-26

### Added

- Views are listed after tables in the table selector.

### Changed

- The plugin description now mentions querying and embedding results in notes.

### Fixed

- Databases in WAL mode no longer miss transactions that have not been checkpointed yet.
- Integers beyond 2^53 are shown and exported with all their digits.
- Valid queries are no longer rejected for using `replace()`, names such as `release`, or a comment after the final semicolon.
- Empty tables and queries without rows show their column headers.
- The row limit now also stops reading early for queries with a `LIMIT` in a subquery or a trailing comment.
- A table that cannot be read no longer blocks the rest of the database browser.
- A failed refresh keeps the previously loaded data usable.

## [0.6.0] - 2026-04-21

### Changed

- Embedded the `sql.js` WebAssembly binary into `main.js` at build time.
- Removed the runtime dependency on `assets/sql-wasm.wasm`, making release packaging compatible with the standard Obsidian Community Plugin asset set.

### Technical Notes

- Releases now only need `manifest.json`, `main.js`, and `styles.css`.
- Database access remains desktop-only and read-only; vault database files are still loaded from disk into in-memory SQLite sessions.

## [0.5.0] - 2026-04-09

### Changed

- **Toolbar redesign** — the meta bar (filename + table count) is folded into the single toolbar row, saving a full row of vertical space in the chrome area.
- **Stable toggle labels** — Schema and Query buttons now use fixed labels with Obsidian's `mod-cta` accent style when active, replacing the verbose "Show/Hide Schema" / "Show/Hide Query" pattern. `aria-pressed` is set on both buttons for accessibility.
- **Copy Markdown and Export CSV** moved from the toolbar into the result header, placing them directly next to the row count they act on.
- Result header title now shows the actual selected table name or "Custom query" instead of the hardcoded "Table" label.

### Fixed

- Schema and Query toggle buttons previously had no visible active indication because `color-mix(... transparent)` was overridden by Obsidian's button reset. Replaced with Obsidian's native `mod-cta` class for a reliable accent highlight.

## [0.4.0] - 2026-04-09

### Added

- **Column type hints** — each column header in the result grid now shows the SQLite declared type (e.g. `integer`, `text`) as a small muted label below the column name. The schema is fetched once per render and shared with the schema panel, so no extra query is issued.
- **Cmd+Enter / Ctrl+Enter** keyboard shortcut runs the query in the query runner. The Run button tooltip and the hint text below the editor are updated to mention the shortcut.
- **Sticky first column** — the first column remains visible when scrolling a wide table horizontally. The hover highlight is blended against the solid background so it appears correctly over the sticky cell.

### Changed

- Query runner error message is now shown immediately below the Run/Reset buttons, above the "Allowed: SELECT…" hint line, so errors are easier to spot.
- `formatCellAsText` extracted from `exportHelpers.ts` and reused in `sqliteQueryEmbed.ts`, removing a duplicate private function.

### Fixed

- Client-side column sorting: clicking a column header sorts the currently loaded rows by that column. A second click reverses the direction; `NULL` values always sort last. Sort resets when switching tables or running a new query.
- Type-aware cell rendering: `NULL` values show a `null` badge, `BLOB` values show a size badge, and numeric values are right-aligned with tabular-nums font. The database browser now uses the same `renderCell` helper as embedded query blocks.
- Table row height, column separators, and `max-width` clamping tightened to match a denser Bases-style layout.

## [0.3.0] - 2026-04-09

### Fixed

- SQL validation incorrectly rejected queries containing blocked keywords (e.g. `UPDATE`, `DELETE`) inside quoted identifiers or string literals. A `stripLiterals()` step now removes single-quoted strings, double-quoted identifiers, and backtick identifiers before the keyword scan.
- `runReadOnlyQuery` previously fetched the entire result set into memory before applying the row cap. A `LIMIT safeMaxRows+1` clause is now injected at the SQL level when no LIMIT is already present, so only the needed rows are loaded. The same technique is applied to `previewTable`.
- `SqliteQueryBlockRenderer.render()` continued writing to the DOM after the component was unloaded. A `cancelled` flag set in `onunload()` guards all post-`await` DOM writes and ensures the acquired session is released cleanly.

### Changed

- `SqliteDatabaseView.renderLoadedState()` decomposed into focused private helpers (`renderMetaBar`, `renderToolbar`, `renderActiveQuery`, `renderResultHeader`, `renderResultGrid`). Button `onclick` handlers are now wired immediately after the result is computed rather than ~150 lines after button creation.
- `sqlite-query` blocks now share a single database session per vault path when multiple blocks on the same note reference the same file. A `SessionRegistry` ref-counts open sessions and closes them once all renders on a page complete.
- All internal `sqlite-poc-*` CSS class names renamed to `sqlite-*`. Error messages and `package.json` description no longer reference "proof of concept".
- `manifest.json` and `package.json` versions are now kept in sync with the release tag.

### Added

- ESLint with `@typescript-eslint/recommended` rules. `npm run lint` and `npm run lint:fix` scripts added.
- `"type": "module"` added to `package.json`, eliminating Node module-type warnings during test runs.

### Removed

- `totalRows` field removed from `QueryResult` — no longer knowable without a separate `COUNT(*)` query once `LIMIT` injection is in place. UI now shows `500+ results` instead of `500/10000 results`.
- Empty placeholder file `src/ui/SqliteExplorerView.ts` deleted.

## [0.2.0] - 2026-03-28

### Added

- Custom desktop SQLite file view for `.sqlite`, `.sqlite3`, and `.db` files opened directly from the vault.
- Table browser with sticky toolbar, table selector, schema inspection, read-only query runner, and result preview grid.
- `sqlite-query` fenced code block rendering in reading view with `table`, `list`, and `value` modes.
- `Embed` action for `sqlite-query` blocks to replace live queries with static markdown snapshots and timestamps.
- Settings for preview row limit and maximum rendered query result size.
- Per-database persisted UI state for last selected table.
- Result export helpers for copying the current result as a Markdown table and exporting the current result as CSV.

### Changed

- Refined the database browser UI toward a denser, Bases-inspired table layout.
- Improved error handling, empty states, tooltips, and result truncation messaging.
- Updated README usage and documentation for desktop-first behavior, code blocks, embedding, and settings.

### Technical Notes

- SQLite access uses `sql.js` with the WASM binary loaded from disk at runtime.
- Database access remains operationally read-only via in-memory snapshots of vault database files.

## [0.1.0] - 2026-03-28

### Added

- Initial desktop-only SQLite proof of concept for Obsidian.
- Support for opening vault SQLite database files in read-only mode from `.sqlite`, `.sqlite3`, and `.db`.
- User table listing and default `SELECT * FROM <table> LIMIT n` preview.
- Schema inspection panel for the selected table.
- Read-only query runner with validation for `SELECT` and `WITH ... SELECT`.

### Technical Notes

- Chosen SQLite library: `sql.js`, to avoid native Electron rebuild requirements and simplify plugin packaging.
