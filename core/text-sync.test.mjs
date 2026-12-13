import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTextSync,
  applyTextSyncPlan,
  createTextSyncBaseline,
  parseAnchoredText,
  serializeAnchoredText
} from './text-sync.mjs';

function makeModel(contents = [['a', 'Alpha'], ['b', 'Beta'], ['c', 'Gamma']]) {
  return {
    modelVersion: 1,
    id: 'model-1',
    name: 'Root',
    schemas: [{ id: 'schema-1', name: 'Root', parentNodeId: null }],
    nodes: contents.map(([id, content]) => ({
      id, schemaId: 'schema-1', parentId: null, type: 'note', content,
      attributes: { keep: id }, provenance: { kind: 'manual' }, branchIds: [], layerIds: [],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
    })),
    relationships: contents.length >= 2 ? [{
      id: 'rel-1', schemaId: 'schema-1', fromId: contents[0][0], toId: contents[1][0],
      type: 'depends', direction: 'bidirectional', label: 'uses',
      attributes: { fromSide: 'left', toSide: 'right', custom: true },
      provenance: { kind: 'manual' }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z'
    }] : [],
    views: { graph: { schemas: { 'schema-1': { placements: { a: { x: 10 }, b: { x: 20 } }, relationshipStyles: { 'rel-1': { dashed: true } } } } } }
  };
}

const schemaId = 'schema-1';
const baseline = model => createTextSyncBaseline(model, schemaId);
const textOf = model => serializeAnchoredText(model, schemaId);

function orderedText(ids, labels = { a: 'Alpha', b: 'Beta', c: 'Gamma' }, relations = []) {
  return [
    `[[СХЕМА:Root|id=${schemaId}]]`, '',
    ...ids.flatMap(id => [`<!--ploskost:block id=${id}-->`, labels[id] ?? '', '']),
    ...relations
  ].join('\n').trim();
}

test('anchored roundtrip preserves note IDs and relation identity', () => {
  const model = makeModel();
  const text = textOf(model);
  const parsed = parseAnchoredText(text, { idFactory: () => 'generated' });
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.fragments.map(item => item.id), ['a', 'b', 'c']);
  assert.equal(parsed.relationships[0].id, 'rel-1');
  const plan = analyzeTextSync({ model, baseline: baseline(model), text });
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.textChanges, []);
  assert.deepEqual(plan.modelChanges, []);
  const result = applyTextSyncPlan(model, plan);
  assert.deepEqual(result.baseline.fragments.map(item => item.id), ['a', 'b', 'c']);
  assert.equal(result.model.relationships[0].id, 'rel-1');
  assert.equal(result.model.relationships[0].type, 'depends');
});

test('text-only update changes content but preserves model metadata and links', () => {
  const model = makeModel();
  const base = baseline(model);
  const text = textOf(model).replace('Alpha', 'Alpha from text');
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.textChanges.some(item => item.id === 'a' && item.kind === 'update'));
  const result = applyTextSyncPlan(model, plan);
  const node = result.model.nodes.find(item => item.id === 'a');
  assert.equal(node.content, 'Alpha from text');
  assert.equal(node.attributes.keep, 'a');
  assert.equal(result.model.relationships[0].id, 'rel-1');
});

test('model-only update is projected back into text without overwriting the model', () => {
  const model = makeModel();
  const base = baseline(model);
  const text = textOf(model);
  model.nodes.find(item => item.id === 'b').content = 'Beta from model';
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.modelChanges.some(item => item.id === 'b' && item.kind === 'update'));
  const result = applyTextSyncPlan(model, plan);
  assert.match(result.text, /Beta from model/);
  assert.equal(result.model.nodes.find(item => item.id === 'b').content, 'Beta from model');
});

test('divergent edits are not applied until the user chooses a side or a merge', () => {
  const model = makeModel();
  const base = baseline(model);
  const text = textOf(model).replace('Alpha', 'Text version');
  model.nodes.find(item => item.id === 'a').content = 'Model version';
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.conflicts.some(item => item.id === 'a' && item.kind === 'both-edited'));
  assert.throws(() => applyTextSyncPlan(model, plan), /разрешите конфликты/);
  const textWins = applyTextSyncPlan(model, plan, { choices: { a: 'text' } });
  assert.equal(textWins.model.nodes.find(item => item.id === 'a').content, 'Text version');
  const merged = applyTextSyncPlan(model, plan, { choices: { a: { strategy: 'merge', text: 'Combined version' } } });
  assert.equal(merged.model.nodes.find(item => item.id === 'a').content, 'Combined version');
});

