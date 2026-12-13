const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const makeId = prefix => `${prefix}_${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`;
const isSyncableNode = node => node && node.type !== "container";
const decode = value => {
  try { return decodeURIComponent(value || ""); } catch { return value || ""; }
};
const encode = value => encodeURIComponent(String(value ?? ""));

function requireSchema(model, schemaId) {
  const schema = model?.schemas?.find(item => item.id === schemaId);
  if (!schema) throw new Error(`Схема не найдена: ${schemaId}`);
  return schema;
}

function groupNodes(model, schemaId, parentId) {
  return (model.nodes || []).filter(node =>
    node.schemaId === schemaId && node.parentId === parentId && isSyncableNode(node)
  );
}

function normalizeRelation(relation, fallback = {}) {
  return {
    id: relation.id,
    fromId: relation.fromId,
    toId: relation.toId,
    type: relation.type ?? fallback.type ?? "related",
    direction: relation.direction ?? fallback.direction ?? "directed",
    label: relation.label ?? fallback.label ?? "",
    fromSide: relation.fromSide ?? relation.attributes?.fromSide ?? fallback.fromSide ?? "auto",
    toSide: relation.toSide ?? relation.attributes?.toSide ?? fallback.toSide ?? "auto"
  };
}

function relationsForSchema(model, schemaId) {
  return (model.relationships || [])
    .filter(relation => relation.schemaId === schemaId)
    .map(relation => normalizeRelation(relation));
}

export function createTextSyncBaseline(model, schemaId, options = {}) {
  const schema = requireSchema(model, schemaId);
  const parentId = Object.prototype.hasOwnProperty.call(options, "parentId")
    ? options.parentId
    : (schema.parentNodeId || null);
  return {
    version: 1,
    schemaId,
    parentId,
    fragments: groupNodes(model, schemaId, parentId).map((node, index) => ({
      id: node.id,
      text: String(node.content ?? ""),
      index
    })),
    relationships: relationsForSchema(model, schemaId)
  };
}

export function serializeAnchoredText(model, schemaId, options = {}) {
  const schema = requireSchema(model, schemaId);
  const baseline = createTextSyncBaseline(model, schemaId, options);
  const lines = [`[[СХЕМА:${encode(schema.name || "Схема")}|id=${schema.id}]]`, ""];
  baseline.fragments.forEach(fragment => {
    lines.push(`<!--ploskost:block id=${fragment.id}-->`);
    lines.push(fragment.text);
    lines.push("");
  });
  baseline.relationships.forEach(relation => {
    const type = relation.direction === "bidirectional" ? "two" : "one";
    const attrs = [
      `id=${relation.id}`,
      `type=${type}`,
      `direction=${relation.direction}`,
      `relationType=${encode(relation.type)}`,
      `label=${encode(relation.label)}`,
      `from=${encode(relation.fromSide)}`,
      `to=${encode(relation.toSide)}`
    ];
    lines.push(`[[СВЯЗЬ:${relation.fromId}->${relation.toId}|${attrs.join("|")}]]`);
  });
  return lines.join("\n").trim();
}

