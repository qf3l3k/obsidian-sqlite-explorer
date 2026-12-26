import { buildDatabase, createRandom, DAY_MS, insertRows, toDay } from "./shared.mjs";

// Everything here is made up. The data ends on the morning of 2026-04-21.
const FIRST_DAY = "2026-01-21";
const LAST_DAY = "2026-04-21";

const SERVERS = [
  // hostname, role, environment, ip, region, status, last seen, monthly cost, os, cores, memory GB
  ["atlas-db-01", "database", "production", "10.42.10.11", "eu-central", "active", "2026-04-21T08:15:00Z", 184.2, "Debian 12", 16, 64],
  ["atlas-db-02", "database", "production", "10.42.10.12", "eu-central", "active", "2026-04-21T08:14:00Z", 184.2, "Debian 12", 16, 64],
  ["borealis-web-01", "web", "production", "10.42.20.21", "us-east", "active", "2026-04-21T08:10:00Z", 72.5, "Ubuntu 24.04", 4, 16],
  ["borealis-web-02", "web", "production", "10.42.20.22", "us-east", "active", "2026-04-21T08:10:00Z", 72.5, "Ubuntu 24.04", 4, 16],
  ["cedar-api-01", "api", "staging", "10.42.30.31", "eu-west", "active", "2026-04-21T07:55:00Z", 58, "Ubuntu 24.04", 4, 8],
  ["cedar-api-02", "api", "staging", "10.42.30.32", "eu-west", "maintenance", "2026-04-20T21:30:00Z", 58, "Ubuntu 22.04", 4, 8],
  ["delta-cache-01", "cache", "production", "10.42.40.41", "us-west", "active", "2026-04-21T08:12:00Z", 41.8, "Debian 12", 2, 16],
  ["ember-worker-01", "worker", "development", "10.42.50.51", "eu-central", "active", "2026-04-21T06:42:00Z", 25, "Debian 12", 2, 4],
  ["fjord-ci-01", "ci", "development", "10.42.60.61", "local-lab", "retired", "2026-03-28T13:20:00Z", 12, "Debian 11", 2, 4],
  ["harbor-backup-01", "backup", "production", "10.42.70.71", "eu-north", "active", "2026-04-21T02:00:00Z", 95.4, "Debian 12", 4, 8],
  ["iris-search-01", "search", "production", "10.42.80.81", "us-east", "active", "2026-04-21T08:08:00Z", 121.6, "Ubuntu 24.04", 8, 32],
  ["juniper-mon-01", "monitoring", "production", "10.42.90.91", "eu-central", "active", "2026-04-21T08:16:00Z", 39.9, "Debian 12", 4, 8],
  ["borealis-web-03", "web", "production", "10.42.20.23", "eu-west", "active", "2026-04-21T08:11:00Z", 72.5, "Ubuntu 24.04", 4, 16],
  ["gale-api-01", "api", "production", "10.42.31.11", "eu-central", "active", "2026-04-21T08:15:00Z", 88.6, "Ubuntu 24.04", 8, 16],
  ["gale-api-02", "api", "production", "10.42.31.12", "eu-central", "active", "2026-04-21T08:15:00Z", 88.6, "Ubuntu 24.04", 8, 16],
  ["ember-worker-02", "worker", "development", "10.42.50.52", "eu-central", "active", "2026-04-21T06:40:00Z", 25, "Debian 12", 2, 4]
];

