# Контракт представления и команд блоков

> Статус: **утверждённый целевой контракт, ещё не реализован**.
>
> Область: блоки рабочей схемы v11 — команды, DOM одного блока, отрисовка коллекции и оформление. Этот документ не утверждает, что перечисленные модули уже существуют. Текущая рабочая реализация остаётся в `src/scripts/app-v11.mjs`.

## 1. Задачи архитектуры

1. Разделить изменение модели, пользовательские сценарии и отображение.
2. Убрать из view прямые зависимости от глобального состояния редактора и функций соседних features.
3. Сделать зависимости модулей явными через параметры фабрик и callbacks.
4. Сохранить существующий DOM-контракт, поведение v11, формат схем и совместимость deploy HTML.
5. Переносить функции по одной границе за раз, с тестами до и после переноса.
6. Не вводить event bus, DI-контейнер, базовые классы или универсальные менеджеры без доказанной необходимости.

## 2. Слои и направление зависимостей

Целевой поток:

```text
app-v11 bootstrap / composition root
        |
        +--> block commands (application)
        |        |
        |        +--> model operations
        |        +--> history / persistence ports
        |        +--> render / selection callbacks
        |
        +--> block renderer (view)
        |        |
        |        +--> block view (single DOM component)
        |        +--> block style view
        |
        +--> interaction controllers
                 |
                 +--> commands / selection callbacks
```

Правила направлений:

- Composition root может создавать модули и соединять их callbacks.
- Application-команды могут обращаться к model и к переданным портам истории/отрисовки/выделения.
- Model не импортирует DOM, view, application, controllers или app entry point.
- View не импортирует команды, историю, хранилище, model-mutators или app entry point.
- Renderer использует view и DOM-контейнер, но не изменяет модель и не сохраняет её.
- Interaction controllers управляют жизненным циклом жеста и вызывают переданные callbacks; они не должны знать устройство view.
- Запрещены циклические импорты. Между слоями не допускаются обходные импорты через app entry point.

## 3. Ответственность модулей

Целевая структура:

```text
src/scripts/features/blocks/
├── block-commands.mjs
├── block-view.mjs
├── block-renderer.mjs
├── block-style-model.mjs
├── block-style-view.mjs
├── block-style-panel.mjs
├── block-drag-controller.mjs       # уже существует
├── block-resize-controller.mjs     # уже существует
└── tests/
    ├── block-commands.test.mjs
    ├── block-view.test.mjs
    ├── block-renderer.test.mjs
    └── block-style-model.test.mjs
```

### 3.1 `block-commands.mjs`

Ответственность: прикладные сценарии изменения блоков.

Включает текущие сценарии:
- создать блок в заданной world-позиции;
- удалить блок и все связи, у которых он является endpoint;
- дублировать блок, назначив новый ID и нормализовав вложенную схему;
- удалить выбранный блок (удаление связи остаётся в feature connections);
- дублировать выбранный блок.

Не отвечает за:
- создание DOM;
- обработчики pointer/click;
- вычисление геометрии DOM;
- построение SVG связей;
- внутренности панели оформления.

Предлагаемый контракт фабрики:

```js
createBlockCommands({
  state,
  getCurrentScheme,
  createId,
  palette,
  defaultBlockStyle,
  normalizeScheme,
  setSelectedBlocks,
  setTool,
  render,
  scheduleSave,
  reportError
}) => {
  addBlockAt(position)
  deleteBlock(blockId)
  duplicateBlock(blockId)
  deleteSelected()
  duplicateSelected()
}
```

Требования к операциям:

- Получать актуальную схему через `getCurrentScheme()`, а не хранить ссылку на схему при создании фабрики.
- Проверять отсутствие схемы/блока до изменения данных.
- Не менять ID уже существующих блоков.
- При удалении блока удалять только его собственные связи по `fromId` / `toId`; не затрагивать другие блоки и вложенные схемы.
- Дублирование создаёт новый ID; сохраняет текст, геометрию, цвет, стиль и вложенную схему согласно текущему поведению.
- Не вызывать DOM API.
- Не делать скрытых сохранений. Каждая команда должна иметь явно заданную политику render/save, совместимую с текущим поведением.
- Ошибки создания должны сохранять диагностический этап и передаваться через `reportError`; UI-текст ошибки не должен формироваться внутри model.

### 3.2 `block-view.mjs`

Ответственность: создать DOM-представление **одного** блока и подключить локальные DOM-события к callbacks.

