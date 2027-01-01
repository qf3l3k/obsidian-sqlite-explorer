# SQLite Explorer for Obsidian

An Obsidian plugin for browsing SQLite databases stored in your vault, on desktop and mobile. On desktop, it can also read [databases outside the vault](#external-databases-desktop-only). Open any `.sqlite`, `.sqlite3`, or `.db` file directly in Obsidian and query it with a read-only SQL runner, or embed live query results in your notes using fenced code blocks.

<a href="https://buymeacoffee.com/qf3l3k">
  <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" width="180">
</a>

![A note with a line chart and a bar chart drawn from a SQLite database](./docs/images/infrastructure.png)

## Features

- Opens SQLite database files from the vault file tree in a dedicated browser view
- Table selector, schema inspector, read-only SQL runner, Markdown copy, and CSV export
- Row details with every value in full
- Saved queries, opened from the browser, the command palette or the settings, or used by name in notes
- One click turns a table, search or query into a live block for your notes
- `sqlite-query` fenced code blocks rendered as tables, lists, single values, or bar and line charts
- Static snapshot embedding — convert a live query block into a Markdown table frozen at a point in time
- Searching, sorting and paging across whole tables
- **Desktop only:** large databases outside the vault, read without loading them into memory
- Configurable page size and query result limit
- Per-database memory of the last selected table

## Installation

### Community Plugins

1. Open `Settings -> Community Plugins`.
2. Search for `SQLite Explorer`.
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
npm run build:demo  # rebuild the demo databases (needs Node 24)
npm run build:test-vault  # pack the plugin and demo notes into a vault for testing on mobile (needs Node 24)
```

## Try the demo

[`docs/demo`](./docs/demo) has two folders of example notes, each with its own database:

- **`reading-log`**: books, authors and reading sessions. Open the note **Reading log**.
- **`infrastructure`**: servers, services, incidents and daily metrics. Open the note **Infrastructure**.

Copy a whole folder to the top level of your vault to try it. The examples below use the reading log, so you can paste them into any note.

## Database Browser View

Open any `.sqlite`, `.sqlite3`, or `.db` file from the vault file tree. Obsidian routes it to the SQLite browser view automatically.

![The database browser showing a table with 1,431 rows](./docs/images/browser.png)

**Toolbar controls:**

| Control | Description |
|---------|-------------|
| Table selector | Switch between user tables in the database |
| Search rows | Show only rows that contain the text in any column |
| Refresh | Reload the database file from disk |
| Show/Hide Schema | Toggle column schema for the selected table (name, type, primary key, nullability, default) |
| Show/Hide Query | Toggle the read-only SQL runner |
| Column headers | Sort by a column, across the whole table |
| ‹ and › | Show the previous or next rows |
| Copy as Markdown | Copy the rows shown as a Markdown table |
| Copy as note block | Copy a [`sqlite-query` block](#sqlite-query-blocks) that shows the same rows, ready to paste into a note |
| Export CSV | Save the whole table, all rows matching the search, or the result of your query as a CSV file next to the database in the vault |

Click a row to see all its values in full. The left and right arrow keys, or the buttons, move to the previous and next row.

A note block contains the query behind the rows you see, including the search, the page and the table's sort order. Clicking a column to sort the result of your own query doesn't change that query, so add `ORDER BY` to it if the order matters.

You can also open a database file via the command palette: **Open current SQLite file in database browser**.

### Saved queries

Choose **Query**, write a query, then **Save** it under a name. **Save** on a `sqlite-query` block in a note does the same for its query. Each saved query belongs to one database, and opening it opens that database and runs the query.

Queries can contain `:name` parameters, such as `WHERE environment = :environment`. The query runner shows a field for each of them, and a saved query waits until you have filled them in. In a note, the values come from the [note's properties](#using-note-properties) instead.

The **Saved queries** window lists them all, with those of the current database first. Open it from:

- the **Saved queries** button in the query runner
- the command palette: **Open saved query**
- **Settings → SQLite Explorer**

There you can open, rename and delete queries, or copy one as a note block. To change a query, open it, edit the SQL and save it under the same name.

To use a saved query in a note, write its name instead of the SQL:

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
query: Finished books
```
````

When you change the saved query, every note that uses it changes too. After renaming it, use the new name in your notes. If there is no query with that name, the block says so.

Saved queries follow a database that you move or rename in Obsidian. If its file is missing, they stay in the list but cannot be opened. They are stored with the plugin's settings, so they reach your other devices if you sync those. Without that, notes on those devices cannot find them.

## External databases (desktop only)

> [!IMPORTANT]
> **External databases only work in the desktop version of Obsidian** (Windows, macOS and Linux). Phones and tablets cannot open them: a note that uses one shows a short message there instead of the result. Databases that you need on mobile have to be in your vault.

Use an external database for a file that should not be in your vault, because it is large or belongs to another program.

1. Open **Settings → SQLite Explorer → External databases** and choose **Add database**.
2. Give it a name, such as `Inventory`, and choose its file. Any file extension works.
3. Choose **Open**, or run **Open external database** from the command palette.

![The settings with an external database and the buttons to edit, remove and open it](./docs/images/external-settings.png)

In notes, refer to it by name instead of a path:

````markdown
```sqlite-query
source: external:Inventory
sql: |
  SELECT name, amount
  FROM items
  ORDER BY amount DESC
  LIMIT 10
```
````

Everything else works as it does for databases in the vault, including saved queries. CSV files are saved at the top level of the vault.

![The database browser showing the schema and rows of a large external database](./docs/images/external-browser.png)

- **Several computers:** the name is stored with the plugin's settings, so it can be synced. The location of the file is only stored on each computer. On another computer, choose the file once with the pencil button in the settings.
- **Renaming:** saved queries follow the new name, but you have to change it in your notes.
- **Large files:** only the needed parts of the file are read. Obsidian is frozen while a query runs, so a query is stopped after 10 seconds, which you can change in the settings. Looking up rows through an index is fast at any size. Searching or sorting a whole table has to read all of it, which takes a few seconds per gigabyte.
- **Row counts:** if counting the rows of a table takes more than a second, the database browser shows **of many** instead of the number.
- **Databases in use:** other programs can write to the database at the same time. A query that is disturbed by a change is repeated. If the file keeps changing for a second, you are asked to try again. The one exception is a program that uses SQLite's `journal_mode` `MEMORY` or `OFF`, where an unfinished change cannot be noticed. These modes are rare.

The plugin never writes to external databases.

## sqlite-query Blocks

Embed a live database query in any note using a fenced `sqlite-query` block. Write it yourself, or use **Copy as note block** in the database browser. Blocks render in reading view and Live Preview, but not in source mode.

### Basic syntax

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
sql: |
  SELECT title, published, pages
  FROM books
  ORDER BY published
```
````

### All fields

| Field | Required | Default | Description |
|-------|----------|---------|-------------|
| `source` | Yes | — | Path to the database file (see [Path resolution](#path-resolution)), or `external:` and a name on desktop (see [External databases](#external-databases-desktop-only)) |
| `sql` | Yes, or `query` | — | The SQL query to execute (must be a `SELECT` or `WITH … SELECT`) |
| `query` | Yes, or `sql` | — | Name of a [saved query](#saved-queries) of this database to run |
| `view` | No | `table` | Display mode: `table`, `list`, `value`, `bar`, or `line` |
| `refresh` | No | `manual` | `manual` re-runs the query only when the note is rendered or you click **Refresh**. `auto` also re-runs it when the database file changes (see [Automatic refresh](#automatic-refresh)) |
| `links` | No | — | Result columns whose values link to notes, separated by commas (see [Linking to notes](#linking-to-notes)) |

### Path resolution

- **Vault-root path**: prefix with `/` — the leading slash is stripped and the path is resolved from the vault root.
  ```
  source: /reading-log/reading.sqlite
  ```
- **Note-relative path**: no leading slash — resolved relative to the folder containing the note.
  ```
  source: ../reading.sqlite
  ```

### Using note properties

Write `:name` in the SQL to use a property of the note. This makes one query reusable across notes, for example in a template:

````markdown
---
author: "[[Jane Austen]]"
---

```sqlite-query
source: /reading-log/reading.sqlite
sql: |
  SELECT title, status, rating
  FROM book_overview
  WHERE author = :author
```
````

The block updates when the property changes. Values are passed to SQLite separately from the SQL, so quotes and other special characters are safe. Do not put quotes around `:name`.

- Names are not case-sensitive. Spaces and hyphens become underscores, so `Due date` is `:due_date`.
- `:note_name`, `:note_path` and `:note_folder` are always available.
- Checkboxes are `1` or `0`, and empty properties are `NULL`.
- A link such as `[[Jane Austen]]` is passed as `Jane Austen`.
- Lists are passed as JSON: `WHERE genre IN (SELECT value FROM json_each(:genres))`.
- A property the note does not have is reported as an error.

### Linking to notes

List columns in `links` to turn their values into links to the notes with those names:

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
links: title, author
sql: |
  SELECT title, author, status
  FROM book_overview
```
````

- `Emma` links to `Emma.md`, wherever it is in the vault. Paths such as `Books/Emma` and values stored as `[[Emma]]` work too.
- Values without a matching note stay plain text. Refresh the block after creating a note to link it.
- Use the column name shown in the result, so `links: book` for `SELECT title AS book`.
- **Embed** writes real links into the snapshot, so they appear in backlinks and the graph. Links in a live block do not.

### Automatic refresh

With `refresh: auto`, a block re-runs its query when the database file or its `-wal` file changes, at most once per second. The file must be in a folder that Obsidian shows, because Obsidian does not report changes in hidden folders. [External databases](#external-databases-desktop-only) are checked for changes every two seconds.

### View modes

**`table`** (default) — renders a standard grid, one row per database row.

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
view: table
sql: |
  SELECT title, genre, rating
  FROM books
  WHERE status = 'finished'
  ORDER BY rating DESC
  LIMIT 10
```
````

**`list`** — renders each row as a vertical key–value list. Useful when rows have many columns or when column names are meaningful labels.

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
view: list
sql: |
  SELECT *
  FROM book_overview
  WHERE title = 'Dracula'
```
````

**`value`** — renders only the first cell of the first row as plain text. Useful for embedding a single computed value inline.

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
view: value
sql: |
  SELECT COUNT(*) FROM books WHERE status = 'to read'
```
````

**`bar`** and **`line`** — draw a chart. The first column has the labels, and every other column is a series of numbers (up to 8).

````markdown
```sqlite-query
source: /reading-log/reading.sqlite
view: line
sql: |
  SELECT strftime('%Y-%m', read_on) AS month,
         SUM(pages) AS pages,
         SUM(minutes) AS minutes
  FROM reading_sessions
  GROUP BY month
```
````

- Use `bar` to compare named things. Bars keep the order of the query, so add `ORDER BY` to rank them. Labels can be [linked to notes](#linking-to-notes).
- Use `line` for change over time. Dates such as `2026-04-21` or `2026-04-21 08:15:00` and numbers are placed to scale, other labels are evenly spaced. `NULL` leaves a gap in the line.
- To split one column into several series, use one expression per series, such as `SUM(genre = 'Horror') AS horror`.
- **Show data** below the chart opens the values as a table. **Embed** saves that table, not the chart.

### Refresh, Save and Embed buttons

Each rendered block has three action buttons in its header:

- **Refresh** — re-runs the query against the current state of the database file on disk.
- **Save** — adds the query to your [saved queries](#saved-queries), so you can open it in the database browser. Blocks that already use a saved query do not have this button.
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

Open **Settings → SQLite Explorer** to configure:

| Setting | Default | Description |
|---------|---------|-------------|
| Rows per page | 100 | Rows shown at a time when browsing a table in the database view |
| Max query result rows | 500 | Maximum rows returned by custom queries and `sqlite-query` blocks |
| External databases | — | Databases outside the vault (desktop only) |
| Time limit for external databases | 10 | Seconds a query on an external database may take (desktop only) |

The plugin remembers the last selected table for each database file across sessions.

## Technical notes

**Why sql.js?**  
The plugin uses [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly) rather than native bindings like `better-sqlite3`. This avoids native Node/Electron rebuilds and also works on phones and tablets, which have no Node.js.

Since `0.6.0`, the sql.js WASM binary is embedded into `main.js` at build time. Release packages only need the standard Obsidian Community Plugin assets: `manifest.json`, `main.js`, and `styles.css`.

**Mobile**  
Databases are read into memory completely, so very large files may not open on a phone. If you use Obsidian Sync, databases only reach your phone when syncing of all other file types is turned on, and Sync limits the size of each file.

**Read-only by design**  
A database in the vault is read into memory as a `Uint8Array` and opened as an in-memory SQLite database. [External databases](#external-databases-desktop-only) are read in parts instead. No changes are ever written back to disk. Row caps (configurable in settings) limit memory use from large result sets.

**Architecture**  
See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries, data flow, and testing scope.