const SERVICES = [
  // name, owner, tier, status, port, description, servers
  ["Inventory API", "Platform team", "tier-1", "healthy", 8443, "Read API for asset inventory data",
    ["gale-api-01", "gale-api-02", "cedar-api-01", "cedar-api-02", "atlas-db-01", "atlas-db-02"]],
  ["Customer portal", "Web team", "tier-1", "degraded", 443, "Public customer-facing web portal",
    ["borealis-web-01", "borealis-web-02", "borealis-web-03", "delta-cache-01", "atlas-db-01"]],
  ["Metrics pipeline", "Observability", "tier-2", "healthy", 9090, "Collects infrastructure metrics",
    ["juniper-mon-01"]],
  ["Search gateway", "Data team", "tier-2", "healthy", 9200, "Search aggregation endpoint",
    ["iris-search-01", "delta-cache-01"]],
  ["Backup scheduler", "Operations", "tier-3", "healthy", 8088, "Coordinates nightly backup jobs",
    ["harbor-backup-01"]],
  ["Lab CI", "Developer experience", "tier-3", "paused", 8080, "Internal CI runners for demo projects",
    ["ember-worker-01", "ember-worker-02", "fjord-ci-01"]]
];

const INCIDENTS = [
  // service, opened, severity, summary, status, resolved
  ["Customer portal", "2026-04-21T07:40:00Z", "major", "Elevated response times on portal checkout", "investigating", null],
  ["Customer portal", "2026-04-20T18:22:00Z", "minor", "Intermittent image CDN errors", "resolved", "2026-04-20T19:05:00Z"],
  ["Inventory API", "2026-04-19T10:12:00Z", "minor", "Slow inventory refresh after import", "resolved", "2026-04-19T11:30:00Z"],
  ["Metrics pipeline", "2026-04-18T03:15:00Z", "critical", "Metrics queue backlog exceeded alert threshold", "resolved", "2026-04-18T04:02:00Z"],
  ["Search gateway", "2026-04-21T06:05:00Z", "minor", "Search indexing lag in us-east", "monitoring", null],
  ["Lab CI", "2026-04-17T14:45:00Z", "minor", "CI runner disk pressure", "resolved", "2026-04-17T15:10:00Z"],
  ["Backup scheduler", "2025-11-08T02:30:00Z", "major", "Nightly backup did not start", "resolved", "2025-11-08T07:10:00Z"],
  ["Customer portal", "2025-11-19T16:05:00Z", "minor", "Broken links in portal footer", "resolved", "2025-11-19T17:20:00Z"],
  ["Lab CI", "2025-11-25T09:50:00Z", "minor", "Runner stuck on cancelled job", "resolved", "2025-11-25T10:15:00Z"],
  ["Inventory API", "2025-12-03T12:40:00Z", "major", "Expired certificate on staging API", "resolved", "2025-12-03T14:05:00Z"],
  ["Customer portal", "2025-12-12T19:15:00Z", "critical", "Portal login unavailable", "resolved", "2025-12-12T20:55:00Z"],
  ["Search gateway", "2025-12-16T08:20:00Z", "minor", "Outdated results after index rebuild", "resolved", "2025-12-16T10:45:00Z"],
  ["Metrics pipeline", "2025-12-29T22:10:00Z", "minor", "Delayed dashboards during holidays", "resolved", "2025-12-30T08:30:00Z"],
  ["Inventory API", "2026-01-09T13:25:00Z", "minor", "Rate limit set too low", "resolved", "2026-01-09T14:00:00Z"],
  ["Customer portal", "2026-01-22T11:35:00Z", "major", "Uploads failed for large files", "resolved", "2026-01-22T15:20:00Z"],
  ["Backup scheduler", "2026-02-04T03:05:00Z", "minor", "Backup finished two hours late", "resolved", "2026-02-04T05:40:00Z"],
  ["Search gateway", "2026-02-11T15:50:00Z", "major", "Search timeouts under load", "resolved", "2026-02-11T18:30:00Z"],
  ["Lab CI", "2026-02-18T10:10:00Z", "minor", "Package mirror unreachable", "resolved", "2026-02-18T11:55:00Z"],
  ["Customer portal", "2026-02-26T20:45:00Z", "minor", "Slow pages after deployment", "resolved", "2026-02-26T21:30:00Z"],
  ["Metrics pipeline", "2026-03-10T00:20:00Z", "major", "No metrics from borealis-web-02", "resolved", "2026-03-13T09:00:00Z"],
  ["Inventory API", "2026-03-17T09:30:00Z", "critical", "Database failover to atlas-db-02", "resolved", "2026-03-17T10:20:00Z"],
  ["Customer portal", "2026-03-24T17:00:00Z", "minor", "Wrong time zone in order history", "resolved", "2026-03-25T08:45:00Z"],
  ["Lab CI", "2026-03-27T13:15:00Z", "minor", "Failing disk in fjord-ci-01", "resolved", "2026-03-28T13:20:00Z"]
];

