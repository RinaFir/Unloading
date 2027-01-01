# Архитектурный контракт блоков v11

> Статус: **частично реализован**. Нормализация стилей вынесена в `model/block-style-model.mjs`, применение нормализованного snapshot к DOM — в `features/blocks/block-style-view.mjs`, DOM одной карточки — в `features/blocks/block-view.mjs`, renderer коллекции — в `features/blocks/block-renderer.mjs`, команды — в `features/blocks/block-commands.mjs`, UI панели оформления — в `features/blocks/block-style-panel.mjs`.
>
> Область: операции над блоками, DOM-представление одной карточки, отрисовка коллекции, выделение и оформление. Источник истины текущего поведения — `src/scripts/app-v11.mjs` и подключённые модули. Контракт описывает целевые границы и отдельно фиксирует фактически перенесённые части.

## 1. Архитектурные цели и ограничения

1. Разделить модель, прикладные сценарии, интерактивные контроллеры и DOM-представление.
2. У каждого модуля должна быть одна причина для изменения.
3. Зависимости передаются явно. Не использовать скрытые глобальные переменные и обратные импорты в app entry point.
4. Сохранить формат legacy-схем v11, DOM hooks, порядок элементов, pointer/click semantics, историю, сохранение и совместимость текущей deploy-страницы.
5. Переносить вертикальными небольшими этапами. Не совмещать архитектурный перенос с изменением поведения или массовым BEM-переименованием.
6. Не вводить event bus, универсальный DI-контейнер, базовые классы, глобальный store или абстракции «на будущее» без конкретной потребности.
7. Не оптимизировать полную перерисовку до завершения безопасного переноса и измерения производительности.

## 2. Целевая архитектура

### 2.1 Слои

```text
app-v11.mjs                         composition root / временная точка входа
  ├── features/                     пользовательские сценарии и UI-функции
  │    ├── blocks/
  │    ├── connections/
  │    ├── selection/
  │    ├── canvas/
  │    ├── schemes/
  │    ├── import/
  │    ├── export/
  │    ├── text-sync/
  │    ├── appearance/
  │    └── workspace/
  ├── model/                        структура схем и правила данных
  └── utils/                        независимые общие функции
```

Не создавать общий `ui/` как свалку компонентов: DOM-представление располагается рядом с feature, которому принадлежит. `app-v11.mjs` пока остаётся composition root и точкой входа, а не местом реализации бизнес-логики. Перемещение самого entry point — отдельный этап после проверки способа загрузки deploy HTML.

### 2.2 Направление зависимостей

```text
composition root
  ├── связывает application commands
  ├── связывает interaction controllers
  └── связывает view / renderer

features (application + interaction + view)
  └── используют model и переданные порты соседних features

model
  └── utils (только если действительно нужны)
```

Правила:

- `model` не импортирует DOM, browser globals, `features` или composition root.
- `block-view` не импортирует команды, модель, history, storage или другие features.
- `block-renderer` использует DOM-контейнер и фабрику view, но не меняет модель и не сохраняет её.
- `block-commands` не создаёт DOM и не знает CSS-классов.
- Контроллеры drag/resize/selection владеют соответствующим взаимодействием и вызывают переданные callbacks; они не знают внутреннее устройство карточки.
- Связи, навигация схем и импорт остаются владельцами своих сценариев. Блок вызывает их через callbacks, не импортируя их реализацию.
- Feature-модули не импортируют `app-v11.mjs`. Циклические импорты запрещены.
- Зависимость между features передаётся узким портом/callback, а не импортом всего соседнего контроллера, если тот не является самостоятельной общей службой.

## 3. Целевое дерево модулей блоков

```text
src/scripts/features/blocks/
├── block-commands.mjs
├── block-view.mjs
├── block-renderer.mjs
├── block-style-view.mjs
├── block-style-panel.mjs
├── block-drag-controller.mjs       # существует
├── block-resize-controller.mjs     # существует
└── *.test.mjs
```

Модельная нормализация стилей находится в `src/scripts/model/block-style-model.mjs`, так как это правило legacy-данных, а не DOM-функция feature. Не создавать файлы заранее только ради соответствия дереву. Каждый модуль появляется вместе с переносом конкретной ответственности и тестами.

## 4. Контракты модулей

### 4.1 `block-commands.mjs` — операции над моделью блоков

