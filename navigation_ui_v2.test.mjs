import test from "node:test";
import assert from "node:assert/strict";
import { collectNavigationOptions, getAncestors } from "../navigation_ui_v2.mjs";

test("navigation filters derive available values from the canonical model", () => {
  const options = collectNavigationOptions({
    layers:[{id:"risk",name:"Риски"}], branches:[{id:"main",name:"Основная"}],
    nodes:[
      {id:"a",type:"task",status:"open",provenance:{kind:"manual"}},
      {id:"b",type:"note",attributes:{state:"blocked"},provenance:{kind:"imported"}}
    ], relationships:[{id:"r",type:"depends"}]
  });
  assert.deepEqual(options.layers,[["risk","Риски"]]);
  assert.deepEqual(options.branches,[["main","Основная"]]);
  assert.deepEqual(options.types,["note","task"]);
  assert.deepEqual(options.statuses,["blocked","open"]);
  assert.deepEqual(options.provenance,["imported","manual"]);
  assert.deepEqual(options.relationshipTypes,["depends"]);
});
test("breadcrumb ancestors are root-first and cyclic hierarchies are rejected",()=>{
  const model={nodes:[{id:"root",parentId:null},{id:"child",parentId:"root"},{id:"leaf",parentId:"child"}]};
  assert.deepEqual(getAncestors(model,"leaf"),["root","child"]);
  assert.throws(()=>getAncestors({nodes:[{id:"a",parentId:"b"},{id:"b",parentId:"a"}]},"a"),/Cycle/);
});
