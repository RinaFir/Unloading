import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const ENTRY = "/ploskost_dorabotka_interactions_v11.html";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

let server;
let origin;
let browser;

test.before(async () => {
  server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = resolve(ROOT, "." + pathname);
      if (file !== ROOT && !file.startsWith(ROOT + sep)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

test.after(async () => {
  await browser?.close();
  await new Promise((resolveClose) => server?.close(resolveClose));
});

function collectModelProblems(root) {
  const problems = [];
  const blockIds = new Set();
  const schemeIds = new Set();
  const connectionIds = new Set();

  function visit(scheme, path) {
    if (!scheme || typeof scheme !== "object") {
      problems.push(`Отсутствует схема: ${path}`);
      return;
    }
    if (!scheme.id || schemeIds.has(scheme.id)) problems.push(`Пустой или повторный ID схемы: ${path}`);
    schemeIds.add(scheme.id);
    if (!Array.isArray(scheme.blocks) || !Array.isArray(scheme.connections)) {
      problems.push(`Некорректные массивы blocks/connections: ${path}`);
      return;
    }

    const localIds = new Set();
    for (const block of scheme.blocks) {
      if (!block.id || localIds.has(block.id) || blockIds.has(block.id)) {
        problems.push(`Пустой или повторный ID блока: ${block?.id ?? "undefined"} (${path})`);
      }
      localIds.add(block.id);
      blockIds.add(block.id);
      for (const field of ["x", "y", "w", "h"]) {
        if (!Number.isFinite(Number(block[field]))) problems.push(`Некорректная координата ${field} у блока ${block.id}`);
      }
      if (block.childSchema) visit(block.childSchema, `${path}/${block.id}`);
    }

    for (const connection of scheme.connections) {
      if (!connection.id || connectionIds.has(connection.id)) {
        problems.push(`Пустой или повторный ID связи: ${connection?.id ?? "undefined"}`);
      }
      connectionIds.add(connection.id);
      if (!localIds.has(connection.fromId)) {
        problems.push(`Связь ${connection.id} указывает на отсутствующий fromId ${connection.fromId}`);
      }
      if (!localIds.has(connection.toId)) {
        problems.push(`Связь ${connection.id} указывает на отсутствующий toId ${connection.toId}`);
      }
      if (connection.fromId === connection.toId) {
        problems.push(`Связь ${connection.id} соединяет блок с самим собой`);
      }
    }
  }

  if (!root || typeof root !== "object" || !root.id) {
    return ["Публичный API не вернул корневую схему"];
  }
  visit(root, root.name || root.id);
  return problems;
}

async function waitForEditor(page, errors) {
  try {
    await page.waitForFunction(() => !!window.ploskostEditor, null, { timeout: 8000 });
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      editorType: typeof window.ploskostEditor,
      scripts: [...document.querySelectorAll("script[src]")].map(script => ({
        src: script.getAttribute("src"),
        type: script.type
      }))
    })).catch(() => null);
    throw new Error(
      "Редактор v11 не инициализировался. Ошибки браузера: " +
      (errors.length ? errors.join("\\n") : "не зарегистрированы") +
      ". Диагностика: " + JSON.stringify(diagnostic) +
      ". Ожидание: " + error.message
    );
  }
}

async function assertIntegrity(page, label) {
  const model = await page.evaluate(() => window.ploskostEditor?.getRootScheme());
  assert.ok(model, `${label}: публичный API редактора не вернул корневую схему`);
  const problems = collectModelProblems(model);
  assert.deepEqual(problems, [], `${label}: нарушены инварианты модели`);

  const visibleBlocks = await page.locator("#blocksLayer > .block-card").count();
  const visibleConnections = await page.locator("#connGroup > .connection").count();
  const current = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(visibleBlocks, current.blocks.length, `${label}: DOM и модель расходятся по блокам`);
  assert.equal(visibleConnections, current.connections.length, `${label}: DOM и модель расходятся по связям`);
  assert.equal(await page.locator("#ploskostRuntimeError").count(), 0, `${label}: показана ошибка редактора`);
}

