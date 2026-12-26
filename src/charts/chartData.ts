import type { SqlValue } from "sql.js";
import type { QueryResult } from "../sqlite/SqliteService";

/** One color per series, so this must match the number of --sqlite-series-* styles. */
export const MAX_SERIES = 8;

export interface ChartSeries {
  name: string;
  /** One entry per row. Null marks a missing value. */
  values: (number | null)[];
}

export interface ChartData {
  /** Name of the first column, which labels the rows. */
  labelName: string;
  labels: SqlValue[];
  series: ChartSeries[];
}

export interface PositionedLabels {
  /** Row indexes in drawing order. */
  order: number[];
  /** Position of each row from 0 to 1, by row index. */
  positions: number[];
  isTime: boolean;
}

/**
 * Reads a result as chart data: the first column has the labels, and every
 * other column is a series of numbers.
 *
 * @throws {Error} If the result does not have that shape
 */
export function buildChartData(result: QueryResult): ChartData {
  const [labelName, ...seriesNames] = result.columns;
  if (seriesNames.length === 0) {
    throw new Error("A chart needs at least two columns: one for labels, then one or more with numbers.");
  }
  if (seriesNames.length > MAX_SERIES) {
    throw new Error(`A chart can show up to ${MAX_SERIES} number columns, but the query returns ${seriesNames.length}.`);
  }

  return {
    labelName,
    labels: result.rows.map((row) => row[0]),
    series: seriesNames.map((name, index) => ({
      name,
      values: result.rows.map((row) => toChartNumber(row[index + 1], name))
    }))
  };
}

function toChartNumber(value: SqlValue, column: string): number | null {
  if (value === null) return null;
  if (typeof value === "number" || typeof value === "bigint") return Number(value);
  const found = value instanceof Uint8Array ? "a blob" : `"${value}"`;
  throw new Error(`Column "${column}" must contain only numbers to be charted, but has ${found}.`);
}

/**
 * Places labels along a horizontal axis: to scale for dates and numbers,
 * otherwise evenly spaced in query order.
 */
export function positionLabels(labels: SqlValue[]): PositionedLabels {
  const times = labels.map(parseTime);
  const isTime = labels.length > 0 && times.every((time) => time !== null);
  const isNumeric = labels.every((label) => typeof label === "number" || typeof label === "bigint");
  const values = isTime ? times : labels.map((label, index) => (isNumeric ? Number(label) : index));

  const order = values.map((_, index) => index).sort((a, b) => values[a] - values[b]);
  const first = values[order[0]];
  const span = values[order[order.length - 1]] - first;
  return { order, positions: values.map((value) => (span > 0 ? (value - first) / span : 0.5)), isTime };
}

// Times without a zone are read as UTC, like SQLite does. Labels are always
// shown as stored, so this only affects spacing.
function parseTime(value: SqlValue): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}(?:-\d{2})?)(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) return null;

  const [, date, time, zone] = match;
  const parsed = Date.parse(time ? `${date}T${time}${zone ?? "Z"}` : date);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Picks round axis values covering the given numbers. */
export function chooseTicks(values: number[], targetCount = 4): number[] {
  if (values.length === 0) return [0, 1];

  let low = values.reduce((a, b) => Math.min(a, b));
  let high = values.reduce((a, b) => Math.max(a, b));
  // Start at zero unless that would flatten the line against one edge.
  if (low > 0 && low <= high / 2) low = 0;
  if (high < 0 && high >= low / 2) high = 0;
  // A single value has no range of its own, so measure it from zero.
  if (low === high) {
    low = Math.min(low, 0);
    high = Math.max(high, 0) || (low < 0 ? 0 : 1);
  }

  const roughStep = (high - low) / targetCount;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const step = ([1, 2, 5].find((factor) => factor * magnitude >= roughStep) ?? 10) * magnitude;
  const firstTick = Math.floor(low / step);
  const lastTick = Math.ceil(high / step);
  // toPrecision removes floating point noise such as 0.30000000000000004.
  return Array.from({ length: lastTick - firstTick + 1 }, (_, index) =>
    Number(((firstTick + index) * step).toPrecision(12))
  );
}

/** Splits a series into runs of consecutive rows that have a value. */
export function splitAtGaps(order: number[], values: (number | null)[]): number[][] {
  const runs: number[][] = [];
  let current: number[] = [];
  for (const index of order) {
    if (values[index] !== null) {
      if (current.length === 0) runs.push(current);
      current.push(index);
    } else {
      current = [];
    }
  }
  return runs;
}

/** Chooses up to `count` evenly spread rows to label on the axis. */
export function chooseLabelledRows({ order, positions }: PositionedLabels, count = 5): number[] {
  if (order.length <= count) return order;
  const chosen = Array.from({ length: count }, (_, slot) => {
    const target = slot / (count - 1);
    return order.reduce((best, index) =>
      Math.abs(positions[index] - target) < Math.abs(positions[best] - target) ? index : best
    );
  });
  return [...new Set(chosen)];
}

/** Shortens timestamps for the axis: only the time within one day, otherwise only the date. */
export function shortenTimeLabels(labels: string[]): string[] {
  const dates = new Set(labels.map((label) => label.slice(0, 10)));
  const hasTimes = labels.every((label) => label.length > 10);
  return labels.map((label) => (hasTimes && dates.size === 1 ? label.slice(11, 16) : label.slice(0, 10)));
}

/** Formats a number for reading, for example 1,234.5 or, if compact, 1.2K. */
export function formatChartNumber(value: number, isCompact = false): string {
  if (isCompact && Math.abs(value) >= 10_000) {
    return value.toLocaleString(undefined, { notation: "compact", maximumFractionDigits: 1 });
  }
  return Math.abs(value) < 1
    ? value.toLocaleString(undefined, { maximumSignificantDigits: 3 })
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