const MAINTENANCE_WINDOWS = [
  // server, starts, ends, reason, approved by
  ["cedar-api-02", "2026-04-22T20:00:00Z", "2026-04-22T21:00:00Z", "Kernel update and reboot", "Avery Chen"],
  ["atlas-db-01", "2026-04-24T01:00:00Z", "2026-04-24T02:30:00Z", "Database minor version upgrade", "Riley Novak"],
  ["harbor-backup-01", "2026-04-25T03:00:00Z", "2026-04-25T04:00:00Z", "Backup restore drill", "Morgan Lee"],
  ["juniper-mon-01", "2026-04-27T19:00:00Z", "2026-04-27T19:30:00Z", "Monitoring agent rollout", "Sam Rivera"],
  ["borealis-web-01", "2026-02-10T04:00:00Z", "2026-02-10T04:45:00Z", "Web server upgrade", "Avery Chen"],
  ["borealis-web-02", "2026-03-13T08:00:00Z", "2026-03-13T09:00:00Z", "Monitoring agent reinstall", "Sam Rivera"],
  ["atlas-db-01", "2026-03-20T01:00:00Z", "2026-03-20T03:00:00Z", "Return to primary after failover", "Riley Novak"],
  ["fjord-ci-01", "2026-03-28T13:00:00Z", "2026-03-28T14:00:00Z", "Decommissioning", "Morgan Lee"],
  ["borealis-web-01", "2026-04-29T04:00:00Z", "2026-04-29T04:30:00Z", "TLS certificate renewal", "Avery Chen"]
];

const LOAD_BY_ROLE = {
  // average CPU %, average memory %, disk % on the first day, disk growth per day
  database: [46, 71, 58, 0.31],
  web: [34, 52, 41, 0.05],
  api: [28, 47, 37, 0.06],
  cache: [17, 78, 22, 0.01],
  worker: [39, 44, 52, 0.36],
  ci: [31, 40, 72, 0.17],
  backup: [12, 25, 61, 0.24],
  search: [41, 66, 49, 0.18],
  monitoring: [22, 58, 55, 0.2]
};
const WEEKDAY_ROLES = ["web", "api", "worker", "ci"];

const SCHEMA = `
  CREATE TABLE servers (
    id INTEGER PRIMARY KEY,
    hostname TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL,
    environment TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    region TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    last_seen TEXT,
    monthly_cost REAL NOT NULL DEFAULT 0,
    os TEXT NOT NULL,
    cpu_cores INTEGER NOT NULL,
    memory_gb INTEGER NOT NULL
  );
  CREATE TABLE services (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    owner TEXT NOT NULL,
    tier TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'healthy',
    port INTEGER,
    description TEXT
  );
  CREATE TABLE service_servers (
    service_id INTEGER NOT NULL REFERENCES services(id),
    server_id INTEGER NOT NULL REFERENCES servers(id),
    PRIMARY KEY (service_id, server_id)
  ) WITHOUT ROWID;
  CREATE TABLE incidents (
    id INTEGER PRIMARY KEY,
    service_id INTEGER NOT NULL REFERENCES services(id),
    opened_at TEXT NOT NULL,
    severity TEXT NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    resolved_at TEXT
  );
  CREATE TABLE maintenance_windows (
    id INTEGER PRIMARY KEY,
    server_id INTEGER NOT NULL REFERENCES servers(id),
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    approved_by TEXT
  );
  CREATE TABLE daily_metrics (
    server_id INTEGER NOT NULL REFERENCES servers(id),
    day TEXT NOT NULL,
    cpu_percent REAL,
    memory_percent REAL,
    disk_percent REAL,
    PRIMARY KEY (server_id, day)
  ) WITHOUT ROWID;
  CREATE VIEW latest_metrics AS
    SELECT s.hostname, MAX(m.day) AS day, m.cpu_percent, m.memory_percent, m.disk_percent
    FROM daily_metrics m
    JOIN servers s ON s.id = m.server_id
    GROUP BY s.id;
`;