test("v11: создание, связи, история, удаление и восстановление рабочего пространства", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));

  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);
  await assertIntegrity(page, "пустой запуск");

  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  assert.ok(bounds, "Не найден viewport редактора");

  async function createBlock(x, y, text) {
    await page.locator('[data-tool="add"]').click();
    await page.mouse.click(bounds.x + x, bounds.y + y);
    const blocks = page.locator("#blocksLayer > .block-card");
    await blocks.nth((await blocks.count()) - 1).locator(".block-card__text").fill(text);
    await page.waitForTimeout(240);
    await assertIntegrity(page, `создание блока «${text}»`);
  }

  await createBlock(360, 260, "Проверка A");
  await createBlock(760, 260, "Проверка B");

  let model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "Ожидалось два созданных блока");
  const firstId = model.blocks[0].id;
  const secondId = model.blocks[1].id;

  await page.locator('[data-tool="connect"]').click();
  await page.locator(`#block-${firstId}`).click({ position: { x: 25, y: 25 } });
  await page.locator(`#block-${secondId}`).click({ position: { x: 25, y: 25 } });
  await page.waitForTimeout(240);
  await assertIntegrity(page, "создание связи");

  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.connections.length, 1, "Связь между блоками не создана");
  assert.equal(model.connections[0].fromId, firstId);
  assert.equal(model.connections[0].toId, secondId);

  await page.locator("#btnUndo").click();
  await page.waitForTimeout(240);
  await assertIntegrity(page, "отмена создания связи");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.connections.length, 0, "Undo не отменил создание связи");

  await page.locator("#btnRedo").click();
  await page.waitForTimeout(240);
  await assertIntegrity(page, "повтор создания связи");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.connections.length, 1, "Redo не восстановил связь");

  await page.locator('[data-tool="select"]').click();
  await page.locator(`#block-${firstId}`).click({ position: { x: 25, y: 25 } });
  await page.locator("#btnDelete").click();
  await page.waitForTimeout(240);
  await assertIntegrity(page, "удаление блока со связью");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 1, "Блок не удалён");
  assert.equal(model.connections.length, 0, "После удаления блока осталась висячая связь");

  await page.locator("#btnUndo").click();
  await page.waitForTimeout(240);
  await assertIntegrity(page, "отмена удаления блока");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "Undo не восстановил блок");
  assert.equal(model.connections.length, 1, "Undo не восстановил связь");

  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("ploskost.workspace.v1") || "null");
    return saved?.schemes?.some((scheme) => scheme.blocks.length === 2 && scheme.connections.length === 1);
  });
  await page.reload();
  await waitForEditor(page, pageErrors);
  await assertIntegrity(page, "восстановление после перезагрузки");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "После перезагрузки потерялись блоки");
  assert.equal(model.connections.length, 1, "После перезагрузки потерялась связь");

  assert.deepEqual(pageErrors, [], "В браузере возникли необработанные JavaScript-ошибки");
  await context.close();
});

