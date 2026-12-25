import test from "node:test";
import assert from "node:assert/strict";
import { clamp } from "./math.mjs";

test("clamp keeps values inside the requested interval", () => {
  assert.equal(clamp(-4, 0, 10), 0);
  assert.equal(clamp(14, 0, 10), 10);
  assert.equal(clamp(6, 0, 10), 6);
});
