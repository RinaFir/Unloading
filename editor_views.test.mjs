import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

const entryPath=fileURLToPath(new URL("./ploskost_editor_v12_navigation_v3.html",import.meta.url));
const scriptPath=fileURLToPath(new URL("./editor_v12.mjs",import.meta.url));
const html=readFileSync(entryPath,"utf8");
const script=readFileSync(scriptPath,"utf8");

test("active Ploskost entry exposes all controls required by editor v12",()=>{
  for(const id of ["branchFilter","layerFilters","addBranch","addLayer","breadcrumbs","navBack","zoomControls","zoomIn","zoomOut","zoomReset","zoomFit","zoomValue"]){
    assert.match(html,new RegExp('id="'+id+'"'),"missing active editor control: "+id);
  }
  for(const view of ["graph","tree","flow","text","layers"]){
    assert.match(html,new RegExp('data-view="'+view+'"'),"missing view: "+view);
  }
  assert.match(html,/navigation_ui_v2\.mjs/);
  assert.match(html,/text_sync_ui_v2\.mjs/);
});

test("editor v12 script passes Node syntax validation",()=>{
  execFileSync(process.execPath,["--check",scriptPath],{stdio:"pipe"});
});

test("semantic view and navigation actions are wired to the active editor",()=>{
  for(const token of ["enterNodeContents","renderBreadcrumbs","renderFlowView","renderTextView","renderLayersView","setZoom","fitGraph","getNestedSummary","projectFlow"]){
    assert.ok(script.includes(token),"missing view behavior: "+token);
  }
});


test("editing actions are available consistently from all semantic views",()=>{
  for(const token of [
    'event=>toggleNodeSelection(node.id,event.ctrlKey||event.metaKey||event.shiftKey)',
    'id="groupContent"', 'id="groupDescription"',
    'sharedBranchIds', 'sharedLayerIds',
    'Происхождение:', 'event.key.toLowerCase()==="a"'
  ]){
    assert.ok(script.includes(token),"missing editing behavior: "+token);
  }
});
