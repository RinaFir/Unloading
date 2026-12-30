import test from "node:test";
import assert from "node:assert/strict";
import { applyBlockStyleToElement } from "./block-style-view.mjs";

function createElement(textElement = null) {
  return {
    style: {},
    querySelector(selector) {
      assert.equal(selector, ".block-card__text");
      return textElement;
    }
  };
}

const style = {
  background: "#123456",
  color: "#abcdef",
  fontFamily: "Fira Code",
  fontSize: 22,
  fontWeight: 600,
  textAlign: "right",
  verticalAlign: "bottom",
  lineHeight: 1.6,
  borderColor: "#010203",
  borderWidth: 3
};

test("applies normalized block and text styles to the existing DOM hooks", () => {
  const text = { style: {} };
  const element = createElement(text);
  applyBlockStyleToElement(style, element);
  assert.equal(element.style.background, "#123456");
  assert.equal(element.style.border, "3px solid #010203");
  assert.deepEqual(text.style, {
    color: "#abcdef",
    fontFamily: "Fira Code",
    fontSize: "22px",
    fontWeight: 600,
    textAlign: "right",
    lineHeight: 1.6,
    padding: "12px",
    justifyContent: "flex-end"
  });
});

test("supports center and top vertical alignment and a missing text node", () => {
  const center = createElement({ style: {} });
  applyBlockStyleToElement({ ...style, verticalAlign: "center" }, center);
  assert.equal(center.querySelector(".block-card__text").style.justifyContent, "center");

  const top = createElement({ style: { } });
  applyBlockStyleToElement({ ...style, verticalAlign: "top" }, top);
  assert.equal(top.querySelector(".block-card__text").style.justifyContent, "flex-start");

  const empty = createElement();
  assert.doesNotThrow(() => applyBlockStyleToElement(style, empty));
  assert.equal(empty.style.background, "#123456");
});
