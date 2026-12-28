import test from "node:test";
import assert from "node:assert/strict";
import { createMarqueeSelectionController } from "./marquee-selection-controller.mjs";

function harness(selected = []) {
  const state = { multiSelectedIds: selected };
  const boxes = [];
  const elements = [
    { id: "block-a", rect: { left: 120, top: 130, right: 180, bottom: 170 } },
    { id: "block-b", rect: { left: 220, top: 230, right: 280, bottom: 270 } },
    { id: "block-c", rect: { left: 400, top: 400, right: 460, bottom: 460 } }
  ];
  const listeners = new Map();
  const calls = { selectedBlocks: [], selectedBlock: [], selectedConnection: [], save: 0 };
  const viewport = {
    getBoundingClientRect: () => ({ left: 100, top: 100 }),
    appendChild(box) { boxes.push(box); }
  };
  const blocksLayer = {
    querySelectorAll: selector => selector === ".block-card" ? elements.map(item => ({
      id: item.id,
      getBoundingClientRect: () => item.rect
    })) : []
  };
  const controller = createMarqueeSelectionController({
    state, viewport, blocksLayer,
    documentRef: { createElement: () => ({
      style: {}, className: "", removed: false, remove() { this.removed = true; }
    }) },
    windowRef: {
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); }
    },
    setSelectedBlocks: ids => calls.selectedBlocks.push(ids),
    setSelectedBlock: id => calls.selectedBlock.push(id),
    setSelectedConnection: id => calls.selectedConnection.push(id),
    scheduleSave: () => { calls.save += 1; }
  });
  return { controller, listeners, boxes, calls };
}

function start(h, overrides = {}) {
  h.controller.startMarqueeSelection({
    clientX: 110, clientY: 110, ctrlKey: false, metaKey: false, shiftKey: false,
    ...overrides
  });
}

test("marquee selects intersecting blocks and cleans up listeners and overlay", () => {
  const h = harness();
  start(h);
  h.listeners.get("pointermove")({ clientX: 200, clientY: 200 });
  assert.equal(h.boxes[0].style.left, "10px");
  assert.equal(h.boxes[0].style.top, "10px");
  h.listeners.get("pointerup")();
  assert.deepEqual(h.calls.selectedBlocks, [["a"]]);
  assert.equal(h.boxes[0].removed, true);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.calls.save, 1);
});

test("additive marquee preserves existing selection and deduplicates hits", () => {
  const h = harness(["b", "stale"]);
  start(h, { shiftKey: true });
  h.listeners.get("pointermove")({ clientX: 300, clientY: 300 });
  h.listeners.get("pointerup")();
  assert.deepEqual(h.calls.selectedBlocks, [["b", "stale", "a", "b"]].map(ids => [...new Set(ids)]));
  assert.equal(h.calls.selectedBlock.length, 0);
});

test("click without additive modifier clears block and connection selection", () => {
  const h = harness(["a"]);
  start(h);
  h.listeners.get("pointerup")();
  assert.deepEqual(h.calls.selectedBlock, [null]);
  assert.deepEqual(h.calls.selectedConnection, [null]);
  assert.equal(h.calls.selectedBlocks.length, 0);
  assert.equal(h.calls.save, 1);
});

test("pointercancel finishes selection and removes listeners", () => {
  const h = harness();
  start(h);
  h.listeners.get("pointermove")({ clientX: 200, clientY: 200 });
  h.listeners.get("pointercancel")();
  assert.deepEqual(h.calls.selectedBlocks, [["a"]]);
  assert.equal(h.listeners.size, 0);
});
