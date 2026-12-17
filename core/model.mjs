export const MODEL_VERSION = 1;
export const NODE_TYPES = Object.freeze(["note", "container", "question", "idea", "task", "source", "code"]);
export const PROVENANCE_KINDS = Object.freeze(["manual", "imported", "derived"]);

const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const makeId = prefix => {
  const uuid = globalThis.crypto?.randomUUID?.();
  return prefix + "_" + (uuid || Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
};
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const cleanText = value => typeof value === "string" ? value.trim() : "";

export function createCanonicalModel(name = "Новая модель", options = {}) {
  const idFactory = options.idFactory || makeId;
  const schemaId = options.schemaId || idFactory("schema");
  const now = new Date().toISOString();
  return {
    modelVersion: MODEL_VERSION,
    id: idFactory("model"),
    name: cleanText(name) || "Новая модель",
    createdAt: now,
    updatedAt: now,
    schemas: [{ id: schemaId, name: cleanText(name) || "Новая модель", parentNodeId: null }],
    branches: [],
    layers: [],
    nodes: [],
    relationships: [],
    views: {
      graph: {
        id: "graph",
        type: "graph",
        schemas: { [schemaId]: { placements: {}, relationshipStyles: {}, strokes: [] } }
      }
    }
  };
}

export function addNode(model, input = {}, options = {}) {
  const idFactory = options.idFactory || makeId;
  const schemaId = input.schemaId || model.schemas[0]?.id;
  if (!model.schemas.some(schema => schema.id === schemaId)) throw new Error("Схема узла не найдена: " + schemaId);
  const node = {
    id: input.id || idFactory("node"),
    schemaId,
    parentId: input.parentId ?? model.schemas.find(schema => schema.id === schemaId)?.parentNodeId ?? null,
    type: NODE_TYPES.includes(input.type) ? input.type : "note",
    content: typeof input.content === "string" ? input.content : "",
    attributes: isObject(input.attributes) ? clone(input.attributes) : {},
    provenance: normalizeProvenance(input.provenance),
    branchIds: Array.isArray(input.branchIds) ? [...new Set(input.branchIds)] : [],
    layerIds: Array.isArray(input.layerIds) ? [...new Set(input.layerIds)] : [],
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: input.updatedAt || new Date().toISOString()
  };
  model.nodes.push(node);
  return node;
}

export function createBranch(model, input = {}, options = {}) {
  const idFactory = options.idFactory || makeId;
  const branch = {
    id: input.id || idFactory("branch"),
    name: cleanText(input.name) || "Новая ветвь",
    baseBranchId: input.baseBranchId || null,
    description: typeof input.description === "string" ? input.description : ""
  };
  if (model.branches.some(item => item.id === branch.id)) throw new Error("Ветвь с таким ID уже существует");
  if (branch.baseBranchId && !model.branches.some(item => item.id === branch.baseBranchId)) throw new Error("Базовая ветвь не найдена");
  model.branches.push(branch);
  return branch;
}

export function createLayer(model, input = {}, options = {}) {
  const idFactory = options.idFactory || makeId;
  const layer = {
    id: input.id || idFactory("layer"),
    name: cleanText(input.name) || "Новый слой",
    visible: input.visible !== false,
    description: typeof input.description === "string" ? input.description : ""
  };
  if (model.layers.some(item => item.id === layer.id)) throw new Error("Слой с таким ID уже существует");
  model.layers.push(layer);
  return layer;
}

export function setNodeMembership(model, nodeId, membership = {}) {
  const node = model.nodes.find(item => item.id === nodeId);
  if (!node) throw new Error("Узел не найден: " + nodeId);
  const branchIds = membership.branchIds ?? node.branchIds ?? [];
  const layerIds = membership.layerIds ?? node.layerIds ?? [];
  if (!Array.isArray(branchIds) || branchIds.some(id => !model.branches.some(branch => branch.id === id))) throw new Error("Неизвестная ветвь в составе узла");
  if (!Array.isArray(layerIds) || layerIds.some(id => !model.layers.some(layer => layer.id === id))) throw new Error("Неизвестный слой в составе узла");
  node.branchIds = [...new Set(branchIds)];
  node.layerIds = [...new Set(layerIds)];
  node.updatedAt = new Date().toISOString();
  return node;
}

export function addRelationship(model, input = {}, options = {}) {
  const idFactory = options.idFactory || makeId;
  const relationship = {
    id: input.id || idFactory("rel"),
    schemaId: input.schemaId || model.nodes.find(node => node.id === input.fromId)?.schemaId || model.schemas[0]?.id,
    fromId: input.fromId,
    toId: input.toId,
    type: cleanText(input.type) || "related",
    direction: ["directed", "bidirectional", "undirected"].includes(input.direction) ? input.direction : "directed",
    label: typeof input.label === "string" ? input.label : "",
    attributes: isObject(input.attributes) ? clone(input.attributes) : {},
    provenance: normalizeProvenance(input.provenance),
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: input.updatedAt || new Date().toISOString()
  };
  model.relationships.push(relationship);
  return relationship;
}

function normalizeProvenance(value) {
  const kind = PROVENANCE_KINDS.includes(value?.kind) ? value.kind : "manual";
  const result = { kind };
  if (typeof value?.sourceId === "string" && value.sourceId) result.sourceId = value.sourceId;
  if (typeof value?.sourcePath === "string" && value.sourcePath) result.sourcePath = value.sourcePath;
  if (typeof value?.note === "string" && value.note) result.note = value.note;
  return result;
}

const RESERVED_BLOCK_FIELDS = new Set([
  "id", "x", "y", "w", "h", "text", "color", "style", "childSchema", "provenance",
  "type", "schemaId", "parentId", "createdAt", "updatedAt"
]);
const RESERVED_CONNECTION_FIELDS = new Set([
  "id", "fromId", "toId", "type", "label", "direction", "style", "provenance",
  "schemaId", "createdAt", "updatedAt"
]);

export function fromLegacyScheme(rootScheme, options = {}) {
  if (!isObject(rootScheme)) throw new TypeError("Ожидается объект старой схемы");
  const idFactory = options.idFactory || makeId;
  const model = {
    modelVersion: MODEL_VERSION,
    id: idFactory("model"),
    name: cleanText(rootScheme.name) || "Импортированная схема",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    schemas: [],
    branches: [],
    layers: [],
    nodes: [],
    relationships: [],
    views: {
      graph: { id: "graph", type: "graph", schemas: {} }
    }
  };

  function importSchema(scheme, parentNodeId = null) {
    if (!isObject(scheme)) throw new TypeError("Вложенная схема должна быть объектом");
    const schemaId = cleanText(scheme.id) || idFactory("schema");
    if (model.schemas.some(item => item.id === schemaId)) throw new Error("Повторяется ID схемы: " + schemaId);
    model.schemas.push({ id: schemaId, name: cleanText(scheme.name) || "Схема", parentNodeId });
    const viewState = model.views.graph.schemas[schemaId] = {
      placements: {}, relationshipStyles: {}, strokes: clone(Array.isArray(scheme.strokes) ? scheme.strokes : [])
    };

    for (const block of Array.isArray(scheme.blocks) ? scheme.blocks : []) {
      if (!isObject(block)) continue;
      const id = cleanText(block.id) || idFactory("node");
      const attributes = {};
      for (const [key, value] of Object.entries(block)) {
        if (!RESERVED_BLOCK_FIELDS.has(key)) attributes[key] = clone(value);
      }
      model.nodes.push({
        id, schemaId, parentId: parentNodeId,
        type: block.childSchema ? "container" : (NODE_TYPES.includes(block.type) ? block.type : "note"),
        content: typeof block.text === "string" ? block.text : "",
        attributes,
        provenance: normalizeProvenance(block.provenance),
        branchIds: Array.isArray(block.branchIds) ? [...block.branchIds] : [],
        layerIds: Array.isArray(block.layerIds) ? [...block.layerIds] : [],
        createdAt: block.createdAt || new Date().toISOString(),
        updatedAt: block.updatedAt || new Date().toISOString()
      });
      viewState.placements[id] = {
        x: Number.isFinite(block.x) ? block.x : 0,
        y: Number.isFinite(block.y) ? block.y : 0,
        width: Number.isFinite(block.w) ? block.w : 220,
        height: Number.isFinite(block.h) ? block.h : 120,
        color: block.color,
        style: clone(block.style || {})
      };
      if (block.childSchema) importSchema(block.childSchema, id);
    }

    for (const connection of Array.isArray(scheme.connections) ? scheme.connections : []) {
      if (!isObject(connection)) continue;
      const id = cleanText(connection.id) || idFactory("rel");
      const attributes = {};
      for (const [key, value] of Object.entries(connection)) {
        if (!RESERVED_CONNECTION_FIELDS.has(key)) attributes[key] = clone(value);
      }
      model.relationships.push({
        id, schemaId, fromId: connection.fromId, toId: connection.toId,
        type: typeof connection.relationType === "string" ? connection.relationType : "connection",
        direction: connection.type === "two" ? "bidirectional" : "directed",
        label: typeof connection.label === "string" ? connection.label : "",
        attributes,
        provenance: normalizeProvenance(connection.provenance),
        createdAt: connection.createdAt || new Date().toISOString(),
        updatedAt: connection.updatedAt || new Date().toISOString()
      });
      if (connection.style) viewState.relationshipStyles[id] = clone(connection.style);
    }
  }

  importSchema(rootScheme);
  const validation = validateModel(model);
  if (!validation.valid) throw new Error("Старая схема не прошла проверку: " + validation.errors.map(item => item.message).join("; "));
  return model;
}

export function toLegacyScheme(model, schemaId = model?.schemas?.[0]?.id, viewId = "graph") {
  const validation = validateModel(model);
  if (!validation.valid) throw new Error("Некорректная модель: " + validation.errors.map(item => item.message).join("; "));
  const schema = model.schemas.find(item => item.id === schemaId);
  if (!schema) throw new Error("Схема не найдена: " + schemaId);
  const viewState = model.views?.[viewId]?.schemas?.[schemaId] || { placements: {}, relationshipStyles: {}, strokes: [] };
  const blocks = model.nodes.filter(node => node.schemaId === schemaId && node.parentId === schema.parentNodeId).map(node => {
    const placement = viewState.placements?.[node.id] || {};
    const block = {
      ...clone(node.attributes),
      id: node.id,
      x: Number.isFinite(placement.x) ? placement.x : 0,
      y: Number.isFinite(placement.y) ? placement.y : 0,
      w: Number.isFinite(placement.width) ? placement.width : 220,
      h: Number.isFinite(placement.height) ? placement.height : 120,
      text: node.content,
      type: node.type,
      provenance: clone(node.provenance)
    };
    if (placement.color !== undefined) block.color = placement.color;
    if (placement.style && Object.keys(placement.style).length) block.style = clone(placement.style);
    const childSchema = model.schemas.find(item => item.parentNodeId === node.id);
    if (childSchema) block.childSchema = toLegacyScheme(model, childSchema.id, viewId);
    return block;
  });
  const connections = model.relationships.filter(item => item.schemaId === schemaId).map(item => ({
    ...clone(item.attributes),
    id: item.id,
    fromId: item.fromId,
    toId: item.toId,
    type: item.direction === "bidirectional" ? "two" : "one",
    relationType: item.type,
    label: item.label,
    provenance: clone(item.provenance),
    ...(viewState.relationshipStyles?.[item.id] ? { style: clone(viewState.relationshipStyles[item.id]) } : {})
  }));
  return { id: schema.id, name: schema.name, blocks, connections, strokes: clone(viewState.strokes || []) };
}

export function getSchemaPath(model, schemaId) {
  const schemas = new Map(model.schemas.map(schema => [schema.id, schema]));
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const path = [];
  const seen = new Set();
  let current = schemas.get(schemaId);
  if (!current) throw new Error("Схема не найдена: " + schemaId);
  while (current) {
    if (seen.has(current.id)) throw new Error("Обнаружен цикл во вложенности схем");
    seen.add(current.id);
    path.unshift({ schemaId: current.id, name: current.name, parentNodeId: current.parentNodeId || null });
    if (!current.parentNodeId) break;
    const parentNode = nodes.get(current.parentNodeId);
    if (!parentNode) throw new Error("Родительский узел схемы не найден: " + current.parentNodeId);
    current = schemas.get(parentNode.schemaId);
  }
  return path;
}

export function projectGraph(model, schemaId = model?.schemas?.[0]?.id, viewId = "graph") {
  const schema = model.schemas.find(item => item.id === schemaId);
  if (!schema) throw new Error("Схема не найдена: " + schemaId);
  const viewState = model.views?.[viewId]?.schemas?.[schemaId] || { placements: {} };
  return {
    schemaId,
    nodes: model.nodes.filter(node => node.schemaId === schemaId).map(node => ({
      ...clone(node),
      placement: clone(viewState.placements?.[node.id] || {})
    })),
    relationships: model.relationships.filter(item => item.schemaId === schemaId).map(clone)
  };
}

export function projectTree(model, schemaId = model?.schemas?.[0]?.id) {
  const schema = model.schemas.find(item => item.id === schemaId);
  if (!schema) throw new Error("Схема не найдена: " + schemaId);
  const nodes = model.nodes.filter(node => node.schemaId === schemaId);
  const byParent = new Map();
  for (const node of nodes) {
    const key = node.parentId || "";
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key).push(node);
  }
  const build = node => {
    const sameSchemaChildren = byParent.get(node.id) || [];
    const nestedSchemaRoots = model.schemas
      .filter(childSchema => childSchema.parentNodeId === node.id)
      .flatMap(childSchema => model.nodes.filter(child => child.schemaId === childSchema.id && child.parentId === node.id));
    const children = [...sameSchemaChildren, ...nestedSchemaRoots];
    return { ...clone(node), children: children.map(build) };
  };
  return (byParent.get(schema.parentNodeId || "") || []).map(build);
}

