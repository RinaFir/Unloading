> **СТАТУС: ИСТОРИЧЕСКИЙ / НЕАКТУАЛЬНЫЙ МАТЕРИАЛ.** Этот документ относится к экспериментам и/или проектированию v12 и не описывает текущий рабочий редактор Ploskost. Актуальная реализация — [`ploskost_dorabotka_interactions_v11.html`](./ploskost_dorabotka_interactions_v11.html) в репозитории `RinaFir/Unloading`, ветка `main`. При проверке и изменении проекта ориентироваться на v11, а не на описанные ниже версии, интерфейсы или модули.

---

# Ploskost — conflict-aware text sync v1

**Status:** domain-layer prototype on `ploskost/issue-7-text-sync`. The v11 HTML editor is not wired to this module yet.

## Scope

The synchronizer works on one sibling group at a time: a `schemaId` plus its `parentId`. It syncs non-container nodes in that group as anchored text fragments. This keeps hierarchy ownership in the canonical model and prevents a flat text edit from silently moving a node between parents.

The existing v11 anchor remains unchanged:

```html
<!--ploskost:block id=NOTE_ID-->
```

The serializer also emits the existing `[[СХЕМА:...|id=...]]` header and `[[СВЯЗЬ:...]]` directives. Older note blocks (`[[БЛОК:...|id=...|kind=note]]`) are accepted on import. Container markers are rejected by this flat-scope API; nested levels must be synchronized separately.

## API

```js
import {
  createTextSyncBaseline,
  serializeAnchoredText,
  analyzeTextSync,
  applyTextSyncPlan
} from "./text-sync.mjs";

// Persist this baseline as the last agreed state alongside the text.
const baseline = createTextSyncBaseline(model, schemaId, { parentId: null });
const text = serializeAnchoredText(model, schemaId, { parentId: null });

const plan = analyzeTextSync({ model, baseline, text, schemaId });
// Render plan.conflicts and require an explicit choice before applying.
const result = applyTextSyncPlan(model, plan, {
  choices: { nodeId: "text", "__order__": "model" },
  confirmDeletes: true
});

// Persist these three values together as one transaction.
// result.model, result.text, result.baseline
```

`analyzeTextSync` compares the current text and model against the last agreed baseline. One-sided edits are planned for the changed side. Divergent edits on the same node or relationship become conflicts; incompatible concurrent reorders create the special `__order__` conflict. `applyTextSyncPlan` refuses unresolved conflicts and also refuses a stale plan if the model changed after analysis.

For a content conflict, `choices[id]` can be `"text"`, `"model"`, or `{ strategy: "merge", text: "..." }`. For a concurrent reorder, `choices.__order__` must be `"text"` or `"model"`.

## Safety and identity

- An existing anchor keeps its node ID when text changes or moves within the same sibling group.
- An unanchored paragraph becomes a new node with a new ID.
- Multiple paragraphs after one anchor are treated as a split: the first keeps the anchor ID, later paragraphs become new nodes.
- A merge is represented by keeping one anchor, combining the text, and removing the other anchor. Deletion requires `confirmDeletes: true`.
- Deleting a node removes relationships that would otherwise dangle and clears its view placement. The result lists `deletedNodeIds` and `removedRelationshipIds`.
- Relationship IDs are retained. Text-side and model-side relationship edits are diffed independently and conflicting edits are not applied automatically.
- Duplicate anchors, malformed links, unknown link endpoints, nested container markers, and stale plans are rejected before a model is returned.
- Existing node attributes, provenance, branch/layer membership, and view data are preserved for surviving nodes.

## Known limits of this slice

- No editor UI or automatic persistence integration yet. The caller must store the baseline and persist model/text/baseline atomically.
- Synchronization is per sibling group; moving a node between parents or schemas is intentionally out of scope.
- Container markers and nested schema bodies must be handled by a higher-level recursive editor, not this flat-scope module.
- Anchors remain visible in the text source, as in v11.
- Browser-level interaction tests are still required after UI integration.