Предлагаемый контракт:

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
  onConnectBlock,
  onConnectPort,
  onOpenChild,
  onOpenTextImporter,
  onDuplicate,
  onDelete,
  onDragStart,
  onResizeStart
}) => ({
  createElement(block)
})
```

`getViewState()` возвращает только нужные представлению значения, например:
- текущий инструмент;
- набор выбранных ID;
- ID блока, от которого начинается соединение.

Представление не получает весь объект глобального `state`, если можно передать узкий read-only snapshot.

Правила:

- `createElement(block)` создаёт DOM и возвращает корневой элемент; не вставляет его в `blocksLayer`.
- DOM hooks сохраняются: `#block-{id}`, классы `block-card*`, `.block-card__text`, `.block-card__handle`, порты, toolbar и resize handle.
- Сохранить `contentEditable`, `spellcheck`, клавиатурное и pointer-поведение текста, включая stopPropagation, чтобы редактирование не запускало pan/drag.
- При изменении текста вызвать `onTextInput({blockId, text, element})`; не записывать текст в модель напрямую. Composition root/application callback обновляет модель и запускает текущую политику измерения/сохранения.
- Палитра вызывает `onColorSelect({blockId, color})`; view не меняет `block.color` или `block.style`.
- Действия duplicate/delete/open-child/import передают ID блока, а не замыкание на изменяемую модель.
- Drag/resize передают исходное событие и ID/ссылку на блок по согласованному контракту; контроллеры продолжают владеть pointer lifecycle.
- View не вызывает `render()`, `scheduleSave()`, `currentScheme()`, `localStorage` или глобальный `document.getElementById`.
- Все обработчики создаются на узлах данного блока; view не подписывается на глобальные window/document events, кроме явно переданного controller callback.

### 3.3 `block-renderer.mjs`

Ответственность: согласовать модельную коллекцию блоков с DOM-контейнером.

Предлагаемый контракт:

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

Правила:

- Renderer получает массив блоков и read-only view state при каждом render; не хранит устаревшую ссылку на текущую схему.
- Renderer создаёт элементы через `createBlockElement`, вставляет их в `blocksLayer` и отвечает только за lifecycle этих DOM-узлов.
- На первом этапе допускается полная перерисовка, как в текущем `renderBlocks()`. Инкрементальное обновление — отдельная оптимизация после тестов и профилирования.
- Renderer не изменяет `block.w`, `block.h`, `block.text`, `block.style` и не сохраняет состояние.
- Для не-resized блоков renderer после layout сообщает измеренные размеры через `onMeasureBlock({blockId, width, height})`. Composition root передаёт их в отдельную прикладную операцию обновления измеренной геометрии. Для `isResized` размеры не переопределяются.
- Если измерение DOM ещё не доступно (например, тестовый DOM), renderer не подставляет выдуманные размеры.
- Порядок DOM-элементов соответствует порядку блоков в схеме.

### 3.4 Оформление

Разделить текущую смешанную ответственность:

- `block-style-model.mjs`: нормализация и миграция данных стиля; чистые функции без DOM.
- `block-style-view.mjs`: применение нормализованного style snapshot к DOM-элементу.
- `block-style-panel.mjs`: UI панели и синхронизация её полей с выбранным блоком; команды изменения стиля передаются снаружи.

Не переносить панель в `block-view.mjs`: панель — отдельный компонент редактора, а не часть карточки блока.

## 4. Контракты событий

Callbacks должны описывать намерение пользователя, а не выполнять скрытые операции.

| Callback | Payload | Кто меняет модель |
|---|---|---|
| `onTextInput` | `{blockId, text, element}` | application command |
| `onColorSelect` | `{blockId, color}` | application command |
| `onSelect` | `{blockId}` | selection controller |
| `onToggleSelect` | `{blockId}` | selection controller |
| `onConnectBlock` | `{blockId}` | connection feature |
| `onConnectPort` | `{blockId, side}` | connection feature |
| `onOpenChild` | `{blockId}` | scheme navigation feature |
| `onOpenTextImporter` | `{blockId}` | import feature |
| `onDuplicate` | `{blockId}` | block commands |
| `onDelete` | `{blockId}` | block commands |
| `onDragStart` | `{event, blockId}` | drag controller |
| `onResizeStart` | `{event, blockId}` | resize controller |

Не передавать DOM-события дальше, если достаточно нормализованного значения. Сырые pointer events допускаются только для запуска существующего drag/resize lifecycle.