Владеет только прикладными операциями над данными текущей схемы:

- создать блок в заданной world-позиции;
- удалить блок и его входящие/исходящие связи;
- дублировать блок с новым ID и копией вложенной схемы.

Предлагаемый API:

```js
createBlockCommands({
  getCurrentScheme,
  createId,
  chooseColor,
  defaultBlockStyle,
  normalizeScheme
}) => ({
  createAt(position),
  deleteById(blockId),
  duplicateById(blockId)
})
```

Контракт:

- `getCurrentScheme()` вызывается на момент операции; модуль не кэширует ссылку на текущую схему.
- `createId()` и `chooseColor()` передаются извне, чтобы результат можно было тестировать детерминированно.
- Команды изменяют модель и возвращают явный результат операции (созданный/удалённый/скопированный блок и удалённые связи, если применимо).
- Если схема или блок не найдены, команда возвращает согласованный результат «не выполнено»; не обращается к DOM и не показывает UI-ошибку.
- Удаление удаляет только связи, где удаляемый ID стоит в `fromId` или `toId`. Другие блоки и вложенные схемы не меняются.
- Дублирование назначает новый ID только копии; существующие ID не переназначаются. Сохраняются текущие поля блока, включая текст, координаты, размеры, цвет, стиль и вложенную схему; вложенная схема нормализуется по текущему legacy-контракту.
- Команды не управляют выделением, инструментами, фокусом, рендером, историей, localStorage или сообщениями пользователю.
- `deleteSelected` и `duplicateSelected` не являются обязанностями этого модуля: это orchestration UI, так как удаление выбранной связи принадлежит feature connections.

**Почему так:** команды остаются проверяемыми без браузера. Выбор инструмента, выделение, фокус и перерисовка координируются composition root после результата команды.

### 4.2 `block-view.mjs` — DOM одной карточки

Предлагаемый API:

```js
createBlockView({
  documentRef,
  palette,
  getViewState,
  applyStyle,
  onTextInput,
  onColorSelect,
  onSelect,
  onToggleSelect,
  onPanStart,
  onConnectBlock,
  onConnectPort,
  onOpenChild,
  onOpenTextImporter,
  onDuplicate,
  onDelete,
  onDragStart,
  onResizeStart
}) => ({
  createElement(block, styleSnapshot)
})
```

`getViewState()` возвращает узкий snapshot только нужных представлению значений:
- `tool`;
- `selectedBlockIds`;
- `connectStartBlockId`.

Не передавать полный глобальный `state`, если достаточно этих полей.

Обязанности:

- создать DOM одного блока, навесить локальные обработчики и вернуть корневой элемент;
- использовать только переданный `documentRef`;
- читать данные блока для построения DOM, но не изменять модель;
- вызывать callbacks с ID и простыми значениями; не вызывать `render()`, историю, storage или функции других features;
- применять style snapshot через переданный `applyStyle`, не нормализуя и не изменяя данные блока;
- не вставлять корневой элемент в `blocksLayer` — это ответственность renderer.

Payload callbacks:

| Callback | Payload |
|---|---|
| `onTextInput` | `{ blockId, text }` |
| `onColorSelect` | `{ blockId, color }` |
| `onSelect` | `{ blockId }` |
| `onClearConnection` | без аргументов |
| `onToggleSelect` | `{ blockId }` |
| `onPanStart` | `{ event, blockId }` |
| `onConnectBlock` | `{ blockId }` |
| `onConnectPort` | `{ blockId, side }` |
| `onOpenChild` | `{ blockId }` |
| `onOpenTextImporter` | `{ blockId }` |
| `onDuplicate` | `{ blockId }` |
| `onDelete` | `{ blockId }` |
| `onDragStart` | `{ event, blockId }` |
| `onResizeStart` | `{ event, blockId }` |

Сырые DOM events разрешены только для запуска существующих pointer-контроллеров, которым нужны координаты, pointerId и currentTarget. Остальные callbacks получают нормализованные значения.

Особые требования к событиям:

