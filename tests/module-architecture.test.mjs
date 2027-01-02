import test from "node:test";
import assert from "node:assert/strict";
import { analyzeModuleArchitecture } from "../tools/check-module-architecture.mjs";

const file=(name,source)=>["src/scripts/"+name,source];
const moduleImport=specifier=>["im","port"].join("")+" "+JSON.stringify(specifier)+";";

test("разрешает зависимости composition root → features → model → utils",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("app-v11.mjs",moduleImport("./features/blocks/view.mjs")),
  file("features/blocks/view.mjs",moduleImport("../../model/scheme.mjs")),
  file("model/scheme.mjs",moduleImport("../utils/math.mjs")),
  file("utils/math.mjs","export const value=1;")
 ]));
 assert.deepEqual(r.issues,[]);assert.equal(r.stats.modules,4);assert.equal(r.stats.imports,3);
});
test("запрещает импорт из model в features",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("model/scheme.mjs",moduleImport("../features/blocks/view.mjs")),
  file("features/blocks/view.mjs","export const view=true;")
 ]));
 assert.ok(r.issues.some(x=>x.type==="forbidden-layer-import"));
});
test("запрещает зависимости между разными feature-областями",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("features/blocks/view.mjs",moduleImport("../selection/controller.mjs")),
  file("features/selection/controller.mjs","export const selection=true;")
 ]));
 assert.ok(r.issues.some(x=>x.type==="forbidden-layer-import"));
});
test("обнаруживает отсутствующий локальный импорт",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("features/blocks/view.mjs",moduleImport("./missing.mjs"))
 ]));
 assert.ok(r.issues.some(x=>x.type==="missing-local-import"));
});
test("обнаруживает циклические импорты",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("model/a.mjs",moduleImport("./b.mjs")),
  file("model/b.mjs",moduleImport("./a.mjs"))
 ]));
 assert.ok(r.issues.some(x=>x.type==="circular-import"));
});
test("разрешает внешние импорты и относительные импорты без расширения",()=>{
 const source=moduleImport("node:assert")+moduleImport("./b");
 const r=analyzeModuleArchitecture(new Map([
  file("utils/a.mjs",source),
  file("utils/b.mjs","export const value=1;")
 ]));
 assert.deepEqual(r.issues,[]);
});
test("разрешает только два точных переходных импорта text-sync UI",()=>{
 const source=moduleImport("../../../../core/model.mjs")+moduleImport("../../../../core/text-sync.mjs");
 const r=analyzeModuleArchitecture(new Map([
  file("features/text-sync/text-sync-ui-v1.mjs",source)
 ]));
 assert.deepEqual(r.issues,[]);assert.equal(r.stats.legacyImports,2);
});
test("не разрешает legacy-импорты из других модулей",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("features/blocks/block-view.mjs",moduleImport("../../../../core/model.mjs"))
 ]));
 assert.ok(r.issues.some(x=>x.type==="missing-local-import"));
});
test("исключает тестовые файлы из runtime-графа",()=>{
 const r=analyzeModuleArchitecture(new Map([
  file("features/blocks/block-view.mjs","export const view=true;"),
  file("features/blocks/block-view.test.mjs",moduleImport("../selection/selection-controller.mjs"))
 ]));
 assert.equal(r.stats.modules,1);assert.deepEqual(r.issues,[]);
});
