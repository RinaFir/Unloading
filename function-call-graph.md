# Function call graph — Ploskost v11

> Начальный индекс функций канонического `ploskost_dorabotka_interactions_v11.html` (blob SHA `3e8454ecafb4a560826f20d02cbf7883f0a9c419`). Это инвентаризация объявлений, а не утверждение о связях вызовов. Детальные связи с разрешением лексических областей строит `tools/analyze-function-calls.mjs`; CI перегенерирует этот файл и фиксирует обновление.

## Сводка

- Точка входа: `ploskost_dorabotka_interactions_v11.html`.
- Обнаружено объявлений `function`: **147**.
- Вложенные callback-функции с одинаковыми именами (`move`, `up`, `cleanup`) — разные функции в разных областях видимости; одинаковое имя не означает общую реализацию.
- Точные рёбра вызовов нельзя достоверно получить простым поиском имён; для этого используется AST + eslint-scope.

## Карта подсистем

```mermaid
flowchart TD
  UI[DOM events / controls] --> TOOLS[Инструменты и взаимодействия]
  UI --> SCHEMES[Управление схемами]
  UI --> IMPORT[Импорт и текстовая синхронизация]
  UI --> EXPORT[Экспорт]
  TOOLS --> STATE[state / currentScheme]
  SCHEMES --> STATE
  IMPORT --> STATE
  STATE --> HISTORY[Undo / Redo]
  STATE --> STORAGE[localStorage]
  STATE --> RENDER[render]
  RENDER --> BLOCKS[renderBlocks / buildBlockEl]
  RENDER --> LINKS[renderConnections]
  RENDER --> STROKES[renderStrokes]
  EXPORT --> HTML[exportHTML]
  EXPORT --> PNG[exportPNG]
  EXPORT --> JSON[exportCurrent / exportAll]
```

## Индекс функций по подсистемам

### Модель, история, сохранение

- `makeScheme()` — строка 555
- `historySnapshot()` — строка 586
- `updateHistoryButtons()` — строка 587
- `trackWorkspaceHistory()` — строка 588
- `commitWorkspaceHistory()` — строка 589
- `applyHistorySnapshot()` — строка 590
- `undoWorkspace()` — строка 591
- `redoWorkspace()` — строка 592
- `restoreWorkspace()` — строка 593
- `persistWorkspaceNow()` — строка 617
- `scheduleWorkspaceSave()` — строка 623
- `rootScheme()` — строка 629
- `currentScheme()` — строка 630
- `clamp()` — строка 640

### Стили, viewport и инструменты

- `applyGlobalBlockWidth()` — строка 669
- `blockStyle()` — строка 692
- `applyBlockStyleToElement()` — строка 703
- `selectedBlock()` — строка 719
- `positionStylePanel()` — строка 722
- `syncStylePanel()` — строка 763
- `updateSelectedBlockStyle()` — строка 777
- `screenToWorld()` — строка 804
- `borderPoint()` — строка 809
- `applyTransform()` — строка 821
- `updateReadout()` — строка 827
- `zoomAt()` — строка 831
- `zoomReset()` — строка 841
- `fitToContent()` — строка 842
- `startPan()` — строка 858
- `cleanup()` — строка 866
- `move()` — строка 874
- `up()` — строка 879
- `setSelectedBlocks()` — строка 886
- `setSelectedBlock()` — строка 893
- `toggleSelectedBlock()` — строка 894
- `setSelectedConnection()` — строка 895
- `updateConnectHighlight()` — строка 901
- `startBlockDrag()` — строка 907
- `cleanup()` — строка 918
- `move()` — строка 925
- `up()` — строка 936
- `startBlockResize()` — строка 941
- `move()` — строка 945
- `up()` — строка 953
- `startDraw()` — строка 958
- `updatePoly()` — строка 966
- `move()` — строка 968
- `up()` — строка 969
- `eraseStroke()` — строка 972

### Связи и CRUD блоков

- `onBlockClickForConnect()` — строка 975
- `onPortClick()` — строка 987
- `addConnection()` — строка 999
- `sidePoint()` — строка 1005
- `connectionGeometry()` — строка 1012
- `deleteConnection()` — строка 1025
- `showEditorError()` — строка 1033
- `addBlockAt()` — строка 1048
- `deleteBlock()` — строка 1072
- `duplicateBlock()` — строка 1079
- `deleteSelected()` — строка 1088
- `duplicateSelected()` — строка 1092

### DOM и рендер

