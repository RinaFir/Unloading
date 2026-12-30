import test from "node:test";
import assert from "node:assert/strict";
import { createBlockRenderer } from "./block-renderer.mjs";

class FakeContainer {
  constructor() { this.children = []; this._innerHTML = ""; }
  set innerHTML(value) { this._innerHTML = value; this.children = []; }
  get innerHTML() { return this._innerHTML; }
  appendChild(element) { this.children.push(element); return element; }
}

function createElement(block, dimensions) {
  return {
    blockId: block.id,
    offsetWidth: dimensions[block.id].width,
    offsetHeight: dimensions[block.id].height
  };
}

test("fully redraws blocks in source order and reports measured dimensions", () => {
  const container = new FakeContainer();
  const measured = [];
  const dimensions = {
    first: { width: 181, height: 72 },
    second: { width: 204, height: 96 },
    third: { width: 160, height: 64 }
  };
  const renderer = createBlockRenderer({
    container,
    createBlockElement: block => createElement(block, dimensions),
    onMeasureBlock: measurement => measured.push(measurement)
  });
  container.appendChild({ blockId: "stale" });
  renderer.render([
    { id: "first" },
    { id: "second", isResized: true, w: 300, h: 140 },
    { id: "third" }
  ]);
  assert.deepEqual(container.children.map(element => element.blockId), ["first", "second", "third"]);
  assert.deepEqual(measured, [
    { blockId: "first", width: 181, height: 72 },
    { blockId: "third", width: 160, height: 64 }
  ]);
});

test("clears the container on every render, including an empty collection", () => {
  const container = new FakeContainer();
  const renderer = createBlockRenderer({
    container,
    createBlockElement: block => ({ blockId: block.id, offsetWidth: 100, offsetHeight: 50 }),
    onMeasureBlock() {}
  });
  renderer.render([{ id: "first" }]);
  assert.equal(container.children.length, 1);
  renderer.render([]);
  assert.deepEqual(container.children, []);
  assert.equal(container.innerHTML, "");
});

test("does not mutate source blocks and reports zero dimensions unchanged", () => {
  const container = new FakeContainer();
  const measured = [];
  const block = { id: "zero", x: 5, y: 7 };
  const renderer = createBlockRenderer({
    container,
    createBlockElement: () => ({ offsetWidth: 0, offsetHeight: 0 }),
    onMeasureBlock: measurement => measured.push(measurement)
  });
  renderer.render([block]);
  assert.deepEqual(block, { id: "zero", x: 5, y: 7 });
  assert.deepEqual(measured, [{ blockId: "zero", width: 0, height: 0 }]);
});
