---
year: 2025
book_goal: 15
page_goal: 4500
---

A year of reading, queried live from `reading.sqlite`. If you see code instead of results, switch to reading view and check that the **SQLite Explorer** plugin is enabled.

Change `year`, `book_goal` or `page_goal` in the properties above and the results follow. Click `reading.sqlite` in the file list to browse the tables themselves.

## Books finished

```sqlite-query
source: reading.sqlite
view: value
sql: |
  SELECT COUNT(*) || ' of ' || :book_goal
  FROM books
  WHERE finished_on LIKE :year || '-%'
```

## Pages read, compared with the goal

```sqlite-query
source: reading.sqlite
view: line
refresh: auto
sql: |
  SELECT strftime('%Y-%m', read_on) AS month,
         SUM(SUM(pages)) OVER (ORDER BY strftime('%Y-%m', read_on)) AS "pages read",
         :page_goal * CAST(strftime('%m', read_on) AS INTEGER) / 12 AS goal
  FROM reading_sessions
  WHERE read_on LIKE :year || '-%'
  GROUP BY month
  ORDER BY month
```

## Hours per book

Books and authors that have a note are links.

```sqlite-query
source: reading.sqlite
view: bar
links: title
sql: |
  SELECT title, hours_read AS hours
  FROM book_overview
  WHERE hours_read > 0
  ORDER BY hours_read DESC
```

## Pages and minutes by genre

```sqlite-query
source: reading.sqlite
view: bar
sql: |
  SELECT b.genre, SUM(s.pages) AS pages, SUM(s.minutes) AS minutes
  FROM reading_sessions s
  JOIN books b ON b.id = s.book_id
  WHERE s.read_on LIKE :year || '-%'
  GROUP BY b.genre
  ORDER BY pages DESC
```

## All books

```sqlite-query
source: reading.sqlite
links: title, author
sql: |
  SELECT title, author, genre, status,
         substr('★★★★★', 1, rating) AS rating
  FROM book_overview
  ORDER BY status, rating DESC, title
```

## Longest reading day

```sqlite-query
source: reading.sqlite
view: list
links: title
sql: |
  SELECT s.read_on AS day, b.title, s.pages, s.minutes
  FROM reading_sessions s
  JOIN books b ON b.id = s.book_id
  WHERE s.read_on LIKE :year || '-%'
  ORDER BY s.minutes DESC
  LIMIT 1
```
