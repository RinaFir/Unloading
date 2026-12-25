import test from "node:test";
import assert from "node:assert/strict";
import { decodeTextMeta } from "../../utils/text.mjs";
import { createLegacyScheme } from "../../model/legacy-scheme.mjs";
import { createStructuredTextParser } from "./structured-text-parser.mjs";

function makeParser() {
  let nextId = 0;
  const createId = () => "generated-" + (++nextId);
  return createStructuredTextParser({
    createScheme: name => createLegacyScheme(name, createId),
    createId,
    decodeMeta: decodeTextMeta,
    palette: ["#111111", "#222222", "#333333"],
    defaultBlockStyle: { background: "#111111", color: "#F0F3FF", padding: 12 }
  });
}

test("structured text parser restores stable IDs, nested containers, and relations", () => {
  const parse = makeParser();
  const source = [
    "[[СХЕМА:Root%20Name|id=root]]",
    "",
    "<!--ploskost:block id=note-a-->",
    "Alpha",
    "",
    "[[БЛОК:Section|id=container-a|kind=container|childId=child-a|childName=Child]]",
    "<!--ploskost:block id=note-b-->",
    "Beta",
    "[[/БЛОК]]",
    "[[СВЯЗЬ:note-a->container-a|id=rel-a|type=two|from=right|to=left]]"
  ].join("\n");
  const result = parse(source);
  assert.deepEqual(result.errors, []);
  assert.equal(result.scheme.id, "root");
  assert.equal(result.scheme.name, "Root Name");
  assert.equal(result.scheme.blocks[0].id, "note-a");
  assert.equal(result.scheme.blocks[0].text, "Alpha");
  assert.equal(result.scheme.blocks[1].id, "container-a");
  assert.equal(result.scheme.blocks[1].childSchema.id, "child-a");
  assert.equal(result.scheme.blocks[1].childSchema.blocks[0].id, "note-b");
  assert.equal(result.scheme.blocks[1].childSchema.blocks[0].text, "Beta");
  assert.equal(result.scheme.connections[0].id, "rel-a");
  assert.deepEqual(result.stats, { n: 3, d: 2 });
});

test("structured text parser reports invalid relation endpoints and removes the relation", () => {
  const parse = makeParser();
  const result = parse([
    "[[СХЕМА:Root|id=root]]",
    "<!--ploskost:block id=note-a-->",
    "Alpha",
    "[[СВЯЗЬ:missing->note-a|id=bad-link]]"
  ].join("\n"));
  assert.equal(result.scheme.connections.length, 0);
  assert.ok(result.errors.some(error => error.includes("отсутствующий блок")));
});

test("structured text parser reports duplicate note anchors", () => {
  const parse = makeParser();
  const result = parse([
    "[[СХЕМА:Root|id=root]]",
    "<!--ploskost:block id=duplicate-->",
    "First",
    "<!--ploskost:block id=duplicate-->",
    "Second"
  ].join("\n"));
  assert.ok(result.errors.some(error => error.includes("Повторяется ID якоря заметки")));
  assert.equal(result.scheme.blocks.length, 2);
  assert.notEqual(result.scheme.blocks[0].id, result.scheme.blocks[1].id);
});
