import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNavigationProjection, findNavigationMatches, getNavigationSchemaPath, resetNavigationFilters
} from "./navigation.mjs";

function fixture() {
  return {
    schemas: [
      { id: "root", name: "Система", parentNodeId: null },
      { id: "child", name: "Подсистема", parentNodeId: "group" }
    ],
    nodes: [
      { id: "group", schemaId: "root", parentId: null, type: "container", content: "Подсистема", attributes: { status: "active" }, provenance: { kind: "manual" }, branchIds: [], layerIds: ["structure"] },
      { id: "outside", schemaId: "root", parentId: null, type: "source", content: "Внешний источник", attributes: { status: "active" }, provenance: { kind: "imported" }, branchIds: [], layerIds: ["structure"] },
      { id: "other", schemaId: "root", parentId: null, type: "note", content: "Посторонняя заметка", attributes: { status: "draft" }, provenance: { kind: "manual" }, branchIds: [], layerIds: ["structure"] },
      { id: "risk", schemaId: "root", parentId: "group", type: "task", content: "Проверить риск", attributes: { status: "blocked", owner: "Аналитик" }, provenance: { kind: "imported" }, branchIds: [], layerIds: ["risk"] },
      { id: "renderer", schemaId: "root", parentId: "group", type: "code", content: "Renderer", attributes: { status: "active" }, provenance: { kind: "manual" }, branchIds: [], layerIds: ["structure"] },
      { id: "nested", schemaId: "child", parentId: "group", type: "note", content: "Вложенная деталь", attributes: { status: "active" }, provenance: { kind: "manual" }, branchIds: [], layerIds: ["structure"] },
      { id: "nested-peer", schemaId: "child", parentId: "group", type: "note", content: "Связанная деталь", attributes: { status: "active" }, provenance: { kind: "manual" }, branchIds: [], layerIds: ["structure"] }
    ],
    relationships: [
      { id: "r-external", schemaId: "root", fromId: "risk", toId: "outside", type: "depends", provenance: { kind: "imported" } },
      { id: "r-parent", schemaId: "root", fromId: "renderer", toId: "group", type: "contains", provenance: { kind: "manual" } },
      { id: "r-inner", schemaId: "root", fromId: "risk", toId: "renderer", type: "related", provenance: { kind: "manual" } },
      { id: "r-root", schemaId: "root", fromId: "group", toId: "outside", type: "related", provenance: { kind: "manual" } },
      { id: "r-nested", schemaId: "child", fromId: "nested", toId: "nested-peer", type: "related", provenance: { kind: "manual" } }
    ]
  };
}

test("schema breadcrumbs follow nested containers without changing the model", () => {
  const model = fixture();
  const before = JSON.stringify(model);
  assert.deepEqual(getNavigationSchemaPath(model, "child").map(item => item.schemaId), ["root", "child"]);
  const result = buildNavigationProjection(model, { schemaId: "child" });
  assert.deepEqual(result.breadcrumbs.map(item => item.name), ["Система", "Подсистема"]);
  assert.equal(result.nodes.length, 2);
  assert.equal(JSON.stringify(model), before);
});

test("collapsing a branch hides descendants and counts external relationships", () => {
  const model = fixture();
  const beforeCount = model.nodes.length;
  const result = buildNavigationProjection(model, { schemaId: "root", collapsedNodeIds: ["group"] });
  const group = result.nodes.find(node => node.id === "group");
  assert.equal(group.collapsed.hiddenDescendantCount, 4);
  assert.equal(group.collapsed.externalRelationshipCount, 2);
  assert.deepEqual(group.collapsed.externalRelationshipIds.sort(), ["r-external", "r-parent"]);
  assert.equal(result.nodes.some(node => node.id === "risk" || node.id === "renderer"), false);
  assert.equal(model.nodes.length, beforeCount);
  assert.equal(result.overview.hiddenByCollapseCount, 4);
});

test("layer filters retain ancestors as context and expose resettable filter state", () => {
  const model = fixture();
  const result = buildNavigationProjection(model, { schemaId: "root", filters: { layerIds: ["risk"] } });
  assert.deepEqual(result.nodes.map(node => node.id), ["group", "risk"]);
  assert.equal(result.nodes[0].contextOnly, true);
  assert.equal(result.nodes[1].contextOnly, false);
  assert.equal(result.hasActiveFilters, true);
  assert.deepEqual(result.activeFilters.layerIds, ["risk"]);
  assert.deepEqual(resetNavigationFilters(), {
    layerIds: [], branchIds: [], nodeTypes: [], provenanceKinds: [], statuses: [],
    relationshipTypes: [], relationshipProvenanceKinds: [], query: ""
  });
});

