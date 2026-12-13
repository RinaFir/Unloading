import { deserializeModel } from "./core/model.mjs";
import { buildNavigationProjection, findNavigationMatches } from "./core/navigation.mjs";

export const NAV_STATE_KEY = "ploskost.navigation.ui.v2";
const MODEL_KEY = "ploskost.model.v12";
const emptyState = () => ({ schemaId: "", query: "", layerIds: [], branchIds: [], nodeTypes: [], statuses: [], provenanceKinds: [], relationshipTypes: [], collapsedNodeIds: [], focusNodeId: null });

export function getAncestors(model, nodeId) {
  const byId = new Map(model.nodes.map(node => [node.id, node]));
  const result = [], seen = new Set();
  let node = byId.get(nodeId);
  while (node?.parentId && byId.has(node.parentId)) {
    if (seen.has(node.parentId)) throw new Error("Cycle in node hierarchy");
    seen.add(node.parentId);
    node = byId.get(node.parentId);
    result.unshift(node.id);
  }
  return result;
}
export function collectNavigationOptions(model) {
  const unique = values => [...new Set(values.filter(value => typeof value === "string" && value))].sort();
  return {
    layers: (model.layers || []).map(item => [item.id, item.name]),
    branches: (model.branches || []).map(item => [item.id, item.name]),
    types: unique(model.nodes.map(item => item.type)),
    statuses: unique(model.nodes.map(item => String(item.status ?? item.attributes?.status ?? item.attributes?.state ?? "")).filter(Boolean)),
    provenance: unique(model.nodes.map(item => item.provenance?.kind)),
    relationshipTypes: unique(model.relationships.map(item => item.type))
  };
}
const css = `
#ploskost-nav{display:grid;gap:8px;margin:12px 0;padding:9px;border:1px solid var(--line);border-radius:8px;background:#101629}
#ploskost-nav details{border-top:1px solid var(--line);padding-top:7px}
#ploskost-nav summary{cursor:pointer;color:var(--paper);font-size:11px;font-weight:600}
#ploskost-nav .nav-fields{display:grid;gap:6px;margin-top:7px}
#ploskost-nav label{font-size:9px;margin:0}
#ploskost-nav input,#ploskost-nav select{font-size:11px;padding:6px;min-width:0}
#ploskost-nav select[multiple]{min-height:48px}
#ploskost-nav .nav-row{display:flex;justify-content:space-between;color:var(--muted);font-size:10px}
#ploskost-nav .nav-row strong{color:var(--text)}
#ploskost-nav .nav-actions{display:flex;gap:5px}
#ploskost-nav .nav-actions button{font-size:10px;padding:6px;flex:1}
#nav-results{display:grid;gap:3px;max-height:150px;overflow:auto}
#nav-results button{text-align:left;font-size:10px;padding:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ploskost-breadcrumbs{display:flex;gap:5px;align-items:center;flex-wrap:wrap;padding:6px 12px;border-bottom:1px solid var(--line);background:#12182b;min-height:32px}
#ploskost-breadcrumbs button{font-size:10px;padding:3px 7px}
#ploskost-breadcrumbs span{color:var(--muted);font-size:10px}
#ploskost-minimap{width:100%;height:112px;display:block;background:#0b1020;border:1px solid var(--line);border-radius:7px;cursor:crosshair}
.nav-dimmed{opacity:.16!important;filter:grayscale(.8)}
.nav-hidden{display:none!important}
.nav-collapse{font-size:9px!important;padding:1px 5px!important;margin-left:auto;min-width:22px}
.nav-collapse-count{font:9px ui-monospace,monospace;color:var(--teal);padding:0 5px}
.nav-context{outline:1px dashed #60728e;outline-offset:2px}
`;
let state = emptyState();
let model = null;
let refreshQueued = false;