test("v11: JSON-вставка сохраняет свободные ID, переназначает конфликты и обновляет ссылки", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));

  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);
  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  await page.locator('[data-tool="add"]').click();
  await page.mouse.click(bounds.x + 420, bounds.y + 280);
  await page.locator("#blocksLayer > .block-card").last().locator(".block-card__text").fill("Уже существующий блок");
  await page.waitForTimeout(240);
  let model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  const existing = model.blocks[0];
  const existingPosition = { x: existing.x, y: existing.y };

  const fragment = {
    type: "whiteboard-scheme",
    version: 1,
    scheme: {
      id: "fragment-wrapper",
      name: "Фрагмент",
      blocks: [{
        id: "fragment-block-1", x: 42, y: 53, w: 210, h: 100,
        text: "Вставленный фрагмент", color: "#123456",
        style: { background: "#123456" }
      }],
      connections: [{
        id: "fragment-connection-1",
        fromId: existing.id,
        toId: "fragment-block-1",
        fromSide: "right",
        toSide: "left",
        type: "one"
      }],
      strokes: []
    }
  };

  await page.locator("#btnTextImport").click();
  await page.locator("#importModeJSON").click();
  assert.equal(await page.locator("#jsonAppendToCurrent").isChecked(), false, "По умолчанию должна быть выбрана вставка в открытую схему");
  await page.locator("#importText").fill(JSON.stringify(fragment));
  await page.waitForFunction(() => document.querySelector("#importStatus")?.textContent.includes("Совпадающие с открытым проектом ID будут автоматически заменены"));
  await page.locator("#btnApplyText").click();
  await page.waitForSelector("#jsonPlacementControls");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 1, "До подтверждения предпросмотра схема не должна изменяться");
  const viewportClick = { x: bounds.x + 160, y: bounds.y + 125 };
  await page.mouse.click(viewportClick.x, viewportClick.y);
  const previewBounds = await page.locator("#jsonPlacementPreviewLayer .json-placement-preview__block").first().boundingBox();
  assert.ok(previewBounds, "Предпросмотр вставляемого блока не отображается");
  await page.locator("#jsonPlacementConfirm").click();
  await page.waitForFunction(() => !document.querySelector("#jsonPlacementControls"));
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "Фрагмент не добавился в открытую схему");
  const inserted = model.blocks.find((block) => block.id === "fragment-block-1");
  assert.ok(inserted, "Исходный ID блока не сохранился");
  const insertedBounds = await page.locator("#block-" + inserted.id).boundingBox();
  assert.ok(Math.abs(insertedBounds.x - previewBounds.x) < 2 && Math.abs(insertedBounds.y - previewBounds.y) < 2,
    "Фрагмент после подтверждения оказался не там, где показывал предпросмотр: preview="+JSON.stringify(previewBounds)+", actual="+JSON.stringify(insertedBounds)+", model="+JSON.stringify({x:inserted.x,y:inserted.y}));
  assert.equal(inserted.style.background, "#123456", "Цвет блока изменился при вставке");
  assert.deepEqual(
    model.blocks.find((block) => block.id === existing.id) && {
      x: model.blocks.find((block) => block.id === existing.id).x,
      y: model.blocks.find((block) => block.id === existing.id).y
    },
    existingPosition,
    "Положение существующего блока изменилось"
  );
  assert.equal(model.connections.length, 1, "Связь с существующим блоком не добавилась");
  assert.equal(model.connections[0].id, "fragment-connection-1");
  assert.equal(model.connections[0].fromId, existing.id, "Внешний fromId был переписан");
  assert.equal(model.connections[0].toId, "fragment-block-1", "Внутренний toId был переписан");
  await assertIntegrity(page, "добавление JSON-фрагмента");

  await page.locator("#btnUndo").click();
  await page.waitForTimeout(240);
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 1, "Undo не отменил вставку фрагмента");
  assert.equal(model.connections.length, 0, "Undo не удалил связь фрагмента");
  await page.locator("#btnRedo").click();
  await page.waitForTimeout(240);
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "Redo не восстановил вставку фрагмента");
  assert.equal(model.connections.length, 1, "Redo не восстановил связь фрагмента");

  const conflict = {
    type: "whiteboard-scheme",
    version: 1,
    scheme: {
      name: "Конфликт",
      blocks: [
        { id: existing.id, x: 900, y: 900, w: 180, h: 84, text: "Дубликат" },
        { id: "conflict-linked-block", x: 1120, y: 900, w: 180, h: 84, text: "Связанный блок" }
      ],
      connections: [{
        id: "conflict-remapped-connection",
        fromId: existing.id,
        toId: "conflict-linked-block",
        fromSide: "right",
        toSide: "left",
        type: "one"
      }],
      strokes: []
    }
  };
  await page.locator("#btnTextImport").click();
  await page.locator("#importModeJSON").click();
  await page.locator("#jsonAppendToCurrent").uncheck();
  await page.locator("#importText").fill(JSON.stringify(conflict));
  await page.waitForFunction(() => document.querySelector("#importStatus")?.textContent.includes("будут автоматически заменены"));
  await page.locator("#btnApplyText").click();
  await page.waitForSelector("#jsonPlacementControls");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "До подтверждения предпросмотра конфликтующий фрагмент не должен попадать в схему");
  await page.mouse.click(bounds.x + 240, bounds.y + 120);
  await page.locator("#jsonPlacementConfirm").click();
  await page.waitForFunction(() => !document.querySelector("#jsonPlacementControls"));
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 4, "Блоки фрагмента с конфликтующим ID не были добавлены");
  const remappedBlock = model.blocks.find((block) => block.text === "Дубликат");
  const linkedBlock = model.blocks.find((block) => block.id === "conflict-linked-block");
  assert.ok(remappedBlock, "Вставленный блок с конфликтующим ID не найден");
  assert.ok(linkedBlock, "Связанный блок не добавлен");
  assert.notEqual(remappedBlock.id, existing.id, "Конфликтующий ID не был заменён");
  assert.equal(model.connections.length, 2, "Связь вставленного фрагмента не добавилась");
  const remappedConnection = model.connections.find((connection) => connection.id === "conflict-remapped-connection");
  assert.equal(remappedConnection?.fromId, remappedBlock.id, "fromId не обновлён после замены ID блока");
  assert.equal(remappedConnection?.toId, linkedBlock.id, "toId связанного блока изменился");
  await assertIntegrity(page, "автоматическая замена конфликтующего ID");

  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("ploskost.workspace.v1") || "null");
    return saved?.schemes?.some((scheme) => scheme.blocks.some((block) => block.id === "fragment-block-1")
      && scheme.connections.some((connection) => connection.id === "fragment-connection-1"));
  });
  await page.reload();
  await waitForEditor(page, pageErrors);
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.ok(model.blocks.some((block) => block.id === "fragment-block-1"), "После перезагрузки потерялся ID добавленного блока");
  assert.ok(model.connections.some((connection) => connection.id === "fragment-connection-1"), "После перезагрузки потерялся ID добавленной связи");
  await assertIntegrity(page, "сохранение JSON-фрагмента");
  assert.deepEqual(pageErrors, [], "В браузере возникли необработанные JavaScript-ошибки");
  await context.close();
});

