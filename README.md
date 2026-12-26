# SQLite Explorer for Obsidian

A desktop-only Obsidian plugin for browsing SQLite databases stored in your vault. Open any `.sqlite`, `.sqlite3`, or `.db` file directly in Obsidian and query it with a read-only SQL runner, or embed live query results in your notes using fenced code blocks.

<a href="https://buymeacoffee.com/qf3l3k">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" width="180">
</a>

## Features

- Opens SQLite database files from the vault file tree in a dedicated browser view
- Table selector, schema inspector, read-only SQL runner, Markdown copy, and CSV export
- `sqlite-query` fenced code blocks rendered in reading view with `table`, `list`, and `value` display modes
- Static snapshot embedding — convert a live query block into a Markdown table frozen at a point in time
- Configurable row limits for previews and query results
- Per-database memory of the last selected table

## Installation

### Community Plugins

1. Open `Settings -> Community Plugins`.
2. Search for `SQL Explorer`.
3. Install and enable.

### From vault plugin folder

1. Run `npm install && npm run build`
2. Copy `manifest.json`, `main.js`, and `styles.css` into your vault's `.obsidian/plugins/sqlite-explorer/` folder
3. Enable the plugin in **Settings → Community plugins**

### Development

```bash
npm install
npm run dev      # watch mode — rebuilds on file changes
npm run lint     # ESLint check
npm run typecheck
npm test         # run unit tests (needs Node 24)
```

## Database Browser View

Open any `.sqlite`, `.sqlite3`, or `.db` file from the vault file tree. Obsidian routes it to the SQLite browser view automatically.

**Toolbar controls:**

| Control | Description |
|---------|-------------|
| Table selector | Switch between user tables in the database |
| Refresh | Reload the database file from disk |
| Show/Hide Schema | Toggle column schema for the selected table (name, type, primary key, nullability, default) |
| Show/Hide Query | Toggle the read-only SQL runner |
| Copy Markdown | Copy the current result grid as a Markdown table |
| Export CSV | Save the current result as a CSV file next to the database in the vault |

You can also open a database file via the command palette: **Open current SQLite file in database browser**.

## sqlite-query Blocks

Embed a live database query in any note using a fenced `sqlite-query` block. Blocks render in **reading view** only.

### Basic syntax

````markdown
```sqlite-query
source: Assets/data.sqlite
sql: |
  SELECT name, population
  FROM cities
  ORDER BY population DESC
```
````

### All fields

