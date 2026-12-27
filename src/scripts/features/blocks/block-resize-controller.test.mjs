import test from "node:test";
import assert from "node:assert/strict";
import { createBlockResizeController } from "./block-resize-controller.mjs";

function createHarness() {
  const state = { scale: 2 };
  const block = { id: "a", w: 180, h: 84 };
  const text = { style: {} };
  const element = {
    style: {},
    classes: new Set(),
    classList: { add(name) { element.classes.add(name); } },
    querySelector(selector) { return selector === ".block-card__text" ? text : null; }
  };
  const listeners = new Map();
  const calls = { selected: [], render: 0, position: 0, save: 0 };
  const capture = {
    captured: new Set(),
    setPointerCapture(id) { this.captured.add(id); },
    hasPointerCapture(id) { return this.captured.has(id); },
    releasePointerCapture(id) { this.captured.delete(id); }
  };
  const controller = createBlockResizeController({
    state,
    documentRef: { getElementById: id => id === "block-a" ? element : null },
    windowRef: {
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); }
    },
    setSelectedBlock: id => calls.selected.push(id),
    renderConnections: () => { calls.render += 1; },
    positionStylePanel: () => { calls.position += 1; },
    scheduleSave: () => { calls.save += 1; }
  });
  return { state, block, text, element, listeners, calls, capture, controller };
}

function start(h, overrides = {}) {
  let prevented = false;
  let stopped = false;
  h.controller.startBlockResize({
    button: 0, clientX: 100, clientY: 100, pointerId: 5,
    currentTarget: h.capture,
    preventDefault() { prevented = true; },
    stopPropagation() { stopped = true; },
    ...overrides
  }, h.block);
  return { prevented: () => prevented, stopped: () => stopped };
}

test("resize scales pointer deltas, updates model and DOM, and saves on finish", () => {
  const h = createHarness();
  const events = start(h);
  assert.equal(events.prevented(), true);
  assert.equal(events.stopped(), true);
  assert.deepEqual(h.calls.selected, ["a"]);
  assert.equal(h.capture.captured.has(5), true);

  h.listeners.get("pointermove")({ pointerId: 8, clientX: 180, clientY: 180 });
  assert.equal(h.block.w, 180);
  h.listeners.get("pointermove")({ pointerId: 5, clientX: 140, clientY: 160 });
  assert.equal(h.block.w, 200);
  assert.equal(h.block.h, 114);
  assert.equal(h.block.isResized, true);
  assert.equal(h.element.style.width, "200px");
  assert.equal(h.element.style.height, "114px");
  assert.equal(h.text.style.width, "100%");
  assert.equal(h.calls.render, 1);
  assert.equal(h.calls.position, 1);

  h.listeners.get("pointerup")({ pointerId: 5 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.capture.captured.has(5), false);
  assert.equal(h.calls.save, 1);
});

test("resize enforces minimum dimensions", () => {
  const h = createHarness();
  start(h);
  h.listeners.get("pointermove")({ pointerId: 5, clientX: -1000, clientY: -1000 });
  assert.equal(h.block.w, 70);
  assert.equal(h.block.h, 44);
  h.listeners.get("pointerup")({ pointerId: 5 });
});

test("resize ignores other pointers and cleans up on pointercancel", () => {
  const h = createHarness();
  start(h);
  h.listeners.get("pointermove")({ pointerId: 99, clientX: 300, clientY: 300 });
  assert.equal(h.block.w, 180);
  h.listeners.get("pointercancel")({ pointerId: 5 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.capture.captured.has(5), false);
  assert.equal(h.calls.save, 0);
});

test("resize ignores non-primary mouse buttons", () => {
  const h = createHarness();
  start(h, { button: 2 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.calls.selected.length, 0);
});
