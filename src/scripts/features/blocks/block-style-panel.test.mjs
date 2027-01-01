import test from "node:test";
import assert from "node:assert/strict";
import { createBlockStylePanel } from "./block-style-panel.mjs";

function makeClassList() {
  const values = new Set();
  return {
    add: value => values.add(value),
    remove: value => values.delete(value),
    toggle(value, force) {
      const next = force === undefined ? !values.has(value) : Boolean(force);
      if (next) values.add(value);
      else values.delete(value);
      return next;
    },
    contains: value => values.has(value)
  };
}

function makeElement() {
  const listeners = {};
  return {
    listeners,
    classList: makeClassList(),
    style: {},
    disabled: false,
    value: "",
    textContent: "",
    offsetWidth: 200,
    offsetHeight: 180,
    addEventListener(type, callback) { listeners[type] = callback; },
    getBoundingClientRect() { return { left: 20, top: 30 }; },
    setPointerCapture() {}
  };
}

function setup() {
  const panel = makeElement();
  const hint = makeElement();
  const inputs = { fontSize: makeElement(), background: makeElement() };
  const openButton = makeElement();
  const toggleButton = makeElement();
  const closeButton = makeElement();
  const locateButton = makeElement();
  const header = makeElement();
  const state = {
    selectedIds: { block: null, connection: null },
    stylePanelOpen: false,
    stylePanelManual: false,
    blockStylesActive: true
  };
  let selectedBlock = null;
  const changes = [];
  const windowListeners = {};
  const windowRef = {
    innerWidth: 800,
    innerHeight: 600,
    addEventListener(type, callback) { windowListeners[type] = callback; },
    removeEventListener(type) { delete windowListeners[type]; }
  };
  const panelApi = createBlockStylePanel({
    panel, hint, inputs, openButton, toggleButton, closeButton, locateButton, header,
    state,
    getSelectedBlock: () => selectedBlock,
    getBlockStyle: block => block.style,
    onStyleChange: (key, value) => changes.push([key, value]),
    windowRef
  });
  return { panel, hint, inputs, openButton, toggleButton, closeButton, locateButton, header, state, changes, windowListeners, panelApi, setSelectedBlock: block => { selectedBlock = block; } };
}

test("sync reflects selected block, disables controls without selection, and hides for connection selection", () => {
  const ctx = setup();
  ctx.panelApi.sync();
  assert.equal(ctx.inputs.fontSize.disabled, true);
  assert.equal(ctx.hint.textContent, "Общая ширина применяется ко всем блокам.");
  ctx.setSelectedBlock({ style: { fontSize: 24, background: "#123456" } });
  ctx.panelApi.sync();
  assert.equal(ctx.inputs.fontSize.disabled, false);
  assert.equal(ctx.inputs.fontSize.value, 24);
  assert.equal(ctx.inputs.background.value, "#123456");
  assert.equal(ctx.hint.textContent, "Изменения оформления применяются к выбранному блоку.");
  ctx.state.selectedIds.connection = "connection-1";
  ctx.panelApi.sync();
  assert.equal(ctx.state.stylePanelOpen, false);
  assert.equal(ctx.panel.classList.contains("block-style-panel--hidden"), true);
});

test("open, close, and collapsed controls preserve panel state rules", () => {
  const ctx = setup();
  ctx.openButton.listeners.click();
  assert.equal(ctx.state.stylePanelOpen, true);
  ctx.toggleButton.listeners.click();
  assert.equal(ctx.panel.classList.contains("block-style-panel--collapsed"), true);
  ctx.closeButton.listeners.click();
  assert.equal(ctx.state.stylePanelOpen, false);
  assert.equal(ctx.panel.classList.contains("block-style-panel--collapsed"), false);
});

test("style inputs forward exact key and current value", () => {
  const ctx = setup();
  ctx.inputs.fontSize.value = "26";
  ctx.inputs.fontSize.listeners.input();
  ctx.inputs.background.value = "#abcdef";
  ctx.inputs.background.listeners.change();
  assert.deepEqual(ctx.changes, [["fontSize", "26"], ["background", "#abcdef"]]);
});

test("manual panel drag updates position and removes global listeners on pointerup", () => {
  const ctx = setup();
  ctx.header.listeners.pointerdown({
    target: { closest: () => null }, preventDefault() {}, pointerId: 7, clientX: 10, clientY: 15
  });
  assert.equal(typeof ctx.windowListeners.pointermove, "function");
  ctx.windowListeners.pointermove({ clientX: 40, clientY: 55 });
  assert.equal(ctx.panel.style.left, "50px");
  assert.equal(ctx.panel.style.top, "70px");
  assert.equal(ctx.state.stylePanelManual, true);
  assert.equal(ctx.panel.classList.contains("block-style-panel--manual-position"), true);
  ctx.windowListeners.pointerup();
  assert.equal(ctx.windowListeners.pointermove, undefined);
  assert.equal(ctx.windowListeners.pointerup, undefined);
});

test("locate clears manual positioning state without changing the existing fixed-position behavior", () => {
  const ctx = setup();
  ctx.state.stylePanelManual = true;
  ctx.panel.classList.add("block-style-panel--manual-position");
  ctx.locateButton.listeners.click();
  assert.equal(ctx.state.stylePanelManual, false);
  assert.equal(ctx.panel.classList.contains("block-style-panel--manual-position"), false);
});

test("opening is ignored while block styles are disabled", () => {
  const ctx = setup();
  ctx.state.blockStylesActive = false;
  ctx.openButton.listeners.click();
  assert.equal(ctx.state.stylePanelOpen, false);
});