| Field | Required | Default | Description |
|-------|----------|---------|-------------|
| `source` | Yes | — | Path to the database file (see [Path resolution](#path-resolution)) |
| `sql` | Yes | — | The SQL query to execute (must be a `SELECT` or `WITH … SELECT`) |
| `view` | No | `table` | Display mode: `table`, `list`, `value`, `bar`, or `line` |
| `refresh` | No | `manual` | `manual` re-runs the query only when the note is rendered or you click **Refresh**. `auto` also re-runs it when the database file changes (see [Automatic refresh](#automatic-refresh)) |
| `links` | No | — | Result columns whose values link to notes, separated by commas (see [Linking to notes](#linking-to-notes)) |

### Path resolution

- **Vault-root path**: prefix with `/` — the leading slash is stripped and the path is resolved from the vault root.
  ```
  source: /Assets/databases/inventory.sqlite
  ```
- **Note-relative path**: no leading slash — resolved relative to the folder containing the note.
  ```
  source: ../data/inventory.sqlite
  ```

### Using note properties

Write `:name` in the SQL to use a property of the note. This makes one query reusable across notes, for example in a template:

````markdown
---
hostname: web-01
---

```sqlite-query
source: /data/infrastructure.sqlite
sql: |
  SELECT role, ip_address, status
  FROM servers
  WHERE hostname = :hostname
```
````

The block updates when the property changes. Values are passed to SQLite separately from the SQL, so quotes and other special characters are safe. Do not put quotes around `:name`.

- Names are not case-sensitive. Spaces and hyphens become underscores, so `Due date` is `:due_date`.
- `:note_name`, `:note_path` and `:note_folder` are always available.
- Checkboxes are `1` or `0`, and empty properties are `NULL`.
- A link such as `[[web-01]]` is passed as `web-01`.
- Lists are passed as JSON: `WHERE tag IN (SELECT value FROM json_each(:tags))`.
- A property the note does not have is reported as an error.

### Linking to notes

List columns in `links` to turn their values into links to the notes with those names:

````markdown
```sqlite-query
source: /data/infrastructure.sqlite
links: hostname, owner
sql: |
  SELECT hostname, owner, status
  FROM servers
```
````

- `web-01` links to `web-01.md`, wherever it is in the vault. Paths such as `Servers/web-01` and values stored as `[[web-01]]` work too.
- Values without a matching note stay plain text. Refresh the block after creating a note to link it.
- Use the column name shown in the result, so `links: host` for `SELECT hostname AS host`.
- **Embed** writes real links into the snapshot, so they appear in backlinks and the graph. Links in a live block do not.

### Automatic refresh

With `refresh: auto`, a block re-runs its query when the database file or its `-wal` file changes, at most once per second. The file must be in a folder that Obsidian shows, because Obsidian does not report changes in hidden folders.

### View modes

**`table`** (default) — renders a standard grid, one row per database row.

````markdown
```sqlite-query
source: /data/shop.sqlite
view: table
sql: |
  SELECT product, price, stock
  FROM inventory
  LIMIT 10
```
````

**`list`** — renders each row as a vertical key–value list. Useful when rows have many columns or when column names are meaningful labels.

````markdown
```sqlite-query
source: /data/shop.sqlite
view: list
sql: |
  SELECT *
  FROM products
  WHERE id = 42
```
````

**`value`** — renders only the first cell of the first row as plain text. Useful for embedding a single computed value inline.

````markdown
```sqlite-query
source: /data/shop.sqlite
view: value
sql: |
  SELECT COUNT(*) FROM orders WHERE status = 'pending'
```
````

**`bar`** and **`line`** — draw a chart. The first column has the labels, and every other column is a series of numbers (up to 8).

````markdown
```sqlite-query
source: /data/shop.sqlite
view: line
sql: |
  SELECT date(created_at) AS day,
         COUNT(*) AS orders,
         SUM(status = 'returned') AS returned
  FROM orders
  GROUP BY day
```
````

- Use `bar` to compare named things. Bars keep the order of the query, so add `ORDER BY` to rank them. Labels can be [linked to notes](#linking-to-notes).
- Use `line` for change over time. Dates such as `2026-04-21` or `2026-04-21 08:15:00` and numbers are placed to scale, other labels are evenly spaced. `NULL` leaves a gap in the line.
- To split one column into several series, use one expression per series, such as `SUM(severity = 'major') AS major`.
- **Show data** below the chart opens the values as a table. **Embed** saves that table, not the chart.

### Refresh and Embed buttons

Each rendered block has two action buttons in its header:

- **Refresh** — re-runs the query against the current state of the database file on disk.
- **Embed** — replaces the live `sqlite-query` block with a static Markdown snapshot. The snapshot includes a timestamp and a frozen copy of the result as a Markdown table, making it safe to share or archive without requiring the database file.

### SQL rules

The plugin enforces read-only SQL. A query is accepted only if it:

- starts with `SELECT` or `WITH … SELECT`
- is a single statement (a trailing semicolon is fine)
- contains none of the following keywords outside of quoted identifiers or string literals: `INSERT`, `UPDATE`, `DELETE`, `REPLACE INTO`, `CREATE`, `ALTER`, `DROP`, `COMMIT`

Keywords that appear inside quoted identifiers (e.g. `"delete_log"`) or string literals (e.g. `WHERE action = 'drop'`) are permitted.

### Multiple blocks pointing to the same database

When a note contains several `sqlite-query` blocks referencing the same database file, all blocks share a single in-memory database session opened on first render. The session is closed automatically once all blocks on the page have finished rendering, so the file is only read from disk once per render cycle.

## Settings

Open **Settings → SQLite Plugin** to configure:

| Setting | Default | Description |
|---------|---------|-------------|
| Preview row limit | 100 | Maximum rows shown when browsing a table in the database view |
| Max query result rows | 500 | Maximum rows returned by custom queries and `sqlite-query` blocks |

The plugin remembers the last selected table for each database file across sessions.

## Technical notes

**Why sql.js?**  
The plugin uses [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly) rather than native bindings like `better-sqlite3`. This avoids native Node/Electron rebuild requirements inside Obsidian's desktop runtime.

Since `0.6.0`, the sql.js WASM binary is embedded into `main.js` at build time. Release packages only need the standard Obsidian Community Plugin assets: `manifest.json`, `main.js`, and `styles.css`.

**Read-only by design**  
The database file is read into memory as a `Uint8Array` and opened as an in-memory SQLite database. No changes are ever written back to disk. Row caps (configurable in settings) limit memory use from large result sets.

**Architecture**  
See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries, data flow, and testing scope.
