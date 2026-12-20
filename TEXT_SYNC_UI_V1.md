> **СТАТУС: ИСТОРИЧЕСКИЙ / НЕАКТУАЛЬНЫЙ МАТЕРИАЛ.** Этот документ относится к экспериментам и/или проектированию v12 и не описывает текущий рабочий редактор Ploskost. Актуальная реализация — [`ploskost_dorabotka_interactions_v11.html`](./ploskost_dorabotka_interactions_v11.html) в репозитории `RinaFir/Unloading`, ветка `main`. При проверке и изменении проекта ориентироваться на v11, а не на описанные ниже версии, интерфейсы или модули.

---

# Text Sync UI v1

## Назначение

`tools/ploskost/text_sync_ui_v1.mjs` connects the conflict-aware text-sync core to the v11 editor without replacing the existing recursive structure editor.

## Как пользоваться

1. Open a scheme in the v11 editor and navigate to the level to synchronize.
2. Select **Синхронизация**. The editor opens the last agreed text baseline for that root/level.
3. Edit anchored paragraphs. The panel shows text-side changes, model-side changes and conflicts separately.
4. Choose **Применить текст**, **Оставить модель** or a manual merge for every conflict.
5. Confirm deletions explicitly, then apply. The editor replaces the legacy scheme from the canonical result and refreshes the baseline.

The baseline is stored in browser `localStorage` under a key containing the root and active schema IDs. Existing IDs and view placements are retained; newly created notes are placed below the current blocks.

## Scope and safety

- Synchronization is scoped to direct note siblings and relationships in the active schema. Container blocks and nested schema bodies remain in the existing **Текст ↔ структура** editor; they are not flattened or deleted by this UI.
- Text and model are compared against the last agreed baseline. Divergent edits require an explicit side choice or manual text merge.
- Deleting a note or relationship from the text requires a separate confirmation.
- Legacy `[[БЛОК:...]]` note markers remain readable by the core parser. Container markers are intentionally out of scope for this flat-level synchronizer.
- If browser storage is unavailable, synchronization still works for the open session, but the baseline cannot survive closing/reloading the editor.

## Automated coverage

`node --test tools/ploskost/core/text-sync-ui.test.mjs` covers baseline persistence, text-only/model-only changes, conflict choices, confirmed deletion and dangling-link cleanup, deterministic IDs, placement of new notes, and nested-level scoping.
