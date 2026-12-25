import test from "node:test";
import assert from "node:assert/strict";
import { createSchemeMerger } from "./scheme-merge.mjs";

test("scheme merge preserves existing positions, style, nested identity, and valid connections", () => {
  const oldStyle = { background: "#123456", padding: 8 };
  const oldChild = {
    id: "old-child",
    name: "Old child",
    blocks: [{ id: "old-nested", text: "Old" }],
    connections: [],
    strokes: []
  };
  const target = {
    name: "Before",
    blocks: [{
      id: "container",
      x: 10, y: 20, w: 300, h: 200,
      color: "#123456",
      style: oldStyle,
      childSchema: oldChild
    }],
    connections: [],
    strokes: [{ id: "stroke-1" }]
  };
  const incoming = {
    name: "After",
    blocks: [{
      id: "container",
      x: 900, y: 900, w: 10, h: 10,
      color: "#ff0000",
      style: { background: "#ff0000" },
      childSchema: {
        id: "new-child",
        name: "New child",
        blocks: [{ id: "new-nested", text: "New" }],
        connections: [],
        strokes: []
      }
    }, {
      id: "fresh",
      text: "Fresh",
      color: "#00ff00"
    }],
    connections: [
      { id: "valid", fromId: "container", toId: "fresh" },
      { id: "invalid", fromId: "missing", toId: "fresh" }
    ]
  };
  const merge = createSchemeMerger({
    defaultBlockStyle: { background: "#111111", color: "#F0F3FF", padding: 12 },
    palette: ["#111111", "#222222"]
  });
  const result = merge(target, incoming);
  assert.equal(result, target);
  assert.equal(result.name, "After");
  assert.equal(result.blocks[0].x, 10);
  assert.equal(result.blocks[0].y, 20);
  assert.equal(result.blocks[0].w, 300);
  assert.equal(result.blocks[0].style, oldStyle);
  assert.equal(result.blocks[0].childSchema, oldChild);
  assert.equal(oldChild.id, "old-child");
  assert.equal(oldChild.blocks[0].id, "new-nested");
  assert.equal(result.blocks[1].style.background, "#00ff00");
  assert.deepEqual(result.connections, [{ id: "valid", fromId: "container", toId: "fresh" }]);
  assert.deepEqual(result.strokes, [{ id: "stroke-1" }]);
});
