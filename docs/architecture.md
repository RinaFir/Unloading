# Архитектура Ploskost

Документ описывает фактическое состояние ветки `refactor/bem-architecture` и порядок перехода к модульной структуре. Он не описывает эксперимент v12 как текущую пользовательскую реализацию.

## 1. Точки входа

- Пользовательская HTML-страница v11: `ploskost_dorabotka_interactions_v11.html`.
- Основной JavaScript v11: `src/scripts/app-v11.mjs`, подключённый как ES module.
- Страница настроек оформления: `appearance.html`.
- UI синхронизации текста: `src/scripts/features/text-sync/text-sync-ui-v1.mjs`.

HTML пока остаётся deploy-артефактом и содержит разметку. Стили v11 вынесены в `src/styles/` и разделены на 9 CSS-файлов по базовым правилам, layout, компонентам и overlay/features. Все файлы подключены в прежнем каскадном порядке.

## 2. Фактическое дерево активных файлов

```text
ploskost_dorabotka_interactions_v11.html
appearance.html
src/
├── styles/
│   ├── base.css
│   ├── layout/
│   │   ├── topbar.css
│   │   └── workspace.css
│   ├── components/
│   │   ├── toolbar.css
│   │   ├── viewport-controls.css
│   │   ├── workspace-readout.css
│   │   ├── connection-actions.css
│   │   └── block-card.css
│   └── features/
│       └── overlays.css
└── scripts/
    ├── app-v11.mjs
    ├── model/
    │   ├── legacy-scheme.mjs
    │   ├── legacy-scheme.test.mjs
    │   ├── block-style-model.mjs
    │   ├── block-style-model.test.mjs
    │   ├── scheme-merge.mjs
    │   └── connection-geometry.mjs
    ├── utils/
    │   ├── text.mjs
    │   ├── text.test.mjs
    │   ├── math.mjs
    │   ├── geometry.mjs
    │   └── geometry.test.mjs
    └── features/
        ├── blocks/
        │   ├── block-view.mjs
        │   ├── block-view.test.mjs
        │   ├── block-renderer.mjs
        │   ├── block-renderer.test.mjs
        │   ├── block-style-view.mjs
        │   ├── block-style-view.test.mjs
        │   ├── block-drag-controller.mjs
        │   └── block-resize-controller.mjs
        ├── canvas/
        │   ├── viewport-controller.mjs
        │   └── pan-controller.mjs
        ├── selection/
        │   ├── selection-controller.mjs
        │   └── marquee-selection-controller.mjs
        ├── workspace/
        │   └── workspace-history.mjs
        ├── import/
        │   ├── import-parsers.mjs
        │   └── import-parsers.test.mjs
        ├── appearance/
        │   ├── appearance-themes.js
        │   └── appearance-runtime.js
        └── text-sync/
            ├── scheme-text.mjs
            ├── structured-text-parser.mjs
            ├── scheme-diff.mjs
            └── text-sync-ui-v1.mjs
core/
├── model.mjs
└── text-sync.mjs
```
## 3. Поток загрузки v11

1. HTML загружает `appearance-themes.js`, который публикует `window.PLOSKOST_THEMES`.
2. `appearance-runtime.js` читает сохранённые настройки и применяет CSS-переменные/типографику.
3. `app-v11.mjs` импортирует текстовые и геометрические утилиты, функции legacy-модели и сериализатор схемы, затем запускает прежний IIFE и инициализирует редактор.
4. `text-sync-ui-v1.mjs` загружается как ES module и использует `core/model.mjs` и `core/text-sync.mjs`.

Порядок classic scripts оформления сохранён. `app-v11.mjs` и `text-sync-ui-v1.mjs` загружаются как ES modules; первый объявлен раньше второго, поэтому инициализация редактора предшествует подключению UI синхронизации.

## 4. Целевая архитектура

Целевая архитектура строится вокруг feature-модулей и единственной точки композиции. Не создавать общий `ui/` как хранилище компонентов без владельца: представление располагается рядом с feature, которое им владеет.

