import test from "node:test";
import assert from "node:assert/strict";
import {
  addRelationship, createCanonicalModel, projectGraph, projectTree, validateModel
} from "./model.mjs";
import {
  archiveNodes, connectNodes, createNodes, createOperationHistory, deleteNodes,
  moveNodesInHierarchy, moveNodesOnCanvas, moveNodesToNewSchema, updateNodes, updateRelationship
} from "./operations.mjs";

function fixture() {
  let sequence = 0;
  const idFactory = prefix => prefix + "-" + (++sequence);
  const model = createCanonicalModel("Редактор", { idFactory });
  const history = createOperationHistory(model);
  return { model, history, idFactory, schemaId: model.schemas[0].id };
}

test("batch creation keeps one identity in graph and tree projections", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const nodes = history.execute("Создать группу", () => createNodes(model, [
    { type: "container", content: "Подсистема" },
    { type: "note", content: "Компонент A" },
    { type: "note", content: "Компонент B" }
  ], {
    schemaId,
    idFactory,
    positions: [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 300 }]
  }));

  const graphIds = projectGraph(model, schemaId).nodes.map(node => node.id).sort();
  const treeIds = projectTree(model, schemaId).map(node => node.id).sort();
  assert.deepEqual(graphIds, nodes.map(node => node.id).sort());
  assert.deepEqual(treeIds, graphIds);
  assert.equal(validateModel(model).valid, true);
  assert.equal(history.canUndo, true);
});

test("hierarchy move changes parent but not canvas placement", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [parent, child] = createNodes(model, [
    { type: "container", content: "Контейнер" },
    { type: "note", content: "Деталь" }
  ], { schemaId, idFactory, positions: [{ x: 20, y: 30 }, { x: 250, y: 90 }] });
  const beforePlacement = structuredClone(model.views.graph.schemas[schemaId].placements[child.id]);

  history.execute("Вложить", () => moveNodesInHierarchy(model, [child.id], parent.id));

  assert.equal(model.nodes.find(node => node.id === child.id).parentId, parent.id);
  assert.deepEqual(model.views.graph.schemas[schemaId].placements[child.id], beforePlacement);
  assert.equal(projectTree(model, schemaId)[0].children[0].id, child.id);
  assert.equal(validateModel(model).valid, true);
});


test("group hierarchy moves preserve parent-child relationships inside the selection", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [destination, parent, child, leaf] = createNodes(model, [
    { type: "container", content: "Назначение" },
    { type: "container", content: "Родитель" },
    { type: "container", content: "Потомок" },
    { content: "Лист" }
  ], { schemaId, idFactory });
  history.execute("Собрать вложенность", () => {
    moveNodesInHierarchy(model, [child.id], parent.id);
    moveNodesInHierarchy(model, [leaf.id], child.id);
  });

  history.execute("Переместить группу", () => moveNodesInHierarchy(model, [parent.id, child.id], destination.id));
  assert.equal(model.nodes.find(node => node.id === parent.id).parentId, destination.id);
  assert.equal(model.nodes.find(node => node.id === child.id).parentId, parent.id);
  assert.equal(model.nodes.find(node => node.id === leaf.id).parentId, child.id);
  assert.equal(validateModel(model).valid, true);
});

test("canvas movement changes only presentation, not hierarchy or content", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [node] = createNodes(model, [{ content: "Смысл не меняется" }], {
    schemaId, idFactory, positions: [{ x: 10, y: 15 }]
  });
  const beforeTree = projectTree(model, schemaId);

  history.execute("Переместить на холсте", () => moveNodesOnCanvas(model, schemaId, [
    { id: node.id, x: 900, y: 700 }
  ]));

  assert.deepEqual(projectTree(model, schemaId), beforeTree);
  assert.equal(projectGraph(model, schemaId).nodes[0].placement.x, 900);
  assert.equal(validateModel(model).valid, true);
});

test("batch linking and relationship editing preserve stable endpoints", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const nodes = createNodes(model, [
    { content: "Источник" }, { content: "Зависимость A" }, { content: "Зависимость B" }
  ], { schemaId, idFactory });
  const relations = history.execute("Связать", () => connectNodes(
    model, nodes.map(node => node.id), { type: "depends", direction: "directed" }, { idFactory }
  ));

  assert.equal(relations.length, 2);
  assert.ok(relations.every(relation => relation.fromId === nodes[0].id));
  history.execute("Переименовать тип связи", () => updateRelationship(model, relations[0].id, {
    type: "implements", label: "реализует", direction: "bidirectional"
  }));
  const changed = model.relationships.find(item => item.id === relations[0].id);
  assert.equal(changed.type, "implements");
  assert.equal(changed.label, "реализует");
  assert.equal(changed.direction, "bidirectional");
  assert.equal(validateModel(model).valid, true);
});

