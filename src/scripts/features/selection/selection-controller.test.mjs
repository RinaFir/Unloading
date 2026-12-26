import test from "node:test";
import assert from "node:assert/strict";
import { createSelectionController } from "./selection-controller.mjs";

function makeClassList(initial = []) {
  const values = new Set(initial);
  return {
    add(value) { values.add(value); },
    remove(value) { values.delete(value); },
    contains(value) { return values.has(value); },
    values
  };
}

function createHarness() {
  const elements = new Map([
    ["block-old", { classList: makeClassList(["block-card--selected"]) }],
    ["block-a", { classList: makeClassList() }],
    ["block-b", { classList: makeClassList() }],
    ["block-pending", { classList: makeClassList(["block-card--pending"]) }]
  ]);
  const documentRef = {
    querySelectorAll(selector) {
      const className = selector.slice(1);
      return [...elements.values()].filter(element => element.classList.contains(className));
    },
    getElementById(id) { return elements.get(id) || null; }
  };
  const state = {
    selectedIds: { block: "old", connection: null },
    multiSelectedIds: ["old"],
    stylePanelManual: true,
    connectStart: "pending"
  };
  const scheme = { blocks: [{ id: "a" }, { id: "b" }] };
  const stylePanel = { classList: makeClassList(["block-style-panel--manual-position"]) };
  let renders = 0;
  let styleSyncs = 0;
  const controller = createSelectionController({
    state,
    getCurrentScheme: () => scheme,
    documentRef,
    stylePanel,
    renderConnections: () => { renders += 1; },
    syncStylePanel: () => { styleSyncs += 1; }
  });
  return {
    state, elements, stylePanel, controller,
    get renders() { return renders; },
    get styleSyncs() { return styleSyncs; }
  };
}

test("selection filters unknown IDs, removes duplicates and synchronizes DOM classes", () => {
  const h = createHarness();
  h.controller.setSelectedBlocks(["a", "a", "missing", "b"]);

  assert.deepEqual(h.state.multiSelectedIds, ["a", "b"]);
  assert.equal(h.state.selectedIds.block, "a");
  assert.equal(h.state.stylePanelManual, false);
  assert.equal(h.stylePanel.classList.contains("block-style-panel--manual-position"), false);
  assert.equal(h.elements.get("block-old").classList.contains("block-card--selected"), false);
  assert.equal(h.elements.get("block-a").classList.contains("block-card--selected"), true);
  assert.equal(h.elements.get("block-b").classList.contains("block-card--selected"), true);
  assert.equal(h.renders, 1);
  assert.equal(h.styleSyncs, 1);
});

test("toggleSelectedBlock adds and removes items from the current selection", () => {
  const h = createHarness();
  h.controller.setSelectedBlocks(["a"]);
  h.controller.toggleSelectedBlock("b");
  assert.deepEqual(h.state.multiSelectedIds, ["a", "b"]);
  h.controller.toggleSelectedBlock("a");
  assert.deepEqual(h.state.multiSelectedIds, ["b"]);
  assert.equal(h.state.selectedIds.block, "b");
});

test("selecting a connection clears block selection and synchronizes the UI", () => {
  const h = createHarness();
  h.controller.setSelectedConnection("connection-1");

  assert.equal(h.state.selectedIds.connection, "connection-1");
  assert.deepEqual(h.state.multiSelectedIds, []);
  assert.equal(h.state.selectedIds.block, null);
  assert.equal(h.renders, 2);
  assert.equal(h.styleSyncs, 2);
});

test("connection-start highlight follows string and object references", () => {
  const h = createHarness();
  h.controller.updateConnectHighlight();
  assert.equal(h.elements.get("block-pending").classList.contains("block-card--pending"), true);

  h.state.connectStart = { blockId: "a" };
  h.controller.updateConnectHighlight();
  assert.equal(h.elements.get("block-pending").classList.contains("block-card--pending"), false);
  assert.equal(h.elements.get("block-a").classList.contains("block-card--pending"), true);
});
