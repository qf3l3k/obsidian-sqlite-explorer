The queries below find the server through `:note_name`, so this note works for any server: copy it and give the copy the name of another server.

## Details

```sqlite-query
source: ../infrastructure.sqlite
view: list
sql: |
  SELECT role, environment, status, region, ip_address, os, cpu_cores, memory_gb, monthly_cost, last_seen
  FROM servers
  WHERE hostname = :note_name
```

## Services

```sqlite-query
source: ../infrastructure.sqlite
links: service
sql: |
  SELECT v.name AS service, v.owner, v.tier, v.status
  FROM services v
  JOIN service_servers vs ON vs.service_id = v.id
  JOIN servers s ON s.id = vs.server_id
  WHERE s.hostname = :note_name
  ORDER BY v.name
```

## Usage in percent

Days without metrics show as a gap.

```sqlite-query
source: ../infrastructure.sqlite
view: line
sql: |
  SELECT m.day, m.cpu_percent AS cpu, m.memory_percent AS memory, m.disk_percent AS disk
  FROM daily_metrics m
  JOIN servers s ON s.id = m.server_id
  WHERE s.hostname = :note_name
  ORDER BY m.day
```

## Maintenance

```sqlite-query
source: ../infrastructure.sqlite
sql: |
  SELECT m.starts_at, m.ends_at, m.reason, m.approved_by
  FROM maintenance_windows m
  JOIN servers s ON s.id = m.server_id
  WHERE s.hostname = :note_name
  ORDER BY m.starts_at DESC
```
