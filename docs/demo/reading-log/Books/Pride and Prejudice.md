The queries below find the book through `:note_name`, so this note works for any book: copy it and give the copy the title of another book.

## Details

```sqlite-query
source: ../reading.sqlite
view: list
links: author
sql: |
  SELECT a.name AS author, b.published, b.genre, b.status, b.started_on, b.finished_on,
         substr('★★★★★', 1, b.rating) AS rating
  FROM books b
  JOIN authors a ON a.id = b.author_id
  WHERE b.title = :note_name
```

## Progress

```sqlite-query
source: ../reading.sqlite
view: line
sql: |
  SELECT s.read_on, SUM(s.pages) OVER (ORDER BY s.read_on) AS "pages read"
  FROM reading_sessions s
  JOIN books b ON b.id = s.book_id
  WHERE b.title = :note_name
  ORDER BY s.read_on
```
