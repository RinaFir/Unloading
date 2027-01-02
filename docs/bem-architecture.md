# BEM-архитектура Ploskost

> Документ описывает целевую архитектуру и фактические этапы ветки `refactor/bem-architecture`. Неотмеченные целевые файлы не считаются реализованными.
>
> Источник аудита: `ploskost_dorabotka_interactions_v11.html`, ветка `refactor/bem-architecture`, blob `fc3834952af35f5fcbc22d184cc2e4fd0614f0cd`.

## 1. Цели и неизменяемые ограничения

1. Разделить интерфейс, стили, состояние, бизнес-логику и инфраструктурные операции.
2. Применять BEM к CSS-классам: `block`, `block__element`, `block--modifier`.
3. Не использовать ID как стилистические селекторы. Существующие ID пока сохранить: на них завязаны JS, обработчики, SVG и тестируемые DOM-точки.
4. Не менять поведение приложения во время механического переименования CSS-классов.
5. Не смешивать рефакторинг архитектуры с исправлением логики импорта, экспорта, размещения, выделения или связей.
6. Не создавать «универсальный» блок с десятками несвязанных элементов. Блок соответствует самостоятельному компоненту/ответственности.
7. Не вводить каскадные имена вроде `.app__toolbar__button`: вложенность DOM не определяет имя BEM-элемента.
8. Не переименовывать классы, которые относятся к импортируемым/экспортируемым данным или внешнему формату, без отдельной проверки совместимости.

## 2. Целевая структура проекта

Предлагаемая структура исходников:

```text
Unloading/
├── ploskost_dorabotka_interactions_v11.html  # собранная deploy-страница; GitHub Pages
├── src/
│   ├── styles/
│   │   ├── base.css
│   │   ├── layout/
│   │   │   ├── topbar.css
│   │   │   └── workspace.css
│   │   ├── components/
│   │   │   ├── toolbar.css
│   │   │   ├── viewport-controls.css
│   │   │   ├── workspace-readout.css
│   │   │   ├── connection-actions.css
│   │   │   └── block-card.css
│   │   └── features/
│   │       └── overlays.css
│   └── scripts/
│       ├── app-v11.mjs
│       ├── model/
│       │   ├── legacy-scheme.mjs
│       │   ├── legacy-scheme.test.mjs
│       │   ├── connection-geometry.mjs
│       │   └── connection-geometry.test.mjs
│       ├── utils/
│       │   ├── text.mjs
│       │   ├── text.test.mjs
│       │   ├── math.mjs
│       │   └── math.test.mjs
│       └── features/
│           ├── import/
│           │   ├── import-parsers.mjs
│           │   └── import-parsers.test.mjs
│           ├── appearance/
│           │   ├── appearance-themes.js
│           │   └── appearance-runtime.js
│           └── text-sync/
│               └── text-sync-ui-v1.mjs
├── core/
│   │   │   ├── state.js                      # единое состояние и доступ к нему
│   │   │   ├── events.js                     # внутренняя шина событий (если нужна)
│   │   │   ├── history.js                    # undo/redo
│   │   │   └── ids.js                        # генерация и проверка ID
│   │   ├── model/
│   │   │   ├── scheme.js                     # схема, блоки, связи
│   │   │   ├── block.js
│   │   │   ├── connection.js
│   │   │   └── normalize.js
│   │   ├── features/
│   │   │   ├── canvas/                       # pan, zoom, marquee, drag, resize
│   │   │   ├── blocks/                       # создание, редактирование, удаление
│   │   │   ├── connections/                  # построение и рендер связей
│   │   │   ├── schemes/                      # вкладки, вложенные схемы, навигация
│   │   │   ├── import/                       # JSON, HTML, текст, размещение
│   │   │   ├── export/                       # JSON, HTML, PNG
│   │   │   ├── styles/                       # настройки оформления блоков
│   │   │   └── text-editor/                  # структурный текст и синхронизация
│   │   ├── ui/
│   │   │   ├── dom.js                        # безопасные DOM-хелперы
│   │   │   ├── selectors.js                  # DOM hooks / селекторы
│   │   │   └── components/                   # render/update отдельных компонентов
│   │   └── utils/
│   │       ├── geometry.js
│   │       ├── text.js
│   │       ├── html.js
│   │       └── download.js
│   └── tests/
│       ├── static/
│       ├── model/
│       └── features/
├── scripts/
│   ├── build.mjs                             # сборка deploy-страницы
│   ├── check-selectors.mjs                   # проверка ссылок на DOM hooks
│   └── check-architecture.mjs                # запрет циклов/нежелательных импортов
├── docs/
│   ├── bem-architecture.md                   # этот документ
│   ├── architecture.md                       # ответственность модулей и потоки данных
│   ├── function-call-graph.md                # граф вызовов
│   ├── dom-contract.md                       # ID/data-js и динамические DOM-контракты
│   └── testing.md
└── package.json
```