test("v11: предпросмотр позволяет выбрать место, подтвердить или отменить вставку JSON", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));
  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);
  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  await page.locator('[data-tool="add"]').click();
  await page.mouse.click(bounds.x + 430, bounds.y + 300);
  await page.locator("#blocksLayer > .block-card").last().locator(".block-card__text").fill("Существующий блок");
  await page.waitForTimeout(220);
  const existing = (await page.evaluate(() => window.ploskostEditor.getCurrentScheme())).blocks[0];
  const existingBounds = await page.locator("#block-" + existing.id).boundingBox();

  const fragment = {
    type: "whiteboard-scheme", version: 1,
    scheme: {
      id: "preview-wrapper", name: "Предпросмотр",
      blocks: [
        { id: "preview-a", x: existing.x, y: existing.y, w: 220, h: 100, text: "Фрагмент A", color: "#345678" },
        { id: "preview-b", x: existing.x + 250, y: existing.y, w: 220, h: 100, text: "Фрагмент B", color: "#456789" }
      ],
      connections: [{ id: "preview-link", fromId: "preview-a", toId: "preview-b" }],
      strokes: []
    }
  };

  await page.locator("#btnTextImport").click();
  await page.locator("#importModeJSON").click();
  await page.locator("#importText").fill(JSON.stringify(fragment));
  await page.locator("#btnApplyText").click();
  await page.waitForSelector("#jsonPlacementControls");
  let model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 1, "Предпросмотр не должен менять рабочую схему");
  assert.equal(await page.locator("#jsonPlacementPreviewLayer .json-placement-preview__block").count(), 2,
    "В предпросмотре должны отображаться оба блока фрагмента");
  assert.equal(await page.locator("#jsonPlacementPreviewLayer path").count(), 1,
    "В предпросмотре должна отображаться внутренняя связь фрагмента");

  await page.mouse.click(existingBounds.x + existingBounds.width / 2, existingBounds.y + existingBounds.height / 2);
  assert.equal(await page.locator("#jsonPlacementConfirm").isDisabled(), true,
    "Нельзя подтверждать размещение поверх существующего блока");
  assert.match(await page.locator("#jsonPlacementControls").innerText(), /пересекается/);
  await page.mouse.click(bounds.x + 250, bounds.y + 120);
  assert.equal(await page.locator("#jsonPlacementConfirm").isDisabled(), false,
    "После переноса в свободное место вставка должна стать доступной");
  const previewBounds = await page.locator("#jsonPlacementPreviewLayer .json-placement-preview__block").first().boundingBox();
  assert.ok(previewBounds, "Не удалось получить положение предпросмотра");
  await page.locator("#jsonPlacementConfirm").click();
  await page.waitForFunction(() => !document.querySelector("#jsonPlacementControls"));
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 3, "После подтверждения оба блока должны добавиться");
  assert.equal(model.connections.length, 1, "Связь вставляемого фрагмента должна сохраниться");
  const inserted = model.blocks.find(block => block.id === "preview-a");
  const insertedBounds = await page.locator("#block-preview-a").boundingBox();
  assert.ok(Math.abs(insertedBounds.x - previewBounds.x) < 2 && Math.abs(insertedBounds.y - previewBounds.y) < 2,
    "Фактическое положение не совпало с предпросмотром: preview="+JSON.stringify(previewBounds)+", actual="+JSON.stringify(insertedBounds)+", model="+JSON.stringify({x:inserted.x,y:inserted.y}));
  const overlaps = existingBounds.x < insertedBounds.x + insertedBounds.width
    && existingBounds.x + existingBounds.width > insertedBounds.x
    && existingBounds.y < insertedBounds.y + insertedBounds.height
    && existingBounds.y + existingBounds.height > insertedBounds.y;
  assert.equal(overlaps, false, "Пользовательское размещение всё ещё перекрывает существующий блок");
  await assertIntegrity(page, "вставка после предпросмотра");

  const cancelFragment = {
    type: "whiteboard-scheme", version: 1,
    scheme: { name: "Отмена", blocks: [{ id: "cancel-preview", x: 0, y: 0, w: 180, h: 80, text: "Не вставлять" }], connections: [], strokes: [] }
  };
  await page.locator("#btnTextImport").click();
  await page.locator("#importModeJSON").click();
  await page.locator("#importText").fill(JSON.stringify(cancelFragment));
  await page.locator("#btnApplyText").click();
  await page.waitForSelector("#jsonPlacementControls");
  await page.locator("#jsonPlacementControls button").filter({ hasText: "Отмена" }).click();
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 3, "Отмена предпросмотра не должна добавлять блоки");
  assert.equal(await page.locator("#jsonPlacementPreviewLayer").count(), 0, "После отмены предпросмотр должен исчезнуть");
  assert.deepEqual(pageErrors, [], "При предпросмотре возникли JavaScript-ошибки");
  await context.close();
});