function parseAttributes(raw) {
  const result = {};
  for (const part of String(raw || "").split("|")) {
    const index = part.indexOf("=");
    if (index > 0) result[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }
  return result;
}

function splitParagraphs(raw) {
  return String(raw || "").split(/\n\s*\n/).map(value => value.trim()).filter(Boolean);
}

export function parseAnchoredText(source, options = {}) {
  const idFactory = options.idFactory || makeId;
  let text = String(source || "").replace(/\r\n?/g, "\n");
  const errors = [];
  const header = /^\s*\[\[СХЕМА:([^|\]]*)\|id=([^\]]+)\]\]\s*/i.exec(text);
  const schemaId = header?.[2] || null;
  if (header) text = text.slice(header[0].length);

  // Older v4-v10 note markers remain readable. Container markers belong to
  // nested-schema structure and are intentionally rejected by this flat-scope API.
  text = text.replace(/\[\[БЛОК:([^\]]*)\]\]([\s\S]*?)\[\[\/БЛОК\]\]/gi, (whole, raw, body) => {
    const attrs = parseAttributes(raw);
    if (attrs.kind === "container") {
      errors.push("Контейнерные маркеры нужно синхронизировать отдельно для каждого вложенного уровня");
      return `\n${body}\n\n`;
    }
    const id = attrs.id || idFactory("node");
    return `\n<!--ploskost:block id=${id}-->\n${body}\n\n`;
  });

  const relationships = [];
  const relationIds = new Set();
  text = text.replace(/\[\[\s*СВЯЗЬ:([^\]]+)\]\]/gi, (whole, raw) => {
    const match = /^\s*(.*?)\s*->\s*([^|]+)(.*)$/.exec(raw);
    if (!match) {
      errors.push(`Некорректная связь: ${raw}`);
      return "\n\n";
    }
    const attrs = parseAttributes(match[3]);
    const id = attrs.id || idFactory("rel");
    if (relationIds.has(id)) errors.push(`Повторяется ID связи: ${id}`);
    relationIds.add(id);
    const fromId = match[1].trim();
    const toId = match[2].trim();
    const direction = attrs.direction || (attrs.type === "two" ? "bidirectional" : "directed");
    if (!fromId || !toId || fromId === toId) errors.push(`Некорректные концы связи: ${id}`);
    if (!["directed", "bidirectional", "undirected"].includes(direction)) errors.push(`Неизвестное направление связи: ${id}`);
    relationships.push({
      id,
      fromId,
      toId,
      type: attrs.relationType == null ? null : decode(attrs.relationType),
      direction,
      label: attrs.label == null ? null : decode(attrs.label),
      fromSide: attrs.from == null ? null : decode(attrs.from),
      toSide: attrs.to == null ? null : decode(attrs.to)
    });
    return "\n\n";
  });

  const fragments = [];
  const ids = new Set();
  const anchor = /<!--\s*ploskost:block\s+id=([A-Za-z0-9_-]+)\s*-->/gi;
  const matches = [...text.matchAll(anchor)];
  const addParagraphs = (raw, anchoredId = null) => {
    const paragraphs = splitParagraphs(raw);
    if (!paragraphs.length && anchoredId) paragraphs.push("");
    paragraphs.forEach((paragraph, index) => {
      const id = index === 0 && anchoredId ? anchoredId : idFactory("node");
      if (ids.has(id)) {
        errors.push(`Повторяется ID якоря заметки: ${id}`);
        return;
      }
      ids.add(id);
      fragments.push({ id, text: paragraph });
    });
  };

  if (!matches.length) {
    addParagraphs(text);
  } else {
    addParagraphs(text.slice(0, matches[0].index));
    matches.forEach((match, index) => {
      const start = match.index + match[0].length;
      const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
      addParagraphs(text.slice(start, end), match[1]);
    });
  }

  return { schemaId, fragments, relationships, errors };
}

function sameArray(a, b) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameFragment(a, b) {
  return !!a === !!b && (!a || (a.id === b.id && a.text === b.text));
}

function sameRelation(a, b) {
  return !!a === !!b && (!a || (
    a.id === b.id && a.fromId === b.fromId && a.toId === b.toId &&
    a.type === b.type && a.direction === b.direction && a.label === b.label &&
    a.fromSide === b.fromSide && a.toSide === b.toSide
  ));
}

function baseOrderChanged(current, baseline) {
  const present = new Set(current);
  const expected = baseline.filter(id => present.has(id));
  const actual = current.filter(id => baseline.includes(id));
  return !sameArray(actual, expected);
}

function movedFromBaseline(id, current, baseline) {
  if (!current.includes(id)) return false;
  const peers = baseline.filter(other => other !== id && current.includes(other));
  const currentIndex = current.indexOf(id);
  const baseIndex = baseline.indexOf(id);
  return peers.some(other => (currentIndex < current.indexOf(other)) !== (baseIndex < baseline.indexOf(other)));
}

