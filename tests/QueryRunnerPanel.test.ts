import assert from "node:assert/strict";
import test from "node:test";
import { readParameterInput, uniqueParameterNames } from "../src/ui/QueryRunnerPanel";

test("finds parameters while the query is still being typed", () => {
  assert.deepEqual(uniqueParameterNames("SELECT * FROM t WHERE a = :Env AND b = :env AND c > :min AND"), ["env", "min"]);
  assert.deepEqual(uniqueParameterNames("SELECT ':no', \":no\" -- :no"), []);
  assert.deepEqual(uniqueParameterNames(""), []);
});

test("passes numbers as numbers and keeps other text as typed", () => {
  assert.equal(readParameterInput("65"), 65);
  assert.equal(readParameterInput("-1.5"), -1.5);
  for (const text of ["007", "1.50", "production", "2026-04-21", "Infinity", "0x10", "12345678901234567890"]) {
    assert.equal(readParameterInput(text), text);
  }
});
