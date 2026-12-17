const asIds = value => Array.isArray(value) ? [...new Set(value.filter(item => typeof item === "string" && item))] : [];
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));

function requireModel(model) {
  if (!model || !Array.isArray(model.schemas) || !Array.isArray(model.nodes) || !Array.isArray(model.relationships)) {
    throw new TypeError("Ожидается каноническая модель Ploskost");
  }
}

function schemaMaps(model) {
  return {
    schemas: new Map(model.schemas.map(item => [item.id, item])),
    nodes: new Map(model.nodes.map(item => [item.id, item]))
  };
}

export function getNavigationSchemaPath(model, schemaId) {
  requireModel(model);
  const { schemas, nodes } = schemaMaps(model);
  const path = [];
  const seen = new Set();
  let current = schemas.get(schemaId);
  if (!current) throw new Error("Схема не найдена: " + schemaId);
  while (current) {
    if (seen.has(current.id)) throw new Error("Обнаружен цикл во вложенности схем");
    seen.add(current.id);
    path.unshift({ schemaId: current.id, name: current.name, parentNodeId: current.parentNodeId || null });
    if (!current.parentNodeId) break;
    const parent = nodes.get(current.parentNodeId);
    if (!parent) throw new Error("Родительский узел схемы не найден: " + current.parentNodeId);
    current = schemas.get(parent.schemaId);
    if (!current) throw new Error("Схема родительского узла не найдена: " + parent.schemaId);
  }
  return path;
}

function getNodePath(model, nodeId) {
  const { nodes } = schemaMaps(model);
  const path = [];
  const seen = new Set();
  let current = nodes.get(nodeId);
  if (!current) throw new Error("Узел не найден: " + nodeId);
  while (current) {
    if (seen.has(current.id)) throw new Error("Обнаружен цикл в иерархии узлов");
    seen.add(current.id);
    path.unshift({ id: current.id, schemaId: current.schemaId, type: current.type, content: current.content });
    if (!current.parentId) break;
    const parentId = current.parentId;
    current = nodes.get(parentId);
    if (!current) throw new Error("Родительский узел не найден: " + parentId);
  }
  return path;
}

function schemaBelongsTo(model, candidateSchemaId, rootSchemaId, maps = schemaMaps(model)) {
  const { schemas, nodes } = maps;
  let current = schemas.get(candidateSchemaId);
  const seen = new Set();
  while (current) {
    if (current.id === rootSchemaId) return true;
    if (seen.has(current.id)) throw new Error("Обнаружен цикл во вложенности схем");
    seen.add(current.id);
    if (!current.parentNodeId) return false;
    const parent = nodes.get(current.parentNodeId);
    if (!parent) return false;
    current = schemas.get(parent.schemaId);
  }
  return false;
}

function descendantsOf(model, nodeId, scopeIds) {
  const children = new Map();
  for (const node of model.nodes) {
    if (!scopeIds.has(node.id) || !node.parentId) continue;
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node.id);
  }
  const result = [];
  const queue = [...(children.get(nodeId) || [])];
  const seen = new Set([nodeId]);
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    queue.push(...(children.get(id) || []));
  }
  return result;
}

function ancestorIds(model, nodeId, scopeIds, nodes = schemaMaps(model).nodes) {
  const result = [];
  const seen = new Set();
  let current = nodes.get(nodeId);
  while (current?.parentId && scopeIds.has(current.parentId)) {
    if (seen.has(current.parentId)) throw new Error("Обнаружен цикл в иерархии узлов");
    seen.add(current.parentId);
    result.unshift(current.parentId);
    current = nodes.get(current.parentId);
  }
  return result;
}

function searchableText(node) {
  const values = [node.id, node.type, node.content, node.status, node.attributes?.status, node.attributes?.state, node.provenance?.kind];
  const visit = value => {
    if (value == null) return;
    if (["string", "number", "boolean"].includes(typeof value)) values.push(String(value));
    else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === "object") Object.values(value).forEach(visit);
  };
  visit(node.attributes);
  return values.filter(value => value != null).join(" ").toLocaleLowerCase();
}

