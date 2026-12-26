import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceHistory } from "./workspace-history.mjs";

function createStorage(initial = null) {
  let value = initial;
  return {
    getItem(key) { return key === "ploskost.workspace.v1" ? value : null; },
    setItem(key, next) { if (key === "ploskost.workspace.v1") value = next; },
    read() { return value; }
  };
}

function createState() {
  return {
    schemes: [{
      id: "root",
      name: "Корень",
      blocks: [{ id: "container", childSchema: { id: "child", name: "Вложенная", blocks: [], connections: [], strokes: [] } }],
      connections: [],
      strokes: []
    }],
    currentSchemeId: "root",
    navPath: ["container"],
    pan: { x: 10, y: 20 },
    scale: 0.75,
    selectedIds: { block: "old", connection: null },
    multiSelectedIds: ["old"],
    connectStart: "old"
  };
}

function createHistory(state, storage, extras = {}) {
  const buttonStates = [];
  let renders = 0;
  let fits = 0;
  const history = createWorkspaceHistory({
    state,
    storage,
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    render: () => { renders += 1; },
    fitToContent: () => { fits += 1; },
    onButtonsChange: (canUndo, canRedo) => buttonStates.push({ canUndo, canRedo }),
    ...extras
  });
  return { history, buttonStates, get renders() { return renders; }, get fits() { return fits; } };
}

test("workspace history commits, undoes and redoes model snapshots", () => {
  const state = createState();
  const storage = createStorage();
  const harness = createHistory(state, storage);
  harness.history.initialize();

  const before = harness.history.snapshot();
  state.schemes[0].blocks[0].text = "Изменено";
  harness.history.commit(before);
  assert.equal(harness.buttonStates.at(-1).canUndo, true);
  assert.equal(harness.buttonStates.at(-1).canRedo, false);

  harness.history.undo();
  assert.equal(state.schemes[0].blocks[0].text, undefined);
  assert.deepEqual(state.selectedIds, { block: null, connection: null });
  assert.deepEqual(state.multiSelectedIds, []);
  assert.equal(state.connectStart, null);
  assert.equal(harness.renders, 1);
  assert.equal(harness.fits, 1);
  assert.equal(harness.buttonStates.at(-1).canRedo, true);

  harness.history.redo();
  assert.equal(state.schemes[0].blocks[0].text, "Изменено");
  assert.equal(harness.renders, 2);
  assert.equal(harness.fits, 2);
});

test("workspace persistence restores view state and trims invalid nested navigation", () => {
  const sourceState = createState();
  const storage = createStorage();
  const source = createHistory(sourceState, storage);
  source.history.persistNow();

  const restoredState = {
    schemes: [],
    currentSchemeId: null,
    navPath: [],
    pan: { x: 0, y: 0 },
    scale: 1,
    selectedIds: { block: null, connection: null },
    multiSelectedIds: [],
    connectStart: null
  };
  const restored = createHistory(restoredState, storage);
  restored.history.restore();

  assert.equal(restoredState.currentSchemeId, "root");
  assert.deepEqual(restoredState.pan, { x: 10, y: 20 });
  assert.equal(restoredState.scale, 0.75);
  assert.deepEqual(restoredState.navPath, ["container"]);
  assert.equal(restoredState.schemes[0].blocks[0].childSchema.id, "child");

  restoredState.navPath = ["missing-container"];
  storage.setItem("ploskost.workspace.v1", JSON.stringify({
    version: 1,
    schemes: restoredState.schemes,
    currentSchemeId: "root",
    navPath: restoredState.navPath,
    pan: { x: 0, y: 0 },
    scale: 9
  }));
  restored.history.restore();
  assert.deepEqual(restoredState.navPath, []);
  assert.equal(restoredState.scale, 3);
});

test("scheduled workspace save tracks changes and persists them", () => {
  const state = createState();
  const storage = createStorage();
  let callback = null;
  let cleared = 0;
  const harness = createHistory(state, storage, {
    setTimeoutFn(fn, delay) { assert.equal(delay, 180); callback = fn; return 42; },
    clearTimeoutFn(id) { assert.equal(id, 42); cleared += 1; }
  });
  harness.history.initialize();

  harness.history.scheduleSave();
  harness.history.scheduleSave();
  assert.equal(cleared, 1);
  state.schemes[0].name = "После таймера";
  callback();

  assert.equal(JSON.parse(storage.read()).schemes[0].name, "После таймера");
  harness.history.undo();
  assert.equal(state.schemes[0].name, "Корень");
});
