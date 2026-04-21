# Demo database

`obsidian-sqlite-demo.sqlite` is a synthetic SQLite database for screenshots, videos, and plugin testing.

It contains non-confidential sample infrastructure data:

- `servers`
- `services`
- `incidents`
- `maintenance_windows`

Useful demo queries:

```sql
SELECT hostname, role, ip_address, status
FROM servers
ORDER BY hostname;
```

```sql
SELECT s.name, s.owner, COUNT(i.id) AS open_incidents
FROM services s
LEFT JOIN incidents i ON i.service_id = s.id AND i.status != 'resolved'
GROUP BY s.id
ORDER BY open_incidents DESC, s.name;
```

```sql
SELECT severity, COUNT(*) AS count
FROM incidents
GROUP BY severity
ORDER BY count DESC;
```
