import assert from "node:assert/strict";
import test from "node:test";
import type { SqlValue } from "sql.js";
import {
  buildChartData,
  chooseLabelledRows,
  chooseTicks,
  positionLabels,
  shortenTimeLabels,
  splitAtGaps
} from "../src/charts/chartData";

const result = (columns: string[], rows: SqlValue[][]) => ({ columns, rows, sql: "", truncated: false });

test("uses the first column as labels and the others as series", () => {
  assert.deepEqual(buildChartData(result(["host", "cost", "n"], [["a", 1.5, 2n], ["b", null, 3]])), {
    labelName: "host",
    labels: ["a", "b"],
    series: [
      { name: "cost", values: [1.5, null] },
      { name: "n", values: [2, 3] }
    ]
  });
});

test("explains why a result cannot be charted", () => {
  assert.throws(() => buildChartData(result(["n"], [[1]])), /at least two columns/);
  assert.throws(() => buildChartData(result(["a", "b"], [["x", "high"]])), /"b" must contain only numbers.*"high"/);
  const columns = Array.from({ length: 10 }, (_, index) => `c${index}`);
  assert.throws(() => buildChartData(result(columns, [])), /up to 8 number columns.*returns 9/);
});

test("places dates and numbers to scale and in order", () => {
  const dates = positionLabels(["2026-01-11", "2026-01-01", "2026-01-02 00:00:00"]);
  assert.deepEqual(dates, { order: [1, 2, 0], positions: [1, 0, 0.1], isTime: true });
  assert.deepEqual(positionLabels([10, 0, 5]).positions, [1, 0, 0.5]);
});

test("spaces other labels evenly in query order", () => {
  assert.deepEqual(positionLabels(["z", "a", null]), { order: [0, 1, 2], positions: [0, 0.5, 1], isTime: false });
  assert.equal(positionLabels(["2026-01-01", "2026-13-01"]).isTime, false);
  assert.deepEqual(positionLabels(["only"]).positions, [0.5]);
});

test("chooses round ticks that cover the data", () => {
  assert.deepEqual(chooseTicks([3, 97]), [0, 50, 100]);
  assert.deepEqual(chooseTicks([-3, 7]), [-5, 0, 5, 10]);
  assert.deepEqual(chooseTicks([0.1, 0.3]), [0, 0.1, 0.2, 0.3]);
  assert.deepEqual(chooseTicks([996, 1000]), [996, 997, 998, 999, 1000]);
  assert.deepEqual([chooseTicks([5])[0], chooseTicks([-5]).pop(), chooseTicks([0])[0]], [0, 0, 0]);
  for (const values of [[0], [5], [-5, -5], []]) {
    const ticks = chooseTicks(values);
    assert.ok(ticks.length >= 2 && ticks.every(Number.isFinite), `${values.join(", ")}`);
  }
});

test("breaks lines at missing values", () => {
  assert.deepEqual(splitAtGaps([0, 1, 2, 3, 4], [1, 2, null, null, 5]), [[0, 1], [4]]);
  assert.deepEqual(splitAtGaps([0], [null]), []);
});

test("labels a few evenly spread rows, including both ends", () => {
  const labels = Array.from({ length: 101 }, (_, index) => index);
  assert.deepEqual(chooseLabelledRows(positionLabels(labels)), [0, 25, 50, 75, 100]);
});

test("shortens timestamps to what differs", () => {
  assert.deepEqual(shortenTimeLabels(["2026-01-01 08:00:00", "2026-01-01 09:30:00"]), ["08:00", "09:30"]);
  assert.deepEqual(shortenTimeLabels(["2026-01-01T08:00Z", "2026-01-02T08:00Z"]), ["2026-01-01", "2026-01-02"]);
  assert.deepEqual(shortenTimeLabels(["2026-01", "2026-02"]), ["2026-01", "2026-02"]);
});