- Сохранить `contentEditable`, `spellcheck=false` и редактирование текста при любом инструменте.
- `pointerdown` на текстовом поле не должен запускать pan или drag.
- `onSelect` при фокусе текста не очищает выбранную связь; `onClearConnection` вызывается отдельно только при `pointerdown` карточки в режиме select.
- Порты и кнопки не должны всплытием запускать выбор/перетаскивание родительского блока.
- Сохранить различие select/pan/connect, ctrl/meta/shift для множественного выделения и текущее поведение клика по блоку в режиме connect.
- View не подписывается на глобальные `window`/ `document` события. Pointer lifecycle остаётся в соответствующих контроллерах.

### 4.3 `block-renderer.mjs` — жизненный цикл коллекции DOM

Предлагаемый API:

```js
createBlockRenderer({
  blocksLayer,
  createBlockElement,
  onMeasureBlock
}) => ({
  render(blocks, viewState),
  clear()
})
```

Контракт:

- Каждый вызов `render(blocks, viewState)` получает актуальный массив и актуальный snapshot; не хранит ссылку на схему.
- Renderer создаёт карточки через `createBlockElement`, вставляет их в `blocksLayer` в порядке модели и управляет только DOM-узлами этого слоя.
- На первом этапе сохраняется текущая полная перерисовка. Keyed/incremental rendering не входит в этот перенос.
- Renderer не меняет входные блоки, не записывает размеры в модель, не вызывает команды и не сохраняет данные.
- После вставки и layout renderer сообщает измерения обычных блоков через `onMeasureBlock({ blockId, width, height })`. Для `isResized` измерение не должно перезаписывать заданные размеры.
- Если размеры недоступны, не подставлять фиктивные значения. Измерение должно быть проверяемо в тестах.
- Callback измерения — порт наружу. Composition root решает, как обновить legacy-модель, когда обновить связи и как сохранить результат.

### 4.4 Оформление блока

Разделить три уровня:

- `block-style-model.mjs`: правила legacy-нормализации/миграции данных стиля. Сейчас `normalizeBlockStyle` из `model/legacy-scheme.mjs` мутирует переданный блок и синхронизирует `block.color` с `block.style.background`. При переносе это поведение нельзя молча менять. Сначала сохранить его тестами; чистое вычисление snapshot можно добавить отдельно, если оно реально нужно.
- `block-style-view.mjs`: применяет уже нормализованный snapshot к DOM-элементу. Не импортирует нормализатор и не меняет модель.
- `block-style-panel.mjs`: отдельный UI-компонент панели настройки. Не является частью карточки блока и не должен попадать в `block-view.mjs`.

### 4.5 Composition root / orchestration

Composition root — единственное место, где соединяются команды, view, renderer, selection, drag/resize, connections, schemes, import и workspace history.

Он:
- создаёт модули и передаёт зависимости;
- превращает callbacks view в вызовы соответствующих feature;
- после команды координирует selection, смену инструмента, фокус, обновление отображения и сохранение;
- задаёт ровно одну политику render/save для каждого сценария.

Не дублировать side effects: например, если общий `render()` уже вызывает `workspaceHistory.scheduleSave()`, вызывающий код не должен без причины вызывать второе сохранение.

## 5. Владение данными и эффектами

| Что | Владелец |
|---|---|
| `scheme.blocks`, `scheme.connections` | legacy model / block & connection commands |
| Текущая схема и путь навигации | scheme state / schemes feature |
| Текущий инструмент и выбранные ID | editor state / selection controller |
| Pointer capture и lifecycle жеста | drag/resize/pan controllers |
| DOM одного блока | block view |
| DOM-коллекция блоков | block renderer |
| Нормализация legacy style | block style model |
| CSS styles на DOM-узле | block style view |
| Панель настройки стиля | block style panel |
| Undo/Redo и persistence | workspace history |
| SVG связей | connections feature |
| Переход во вложенную схему | schemes feature |
| Диалог разложения текста | import feature |
| Связывание всех частей | composition root |

Модель — источник истины. DOM является её проекцией, а не вторым хранилищем. Исключение только временное редактирование contenteditable до вызова `onTextInput`; callback обязан синхронизировать текст с моделью.

## 6. DOM-контракт и совместимость

До отдельной миграции DOM hooks сохранить:

- ID карточки `block-{id}`;
- классы `block-card`, `block-card__text`, `block-card__handle`, `block-card__port`, `block-card__toolbar`, `block-card__action`, `block-card__palette`, `block-card__swatch`, `block-card__resize-handle` и все используемые модификаторы;
- `data-side` на портах;
- текущую структуру и порядок интерактивных элементов;
- поведение всплытия, фокусировки и contenteditable.