### Как это должно работать

- `src/` — единственный редактируемый источник.
- Корневой `ploskost_dorabotka_interactions_v11.html` — результат сборки для GitHub Pages, не место для ручных правок.
- Сборка должна быть воспроизводимой: один вход, один build-командный сценарий, одинаковый результат при одинаковых исходниках.
- Пока сборка и проверки не готовы, текущий HTML остаётся рабочей точкой. Не удалять и не заменять его незавершённой заготовкой.
- На первом этапе допустимо оставить JS в одном файле, но с разделёнными секциями/модулями по ответственности. Физическое дробление делать после фиксации контрактов и тестов.
- Не добавлять тяжёлый фреймворк ради разбиения файлов. Сборщик выбирается по реальной необходимости; минимальный вариант — ES modules + лёгкая сборка в deploy-файл.

## 2.1 Фактическая структура на 2026-12-25

```text
Unloading/
├── ploskost_dorabotka_interactions_v11.html
├── src/
│   ├── styles/
│   │   ├── base.css
│   │   ├── layout/
│   │   │   ├── topbar.css
│   │   │   └── workspace.css
│   │   ├── components/
│   │   │   ├── toolbar.css
│   │   │   ├── viewport-controls.css
│   │   │   ├── workspace-readout.css
│   │   │   ├── connection-actions.css
│   │   │   └── block-card.css
│   │   └── features/
│   │       └── overlays.css
│   └── scripts/
│       ├── app-v11.mjs
│       ├── utils/
│       │   ├── text.mjs
│       │   └── text.test.mjs
│       └── features/
│           ├── appearance/
│           │   ├── appearance-themes.js
│           │   └── appearance-runtime.js
│           └── text-sync/
│               └── text-sync-ui-v1.mjs
├── core/
└── docs/
```

Это фактическое дерево ветки. CSS разделён на 9 файлов с сохранением исходного порядка подключения. `features/overlays.css` пока объединяет несколько компонентов; `app-v11.mjs` — ES-module точка входа с основным IIFE; семь чистых текстовых функций вынесены в `utils/text.mjs`, геометрия связей — в `model/connection-geometry.mjs`, а `clamp` — в `utils/math.mjs`, работа с legacy-моделью — в `model/legacy-scheme.mjs`, слияние — в `model/scheme-merge.mjs`, сериализация — в `features/text-sync/scheme-text.mjs`, разбор — в `features/text-sync/structured-text-parser.mjs`, сравнение — в `features/text-sync/scheme-diff.mjs`. Сборки из `src/` ещё нет.
## 3. BEM-карта компонентов

