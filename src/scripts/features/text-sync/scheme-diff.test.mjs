import test from "node:test";
import assert from "node:assert/strict";
import { buildStructuredDiff, flattenSchemeForDiff } from "./scheme-diff.mjs";

test("scheme diff reports additions, removals, moves, text changes, and relation changes", () => {
  const before = {
    name: "Before",
    blocks: [{ id: "a", text: "Alpha" }, { id: "b", text: "Beta" }],
    connections: [{ id: "old-link", fromId: "a", toId: "b", type: "one" }]
  };
  const after = {
    name: "After",
    blocks: [{ id: "b", text: "Beta" }, { id: "a", text: "Alpha updated" }, { id: "c", text: "Gamma" }],
    connections: [{ id: "new-link", fromId: "a", toId: "c", type: "two" }]
  };
  const changes = buildStructuredDiff(before, after);
  const types = changes.map(change => change.type);
  assert.ok(types.includes("add"));
  assert.ok(types.includes("remove"));
  assert.ok(types.includes("move"));
  assert.ok(types.includes("change"));
  assert.ok(changes.some(change => change.key === "root-name"));
  assert.ok(changes.some(change => change.key === "conn-add:new-link"));
  assert.ok(changes.some(change => change.key === "conn-remove:old-link"));
});

test("flattened nested blocks retain parent IDs and hierarchical labels", () => {
  const scheme = {
    blocks: [{
      id: "container",
      text: "Section",
      childSchema: { blocks: [{ id: "nested", text: "Nested note" }] }
    }]
  };
  const flat = flattenSchemeForDiff(scheme);
  assert.equal(flat.length, 2);
  assert.equal(flat[1].parentId, "container");
  assert.deepEqual(flat[1].path, ["Section", "Nested note"]);
});