function readState() {
  try { return { ...emptyState(), ...JSON.parse(localStorage.getItem(NAV_STATE_KEY) || "{}") }; }
  catch { return emptyState(); }
}
function persist() { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(state)); }
function readModel() {
  try { const raw = localStorage.getItem(MODEL_KEY); return raw ? deserializeModel(raw) : null; }
  catch (error) { console.warn("Ploskost navigation: model unavailable", error); return null; }
}
function setOptions(select, items, selected) {
  select.replaceChildren(...items.map(([value, label]) => {
    const option = document.createElement("option");
    option.value = value; option.textContent = label || value; option.selected = selected.includes(value);
    return option;
  }));
}
function selectedValues(select) { return [...select.selectedOptions].map(option => option.value); }

function mount() {
  if (document.getElementById("ploskost-nav")) return;
  const rail = document.querySelector(".rail"), stage = document.querySelector(".stage");
  if (!rail || !stage) return;
  const style = document.createElement("style"); style.textContent = css; document.head.append(style);
  const panel = document.createElement("section");
  panel.id = "ploskost-nav";
  panel.innerHTML = `
    <div class="nav-row"><strong>НАВИГАЦИЯ</strong><span id="nav-count">—</span></div>
    <div class="nav-fields">
      <label for="nav-search">Поиск</label><input id="nav-search" type="search" placeholder="Название, ID, атрибут…">
      <div id="nav-results" aria-live="polite"></div>
      <label for="nav-layers">Слои</label><select id="nav-layers" multiple></select>
      <label for="nav-branches">Ветви</label><select id="nav-branches" multiple></select>
      <label for="nav-types">Типы объектов</label><select id="nav-types" multiple></select>
      <label for="nav-statuses">Статусы</label><select id="nav-statuses" multiple></select>
      <label for="nav-provenance">Источник</label><select id="nav-provenance" multiple></select>
      <label for="nav-relations">Типы связей</label><select id="nav-relations" multiple></select>
      <div class="nav-actions"><button id="nav-reset">Сбросить фильтры</button><button id="nav-expand">Развернуть всё</button></div>
    </div>
    <details open><summary>Обзор и мини-карта</summary><div class="nav-fields">
      <div class="nav-row"><span>Объекты</span><strong id="nav-total">0</strong></div>
      <div class="nav-row"><span>Показано</span><strong id="nav-visible">0</strong></div>
      <div class="nav-row"><span>Связи</span><strong id="nav-links">0</strong></div>
      <svg id="ploskost-minimap" viewBox="0 0 320 112" role="img" aria-label="Мини-карта модели"></svg>
    </div></details>`;
  rail.insertBefore(panel, rail.querySelector(".rail-foot") || null);
  const crumbs = document.createElement("nav");
  crumbs.id = "ploskost-breadcrumbs"; crumbs.setAttribute("aria-label", "Путь по модели");
  stage.insertBefore(crumbs, stage.querySelector(".stage-head"));
  state = readState();
  panel.querySelector("#nav-search").value = state.query;
  panel.addEventListener("input", onFilterChange);
  panel.addEventListener("change", onFilterChange);
  panel.querySelector("#nav-reset").addEventListener("click", () => {
    const schemaId = state.schemaId; state = { ...emptyState(), schemaId }; persist(); refresh();
  });
  panel.querySelector("#nav-expand").addEventListener("click", () => { state.collapsedNodeIds = []; persist(); refresh(); });
  panel.querySelector("#ploskost-minimap").addEventListener("click", event => {
    if (event.target === event.currentTarget) { state.focusNodeId = null; persist(); refresh(); }
  });
  document.addEventListener("click", event => {
    if (event.target.closest(".nav-collapse") || event.target.closest("#ploskost-nav") || event.target.closest("#ploskost-breadcrumbs")) return;
    const node = event.target.closest(".node-card[data-node-id],.tree-node[data-node-id]");
    if (node) { state.focusNodeId = node.dataset.nodeId; persist(); refresh(); }
  });
  refresh();
}
function populateFilters() {
  const options = collectNavigationOptions(model);
  setOptions(document.getElementById("nav-layers"), options.layers, state.layerIds);
  setOptions(document.getElementById("nav-branches"), options.branches, state.branchIds);
  setOptions(document.getElementById("nav-types"), options.types.map(value => [value, value]), state.nodeTypes);
  setOptions(document.getElementById("nav-statuses"), options.statuses.map(value => [value, value]), state.statuses);
  setOptions(document.getElementById("nav-provenance"), options.provenance.map(value => [value, value]), state.provenanceKinds);
  setOptions(document.getElementById("nav-relations"), options.relationshipTypes.map(value => [value, value]), state.relationshipTypes);
}
function onFilterChange(event) {
  const map = { "nav-layers":"layerIds", "nav-branches":"branchIds", "nav-types":"nodeTypes", "nav-statuses":"statuses", "nav-provenance":"provenanceKinds", "nav-relations":"relationshipTypes" };
  if (event.target.id === "nav-search") state.query = event.target.value;
  if (map[event.target.id]) state[map[event.target.id]] = selectedValues(event.target);
  if (event.target.id.startsWith("nav-")) { persist(); refresh(); }
}
function getProjection() {
  if (!model?.schemas?.length) return null;
  const schemaId = state.schemaId && model.schemas.some(item => item.id === state.schemaId) ? state.schemaId : model.schemas[0].id;
  state.schemaId = schemaId;
  return buildNavigationProjection(model, {
    schemaId,
    collapsedNodeIds: state.collapsedNodeIds.filter(id => model.nodes.some(node => node.id === id)),
    focusNodeId: state.focusNodeId && model.nodes.some(node => node.id === state.focusNodeId) ? state.focusNodeId : null,
    filters: { query:state.query, layerIds:state.layerIds, branchIds:state.branchIds, nodeTypes:state.nodeTypes, statuses:state.statuses, provenanceKinds:state.provenanceKinds, relationshipTypes:state.relationshipTypes }
  });
}
function refresh() {
  model = readModel();
  if (!model || !document.getElementById("ploskost-nav")) return;
  populateFilters();
  const view = getProjection();
  if (!view) return;
  const nodeMap = new Map(view.nodes.map(node => [node.id, node]));
  const allowed = new Set(nodeMap.keys()), dimmed = new Set(view.focus?.dimmedNodeIds || []);
  document.querySelectorAll(".node-card[data-node-id],.tree-node[data-node-id]").forEach(element => {
    const id = element.dataset.nodeId, node = nodeMap.get(id);
    element.classList.toggle("nav-hidden", !allowed.has(id));
    element.classList.toggle("nav-dimmed", dimmed.has(id));
    element.classList.toggle("nav-context", !!node?.contextOnly);
    let toggle = element.querySelector(":scope > .nav-collapse");
    if (!toggle) {
      toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "nav-collapse";
      toggle.title = "Свернуть или развернуть ветвь";
      toggle.addEventListener("click", event => {
        event.stopPropagation(); const targetId = element.dataset.nodeId;
        state.collapsedNodeIds = state.collapsedNodeIds.includes(targetId) ? state.collapsedNodeIds.filter(id => id !== targetId) : [...state.collapsedNodeIds, targetId];
        persist(); refresh();
      });
      element.append(toggle);
    }
    toggle.textContent = state.collapsedNodeIds.includes(id) ? "+" : "−";
    let badge = element.querySelector(":scope > .nav-collapse-count");
    if (node?.collapsed) {
      if (!badge) { badge = document.createElement("span"); badge.className = "nav-collapse-count"; element.append(badge); }
      badge.textContent = "−" + node.collapsed.hiddenDescendantCount + " · ↗" + node.collapsed.externalRelationshipCount;
    } else badge?.remove();
  });
  document.querySelectorAll("[data-relationship-id]").forEach(element => {
    const relation = model.relationships.find(item => item.id === element.dataset.relationshipId);
    element.classList.toggle("nav-hidden", !!relation && !view.relationships.some(item => item.id === relation.id));
  });
  renderBreadcrumbs(view); renderMiniMap(view); renderSearchResults();
  document.getElementById("nav-count").textContent = view.overview.matchingNodes + " / " + view.overview.totalNodes;
  document.getElementById("nav-total").textContent = String(view.overview.totalNodes);
  document.getElementById("nav-visible").textContent = String(view.overview.visibleNodes);
  document.getElementById("nav-links").textContent = String(view.overview.visibleRelationships);
}
function renderSearchResults() {
  const host = document.getElementById("nav-results"); host.replaceChildren();
  if (!state.query) return;
  const matches = findNavigationMatches(model, state.query, { limit: 12 });
  for (const match of matches) {
    const button = document.createElement("button");
    button.textContent = (match.content || match.nodeId) + " · " + match.nodeId;
    button.title = match.nodePath.map(item => item.content || item.id).join(" › ");
    button.addEventListener("click", () => {
      state.focusNodeId = match.nodeId;
      const ancestors = getAncestors(model, match.nodeId);
      state.collapsedNodeIds = state.collapsedNodeIds.filter(id => !ancestors.includes(id));
      persist(); refresh(); revealNode(match.nodeId);
    });
    host.append(button);
  }
}
function renderBreadcrumbs(view) {
  const host = document.getElementById("ploskost-breadcrumbs"); host.replaceChildren();
  const path = state.focusNodeId ? view.nodePath : view.breadcrumbs.map(item => ({ id:item.parentNodeId, content:item.name }));
  if (!path.length) { host.textContent = "Модель"; return; }
  path.forEach((item,index) => {
    if (index) { const separator = document.createElement("span"); separator.textContent = "›"; host.append(separator); }
    const button = document.createElement("button");
    button.textContent = item.content || item.name || item.id || "Модель";
    button.addEventListener("click", () => {
      state.focusNodeId = item.id || null;
      if (item.id) { const ancestors = getAncestors(model,item.id); state.collapsedNodeIds = state.collapsedNodeIds.filter(id => !ancestors.includes(id)); }
      persist(); refresh(); if (item.id) revealNode(item.id);
    });
    host.append(button);
  });
}
function renderMiniMap(view) {
  const svg = document.getElementById("ploskost-minimap"); svg.replaceChildren();
  const placements = model.views?.graph?.schemas?.[view.schemaId]?.placements || {};
  const points = view.nodes.map((node,index) => {
    const p = placements[node.id] || { x:24+(index%5)*250, y:24+Math.floor(index/5)*160 };
    return { id:node.id, x:p.x, y:p.y, dimmed:node.dimmed };
  });
  if (!points.length) return;
  const maxX = Math.max(1,...points.map(p=>p.x)), maxY = Math.max(1,...points.map(p=>p.y));
  const scale = Math.min(280/(maxX+240),82/(maxY+120));
  for (const point of points) {
    const dot = document.createElementNS("http://www.w3.org/2000/svg","circle");
    dot.setAttribute("cx",String(12+point.x*scale)); dot.setAttribute("cy",String(12+point.y*scale));
    dot.setAttribute("r","3.5"); dot.setAttribute("fill",point.dimmed?"#526078":"#60a4a1"); dot.dataset.nodeId=point.id;
    dot.addEventListener("click",event=>{ event.stopPropagation(); state.focusNodeId=point.id; persist(); refresh(); revealNode(point.id); });
    svg.append(dot);
  }
}
function revealNode(id) {
  const element = document.querySelector('.node-card[data-node-id="'+CSS.escape(id)+'"],.tree-node[data-node-id="'+CSS.escape(id)+'"]');
  if (!element) return;
  if (element.classList.contains("node-card") && typeof PointerEvent !== "undefined") {
    element.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0,clientX:1,clientY:1,pointerId:1,pointerType:"mouse"}));
    window.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,button:0,clientX:1,clientY:1,pointerId:1,pointerType:"mouse"}));
  } else element.click();
  element.scrollIntoView({behavior:"smooth",block:"center",inline:"center"});
}
function scheduleRefresh() {
  if (refreshQueued) return; refreshQueued = true;
  queueMicrotask(()=>{ refreshQueued=false; refresh(); });
}
function init() {
  mount();
  const originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key,value) {
    const result = originalSetItem.call(this,key,value);
    if (key === MODEL_KEY) scheduleRefresh();
    return result;
  };
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
}
