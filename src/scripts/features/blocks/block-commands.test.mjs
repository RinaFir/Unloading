import test from "node:test";
import assert from "node:assert/strict";
import { createBlockCommands } from "./block-commands.mjs";

function setup() {
  let nextId = 0;
  const normalizedChildren = [];
  const commands = createBlockCommands({
    createId: () => "generated-" + (++nextId),
    palette: ["#111111", "#222222"],
    defaultBlockStyle: { background: "#000000", color: "#FFFFFF", fontSize: 18 },
    normalizeScheme: child => {
      normalizedChildren.push(child);
      return { normalized: child.id };
    },
    random: () => 0.75
  });
  return { commands, normalizedChildren };
}

test("adds a block at the requested center with an independent default style", () => {
  const { commands } = setup();
  const scheme = { blocks: [], connections: [] };
  const block = commands.addBlockAt(scheme, { x: 100, y: 80 });
  assert.equal(scheme.blocks[0], block);
  assert.deepEqual(block, {
    id: "generated-1",
    x: 70,
    y: 58,
    w: 60,
    h: 30,
    text: "",
    color: "#222222",
    style: { background: "#222222", color: "#FFFFFF", fontSize: 18 }
  });
  block.style.fontSize = 24;
  assert.equal(commands.addBlockAt(scheme, { x: 0, y: 0 }).style.fontSize, 18);
});

test("deletes the block and every connection incident to it without touching other data", () => {
  const { commands } = setup();
  const scheme = {
    blocks: [{ id: "a" }, { id: "b" }, { id: "c" }],
    connections: [
      { id: "ab", fromId: "a", toId: "b" },
      { id: "ca", fromId: "c", toId: "a" },
      { id: "bc", fromId: "b", toId: "c" }
    ],
    strokes: [{ id: "stroke" }]
  };
  assert.equal(commands.deleteBlock(scheme, "a"), true);
  assert.deepEqual(scheme.blocks.map(block => block.id), ["b", "c"]);
  assert.deepEqual(scheme.connections.map(connection => connection.id), ["bc"]);
  assert.deepEqual(scheme.strokes, [{ id: "stroke" }]);
  assert.equal(commands.deleteBlock(scheme, "missing"), false);
});

test("duplicates a block with its offset and normalized child schema", () => {
  const { commands, normalizedChildren } = setup();
  const childSchema = { id: "child" };
  const original = { id: "source", x: 12, y: 34, text: "hello", childSchema, style: { fontSize: 20 } };
  const scheme = { blocks: [original], connections: [] };
  const copy = commands.duplicateBlock(scheme, "source");
  assert.deepEqual(copy, {
    id: "generated-1",
    x: 38,
    y: 60,
    text: "hello",
    childSchema: { normalized: "child" },
    style: original.style
  });
  assert.equal(scheme.blocks[1], copy);
  assert.deepEqual(normalizedChildren, [childSchema]);
  assert.equal(commands.duplicateBlock(scheme, "missing"), null);
});

test("does not mutate selection or rendering-related state", () => {
  const { commands } = setup();
  const state = { selectedIds: { block: "a" }, multiSelectedIds: ["a"] };
  const scheme = { blocks: [{ id: "a", x: 0, y: 0 }], connections: [] };
  commands.deleteBlock(scheme, "a");
  assert.deepEqual(state, { selectedIds: { block: "a" }, multiSelectedIds: ["a"] });
});
