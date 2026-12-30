import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBlockStyle } from "./block-style-model.mjs";
import {
  createLegacyScheme,
  getCurrentScheme,
  getRootScheme,
  syncLegacySchemeColors
} from "./legacy-scheme.mjs";

test("legacy scheme factory delegates ID creation and initializes collections", () => {
  const scheme = createLegacyScheme("Root", () => "scheme-1");
  assert.deepEqual(scheme, {
    id: "scheme-1",
    name: "Root",
    blocks: [],
    connections: [],
    strokes: []
  });
});

test("root and nested current scheme resolve through navigation path", () => {
  const child = { id: "child-scheme", blocks: [], connections: [], strokes: [] };
  const root = {
    id: "root",
    blocks: [{ id: "container", childSchema: child }],
    connections: [],
    strokes: []
  };
  const state = { schemes: [root], currentSchemeId: "root", navPath: ["container"] };
  assert.equal(getRootScheme(state), root);
  assert.equal(getCurrentScheme(state), child);
  state.navPath = ["missing"];
  assert.equal(getCurrentScheme(state), root);
});

test("missing root scheme resolves to null for current scheme", () => {
  assert.equal(getCurrentScheme({ schemes: [], currentSchemeId: "missing", navPath: [] }), null);
});

test("legacy scheme color sync applies block styles recursively", () => {
  const defaults = { background: "#111111", color: "#F0F3FF", padding: 12 };
  const root = {
    blocks: [{
      id: "container",
      color: "#ff0000",
      style: { background: "#00ff00" },
      childSchema: {
        blocks: [{ id: "nested", color: "#0000ff", style: { background: "#0000ff" } }]
      }
    }]
  };
  syncLegacySchemeColors(root, block => normalizeBlockStyle(block, defaults));
  assert.equal(root.blocks[0].color, "#00ff00");
  assert.equal(root.blocks[0].childSchema.blocks[0].color, "#0000ff");
});
