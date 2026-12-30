import test from "node:test";
import assert from "node:assert/strict";
import { createBlockView } from "./block-view.mjs";

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.listeners = {};
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.className = "";
    this.textContent = "";
    this.innerText = "";
    this.classList = {
      add: name => {
        const names = this.className.split(/\s+/).filter(Boolean);
        if (!names.includes(name)) names.push(name);
        this.className = names.join(" ");
      }
    };
  }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener(type, callback) {
    (this.listeners[type] ||= []).push(callback);
  }
  setAttribute(name, value) { this.attributes[name] = value; }
  dispatch(type, event = {}) {
    const payload = {
      stopPropagation() { this.stopped = true; },
      ...event
    };
    for (const callback of this.listeners[type] || []) callback(payload);
    return payload;
  }
  find(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      if (child && typeof child.find === "function") {
        const found = child.find(predicate);
        if (found) return found;
      }
    }
    return null;
  }
}

function setup(overrides = {}) {
  const calls = [];
  let viewState = {
    tool: "select",
    selectedBlockIds: [],
    connectStartBlockId: null,
    ...overrides.viewState
  };
  const documentRef = { createElement: tag => new FakeElement(tag) };
  const record = name => payload => calls.push({ name, payload });
  const view = createBlockView({
    documentRef,
    palette: ["#111111", "#222222"],
    getViewState: () => viewState,
    applyStyle: (block, element) => calls.push({ name: "applyStyle", payload: { style: block, element } }),
    onTextInput: record("text"),
    onColorSelect: record("color"),
    onSelect: record("select"),
    onToggleSelect: record("toggle"),
    onClearConnection: record("clearConnection"),
    onPanStart: record("pan"),
    onConnectBlock: record("connectBlock"),
    onConnectPort: record("connectPort"),
    onOpenChild: record("openChild"),
    onOpenTextImporter: record("importText"),
    onDuplicate: record("duplicate"),
    onDelete: record("delete"),
    onDragStart: record("drag"),
    onResizeStart: record("resize")
  });
  return { view, calls, setViewState: next => { viewState = next; } };
}

const block = {
  id: "b-1", x: 12, y: 34, w: 200, h: 90, text: "Текст", color: "#123456"
};
const styleSnapshot = { background: "#123456", color: "#F0F3FF", fontFamily: "Fira Code", fontSize: 18, fontWeight: 500, textAlign: "left", verticalAlign: "center", lineHeight: 1.4, borderColor: "#2C3036", borderWidth: 1, padding: 12 };

test("creates the legacy block DOM structure and preserves hooks", () => {
  const { view, calls } = setup({ viewState: { selectedBlockIds: ["b-1"], connectStartBlockId: "b-1" } });
  const element = view.createElement(block, styleSnapshot);
  assert.equal(element.id, "block-b-1");
  assert.equal(element.className, "block-card block-card--selected block-card--pending");
  assert.equal(element.style.left, "12px");
  assert.equal(element.style.top, "34px");
  assert.equal(element.children[0].className, "block-card__handle");
  const ports = element.children.filter(child => child.className === "block-card__port");
  assert.deepEqual(ports.map(port => port.dataset.side), ["top", "right", "bottom", "left"]);
  const text = element.find(child => child.className === "block-card__text");
  assert.equal(text.contentEditable, "true");
  assert.equal(text.spellcheck, false);
  assert.equal(text.textContent, "Текст");
  assert.equal(element.find(child => child.className === "block-card__resize-handle").attributes["aria-label"], "Изменить размер блока");
  assert.equal(calls.filter(call => call.name === "applyStyle").length, 1);
});