export function getBranchLineage(model, branchId) {
  const byId = new Map(model.branches.map(branch => [branch.id, branch]));
  if (!byId.has(branchId)) throw new Error("Ветвь не найдена: " + branchId);
  const lineage = [];
  const seen = new Set();
  let current = byId.get(branchId);
  while (current) {
    if (seen.has(current.id)) throw new Error("Обнаружен цикл наследования ветвей: " + current.id);
    seen.add(current.id);
    lineage.push(current.id);
    current = current.baseBranchId ? byId.get(current.baseBranchId) : null;
  }
  return lineage;
}

function schemaIsWithin(model, candidateSchemaId, rootSchemaId) {
  const schemas = new Map(model.schemas.map(schema => [schema.id, schema]));
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const seen = new Set();
  let current = schemas.get(candidateSchemaId);
  while (current) {
    if (current.id === rootSchemaId) return true;
    if (seen.has(current.id) || !current.parentNodeId) return false;
    seen.add(current.id);
    const parentNode = nodes.get(current.parentNodeId);
    current = parentNode ? schemas.get(parentNode.schemaId) : null;
  }
  return false;
}

export function projectBranch(model, branchId, schemaId = model?.schemas?.[0]?.id) {
  const lineage = new Set(getBranchLineage(model, branchId));
  const visibleNodes = model.nodes.filter(node => schemaIsWithin(model, node.schemaId, schemaId) && (!node.branchIds?.length || node.branchIds.some(id => lineage.has(id))));
  const visibleIds = new Set(visibleNodes.map(node => node.id));
  return {
    branchId,
    nodes: visibleNodes.map(clone),
    relationships: model.relationships.filter(relation => schemaIsWithin(model, relation.schemaId, schemaId) && visibleIds.has(relation.fromId) && visibleIds.has(relation.toId)).map(clone)
  };
}

