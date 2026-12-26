The queries below find the service through `:note_name`, so this note works for any service in the database.

## Details

```sqlite-query
source: ../infrastructure.sqlite
view: list
sql: |
  SELECT description, owner, tier, status, port
  FROM services
  WHERE name = :note_name
```

## Servers

```sqlite-query
source: ../infrastructure.sqlite
links: hostname
sql: |
  SELECT s.hostname, s.role, s.environment, s.status
  FROM servers s
  JOIN service_servers vs ON vs.server_id = s.id
  JOIN services v ON v.id = vs.service_id
  WHERE v.name = :note_name
  ORDER BY s.hostname
```

## Average hours to resolve an incident

```sqlite-query
source: ../infrastructure.sqlite
view: value
sql: |
  SELECT ROUND(AVG(unixepoch(i.resolved_at) - unixepoch(i.opened_at)) / 3600, 1)
  FROM incidents i
  JOIN services v ON v.id = i.service_id
  WHERE v.name = :note_name
```

## Incidents

```sqlite-query
source: ../infrastructure.sqlite
sql: |
  SELECT i.opened_at, i.severity, i.summary, i.status, i.resolved_at
  FROM incidents i
  JOIN services v ON v.id = i.service_id
  WHERE v.name = :note_name
  ORDER BY i.opened_at DESC
```