/** Builds the infrastructure database. */
export function buildInfrastructure(file) {
  buildDatabase(file, SCHEMA, fillInfrastructure);
}

function fillInfrastructure(database) {
  const serverIds = new Map(SERVERS.map(([hostname], index) => [hostname, index + 1]));
  const serviceIds = new Map(SERVICES.map(([name], index) => [name, index + 1]));

  insertRows(database, "servers", [
    "hostname", "role", "environment", "ip_address", "region", "status",
    "last_seen", "monthly_cost", "os", "cpu_cores", "memory_gb"
  ], SERVERS);
  insertRows(database, "services", ["name", "owner", "tier", "status", "port", "description"],
    SERVICES.map((service) => service.slice(0, 6)));
  insertRows(database, "service_servers", ["service_id", "server_id"],
    SERVICES.flatMap(([name, , , , , , hostnames]) =>
      hostnames.map((hostname) => [serviceIds.get(name), serverIds.get(hostname)])));
  insertRows(database, "incidents", ["service_id", "opened_at", "severity", "summary", "status", "resolved_at"],
    INCIDENTS.map(([service, ...rest]) => [serviceIds.get(service), ...rest]));
  insertRows(database, "maintenance_windows", ["server_id", "starts_at", "ends_at", "reason", "approved_by"],
    MAINTENANCE_WINDOWS.map(([hostname, ...rest]) => [serverIds.get(hostname), ...rest]));

  const random = createRandom(42);
  insertRows(database, "daily_metrics", ["server_id", "day", "cpu_percent", "memory_percent", "disk_percent"],
    SERVERS.flatMap(([hostname, role, , , , , lastSeen]) =>
      createMetrics(random, hostname, role, lastSeen.slice(0, 10))
        .map((metrics) => [serverIds.get(hostname), ...metrics])));
}

/** Creates one row per day until the server was last seen, matching the incidents above. */
function createMetrics(random, hostname, role, lastSeenDay) {
  const [cpu, memory, diskAtStart, diskGrowth] = LOAD_BY_ROLE[role];
  // Servers with the same role should not look identical.
  const serverFactor = 0.85 + random() * 0.3;
  const vary = (amount) => (random() - 0.5) * amount;
  const round = (value) => Math.round(Math.min(value, 100) * 10) / 10;

  const rows = [];
  let disk = diskAtStart * serverFactor;
  for (let time = Date.parse(FIRST_DAY); time <= Date.parse(LAST_DAY); time += DAY_MS) {
    const day = toDay(time);
    if (day > lastSeenDay) break;

    const isWeekend = [0, 6].includes(new Date(time).getUTCDay());
    let load = cpu * serverFactor * (isWeekend && WEEKDAY_ROLES.includes(role) ? 0.6 : 1) + vary(8);
    disk += diskGrowth * (0.5 + random());

    // Portal checkout is slow at the end of the period.
    if (role === "web" && day >= "2026-04-20") load += 32;
    // Atlas-db-02 takes over until maintenance returns the primary role.
    if (day >= "2026-03-17" && day < "2026-03-20") {
      if (hostname === "atlas-db-01") load -= 30;
      if (hostname === "atlas-db-02") load += 30;
    }
    // Someone cleans up the CI runners after the disk pressure incident.
    if (role === "worker" && day === "2026-04-18") disk -= 30;

    const isReporting = hostname !== "borealis-web-02" || day < "2026-03-10" || day > "2026-03-12";
    rows.push([day, ...[load, memory * serverFactor + vary(5), disk].map((value) => (isReporting ? round(value) : null))]);
  }
  return rows;
}