## 5. Владение состоянием и побочные эффекты

| Данные / эффект | Владелец |
|---|---|
| `scheme.blocks`, `scheme.connections` | model / application commands |
| Текущий инструмент и выбранные ID | editor state / selection controller |
| Pointer lifecycle и capture | соответствующий interaction controller |
| DOM одного блока | block view |
| Коллекция DOM блоков | block renderer |
| Нормализованные значения стиля | block style model |
| Применение стиля к элементу | block style view |
| Undo/Redo и persistence | workspace history |
| Вызов общей перерисовки | composition root / application orchestration |
| Связи SVG | feature connections |
| Переход во вложенную схему | feature schemes |
| Диалог разложения текста | feature import |

Не вводить отдельную копию данных блока в view. Модель — источник истины; DOM — её проекция. Исключение — временное редактирование contenteditable до передачи текста callback'ом, после чего модель синхронизируется.

## 6. Публичные DOM hooks и совместимость

До отдельной задачи по изменению DOM-контракта сохранить:
- ID блока `block-{id}`;
- все используемые CSS-классы `block-card` и его элементы/модификаторы;
- `data-side` на портах;
- доступность текстового поля для тестов и пользовательского ввода;
- кнопки duplicate/delete и вложенной навигации;
- существующий порядок элементов и поведение всплытия событий.

CSS-классы не использовать как внутренний API между JS-модулями, если можно использовать callback или `data-*` hook. Однако нельзя удалять существующий класс, пока его использование в CSS, тестах и runtime не проверено.

## 7. Проверки перед переносом и после него

### Unit tests

- Создание DOM блока: правильные классы, ID, текст, порты, кнопки, container metadata, resize handle.
- События: каждый пользовательский action вызывает ровно нужный callback с корректным payload.
- Режимы select/pan/connect и модификаторы множественного выделения.
- Текстовое поле остаётся редактируемым и не запускает pan/drag от pointerdown.
- Renderer сохраняет порядок блоков, очищает старый DOM и вызывает измерение только для обычных блоков.
- Renderer не мутирует входные объекты.
- Команды create/delete/duplicate проверяют связи, ID, вложенные схемы, selection, render/save и ошибки.
- Style model покрывает миграцию старых значений, сохранённый background, цвет и числовые параметры.

### Browser regression

Проверить реальный v11:
1. Создание блока и автоматический фокус текста.
2. Ввод текста, изменение размера и сохранение после перезагрузки.
3. Выбор цвета через toolbar и мини-палитру блока.
4. Изменение шрифта, размера, выравнивания, рамки и фона.
5. Drag одного и группы блоков, marquee и resize.
6. Соединения через блок и порты; удаление блока удаляет его связи.
7. Дублирование блока с вложенной схемой.
8. Открытие вложенной схемы и запуск импорта текста из блока.
9. Undo/Redo после каждой операции, которая сейчас входит в историю.

### Статические ограничения

После появления модулей добавить архитектурную проверку:
- model не импортирует features/ui/DOM;
- view не импортирует commands/history/storage;
- renderer не импортирует model mutators;
- feature modules не импортируют `app-v11.mjs`;
- нет циклов;
- каждый локальный import разрешается.

## 8. План миграции

1. Вынести чистую нормализацию стиля и покрыть тестами.
2. Вынести применение стиля к DOM.
3. Вынести создание одного DOM-блока через callbacks; не менять внешний DOM-контракт.
4. Вынести renderer и отделить измерение геометрии от мутации модели.
5. Вынести block commands и явно закрепить политику render/history/save.
6. Отделить style panel.
7. Добавить архитектурные import rules.
8. После каждого шага запускать Node tests; после связанного набора — полный browser CI на точном HEAD.

Не выполнять массовый перенос всех перечисленных частей одним коммитом. Не менять `main`. Рабочий deploy HTML должен оставаться доступным и функциональным до появления проверенной воспроизводимой сборки.

## 9. Критерии принятия контракта

Контракт считается реализованным только когда:
- модули существуют и подключены из composition root;
- app entry point не содержит дублирующих реализаций вынесенных функций;
- unit tests покрывают публичные API и события;
- browser regression проходит;
- архитектурная проверка подтверждает разрешённые направления импортов;
- документация обновлена по фактическому коду, а не по целевой структуре.

До выполнения этих критериев статус остаётся **«контракт зафиксирован; реализация не начата»**.
