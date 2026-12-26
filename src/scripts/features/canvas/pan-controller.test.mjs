import test from "node:test";
import assert from "node:assert/strict";
import { createPanController } from "./pan-controller.mjs";

function createHarness() {
  const state = { pan: { x: 10, y: 20 } };
  const viewport = { style: { cursor: "grab" } };
  const listeners = new Map();
  const windowRef = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) {
      if (listeners.get(type) === handler) listeners.delete(type);
    }
  };
  const calls = { transform: 0, readout: 0, position: 0, cursor: 0 };
  const target = {
    captured: new Set(),
    setPointerCapture(id) { this.captured.add(id); },
    hasPointerCapture(id) { return this.captured.has(id); },
    releasePointerCapture(id) { this.captured.delete(id); }
  };
  const controller = createPanController({
    state,
    viewport,
    windowRef,
    applyTransform: () => { calls.transform += 1; },
    updateReadout: () => { calls.readout += 1; },
    positionStylePanel: () => { calls.position += 1; },
    updateCursor: () => { calls.cursor += 1; }
  });
  return { state, viewport, listeners, calls, target, controller };
}

test("pan follows only the captured pointer and updates viewport callbacks", () => {
  const h = createHarness();
  let prevented = false;
  h.controller.startPan({
    button: 0,
    clientX: 100,
    clientY: 200,
    pointerId: 7,
    currentTarget: h.target,
    preventDefault() { prevented = true; }
  });

  assert.equal(prevented, true);
  assert.equal(h.viewport.style.cursor, "grabbing");
  assert.equal(h.target.captured.has(7), true);
  assert.deepEqual([...h.listeners.keys()].sort(), ["pointercancel", "pointermove", "pointerup"]);

  h.listeners.get("pointermove")({ pointerId: 8, clientX: 500, clientY: 500 });
  assert.deepEqual(h.state.pan, { x: 10, y: 20 });

  h.listeners.get("pointermove")({ pointerId: 7, clientX: 115, clientY: 230 });
  assert.deepEqual(h.state.pan, { x: 25, y: 50 });
  assert.deepEqual(h.calls, { transform: 1, readout: 1, position: 1, cursor: 0 });

  h.listeners.get("pointerup")({ pointerId: 8 });
  assert.equal(h.listeners.has("pointermove"), true);
  h.listeners.get("pointerup")({ pointerId: 7 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.target.captured.has(7), false);
  assert.equal(h.calls.cursor, 1);
});

test("pan ignores non-primary mouse buttons", () => {
  const h = createHarness();
  let prevented = false;
  h.controller.startPan({
    button: 2,
    clientX: 0,
    clientY: 0,
    preventDefault() { prevented = true; }
  });
  assert.equal(prevented, false);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.viewport.style.cursor, "grab");
});

test("pan uses viewport as a capture fallback and cleans up on pointercancel", () => {
  const h = createHarness();
  h.controller.startPan({
    button: 1,
    clientX: 0,
    clientY: 0,
    pointerId: 3,
    preventDefault() {}
  });
  h.listeners.get("pointermove")({ pointerId: 3, clientX: -5, clientY: 8 });
  assert.deepEqual(h.state.pan, { x: 5, y: 28 });
  h.listeners.get("pointercancel")({ pointerId: 3 });
  assert.equal(h.listeners.size, 0);
  assert.equal(h.calls.cursor, 1);
});
