import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const editorUrl = new URL("../editor_v12.mjs", import.meta.url);
const htmlUrl = new URL("../ploskost_editor_v12.html", import.meta.url);

test("v12 page loads the dedicated editor module", async () => {
  const html = await readFile(htmlUrl, "utf8");
  assert.match(html, /<script type="module" src="\.\/editor_v12\.mjs"><\/script>/);
  assert.doesNotMatch(html, /<script type="module">/);
});

test("v12 editor wires both views to the canonical model and shared operations", async () => {
  const source = await readFile(editorUrl, "utf8");
  for (const symbol of [
    "projectGraph", "projectTree", "createNodes", "updateNodes",
    "moveNodesInHierarchy", "moveNodesOnCanvas", "connectNodes",
    "archiveNodes", "deleteNodes", "createOperationHistory"
  ]) {
    assert.ok(source.includes(symbol), "missing editor integration: " + symbol);
  }
  assert.match(source, /function renderGraph\(/);
  assert.match(source, /function renderTree\(/);
  assert.match(source, /function renderInspector\(/);
  assert.match(source, /function undo\(/);
  assert.match(source, /function redo\(/);
});

test("canvas and hierarchy edits call separate model operations", async () => {
  const source = await readFile(editorUrl, "utf8");
  assert.match(source, /moveNodesOnCanvas\(model,schemaId,placements\)/);
  assert.match(source, /moveNodesInHierarchy\(model,ids,parent\|\|null\)/);
  assert.match(source, /Перемещение в иерархии не меняет размещение на холсте/);
});
