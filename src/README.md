# Исходники Ploskost

Эта папка содержит исходные стили и JavaScript текущей архитектурной ветки. Пользовательская deploy-точка входа пока остаётся в корне репозитория: `ploskost_dorabotka_interactions_v11.html`.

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
    ├── model/
    │   ├── legacy-scheme.mjs
    │   └── legacy-scheme.test.mjs
    ├── utils/
    │   ├── text.mjs
    │   ├── text.test.mjs
    │   ├── geometry.mjs
    │   └── geometry.test.mjs
    └── features/
        ├── appearance/
        │   ├── appearance-themes.js
        │   └── appearance-runtime.js
        └── text-sync/
            └── text-sync-ui-v1.mjs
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
| `styles/features/overlays.css` | Инспектор, экспорт, навигация, импорт и синхронизация | Вынесен; требуется дальнейшее дробление |
| Путь | Назначение | Статус |
|---|---|---|
| `scripts/app-v11.mjs` | Точка входа v11 и основной IIFE | ES module; IIFE пока единый |
| `scripts/model/connection-geometry.mjs` | Расчёт точек пересечения блоков и контрольных точек кривой связи | Выделен; тестируется отдельно |
| `scripts/model/scheme-merge.mjs` | Слияние импортированной схемы с текущей: сохранение позиций/стилей/ID вложенности и фильтрация связей | Выделен; тестируется отдельно |
| `scripts/model/legacy-scheme.mjs` | Создание схем, поиск корневой/текущей вложенной схемы, нормализация стиля и рекурсивная синхронизация цветов | Выделен; тестируется отдельно |
| `scripts/utils/math.mjs` | Общие математические функции (`clamp`) | Выделен; тестируется отдельно |
| `scripts/utils/text.mjs` | Чистые текстовые функции: экранирование, кодирование метаданных, имя файла, перенос текста | Выделен; тестируется отдельно |
| `scripts/features/appearance/appearance-themes.js` | Определения встроенных тем и палитр | Перенесён; classic script, публикует `window.PLOSKOST_THEMES` |
| `scripts/features/appearance/appearance-runtime.js` | Чтение настроек и применение темы/типографики | Перенесён; classic script, использует `window.PLOSKOST_THEMES` |
| `scripts/features/text-sync/scheme-diff.mjs` | Расчёт изменений между схемами: блоки, вложенность, порядок и связи | Выделен; тестируется отдельно |
| `scripts/features/import/import-parsers.mjs` | Разбор legacy-разметки `[[БЛОК]]` и преобразование JSON в схемы | Выделен; тестируется отдельно |
| `scripts/features/text-sync/structured-text-parser.mjs` | Разбор структурированного текста в legacy-модель с проверкой ID и связей | Выделен; тестируется отдельно |
| `scripts/features/text-sync/scheme-text.mjs` | Сериализация legacy-схемы в текст с устойчивыми ID блоков и метаданными связей | Выделен; тестируется отдельно |
| `scripts/features/text-sync/text-sync-ui-v1.mjs` | UI двусторонней синхронизации текста и схемы | Перенесён; ES module |
| `core/model.mjs`, `core/text-sync.mjs` (вне `src/`) | Общие модельные и текстовые операции, используемые UI синхронизации | Оставлены в `core/`, так как являются зависимостями нескольких частей репозитория |

## Правила навигации и зависимостей

1. `app-v11.mjs` — модульная точка входа с временным монолитным IIFE внутри, а не целевая конечная архитектура.
2. При выделении функций из него сначала фиксировать входы, выходы, изменяемое состояние, DOM-зависимости и побочные эффекты.
3. Новые feature-модули размещать в `scripts/features/<feature>/`; внутри разделять `commands`, `view` и `controller`, только когда у частей есть реальные независимые контракты.
4. Чистые операции над данными не должны импортировать DOM/UI.
5. Общие зависимости не перемещать, пока не проверены все их импорты и тесты во всех версиях редактора.
6. Не использовать номер версии файла как критерий принадлежности: принадлежность определяется реальными импортами и точками входа.

## Что пока не сделано

- Основной IIFE в `app-v11.mjs` ещё не разрезан на feature-модули.
- CSS v11 разделён на 9 файлов по областям ответственности; файл `features/overlays.css` пока остаётся укрупнённым.
- `src/` ещё не является единственным источником deploy-страницы.
- Сборщик и автоматическая генерация deploy-HTML не созданы.
- Проверки циклических/запрещённых импортов ещё не добавлены.

См. также [аудит v11](../docs/v11-architecture-audit.md) и [план BEM-архитектуры](../docs/bem-architecture.md).