| Компонент / ответственность | BEM-блок | Элементы | Модификаторы |
|---|---|---|---|
| Корневой контейнер | `app` | `app__main`, `app__overlay-root` | `app--busy` |
| Верхняя панель | `topbar` | `topbar__logo`, `topbar__brand-note` | — |
| Вкладки схем | `tabs` | `tabs__list`, `tabs__item`, `tabs__name`, `tabs__close`, `tabs__add` | `tabs__item--active` |
| История | `history` | `history__button` | `history__button--disabled` |
| Действия с файлами | `file-actions` | `file-actions__button`, `file-actions__input` | — |
| Панель инструментов | `toolbar` | `toolbar__button`, `toolbar__separator`, `toolbar__label`, `toolbar__colors`, `toolbar__color` | `toolbar__button--active` |
| Рабочая область | `workspace` | `workspace__viewport`, `workspace__world`, `workspace__grid`, `workspace__blocks`, `workspace__svg`, `workspace__strokes`, `workspace__empty-state` | `workspace--connect-mode` |
| Карточка блока | `block-card` | `block-card__handle`, `block-card__text`, `block-card__toolbar`, `block-card__port`, `block-card__submeta`, `block-card__resize-handle` | `block-card--selected`, `block-card--pending`, `block-card--container`, `block-card--styles-disabled`, `block-card--dragging` |
| Связи | `connection` | `connection__line`, `connection__arrow`, `connection__action-bar` | `connection--selected`, `connection--related` |
| Подсказка режима соединения | `connect-hint` | `connect-hint__text` | `connect-hint--visible` |
| Панель действий связи | `connection-actions` | `connection-actions__button`, `connection-actions__group` | — |
| Навигационная цепочка | `breadcrumb` | `breadcrumb__item`, `breadcrumb__separator` | `breadcrumb__item--current` |
| Панель оформления | `style-panel` | `style-panel__header`, `style-panel__controls`, `style-panel__field`, `style-panel__grid`, `style-panel__color-row`, `style-panel__width-row`, `style-panel__actions`, `style-panel__hint` | `style-panel--collapsed` |
| Поля настроек | `setting-field` | `setting-field__label`, `setting-field__control`, `setting-field__note` | `setting-field--check` |
| Диалог импорта | `import-dialog` | `import-dialog__overlay`, `import-dialog__title`, `import-dialog__subtitle`, `import-dialog__help`, `import-dialog__modes`, `import-dialog__tools`, `import-dialog__actions`, `import-dialog__status` | `import-dialog--error`, `import-dialog--success` |
| Размещение JSON | `json-placement` | `json-placement__preview-layer`, `json-placement__preview-block`, `json-placement__message`, `json-placement__actions`, `json-placement__option` | `json-placement--manual` |
| Редактор структурного текста | `text-editor` | `text-editor__input`, `text-editor__diff`, `text-editor__tools`, `text-editor__sync`, `text-editor__actions` | `text-editor--conflict` |
| Сравнение изменений | `diff-view` | `diff-view__item`, `diff-view__detail`, `diff-view__summary`, `diff-view__count`, `diff-view__empty`, `diff-view__select-actions` | `diff-view__item--selected` |
| Экспорт | `export-dialog` | `export-dialog__options`, `export-dialog__preview`, `export-dialog__actions`, `export-dialog__confirm` | — |
| Масштаб | `zoom-controls` | `zoom-controls__button`, `zoom-controls__value`, `zoom-controls__readout` | — |
| Рамка множественного выделения | `selection-marquee` | — | `selection-marquee--visible` |
| Временная подсказка перетаскивания | `drag-hint` | — | `drag-hint--visible` |
| Текстовый слой экспорта | `text-layer` | — | — |
| Универсальная моноширинная типографика | `u-mono` | — | — |

Примечание: это целевая карта. Если аудит DOM покажет, что два предполагаемых блока всегда создаются/обновляются как единый компонент, их можно объединить. Обратное тоже верно: блок нужно разделить, если он отвечает за разные независимые состояния.

## 4. Таблица переименования существующих классов

### 4.1 Основной интерфейс и навигация

| Сейчас | Целевое имя |
|---|---|
| `.tab` | `.tabs__item` |
| `.tab.active` | `.tabs__item.tabs__item--active` |
| `.tab-name` | `.tabs__name` |
| `.tab-close` | `.tabs__close` |
| `.tab-add` | `.tabs__add` |
| `.history-btn` | `.history__button` |
| `.file-btn` | `.file-actions__button` |
| `.tool-btn` | `.toolbar__button` |
| `.tool-sep` | `.toolbar__separator` |
| `.tool-label` | `.toolbar__label` |
| `.stage` | `.workspace` |
| `.stage-viewport` | `.workspace__viewport` |
| `.stage-tools` | `.workspace__tools` |
| `.mono` | `.u-mono` (утилита, не компонент) |
| `.panel` | заменить конкретным блоком-владельцем; не переносить как общий BEM-блок |
| `.page` | `.app__main`, если это корневая область приложения |
| `.head` | конкретный элемент владельца: например `.import-dialog__header` или `.style-panel__header` |
| `.note` | конкретный элемент владельца; не оставлять глобальным компонентом без общей семантики |
| `.copy` | конкретный элемент владельца либо `.u-copy`, только если это действительно повторяемая утилита |

### 4.2 Блоки и связи

| Сейчас | Целевое имя |
|---|---|
| `.block` | `.block-card` |
| `.block-handle` | `.block-card__handle` |
| `.block-text` | `.block-card__text` |
| `.block-toolbar` | `.block-card__toolbar` |
| `.block-port` | `.block-card__port` |
| `.block-submeta` | `.block-card__submeta` |
| `.resize-handle` | `.block-card__resize-handle` |
| `.is-selected` на блоке | `.block-card--selected` |
| `.is-pending` на блоке | `.block-card--pending` |
| `.is-container` на блоке | `.block-card--container` |
| `.block-styles-disabled` | `.block-card--styles-disabled` |
| `.dragging` на блоке | `.block-card--dragging` |
| `.connection` | `.connection` |
| `.is-selected` на связи | `.connection--selected` |
| `.is-related` на связи | `.connection--related` |
| `.conn-action-bar` | `.connection-actions` |
| `.connect-mode` | `.workspace--connect-mode` (состояние владельца режима) |
| `.connect-hint` | `.connect-hint` |
| `.selection-marquee` | `.selection-marquee` |
| `.drag-hint` | `.drag-hint` |