Не переименовывать ID или классы в рамках переноса JS. Не использовать CSS-класс как межмодульный API, если действие можно передать callback'ом. Нельзя удалять hook, пока не проверены CSS, runtime и тесты.

## 7. Проверки

### Unit

- Commands: create/delete/duplicate; ID; вложенные схемы; удаление только связанных endpoint connections; отсутствие побочных эффектов UI.
- View: DOM-структура, классы, ID, текст, порты, toolbar, nested metadata, resize handle.
- View callbacks: каждый action вызывает ровно один правильный callback с точным payload.
- View modes: select/pan/connect; модификаторы multi-select; текст остаётся редактируемым; pointerdown не протекает из текста/кнопок.
- Renderer: порядок блоков, очистка старого DOM, измерение только обычных блоков, отсутствие мутаций модели.
- Style: сохранённый background, миграция старых значений, числовые параметры и согласованность `color` / `style.background`.
- Composition: каждый callback направлен в правильную feature; одна операция не вызывает двойное сохранение.

### Browser regression

Проверять в реальном v11 после интеграции:

1. Создание блока, выбор, автоматический фокус текста.
2. Ввод текста, измерение геометрии, сохранение после reload.
3. Цвет через общую палитру и мини-палитру карточки.
4. Настройка шрифта, размера, выравнивания, рамки и фона.
5. Перемещение одиночного и группового выделения, marquee, resize.
6. Соединения через блок и порты; удаление блока удаляет только его связи.
7. Дублирование с новым ID и корректной вложенной схемой.
8. Открытие вложенной схемы и запуск импорта текста из блока.
9. Undo/Redo для сценариев, которые входят в текущую историю.

### Архитектурные проверки

После появления модулей добавить автоматические правила:

- model не импортирует features, DOM и browser globals;
- block view не импортирует commands/history/storage;
- renderer не импортирует model mutators;
- feature modules не импортируют composition root;
- циклы запрещены;
- каждый локальный import разрешается.

## 8. Порядок реализации

1. Зафиксировать тесты текущего style normalization; вынести model style behavior без изменения семантики.
2. Вынести style application к DOM.
3. Вынести создание одного блока в view через callbacks.
4. Вынести renderer; отдельно проверить геометрию обычных и resized блоков.
5. Вынести команды модели. UI orchestration оставить в composition root. **Выполнено.**
6. Отделить style panel от composition root; модельные изменения и история остаются за callback в composition root. **Реализовано; browser regression ожидает проверки текущего HEAD.**
7. Добавить архитектурные import rules.
8. После каждого шага запускать Node tests; после интеграции view/renderer/style panel — browser regression на точном HEAD.

Не выполнять все этапы одним коммитом. Не менять `main`. Рабочий deploy HTML должен оставаться доступным до появления проверенной сборки.

## 9. Критерии принятия

Контракт считается реализованным только когда:

- модули существуют и подключены через composition root;
- в `app-v11.mjs` не осталось дублирующих реализаций вынесенных функций;
- публичные API и callbacks покрыты unit tests;
- browser regression проходит;
- архитектурная проверка подтверждает разрешённые направления импортов;
- документация отражает фактический код и точный CI HEAD.

Текущий статус: **«частично реализован»**. Style panel вынесена и подключена; окончательное принятие требует успешных unit/browser проверок и архитектурных правил.


## 10. Фактический перенос панели оформления

Реализован `features/blocks/block-style-panel.mjs` и тесты `block-style-panel.test.mjs`.

Модуль владеет DOM-синхронизацией панели, открытием/закрытием, сворачиванием, ручным перемещением и передачей значений полей через `onStyleChange(key, value)`. Он получает выбранный блок и нормализованный style snapshot через функции composition root.

Изменение модели блока, применение стиля к DOM, измерение размеров, обновление связей и сохранение истории остаются в `app-v11.mjs`. Общая ширина блоков не включена в модуль панели.

Unit tests проверяют синхронизацию полей, disabled-состояние без выбранного блока, закрытие при выборе связи, открытие/закрытие/сворачивание, payload изменения стиля и lifecycle ручного перемещения. Браузерная регрессия для текущего HEAD ещё должна быть подтверждена CI.