```text
src/scripts/
├── app-v11.mjs                  # composition root и текущая точка входа; постепенно худеет
├── model/                       # правила и структуры legacy-модели v11
│   ├── legacy-scheme.mjs
│   ├── block-style-model.mjs
│   ├── block-style-model.test.mjs
│   ├── scheme-merge.mjs
│   └── connection-geometry.mjs
├── features/
│   ├── blocks/                  # commands, view, renderer, style view, drag/resize; style panel ещё в app-v11.mjs
│   │   ├── block-commands.mjs
│   │   ├── block-commands.test.mjs
│   │   ├── block-view.mjs
│   │   ├── block-view.test.mjs
│   │   ├── block-renderer.mjs
│   │   ├── block-renderer.test.mjs
│   │   ├── block-style-view.mjs
│   │   ├── block-style-view.test.mjs
│   │   ├── block-drag-controller.mjs
│   │   └── block-resize-controller.mjs
│   ├── connections/             # модельные операции и SVG/UI связей
│   ├── selection/               # выбор блока/связи и marquee
│   ├── canvas/                  # viewport, pan, zoom, fit
│   ├── schemes/                 # вкладки, вложенная навигация, breadcrumbs
│   ├── import/                  # парсеры, диалоги, preview и placement flow
│   ├── export/                  # JSON/HTML/PNG export
│   ├── text-sync/               # сериализация, diff и UI синхронизации
│   ├── appearance/              # темы и runtime оформления
│   └── workspace/               # history и workspace lifecycle
└── utils/                       # независимые общие функции
```

Это целевое распределение ответственности, не утверждение о существующем дереве. Существующие файлы остаются на своих местах до конкретного этапа переноса. Отдельная папка `core/` вводится только для инфраструктуры с несколькими реальными потребителями; не перемещать туда функции просто ради симметрии дерева. Текущий `workspace-history.mjs` остаётся в feature/workspace, пока не доказано, что это общий core service. Текущий deploy entry point не перемещать до проверки способа загрузки HTML и воспроизводимой сборки.

## 5. Контракты и направление зависимостей

Перед выделением модуля фиксировать:

- его одну основную ответственность и то, что явно не входит в неё;
- публичный API, входные данные, результаты и payload callbacks;
- состояние, которое он читает/изменяет, и владельца этого состояния;
- DOM hooks и CSS-контракт, если модуль работает с DOM;
- побочные эффекты и точку, которая ими управляет;
- unit и browser tests, подтверждающие контракт.

Направление зависимостей:

```text
app/composition root
  ├── связывает features и передаёт callbacks/ports
  └── запускает приложение

features
  ├── используют model
  └── общаются с соседними features через узкие callbacks/ports

model
  └── не знает о DOM, browser globals, UI или features
```

Правила:
- `app-v11.mjs` — composition root, а не склад реализаций всех сценариев.
- Feature-модули не импортируют composition root и не создают циклов.
- View не управляет моделью, history или persistence.
- Application commands не создают DOM.
- Interaction controllers владеют pointer/keyboard lifecycle, а не DOM-структурой компонентов.
- Не использовать глобальный event bus или универсальный DI-контейнер: обычных параметров фабрик и callbacks достаточно.
- DOM-компоненты и renderer располагаются в своём feature, а не в общей папке `ui/`.
- Не делать слой/абстракцию, если у неё нет реального второго потребителя или проверяемой задачи.

## 6. Ограничения миграции

- Не переписывать поведение v11 при механическом переносе.
- Не подменять legacy-схему v11 моделью из v12.
- Не переносить общие `core/model.mjs` и `core/text-sync.mjs` без анализа всех импортов.
- Сохранять ID DOM hooks до отдельной миграции на `data-js`.
- После каждого вертикального переноса запускать Node-тесты, DOM-contract check и Playwright-сценарии.
- Не менять `main` до отдельного решения пользователя.

## 7. Статус на 2026-12-25

- [x] BEM-переименование классов в отдельной ветке.
- [x] Вынос основного inline JS v11 в `src/scripts/app-v11.mjs`.
- [x] Выделение семи чистых текстовых функций в `src/scripts/utils/text.mjs`.
- [x] Выделение `clamp` в `src/scripts/utils/math.mjs` и геометрии связей в `src/scripts/model/connection-geometry.mjs`.
- [x] Выделение функций legacy-модели, нормализации стилей и рекурсивной синхронизации цветов в `src/scripts/model/legacy-scheme.mjs`.
- [x] Выделение слияния импортированных схем в `src/scripts/model/scheme-merge.mjs`.
- [x] Выделение сериализатора в `src/scripts/features/text-sync/scheme-text.mjs`.
- [x] Выделение парсера структурированного текста в `src/scripts/features/text-sync/structured-text-parser.mjs`.
- [x] Выделение парсеров legacy-разметки и JSON в `src/scripts/features/import/import-parsers.mjs`.
- [x] Выделение расчёта diff схем в `src/scripts/features/text-sync/scheme-diff.mjs`.
- [x] Перенос скриптов оформления и UI синхронизации в `src/scripts/features/`.
- [x] Разделение CSS v11 на 9 файлов в `src/styles/` с сохранением исходного порядка каскада.
- [ ] Разделение основного IIFE на feature-модули.
- [x] Выделение модельных команд создания, удаления и дублирования блоков в `features/blocks/block-commands.mjs` с unit-тестами; UI-оркестрация осталась в composition root.
- [ ] Дальнейшее дробление укрупнённого `features/overlays.css` на отдельные компоненты.
- [ ] Build pipeline для deploy-страницы.
- [ ] Проверки архитектурных границ и циклических импортов.
- [ ] Полный CI после текущего этапа.