### 4.3 Импорт, текстовый редактор и экспорт

| Сейчас | Целевое имя |
|---|---|
| `.import-title` | `.import-dialog__title` |
| `.import-subtitle` | `.import-dialog__subtitle` |
| `.import-help` | `.import-dialog__help` |
| `.import-mode-tabs` | `.import-dialog__modes` |
| `.import-tools` | `.import-dialog__tools` |
| `.import-actions` | `.import-dialog__actions` |
| `.import-head` | `.import-dialog__header` |
| `.json-placement-option` | `.json-placement__option` |
| `.json-placement-actions` | `.json-placement__actions` |
| `.json-placement-message` | `.json-placement__message` |
| `.json-preview-block` | `.json-placement__preview-block` |
| `.json-preview-lines` | `.json-placement__preview-lines` |
| `.text-tools` | `.text-editor__tools` |
| `.text-layer` | `.text-layer` |
| `.diff-item` | `.diff-view__item` |
| `.diff-detail` | `.diff-view__detail` |
| `.diff-summary` | `.diff-view__summary` |
| `.diff-count` | `.diff-view__count` |
| `.diff-empty` | `.diff-view__empty` |
| `.diff-select-actions` | `.diff-view__select-actions` |
| `.diff-choice` | `.diff-view__choice` |
| `.export-confirm` | `.export-dialog__confirm` |

### 4.4 Настройки и мелкие компоненты

| Сейчас | Целевое имя |
|---|---|
| `.setting-grid` | `.style-panel__grid` |
| `.setting-field` | `.style-panel__field` |
| `.check-field` | `.setting-field--check` |
| `.settings-head` | `.style-panel__header` |
| `.settings-actions` | `.style-panel__actions` |
| `.settings-note` | `.style-panel__hint` |
| `.panel-toggle` | `.style-panel__toggle` |
| `.swatch` | `.color-swatch` |
| `.mini-swatch` | `.color-swatch--compact` |
| `.mini-colors` | `.color-picker__palette` |
| `.mini-btn` | `.button--compact` |
| `.width-btn` | `.width-control__button` |
| `.zoom-btn` | `.zoom-controls__button` |
| `.crumb` | `.breadcrumb__item` |
| `.crumb-sep` | `.breadcrumb__separator` |
| `.empty-create` | `.empty-state__create` |
| `.diff-select-actions` | `.diff-view__select-actions` |

## 5. Состояния: заменить общие имена на модификаторы владельца

Нельзя механически заменить все `.active`, `.hidden`, `.visible`, `.collapsed`, `.error`, `.good` одним глобальным набором BEM-классов. Состояние должно принадлежать компоненту, на котором оно действует.

| Текущее общее состояние | Примеры целевого имени |
|---|---|
| `.active` | `.tabs__item--active`, `.toolbar__button--active`, `.import-dialog__mode--active` |
| `.hidden` | предпочтительно атрибут `hidden` или состояние конкретного компонента; не создавать глобальный BEM-модификатор |
| `.visible` | `.connect-hint--visible`, `.selection-marquee--visible` |
| `.collapsed` | `.style-panel--collapsed`, `.text-editor--collapsed` |
| `.error` | `.import-dialog--error`, `.text-editor--error` |
| `.good` | `.import-dialog--success`, `.text-editor--success` |
| `.manual-position` | `.json-placement--manual` |
| `.copy` | уточнить владельца по DOM-узлу |
| `.current` | `__item--current` конкретного компонента |
| `.selected` / `.is-selected` | модификатор конкретного компонента, не универсальный класс |
| `.dragging` | `.block-card--dragging` либо модификатор другого фактического владельца |

Состояния, которые выставляет JS через `classList`, нужно мигрировать вместе с CSS и HTML. Нельзя оставить старый JS-класс после переименования CSS.

## 6. ID и DOM hooks: не включать в BEM-переименование

ID — это технические точки подключения JS, а не BEM-классы. На первом этапе оставить текущие ID без изменений.

