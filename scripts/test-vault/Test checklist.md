Build: `{{build}}`

Tick what works, and write down anything that does not. Notes open in reading view, so tap the boxes directly.

**Device and Obsidian version:**

## Plugin

- [ ] The plugin is enabled under **Settings → Community plugins**, without an error
- [ ] The number below is 16

```sqlite-query
source: infrastructure/infrastructure.sqlite
view: value
sql: |
  SELECT COUNT(*) FROM servers
```

## Notes and charts

- [ ] [[Infrastructure]]: every block shows a result
- [ ] [[Reading log]]: every block shows a result
- [ ] Tapping the line chart shows values, and they stay after lifting the finger
- [ ] Dragging sideways on the line chart moves the values and does not open a sidebar
- [ ] Dragging up or down on the line chart scrolls the note
- [ ] Wide tables scroll sideways
- [ ] Tapping a linked server or book opens its note
- [ ] Changing `disk_warning` in the properties of **Infrastructure** updates the disk chart
- [ ] **Embed** in one of the server notes replaces the block with a table
- [ ] Text and buttons are large enough, also in dark mode

## Database browser

- [ ] `infrastructure/infrastructure.sqlite` opens from the file list
- [ ] Switching tables works
- [ ] In `daily_metrics`, the arrows page through all 1,431 rows
- [ ] Sorting by `cpu_percent` shows the highest value of the whole table
- [ ] Searching for `2026-03-1` finds 160 rows, and the keyboard stays open while typing
- [ ] **Schema** and **Query** work, including typing and running a query
- [ ] **Query → Save** stores a query, and saving it again under the same name offers **Replace**
- [ ] **Save** on a block in [[Infrastructure]] stores its query, also for blocks that use a note property
- [ ] The command **Open saved query** lists it, and **Open** runs it, also when a note is open
- [ ] Opening a saved query that uses `:environment` shows a field for it. After entering `production`, **Run** or Enter shows rows
- [ ] **Saved queries → Copy as note block**, pasted into a note, shows the result
- [ ] Saving a changed query under the same name also changes that note
- [ ] **Saved queries** in the plugin settings opens the list, and opening a query closes the settings
- [ ] Renaming the database in the file list keeps its saved queries working (rename it back afterwards)
- [ ] Nothing at the bottom is hidden behind the toolbar of Obsidian
- [ ] **Copy as Markdown** works
- [ ] **Copy as note block**: pasted into a note, the block shows the same rows
- [ ] Tapping a row opens its details, **Previous** and **Next** work, and the text can be selected
- [ ] **Export CSV** creates a file next to the database

## External databases

On a phone or tablet:

- [ ] The block below says that external databases only work in the desktop version
- [ ] The plugin settings say the same, without a button to add one
- [ ] The command palette does not offer **Open external database**

On a computer:

- [ ] **Settings → SQLite Explorer → Add database**: **Browse** fills in the full path of a file outside the vault
- [ ] With the name `Inventory`, the block below shows the tables of that file
- [ ] **Open** closes the settings and shows the database, and both its tab and the title bar have the name of the database
- [ ] The tab is still there after restarting Obsidian
- [ ] **Query → Save**, then **Open saved query**, works
- [ ] **Refresh** shows a change made by another program

```sqlite-query
source: external:Inventory
sql: |
  SELECT name, type FROM sqlite_master LIMIT 20
```

## Large databases

Do this last, because a file that is too large may make Obsidian close. If Obsidian then keeps closing when it starts, delete this test vault.

- [ ] `large/50 MB.sqlite` opens
- [ ] `large/200 MB.sqlite` opens

**Notes:**
