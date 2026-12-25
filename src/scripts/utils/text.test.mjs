import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeTextMeta,
  encodeTextMeta,
  escapeDiffHtml,
  htmlEscape,
  sanitizeFilename,
  wrapMultiline,
  wrapText
} from "./text.mjs";

test("HTML escaping covers text and diff output", () => {
  const value = '&<>"';
  assert.equal(htmlEscape(value), "&amp;&lt;&gt;&quot;");
  assert.equal(escapeDiffHtml(value), "&amp;&lt;&gt;&quot;");
  assert.equal(htmlEscape(null), "");
});

test("text metadata encoding round-trips unicode and malformed input is preserved", () => {
  const value = "Схема & узел";
  assert.equal(decodeTextMeta(encodeTextMeta(value)), value);
  assert.equal(decodeTextMeta("%E0%A4%A"), "%E0%A4%A");
});

test("filename sanitizing removes unsupported characters and normalizes spaces", () => {
  assert.equal(sanitizeFilename("A / B?!"), "A_B");
  assert.equal(sanitizeFilename(""), "scheme");
});

test("canvas text wrapping respects measured width", () => {
  const context = { measureText: value => ({ width: value.length }) };
  assert.deepEqual(wrapText(context, "one two three", 7), ["one two", "three"]);
  assert.deepEqual(wrapMultiline(context, "one two\n\nthree", 7), ["one two", "", "three"]);
});