test("v11: drag перемещает одиночный блок и группу, сохраняя координаты", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));

  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);
  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();

  async function createBlock(x, y, text) {
    await page.locator('[data-tool="add"]').click();
    await page.mouse.click(bounds.x + x, bounds.y + y);
    const block = page.locator("#blocksLayer > .block-card").last();
    await block.locator(".block-card__text").fill(text);
    await page.waitForTimeout(220);
  }

  await createBlock(360, 260, "Drag A");
  await createBlock(700, 260, "Drag B");
  let model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  const [a, b] = model.blocks;
  const initialA = { x: a.x, y: a.y };
  const initialB = { x: b.x, y: b.y };

  async function dragHandle(id, dx, dy) {
    const handle = page.locator("#block-" + id + " .block-card__handle");
    const box = await handle.boundingBox();
    assert.ok(box, "Не найдена ручка перемещения блока " + id);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
  }

  await dragHandle(a.id, 36, 24);
  await page.waitForFunction(({ id, x, y }) => {
    const block = window.ploskostEditor.getCurrentScheme().blocks.find(item => item.id === id);
    return block && Math.abs(block.x - x) < 0.1 && Math.abs(block.y - y) < 0.1;
  }, { id: a.id, x: initialA.x + 36, y: initialA.y + 24 });
  await assertIntegrity(page, "перемещение одного блока");

  const aBounds = await page.locator("#block-" + a.id).boundingBox();
  const bBounds = await page.locator("#block-" + b.id).boundingBox();
  assert.ok(aBounds && bBounds, "Не удалось получить геометрию блоков для группового выделения");
  const selectionStart = {
    x: Math.max(bounds.x + 8, Math.min(aBounds.x, bBounds.x) - 18),
    y: Math.max(bounds.y + 8, Math.min(aBounds.y, bBounds.y) - 18)
  };
  const selectionEnd = {
    x: Math.min(bounds.x + bounds.width - 8, Math.max(aBounds.x + aBounds.width, bBounds.x + bBounds.width) + 18),
    y: Math.min(bounds.y + bounds.height - 8, Math.max(aBounds.y + aBounds.height, bBounds.y + bBounds.height) + 18)
  };
  await page.mouse.move(selectionStart.x, selectionStart.y);
  await page.mouse.down();
  await page.mouse.move(selectionEnd.x, selectionEnd.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelectorAll("#blocksLayer > .block-card--selected").length === 2);
  await dragHandle(a.id, 20, 16);
  await page.waitForFunction(({ aId, bId, ax, ay, bx, by }) => {
    const blocks = window.ploskostEditor.getCurrentScheme().blocks;
    const a = blocks.find(item => item.id === aId);
    const b = blocks.find(item => item.id === bId);
    return a && b && Math.abs(a.x - ax) < 0.1 && Math.abs(a.y - ay) < 0.1
      && Math.abs(b.x - bx) < 0.1 && Math.abs(b.y - by) < 0.1;
  }, {
    aId: a.id, bId: b.id,
    ax: initialA.x + 56, ay: initialA.y + 40,
    bx: initialB.x + 20, by: initialB.y + 16
  });
  await assertIntegrity(page, "групповое перемещение блоков");

  await page.waitForFunction(({ aId, bId, ax, ay, bx, by }) => {
    const saved = JSON.parse(localStorage.getItem("ploskost.workspace.v1") || "null");
    const scheme = saved?.schemes?.find(item => item.blocks.some(block => block.id === aId));
    const a = scheme?.blocks.find(block => block.id === aId);
    const b = scheme?.blocks.find(block => block.id === bId);
    return a && b && Math.abs(a.x - ax) < 0.1 && Math.abs(a.y - ay) < 0.1
      && Math.abs(b.x - bx) < 0.1 && Math.abs(b.y - by) < 0.1;
  }, {
    aId: a.id, bId: b.id,
    ax: initialA.x + 56, ay: initialA.y + 40,
    bx: initialB.x + 20, by: initialB.y + 16
  });
  await page.reload();
  await waitForEditor(page, pageErrors);
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  const restoredA = model.blocks.find(block => block.id === a.id);
  const restoredB = model.blocks.find(block => block.id === b.id);
  assert.deepEqual({ x: restoredA.x, y: restoredA.y }, {
    x: initialA.x + 56, y: initialA.y + 40
  }, "После перезагрузки потерялись координаты перемещённого блока");
  assert.deepEqual({ x: restoredB.x, y: restoredB.y }, {
    x: initialB.x + 20, y: initialB.y + 16
  }, "После перезагрузки потерялись координаты второго блока группы");
  await assertIntegrity(page, "восстановление после перемещения");
  assert.deepEqual(pageErrors, [], "При перемещении возникли JavaScript-ошибки");
  await context.close();
});