function nodeStatus(node) {
  return node.status ?? node.attributes?.status ?? node.attributes?.state ?? "";
}

function normalizeFilters(filters = {}) {
  return {
    layerIds: asIds(filters.layerIds),
    branchIds: asIds(filters.branchIds),
    nodeTypes: asIds(filters.nodeTypes),
    provenanceKinds: asIds(filters.provenanceKinds),
    statuses: asIds(filters.statuses),
    relationshipTypes: asIds(filters.relationshipTypes),
    relationshipProvenanceKinds: asIds(filters.relationshipProvenanceKinds),
    query: typeof filters.query === "string" ? filters.query.trim() : ""
  };
}

function hasFilters(filters) {
  return Object.entries(filters).some(([key, value]) => key === "query" ? !!value : value.length > 0);
}

function expandBranchSelection(model, selectedIds) {
  const byId = new Map((model.branches || []).map(branch => [branch.id, branch]));
  const expanded = new Set();
  for (const selectedId of selectedIds) {
    let current = byId.get(selectedId);
    const path = new Set();
    while (current) {
      if (path.has(current.id)) throw new Error("Обнаружен цикл наследования ветвей: " + current.id);
      path.add(current.id);
      expanded.add(current.id);
      current = current.baseBranchId ? byId.get(current.baseBranchId) : null;
    }
  }
  return [...expanded];
}

function nodeMatches(node, filters, query) {
  if (filters.layerIds.length && node.layerIds?.length && !node.layerIds.some(id => filters.layerIds.includes(id))) return false;
  if (filters.branchIds.length && node.branchIds?.length && !node.branchIds.some(id => filters.branchIds.includes(id))) return false;
  if (filters.nodeTypes.length && !filters.nodeTypes.includes(node.type)) return false;
  if (filters.provenanceKinds.length && !filters.provenanceKinds.includes(node.provenance?.kind)) return false;
  if (filters.statuses.length && !filters.statuses.includes(String(nodeStatus(node)))) return false;
  return !query || searchableText(node).includes(query);
}

function relationMatches(relation, filters) {
  if (filters.relationshipTypes.length && !filters.relationshipTypes.includes(relation.type)) return false;
  if (filters.relationshipProvenanceKinds.length && !filters.relationshipProvenanceKinds.includes(relation.provenance?.kind)) return false;
  return true;
}

export function resetNavigationFilters() {
  return normalizeFilters();
}

export function findNavigationMatches(model, query, options = {}) {
  requireModel(model);
  const needle = String(query || "").trim().toLocaleLowerCase();
  if (!needle) return [];
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : 50;
  return model.nodes.filter(node => searchableText(node).includes(needle)).slice(0, limit).map(node => ({
    nodeId: node.id,
    schemaId: node.schemaId,
    type: node.type,
    content: node.content,
    schemaPath: getNavigationSchemaPath(model, node.schemaId),
    nodePath: getNodePath(model, node.id),
    relatedNodeIds: [...new Set(model.relationships
      .filter(relation => relation.fromId === node.id || relation.toId === node.id)
      .map(relation => relation.fromId === node.id ? relation.toId : relation.fromId))]
  }));
}