## 8. Актуальный снимок архитектуры — 2026-12-29

Проверено по HEAD перед этим дополнением; источник истины — дерево файлов ветки, а не исторические снимки выше.

### Фактическое состояние JS

- `src/scripts/app-v11.mjs` остаётся точкой входа v11 и содержит основной IIFE: 1 709 строк, около 109 тыс. символов и 84 именованные объявления функций внутри IIFE по простому статическому подсчёту.
- Вынесены и подключены контроллеры: `workspace-history`, `viewport`, `pan`, `selection`, `block-drag`, `block-resize`, `marquee-selection`.
- Также существуют и покрыты модульными тестами model/utils/import/text-sync модули, перечисленные в фактическом дереве `src/scripts/`.
- DOM-представления связей, навигация схем, большая часть UI импорта и размещения, экспорт, настройка стилей и общая инициализация остаются внутри IIFE. Модельные команды блоков уже вынесены в `features/blocks/block-commands.mjs`.

### Фактическое состояние CSS и сборки

- Все 9 CSS-файлов v11 находятся под `src/styles/` и подключены из deploy-страницы; в статическом просмотре этих файлов ID-селекторы не обнаружены.
- `src/styles/features/overlays.css` всё ещё содержит несколько самостоятельных панелей/диалогов и является кандидатом на дальнейшее разделение по компонентам.
- В `overlays.css` и `components/toolbar.css` обнаружены и исправлены буквальные последовательности `\n`, попавшие в CSS вместо реальных переводов строк. Исправление внесено отдельными коммитами; его CI-проверка должна быть привязана к новому HEAD.
- `package.json` и build pipeline для воспроизводимой сборки deploy HTML отсутствуют. Корневая HTML-страница остаётся рабочей точкой входа, а не результатом сборки из `src/`.

### Проверки архитектуры

- `tests/link-graph.test.mjs` проверяет разрешение локальных ссылок, отсутствие циклов файловых зависимостей и выводит кандидатов на недостижимый код.
- `tests/function-call-graph.test.mjs` проверяет анализатор привязок вызовов; workflow генерирует `function-call-graph.md` как CI artifact.
- Эти проверки не заменяют правила архитектурных слоёв: автоматического запрета импортов по направлениям `ui → features → model/core` пока нет.

**Итог:** интерактивный подплан drag/resize/marquee завершён. Полное разделение IIFE, дальнейшее дробление overlays, сборка deploy-страницы и формальные правила архитектурных границ остаются отдельными незавершёнными задачами.


## 9. Команды блоков — 2026-12-31

- `features/blocks/block-commands.mjs` содержит операции добавления, удаления и дублирования блока. Команды получают схему и необходимые зависимости явно; они не обращаются к DOM, selection state, рендеру, инструментам редактора или истории.
- `app-v11.mjs` сохраняет orchestration: смену инструмента, выделение, render, фокус текстового поля и обработку ошибок. `deleteSelected` / `duplicateSelected` остаются UI-командами composition root.
- `block-commands.test.mjs` проверяет координаты и стиль нового блока, удаление инцидентных связей, дублирование вложенной схемы и отсутствие управления UI-state.
- Workflow дополнен явной `node --check` проверкой нового модуля; модульные тесты включают его через glob `src/scripts/features/blocks/*.test.mjs`.
- Автоматический CI для последнего коммита на момент обновления документа ещё не подтверждён; до успешного завершения обоих jobs этап нельзя считать полностью проверенным.


### Панель оформления блоков

`src/scripts/features/blocks/block-style-panel.mjs` владеет UI-поведением панели: синхронизацией полей, видимостью, сворачиванием и ручным перемещением. Изменения модели, применение стиля, измерение размеров и сохранение передаются composition root через callback. Unit tests находятся в `block-style-panel.test.mjs`.