test("bulk property updates and archive state are reversible", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const nodes = createNodes(model, [{ content: "A" }, { content: "B" }], { schemaId, idFactory });
  history.execute("Изменить группу", () => updateNodes(model, nodes.map(node => node.id), {
    attributes: { priority: "high" },
    provenance: { kind: "manual", note: "Проверено человеком" }
  }));
  history.execute("В архив", () => archiveNodes(model, nodes.map(node => node.id), true));

  assert.ok(model.nodes.every(node => node.attributes.archived === true));
  assert.ok(model.nodes.every(node => node.attributes.priority === "high"));
  assert.equal(history.undo(), "В архив");
  assert.ok(model.nodes.every(node => !node.attributes.archived));
  assert.equal(history.redo(), "В архив");
  assert.ok(model.nodes.every(node => node.attributes.archived === true));
});

test("delete cascades through descendants, relationships and nested schemas; undo restores IDs", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [container, sibling] = createNodes(model, [
    { type: "container", content: "Удаляемый контейнер" },
    { content: "Остаётся" }
  ], { schemaId, idFactory });
  const childSchemaId = idFactory("schema");
  model.schemas.push({ id: childSchemaId, name: "Внутренности", parentNodeId: container.id });
  model.views.graph.schemas[childSchemaId] = { placements: {}, relationshipStyles: {}, strokes: [] };
  const [nested] = createNodes(model, [{ content: "Вложенный узел" }], {
    schemaId: childSchemaId, idFactory, positions: [{ x: 30, y: 40 }]
  });
  const nestedPeer = createNodes(model, [{ content: "Вложенная связь" }], { schemaId: childSchemaId, idFactory })[0];
  const nestedRelation = addRelationship(model, {
    schemaId: childSchemaId, fromId: nested.id, toId: nestedPeer.id, type: "reference"
  }, { idFactory });
  assert.equal(validateModel(model).valid, true);

  history.execute("Удалить контейнер", () => deleteNodes(model, [container.id]));
  assert.equal(model.nodes.some(node => node.id === container.id || node.id === nested.id || node.id === nestedPeer.id), false);
  assert.equal(model.schemas.some(schema => schema.id === childSchemaId), false);
  assert.equal(model.relationships.some(item => item.id === nestedRelation.id), false);
  assert.ok(model.nodes.some(node => node.id === sibling.id));

  assert.equal(history.undo(), "Удалить контейнер");
  assert.ok(model.nodes.some(node => node.id === container.id));
  assert.ok(model.nodes.some(node => node.id === nested.id));
  assert.ok(model.nodes.some(node => node.id === nestedPeer.id));
  assert.ok(model.relationships.some(item => item.id === nestedRelation.id));
  assert.equal(validateModel(model).valid, true);
  assert.equal(history.redo(), "Удалить контейнер");
  assert.equal(model.nodes.some(node => node.id === nested.id), false);
});

test("invalid hierarchy cycles roll back without adding a history entry", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [parent, child] = createNodes(model, [
    { type: "container", content: "Родитель" },
    { type: "container", content: "Потомок" }
  ], { schemaId, idFactory });
  history.execute("Вложить потомка", () => moveNodesInHierarchy(model, [child.id], parent.id));
  const before = JSON.stringify(model);
  const undoCount = history.undoCount;

  assert.throws(
    () => history.execute("Создать цикл", () => moveNodesInHierarchy(model, [parent.id], child.id)),
    /собственного потомка/
  );
  assert.equal(JSON.stringify(model), before);
  assert.equal(history.undoCount, undoCount);
});

test("undo and redo restore the same IDs and clear redo after a new edit", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const nodes = history.execute("Создать", () => createNodes(model, [{ content: "Стабильный ID" }], { schemaId, idFactory }));
  const id = nodes[0].id;
  assert.equal(history.undo(), "Создать");
  assert.equal(model.nodes.length, 0);
  assert.equal(history.redo(), "Создать");
  assert.equal(model.nodes[0].id, id);

  history.undo();
  history.execute("Новое действие", () => createNodes(model, [{ content: "Новый узел" }], { schemaId, idFactory }));
  assert.equal(history.canRedo, false);
});


