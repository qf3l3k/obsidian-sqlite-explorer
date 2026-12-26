import assert from "node:assert/strict";
import test from "node:test";
import { buildNoteParameters } from "../src/blocks/noteParameters";

test("converts property values to SQL values", () => {
  const parameters = buildNoteParameters("Servers/web-01.md", {
    Hostname: "web-01",
    "Due date": "2027-01-31",
    "is-active": true,
    count: 3,
    empty: null,
    owner: "[[People/Sam|Sam]]",
    tags: ["a", "[[b]]", 1]
  });

  assert.deepEqual(Object.fromEntries(parameters), {
    hostname: "web-01",
    due_date: "2027-01-31",
    is_active: 1,
    count: 3,
    empty: null,
    owner: "People/Sam",
    tags: '["a","b",1]',
    note_path: "Servers/web-01.md",
    note_folder: "Servers",
    note_name: "web-01"
  });
});

test("only unwraps values that are a single link", () => {
  const parameters = buildNoteParameters("a.md", { text: "see [[b]]", two: "[[a]] and [[b]]", heading: "[[a#b|c]]" });
  assert.equal(parameters.get("text"), "see [[b]]");
  assert.equal(parameters.get("two"), "[[a]] and [[b]]");
  assert.equal(parameters.get("heading"), "a");
});

test("offers note parameters without properties", () => {
  const parameters = buildNoteParameters("a.md", undefined);
  assert.deepEqual([...parameters.keys()], ["note_path", "note_folder", "note_name"]);
  assert.equal(parameters.get("note_folder"), "");
});