test('text deletion requires confirmation and removes dependent relations and view state', () => {
  const model = makeModel();
  const base = baseline(model);
  const text = orderedText(['a', 'c']);
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.textChanges.some(item => item.id === 'b' && item.kind === 'delete'));
  assert.throws(() => applyTextSyncPlan(model, plan), /confirmDeletes/);
  const result = applyTextSyncPlan(model, plan, { confirmDeletes: true });
  assert.deepEqual(result.deletedNodeIds, ['b']);
  assert.deepEqual(result.removedRelationshipIds, ['rel-1']);
  assert.equal(result.model.nodes.some(item => item.id === 'b'), false);
  assert.equal(result.model.relationships.length, 0);
  assert.equal(result.model.views.graph.schemas[schemaId].placements.b, undefined);
  assert.equal(result.model.views.graph.schemas[schemaId].relationshipStyles['rel-1'], undefined);
});

test('text-side reorder moves notes without changing their IDs', () => {
  const model = makeModel();
  model.relationships = [];
  const plan = analyzeTextSync({ model, baseline: baseline(model), text: orderedText(['b', 'a', 'c']) });
  assert.ok(plan.textChanges.some(item => item.kind === 'move'));
  const result = applyTextSyncPlan(model, plan);
  assert.deepEqual(result.model.nodes.map(item => item.id), ['b', 'a', 'c']);
});

test('model-side reorder refreshes the text projection', () => {
  const model = makeModel();
  model.relationships = [];
  const base = baseline(model);
  const text = textOf(model);
  model.nodes = [model.nodes[2], model.nodes[0], model.nodes[1]];
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.modelChanges.some(item => item.kind === 'move'));
  const result = applyTextSyncPlan(model, plan);
  assert.deepEqual(parseAnchoredText(result.text).fragments.map(item => item.id), ['c', 'a', 'b']);
});

test('concurrent incompatible reorders produce an explicit conflict', () => {
  const model = makeModel();
  model.relationships = [];
  const base = baseline(model);
  model.nodes = [model.nodes[0], model.nodes[2], model.nodes[1]];
  const plan = analyzeTextSync({ model, baseline: base, text: orderedText(['b', 'a', 'c']) });
  assert.ok(plan.conflicts.some(item => item.id === '__order__' && item.kind === 'concurrent-reorder'));
  assert.throws(() => applyTextSyncPlan(model, plan), /__order__/);
  const result = applyTextSyncPlan(model, plan, { choices: { __order__: 'text' } });
  assert.deepEqual(result.model.nodes.map(item => item.id), ['b', 'a', 'c']);
});

test('split keeps the original ID for the first paragraph and creates a new note for the second', () => {
  const model = makeModel([['a', 'Alpha']]);
  const base = baseline(model);
  const text = orderedText(['a'], { a: 'First half\n\nSecond half' });
  const plan = analyzeTextSync({ model, baseline: base, text, idFactory: () => 'split-note' });
  assert.ok(plan.textChanges.some(item => item.id === 'split-note' && item.kind === 'add'));
  const result = applyTextSyncPlan(model, plan);
  assert.deepEqual(result.model.nodes.map(item => [item.id, item.content]), [['a', 'First half'], ['split-note', 'Second half']]);
});

test('merge keeps the surviving anchor and confirms deletion of the merged-away note', () => {
  const model = makeModel([['a', 'Alpha'], ['b', 'Beta']]);
  const base = baseline(model);
  const text = orderedText(['a'], { a: 'Alpha + Beta' });
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.textChanges.some(item => item.id === 'b' && item.kind === 'delete'));
  assert.throws(() => applyTextSyncPlan(model, plan), /confirmDeletes/);
  const result = applyTextSyncPlan(model, plan, { confirmDeletes: true });
  assert.deepEqual(result.model.nodes.map(item => [item.id, item.content]), [['a', 'Alpha + Beta']]);
});

