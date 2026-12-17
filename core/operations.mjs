import { addNode, addRelationship, NODE_TYPES, validateModel } from "./model.mjs";

const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();

function requireNode(model, id) {
  const node = model.nodes.find(item => item.id === id);
  if (!node) throw new Error("Узел не найден: " + id);
  return node;
}

function requireViewState(model, viewId, schemaId) {
  if (!model.views[viewId]) model.views[viewId] = { id: viewId, type: viewId, schemas: {} };
  if (!model.views[viewId].schemas[schemaId]) {
    model.views[viewId].schemas[schemaId] = { placements: {}, relationshipStyles: {}, strokes: [] };
  }
  return model.views[viewId].schemas[schemaId];
}

export function createNodes(model, inputs, options = {}) {
  if (!Array.isArray(inputs) || inputs.length === 0) return [];
  const schemaId = options.schemaId || inputs[0]?.schemaId || model.schemas[0]?.id;
  const created = inputs.map((input, index) => {
    const node = addNode(model, { ...input, schemaId }, { idFactory: options.idFactory });
    const placement = options.positions?.[index] || input?.placement;
    if (placement && Number.isFinite(placement.x) && Number.isFinite(placement.y)) {
      const state = requireViewState(model, options.viewId || "graph", schemaId);
      state.placements[node.id] = {
        x: placement.x,
        y: placement.y,
        width: Number.isFinite(placement.width) ? placement.width : 220,
        height: Number.isFinite(placement.height) ? placement.height : 120,
        ...(placement.color !== undefined ? { color: placement.color } : {}),
        ...(placement.style ? { style: clone(placement.style) } : {})
      };
    }
    return node;
  });
  return created;
}

export function updateNodes(model, nodeIds, patch = {}) {
  const ids = [...new Set(nodeIds || [])];
  if (!ids.length) return [];
  const updated = ids.map(id => requireNode(model, id));
  if (Object.keys(patch).length === 0) return updated;
  for (const node of updated) {
    if (Object.prototype.hasOwnProperty.call(patch, "content")) node.content = String(patch.content ?? "");
    if (Object.prototype.hasOwnProperty.call(patch, "type")) {
      if (!NODE_TYPES.includes(patch.type)) throw new Error("Неизвестный тип узла: " + patch.type);
      node.type = patch.type;
    }
    if (Object.prototype.hasOwnProperty.call(patch, "attributes")) {
      if (!patch.attributes || typeof patch.attributes !== "object" || Array.isArray(patch.attributes)) {
        throw new Error("Атрибуты должны быть объектом");
      }
      node.attributes = { ...node.attributes, ...clone(patch.attributes) };
    }
    if (Object.prototype.hasOwnProperty.call(patch, "provenance")) node.provenance = clone(patch.provenance);
    if (Object.prototype.hasOwnProperty.call(patch, "branchIds")) node.branchIds = [...new Set(patch.branchIds || [])];
    if (Object.prototype.hasOwnProperty.call(patch, "layerIds")) node.layerIds = [...new Set(patch.layerIds || [])];
    node.updatedAt = now();
  }
  return updated;
}

export function moveNodesInHierarchy(model, nodeIds, targetParentId = null) {
  const ids = [...new Set(nodeIds || [])];
  if (!ids.length) return [];
  const nodes = ids.map(id => requireNode(model, id));
  const schemaId = nodes[0].schemaId;
  if (nodes.some(node => node.schemaId !== schemaId)) {
    throw new Error("Одной операцией можно перемещать узлы только внутри одной схемы");
  }
  const schema = model.schemas.find(item => item.id === schemaId);
  if (!schema) throw new Error("Схема узлов не найдена");

  let targetParent = null;
  if (targetParentId) {
    targetParent = requireNode(model, targetParentId);
    if (targetParent.schemaId !== schemaId) throw new Error("Родитель должен находиться в той же схеме");
    if (targetParent.type !== "container") throw new Error("Вложить узлы можно только в контейнер");
    if (ids.includes(targetParentId)) throw new Error("Нельзя переместить узел внутрь самого себя");
    let cursor = targetParent;
    const seen = new Set();
    while (cursor?.parentId) {
      if (ids.includes(cursor.parentId)) throw new Error("Нельзя переместить узел внутрь собственного потомка");
      if (seen.has(cursor.id)) throw new Error("Обнаружен цикл в иерархии");
      seen.add(cursor.id);
      cursor = model.nodes.find(item => item.id === cursor.parentId && item.schemaId === schemaId);
    }
  }

  const parentId = targetParentId || schema.parentNodeId || null;
  const selectedIds = new Set(ids);
  for (const node of nodes) {
    // Переносим только выбранные корни группы; связи между выбранными
    // родителем и потомком остаются нетронутыми.
    if (node.parentId && selectedIds.has(node.parentId)) continue;
    node.parentId = parentId;
    node.updatedAt = now();
  }
  return nodes;
}

