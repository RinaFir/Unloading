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

const defaults = {
  background: "#111111",
  color: "#F0F3FF",
  fontFamily: "Fira Code",
  fontSize: 18,
  fontWeight: 500,
  textAlign: "left",
  verticalAlign: "center",
  lineHeight: 1.4,
  borderColor: "#2C3036",
  borderWidth: 1,
  padding: 12
};

test("applies block and text styles to the existing DOM hooks", () => {
  const text = { style: {} };
  const element = createElement(text);
  const block = {
    color: "#123456",
    style: {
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
    }
  };

  applyBlockStyleToElement(block, element, defaults);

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

test("applies center and top vertical alignment without requiring a text node", () => {
  const centerElement = createElement({ style: {} });
  applyBlockStyleToElement({ style: { verticalAlign: "center" } }, centerElement, defaults);
  assert.equal(centerElement.querySelector(".block-card__text").style.justifyContent, "center");

  const topElement = createElement({ style: { verticalAlign: "top" } });
  applyBlockStyleToElement({ style: { verticalAlign: "top" } }, topElement, defaults);
  assert.equal(topElement.querySelector(".block-card__text").style.justifyContent, "flex-start");

  const emptyElement = createElement();
  assert.doesNotThrow(() => applyBlockStyleToElement({}, emptyElement, defaults));
  assert.equal(emptyElement.style.background, defaults.background);
});
