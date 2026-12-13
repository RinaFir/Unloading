import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);

test("active v12 page exposes the text-sync action and loads its UI module", async () => {
  const html = await readFile(new URL("ploskost_editor_v12_navigation_v3.html", root), "utf8");
  assert.match(html, /id="textSyncOpen"/);
  assert.match(html, /src="\.\/text_sync_ui_v2\.mjs"/);
});

test("v12 editor exposes a canonical-model bridge with history-backed replacement", async () => {
  const source = await readFile(new URL("editor_v12.mjs", root), "utf8");
  assert.match(source, /window\.ploskostEditor\s*=\s*\{/);
  assert.match(source, /getRootScheme\(\)\s*\{\s*return toLegacyScheme\(model, model\.schemas\[0\]\.id\)/);
  assert.match(source, /getCurrentScheme\(\)\s*\{\s*return toLegacyScheme\(model, schemaId\)/);
  assert.match(source, /history\.execute\("Синхронизация текста и модели"/);
});

test("sync UI calls the v12 bridge and shared text-sync engine", async () => {
  const source = await readFile(new URL("text_sync_ui_v2.mjs", root), "utf8");
  for (const symbol of ["createTextSyncSession", "analyzeTextSyncSession", "applyTextSyncSession", "persistTextSyncBaseline", "bridge.replaceRootScheme"]) {
    assert.ok(source.includes(symbol), "missing integration: " + symbol);
  }
});
