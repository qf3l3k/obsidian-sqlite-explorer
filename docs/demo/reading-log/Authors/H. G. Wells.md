The queries below find the author through `:note_name`, so this note works for any author in the database.

## Life

```sqlite-query
source: ../reading.sqlite
view: value
sql: |
  SELECT born || '–' || died FROM authors WHERE name = :note_name
```

## Books

```sqlite-query
source: ../reading.sqlite
links: title
sql: |
  SELECT b.title, b.published, b.genre, b.status
  FROM books b
  JOIN authors a ON a.id = b.author_id
  WHERE a.name = :note_name
  ORDER BY b.published
```