function samePlacement(id, a, b, baseline) {
  if (!a.includes(id) || !b.includes(id)) return a.includes(id) === b.includes(id);
  const peers = baseline.filter(other => other !== id && a.includes(other) && b.includes(other));
  return peers.every(other => (a.indexOf(id) < a.indexOf(other)) === (b.indexOf(id) < b.indexOf(other)));
}

function relationFromText(value, fallback = {}) {
  return normalizeRelation(value, fallback);
}

export function analyzeTextSync({ model, baseline, text, schemaId = baseline?.schemaId, idFactory } = {}) {
  const errors = [];
  if (!model || !Array.isArray(model.nodes) || !Array.isArray(model.relationships)) {
    throw new TypeError("Ожидается каноническая модель Ploskost");
  }
  if (!baseline || baseline.version !== 1 || !Array.isArray(baseline.fragments) || !Array.isArray(baseline.relationships)) {
    throw new TypeError("Неизвестный формат согласованной версии текста");
  }
  if (baseline.schemaId !== schemaId) throw new Error("Согласованная версия относится к другой схеме");
  const schema = requireSchema(model, schemaId);
  const parentId = Object.prototype.hasOwnProperty.call(baseline, "parentId") ? baseline.parentId : (schema.parentNodeId || null);
  if (parentId) {
    const parent = model.nodes.find(node => node.id === parentId);
    if (!parent || parent.type !== "container") throw new Error("Текстовая область должна принадлежать существующему контейнеру");
  }
  const parsed = parseAnchoredText(text, { idFactory });
  if (parsed.schemaId && parsed.schemaId !== schemaId) errors.push("Текст относится к другой схеме");
  errors.push(...parsed.errors);
  if (errors.length) {
    return { schemaId, parentId, parsed, errors, conflicts: [], fragmentDecisions: [], relationDecisions: [], textChanges: [], modelChanges: [] };
  }

  const currentNodes = groupNodes(model, schemaId, parentId);
  const modelFragments = currentNodes.map(node => ({ id: node.id, text: String(node.content ?? "") }));
  const baseFragments = baseline.fragments.map(item => ({ id: item.id, text: item.text }));
  const textFragments = parsed.fragments;
  const baseMap = new Map(baseFragments.map(item => [item.id, item]));
  const textMap = new Map(textFragments.map(item => [item.id, item]));
  const modelMap = new Map(modelFragments.map(item => [item.id, item]));
  const baseOrder = baseFragments.map(item => item.id);
  const textOrder = textFragments.map(item => item.id);
  const modelOrder = modelFragments.map(item => item.id);
  const textOrderChanged = baseOrderChanged(textOrder, baseOrder);
  const modelOrderChanged = baseOrderChanged(modelOrder, baseOrder);
  const commonBaseIds = baseOrder.filter(id => textMap.has(id) && modelMap.has(id));
  const textCommonOrder = textOrder.filter(id => commonBaseIds.includes(id));
  const modelCommonOrder = modelOrder.filter(id => commonBaseIds.includes(id));
  const orderConflict = textOrderChanged && modelOrderChanged && !sameArray(textCommonOrder, modelCommonOrder);

  const fragmentDecisions = [];
  const textChanges = [];
  const modelChanges = [];
  const conflicts = [];
  const allFragmentIds = new Set([...baseMap.keys(), ...textMap.keys(), ...modelMap.keys()]);
  for (const id of allFragmentIds) {
    const base = baseMap.get(id) || null;
    const textValue = textMap.get(id) || null;
    const modelValue = modelMap.get(id) || null;
    const textChanged = base
      ? (!textValue || textValue.text !== base.text || movedFromBaseline(id, textOrder, baseOrder))
      : !!textValue;
    const modelChanged = base
      ? (!modelValue || modelValue.text !== base.text || movedFromBaseline(id, modelOrder, baseOrder))
      : !!modelValue;
    let conflict = null;
    if (!base && textValue && modelValue && !sameFragment(textValue, modelValue)) {
      conflict = { id, kind: "id-collision", text: textValue, model: modelValue };
    } else if (base && textChanged && modelChanged && !sameFragment(textValue, modelValue)) {
      conflict = {
        id,
        kind: !textValue || !modelValue ? "delete-vs-edit" : (textValue.text !== modelValue.text ? "both-edited" : "both-moved"),
        text: textValue,
        model: modelValue
      };
    }
    if (conflict) conflicts.push(conflict);
    else if (textChanged && !modelChanged) textChanges.push({ id, kind: !textValue ? "delete" : (!base ? "add" : (textValue.text !== base.text ? "update" : "move")) });
    else if (modelChanged && !textChanged) modelChanges.push({ id, kind: !modelValue ? "delete" : (!base ? "add" : (modelValue.text !== base.text ? "update" : "move")) });
    fragmentDecisions.push({ id, base, text: textValue, model: modelValue, textChanged, modelChanged, conflict });
  }
  if (orderConflict) {
    conflicts.push({ id: "__order__", kind: "concurrent-reorder", text: textCommonOrder, model: modelCommonOrder });
  }

  const baseRelations = new Map(baseline.relationships.map(item => [item.id, normalizeRelation(item)]));
  const modelRelations = new Map(relationsForSchema(model, schemaId).map(item => [item.id, item]));
  const textRelations = new Map(parsed.relationships.map(item => {
    const fallback = baseRelations.get(item.id) || modelRelations.get(item.id) || {};
    return [item.id, relationFromText(item, fallback)];
  }));
  const relationDecisions = [];
  const allRelationIds = new Set([...baseRelations.keys(), ...textRelations.keys(), ...modelRelations.keys()]);
  for (const id of allRelationIds) {
    const base = baseRelations.get(id) || null;
    const textValue = textRelations.get(id) || null;
    const modelValue = modelRelations.get(id) || null;
    const textChanged = base ? !sameRelation(textValue, base) : !!textValue;
    const modelChanged = base ? !sameRelation(modelValue, base) : !!modelValue;
    let conflict = null;
    if (!base && textValue && modelValue && !sameRelation(textValue, modelValue)) {
      conflict = { id, kind: "relationship-id-collision", text: textValue, model: modelValue };
    } else if (base && textChanged && modelChanged && !sameRelation(textValue, modelValue)) {
      conflict = { id, kind: !textValue || !modelValue ? "relationship-delete-vs-edit" : "relationship-both-edited", text: textValue, model: modelValue };
    }
    if (conflict) conflicts.push(conflict);
    else if (textChanged && !modelChanged) textChanges.push({ id, kind: !textValue ? "delete-relationship" : (!base ? "add-relationship" : "update-relationship") });
    else if (modelChanged && !textChanged) modelChanges.push({ id, kind: !modelValue ? "delete-relationship" : (!base ? "add-relationship" : "update-relationship") });
    relationDecisions.push({ id, base, text: textValue, model: modelValue, textChanged, modelChanged, conflict });
  }

  return {
    schemaId,
    parentId,
    schemaName: schema.name,
    modelFingerprint: JSON.stringify(createTextSyncBaseline(model, schemaId, { parentId })),
    parsed,
    errors,
    conflicts,
    fragmentDecisions,
    relationDecisions,
    baseOrder,
    textOrder,
    modelOrder,
    textOrderChanged,
    modelOrderChanged,
    textChanges,
    modelChanges
  };
}