test("v11: страница оформления загружается без JavaScript-ошибок", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  page.on("requestfailed", request => pageErrors.push("request failed: " + request.url() + " — " + request.failure()?.errorText));
  await page.goto(origin + "/appearance.html");
  await page.waitForLoadState("domcontentloaded");
  assert.equal(await page.locator("body").count(), 1);
  assert.equal(await page.locator("body").innerText().then((text) => text.trim().length > 0), true);
  assert.deepEqual(pageErrors, [], "На странице оформления возникли необработанные JavaScript-ошибки");
  await context.close();
});


test("v11: resize изменяет размер блока и сохраняет его после перезагрузки", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);

  const viewport = await page.locator("#viewport").boundingBox();
  await page.locator('[data-tool="add"]').click();
  await page.mouse.click(viewport.x + 420, viewport.y + 300);
  const block = page.locator("#blocksLayer > .block-card").last();
  await block.locator(".block-card__text").fill("Resize integration");
  await page.waitForTimeout(220);

  const modelBefore = await page.evaluate(() => window.ploskostEditor.getCurrentScheme().blocks[0]);
  const handle = block.locator(".block-card__resize-handle");
  assert.equal(await handle.count(), 1, "У выбранного блока отсутствует DOM-ручка resize");
  const handleBox = await handle.boundingBox();
  assert.ok(handleBox, "Ручка resize не видна");
  const startX = handleBox.x + handleBox.width / 2;
  const startY = handleBox.y + handleBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 80, startY + 48, { steps: 4 });
  await page.mouse.up();

  await page.waitForFunction(({ id, w, h }) => {
    const item = window.ploskostEditor.getCurrentScheme().blocks.find(block => block.id === id);
    return item && item.isResized === true && item.w >= w + 70 && item.h >= h + 40;
  }, { id: modelBefore.id, w: modelBefore.w, h: modelBefore.h });
  await assertIntegrity(page, "изменение размера блока");

  const resized = await page.evaluate(id => window.ploskostEditor.getCurrentScheme().blocks.find(block => block.id === id), modelBefore.id);
  assert.ok(resized.w > modelBefore.w, "Ширина блока не увеличилась");
  assert.ok(resized.h > modelBefore.h, "Высота блока не увеличилась");
  await page.waitForTimeout(300);
  await page.reload();
  await waitForEditor(page, pageErrors);
  const restored = await page.evaluate(id => window.ploskostEditor.getCurrentScheme().blocks.find(block => block.id === id), modelBefore.id);
  assert.equal(restored.isResized, true, "Признак ручного размера не сохранился");
  assert.ok(Math.abs(restored.w - resized.w) < 0.1, "Ширина блока не восстановилась");
  assert.ok(Math.abs(restored.h - resized.h) < 0.1, "Высота блока не восстановилась");
  await assertIntegrity(page, "восстановление размера блока");
  assert.deepEqual(pageErrors, [], "В браузере появились ошибки: " + pageErrors.join("\\n"));
  await context.close();
});

