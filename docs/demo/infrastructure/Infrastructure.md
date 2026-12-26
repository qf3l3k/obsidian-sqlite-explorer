---
environment: production
disk_warning: 65
today: 2026-04-21
---

An infrastructure inventory, queried live from `infrastructure.sqlite`. If you see code instead of results, switch to reading view and check that the **SQLite Explorer** plugin is enabled.

Change `environment` (`production`, `staging` or `development`) or `disk_warning` in the properties above and the results follow. The sample data ends on 21 April 2026, so `today` is a property too.

## Open incidents

```sqlite-query
source: infrastructure.sqlite
refresh: auto
links: service
sql: |
  SELECT s.name AS service, i.severity, i.summary, i.status, i.opened_at
  FROM incidents i
  JOIN services s ON s.id = i.service_id
  WHERE i.resolved_at IS NULL
  ORDER BY i.opened_at DESC
```

## Fullest disks

Disk use in percent, for servers in use that have reached `disk_warning`.

```sqlite-query
source: infrastructure.sqlite
view: bar
links: hostname
sql: |
  SELECT l.hostname, l.disk_percent
  FROM latest_metrics l
  JOIN servers s ON s.hostname = l.hostname
  WHERE l.disk_percent >= :disk_warning AND s.status != 'retired'
  ORDER BY l.disk_percent DESC
```

## Average CPU by role

Load drops at weekends. The web servers get busy just before the portal incident above.

```sqlite-query
source: infrastructure.sqlite
view: line
sql: |
  SELECT m.day,
         ROUND(AVG(CASE WHEN s.role = 'web' THEN m.cpu_percent END), 1) AS web,
         ROUND(AVG(CASE WHEN s.role = 'database' THEN m.cpu_percent END), 1) AS "database",
         ROUND(AVG(CASE WHEN s.role = 'cache' THEN m.cpu_percent END), 1) AS cache
  FROM daily_metrics m
  JOIN servers s ON s.id = m.server_id
  GROUP BY m.day
  ORDER BY m.day
```

## Incidents per month

```sqlite-query
source: infrastructure.sqlite
view: bar
sql: |
  SELECT strftime('%Y-%m', opened_at) AS month,
         SUM(severity = 'minor') AS minor,
         SUM(severity = 'major') AS major,
         SUM(severity = 'critical') AS critical
  FROM incidents
  GROUP BY month
  ORDER BY month
```

## Monthly cost

For servers in the chosen `environment`.

```sqlite-query
source: infrastructure.sqlite
view: bar
sql: |
  SELECT role, SUM(monthly_cost) AS cost
  FROM servers
  WHERE environment = :environment AND status != 'retired'
  GROUP BY role
  ORDER BY cost DESC
```

## Planned maintenance

```sqlite-query
source: infrastructure.sqlite
links: hostname
sql: |
  SELECT s.hostname, m.starts_at, m.ends_at, m.reason, m.approved_by
  FROM maintenance_windows m
  JOIN servers s ON s.id = m.server_id
  WHERE m.starts_at >= :today
  ORDER BY m.starts_at
```

## Servers

```sqlite-query
source: infrastructure.sqlite
links: hostname
sql: |
  SELECT hostname, role, status, region, os
  FROM servers
  WHERE environment = :environment
  ORDER BY hostname
```