export function buildNavigationProjection(model, options = {}) {
  requireModel(model);
  const schemaId = options.schemaId || model.schemas[0]?.id;
  if (!model.schemas.some(schema => schema.id === schemaId)) throw new Error("Схема не найдена: " + schemaId);
  const filters = normalizeFilters(options.filters);
  const projectionFilters = {
    ...filters,
    branchIds: expandBranchSelection(model, filters.branchIds)
  };
  const query = filters.query.toLocaleLowerCase();
  const maps = schemaMaps(model);
  const scopeNodes = model.nodes.filter(node => schemaBelongsTo(model, node.schemaId, schemaId, maps));
  const scopeIds = new Set(scopeNodes.map(node => node.id));
  const collapsedIds = new Set(asIds(options.collapsedNodeIds));
  for (const id of collapsedIds) if (!scopeIds.has(id)) throw new Error("Сворачиваемый узел вне текущей области: " + id);
  const focusNodeId = options.focusNodeId || null;
  if (focusNodeId && !scopeIds.has(focusNodeId)) throw new Error("Фокусный узел вне текущей области: " + focusNodeId);

  const matchedIds = new Set(scopeNodes.filter(node => nodeMatches(node, projectionFilters, query)).map(node => node.id));
  if (focusNodeId) matchedIds.add(focusNodeId);
  const filtering = hasFilters(filters) || !!focusNodeId;
  const candidateIds = new Set();
  if (!filtering) scopeIds.forEach(id => candidateIds.add(id));
  else {
    for (const id of matchedIds) {
      candidateIds.add(id);
      ancestorIds(model, id, scopeIds, maps.nodes).forEach(parentId => candidateIds.add(parentId));
    }
  }

  const isUnderCollapsed = node => ancestorIds(model, node.id, scopeIds, maps.nodes).some(id => collapsedIds.has(id));
  const beforeCollapse = [...candidateIds];
  const visibleIds = new Set(beforeCollapse.filter(id => !isUnderCollapsed(model.nodes.find(node => node.id === id))));
  const visibleNodes = scopeNodes.filter(node => visibleIds.has(node.id));

  const scopeRelations = model.relationships.filter(relation => scopeIds.has(relation.fromId) && scopeIds.has(relation.toId));
  const visibleRelationships = scopeRelations
    .filter(relation => visibleIds.has(relation.fromId) && visibleIds.has(relation.toId) && relationMatches(relation, filters))
    .map(clone);

  const collapsed = {};
  for (const nodeId of collapsedIds) {
    if (!visibleIds.has(nodeId)) continue;
    const hiddenIds = new Set(descendantsOf(model, nodeId, scopeIds));
    const externalRelations = scopeRelations.filter(relation =>
      hiddenIds.has(relation.fromId) !== hiddenIds.has(relation.toId) && relationMatches(relation, filters)
    );
    collapsed[nodeId] = {
      hiddenDescendantCount: hiddenIds.size,
      externalRelationshipCount: externalRelations.length,
      externalRelationshipIds: externalRelations.map(relation => relation.id)
    };
  }

  let focusIds = new Set();
  if (focusNodeId) {
    focusIds.add(focusNodeId);
    for (const relation of scopeRelations) {
      if (relation.fromId === focusNodeId && visibleIds.has(relation.toId)) focusIds.add(relation.toId);
      if (relation.toId === focusNodeId && visibleIds.has(relation.fromId)) focusIds.add(relation.fromId);
    }
  }

  const breadcrumbs = getNavigationSchemaPath(model, schemaId);
  const nodePath = focusNodeId ? getNodePath(model, focusNodeId) : [];
  return {
    schemaId,
    breadcrumbs,
    nodePath,
    modelOverview: {
      schemaCount: model.schemas.length,
      nodeCount: model.nodes.length,
      relationshipCount: model.relationships.length
    },
    overview: {
      totalNodes: scopeNodes.length,
      matchingNodes: matchedIds.size,
      visibleNodes: visibleNodes.length,
      hiddenByCollapseCount: beforeCollapse.length - visibleNodes.length,
      collapsedGroups: Object.keys(collapsed).length,
      visibleRelationships: visibleRelationships.length
    },
    activeFilters: filters,
    hasActiveFilters: hasFilters(filters),
    nodes: visibleNodes.map(node => ({
      ...clone(node),
      contextOnly: !matchedIds.has(node.id),
      dimmed: !!focusNodeId && !focusIds.has(node.id),
      collapsed: collapsed[node.id] || null
    })),
    relationships: visibleRelationships,
    focus: focusNodeId ? {
      nodeId: focusNodeId,
      relatedNodeIds: [...focusIds].filter(id => id !== focusNodeId),
      dimmedNodeIds: visibleNodes.filter(node => !focusIds.has(node.id)).map(node => node.id)
    } : null
  };
}