| Текущие ID | Роль / целевое решение |
|---|---|
| `topbar`, `logo`, `tabs`, `historyActions`, `fileActions` | верхняя панель и её зоны; ID сохранить, стили перенести на BEM-классы |
| `toolpanel`, `colorRow`, `connectHint` | панель инструментов и подсказка; сохранить как DOM hooks |
| `viewport`, `world`, `dotgrid`, `blocksLayer`, `svgLayer`, `strokesGroup` | слои рабочей области; сохранить, классы BEM добавить отдельно |
| `stage`, `stageViewport` | проверить дублирование с `viewport/world`; не объединять ID без трассировки JS |
| `stylePanel`, `styleControls`, `widthRow` | панель оформления и её области |
| `textImportOverlay`, `textImportDialog`, `importStatus`, `importText` | импорт текста |
| `exportPanel` и `btn*` экспорта | экспорт |
| `jsonPlacementControls`, `jsonPlacementPreviewLayer`, `jsonPlacementConfirm` | предпросмотр и размещение JSON |
| `textDiffPanel`, `textSyncPanel`, `schemeText` | структурный редактор и синхронизация |
| `btn*` | команды UI; на перспективу добавить отдельные `data-action` hooks, не использовать ID как CSS |
| `blockBg`, `blockBorderColor`, `fontSize` и другие поля | элементы форм; ID сохранить до отдельной миграции формы |

Целевой DOM-контракт для новых узлов:

- CSS: BEM-класс.
- JS: `data-js="block-drag-handle"`, `data-action="zoom-in"` и подобные явные hooks.
- Данные сущности: `data-block-id`, `data-connection-id`.
- Не искать DOM-узлы по тексту кнопки или случайному порядку элементов.
- Не вводить второй набор hooks без необходимости: один узел — один стабильный JS-контракт.

## 7. JS: целевые границы ответственности

| Текущие функции / семейство | Целевой модуль |
|---|---|
| `makeScheme`, `rootScheme`, `currentScheme`, `normalizeScheme`, `collectSchemeIds`, `jsonValueToScheme` | `model/scheme.js`, `model/normalize.js` |
| `addBlockAt`, `addNote`, `deleteBlock`, `duplicateBlock`, `selectedBlock`, `setSelectedBlock(s)`, `toggleSelectedBlock` | `features/blocks/` |
| `addConnection`, `deleteConnection`, `renderConnections`, `connectionGeometry`, `drawArrowHead`, `onPortClick` | `features/connections/` |
| `startPan`, `startBlockDrag`, `startBlockResize`, `startMarqueeSelection`, `screenToWorld`, `zoomAt`, `fitStage`, `applyStage` | `features/canvas/` |
| `addScheme`, `switchScheme`, `renameScheme`, `deleteScheme`, `openChildScheme`, `navigateToLevel`, `renderTabs`, `renderBreadcrumb` | `features/schemes/` |
| `parseJSONImport`, `parseHTMLImport`, `importFromFile`, `appendImportedScheme`, `findAppendConflicts`, `remapAppendConflictingIds`, `startJSONPlacement` | `features/import/` |
| `downloadJSON`, `exportCurrent`, `exportAll`, `exportHTML`, `exportPNG` | `features/export/` |
| `applyBlockStyleToElement`, `syncStylePanel`, `syncSchemeColors`, `applyGlobalBlockWidth` | `features/styles/` |
| `parseStructuredText`, `serializeSchemeText`, `buildStructuredDiff`, `applyStructuredText`, `applyTextImport` | `features/text-editor/` |
| `historySnapshot`, `trackWorkspaceHistory`, `undoWorkspace`, `redoWorkspace` | `core/history.js` |
| `htmlEscape`, `escapeDiffHtml`, `sanitizeFilename`, `wrapText`, `wrapMultiline` | `utils/` по назначению |
| `render*`, `buildBlockEl`, `renderTabs`, `renderConnections` | UI/render-функции рядом с соответствующим feature; не сваливать в общий render.js |
| `scheduleWorkspaceSave`, `persistWorkspaceNow`, `restoreWorkspace` | `core/persistence.js` (выделить при реальном наличии самостоятельного слоя хранения) |

Это распределение по ответственности, не инструкция к переименованию функций один к одному. Внутренние функции можно переименовывать только если это улучшает смысл и все вызовы обновлены.

## 8. CSS tokens

Переменные темы остаются в одном месте: `src/styles/base/tokens.css`.