export function projectLayers(model, visibleLayerIds = null, schemaId = model?.schemas?.[0]?.id) {
  const selected = visibleLayerIds == null
    ? model.layers.filter(layer => layer.visible !== false).map(layer => layer.id)
    : visibleLayerIds;
  if (!Array.isArray(selected)) throw new TypeError("Список активных слоёв должен быть массивом");
  const known = new Set(model.layers.map(layer => layer.id));
  for (const id of selected) if (!known.has(id)) throw new Error("Слой не найден: " + id);
  const active = new Set(selected);
  const visibleNodes = model.nodes.filter(node => schemaIsWithin(model, node.schemaId, schemaId) && (!node.layerIds?.length || node.layerIds.some(id => active.has(id))));
  const visibleIds = new Set(visibleNodes.map(node => node.id));
  return {
    visibleLayerIds: [...active],
    nodes: visibleNodes.map(clone),
    relationships: model.relationships.filter(relation => schemaIsWithin(model, relation.schemaId, schemaId) && visibleIds.has(relation.fromId) && visibleIds.has(relation.toId)).map(clone)
  };
}

export function validateModel(model) {
  const errors = [];
  const fail = (path, message) => errors.push({ path, message });
  if (!isObject(model)) return { valid: false, errors: [{ path: "$", message: "Ожидается объект модели" }] };
  if (model.modelVersion !== MODEL_VERSION) fail("modelVersion", "Неподдерживаемая версия модели");
  for (const field of ["schemas", "branches", "layers", "nodes", "relationships"]) if (!Array.isArray(model[field])) fail(field, "Ожидается массив");
  if (!isObject(model.views)) fail("views", "Ожидается объект представлений");
  const schemas = Array.isArray(model.schemas) ? model.schemas : [];
  const branches = Array.isArray(model.branches) ? model.branches : [];
  const layers = Array.isArray(model.layers) ? model.layers : [];
  const nodes = Array.isArray(model.nodes) ? model.nodes : [];
  const relationships = Array.isArray(model.relationships) ? model.relationships : [];
  const ids = new Map();
  const register = (id, path) => {
    if (typeof id !== "string" || !id.trim()) fail(path, "Нужен стабильный ID");
    else if (ids.has(id)) fail(path, "ID уже используется в " + ids.get(id));
    else ids.set(id, path);
  };
  const schemaById = new Map();
  schemas.forEach((schema, index) => {
    const path = "schemas[" + index + "]";
    if (!isObject(schema)) return fail(path, "Схема должна быть объектом");
    register(schema.id, path + ".id");
    if (schemaById.has(schema.id)) fail(path + ".id", "Повтор ID схемы");
    schemaById.set(schema.id, schema);
  });
  const branchById = new Map();
  branches.forEach((branch, index) => {
    const path = "branches[" + index + "]";
    if (!isObject(branch)) return fail(path, "Ветвь должна быть объектом");
    register(branch.id, path + ".id");
    branchById.set(branch.id, branch);
  });
  branches.forEach((branch, index) => {
    if (branch.baseBranchId && !branchById.has(branch.baseBranchId)) fail("branches[" + index + "].baseBranchId", "Базовая ветвь не найдена");
    if (branch.baseBranchId === branch.id) fail("branches[" + index + "].baseBranchId", "Ветвь не может наследовать саму себя");
    const seen = new Set([branch.id]);
    let parentId = branch.baseBranchId;
    while (parentId && branchById.has(parentId)) {
      if (seen.has(parentId)) {
        fail("branches[" + index + "].baseBranchId", "Обнаружен цикл наследования ветвей");
        break;
      }
      seen.add(parentId);
      parentId = branchById.get(parentId).baseBranchId;
    }
  });
  const layerById = new Map();
  layers.forEach((layer, index) => {
    const path = "layers[" + index + "]";
    if (!isObject(layer)) return fail(path, "Слой должен быть объектом");
    register(layer.id, path + ".id");
    layerById.set(layer.id, layer);
  });
  const nodeById = new Map();
  nodes.forEach((node, index) => {
    const path = "nodes[" + index + "]";
    if (!isObject(node)) return fail(path, "Узел должен быть объектом");
    register(node.id, path + ".id");
    if (nodeById.has(node.id)) fail(path + ".id", "Повтор ID узла");
    nodeById.set(node.id, node);
    if (!schemaById.has(node.schemaId)) fail(path + ".schemaId", "Схема узла не найдена");
    if (typeof node.content !== "string") fail(path + ".content", "Содержимое должно быть строкой");
    if (!isObject(node.attributes)) fail(path + ".attributes", "Атрибуты должны быть объектом");
    if (!PROVENANCE_KINDS.includes(node.provenance?.kind)) fail(path + ".provenance", "Неизвестное происхождение данных");
    if (!NODE_TYPES.includes(node.type)) fail(path + ".type", "Неизвестный тип узла");
    if (!Array.isArray(node.branchIds) || node.branchIds.some(id => !branchById.has(id))) fail(path + ".branchIds", "Указана неизвестная ветвь");
    if (!Array.isArray(node.layerIds) || node.layerIds.some(id => !layerById.has(id))) fail(path + ".layerIds", "Указан неизвестный слой");
  });
  for (const [index, schema] of schemas.entries()) {
    if (!schema.parentNodeId) continue;
    const parent = nodeById.get(schema.parentNodeId);
    if (!parent) fail("schemas[" + index + "].parentNodeId", "Родительский контейнер не найден");
    else if (parent.type !== "container") fail("schemas[" + index + "].parentNodeId", "Родитель должен быть контейнером");
  }
  nodes.forEach((node, index) => {
    if (!node.parentId) return;
    const parent = nodeById.get(node.parentId);
    if (!parent) return fail("nodes[" + index + "].parentId", "Родительский узел не найден");
    if (parent.type !== "container") fail("nodes[" + index + "].parentId", "Родитель должен быть контейнером");
    if (parent.schemaId !== node.schemaId && schemaById.get(node.schemaId)?.parentNodeId !== parent.id) {
      fail("nodes[" + index + "].parentId", "Родитель находится вне допустимой схемы");
    }
  });
  const schemaIsWithin = (candidateSchemaId, rootSchemaId) => {
    let current = schemaById.get(candidateSchemaId);
    const seen = new Set();
    while (current) {
      if (current.id === rootSchemaId) return true;
      if (seen.has(current.id) || !current.parentNodeId) return false;
      seen.add(current.id);
      const parentNode = nodeById.get(current.parentNodeId);
      current = parentNode ? schemaById.get(parentNode.schemaId) : null;
    }
    return false;
  };
  relationships.forEach((relation, index) => {
    const path = "relationships[" + index + "]";
    if (!isObject(relation)) return fail(path, "Связь должна быть объектом");
    register(relation.id, path + ".id");
    if (!schemaById.has(relation.schemaId)) fail(path + ".schemaId", "Схема связи не найдена");
    const from = nodeById.get(relation.fromId), to = nodeById.get(relation.toId);
    if (!from) fail(path + ".fromId", "Начальный узел не найден");
    if (!to) fail(path + ".toId", "Конечный узел не найден");
    if (from && to && (!schemaIsWithin(from.schemaId, relation.schemaId) || !schemaIsWithin(to.schemaId, relation.schemaId))) {
      fail(path, "Оба узла связи должны находиться внутри области её схемы");
    }
    if (from && to && from.id === to.id) fail(path, "Самосвязь пока не поддерживается");
    if (!cleanText(relation.type)) fail(path + ".type", "Тип связи не может быть пустым");
    if (!["directed", "bidirectional", "undirected"].includes(relation.direction)) fail(path + ".direction", "Неизвестное направление связи");
    if (!isObject(relation.attributes)) fail(path + ".attributes", "Атрибуты связи должны быть объектом");
    if (!PROVENANCE_KINDS.includes(relation.provenance?.kind)) fail(path + ".provenance", "Неизвестное происхождение связи");
  });
  return { valid: errors.length === 0, errors };
}

export function serializeModel(model) {
  const validation = validateModel(model);
  if (!validation.valid) throw new Error("Модель не прошла проверку: " + validation.errors.map(item => item.path + ": " + item.message).join("; "));
  return JSON.stringify(model, null, 2);
}

export function deserializeModel(source) {
  const parsed = typeof source === "string" ? JSON.parse(source) : clone(source);
  const validation = validateModel(parsed);
  if (!validation.valid) throw new Error("Модель не прошла проверку: " + validation.errors.map(item => item.path + ": " + item.message).join("; "));
  return parsed;
}