test('legacy note block markers remain readable', () => {
  const parsed = parseAnchoredText('[[СХЕМА:Root|id=schema-1]]\n[[БЛОК:Old|id=legacy-1|kind=note]]Old text[[/БЛОК]]');
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.fragments, [{ id: 'legacy-1', text: 'Old text' }]);
});

test('duplicate anchors are rejected before any model change', () => {
  const model = makeModel([['a', 'Alpha']]);
  const text = orderedText(['a', 'a']);
  const plan = analyzeTextSync({ model, baseline: baseline(model), text });
  assert.ok(plan.errors.some(error => /Повторяется ID/.test(error)));
  assert.throws(() => applyTextSyncPlan(model, plan), /не прошёл проверку/);
  assert.equal(model.nodes[0].content, 'Alpha');
});

test('text-side relationship edits preserve the relation ID and model metadata', () => {
  const model = makeModel([['a', 'Alpha'], ['b', 'Beta']]);
  const base = baseline(model);
  const text = textOf(model).replace('relationType=depends', 'relationType=blocks');
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.textChanges.some(item => item.id === 'rel-1' && item.kind === 'update-relationship'));
  const result = applyTextSyncPlan(model, plan);
  assert.equal(result.model.relationships[0].type, 'blocks');
  assert.equal(result.model.relationships[0].id, 'rel-1');
  assert.equal(result.model.relationships[0].attributes.custom, true);
});

test('independent relationship edits produce a conflict instead of overwriting either side', () => {
  const model = makeModel([['a', 'Alpha'], ['b', 'Beta']]);
  const base = baseline(model);
  const text = textOf(model).replace('relationType=depends', 'relationType=blocks');
  model.relationships[0].type = 'requires';
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.ok(plan.conflicts.some(item => item.id === 'rel-1' && item.kind === 'relationship-both-edited'));
  assert.throws(() => applyTextSyncPlan(model, plan), /rel-1/);
  const result = applyTextSyncPlan(model, plan, { choices: { 'rel-1': 'text' } });
  assert.equal(result.model.relationships[0].type, 'blocks');
});

test('unanchored paragraphs become new fragments with fresh stable IDs', () => {
  const model = makeModel([['a', 'Alpha']]);
  const base = baseline(model);
  const text = `[[СХЕМА:Root|id=${schemaId}]]\n\nNew paragraph\n\n<!--ploskost:block id=a-->\nAlpha`;
  const plan = analyzeTextSync({ model, baseline: base, text, idFactory: () => 'new-from-text' });
  assert.ok(plan.textChanges.some(item => item.id === 'new-from-text' && item.kind === 'add'));
  const result = applyTextSyncPlan(model, plan);
  assert.deepEqual(result.model.nodes.map(item => [item.id, item.content]), [['new-from-text', 'New paragraph'], ['a', 'Alpha']]);
});

test('nested container markers are rejected by the flat-scope synchronizer', () => {
  const parsed = parseAnchoredText('[[БЛОК:Area|id=area|kind=container|childId=child]]\n<!--ploskost:block id=a-->\nAlpha\n[[/БЛОК]]');
  assert.ok(parsed.errors.some(error => /вложенного уровня/.test(error)));
});

test('a model change after analysis invalidates the plan instead of applying stale data', () => {
  const model = makeModel([['a', 'Alpha']]);
  const plan = analyzeTextSync({ model, baseline: baseline(model), text: textOf(model).replace('Alpha', 'Text edit') });
  model.nodes[0].content = 'Concurrent model edit';
  assert.throws(() => applyTextSyncPlan(model, plan), /изменилась после анализа/);
  assert.equal(model.nodes[0].content, 'Concurrent model edit');
});

test('a new relation with unknown endpoints is rejected', () => {
  const model = makeModel([['a', 'Alpha']]);
  model.relationships = [];
  const base = baseline(model);
  const text = `${textOf(model)}\n\n[[СВЯЗЬ:a->missing|id=bad-rel|type=one]]`;
  const plan = analyzeTextSync({ model, baseline: base, text });
  assert.throws(() => applyTextSyncPlan(model, plan), /неизвестный узел/);
});
