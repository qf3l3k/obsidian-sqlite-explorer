import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Creates a seeded random number generator, so that every build has the same data. */
export function createRandom(seed) {
  // Linear congruential generator, which is random enough for sample data.
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

/** Formats a time in milliseconds as YYYY-MM-DD. */
export function toDay(time) {
  return new Date(time).toISOString().slice(0, 10);
}

/** Replaces a database file. The callback fills it inside one transaction. */
export function buildDatabase(file, schema, fill) {
  fs.rmSync(file, { force: true });
  const database = new DatabaseSync(file);
  database.exec(schema);
  database.exec("BEGIN");
  fill(database);
  database.exec("COMMIT; VACUUM;");
  database.close();
  console.log(`Wrote ${file}`);
}

/** Inserts rows given as arrays in column order. */
export function insertRows(database, table, columns, rows) {
  const placeholders = columns.map(() => "?").join(", ");
  const insert = database.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${placeholders})`);
  for (const row of rows) insert.run(...row);
}