| Текущая переменная | Целевое имя |
|---|---|
| `--bg` | `--color-canvas` |
| `--panel` | `--color-surface` |
| `--panel-2` | `--color-surface-raised` |
| `--border` | `--color-border` |
| `--ink` | `--color-ink` |
| `--text` | `--color-text` |
| `--text-dim` | `--color-text-muted` |
| `--accent` | `--color-accent` |
| `--accent-dim` | `--color-accent-muted` |
| `--arrow` | `--color-connection` |
| `--grid-dot` | `--color-grid-dot` |
| `--ploskost` | проверить использование и назначение перед переименованием |

Не менять значения цветов в рамках архитектурного переноса. Токены должны описывать смысл, а не конкретный оттенок.

## 9. Порядок миграции

1. **Зафиксировать инвентаризацию.** Сохранить перечень CSS-селекторов, ID, динамических классов, JS hooks и мест их создания.
2. **Добавить проверки.** Проверка, что каждый используемый JS hook существует или создаётся динамически; проверка, что старые классы не остались после завершённого этапа.
3. **Ввести BEM на одном изолированном компоненте.** Например, tabs: CSS + HTML + динамический render + JS state-классы.
4. **Проверить поведение компонента.** Переключение вкладок, создание, закрытие, переименование, активное состояние.
5. **Переносить остальные блоки группами.** Верхняя панель → toolbar/workspace → block-card/connection → style-panel → import → text-editor → export.
6. **После каждой группы** запускать статические проверки и тесты модели; фиксировать отдельный commit на ветке.
7. **Только после BEM-стабилизации** разделять JS на модули. Иначе одновременно меняются CSS hooks, DOM и граф зависимостей.
8. **Подключить сборку.** Проверить, что собранная страница сохраняет URL и работает на GitHub Pages.
9. **Сверить результат с main.** Main не менять до отдельного решения о слиянии.

## 10. Критерии готовности

- Все визуальные классы соответствуют BEM или явно задокументированным утилитам.
- Нет общих состояний `.active`, `.hidden`, `.selected` без владельца.
- Нет CSS, который использует ID как стилистический селектор.
- Динамически создаваемые элементы используют те же BEM-имена, что и статическая разметка.
- Все `classList.add/remove/toggle/contains` синхронизированы с CSS.
- DOM hooks отделены от CSS-классов и описаны в `dom-contract.md`.
- Каждый JS-модуль имеет одну понятную ответственность; зависимости направлены от UI/features к model/core, а не наоборот.
- Нет циклических импортов и скрытой зависимости модулей от глобальных переменных.
- Импорт JSON/HTML/текста, предпросмотр и размещение, экспорт JSON/HTML/PNG, выделение/перемещение, pan/zoom, связи, undo/redo проходят проверки.
- Корневая GitHub Pages-страница воспроизводимо собирается из исходников.
- `main` остаётся нетронутой до принятия рефакторинга.

## 11. Не делать

- Не выполнять массовый find/replace по всем строкам: одинаковые классы могут иметь разные роли в разных компонентах.
- Не заменять ID на классы и не переименовывать ID одновременно с BEM.
- Не превращать каждый HTML-тег в отдельный BEM-блок.
- Не создавать глобальные блоки `.button`, `.panel`, `.head`, `.active` для компонентов с разным поведением.
- Не переносить все функции в один «utils.js».
- Не дробить код на десятки файлов без ясных границ и тестов.
- Не считать отсутствие синтаксической ошибки доказательством работоспособности интерфейса.


## 12. Фактический статус файлового переноса

- [x] Вынести основной inline JS v11 в `src/scripts/app-v11.mjs` без изменения его логики.
- [x] Разместить скрипты оформления в `src/scripts/features/appearance/`.
- [x] Разместить UI синхронизации в `src/scripts/features/text-sync/`.
- [x] Выделить чистые текстовые функции в `utils/text.mjs`.
- [x] Выделить геометрию связей в `model/connection-geometry.mjs` и `clamp` в `utils/math.mjs`.
- [x] Выделить legacy-модель схем в `model/legacy-scheme.mjs`.
- [x] Выделить слияние импортированных схем в `model/scheme-merge.mjs`.
- [x] Выделить сериализацию схемы в `features/text-sync/scheme-text.mjs`.
- [x] Выделить разбор структурированного текста в `features/text-sync/structured-text-parser.mjs`.
- [x] Выделить legacy text/JSON parsers в `features/import/import-parsers.mjs`.
- [x] Выделить расчёт diff схем в `features/text-sync/scheme-diff.mjs`.
- [ ] Разделить основной IIFE `app-v11.mjs` на модули `core`, `model`, `features` и `ui` с явными контрактами.
- [ ] Вынести CSS из HTML и распределить по BEM-компонентам.
- [ ] Добавить сборку deploy-HTML и проверки импортов/циклов.
- [ ] Обновить навигацию проекта после каждого этапа и подтвердить CI.