test("v11: вынесенная панель оформления управляет стилем выбранного блока", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.stack || error.message));
  page.on("console", message => { if (message.type() === "error") pageErrors.push("console: " + message.text()); });
  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForEditor(page, pageErrors);

  await page.locator("#btnCreateFirstBlock").click();
  const block = page.locator("#blocksLayer > .block-card").first();
  await block.waitFor({ state: "visible" });

  await page.locator("#btnToggleBlockStyles").click();
  await page.locator("#btnOpenStylePanel").click();
  const panel = page.locator("#stylePanel");
  await panel.waitFor({ state: "visible" });
  const fontSize = page.locator("#fontSize");
  assert.equal(await fontSize.isDisabled(), false, "Поле размера шрифта должно быть доступно для выбранного блока");

  await fontSize.fill("24");
  await page.waitForFunction(() => {
    const block = window.ploskostEditor.getCurrentScheme().blocks[0];
    return block.style?.fontSize === 24;
  });
  assert.equal(await block.locator(".block-card__text").evaluate(element => element.style.fontSize), "24px");

  await page.locator("#btnStylePanel").click();
  assert.equal(await panel.evaluate(element => element.classList.contains("block-style-panel--collapsed")), true);
  await page.locator("#btnCloseStylePanel").click();
  assert.equal(await panel.evaluate(element => element.classList.contains("block-style-panel--hidden")), true);
  assert.deepEqual(pageErrors, [], "При работе с вынесенной панелью оформления возникли JavaScript-ошибки");
  await context.close();
});