export function moveNodesToNewSchema(model, nodeIds, options = {}) {
  const ids = [...new Set(nodeIds || [])];
  if (!ids.length) throw new Error("Выберите хотя бы один узел");
  const selected = ids.map(id => requireNode(model, id));
  const sourceSchemaId = selected[0].schemaId;
  if (selected.some(node => node.schemaId !== sourceSchemaId)) {
    throw new Error("В новую схему можно переносить узлы только с одной плоскости");
  }
  const sourceSchema = model.schemas.find(schema => schema.id === sourceSchemaId);
  if (!sourceSchema) throw new Error("Исходная схема не найдена");

  // A selected container carries its same-plane descendants with it.
  const selectedSet = new Set(ids);
  const roots = selected.filter(node => !node.parentId || !selectedSet.has(node.parentId));
  const movedIds = new Set(roots.map(node => node.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of model.nodes) {
      if (node.schemaId === sourceSchemaId && node.parentId && movedIds.has(node.parentId) && !movedIds.has(node.id)) {
        movedIds.add(node.id);
        changed = true;
      }
    }
  }

  const sourceView = model.views?.graph?.schemas?.[sourceSchemaId] || { placements: {}, relationshipStyles: {} };
  const placements = [...movedIds].map(id => {
    const saved = sourceView.placements?.[id] || {};
    const supplied = options.positions?.[id] || {};
    return {
      id,
      x: Number.isFinite(supplied.x) ? supplied.x : (Number.isFinite(saved.x) ? saved.x : 100),
      y: Number.isFinite(supplied.y) ? supplied.y : (Number.isFinite(saved.y) ? saved.y : 100),
      width: Number.isFinite(supplied.width) ? supplied.width : (Number.isFinite(saved.width) ? saved.width : 220),
      height: Number.isFinite(supplied.height) ? supplied.height : (Number.isFinite(saved.height) ? saved.height : 120)
    };
  });
  const minX = Math.min(...placements.map(item => item.x));
  const minY = Math.min(...placements.map(item => item.y));
  const maxX = Math.max(...placements.map(item => item.x + item.width));
  const maxY = Math.max(...placements.map(item => item.y + item.height));
  const name = String(options.name || "Новая схема").trim() || "Новая схема";
  const idFactory = options.idFactory;
  const container = addNode(model, {
    schemaId: sourceSchemaId,
    parentId: sourceSchema.parentNodeId || null,
    type: "container",
    content: name
  }, { idFactory });
  const childSchemaId = idFactory ? idFactory("schema") : "schema_" + Date.now().toString(36);
  if (model.schemas.some(schema => schema.id === childSchemaId)) throw new Error("Схема с таким ID уже существует");
  model.schemas.push({ id: childSchemaId, name, parentNodeId: container.id });

  for (const view of Object.values(model.views || {})) {
    const sourceState = view.schemas?.[sourceSchemaId];
    if (!view.schemas) view.schemas = {};
    const targetState = view.schemas[childSchemaId] = {
      placements: {}, relationshipStyles: {}, strokes: []
    };
    if (!sourceState) continue;
    for (const item of placements) {
      const placement = sourceState.placements?.[item.id];
      if (placement) targetState.placements[item.id] = clone(placement);
      if (sourceState.placements) delete sourceState.placements[item.id];
    }
  }

  const sourceGraph = requireViewState(model, "graph", sourceSchemaId);
  sourceGraph.placements[container.id] = {
    x: minX - 60, y: minY - 90,
    width: Math.max(300, maxX - minX + 120),
    height: Math.max(190, maxY - minY + 150)
  };
  const targetGraph = requireViewState(model, "graph", childSchemaId);
  for (const item of placements) {
    const node = requireNode(model, item.id);
    node.schemaId = childSchemaId;
    if (!node.parentId || !movedIds.has(node.parentId)) node.parentId = container.id;
    node.updatedAt = now();
    const placement = targetGraph.placements[item.id] || {};
    targetGraph.placements[item.id] = {
      ...placement,
      x: item.x - minX + 70,
      y: item.y - minY + 110,
      width: item.width,
      height: item.height
    };
  }

  // Relationships wholly inside the moved group follow it. Cross-boundary
  // relationships stay in the source schema, where both endpoints remain visible.
  for (const relation of model.relationships) {
    if (relation.schemaId !== sourceSchemaId) continue;
    if (movedIds.has(relation.fromId) && movedIds.has(relation.toId)) {
      relation.schemaId = childSchemaId;
      relation.updatedAt = now();
      for (const view of Object.values(model.views || {})) {
        const sourceState = view.schemas?.[sourceSchemaId];
        const targetState = view.schemas?.[childSchemaId];
        const style = sourceState?.relationshipStyles?.[relation.id];
        if (style) {
          targetState.relationshipStyles[relation.id] = clone(style);
          delete sourceState.relationshipStyles[relation.id];
        }
      }
    }
  }

  return {
    container,
    schema: model.schemas.find(schema => schema.id === childSchemaId),
    movedNodeIds: [...movedIds]
  };
}

