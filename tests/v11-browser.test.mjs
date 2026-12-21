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

async function assertIntegrity(page, label) {
  const model = await page.evaluate(() => window.ploskostEditor?.getRootScheme());
  assert.ok(model, `${label}: публичный API редактора не вернул корневую схему`);
  const problems = collectModelProblems(model);
  assert.deepEqual(problems, [], `${label}: нарушены инварианты модели`);

  const visibleBlocks = await page.locator("#blocksLayer > .block").count();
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
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => !!window.ploskostEditor);
  await assertIntegrity(page, "пустой запуск");

  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  assert.ok(bounds, "Не найден viewport редактора");

  async function createBlock(x, y, text) {
    await page.locator('[data-tool="add"]').click();
    await page.mouse.click(bounds.x + x, bounds.y + y);
    const blocks = page.locator("#blocksLayer > .block");
    await blocks.nth((await blocks.count()) - 1).locator(".block-text").fill(text);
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
  await page.waitForFunction(() => !!window.ploskostEditor);
  await assertIntegrity(page, "восстановление после перезагрузки");
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "После перезагрузки потерялись блоки");
  assert.equal(model.connections.length, 1, "После перезагрузки потерялась связь");

  assert.deepEqual(pageErrors, [], "В браузере возникли необработанные JavaScript-ошибки");
  await context.close();
});

test("v11: добавление JSON сохраняет ID, координаты и внешние ссылки; конфликты блокируют вставку", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));

  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => !!window.ploskostEditor);
  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  await page.locator('[data-tool="add"]').click();
  await page.mouse.click(bounds.x + 420, bounds.y + 280);
  await page.locator("#blocksLayer > .block").last().locator(".block-text").fill("Уже существующий блок");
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
  await page.waitForTimeout(260);

  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.equal(model.blocks.length, 2, "Фрагмент не добавился в открытую схему");
  const inserted = model.blocks.find((block) => block.id === "fragment-block-1");
  assert.ok(inserted, "Исходный ID блока не сохранился");
  assert.deepEqual({ x: inserted.x, y: inserted.y }, { x: 42, y: 53 }, "Координаты фрагмента были изменены");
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
  assert.match(await page.locator("#importStatus").innerText(), /Автоматически заменены конфликтующие ID/);
  await assertIntegrity(page, "автоматическая замена конфликтующего ID");

  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("ploskost.workspace.v1") || "null");
    return saved?.schemes?.some((scheme) => scheme.blocks.some((block) => block.id === "fragment-block-1")
      && scheme.connections.some((connection) => connection.id === "fragment-connection-1"));
  });
  await page.reload();
  await page.waitForFunction(() => !!window.ploskostEditor);
  model = await page.evaluate(() => window.ploskostEditor.getCurrentScheme());
  assert.ok(model.blocks.some((block) => block.id === "fragment-block-1"), "После перезагрузки потерялся ID добавленного блока");
  assert.ok(model.connections.some((connection) => connection.id === "fragment-connection-1"), "После перезагрузки потерялся ID добавленной связи");
  await assertIntegrity(page, "сохранение JSON-фрагмента");
  assert.deepEqual(pageErrors, [], "В браузере возникли необработанные JavaScript-ошибки");
  await context.close();
});

test("v11: режим размещения JSON-фрагмента сдвигает только по выбранному правилу", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(origin + ENTRY);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => !!window.ploskostEditor);
  const viewport = page.locator("#viewport");
  const bounds = await viewport.boundingBox();
  await page.locator('[data-tool="add"]').click();
  await page.mouse.click(bounds.x + 420, bounds.y + 280);
  await page.locator("#blocksLayer > .block").last().locator(".block-text").fill("Существующий блок");
  await page.waitForTimeout(220);
  const existing = (await page.evaluate(() => window.ploskostEditor.getCurrentScheme())).blocks[0];

  async function appendFragment(id, mode) {
    const fragment = {
      type: "whiteboard-scheme",
      version: 1,
      scheme: {
        id: "wrapper-" + id,
        name: "Фрагмент " + id,
        blocks: [{ id, x: existing.x, y: existing.y, w: 220, h: 100, text: "Фрагмент " + id }],
        connections: [],
        strokes: []
      }
    };
    await page.locator("#btnTextImport").click();
    await page.locator("#importModeJSON").click();
    assert.equal(await page.locator("#jsonAppendToCurrent").isChecked(), false, "По умолчанию должна быть выбрана вставка в открытую схему");
    await page.locator("#jsonPlacementMode").selectOption(mode);
    await page.locator("#importText").fill(JSON.stringify(fragment));
    await page.waitForFunction(() => document.querySelector("#importStatus")?.textContent.includes("JSON готов к добавлению"));
    await page.locator("#btnApplyText").click();
    await page.waitForTimeout(240);
    return (await page.evaluate(() => window.ploskostEditor.getCurrentScheme())).blocks.find(block => block.id === id);
  }

  const shifted = await appendFragment("auto-shift-block", "auto");
  assert.ok(shifted.x !== existing.x || shifted.y !== existing.y, "Автоматический режим не сдвинул фрагмент без связей");
  const existingBox = await page.locator("#block-" + existing.id).boundingBox();
  const shiftedBox = await page.locator("#block-auto-shift-block").boundingBox();
  const overlaps = existingBox.x < shiftedBox.x + shiftedBox.width
    && existingBox.x + existingBox.width > shiftedBox.x
    && existingBox.y < shiftedBox.y + shiftedBox.height
    && existingBox.y + existingBox.height > shiftedBox.y;
  assert.equal(overlaps, false, "Автоматически сдвинутый блок всё ещё перекрывает существующий");

  const preserved = await appendFragment("fixed-position-block", "never");
  assert.deepEqual({ x: preserved.x, y: preserved.y }, { x: existing.x, y: existing.y }, "Режим «Не сдвигать» изменил координаты");
  await assertIntegrity(page, "проверка режимов размещения JSON");
  await context.close();
});

test("v11: страница оформления загружается без JavaScript-ошибок", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(origin + "/appearance.html");
  await page.waitForLoadState("domcontentloaded");
  assert.equal(await page.locator("body").count(), 1);
  assert.equal(await page.locator("body").innerText().then((text) => text.trim().length > 0), true);
  assert.deepEqual(pageErrors, [], "На странице оформления возникли необработанные JavaScript-ошибки");
  await context.close();
});
