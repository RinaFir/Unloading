import test from "node:test";
import assert from "node:assert/strict";
import { createLegacyScheme } from "../../model/legacy-scheme.mjs";
import { clamp } from "../../utils/math.mjs";
import { createImportParsers } from "./import-parsers.mjs";

function makeParsers() {
  let nextId = 0;
  const createId = () => "generated-" + (++nextId);
  return createImportParsers({
    createScheme: name => createLegacyScheme(name, createId),
    createId,
    clamp,
    palette: ["#111111", "#222222", "#333333"],
    defaultBlockStyle: { background: "#111111", color: "#F0F3FF", padding: 12 }
  });
}

test("marked text parser creates notes and nested containers", () => {
  const { parseMarkedText } = makeParsers();
  const result = parseMarkedText("Alpha\n\n[[БЛОК:Section]]\nBeta\n[[/БЛОК]]\n\nGamma", "Root");
  assert.deepEqual(result.errors, []);
  assert.equal(result.scheme.name, "Root");
  assert.equal(result.scheme.blocks.length, 3);
  assert.equal(result.scheme.blocks[0].text, "Alpha");
  assert.equal(result.scheme.blocks[1].kind, "container");
  assert.equal(result.scheme.blocks[1].childSchema.blocks[0].text, "Beta");
  assert.equal(result.scheme.blocks[2].text, "Gamma");
  assert.deepEqual(result.stats, { count: 4, depth: 2 });
});

test("marked text parser reports unmatched closing and unclosed blocks", () => {
  const { parseMarkedText } = makeParsers();
  const unmatched = parseMarkedText("[[/БЛОК]]\nAlpha");
  assert.ok(unmatched.errors.some(error => error.includes("Закрывающая метка без открытого блока")));
  const unclosed = parseMarkedText("[[БЛОК:Open]]\nAlpha");
  assert.ok(unclosed.errors.some(error => error.includes("Не закрыты блоки: Open")));
});

test("JSON parser accepts workspace/scheme wrappers and converts plain objects", () => {
  const { parseJSONImport } = makeParsers();
  const wrapped = parseJSONImport(JSON.stringify({
    type: "whiteboard-scheme",
    scheme: { id: "saved", name: "Saved", blocks: [], connections: [], strokes: [] }
  }));
  assert.equal(wrapped[0].id, "saved");
  const converted = parseJSONImport(JSON.stringify({ alpha: 1, nested: { beta: "two" } }));
  assert.equal(converted.length, 1);
  assert.equal(converted[0].blocks.length, 2);
  assert.equal(converted[0].blocks[1].kind, "container");
  assert.equal(converted[0].blocks[1].childSchema.blocks[0].text, "beta: two");
});

test("JSON parser rejects primitive input and invalid scheme wrappers", () => {
  const { parseJSONImport } = makeParsers();
  assert.throws(() => parseJSONImport("42"), /JSON-объект или массив/);
  assert.throws(() => parseJSONImport(JSON.stringify({ type: "whiteboard-scheme", scheme: { blocks: null } })), /не содержит массив blocks/);
});
