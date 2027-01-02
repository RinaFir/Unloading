import test from "node:test";
import assert from "node:assert/strict";
import { analyzeModuleArchitecture } from "../tools/check-module-architecture.mjs";

const file = (name, source) => ["src/scripts/" + name, source];

test("разрешает зависимости composition root → features → model → utils", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("app-v11.mjs", 'import "./features/blocks/view.mjs";'),
    file("features/blocks/view.mjs", 'import "../../model/scheme.mjs";'),
    file("model/scheme.mjs", 'import "../utils/math.mjs";'),
    file("utils/math.mjs", "export const value = 1;")
  ]));
  assert.deepEqual(result.issues, []);
  assert.equal(result.stats.modules, 4);
  assert.equal(result.stats.imports, 3);
});

test("запрещает импорт из model в features", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("model/scheme.mjs", 'import "../features/blocks/view.mjs";'),
    file("features/blocks/view.mjs", "export const view = true;")
  ]));
  assert.ok(result.issues.some(issue => issue.type === "forbidden-layer-import"));
});

test("запрещает прямые зависимости между разными feature-областями", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("features/blocks/view.mjs", 'import "../selection/controller.mjs";'),
    file("features/selection/controller.mjs", "export const selection = true;")
  ]));
  assert.ok(result.issues.some(issue => issue.type === "forbidden-layer-import"));
});

test("обнаруживает отсутствующий локальный импорт", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("features/blocks/view.mjs", 'import "./missing.mjs";')
  ]));
  assert.ok(result.issues.some(issue => issue.type === "missing-local-import"));
});

test("обнаруживает циклические импорты", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("model/a.mjs", 'import "./b.mjs";'),
    file("model/b.mjs", 'import "./a.mjs";')
  ]));
  assert.ok(result.issues.some(issue => issue.type === "circular-import"));
});

test("разрешает внешние импорты и относительные импорты без расширения", () => {
  const result = analyzeModuleArchitecture(new Map([
    file("utils/a.mjs", 'import assert from "node:assert"; import "./b";'),
    file("utils/b.mjs", "export const value = 1;")
  ]));
  assert.deepEqual(result.issues, []);
});
