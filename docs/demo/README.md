# Demo databases

Two folders of example notes, each with its own database. Copy a whole folder into a vault that has SQLite Explorer enabled, then open its main note.

## Reading log

Personal tracking, in [`reading-log`](./reading-log). Open the note **Reading log**.

| Table | Contents |
|-------|----------|
| `books` | 16 classics with genre, page count, status and rating |
| `authors` | Their 11 authors |
| `reading_sessions` | Pages and minutes per reading day in 2025 |
| `book_overview` | View with one row per book, including totals |

The books and authors are real. Page counts are approximate, and the reading history and ratings are made up.

## Infrastructure

An inventory with monitoring data, in [`infrastructure`](./infrastructure). Open the note **Infrastructure**.

| Table | Contents |
|-------|----------|
| `servers` | 16 servers with role, environment, hardware and cost |
| `services` | 6 services with owner and tier |
| `service_servers` | Which services run on which servers |
| `incidents` | 23 incidents from November 2025 to April 2026 |
| `maintenance_windows` | Past and planned maintenance |
| `daily_metrics` | CPU, memory and disk use per server and day, from 21 January to 21 April 2026 |
| `latest_metrics` | View with the most recent metrics of each server |

All of it is made up.

## Changing the data

Edit the files in `scripts/demo` and run `npm run build:demo`. The tests run every query in these notes and in the main README against the databases.
