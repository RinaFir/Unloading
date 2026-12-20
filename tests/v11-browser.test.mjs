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

  if (!root || !Array.isArray(root.schemes) || root.schemes.length === 0) {
    return ["Рабочее пространство не содержит схем"];
  }
  for (const scheme of root.schemes) visit(scheme, scheme.name || scheme.id);
  if (!root.schemes.some((scheme) => scheme.id === root.currentSchemeId)) {
    problems.push("currentSchemeId указывает на отсутствующую схему");
  }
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