export function moveNodesOnCanvas(model, schemaId, placements, options = {}) {
  if (!Array.isArray(placements)) throw new TypeError("Ожидается массив новых позиций");
  const state = requireViewState(model, options.viewId || "graph", schemaId);
  for (const item of placements) {
    const node = requireNode(model, item.id);
    if (node.schemaId !== schemaId) throw new Error("Позиция узла относится к другой схеме: " + item.id);
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) throw new Error("Координаты должны быть числами");
    const current = state.placements[item.id] || {};
    state.placements[item.id] = { ...current, x: item.x, y: item.y };
  }
  return placements.map(item => state.placements[item.id]);
}

function schemaAncestors(model, schemaId) {
  const schemas = new Map(model.schemas.map(schema => [schema.id, schema]));
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const result = [];
  const seen = new Set();
  let current = schemas.get(schemaId);
  while (current) {
    if (seen.has(current.id)) throw new Error("Обнаружен цикл во вложенности схем");
    seen.add(current.id);
    result.push(current.id);
    if (!current.parentNodeId) break;
    const parentNode = nodes.get(current.parentNodeId);
    current = parentNode ? schemas.get(parentNode.schemaId) : null;
  }
  return result;
}

function commonSchemaForNodes(model, nodes) {
  const ancestorLists = nodes.map(node => schemaAncestors(model, node.schemaId));
  const common = ancestorLists[0].find(schemaId => ancestorLists.every(list => list.includes(schemaId)));
  if (!common) throw new Error("Нельзя связать объекты из независимых корневых областей");
  return common;
}

export function connectNodes(model, nodeIds, input = {}, options = {}) {
  const ids = [...new Set(nodeIds || [])];
  if (ids.length < 2) throw new Error("Для создания связи выделите минимум два узла");
  const nodes = ids.map(id => requireNode(model, id));
  const schemaId = commonSchemaForNodes(model, nodes);
  const type = String(input.type || "related").trim();
  if (!type) throw new Error("Тип связи не может быть пустым");
  const direction = ["directed", "bidirectional", "undirected"].includes(input.direction) ? input.direction : "directed";
  const created = [];
  for (const target of nodes.slice(1)) {
    const exists = model.relationships.find(relation =>
      relation.schemaId === schemaId &&
      relation.fromId === nodes[0].id &&
      relation.toId === target.id &&
      relation.type === type
    );
    if (exists) continue;
    created.push(addRelationship(model, {
      schemaId,
      fromId: nodes[0].id,
      toId: target.id,
      type,
      direction,
      label: input.label || "",
      provenance: input.provenance || { kind: "manual" }
    }, { idFactory: options.idFactory }));
  }
  return created;
}

export function updateRelationship(model, relationshipId, patch = {}) {
  const relation = model.relationships.find(item => item.id === relationshipId);
  if (!relation) throw new Error("Связь не найдена: " + relationshipId);
  if (Object.prototype.hasOwnProperty.call(patch, "type")) {
    const type = String(patch.type || "").trim();
    if (!type) throw new Error("Тип связи не может быть пустым");
    relation.type = type;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "label")) relation.label = String(patch.label ?? "");
  if (Object.prototype.hasOwnProperty.call(patch, "direction")) {
    if (!["directed", "bidirectional", "undirected"].includes(patch.direction)) {
      throw new Error("Неизвестное направление связи");
    }
    relation.direction = patch.direction;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "attributes")) {
    relation.attributes = { ...relation.attributes, ...clone(patch.attributes) };
  }
  relation.updatedAt = now();
  return relation;
}