function chooseRecord(decision, choices, isRelation = false) {
  if (decision.conflict) {
    const choice = choices[decision.id];
    if (choice === "text") return clone(decision.text);
    if (choice === "model") return clone(decision.model);
    if (choice && typeof choice === "object" && choice.strategy === "merge" && !isRelation) {
      const source = decision.text || decision.model;
      if (!source || typeof choice.text !== "string") throw new Error(`Для конфликта ${decision.id} нужен текст обеих сторон или готовый текст объединения`);
      return { ...clone(source), text: choice.text };
    }
    throw new Error(`Не выбрано разрешение конфликта: ${decision.id}`);
  }
  if (decision.textChanged && !decision.modelChanged) return clone(decision.text);
  if (decision.modelChanged && !decision.textChanged) return clone(decision.model);
  return clone(decision.model || decision.text || decision.base);
}

function mergeOrder(primary, secondary, finalIds) {
  const allowed = new Set(finalIds);
  const result = primary.filter((id, index) => allowed.has(id) && primary.indexOf(id) === index);
  for (let i = 0; i < secondary.length; i++) {
    const id = secondary[i];
    if (!allowed.has(id) || result.includes(id)) continue;
    let next = null;
    for (let j = i + 1; j < secondary.length; j++) {
      if (result.includes(secondary[j])) { next = secondary[j]; break; }
    }
    if (next) result.splice(result.indexOf(next), 0, id);
    else {
      let previous = null;
      for (let j = i - 1; j >= 0; j--) {
        if (result.includes(secondary[j])) { previous = secondary[j]; break; }
      }
      if (previous) result.splice(result.indexOf(previous) + 1, 0, id);
      else result.push(id);
    }
  }
  for (const id of finalIds) if (!result.includes(id)) result.push(id);
  return result;
}