## 13. Фактическое состояние JS-разделения — 2026-12-26

Помимо ранее вынесенных чистых функций, на ветке `refactor/bem-architecture` уже подключены два контроллера:

- `src/scripts/features/workspace/workspace-history.mjs` — снимки состояния, Undo/Redo, сохранение/восстановление. Состояние, storage, clamp, render/fit callbacks и callback кнопок передаются через фабрику.
- `src/scripts/features/canvas/viewport-controller.mjs` — преобразование координат, применение transform, readout, zoom/reset/fit. DOM-узлы и callback позиционирования панели передаются через фабрику.

Для обоих модулей созданы отдельные unit-тесты; workflow проверяет синтаксис, запускает тесты и включает их в статический граф вызовов. Успех CI на commits с этими изменениями пока не подтверждён в этом статусе.

Обновление чек-листа:

- [x] Выделить историю рабочего пространства в `features/workspace/workspace-history.mjs`.
- [x] Выделить viewport-операции в `features/canvas/viewport-controller.mjs`.
- [ ] Выделить pointer interactions и selection controller после трассировки общих зависимостей.
- [ ] Завершить разделение UI-оркестрации блоков и представления/операций связей; модельные команды блоков, block-view и block-renderer уже выделены.
- [ ] Вынести import UI/preview и export pipeline в отдельные feature-модули.
- [ ] Добавить автоматическую проверку циклических/запрещённых импортов.
- [ ] Создать сборку deploy-HTML и проверить GitHub Pages без изменения `main`.

Не считать текущий перенос завершённым: основная часть IIFE всё ещё находится в `app-v11.mjs`.


### Дополнительно выделены 2026-12-26

- [x] Selection controller: `features/selection/selection-controller.mjs`.
- [x] Pan controller: `features/canvas/pan-controller.mjs`.
- [x] Unit-тесты обоих контроллеров включены в workflow; modules включены в статический graph allowlist.
- [x] GitHub Actions run `51942080618`: Node и browser jobs — success на HEAD `d6c42eac620a7b89a3c56a4a8ffec7da4cc641dd`.

Следующий логический этап: раздельные контроллеры drag/resize блоков и marquee selection, затем команды/представления блоков и связей. Не объединять эти области в один общий canvas-файл без самостоятельных контрактов.


## 14. Повторная сверка фактического состояния — 2026-12-29

Этот раздел уточняет более ранние исторические чек-листы выше.

### Уже сделано

- Основная разметка и стили v11 вынесены из HTML в исходные CSS-файлы под `src/styles/`; подключено 9 файлов.
- Статический просмотр этих CSS-файлов не обнаружил ID-селекторов.
- Вынесены отдельные контроллеры history, viewport, pan, selection, drag, resize и marquee; их тесты входят в CI.
- Извлечены чистые model/utils/import/text-sync операции с отдельными тестами.

### Ещё не сделано

- `app-v11.mjs` остаётся крупным IIFE (1 709 строк, около 109 тыс. символов). UI-оркестрация блоков, представление и операции связей, навигация, UI импорта, export, оформление и bootstrap ещё не разделены полностью на самостоятельные модули.
- `src/styles/features/overlays.css` всё ещё объединяет несколько компонентов и требует разбиения по ответственности.
- Строгий BEM-lint не реализован. Отсутствие ID-селекторов и прохождение DOM-контракта не доказывают, что каждый класс соответствует BEM и что все общие состояния имеют однозначного владельца.
- Проверка графа файлов обнаруживает отсутствующие локальные зависимости и циклы, но автоматических правил направления зависимостей между слоями пока нет.
- Нет `package.json` и воспроизводимой сборки deploy HTML из `src/`.

### Граница завершённой работы

План `docs/refactor-interaction-execution-plan.md` завершён только в своей области: drag, resize, marquee selection и их интеграционные проверки. Он не является критерием завершения всего BEM/архитектурного рефакторинга.



## 15. Контракт модулей блоков — 2026-12-29

Зафиксирован отдельный целевой контракт в [`docs/block-view-contract.md`](block-view-contract.md).

