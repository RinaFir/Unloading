import test from "node:test";
import assert from "node:assert/strict";
import {
  addNode, addRelationship, createBranch, createLayer, deserializeModel, fromLegacyScheme,
  getSchemaPath, projectBranch, projectGraph, projectLayers, projectTree, serializeModel, setNodeMembership, toLegacyScheme, validateModel
} from "./model.mjs";

const legacy = {
  id: "schema-root",
  name: "Система",
  strokes: [{ id: "stroke-1", points: [{ x: 1, y: 2 }] }],
  blocks: [
    { id: "n-root", x: 30, y: 40, w: 240, h: 130, text: "Контроллер", color: "#123456", style: { fontSize: 17 }, customFlag: "keep-me", childSchema: {
      id: "schema-child", name: "Подсистема", strokes: [],
      blocks: [{ id: "n-child", x: 12, y: 18, w: 200, h: 100, text: "Функция", color: "#abcdef" }],
      connections: []
    }},
    { id: "n-other", x: 400, y: 50, w: 220, h: 120, text: "Хранилище", color: "#eeeeee" }
  ],
  connections: [
    { id: "r-1", fromId: "n-root", toId: "n-other", type: "two", label: "обменивается", style: { dashed: true } }
  ]
};

test("legacy adapter preserves IDs, nested structure, content and presentation", () => {
  const model = fromLegacyScheme(legacy);
  assert.equal(validateModel(model).valid, true);
  const restored = toLegacyScheme(model);
  assert.equal(restored.id, "schema-root");
  assert.equal(restored.blocks[0].id, "n-root");
  assert.equal(restored.blocks[0].childSchema.blocks[0].id, "n-child");
  assert.equal(restored.blocks[0].childSchema.blocks[0].text, "Функция");
  assert.equal(restored.blocks[0].customFlag, "keep-me");
  assert.deepEqual(restored.blocks[0].style, { fontSize: 17 });
  assert.equal(restored.connections[0].id, "r-1");
  assert.equal(restored.connections[0].type, "two");
  assert.deepEqual(restored.connections[0].style, { dashed: true });
  assert.deepEqual(restored.strokes, legacy.strokes);
});

test("graph and tree are projections of the same canonical nodes", () => {
  const model = fromLegacyScheme(legacy);
  const graph = projectGraph(model, "schema-root");
  const tree = projectTree(model, "schema-root");
  assert.deepEqual(graph.nodes.map(node => node.id), ["n-root", "n-other"]);
  assert.equal(tree[0].id, graph.nodes[0].id);
  assert.equal(tree[0].children[0].id, "n-child");
  assert.equal(graph.relationships[0].fromId, tree[0].id);
});

test("moving a node in a view does not change semantic content or relationships", () => {
  const model = fromLegacyScheme(legacy);
  const before = projectTree(model, "schema-root");
  model.views.graph.schemas["schema-root"].placements["n-root"].x = 999;
  const after = projectTree(model, "schema-root");
  assert.deepEqual(after, before);
  assert.equal(projectGraph(model, "schema-root").nodes[0].placement.x, 999);
  assert.equal(model.relationships[0].id, "r-1");
});

test("serialization roundtrip keeps stable identity and provenance", () => {
  const model = fromLegacyScheme(legacy);
  model.nodes[0].provenance = { kind: "imported", sourcePath: "src/controller.js" };
  const restored = deserializeModel(serializeModel(model));
  assert.equal(restored.nodes[0].id, "n-root");
  assert.deepEqual(restored.nodes[0].provenance, { kind: "imported", sourcePath: "src/controller.js" });
  assert.deepEqual(projectTree(restored, "schema-root"), projectTree(model, "schema-root"));
});

test("new nodes and relations get stable IDs and reject broken references", () => {
  const model = fromLegacyScheme({ id: "s", name: "Test", blocks: [], connections: [] });
  const a = addNode(model, { id: "a", content: "A" });
  const b = addNode(model, { id: "b", content: "B" });
  const relation = addRelationship(model, { id: "ab", fromId: a.id, toId: b.id, type: "depends", label: "зависит от" });
  assert.equal(validateModel(model).valid, true);
  assert.equal(relation.id, "ab");
  model.relationships.push({ ...relation, id: "broken", toId: "missing" });
  const result = validateModel(model);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.message === "Конечный узел не найден"));
});

test("duplicate IDs are rejected before serialization", () => {
  assert.throws(
    () => fromLegacyScheme({ id: "s", name: "Test", blocks: [{ id: "same", text: "A" }, { id: "same", text: "B" }], connections: [] }),
    /не прошла проверку/
  );
});

test("branches keep shared nodes while isolating alternatives", () => {
  const model = fromLegacyScheme({ id: "s", name: "Test", blocks: [], connections: [] });
  createBranch(model, { id: "base", name: "Общее" });
  createBranch(model, { id: "a", name: "Вариант A", baseBranchId: "base" });
  createBranch(model, { id: "b", name: "Вариант B", baseBranchId: "base" });
  const shared = addNode(model, { id: "shared", content: "Общий компонент" });
  const onlyA = addNode(model, { id: "only-a", content: "Только A" });
  const onlyB = addNode(model, { id: "only-b", content: "Только B" });
  setNodeMembership(model, onlyA.id, { branchIds: ["a"] });
  setNodeMembership(model, onlyB.id, { branchIds: ["b"] });
  setNodeMembership(model, shared.id, { branchIds: ["a", "b"] });
  assert.deepEqual(projectBranch(model, "a").nodes.map(node => node.id).sort(), ["only-a", "shared"]);
  assert.deepEqual(projectBranch(model, "b").nodes.map(node => node.id).sort(), ["only-b", "shared"]);
  assert.equal(validateModel(model).valid, true);
});

test("layers filter projections without deleting or mutating model nodes", () => {
  const model = fromLegacyScheme({ id: "s", name: "Test", blocks: [], connections: [] });
  createLayer(model, { id: "structure", name: "Структура" });
  createLayer(model, { id: "risk", name: "Риски" });
  const always = addNode(model, { id: "always", content: "Общий узел" });
  const structure = addNode(model, { id: "structure-node", content: "Компонент" });
  const risk = addNode(model, { id: "risk-node", content: "Риск" });
  setNodeMembership(model, structure.id, { layerIds: ["structure"] });
  setNodeMembership(model, risk.id, { layerIds: ["risk"] });
  const before = model.nodes.length;
  assert.deepEqual(projectLayers(model, ["structure"]).nodes.map(node => node.id).sort(), ["always", "structure-node"]);
  assert.deepEqual(projectLayers(model, ["risk"]).nodes.map(node => node.id).sort(), ["always", "risk-node"]);
  assert.equal(model.nodes.length, before);
  assert.equal(model.nodes.some(node => node.id === risk.id), true);
  assert.equal(validateModel(model).valid, true);
});

test("semantic navigation returns the schema path without changing model identity", () => {
  const model = fromLegacyScheme(legacy);
  const beforeIds = model.nodes.map(node => node.id);
  const path = getSchemaPath(model, "schema-child");
  assert.deepEqual(path.map(item => item.schemaId), ["schema-root", "schema-child"]);
  assert.deepEqual(path.map(item => item.name), ["Система", "Подсистема"]);
  assert.deepEqual(model.nodes.map(node => node.id), beforeIds);
  assert.equal(projectGraph(model, "schema-child").nodes[0].id, "n-child");
  assert.equal(projectTree(model, "schema-root")[0].children[0].id, "n-child");
});