- `buildBlockEl()` — строка 1095
- `renderBlocks()` — строка 1182
- `renderConnections()` — строка 1186
- `renderStrokes()` — строка 1216
- `renderConnectionActionBar()` — строка 1230
- `renderBreadcrumb()` — строка 1239
- `navigateToLevel()` — строка 1251
- `openChildScheme()` — строка 1252
- `renderTabs()` — строка 1258
- `renderColorRow()` — строка 1277
- `renderWidthRow()` — строка 1287
- `updateColorPanelMode()` — строка 1296
- `onSwatchClick()` — строка 1301
- `updateToolButtons()` — строка 1310
- `updateCursor()` — строка 1313
- `updateEmptyHint()` — строка 1318
- `render()` — строка 1322
- `setTool()` — строка 1336

### Управление схемами

- `addScheme()` — строка 1347
- `switchScheme()` — строка 1353
- `deleteScheme()` — строка 1359
- `renameScheme()` — строка 1368

### Текстовая модель и diff

- `encodeTextMeta()` — строка 1377
- `decodeTextMeta()` — строка 1378
- `serializeSchemeText()` — строка 1379
- `parseStructuredText()` — строка 1399
- `attrs()` — строка 1407
- `addPlain()` — строка 1408
- `validate()` — строка 1454
- `count()` — строка 1463
- `mergeStructuredScheme()` — строка 1466
- `openStructuredTextEditor()` — строка 1485
- `updateStructuredTextStatus()` — строка 1499
- `flattenSchemeForDiff()` — строка 1505
- `buildStructuredDiff()` — строка 1513
- `connectionMap()` — строка 1527
- `escapeDiffHtml()` — строка 1538
- `renderStructuredDiff()` — строка 1541
- `selectedDiffKeys()` — строка 1556
- `applySelectedSchemeChanges()` — строка 1559
- `resetStructuredDiff()` — строка 1617
- `applyStructuredText()` — строка 1622

### Импорт текста, JSON и HTML

- `addParsedNotes()` — строка 1646
- `parseMarkedText()` — строка 1655
- `stats()` — строка 1674
- `updateImportStatus()` — строка 1677
- `jsonValueToScheme()` — строка 1682
- `addValue()` — строка 1684
- `parseJSONImport()` — строка 1709
- `schemeHasAnyConnections()` — строка 1723
- `updateJSONAppendPlacementVisibility()` — строка 1728
- `updateJSONImportStatus()` — строка 1732
- `parseHTMLImport()` — строка 1754
- `updateHTMLImportStatus()` — строка 1804
- `openHTMLImporter()` — строка 1814
- `openJSONImporter()` — строка 1828
- `openTextImporter()` — строка 1846
- `closeTextImporter()` — строка 1861
- `insertAtCursor()` — строка 1862
- `collectSchemeIds()` — строка 1863
- `findAppendConflicts()` — строка 1874
- `appendImportedScheme()` — строка 1920
- `shiftAppendedBlocksToFreeSpace()` — строка 1926
- `applyTextImport()` — строка 1952

### Экспорт и нормализация

- `sanitizeFilename()` — строка 2013
- `downloadJSON()` — строка 2016
- `syncSchemeColors()` — строка 2023
- `htmlEscape()` — строка 2030
- `exportHTML()` — строка 2033
- `downloadTextFile()` — строка 2065
- `exportCurrent()` — строка 2069
- `exportAll()` — строка 2074
- `normalizeScheme()` — строка 2078
- `importFromFile()` — строка 2098
- `roundRectPath()` — строка 2126
- `drawArrowHead()` — строка 2135
- `wrapText()` — строка 2148
- `wrapMultiline()` — строка 2159
- `exportPNG()` — строка 2165

### Рамочное выделение и перенос

- `startMarqueeSelection()` — строка 2269
- `move()` — строка 2273
- `finish()` — строка 2274
- `moveSelectionToNewSchema()` — строка 2277
- `syncBlockStylesActivation()` — строка 2324
- `move()` — строка 2377
- `up()` — строка 2386

## Что будет в AST-отчёте CI

- Функции, стрелочные функции и анонимные функции с уникальной идентичностью `файл:строка:имя`.
- Прямые вызовы идентификаторов, разрешённые к конкретным объявлениям через лексические области видимости.
- Число входящих и исходящих вызовов для каждой функции.
- Отдельный список вызовов методов/свойств, которые нельзя безопасно разрешить только по имени.

## Ограничения

Карта статическая. Она не доказывает runtime-выполнение, не разрешает динамические вызовы, вычисляемые имена, `this`, `eval` и передачу функций как callbacks. Встроенный скрипт HTML и внешние JS-модули анализируются отдельными программами, поэтому глобальные связи между разными script-фрагментами могут остаться неразрешёнными.
