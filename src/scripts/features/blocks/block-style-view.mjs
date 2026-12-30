import { normalizeBlockStyle } from "../../model/block-style-model.mjs";

export function applyBlockStyleToElement(block, element, defaultBlockStyle) {
  const style = normalizeBlockStyle(block, defaultBlockStyle);
  element.style.background = style.background;
  element.style.border = style.borderWidth + "px solid " + style.borderColor;

  const text = element.querySelector(".block-card__text");
  if (!text) return;

  text.style.color = style.color;
  text.style.fontFamily = style.fontFamily;
  text.style.fontSize = style.fontSize + "px";
  text.style.fontWeight = style.fontWeight;
  text.style.textAlign = style.textAlign;
  text.style.lineHeight = style.lineHeight;
  text.style.padding = "12px";
  text.style.justifyContent = style.verticalAlign === "center"
    ? "center"
    : style.verticalAlign === "bottom" ? "flex-end" : "flex-start";
}
