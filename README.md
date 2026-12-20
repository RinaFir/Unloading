# Ploskost

> **АКТУАЛЬНАЯ РАБОЧАЯ ВЕРСИЯ — v11.**  
> Единственный актуальный редактор проекта: **[ploskost_dorabotka_interactions_v11.html](./ploskost_dorabotka_interactions_v11.html)**.  
> Рабочий репозиторий: **RinaFir/Unloading**, ветка **main**.  
> Открытая версия: https://rinafir.github.io/Unloading/ploskost_dorabotka_interactions_v11.html

## Важно о версиях

Файлы и документация v12 в этом репозитории — экспериментальная/историческая ветка разработки, **неактуальная для текущей работы**. Они не являются основной реализацией Ploskost и не должны использоваться как источник истины при проверке, исправлении или развитии редактора.

В частности, `ploskost_editor_v12.html`, `ploskost_editor_v12_navigation_v3.html`, `editor_v12.mjs`, модули `core/*`, `navigation_ui_v2.mjs` и `text_sync_ui_v2.mjs` относятся к отдельному эксперименту v12. Их наличие в репозитории не меняет того, что рабочая версия — v11.

**Все задачи, проверки и изменения пользовательского редактора Ploskost выполняются относительно `ploskost_dorabotka_interactions_v11.html` в ветке `main`.** Не подменять её v12 и не переносить в неё предположения о функциях v12 без отдельного согласования.

## Запуск актуальной версии

Из корня репозитория:

```bash
python -m http.server 8000
```

Открыть http://localhost:8000/ploskost_dorabotka_interactions_v11.html.

## Исторические материалы v12

Нижеописанные материалы сохранены для истории разработки и не описывают текущий пользовательский редактор v11:

- `CANONICAL_MODEL_V1.md`, `EDITING_OPERATIONS_V1.md`, `EDITING_OPERATIONS_V2.md`
- `HTML_EXPORT_V1.md`, `NAVIGATION_UI_V2.md`
- `TEXT_SYNC_V1.md`, `TEXT_SYNC_UI_V1.md`, `VIEWS_AND_SCALING_V1.md`
- `ploskost_editor_v12.html`, `ploskost_editor_v12_navigation_v3.html` и связанные с ними модули.