test("links can connect nodes from nested levels using their nearest common schema", () => {
  const { model, idFactory, schemaId } = fixture();
  const [container, rootPeer] = createNodes(model, [
    { type: "container", content: "Контейнер" },
    { content: "Соседний корневой узел" }
  ], { schemaId, idFactory });
  const childSchemaId = idFactory("schema");
  model.schemas.push({ id: childSchemaId, name: "Вложенный уровень", parentNodeId: container.id });
  model.views.graph.schemas[childSchemaId] = { placements: {}, relationshipStyles: {}, strokes: [] };
  const [nested] = createNodes(model, [{ content: "Вложенный компонент" }], { schemaId: childSchemaId, idFactory });
  const [relation] = connectNodes(model, [rootPeer.id, nested.id], { type: "cross-level" }, { idFactory });
  assert.equal(relation.schemaId, schemaId);
  assert.equal(relation.fromId, rootPeer.id);
  assert.equal(relation.toId, nested.id);
  assert.equal(validateModel(model).valid, true);
  assert.throws(() => connectNodes(model, [rootPeer.id, "missing"], { type: "invalid" }), /Узел не найден/);
});


test("moving a selected group into a new schema keeps descendants and internal links together", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const [parent, child, outside] = createNodes(model, [
    { type: "container", content: "Выбранный блок" },
    { content: "Внутренний элемент" },
    { content: "Остаётся снаружи" }
  ], {
    schemaId, idFactory,
    positions: [
      { x: 100, y: 120, width: 260, height: 150 },
      { x: 150, y: 190, width: 220, height: 100 },
      { x: 700, y: 120, width: 220, height: 100 }
    ]
  });
  moveNodesInHierarchy(model, [child.id], parent.id);
  const internal = addRelationship(model, {
    schemaId, fromId: parent.id, toId: child.id, type: "contains"
  }, { idFactory });
  const crossing = addRelationship(model, {
    schemaId, fromId: child.id, toId: outside.id, type: "references"
  }, { idFactory });

  const result = history.execute("В новую схему", () => moveNodesToNewSchema(
    model, [parent.id], { name: "Выделенная часть", idFactory }
  ));

  assert.equal(result.schema.name, "Выделенная часть");
  assert.equal(result.movedNodeIds.includes(parent.id), true);
  assert.equal(result.movedNodeIds.includes(child.id), true);
  assert.equal(result.movedNodeIds.includes(outside.id), false);
  assert.equal(model.nodes.find(node => node.id === parent.id).schemaId, result.schema.id);
  assert.ok(model.views.graph.schemas[schemaId].placements[result.container.id],
    "the new container is placed on the original plane");
  assert.ok(model.views.graph.schemas[result.schema.id].placements[parent.id],
    "the moved group keeps its placement inside the new plane");
  assert.equal(model.nodes.find(node => node.id === parent.id).parentId, result.container.id);
  assert.equal(model.nodes.find(node => node.id === child.id).parentId, parent.id);
  assert.equal(model.relationships.find(item => item.id === internal.id).schemaId, result.schema.id);
  assert.equal(model.relationships.find(item => item.id === crossing.id).schemaId, schemaId);
  assert.equal(validateModel(model).valid, true);

  assert.equal(history.undo(), "В новую схему");
  assert.equal(model.nodes.find(node => node.id === parent.id).schemaId, schemaId);
  assert.equal(model.nodes.find(node => node.id === child.id).schemaId, schemaId);
  assert.equal(model.schemas.some(schema => schema.id === result.schema.id), false);
  assert.equal(validateModel(model).valid, true);
});

test("group editing updates shared fields atomically and undo restores each original value", () => {
  const { model, history, idFactory, schemaId } = fixture();
  const nodes = createNodes(model, [
    { content: "Первое имя", attributes: { description: "Описание A", keep: "A" } },
    { content: "Второе имя", attributes: { description: "Описание B", keep: "B" } }
  ], { schemaId, idFactory });

  history.execute("Групповое переименование и описание", () => updateNodes(model, nodes.map(node => node.id), {
    content: "Общее имя",
    attributes: { description: "Общее описание" }
  }));
  assert.ok(nodes.every(node => node.content === "Общее имя"));
  assert.ok(nodes.every(node => node.attributes.description === "Общее описание"));
  assert.deepEqual(nodes.map(node => node.attributes.keep), ["A", "B"]);
  assert.equal(validateModel(model).valid, true);

  assert.equal(history.undo(), "Групповое переименование и описание");
  assert.deepEqual(model.nodes.map(node => node.content), ["Первое имя", "Второе имя"]);
  assert.deepEqual(model.nodes.map(node => node.attributes.description), ["Описание A", "Описание B"]);
  assert.equal(history.redo(), "Групповое переименование и описание");
  assert.ok(model.nodes.every(node => node.content === "Общее имя"));
});
