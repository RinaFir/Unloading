import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { auditDomContract } from "../tools/check-dom-contract.mjs";

test("v11: DOM hooks and BEM class references match the current markup", async () => {
  const html = await readFile(new URL("../ploskost_dorabotka_interactions_v11.html", import.meta.url), "utf8");
  const app = await readFile(new URL("../src/scripts/app-v11.mjs", import.meta.url), "utf8");
  const appearanceRuntime = await readFile(new URL("../src/scripts/features/appearance/appearance-runtime.js", import.meta.url), "utf8");
  const runtime = app + "\\n" + appearanceRuntime;
  const appearance = await readFile(new URL("../appearance.html", import.meta.url), "utf8");
  const cssFiles = ["src/styles/base.css","src/styles/layout/topbar.css","src/styles/components/toolbar.css","src/styles/components/viewport-controls.css","src/styles/components/workspace-readout.css","src/styles/components/connection-actions.css","src/styles/layout/workspace.css","src/styles/components/block-card.css","src/styles/features/overlays.css"];
  const css = (await Promise.all(cssFiles.map(file => readFile(new URL("../" + file, import.meta.url), "utf8")))).join("\\n");
  const result = auditDomContract(html, runtime, appearance, css);
  assert.deepEqual(result.errors, [], result.errors.join("\n"));
  assert.ok(result.stats.staticIds > 0, "HTML ID inventory must not be empty");
  assert.ok(result.stats.jsClassHooks > 0, "JS class hook inventory must not be empty");
});

test("DOM contract checker detects stale selectors and duplicate IDs", () => {
  const html = '<style>.fresh { color: red }</style><div id="same" class="fresh"></div><div id="same"></div><script>document.querySelector(".stale");</script>';
  const result = auditDomContract(html);
  assert.ok(result.errors.some(error => error.includes("Повторяющийся HTML id: #same")));
  assert.ok(result.errors.some(error => error.includes("неизвестному CSS/DOM-классу: .stale")));
});
test("DOM contract checker recognizes classes styled inside generated HTML strings", () => {
  const html = '<div id="stage"></div>';
  const runtime = `const exported = '<style>.stage-viewport.dragging{cursor:grabbing}</style>'; stageViewport.classList.add("dragging");`;
  const result = auditDomContract(html, runtime);
  assert.deepEqual(result.errors, [], result.errors.join("\n"));
});
