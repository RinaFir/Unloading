# Исходники Ploskost

Эта папка содержит исходные стили и JavaScript текущей архитектурной ветки. Пользовательская deploy-точка входа пока остаётся в корне репозитория: `ploskost_dorabotka_interactions_v11.html`. Ветка работы: `refactor/bem-architecture`; `main` сохраняется как рабочий fallback и не изменяется рефакторингом.

## Текущее дерево

```text
src/
├── README.md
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
    ├── utils/
    │   ├── math.mjs
    │   ├── math.test.mjs
    │   ├── text.mjs
    │   └── text.test.mjs
    ├── model/
    │   ├── connection-geometry.mjs
    │   ├── connection-geometry.test.mjs
    │   ├── legacy-scheme.mjs
    │   ├── legacy-scheme.test.mjs
    │   ├── scheme-merge.mjs
    │   └── scheme-merge.test.mjs
    └── features/
        ├── blocks/
        │   ├── block-commands.mjs
        │   ├── block-commands.test.mjs
        │   ├── block-drag-controller.mjs
        │   ├── block-drag-controller.test.mjs
        │   ├── block-renderer.mjs
        │   ├── block-renderer.test.mjs
        │   ├── block-resize-controller.mjs
        │   ├── block-resize-controller.test.mjs
        │   ├── block-style-view.mjs
        │   ├── block-style-view.test.mjs
        │   ├── block-view.mjs
        │   └── block-view.test.mjs
        ├── appearance/
        │   ├── appearance-themes.js
        │   └── appearance-runtime.js
        ├── canvas/
        │   ├── pan-controller.mjs
        │   ├── pan-controller.test.mjs
        │   ├── viewport-controller.mjs
        │   └── viewport-controller.test.mjs
        ├── selection/
        │   ├── marquee-selection-controller.mjs
        │   ├── marquee-selection-controller.test.mjs
        │   ├── selection-controller.mjs
        │   └── selection-controller.test.mjs
        ├── import/
        │   ├── import-parsers.mjs
        │   └── import-parsers.test.mjs
        ├── text-sync/
        │   ├── scheme-diff.mjs
        │   ├── scheme-diff.test.mjs
        │   ├── scheme-text.mjs
        │   ├── scheme-text.test.mjs
        │   ├── structured-text-parser.mjs
        │   ├── structured-text-parser.test.mjs
        │   └── text-sync-ui-v1.mjs
        └── workspace/
            ├── workspace-history.mjs
            └── workspace-history.test.mjs
```

## Карта ответственности

