import test from "node:test";
import assert from "node:assert/strict";
import { fromLegacyScheme } from "./model.mjs";
import {
  analyzeTextSyncSession,
  applyTextSyncSession,
  createStableTextIdFactory,
  createTextSyncSession,
  persistTextSyncBaseline,
  serializeBaselineText
} from "../src/scripts/features/text-sync/text-sync-ui-v1.mjs";

function makeScheme() {
  return {
    id: "schema-root",
    name: "Root",
    blocks: [
      { id: "a", x: 20, y: 30, w: 220, h: 100, text: "Alpha", color: "#aaaaaa", style: { fontSize: 17 } },
      { id: "b", x: 280, y: 30, w: 220, h: 100, text: "Beta" }
    ],
    connections: [
      { id: "rel-1", fromId: "a", toId: "b", type: "two", label: "uses", fromSide: "left", toSide: "right" }
    ],
    strokes: []
  };
}

function makeStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    values
  };
}

test("session stores and restores a baseline per root and active schema", () => {
  const root = makeScheme();
  const storage = makeStorage();
  const first = createTextSyncSession(root, root, { storage });
  assert.equal(first.restored, false);
  assert.equal(first.persisted, true);
  assert.ok(storage.values.has(first.storageKey));

  const changed = structuredClone(root);
  changed.blocks[0].text = "Changed in model";
  const second = createTextSyncSession(changed, changed, { storage });
  assert.equal(second.restored, true);
  assert.equal(second.baseline.fragments[0].text, "Alpha");
  const { plan } = analyzeTextSyncSession(changed, second, serializeBaselineText(fromLegacyScheme(root), second.baseline));
  assert.ok(plan.modelChanges.some(item => item.id === "a" && item.kind === "update"));
});

test("text-only edits update the legacy scheme while preserving IDs, links and layout", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: makeStorage() });
  const model = fromLegacyScheme(root);
  const text = serializeBaselineText(model, session.baseline).replace("Alpha", "Alpha from text");
  const result = applyTextSyncSession(root, session, text);

  assert.equal(result.rootScheme.blocks[0].text, "Alpha from text");
  assert.equal(result.rootScheme.blocks[0].id, "a");
  assert.equal(result.rootScheme.blocks[0].x, 20);
  assert.equal(result.rootScheme.blocks[0].style.fontSize, 17);
  assert.equal(result.rootScheme.connections[0].id, "rel-1");
  assert.equal(result.rootScheme.connections[0].type, "two");
  assert.equal(result.baseline.fragments[0].text, "Alpha from text");
});

test("model-only edits are projected into the text without changing the model value", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: makeStorage() });
  const changed = structuredClone(root);
  changed.blocks[0].text = "Alpha from model";
  const text = serializeBaselineText(fromLegacyScheme(root), session.baseline);
  const { plan } = analyzeTextSyncSession(changed, session, text);
  assert.ok(plan.modelChanges.some(item => item.id === "a" && item.kind === "update"));

  const result = applyTextSyncSession(changed, session, text);
  assert.match(result.text, /Alpha from model/);
  assert.equal(result.rootScheme.blocks[0].text, "Alpha from model");
});

test("divergent edits require an explicit choice before applying", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: makeStorage() });
  const changed = structuredClone(root);
  changed.blocks[0].text = "Model version";
  const text = serializeBaselineText(fromLegacyScheme(root), session.baseline).replace("Alpha", "Text version");
  const { plan } = analyzeTextSyncSession(changed, session, text);
  assert.ok(plan.conflicts.some(item => item.id === "a" && item.kind === "both-edited"));
  assert.throws(() => applyTextSyncSession(changed, session, text), /разрешите конфликты/);

  const result = applyTextSyncSession(changed, session, text, { choices: { a: "text" } });
  assert.equal(result.rootScheme.blocks[0].text, "Text version");
});

test("text deletion requires confirmation and removes dangling relations", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: makeStorage() });
  const model = fromLegacyScheme(root);
  const text = serializeBaselineText(model, session.baseline)
    .replace("<!--ploskost:block id=b-->\nBeta\n", "");

  assert.throws(() => applyTextSyncSession(root, session, text), /confirmDeletes/);
  const result = applyTextSyncSession(root, session, text, { confirmDeletes: true });
  assert.deepEqual(result.rootScheme.blocks.map(block => block.id), ["a"]);
  assert.equal(result.rootScheme.connections.length, 0);
  assert.deepEqual(result.deletedNodeIds, ["b"]);
  assert.deepEqual(result.removedRelationshipIds, ["rel-1"]);
});

test("new text paragraphs receive repeatable IDs and non-overlapping placements", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: makeStorage() });
  const model = fromLegacyScheme(root);
  const baselineText = serializeBaselineText(model, session.baseline);
  const text = baselineText.replace("Alpha", "Alpha\n\nNew note");

  const first = analyzeTextSyncSession(root, session, text);
  const second = analyzeTextSyncSession(root, session, text);
  const firstId = first.plan.parsed.fragments.find(item => item.text === "New note").id;
  const secondId = second.plan.parsed.fragments.find(item => item.text === "New note").id;
  assert.equal(firstId, secondId);

  const result = applyTextSyncSession(root, session, text);
  const added = result.rootScheme.blocks.find(block => block.id === firstId);
  assert.equal(added.text, "New note");
  assert.ok(added.y >= 180);
  assert.ok(added.x >= 0);
});

test("nested active levels keep their parent and synchronize only their own notes", () => {
  const root = {
    id: "root",
    name: "Root",
    blocks: [{
      id: "container",
      text: "Subsystem",
      x: 10, y: 20, w: 250, h: 120,
      childSchema: {
        id: "child",
        name: "Child",
        blocks: [{ id: "inside", x: 30, y: 40, w: 220, h: 100, text: "Inside note" }],
        connections: [],
        strokes: []
      }
    }],
    connections: [],
    strokes: []
  };
  const storage = makeStorage();
  const session = createTextSyncSession(root, root.blocks[0].childSchema, { storage });
  assert.equal(session.schemaId, "child");
  assert.equal(session.parentId, "container");

  const model = fromLegacyScheme(root);
  const text = serializeBaselineText(model, session.baseline).replace("Inside note", "Updated inside");
  const result = applyTextSyncSession(root, session, text);
  assert.equal(result.rootScheme.blocks[0].id, "container");
  assert.equal(result.rootScheme.blocks[0].childSchema.blocks[0].id, "inside");
  assert.equal(result.rootScheme.blocks[0].childSchema.blocks[0].text, "Updated inside");
});

test("stable text IDs are deterministic for the same source", () => {
  const first = createStableTextIdFactory("same text");
  const second = createStableTextIdFactory("same text");
  assert.equal(first("node"), second("node"));
});

test("baseline persistence reports unavailable storage without losing the in-memory baseline", () => {
  const root = makeScheme();
  const session = createTextSyncSession(root, root, { storage: null });
  const baseline = structuredClone(session.baseline);
  assert.equal(persistTextSyncBaseline(session, baseline, null), false);
  assert.deepEqual(session.baseline, baseline);
  assert.equal(session.persisted, false);
});