test("emits text, color, port, toolbar and nested-scheme callbacks", () => {
  const { view, calls, setViewState } = setup();
  const element = view.createElement({ ...block, childSchema: { blocks: [{}, {}] } }, styleSnapshot);
  const text = element.find(child => child.className === "block-card__text");
  text.innerText = "Изменённый текст";
  text.dispatch("input");
  assert.deepEqual(calls.find(call => call.name === "text").payload, { blockId: "b-1", text: "Изменённый текст" });
  text.dispatch("focus");
  assert.deepEqual(calls.find(call => call.name === "select").payload, { blockId: "b-1" });
  assert.equal(calls.filter(call => call.name === "clearConnection").length, 0);

  setViewState({ tool: "connect", selectedBlockIds: [], connectStartBlockId: null });
  const rightPort = element.children.find(child => child.dataset.side === "right");
  rightPort.dispatch("pointerdown");
  const portClick = rightPort.dispatch("click");
  assert.equal(portClick.stopped, true);
  assert.deepEqual(calls.find(call => call.name === "connectPort").payload, { blockId: "b-1", side: "right" });
  element.dispatch("click");
  assert.deepEqual(calls.find(call => call.name === "connectBlock").payload, { blockId: "b-1" });

  const swatch = element.find(child => child.className === "block-card__swatch");
  swatch.dispatch("click");
  assert.deepEqual(calls.find(call => call.name === "color").payload, { blockId: "b-1", color: "#111111" });
  element.find(child => child.title === "Разложить текст на вложенные блоки").dispatch("click");
  assert.deepEqual(calls.find(call => call.name === "importText").payload, { blockId: "b-1" });
  element.find(child => child.textContent === "ОТКРЫТЬ ↗").dispatch("click");
  element.find(child => child.title === "Открыть вложенную схему").dispatch("click");
  assert.deepEqual(calls.filter(call => call.name === "openChild").length, 2);
  element.find(child => child.title === "Дублировать").dispatch("click");
  element.find(child => child.title === "Удалить").dispatch("click");
  assert.equal(calls.find(call => call.name === "duplicate").payload.blockId, "b-1");
  assert.equal(calls.find(call => call.name === "delete").payload.blockId, "b-1");
});

test("routes select, pan, drag and resize interactions through callbacks", () => {
  const { view, calls, setViewState } = setup();
  const element = view.createElement(block);
  const event = { ctrlKey: true };
  const pointer = element.dispatch("pointerdown", event);
  assert.equal(pointer.stopped, true);
  assert.deepEqual(calls.find(call => call.name === "toggle").payload, { blockId: "b-1" });
  assert.equal(calls.filter(call => call.name === "clearConnection").length, 1);

  setViewState({ tool: "pan", selectedBlockIds: [], connectStartBlockId: null });
  element.dispatch("pointerdown", {});
  assert.equal(calls.filter(call => call.name === "pan").length, 1);
  element.children[0].dispatch("pointerdown", {});
  assert.equal(calls.filter(call => call.name === "pan").length, 2);

  setViewState({ tool: "select", selectedBlockIds: [], connectStartBlockId: null });
  element.children[0].dispatch("pointerdown", {});
  assert.equal(calls.filter(call => call.name === "drag").length, 1);
  const resizeEvent = { pointerId: 17 };
  element.find(child => child.className === "block-card__resize-handle").dispatch("pointerdown", resizeEvent);
  const resizeCall = calls.find(call => call.name === "resize");
  assert.equal(resizeCall.payload.event.pointerId, 17);
  assert.equal(resizeCall.payload.blockId, "b-1");
});

test("uses fresh selection state after the view has been created", () => {
  const { view, calls, setViewState } = setup();
  const element = view.createElement(block);
  setViewState({ tool: "select", selectedBlockIds: ["b-1"], connectStartBlockId: null });
  element.dispatch("pointerdown", {});
  assert.equal(calls.filter(call => call.name === "select").length, 0);
  assert.equal(calls.filter(call => call.name === "clearConnection").length, 1);
  setViewState({ tool: "select", selectedBlockIds: [], connectStartBlockId: null });
  element.dispatch("pointerdown", {});
  assert.equal(calls.filter(call => call.name === "select").length, 1);
});

test("keeps resized dimensions and nested metadata in the view", () => {
  const { view } = setup();
  const element = view.createElement({
    ...block, isResized: true, w: 40, h: 20,
    childSchema: { blocks: [{}, {}, {}] }
  });
  assert.equal(element.className.includes("block-card--resized"), true);
  assert.equal(element.style.width, "70px");
  assert.equal(element.style.height, "44px");
  assert.equal(element.find(child => child.className === "block-card__text").style.maxWidth, "100%");
  assert.equal(element.find(child => child.className === "block-card__submeta").children[0].textContent, "РАЗДЕЛ · 3 БЛОК(ОВ)");
});