| Путь | Назначение | Статус |
|---|---|---|
| `styles/base.css` | Базовые токены и глобальные правила | Вынесен |
| `styles/layout/topbar.css` | Верхняя панель и вкладки | Вынесен |
| `styles/layout/workspace.css` | Холст и рабочая область | Вынесен |
| `styles/components/toolbar.css` | Панель инструментов | Вынесен |
| `styles/components/viewport-controls.css` | Управление масштабом | Вынесен |
| `styles/components/workspace-readout.css` | Индикатор состояния рабочей области | Вынесен |
| `styles/components/connection-actions.css` | Панель действий со связями | Вынесен |
| `styles/components/block-card.css` | Карточки блоков | Вынесен |
| `styles/features/overlays.css` | Инспектор, экспорт, навигация, импорт и синхронизация | Вынесен; требует дальнейшего дробления |
| `scripts/app-v11.mjs` | Точка входа v11 и composition root | ES module; UI-оркестрация, wiring и часть feature-логики ещё остаются здесь |
| `scripts/features/blocks/block-commands.mjs` | Модельные операции создания, удаления и дублирования блоков | Выделен; unit-тесты; не управляет DOM или UI-state |
| `scripts/features/blocks/block-view.mjs` и `block-renderer.mjs` | DOM одной карточки и полная перерисовка коллекции | Выделены; renderer сообщает измерения через callback |
| `scripts/features/blocks/block-drag-controller.mjs` и `block-resize-controller.mjs` | Жесты перемещения и изменения размера блока | Выделены; unit-тесты |
| `scripts/features/selection/marquee-selection-controller.mjs` | Рамочное выделение | Выделен; unit-тесты |
| `scripts/features/workspace/workspace-history.mjs` | Снимки состояния, Undo/Redo, сохранение и восстановление рабочего пространства | Выделен; зависимости передаются фабрике |
| `scripts/features/canvas/viewport-controller.mjs` | Преобразование координат, pan/zoom, вписывание схемы, индикатор масштаба | Выделен; DOM-узлы и callbacks передаются фабрике |
| `scripts/model/connection-geometry.mjs` | Геометрия точек подключения и кривых связей | Выделен; тестируется отдельно |
| `scripts/model/scheme-merge.mjs` | Слияние импортированной схемы с текущей | Выделен; тестируется отдельно |
| `scripts/model/legacy-scheme.mjs` | Создание схем, поиск текущего уровня, нормализация стиля и синхронизация цветов | Выделен; тестируется отдельно |
| `scripts/utils/math.mjs` | Общие математические функции (`clamp`) | Выделен; тестируется отдельно |
| `scripts/utils/text.mjs` | Чистые текстовые функции: экранирование, кодирование метаданных, имя файла, перенос текста | Выделен; тестируется отдельно |
| `scripts/features/appearance/appearance-themes.js` | Определения встроенных тем и палитр | Перенесён; classic script, публикует `window.PLOSKOST_THEMES` |
| `scripts/features/appearance/appearance-runtime.js` | Чтение настроек и применение темы/типографики | Перенесён; classic script |
| `scripts/features/import/import-parsers.mjs` | Разбор legacy-разметки `[[БЛОК]]` и преобразование JSON в схемы | Выделен; тестируется отдельно |
| `scripts/features/text-sync/scheme-diff.mjs` | Расчёт изменений между схемами | Выделен; тестируется отдельно |
| `scripts/features/text-sync/scheme-text.mjs` | Сериализация legacy-схемы в текст | Выделен; тестируется отдельно |
| `scripts/features/text-sync/structured-text-parser.mjs` | Разбор структурированного текста в legacy-модель | Выделен; тестируется отдельно |
| `scripts/features/text-sync/text-sync-ui-v1.mjs` | UI двусторонней синхронизации текста и схемы | Подключён как ES module |
| `core/model.mjs`, `core/text-sync.mjs` (вне `src/`) | Общие операции, используемые UI синхронизации | Оставлены в `core/`, так как являются зависимостями нескольких частей репозитория |

## Правила навигации и зависимостей

1. HTML в корне остаётся deploy-точкой входа; `app-v11.mjs` — модульная точка входа приложения.
2. Перед выделением функций фиксировать входы, выходы, изменяемое состояние, DOM-зависимости и побочные эффекты.
3. Новые feature-модули размещать в `scripts/features/<feature>/`; разделять commands/view/controller только при наличии независимых контрактов.
4. Чистые операции над данными не должны импортировать DOM/UI.
5. Состояние и DOM передавать через аргументы фабрики/контроллера; не добавлять скрытые глобальные зависимости.
6. Общие зависимости не перемещать, пока не проверены все их импорты и тесты во всех версиях редактора.
7. Не использовать номер версии файла как критерий принадлежности: принадлежность определяется реальными импортами и точками входа.

## Что пока не сделано

- Основной IIFE в `app-v11.mjs` ещё не разделён полностью: остаются orchestration блоков, style panel, связи, навигация, импортный UI/размещение, экспорт и DOM-инициализация.
- `startPan`, drag/resize блоков и marquee selection вынесены в отдельные контроллеры.
- Контроллеры selection и marquee вынесены; composition root связывает их callbacks с остальным приложением.
- CSS v11 разделён на 9 файлов; `features/overlays.css` пока укрупнён.
- `src/` ещё не является единственным источником deploy-страницы.
- Сборщик и автоматическая генерация deploy-HTML не созданы.
- Проверки циклических/запрещённых импортов ещё не добавлены.

См. также [аудит v11](../docs/v11-architecture-audit.md) и [план BEM-архитектуры](../docs/bem-architecture.md).


## Актуализация 2026-12-31

Команды блоков выделены в `features/blocks/block-commands.mjs`. Модуль выполняет только операции над переданной схемой; смена инструмента, выделение, render, фокус и history остаются в `app-v11.mjs`. `deleteSelected` и `duplicateSelected` намеренно остаются UI-оркестрацией. Тесты команд входят в glob-проверку `src/scripts/features/blocks/*.test.mjs`; workflow также проверяет синтаксис нового модуля.
