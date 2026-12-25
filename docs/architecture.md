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
    │   └── legacy-scheme.test.mjs
    ├── utils/
    │   ├── text.mjs
    │   ├── text.test.mjs
    │   ├── geometry.mjs
    │   └── geometry.test.mjs
    └── features/
        ├── import/
        │   ├── import-parsers.mjs
        │   └── import-parsers.test.mjs
        ├── appearance/
        │   ├── appearance-themes.js
        │   └── appearance-runtime.js
        └── text-sync/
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

## 4. Целевое направление

```text
src/scripts/
├── app/
│   └── bootstrap.js
├── core/
│   ├── state/
│   ├── history/
│   ├── persistence/
│   └── ids/
├── model/
│   ├── scheme/
│   ├── block/
│   └── connection/
├── features/
│   ├── canvas/
│   ├── blocks/
│   ├── connections/
│   ├── schemes/
│   ├── import/
│   ├── export/
│   ├── appearance/
│   └── text-sync/
├── ui/
└── utils/
```

Это целевое направление, а не уже существующее дерево. В частности, папки `model/`, `core/`, `ui/` и feature-модули для canvas/blocks/connections/schemes/import/export пока не созданы.

## 5. Контракты модулей

Перед выделением каждого модуля зафиксировать:

- публичные функции и их аргументы/результаты;
- состояние, которое модуль читает и изменяет;
- DOM-узлы и CSS/JS hooks, от которых зависит модуль;
- события и обратные вызовы, которые он принимает/публикует;
- побочные эффекты: localStorage, скачивание файлов, уведомления, история, рендер;
- тесты на прямые вызовы и пользовательские сценарии.

Направление зависимостей: UI/controller → feature commands → model/core. Модель не должна зависеть от DOM, UI или глобального объекта браузера.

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
- [ ] Дальнейшее дробление укрупнённого `features/overlays.css` на отдельные компоненты.
- [ ] Build pipeline для deploy-страницы.
- [ ] Проверки архитектурных границ и циклических импортов.
- [ ] Полный CI после текущего этапа.