export function applyTextSyncPlan(model, plan, options = {}) {
  if (plan.errors?.length) throw new Error("Текст не прошёл проверку: " + plan.errors.join("; "));
  const choices = options.choices || {};
  const unresolved = (plan.conflicts || []).filter(conflict =>
    conflict.id === "__order__" ? !["text", "model"].includes(choices.__order__) : !choices[conflict.id]
  );
  if (unresolved.length) throw new Error("Сначала разрешите конфликты: " + unresolved.map(item => item.id).join(", "));
  const schema = requireSchema(model, plan.schemaId);
  const currentFingerprint = JSON.stringify(createTextSyncBaseline(model, plan.schemaId, { parentId: plan.parentId }));
  if (plan.modelFingerprint && currentFingerprint !== plan.modelFingerprint) {
    throw new Error("Модель изменилась после анализа; пересчитайте сравнение перед применением");
  }
  const next = clone(model);

  const chosenFragments = plan.fragmentDecisions.map(decision => chooseRecord(decision, choices)).filter(Boolean);
  const chosenById = new Map(chosenFragments.map(item => [item.id, item]));
  const primaryOrder = choices.__order__ === "text" ? plan.textOrder
    : choices.__order__ === "model" ? plan.modelOrder
      : (plan.textOrderChanged && !plan.modelOrderChanged ? plan.textOrder
        : (plan.modelOrderChanged && !plan.textOrderChanged ? plan.modelOrder : plan.textOrder));
  const secondaryOrder = primaryOrder === plan.textOrder ? plan.modelOrder : plan.textOrder;
  const orderedIds = mergeOrder(primaryOrder, secondaryOrder, [...chosenById.keys()]);
  const currentGroup = groupNodes(next, plan.schemaId, plan.parentId);
  const currentGroupIds = new Set(currentGroup.map(node => node.id));
  const deletedNodeIds = [...currentGroupIds].filter(id => !chosenById.has(id));
  if (deletedNodeIds.length > 0 && options.confirmDeletes !== true) {
    throw new Error(`Удаление узлов требует подтверждения (confirmDeletes: true): ${deletedNodeIds.join(", ")}`);
  }

  const finalNodes = orderedIds.map(id => {
    const record = chosenById.get(id);
    const existing = next.nodes.find(node => node.id === id);
    if (existing) {
      if (existing.schemaId !== plan.schemaId || existing.parentId !== plan.parentId || existing.type === "container") {
        throw new Error(`ID ${id} уже занят объектом вне текущей текстовой области`);
      }
      return { ...existing, content: record.text, updatedAt: now() };
    }
    return {
      id,
      schemaId: plan.schemaId,
      parentId: plan.parentId ?? schema.parentNodeId ?? null,
      type: "note",
      content: record.text,
      attributes: {},
      provenance: { kind: "manual" },
      branchIds: [],
      layerIds: [],
      createdAt: now(),
      updatedAt: now()
    };
  });

  const groupSet = new Set(currentGroup.map(node => node.id));
  let insertAt = next.nodes.findIndex(node => groupSet.has(node.id));
  if (insertAt < 0) insertAt = next.nodes.length;
  const keptNodes = next.nodes.filter(node => !groupSet.has(node.id));
  keptNodes.splice(Math.min(insertAt, keptNodes.length), 0, ...finalNodes);
  next.nodes = keptNodes;

  const chosenRelations = plan.relationDecisions.map(decision => chooseRecord(decision, choices, true)).filter(Boolean);
  const finalNodeIds = new Set(next.nodes.map(node => node.id));
  const invalidRelations = chosenRelations.filter(relation => !finalNodeIds.has(relation.fromId) || !finalNodeIds.has(relation.toId));
  const deletedSet = new Set(deletedNodeIds);
  const unexpectedDangling = invalidRelations.filter(relation =>
    (!finalNodeIds.has(relation.fromId) && !deletedSet.has(relation.fromId)) ||
    (!finalNodeIds.has(relation.toId) && !deletedSet.has(relation.toId))
  );
  if (unexpectedDangling.length) {
    throw new Error("Связь ссылается на неизвестный узел: " + unexpectedDangling.map(item => item.id).join(", "));
  }
  const invalidIds = new Set(invalidRelations.map(relation => relation.id));
  const finalRelations = chosenRelations.filter(relation => !invalidIds.has(relation.id));
  const currentRelations = next.relationships.filter(relation => relation.schemaId === plan.schemaId);
  const currentRelationIds = new Set(currentRelations.map(relation => relation.id));
  const finalRelationIds = new Set(finalRelations.map(relation => relation.id));
  const removedRelationshipIds = [...currentRelationIds].filter(id => !finalRelationIds.has(id));
  for (const relation of invalidRelations) if (!removedRelationshipIds.includes(relation.id)) removedRelationshipIds.push(relation.id);
  if ((removedRelationshipIds.length || deletedNodeIds.length) && options.confirmDeletes !== true) {
    throw new Error("Удаление связей требует подтверждения (confirmDeletes: true)");
  }

  const finalRelationObjects = finalRelations.map(record => {
    const existing = next.relationships.find(relation => relation.id === record.id);
    if (existing && existing.schemaId !== plan.schemaId) throw new Error(`ID связи ${record.id} уже занят в другой схеме`);
    if (record.fromId === record.toId) throw new Error(`Связь ${record.id} не может соединять узел с самим собой`);
    const fromNode = next.nodes.find(node => node.id === record.fromId);
    const toNode = next.nodes.find(node => node.id === record.toId);
    if (!fromNode || !toNode || fromNode.schemaId !== plan.schemaId || toNode.schemaId !== plan.schemaId) {
      throw new Error(`Связь ${record.id} должна соединять два узла текущей схемы`);
    }
    if (existing) {
      return {
        ...existing,
        fromId: record.fromId,
        toId: record.toId,
        type: record.type,
        direction: record.direction,
        label: record.label,
        attributes: { ...(existing.attributes || {}), fromSide: record.fromSide, toSide: record.toSide },
        updatedAt: now()
      };
    }
    return {
      id: record.id,
      schemaId: plan.schemaId,
      fromId: record.fromId,
      toId: record.toId,
      type: record.type,
      direction: record.direction,
      label: record.label,
      attributes: { fromSide: record.fromSide, toSide: record.toSide },
      provenance: { kind: "manual" },
      createdAt: now(),
      updatedAt: now()
    };
  });
  next.relationships = next.relationships.filter(relation => relation.schemaId !== plan.schemaId).concat(finalRelationObjects);

  for (const view of Object.values(next.views || {})) {
    for (const state of Object.values(view.schemas || {})) {
      for (const id of deletedNodeIds) delete state.placements?.[id];
      for (const id of removedRelationshipIds) delete state.relationshipStyles?.[id];
    }
  }
  next.updatedAt = now();
  return {
    model: next,
    text: serializeAnchoredText(next, plan.schemaId, { parentId: plan.parentId }),
    baseline: createTextSyncBaseline(next, plan.schemaId, { parentId: plan.parentId }),
    deletedNodeIds,
    removedRelationshipIds
  };
}
