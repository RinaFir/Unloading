import test from "node:test";
import assert from "node:assert/strict";
import { createBlockDragController } from "./block-drag-controller.mjs";

function createHarness() {
  const state = { scale: 2, multiSelectedIds: ["a"] };
  const blocks = [
    { id: "a", x: 10, y: 20 },
    { id: "b", x: 50, y: 70 }
  ];
  const elements = new Map(blocks.map(block => [
    "block-" + block.id,
    { style: { left: block.x + "px", top: block.y + "px" } }
  ]));
  const listeners = new Map();
  const calls = { selectedBlock: [], selectedConnection: [], render: 0, position: 0, save: 0 };
  const documentRef = { getElementById: id => elements.get(id) || null };
  const windowRef = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) {
      if (listeners.get(type) === handler) listeners.delete(type);
    }
  };
  const captureTarget = {
    captured: new Set(),
    setPointerCapture(id) { this.captured.add(id); },
    hasPointerCapture(id) { return this.captured.has(id); },
    releasePointerCapture(id) { this.captured.delete(id); }
  };
  const controller = createBlockDragController({
    state,
    getCurrentScheme: () => ({ blocks }),
    documentRef,
    windowRef,
    setSelectedBlock: id => calls.selectedBlock.push(id),
    setSelectedConnection: id => calls.selectedConnection.push(id),
    renderConnections: () => { calls.render += 1; },
    positionStylePanel: () => { calls.position += 1; },
    scheduleSave: () => { calls.save += 1; }
  });
  return { state, blocks, elements, listeners, calls, captureTarget, controller };
}

function start(h, overrides = {}) {
  let prevented = false;
  h.controller.startBlockDrag({
    button: 0,
    clientX: 100,
    clientY: 200,
    pointerId: 7,
    currentTarget: h.captureTarget,
    preventDefault() { prevented = true; },
    ...overrides
  }, h.blocks[0]);
  return () => prevented;
}

test("drag moves a selected block using the current canvas scale", () => {
  const h = createHarness();
  const prevented = start(h);
  assert.equal(prevented(), true);
  assert.equal(h.captureTarget.captured.has(7), true);
  assert.deepEqual([...h.listeners.keys()].sort(), ["pointercancel", "pointermove", "pointerup"]);

  h.listeners.get("pointermove")({ pointerId: 8, clientX: 180, clientY: 240 });
  assert.deepEqual({ x: h.blocks[0].x, y: h.blocks[0].y }, { x: 10, y: 20 });

  h.listeners.get("pointermove")({ pointerId: 7, clientX: 120, clientY: 240 });
  assert.deepEqual({ x: h.blocks[0].x, y: h.blocks[0].y }, { x: 20, y: 40 });
  assert.deepEqual(h.elements.get("block-a").style, { left: "20px", top: "40px" });
  assert.equal(h.calls.render, 1);
  assert.equal(h.calls.position, 1);

  h.listeners.get("pointerup")({ pointerId: 7 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.captureTarget.captured.has(7), false);
  assert.equal(h.calls.save, 1);
});

test("drag moves every block in the selected group by the same delta", () => {
  const h = createHarness();
  h.state.multiSelectedIds = ["a", "b"];
  start(h);

  h.listeners.get("pointermove")({ pointerId: 7, clientX: 120, clientY: 220 });
  assert.deepEqual(h.blocks.map(({ x, y }) => ({ x, y })), [
    { x: 20, y: 30 },
    { x: 60, y: 80 }
  ]);
  assert.deepEqual(h.elements.get("block-b").style, { left: "60px", top: "80px" });
  h.listeners.get("pointerup")({ pointerId: 7 });
});

test("drag selects an unselected block and clears connection selection", () => {
  const h = createHarness();
  h.state.multiSelectedIds = ["b"];
  start(h);

  assert.deepEqual(h.calls.selectedBlock, ["a"]);
  assert.deepEqual(h.calls.selectedConnection, [null]);
  assert.deepEqual(h.listeners.size, 3);
  h.listeners.get("pointerup")({ pointerId: 7 });
});

test("drag ignores non-primary mouse buttons", () => {
  const h = createHarness();
  const prevented = start(h, { button: 2 });
  assert.equal(prevented(), false);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.calls.selectedConnection.length, 0);
});

test("drag cleans up on pointercancel and saves only after movement", () => {
  const h = createHarness();
  start(h);

  h.listeners.get("pointermove")({ pointerId: 7, clientX: 110, clientY: 200 });
  h.listeners.get("pointercancel")({ pointerId: 7 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.captureTarget.captured.has(7), false);
  assert.equal(h.calls.save, 1);

  const untouched = createHarness();
  start(untouched);
  untouched.listeners.get("pointerup")({ pointerId: 7 });
  assert.equal(untouched.calls.save, 0);
});