test("type, provenance and status filters combine without deleting source nodes", () => {
  const model = fixture();
  const result = buildNavigationProjection(model, {
    schemaId: "root",
    filters: { nodeTypes: ["task"], provenanceKinds: ["imported"], statuses: ["blocked"] }
  });
  assert.deepEqual(result.nodes.map(node => node.id), ["group", "risk"]);
  assert.equal(model.nodes.length, 7);
});

test("search returns a path to the object and its relationship neighborhood", () => {
  const model = fixture();
  const [match] = findNavigationMatches(model, "Вложенная деталь");
  assert.equal(match.nodeId, "nested");
  assert.deepEqual(match.schemaPath.map(item => item.schemaId), ["root", "child"]);
  assert.deepEqual(match.nodePath.map(item => item.id), ["group", "nested"]);
  assert.deepEqual(match.relatedNodeIds, ["nested-peer"]);
  const projection = buildNavigationProjection(model, { schemaId: "root", filters: { query: "Вложенная деталь" } });
  assert.deepEqual(projection.nodes.map(node => node.id), ["group", "nested"]);
});

test("local focus dims unrelated nodes but keeps the whole filtered projection", () => {
  const model = fixture();
  const result = buildNavigationProjection(model, { schemaId: "root", focusNodeId: "risk" });
  assert.deepEqual(result.focus.relatedNodeIds.sort(), ["outside", "renderer"]);
  assert.equal(result.nodes.length, 7);
  assert.deepEqual(result.focus.dimmedNodeIds.sort(), ["group", "nested", "nested-peer", "other"]);
  assert.equal(result.nodes.find(node => node.id === "other").dimmed, true);
});

test("relationship filters affect visible links and collapsed external counters", () => {
  const model = fixture();
  const result = buildNavigationProjection(model, {
    schemaId: "root",
    collapsedNodeIds: ["group"],
    filters: { relationshipTypes: ["depends"] }
  });
  assert.deepEqual(result.relationships, []);
  assert.equal(result.nodes.find(node => node.id === "group").collapsed.externalRelationshipCount, 1);
});

test("unknown focus and collapsed nodes are rejected", () => {
  const model = fixture();
  assert.throws(() => buildNavigationProjection(model, { focusNodeId: "missing" }), /вне текущей области/);
  assert.throws(() => buildNavigationProjection(model, { collapsedNodeIds: ["missing"] }), /вне текущей области/);
});

test("large model search keeps a complete path to a deeply nested object", () => {
  const nodes = Array.from({ length: 500 }, (_, index) => ({
    id: "node-" + index,
    schemaId: "root",
    parentId: index === 0 ? null : "node-" + (index - 1),
    type: index === 499 ? "note" : "container",
    content: index === 499 ? "Целевой компонент" : "Уровень " + index,
    attributes: {},
    provenance: { kind: "manual" },
    branchIds: [],
    layerIds: []
  }));
  const model = {
    schemas: [{ id: "root", name: "Большая система", parentNodeId: null }],
    nodes,
    relationships: []
  };
  const [match] = findNavigationMatches(model, "Целевой компонент");
  assert.equal(match.nodeId, "node-499");
  assert.equal(match.nodePath.length, 500);
  const projection = buildNavigationProjection(model, { focusNodeId: "node-499" });
  assert.equal(projection.nodes.length, 500);
  assert.equal(projection.focus.dimmedNodeIds.length, 499);
});

test("selecting a child branch includes inherited base members and excludes sibling alternatives", () => {
  const model = fixture();
  model.branches = [
    { id: "base", name: "Общее" },
    { id: "option-a", name: "Вариант A", baseBranchId: "base" },
    { id: "option-b", name: "Вариант B", baseBranchId: "base" }
  ];
  model.nodes.find(node => node.id === "group").branchIds = ["base"];
  model.nodes.find(node => node.id === "risk").branchIds = ["option-a"];
  model.nodes.find(node => node.id === "renderer").branchIds = ["option-b"];
  const result = buildNavigationProjection(model, { schemaId: "root", filters: { branchIds: ["option-a"] } });
  assert.deepEqual(result.nodes.map(node => node.id).sort(), ["group", "nested", "nested-peer", "other", "outside", "risk"]);
  assert.deepEqual(result.activeFilters.branchIds, ["option-a"]);
});
