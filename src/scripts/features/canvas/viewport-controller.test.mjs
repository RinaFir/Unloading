import test from "node:test";
import assert from "node:assert/strict";
import { createViewportController } from "./viewport-controller.mjs";

function createHarness(blocks = []) {
  const state = { pan: { x: 10, y: 20 }, scale: 2 };
  const viewport = {
    clientWidth: 800,
    clientHeight: 600,
    getBoundingClientRect: () => ({ left: 100, top: 50 })
  };
  const world = { style: {} };
  const dotgrid = { style: {} };
  const readout = { textContent: "" };
  const zoomPct = { textContent: "" };
  let positionUpdates = 0;
  const controller = createViewportController({
    state,
    viewport,
    world,
    dotgrid,
    readout,
    zoomPct,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    getCurrentScheme: () => ({ blocks }),
    positionStylePanel: () => { positionUpdates += 1; }
  });
  return {
    state, viewport, world, dotgrid, readout, zoomPct, controller,
    get positionUpdates() { return positionUpdates; }
  };
}

test("screenToWorld converts viewport coordinates through pan and scale", () => {
  const h = createHarness();
  assert.deepEqual(h.controller.screenToWorld(300, 250), { x: 95, y: 90 });
});

test("zoomAt preserves the world point under the cursor and updates the viewport", () => {
  const h = createHarness();
  const before = h.controller.screenToWorld(300, 250);
  h.controller.zoomAt(300, 250, 1.5);
  const after = h.controller.screenToWorld(300, 250);

  assert.equal(h.state.scale, 3);
  assert.ok(Math.abs(after.x - before.x) < 1e-10);
  assert.ok(Math.abs(after.y - before.y) < 1e-10);
  assert.equal(h.zoomPct.textContent, "300%");
  assert.equal(h.positionUpdates, 1);
});

test("fitToContent centers all blocks and respects the minimum scale", () => {
  const h = createHarness([
    { x: 100, y: 50, w: 200, h: 100 },
    { x: 500, y: 250, w: 100, h: 100 }
  ]);
  h.controller.fitToContent();

  assert.equal(h.state.scale, 800 / 680);
  assert.equal(h.state.pan.x, 400 - 350 * h.state.scale);
  assert.equal(h.state.pan.y, 300 - 200 * h.state.scale);
  assert.equal(h.positionUpdates, 1);
});

test("fitToContent resets an empty scheme to the default view", () => {
  const h = createHarness([]);
  h.controller.fitToContent();

  assert.equal(h.state.scale, 1);
  assert.deepEqual(h.state.pan, { x: 200, y: 150 });
  assert.equal(h.zoomPct.textContent, "100%");
});

test("applyTransform synchronizes world, grid and zoom indicator", () => {
  const h = createHarness();
  h.controller.applyTransform();

  assert.equal(h.world.style.transform, "translate(10px,20px) scale(2)");
  assert.equal(h.dotgrid.style.backgroundPosition, "10px 20px");
  assert.equal(h.dotgrid.style.backgroundSize, "40px 40px");
  assert.equal(h.zoomPct.textContent, "200%");
});
