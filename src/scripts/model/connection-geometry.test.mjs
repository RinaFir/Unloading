import test from "node:test";
import assert from "node:assert/strict";
import { borderPoint, connectionGeometry, sidePoint } from "./connection-geometry.mjs";

test("borderPoint finds the rectangle edge in the target direction", () => {
  const block = { x: 10, y: 20, w: 100, h: 50 };
  assert.deepEqual(borderPoint(block, 200, 45), { x: 110, y: 45 });
  assert.deepEqual(borderPoint(block, 60, -50), { x: 60, y: 20 });
  assert.deepEqual(borderPoint(block, 60, 45), { x: 60, y: 45 });
});

test("sidePoint honors explicit sides and automatic border intersection", () => {
  const block = { x: 10, y: 20, w: 100, h: 50 };
  const toward = { x: 200, y: 45 };
  assert.deepEqual(sidePoint(block, "right", toward), { x: 110, y: 45 });
  assert.deepEqual(sidePoint(block, "top", toward), { x: 60, y: 20 });
  assert.deepEqual(sidePoint(block, "auto", toward), { x: 110, y: 45 });
});

test("connectionGeometry returns outward bezier handles for two blocks", () => {
  const a = { x: 0, y: 0, w: 100, h: 50 };
  const b = { x: 200, y: 0, w: 100, h: 50 };
  const geometry = connectionGeometry(a, b, { fromSide: "right", toSide: "left" });
  assert.deepEqual(geometry.p1, { x: 100, y: 25 });
  assert.deepEqual(geometry.p2, { x: 200, y: 25 });
  assert.deepEqual(geometry.c1, { x: 128, y: 25 });
  assert.deepEqual(geometry.c2, { x: 172, y: 25 });
  for (const point of Object.values(geometry)) {
    assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
  }
});