export function archiveNodes(model, nodeIds, archived = true) {
  const nodes = [...new Set(nodeIds || [])].map(id => requireNode(model, id));
  for (const node of nodes) {
    if (archived) {
      node.attributes.archived = true;
      node.attributes.archivedAt = now();
    } else {
      delete node.attributes.archived;
      delete node.attributes.archivedAt;
    }
    node.updatedAt = now();
  }
  return nodes;
}

export function deleteNodes(model, nodeIds) {
  const nodeIdsToDelete = new Set(nodeIds || []);
  for (const id of nodeIdsToDelete) requireNode(model, id);
  const schemaIdsToDelete = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const schema of model.schemas) {
      if (schema.parentNodeId && nodeIdsToDelete.has(schema.parentNodeId) && !schemaIdsToDelete.has(schema.id)) {
        schemaIdsToDelete.add(schema.id);
        changed = true;
      }
    }
    for (const node of model.nodes) {
      if (schemaIdsToDelete.has(node.schemaId) && !nodeIdsToDelete.has(node.id)) {
        nodeIdsToDelete.add(node.id);
        changed = true;
      }
      if (node.parentId && nodeIdsToDelete.has(node.parentId) && !nodeIdsToDelete.has(node.id)) {
        nodeIdsToDelete.add(node.id);
        changed = true;
      }
    }
  }

  const removedRelationships = model.relationships.filter(relation =>
    nodeIdsToDelete.has(relation.fromId) ||
    nodeIdsToDelete.has(relation.toId) ||
    schemaIdsToDelete.has(relation.schemaId)
  );
  const removedRelationshipIds = new Set(removedRelationships.map(relation => relation.id));
  model.nodes = model.nodes.filter(node => !nodeIdsToDelete.has(node.id));
  model.relationships = model.relationships.filter(relation => !removedRelationshipIds.has(relation.id));
  model.schemas = model.schemas.filter(schema => !schemaIdsToDelete.has(schema.id));

  for (const view of Object.values(model.views || {})) {
    for (const schemaId of schemaIdsToDelete) delete view.schemas?.[schemaId];
    for (const schemaState of Object.values(view.schemas || {})) {
      for (const id of nodeIdsToDelete) delete schemaState.placements?.[id];
      for (const id of removedRelationshipIds) delete schemaState.relationshipStyles?.[id];
    }
  }
  return {
    deletedNodeIds: [...nodeIdsToDelete],
    deletedRelationshipIds: [...removedRelationshipIds]
  };
}

export function deleteRelationship(model, relationshipId) {
  const index = model.relationships.findIndex(item => item.id === relationshipId);
  if (index < 0) throw new Error("Связь не найдена: " + relationshipId);
  const [removed] = model.relationships.splice(index, 1);
  for (const view of Object.values(model.views || {})) {
    for (const schemaState of Object.values(view.schemas || {})) {
      delete schemaState.relationshipStyles?.[relationshipId];
    }
  }
  return removed;
}

function restore(target, snapshot) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, clone(snapshot));
}

function validationError(model) {
  const result = validateModel(model);
  if (result.valid) return null;
  return new Error("Операция нарушает целостность модели: " +
    result.errors.map(item => item.path + ": " + item.message).join("; "));
}

export function createOperationHistory(model, options = {}) {
  const limit = Math.max(1, Number(options.limit) || 100);
  const undoStack = [];
  const redoStack = [];

  const assertValid = () => {
    const error = validationError(model);
    if (error) throw error;
  };

  assertValid();

  return {
    execute(label, mutate) {
      if (typeof mutate !== "function") throw new TypeError("Операция должна быть функцией");
      const before = clone(model);
      let result;
      try {
        result = mutate(model);
        if (result && typeof result.then === "function") throw new TypeError("История поддерживает только синхронные операции модели");
        assertValid();
      } catch (error) {
        restore(model, before);
        throw error;
      }
      const after = clone(model);
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        undoStack.push({ label: String(label || "Изменение"), before, after });
        if (undoStack.length > limit) undoStack.shift();
        redoStack.length = 0;
      }
      return result;
    },
    undo() {
      const entry = undoStack.pop();
      if (!entry) return null;
      restore(model, entry.before);
      redoStack.push(entry);
      return entry.label;
    },
    redo() {
      const entry = redoStack.pop();
      if (!entry) return null;
      restore(model, entry.after);
      undoStack.push(entry);
      return entry.label;
    },
    clear() {
      undoStack.length = 0;
      redoStack.length = 0;
    },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get undoCount() { return undoStack.length; },
    get redoCount() { return redoStack.length; }
  };
}
