# Ploskost

Самостоятельный репозиторий проекта Ploskost.

## Запуск

Основной редактор: [ploskost_editor_v12_navigation_v3.html](./ploskost_editor_v12_navigation_v3.html).

Локально из корня репозитория:

```bash
python -m http.server 8000
```

Откройте http://localhost:8000/.

## Архитектура

- `core/model.mjs` — каноническая модель, сериализация и миграция legacy-схем.
- `core/operations.mjs` — транзакционные операции и история изменений.
- `core/text-sync.mjs` — двусторонняя синхронизация текста и модели с разрешением конфликтов.
- `core/navigation.mjs` — проекция навигации, фильтры, фокус и сворачивание.
- `editor_v12.mjs` — основной редактор графа и дерева.
- `navigation_ui_v2.mjs` — навигационный интерфейс v12.
- `text_sync_ui_v2.mjs` — панель двусторонней синхронизации.
- `text_sync_ui_v1.mjs` — совместимый адаптер и общее API сессии синхронизации.

Активный редактор v12 предоставляет мост `window.ploskostEditor`. Старый v11 сохранён как отдельная legacy-версия.

## Проверки

```bash
node --check core/model.mjs
node --check core/operations.mjs
node --check core/text-sync.mjs
node --check core/navigation.mjs
node --check editor_v12.mjs
node --check navigation_ui_v2.mjs
node --check text_sync_ui_v1.mjs
node --check text_sync_ui_v2.mjs
node --test core/*.test.mjs ./*.test.mjs
```

Браузерный smoke-test после переноса ещё предстоит выполнить.
