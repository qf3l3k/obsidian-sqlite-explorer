# Changelog

All notable changes to this project will be documented in this file.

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