Он определяет границы:
- `block-commands` — прикладные операции создания, удаления и дублирования;
- `block-view` — DOM одного блока и callbacks пользовательских действий;
- `block-renderer` — жизненный цикл коллекции DOM-блоков и передача измеренной геометрии наружу;
- `block-style-model` / `block-style-view` — данные оформления отдельно от DOM-применения;
- `block-style-panel` — отдельный UI-компонент панели, не часть карточки блока.

Ключевые ограничения контракта:
- view не изменяет модель и не вызывает историю/сохранение;
- renderer не мутирует модель, не сохраняет её и не управляет командами;
- команды не создают DOM;
- model не зависит от DOM и UI;
- связи, навигация и импорт остаются отдельными features и подключаются к представлению через callbacks;
- composition root связывает зависимости; event bus и универсальный DI-контейнер не вводятся;
- существующие DOM hooks и поведение v11 сохраняются до отдельной миграции с тестами.

**Исторический статус на момент записи:** контракт был зафиксирован как целевой; реализация тогда ещё не началась. Текущий статус см. в разделе 16 ниже. Реализация должна идти поэтапно с unit и browser regression tests. См. критерии в разделе 9 `docs/block-view-contract.md`.


## 16. Актуализация реализации блоков — 2026-12-31

Этот раздел имеет приоритет над более ранними статусными снимками документа.

- `features/blocks/block-commands.mjs` реализует модельные команды `addBlockAt`, `deleteBlock` и `duplicateBlock`; для них добавлен `block-commands.test.mjs`.
- `features/blocks/block-view.mjs` и `block-renderer.mjs` уже реализуют DOM одной карточки и полную перерисовку коллекции соответственно.
- `app-v11.mjs` остаётся composition root: он управляет selection, переключением инструмента, рендером, фокусом и history. `deleteSelected` и `duplicateSelected` остаются UI-оркестрацией.
- Команды не импортируют DOM и не изменяют selection/UI state. Добавление и дублирование возвращают созданный блок; удаление возвращает признак фактического удаления.
- Workflow дополнен явной проверкой синтаксиса `block-commands.mjs`; тест запускается общим glob для feature/blocks.
- **Проверки:** на момент этой актуализации GitHub Actions не вернул workflow run для нового HEAD. Поэтому модуль и wiring закоммичены, но CI/browser regression не объявляются пройденными. После успешного CI проверить сценарии добавления, удаления, дублирования, вложенного блока, Undo/Redo и восстановления.


## 17. Актуализация панели оформления — 2027-01-01

- `features/blocks/block-style-panel.mjs` реализует синхронизацию полей панели, открытие/закрытие, сворачивание, ручное перемещение и callbacks изменения стиля.
- `app-v11.mjs` сохраняет модельные изменения, применение стиля к DOM, измерение размеров, обновление связей и сохранение истории.
- Общая ширина блоков осталась отдельной настройкой composition root.
- Добавлены шесть unit-тестов и отдельный browser regression test для открытия панели, изменения размера шрифта, сворачивания и закрытия.
- Workflow на последнем проверяемом коммите `290db23212481900d2befa2dc98dc44f2818b9d7` выполняется; окончательный статус браузерных проверок фиксировать только после завершения обоих jobs.


## 18. Правила направлений импортов — 2027-01-02

Добавлена отдельная автоматическая проверка `tools/check-module-architecture.mjs`.
Она анализирует JavaScript-модули внутри `src/scripts/` и дополняет общий
`tests/link-graph.test.mjs`: последний проверяет связи файлов по всему репозиторию,
а новая проверка фиксирует архитектурные границы слоёв исходников.

Разрешённые направления:

| Откуда | Куда |
|---|---|
| `app-v11.mjs` (composition root) | `features`, `model`, `utils` |
| `features/<область>` | `model`, `utils`, та же feature-область |
| `model` | `model`, `utils` |
| `utils` | `utils` |

Запрещены импорты из `model` в `features`, из `utils` в верхние слои,
между разными feature-областями и из любого слоя обратно в composition root.
Внешние пакеты не считаются локальными зависимостями. Проверка также обнаруживает
неразрешимые относительные импорты и циклы. Тестовые файлы исключены из runtime-графа.

Единственное временное исключение: `features/text-sync/text-sync-ui-v1.mjs` использует
`core/model.mjs` и `core/text-sync.mjs`. Эти два точных импорта отображаются как
переходные предупреждения; они не разрешают зависимость от `core/` для остальных
модулей. Их фактическое существование проверяется общим `tests/link-graph.test.mjs`.

Проверка запускается в CI отдельным шагом; шесть тестов покрывают допустимый путь,
запрещённые направления, отсутствующий импорт, цикл и внешние зависимости.
