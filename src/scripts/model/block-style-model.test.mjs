import test from "node:test";
import assert from "node:assert/strict";
import { normalizeBlockStyle } from "./block-style-model.mjs";

test("normalization merges defaults and saved values without mutating defaults", () => {
  const defaults = { background: "#111111", color: "#F0F3FF", padding: 12, fontSize: 18 };
  const block = { style: { fontSize: 24 } };
  const style = normalizeBlockStyle(block, defaults);
  assert.deepEqual(style, {
    background: "#111111", color: "#F0F3FF", padding: 12, fontSize: 24
  });
  assert.deepEqual(defaults, {
    background: "#111111", color: "#F0F3FF", padding: 12, fontSize: 18
  });
  assert.notEqual(style, defaults);
});

test("legacy color supplies background when saved style has none", () => {
  const block = { color: "#ff0000", style: { color: "#23262B", padding: 6 } };
  const style = normalizeBlockStyle(block, {
    background: "#111111", color: "#F0F3FF", padding: 12, fontSize: 18
  });
  assert.equal(style.background, "#ff0000");
  assert.equal(style.color, "#F0F3FF");
  assert.equal(style.padding, 4);
  assert.equal(block.color, "#ff0000");
});

test("saved style background overrides legacy block color", () => {
  const block = { color: "#ff0000", style: { background: "#00ff00" } };
  const style = normalizeBlockStyle(block, {
    background: "#111111", color: "#fff", padding: 12
  });
  assert.equal(style.background, "#00ff00");
  assert.equal(block.color, "#00ff00");
});

test("normalization creates a style object for blocks without style", () => {
  const block = { color: "#123456" };
  const style = normalizeBlockStyle(block, {
    background: "#111111", color: "#F0F3FF", padding: 12
  });
  assert.deepEqual(style, {
    background: "#123456", color: "#F0F3FF", padding: 12
  });
  assert.equal(block.style, style);
});
