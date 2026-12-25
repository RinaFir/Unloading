import {
  decodeTextMeta,
  escapeDiffHtml,
  htmlEscape,
  sanitizeFilename,
  wrapMultiline,
  wrapText
} from "./utils/text.mjs";
import { clamp } from "./utils/math.mjs";
import { connectionGeometry } from "./model/connection-geometry.mjs";
import {
  createLegacyScheme,
  getCurrentScheme,
  getRootScheme,
  normalizeBlockStyle,
  syncLegacySchemeColors
} from "./model/legacy-scheme.mjs";
import { serializeSchemeText } from "./features/text-sync/scheme-text.mjs";
import { createStructuredTextParser } from "./features/text-sync/structured-text-parser.mjs";
import { buildStructuredDiff } from "./features/text-sync/scheme-diff.mjs";
import { createSchemeMerger } from "./model/scheme-merge.mjs";
import { createImportParsers } from "./features/import/import-parsers.mjs";

(function(){
  "use strict";
  const SVGNS = "http://www.w3.org/2000/svg";
  const BASE_PALETTE = (window.PLOSKOST_APPEARANCE && window.PLOSKOST_APPEARANCE.blockPalette) || (window.PLOSKOST_THEMES && window.PLOSKOST_THEMES.electric.blocks) || ["#C52DAE","#087FBA","#6546B8","#168EAA","#713C88","#3D6FAD","#B84A83","#0B8F9C"];
  let CUSTOM_PALETTE = [];
  try { const saved = JSON.parse(localStorage.getItem("ploskost.custom-block-palette.v1") || "[]"); if (Array.isArray(saved)) CUSTOM_PALETTE = saved.filter(c => /^#[0-9a-f]{6}$/i.test(c)); } catch (_) {}
  const PALETTE = [...BASE_PALETTE, ...CUSTOM_PALETTE.filter(c => !BASE_PALETTE.includes(c))];
  const PEN_COLORS = ["#23262B","#F2967A","#8FB8DE","#F5D26B","#EDEEF0"];
  const ARROW_DEFAULT = "#9BA0AA";
  const ARROW_SELECTED = "#FF6A3D";
  const DEFAULT_BLOCK_STYLE = {
    background: PALETTE[0], color: "#F0F3FF", fontFamily: "Fira Code",
    fontSize: 18, fontWeight: 500, textAlign: "left", verticalAlign: "center",
    lineHeight: 1.4, borderColor: "#2C3036", borderWidth: 1, padding: 12
  };
  const MIN_SCALE = 0.05, MAX_SCALE = 3;
  const BLOCK_WIDTH_STORAGE_KEY = "ploskost.block-width.v1";
  let globalBlockMaxWidth = 320;
  try {
    const savedWidth = Number(localStorage.getItem(BLOCK_WIDTH_STORAGE_KEY));
    if (Number.isFinite(savedWidth) && savedWidth >= 140 && savedWidth <= 640) globalBlockMaxWidth = savedWidth;
  } catch (_) {}
  document.documentElement.style.setProperty("--ploskost-block-max-width", globalBlockMaxWidth + "px");

  let _idc = 0;
  const uid = () => "id" + (++_idc) + "_" + Math.random().toString(36).slice(2, 7);
  const makeScheme = name => createLegacyScheme(name, uid);

  
  const state = {
    textEditMode: false,
    textEditScheme: null,
    textDiffArmed: false,
    textDiffSource: null,
    schemes: [ createLegacyScheme("Схема 1", uid) ],
    currentSchemeId: null,
    navPath: [],
    textImportTargetId: null,
    tool: "select",
    selectedIds: { block: null, connection: null },
    multiSelectedIds: [],
    connectStart: null,
    stylePanelManual: false,
    stylePanelOpen: false,
    blockStylesActive: false,
    pan: { x: 0, y: 0 },
    scale: 1,
    blockColor: PALETTE[0],
    penColor: PEN_COLORS[0],
    penWidth: 3
  };
  state.currentSchemeId = state.schemes[0].id;

  // Рабочее пространство хранится отдельно от настроек оформления.
  const WORKSPACE_STORAGE_KEY = "ploskost.workspace.v1";
  let workspaceSaveTimer = null;
  const undoStack=[],redoStack=[];let lastHistorySnapshot="";let historyApplying=false;
  const HISTORY_LIMIT=100;
  function historySnapshot(){return JSON.stringify({schemes:state.schemes,currentSchemeId:state.currentSchemeId,navPath:state.navPath});}
  function updateHistoryButtons(){const u=document.getElementById("btnUndo"),r=document.getElementById("btnRedo");if(u)u.disabled=!undoStack.length;if(r)r.disabled=!redoStack.length;}
  function trackWorkspaceHistory(){if(historyApplying)return;const next=historySnapshot();if(!lastHistorySnapshot){lastHistorySnapshot=next;return;}if(next===lastHistorySnapshot)return;undoStack.push(lastHistorySnapshot);if(undoStack.length>HISTORY_LIMIT)undoStack.shift();redoStack.length=0;lastHistorySnapshot=next;updateHistoryButtons();}
  function commitWorkspaceHistory(beforeSnapshot){if(historyApplying)return;const next=historySnapshot();if(next===beforeSnapshot)return;undoStack.push(beforeSnapshot);if(undoStack.length>HISTORY_LIMIT)undoStack.shift();redoStack.length=0;lastHistorySnapshot=next;updateHistoryButtons();}
  function applyHistorySnapshot(snapshot){historyApplying=true;const data=JSON.parse(snapshot);state.schemes=data.schemes;state.currentSchemeId=data.currentSchemeId;state.navPath=data.navPath||[];state.selectedIds={block:null,connection:null};state.multiSelectedIds=[];state.connectStart=null;lastHistorySnapshot=historySnapshot();historyApplying=false;render();fitToContent();persistWorkspaceNow();updateHistoryButtons();}
  function undoWorkspace(){if(!undoStack.length)return;redoStack.push(historySnapshot());applyHistorySnapshot(undoStack.pop());}
  function redoWorkspace(){if(!redoStack.length)return;undoStack.push(historySnapshot());applyHistorySnapshot(redoStack.pop());}
  function restoreWorkspace(){
    try{
      const raw=localStorage.getItem(WORKSPACE_STORAGE_KEY);
      if(!raw)return;
      const saved=JSON.parse(raw);
      if(!saved||saved.version!==1||!Array.isArray(saved.schemes)||!saved.schemes.length)return;
      const valid=saved.schemes.filter(s=>s&&typeof s.id==="string"&&Array.isArray(s.blocks)&&Array.isArray(s.connections));
      if(!valid.length)return;
      state.schemes=valid;
      state.currentSchemeId=valid.some(s=>s.id===saved.currentSchemeId)?saved.currentSchemeId:valid[0].id;
      state.navPath=Array.isArray(saved.navPath)?saved.navPath.filter(x=>typeof x==="string"):[];
      state.pan=saved.pan&&Number.isFinite(saved.pan.x)&&Number.isFinite(saved.pan.y)?saved.pan:{x:0,y:0};
      state.scale=Number.isFinite(saved.scale)?clamp(saved.scale,MIN_SCALE,MAX_SCALE):1;
      // Не оставляем путь к вложенному уровню, которого больше нет.
      let scheme=state.schemes.find(x=>x.id===state.currentSchemeId);
      const safePath=[];
      for(const id of state.navPath){
        const parent=scheme&&scheme.blocks.find(b=>b.id===id);
        if(!parent||!parent.childSchema)break;
        safePath.push(id);scheme=parent.childSchema;
      }
      state.navPath=safePath;
    }catch(error){console.warn("Не удалось восстановить рабочее пространство Ploskost",error);}
  }
  function persistWorkspaceNow(){
    try{
      const payload={version:1,schemes:state.schemes,currentSchemeId:state.currentSchemeId,navPath:state.navPath,pan:state.pan,scale:state.scale};
      localStorage.setItem(WORKSPACE_STORAGE_KEY,JSON.stringify(payload));
    }catch(error){console.warn("Не удалось сохранить рабочее пространство Ploskost",error);}
  }
  function scheduleWorkspaceSave(){
    if(workspaceSaveTimer!==null)clearTimeout(workspaceSaveTimer);
    workspaceSaveTimer=setTimeout(()=>{workspaceSaveTimer=null;trackWorkspaceHistory();persistWorkspaceNow();},180);
  }
  restoreWorkspace();lastHistorySnapshot=historySnapshot();updateHistoryButtons();

  function rootScheme(){ return getRootScheme(state); }
  function currentScheme(){ return getCurrentScheme(state); }
  
  // ---------- DOM refs ----------
  const viewport = document.getElementById("viewport");
  const world = document.getElementById("world");
  const dotgrid = document.getElementById("dotgrid");
  const blocksLayer = document.getElementById("blocksLayer");
  let jsonPlacementSession = null;
  const connGroup = document.getElementById("connGroup");
  const strokesGroup = document.getElementById("strokesGroup");
  const tabsEl = document.getElementById("tabs");
  const readout = document.getElementById("readout");
  const zoomPct = document.getElementById("zoomPct");
  const emptyHint = document.getElementById("emptyHint");
  const colorRow = document.getElementById("colorRow");
  const widthRow = document.getElementById("widthRow");
  const colorLabel = document.getElementById("colorLabel");
  const connActionBar = document.getElementById("connActionBar");
  const stylePanel = document.getElementById("stylePanel");
  const styleHint = document.getElementById("styleHint");
  const styleInputs = {
    fontFamily: document.getElementById("fontFamily"), fontSize: document.getElementById("fontSize"),
    fontWeight: document.getElementById("fontWeight"), textAlign: document.getElementById("textAlign"),
    verticalAlign: document.getElementById("verticalAlign"), lineHeight: document.getElementById("lineHeight"),
    background: document.getElementById("blockBg"), color: document.getElementById("blockTextColor"),
    borderColor: document.getElementById("blockBorderColor"), borderWidth: document.getElementById("blockBorderWidth"),
    padding: document.getElementById("blockPadding")
  };
  const blockMaxWidthInput = document.getElementById("blockMaxWidth");
  const blockWidthValue = document.getElementById("blockWidthValue");
  function applyGlobalBlockWidth(value){
    globalBlockMaxWidth = clamp(Math.round(Number(value)||320),140,640);
    document.documentElement.style.setProperty("--ploskost-block-max-width",globalBlockMaxWidth+"px");
    if(blockMaxWidthInput) blockMaxWidthInput.value=String(globalBlockMaxWidth);
    if(blockWidthValue) blockWidthValue.textContent=globalBlockMaxWidth+" px";
    try{localStorage.setItem(BLOCK_WIDTH_STORAGE_KEY,String(globalBlockMaxWidth));}catch(_){}
    requestAnimationFrame(()=>{
      const scheme=currentScheme();
      if(!scheme)return;
      scheme.blocks.forEach(block=>{
        const el=document.getElementById("block-"+block.id);
        if(el){block.w=el.offsetWidth;block.h=el.offsetHeight;}
      });
      renderConnections();
      scheduleWorkspaceSave();
    });
  }
  if(blockMaxWidthInput){
    blockMaxWidthInput.value=String(globalBlockMaxWidth);
    if(blockWidthValue)blockWidthValue.textContent=globalBlockMaxWidth+" px";
    blockMaxWidthInput.addEventListener("input",()=>applyGlobalBlockWidth(blockMaxWidthInput.value));
  }

  function blockStyle(block){ return normalizeBlockStyle(block, DEFAULT_BLOCK_STYLE); }
  function applyBlockStyleToElement(block, el){
    const st = blockStyle(block);
    el.style.background = st.background;
    el.style.border = st.borderWidth + "px solid " + st.borderColor;
    const text = el.querySelector(".block-card__text");
    if (text){
      text.style.color = st.color;
      text.style.fontFamily = st.fontFamily;
      text.style.fontSize = st.fontSize + "px";
      text.style.fontWeight = st.fontWeight;
      text.style.textAlign = st.textAlign;
      text.style.lineHeight = st.lineHeight;
      text.style.padding = "12px";
      text.style.justifyContent = st.verticalAlign === "center" ? "center" : st.verticalAlign === "bottom" ? "flex-end" : "flex-start";
    }
  }
  function selectedBlock(){
    return currentScheme().blocks.find(b => b.id === state.selectedIds.block) || null;
  }
  function positionStylePanel(){
    // Панель закреплена у правого края и не следует за блоком.
    return;
    if (state.stylePanelManual) return;
    const b = selectedBlock();
    const el = b && document.getElementById("block-" + b.id);
    if (!b || !el || stylePanel.classList.contains("block-style-panel--hidden")) return;

    const vr = viewport.getBoundingClientRect();
    const br = el.getBoundingClientRect();
    const gap = 10, margin = 8;
    const mobile = window.matchMedia("(max-width: 600px)").matches;
    const panelW = stylePanel.offsetWidth || (mobile ? 178 : 216);
    const panelH = stylePanel.offsetHeight || 180;

    // Prefer the side with more free room; never cover the selected block itself.
    const rightSpace = vr.right - br.right;
    const leftSpace = br.left - vr.left;
    let left;
    if (rightSpace >= panelW + gap) left = br.right + gap;
    else if (leftSpace >= panelW + gap) left = br.left - panelW - gap;
    else left = rightSpace >= leftSpace ? br.right + gap : br.left - panelW - gap;

    let top = br.top + Math.min(8, Math.max(0, br.height * .12));
    // On narrow screens, prefer above/below the block when a side placement is impossible.
    if (mobile && rightSpace < panelW + gap && leftSpace < panelW + gap){
      const below = vr.bottom - br.bottom;
      const above = br.top - vr.top;
      top = below >= Math.min(panelH, 150) + gap
        ? br.bottom + gap
        : br.top - Math.min(panelH, 150) - gap;
    }

    left = clamp(left, vr.left + margin, Math.max(vr.left + margin, vr.right - panelW - margin));
    top = clamp(top, vr.top + margin, Math.max(vr.top + margin, vr.bottom - panelH - margin));
    stylePanel.style.left = Math.round(left) + "px";
    stylePanel.style.top = Math.round(top) + "px";
    stylePanel.style.right = "auto";
    stylePanel.style.bottom = "auto";
  }

  function syncStylePanel(){
    const b = selectedBlock();
    if (state.selectedIds.connection) state.stylePanelOpen = false;
    const visible = state.blockStylesActive && state.stylePanelOpen && !state.selectedIds.connection;
    stylePanel.classList.toggle("block-style-panel--hidden", !visible);
    styleHint.textContent = b ? "Изменения оформления применяются к выбранному блоку." : "Общая ширина применяется ко всем блокам.";
    Object.entries(styleInputs).forEach(([key,input]) => {
      input.disabled = !b;
      if (!b) return;
      const st = blockStyle(b);
      input.value = st[key];
    });
    if (visible && !state.stylePanelManual) requestAnimationFrame(positionStylePanel);
  }
  function updateSelectedBlockStyle(key, value){
    const b = selectedBlock();
    if (!b) return;
    const numeric = ["fontSize","fontWeight","lineHeight","borderWidth","padding"].includes(key);
    const parsed = numeric ? Number(value) : value;
    if (numeric && !Number.isFinite(parsed)) return;
    b.style = blockStyle(b);
    b.style[key] = parsed;
    b.color = b.style.background;
    const el = document.getElementById("block-" + b.id);
    if (el) {
      applyBlockStyleToElement(b, el);
      // Re-measure after the browser has applied the new typography.
      requestAnimationFrame(()=>{
        const live = document.getElementById("block-" + b.id);
        if (!live) return;
        b.w = live.offsetWidth;
        b.h = live.offsetHeight;
        renderConnections();
        scheduleWorkspaceSave();
      });
    } else {
      scheduleWorkspaceSave();
    }
  }

  // ---------- geometry helpers ----------
  function screenToWorld(clientX, clientY){
    const r = viewport.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    return { x: (x - state.pan.x) / state.scale, y: (y - state.pan.y) / state.scale };
  }
  
  // ---------- transform / zoom / pan ----------
  function applyTransform(){
    world.style.transform = "translate(" + state.pan.x + "px," + state.pan.y + "px) scale(" + state.scale + ")";
    dotgrid.style.backgroundPosition = state.pan.x + "px " + state.pan.y + "px";
    dotgrid.style.backgroundSize = (20 * state.scale) + "px " + (20 * state.scale) + "px";
    zoomPct.textContent = Math.round(state.scale * 100) + "%";
  }
  function updateReadout(){
    const wc = screenToWorld(viewport.clientWidth / 2 + viewport.getBoundingClientRect().left, viewport.clientHeight / 2 + viewport.getBoundingClientRect().top);
    readout.textContent = "x:" + Math.round(wc.x) + " y:" + Math.round(wc.y) + "  " + Math.round(state.scale * 100) + "%";
  }
  function zoomAt(clientX, clientY, factor){
    const r = viewport.getBoundingClientRect();
    const mx = clientX - r.left, my = clientY - r.top;
    const worldX = (mx - state.pan.x) / state.scale, worldY = (my - state.pan.y) / state.scale;
    const newScale = clamp(state.scale * factor, MIN_SCALE, MAX_SCALE);
    state.pan.x = mx - worldX * newScale;
    state.pan.y = my - worldY * newScale;
    state.scale = newScale;
    applyTransform(); updateReadout(); positionStylePanel();
  }
  function zoomReset(){ state.scale = 1; state.pan = { x: viewport.clientWidth/2 - 200, y: viewport.clientHeight/2 - 150 }; applyTransform(); updateReadout(); }
  function fitToContent(){
    const blocks = currentScheme().blocks;
    if (!blocks.length){ zoomReset(); return; }
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    blocks.forEach(b=>{ minX=Math.min(minX,b.x); minY=Math.min(minY,b.y); maxX=Math.max(maxX,b.x+b.w); maxY=Math.max(maxY,b.y+b.h); });
    const pad = 90;
    const w = (maxX-minX)+pad*2, h=(maxY-minY)+pad*2;
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    let scale = Math.min(vw/w, vh/h);
    scale = clamp(scale, MIN_SCALE, 2);
    state.scale = scale;
    state.pan.x = vw/2 - ((minX+maxX)/2)*scale;
    state.pan.y = vh/2 - ((minY+maxY)/2)*scale;
    applyTransform(); updateReadout(); positionStylePanel();
  }

  function startPan(e){
    if(e.button!==undefined&&e.button!==0&&e.button!==1)return;
    e.preventDefault();
    const startX=e.clientX,startY=e.clientY,orig={x:state.pan.x,y:state.pan.y},pointerId=e.pointerId;
    const target=e.currentTarget&&e.currentTarget.setPointerCapture?e.currentTarget:viewport;
    try{if(pointerId!==undefined)target.setPointerCapture(pointerId);}catch(_){}
    let finished=false;
    viewport.style.cursor="grabbing";
    function cleanup(){
      if(finished)return;finished=true;
      window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",up);
      window.removeEventListener("pointercancel",up);
      try{if(pointerId!==undefined&&target.hasPointerCapture(pointerId))target.releasePointerCapture(pointerId);}catch(_){}
      updateCursor();
    }
    function move(ev){
      if(finished||(pointerId!==undefined&&ev.pointerId!==pointerId))return;
      state.pan.x=orig.x+(ev.clientX-startX);state.pan.y=orig.y+(ev.clientY-startY);
      applyTransform();updateReadout();positionStylePanel();
    }
    function up(ev){if(ev&&pointerId!==undefined&&ev.pointerId!==pointerId)return;cleanup();}
    window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",up);
    window.addEventListener("pointercancel",up);
  }

  // ---------- selection helpers (lightweight, no full rerender) ----------
  function setSelectedBlocks(ids){
    const unique=[...new Set((ids||[]).filter(id=>currentScheme().blocks.some(block=>block.id===id)))];
    const previous=state.selectedIds.block;state.multiSelectedIds=unique;state.selectedIds.block=unique[0]||null;
    if(previous!==state.selectedIds.block){state.stylePanelManual=false;stylePanel.classList.remove("block-style-panel--manual-position");}
    document.querySelectorAll(".block-card--selected").forEach(el=>el.classList.remove("block-card--selected"));
    unique.forEach(id=>{const el=document.getElementById("block-"+id);if(el)el.classList.add("block-card--selected");});renderConnections();syncStylePanel();
  }
  function setSelectedBlock(id){setSelectedBlocks(id?[id]:[]);}
  function toggleSelectedBlock(id){const next=new Set(state.multiSelectedIds||[]);if(next.has(id))next.delete(id);else next.add(id);setSelectedBlocks([...next]);}
  function setSelectedConnection(id){
    state.selectedIds.connection = id;
    if (id) setSelectedBlock(null);
    renderConnections();
    syncStylePanel();
  }
  function updateConnectHighlight(){
    document.querySelectorAll(".block-card--pending").forEach(el => el.classList.remove("block-card--pending"));
    if (state.connectStart){ const el = document.getElementById("block-"+(typeof state.connectStart==="string" ? state.connectStart : state.connectStart.blockId)); if (el) el.classList.add("block-card--pending"); }
  }

  // ---------- block drag / resize ----------
  function startBlockDrag(e, block){
    if(e.button!==undefined&&e.button!==0)return;
    e.preventDefault();
    if(!(state.multiSelectedIds||[]).includes(block.id))setSelectedBlock(block.id);
    setSelectedConnection(null);
    const group=(state.multiSelectedIds||[block.id]).map(id=>currentScheme().blocks.find(item=>item.id===id)).filter(Boolean);
    const origins=group.map(item=>({block:item,x:item.x,y:item.y}));
    const startX=e.clientX,startY=e.clientY,pointerId=e.pointerId;
    const captureTarget=e.currentTarget;
    try{captureTarget.setPointerCapture(pointerId);}catch(_){}
    let moved=false,finished=false;
    function cleanup(){
      if(finished)return;finished=true;
      window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",up);
      window.removeEventListener("pointercancel",up);
      try{if(captureTarget.hasPointerCapture(pointerId))captureTarget.releasePointerCapture(pointerId);}catch(_){}
    }
    function move(ev){
      if(ev.pointerId!==pointerId||finished)return;
      const dx=(ev.clientX-startX)/state.scale,dy=(ev.clientY-startY)/state.scale;
      if(Math.abs(dx)+Math.abs(dy)>0.5)moved=true;
      origins.forEach(({block:item,x,y})=>{
        item.x=x+dx;item.y=y+dy;
        const el=document.getElementById("block-"+item.id);
        if(el){el.style.left=item.x+"px";el.style.top=item.y+"px";}
      });
      renderConnections();positionStylePanel();
    }
    function up(ev){if(ev&&ev.pointerId!==pointerId)return;cleanup();if(moved)scheduleWorkspaceSave();}
    window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",up);
    window.addEventListener("pointercancel",up);
  }
  function startBlockResize(e, block){
    setSelectedBlock(block.id);
    const startX = e.clientX, startY = e.clientY;
    const origW = block.w, origH = block.h;
    function move(ev){
      const dx = (ev.clientX-startX)/state.scale, dy=(ev.clientY-startY)/state.scale;
      block.w = Math.max(70, origW+dx); block.h = Math.max(44, origH+dy);
      const el = document.getElementById("block-"+block.id);
      if (el){ el.style.width = block.w+"px"; el.style.height = block.h+"px"; }
      renderConnections();
      positionStylePanel();
    }
    function up(){ window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  // ---------- draw tool ----------
  function startDraw(e){
    const s = currentScheme();
    const stroke = { id: uid(), color: state.penColor, width: state.penWidth, points: [ screenToWorld(e.clientX, e.clientY) ] };
    s.strokes.push(stroke);
    const poly = document.createElementNS(SVGNS, "polyline");
    poly.setAttribute("class","freehand-stroke");
    poly.setAttribute("fill","none"); poly.setAttribute("stroke", stroke.color); poly.setAttribute("stroke-width", stroke.width);
    poly.setAttribute("stroke-linecap","round"); poly.setAttribute("stroke-linejoin","round");
    strokesGroup.appendChild(poly);
    function updatePoly(){ poly.setAttribute("points", stroke.points.map(p=>p.x+","+p.y).join(" ")); }
    updatePoly();
    function move(ev){ stroke.points.push(screenToWorld(ev.clientX, ev.clientY)); updatePoly(); }
    function up(){ window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  function eraseStroke(id){ const s = currentScheme(); s.strokes = s.strokes.filter(x=>x.id!==id); renderStrokes(); }

  // ---------- connect tool ----------
  function onBlockClickForConnect(block){
    if (!state.connectStart){
      state.connectStart = { blockId:block.id, side:"auto" };
      updateConnectHighlight();
      return;
    }
    const start = typeof state.connectStart === "string" ? {blockId:state.connectStart,side:"auto"} : state.connectStart;
    if (start.blockId === block.id){ state.connectStart = null; updateConnectHighlight(); return; }
    addConnection(start.blockId, block.id, start.side || "auto", "auto");
    state.connectStart = null;
    updateConnectHighlight();
  }
  function onPortClick(block, side){
    if (!state.connectStart){
      state.connectStart = { blockId:block.id, side };
      updateConnectHighlight();
      return;
    }
    const start = typeof state.connectStart === "string" ? {blockId:state.connectStart,side:"auto"} : state.connectStart;
    if (start.blockId === block.id && start.side === side){ state.connectStart=null; updateConnectHighlight(); return; }
    if (start.blockId === block.id){ state.connectStart={blockId:block.id,side}; updateConnectHighlight(); return; }
    addConnection(start.blockId, block.id, start.side, side);
    state.connectStart=null; updateConnectHighlight();
  }
  function addConnection(fromId, toId, fromSide="auto", toSide="auto"){
    const s = currentScheme();
    if (s.connections.some(c=>c.fromId===fromId && c.toId===toId)) { render(); return; }
    s.connections.push({ id: uid(), fromId, toId, fromSide, toSide, type: "one" });
    render();
  }
      function deleteConnection(id){
    const s = currentScheme();
    s.connections = s.connections.filter(c=>c.id!==id);
    state.selectedIds.connection = null;
    renderConnections();
  }

  // ---------- block CRUD ----------
  function showEditorError(stage, error){
    console.error("[Ploskost]", stage, error);
    let box=document.getElementById("ploskostRuntimeError");
    if(!box){
      box=document.createElement("div");
      box.id="ploskostRuntimeError";
      box.style.cssText="position:fixed;z-index:10000;left:12px;right:12px;top:64px;padding:12px 14px;border:1px solid #E56B75;border-radius:8px;background:#24151D;color:#FFE8EB;font:12px/1.5 'Fira Code',monospace;white-space:pre-wrap;overflow-wrap:anywhere;box-shadow:0 8px 28px #0008";
      document.body.appendChild(box);
    }
    const message=error && (error.stack || error.message) || String(error || "Неизвестная ошибка");
    box.textContent="ОШИБКА РЕДАКТОРА · "+stage+"\n"+message;
  }
  window.addEventListener("error", event=>showEditorError("JavaScript",event.error || event.message));
  window.addEventListener("unhandledrejection", event=>showEditorError("Асинхронная операция",event.reason));

  function addBlockAt(pos){
    let stage="получение схемы";
    try{
      const s = currentScheme();
      if(!s) throw new Error("Активная схема не найдена");
      stage="создание модели блока";
      const color = PALETTE[Math.floor(Math.random() * PALETTE.length)];
      const block = { id: uid(), x: pos.x-30, y: pos.y-22, w: 60, h: 30, text: "", color,
        style: Object.assign({}, DEFAULT_BLOCK_STYLE, { background: color }) };
      s.blocks.push(block);
      state.stylePanelOpen = false;
      stage="переключение инструмента";
      state.tool = "select"; document.body.classList.remove("connect-mode"); updateToolButtons(); updateCursor(); updateColorPanelMode();
      state.selectedIds.block = block.id; state.multiSelectedIds=[block.id];
      stage="отрисовка блока";
      render();
      requestAnimationFrame(()=>{
        const el = document.querySelector("#block-"+block.id+" .block-card__text");
        if (el) el.focus();
      });
    }catch(error){
      showEditorError(stage,error);
    }
  }
  function deleteBlock(id){
    const s = currentScheme();
    s.blocks = s.blocks.filter(b=>b.id!==id);
    s.connections = s.connections.filter(c=>c.fromId!==id && c.toId!==id);
    if (state.selectedIds.block === id) { state.selectedIds.block = null; state.multiSelectedIds=(state.multiSelectedIds||[]).filter(item=>item!==id); }
    render();
  }
  function duplicateBlock(id){
    const s = currentScheme();
    const b = s.blocks.find(x=>x.id===id);
    if (!b) return;
    const copy = Object.assign({}, b, { id: uid(), x: b.x+26, y: b.y+26, childSchema: b.childSchema ? normalizeScheme(b.childSchema) : null });
    s.blocks.push(copy);
    state.selectedIds.block = copy.id; state.multiSelectedIds=[copy.id];
    render();
  }
  function deleteSelected(){
    if (state.selectedIds.block) deleteBlock(state.selectedIds.block);
    else if (state.selectedIds.connection) deleteConnection(state.selectedIds.connection);
  }
  function duplicateSelected(){ if (state.selectedIds.block) duplicateBlock(state.selectedIds.block); }

  // ---------- building block DOM ----------
  function buildBlockEl(block){
    const el = document.createElement("div");
    el.className = "block-card" + ((state.multiSelectedIds||[state.selectedIds.block]).includes(block.id) ? " block-card--selected":"") + (state.connectStart===block.id ? " block-card--pending":"");
    el.id = "block-"+block.id;
    el.style.left = block.x+"px"; el.style.top = block.y+"px";
    el.style.background = block.color;

    const handle = document.createElement("div"); handle.className = "block-card__handle";
    const grip = document.createElement("div"); grip.className = "block-card__grip"; handle.appendChild(grip);
    el.appendChild(handle);
    ["top","right","bottom","left"].forEach(side=>{
      const port=document.createElement("button");
      port.type="button"; port.className="block-card__port"; port.dataset.side=side;
      port.title="Начало / конец связи: "+({top:"сверху",right:"справа",bottom:"снизу",left:"слева"}[side]);
      port.addEventListener("pointerdown",ev=>ev.stopPropagation());
      port.addEventListener("click",ev=>{ev.stopPropagation(); if(state.tool==="connect") onPortClick(block,side);});
      el.appendChild(port);
    });

    const text = document.createElement("div");
    text.className = "block-card__text"; text.contentEditable = "true"; text.spellcheck = false;
    text.textContent = block.text || "";
    text.addEventListener("focus", ()=> setSelectedBlock(block.id));
    text.addEventListener("input", ()=>{
      block.text = text.innerText;
      requestAnimationFrame(()=>{const live=document.getElementById("block-"+block.id);if(!live)return;block.w=live.offsetWidth;block.h=live.offsetHeight;renderConnections();positionStylePanel();});
    });
    text.addEventListener("pointerdown", ev=>{
      // Текст всегда остаётся редактируемым, даже если выбран режим перемещения холста.
      // Само поле не запускает панорамирование: для перемещения холста используйте
      // пустое место блока/холста или верхнюю ручку блока.
      ev.stopPropagation();
    });
    el.appendChild(text);

    if(block.childSchema){
      el.classList.add("block-card--container");
      const meta=document.createElement("div");meta.className="block-card__submeta";
      const label=document.createElement("span");label.textContent="РАЗДЕЛ · "+block.childSchema.blocks.length+" БЛОК(ОВ)";
      const enter=document.createElement("button");enter.type="button";enter.textContent="ОТКРЫТЬ ↗";
      enter.addEventListener("pointerdown",ev=>ev.stopPropagation());enter.addEventListener("click",ev=>{ev.stopPropagation();openChildScheme(block.id);});
      meta.appendChild(label);meta.appendChild(enter);el.appendChild(meta);
    }
    const toolbar = document.createElement("div"); toolbar.className = "block-card__toolbar";
    const breakdown=document.createElement("button");breakdown.className="block-card__action";breakdown.title="Разложить текст на вложенные блоки";breakdown.textContent="Разложить";
    breakdown.addEventListener("pointerdown",ev=>ev.stopPropagation());breakdown.addEventListener("click",()=>openTextImporter(block.id));toolbar.appendChild(breakdown);
    if(block.childSchema){const enter=document.createElement("button");enter.className="block-card__action";enter.title="Открыть вложенную схему";enter.textContent="Внутрь ↗";enter.addEventListener("pointerdown",ev=>ev.stopPropagation());enter.addEventListener("click",()=>openChildScheme(block.id));toolbar.appendChild(enter);}
    const dup = document.createElement("button"); dup.className="block-card__action"; dup.title="Дублировать"; dup.textContent="⧉";
    dup.addEventListener("pointerdown", ev=>ev.stopPropagation());
    dup.addEventListener("click", ()=> duplicateBlock(block.id));
    const del = document.createElement("button"); del.className="block-card__action"; del.title="Удалить"; del.textContent="✕";
    del.addEventListener("pointerdown", ev=>ev.stopPropagation());
    del.addEventListener("click", ()=> deleteBlock(block.id));
    const colors = document.createElement("div"); colors.className="block-card__palette";
    PALETTE.forEach(c=>{
      const sw = document.createElement("button"); sw.className="block-card__swatch"; sw.style.background=c;
      sw.addEventListener("pointerdown", ev=>ev.stopPropagation());
      sw.addEventListener("click", ()=>{ block.color=c; blockStyle(block).background=c; applyBlockStyleToElement(block, el); syncStylePanel(); });
      colors.appendChild(sw);
    });
    toolbar.appendChild(dup); toolbar.appendChild(del); toolbar.appendChild(colors);
    el.appendChild(toolbar);
    applyBlockStyleToElement(block, el);

    handle.addEventListener("pointerdown", ev=>{
      ev.stopPropagation();
      if(state.tool==="pan"){startPan(ev);return;}
      if(state.tool==="select"){startBlockDrag(ev,block);return;}
    });
    el.addEventListener("click", ev=>{
      if (state.tool==="connect") { ev.stopPropagation(); onBlockClickForConnect(block); }
    });
    el.addEventListener("pointerdown", ev=>{
      if(state.tool==="pan"){ev.stopPropagation();startPan(ev);return;}
      ev.stopPropagation();
      if(state.tool==="connect")return;
      if(state.tool==="select"){
        if(ev.ctrlKey||ev.metaKey||ev.shiftKey)toggleSelectedBlock(block.id);
        else if(!(state.multiSelectedIds||[]).includes(block.id))setSelectedBlock(block.id);
        setSelectedConnection(null);
      }
    });

    return el;
  }

  // ---------- rendering ----------
  function renderBlocks(){
    blocksLayer.innerHTML = "";
    currentScheme().blocks.forEach(b=>{const el=buildBlockEl(b);blocksLayer.appendChild(el);b.w=el.offsetWidth;b.h=el.offsetHeight;});
  }
  function renderConnections(){
    connGroup.innerHTML = "";
    const s = currentScheme();
    s.connections.forEach((c, connectionIndex)=>{
      const a = s.blocks.find(b=>b.id===c.fromId), b = s.blocks.find(x=>x.id===c.toId);
      if (!a || !b) return;
      const {p1,p2,c1,c2} = connectionGeometry(a,b,c);
      const selected = state.selectedIds.connection === c.id;
      const selectedBlocks=new Set(state.multiSelectedIds|| (state.selectedIds.block?[state.selectedIds.block]:[]));
      const related=selectedBlocks.has(c.fromId)||selectedBlocks.has(c.toId);
      const g = document.createElementNS(SVGNS, "g"); g.setAttribute("class","connection"+(selected?" connection--selected":"")+(related?" connection--related":""));

      const d=`M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
      const hit = document.createElementNS(SVGNS, "path"); hit.setAttribute("class","connection__hit-area");
      hit.setAttribute("d",d); hit.setAttribute("fill","none"); hit.setAttribute("stroke","transparent"); hit.setAttribute("stroke-width","18");
      hit.style.pointerEvents = state.tool==="select" ? "stroke" : "none";
      hit.style.cursor = "pointer";
      hit.addEventListener("pointerdown", ev=>{ ev.stopPropagation(); if (state.tool==="select"){ setSelectedBlock(null); setSelectedConnection(c.id); } });

      const line = document.createElementNS(SVGNS, "path"); line.setAttribute("class","connection__path");
      line.setAttribute("d",d); line.setAttribute("fill","none");
      line.setAttribute("stroke", selected ? "var(--accent)" : related ? "#55D6C2" : "var(--arrow)");
      line.setAttribute("stroke-width", selected ? "2.4" : related ? "3" : "1.8");
      line.setAttribute("marker-end", "url(#arrow-end)");
      line.style.pointerEvents = "none";
      if (c.type === "two") line.setAttribute("marker-start", "url(#arrow-start)");

      g.appendChild(hit); g.appendChild(line);
      connGroup.appendChild(g);
    });
    renderConnectionActionBar();
  }
  function renderStrokes(){
    strokesGroup.innerHTML = "";
    strokesGroup.style.pointerEvents = state.tool==="eraser" ? "auto" : "none";
    currentScheme().strokes.forEach(st=>{
      const poly = document.createElementNS(SVGNS, "polyline");
      poly.setAttribute("class","freehand-stroke");
      poly.setAttribute("points", st.points.map(p=>p.x+","+p.y).join(" "));
      poly.setAttribute("fill","none"); poly.setAttribute("stroke", st.color); poly.setAttribute("stroke-width", st.width);
      poly.setAttribute("stroke-linecap","round"); poly.setAttribute("stroke-linejoin","round");
      poly.style.pointerEvents = "stroke";
      poly.style.cursor = state.tool==="eraser" ? "crosshair" : "default";
      poly.addEventListener("pointerdown", ev=>{ if (state.tool==="eraser"){ ev.stopPropagation(); eraseStroke(st.id); } });
      strokesGroup.appendChild(poly);
    });
  }
  function renderConnectionActionBar(){
    const id = state.selectedIds.connection;
    if (!id){ connActionBar.classList.add("connection-actions--hidden"); return; }
    const c = currentScheme().connections.find(x=>x.id===id);
    if (!c){ connActionBar.classList.add("connection-actions--hidden"); return; }
    connActionBar.classList.remove("connection-actions--hidden");
    document.getElementById("connOne").classList.toggle("connection-actions__button--active", c.type==="one");
    document.getElementById("connTwo").classList.toggle("connection-actions__button--active", c.type==="two");
  }
  function renderBreadcrumb(){
    const bar=document.getElementById("breadcrumbBar");bar.innerHTML="";
    const root=rootScheme();if(!root)return;
    const add=(label,depth,active)=>{
      if(bar.childElementCount){const sep=document.createElement("span");sep.className="breadcrumb__separator";sep.textContent="›";bar.appendChild(sep);}
      const btn=document.createElement("button");btn.type="button";btn.className="breadcrumb__item"+(active?" breadcrumb__item--current":"");btn.textContent=label;
      if(!active)btn.addEventListener("click",()=>navigateToLevel(depth));bar.appendChild(btn);
    };
    add(root.name,0,state.navPath.length===0);
    let scheme=root;
    state.navPath.forEach((id,index)=>{const block=scheme.blocks.find(b=>b.id===id);if(!block||!block.childSchema)return;add(block.text||"Раздел",index+1,index===state.navPath.length-1);scheme=block.childSchema;});
  }
  function navigateToLevel(depth){state.navPath=state.navPath.slice(0,depth);state.selectedIds={block:null,connection:null};state.connectStart=null;render();fitToContent();}
  function openChildScheme(blockId){
    const parent=currentScheme();const block=parent&&parent.blocks.find(b=>b.id===blockId);if(!block)return;
    if(!block.childSchema)block.childSchema=makeScheme((block.text||"Раздел")+" — содержимое");
    state.navPath.push(blockId);state.selectedIds={block:null,connection:null};state.connectStart=null;render();fitToContent();
  }

  function renderTabs(){
    tabsEl.innerHTML = "";
    state.schemes.forEach(s=>{
      const tab = document.createElement("div");
      tab.className = "scheme-tabs__item" + (s.id===state.currentSchemeId ? " scheme-tabs__item--active":"");
      const nameSpan = document.createElement("span"); nameSpan.className="scheme-tabs__name"; nameSpan.textContent = s.name;
      nameSpan.addEventListener("click", ()=> switchScheme(s.id));
      nameSpan.addEventListener("dblclick", ()=> renameScheme(s.id));
      const renameBtn = document.createElement("button"); renameBtn.className="scheme-tabs__action scheme-tabs__action--rename"; renameBtn.textContent="✎"; renameBtn.title="Переименовать схему"; renameBtn.setAttribute("aria-label","Переименовать схему");
      renameBtn.addEventListener("click", ev=>{ ev.stopPropagation(); renameScheme(s.id); });
      const closeBtn = document.createElement("button"); closeBtn.className="scheme-tabs__action scheme-tabs__action--close"; closeBtn.textContent="×"; closeBtn.title="Удалить схему";
      closeBtn.addEventListener("click", ev=>{ ev.stopPropagation(); deleteScheme(s.id); });
      tab.appendChild(nameSpan); tab.appendChild(renameBtn); tab.appendChild(closeBtn);
      tabsEl.appendChild(tab);
    });
    const addBtn = document.createElement("button"); addBtn.className="scheme-tabs__add"; addBtn.textContent="+"; addBtn.title="Новая схема";
    addBtn.addEventListener("click", addScheme);
    tabsEl.appendChild(addBtn);
  }
  function renderColorRow(){
    colorRow.innerHTML = "";
    const list = state.tool === "draw" ? PEN_COLORS : PALETTE;
    const active = state.tool === "draw" ? state.penColor : state.blockColor;
    list.forEach(c=>{
      const sw = document.createElement("button"); sw.className="toolbar__swatch"+(c===active?" toolbar__swatch--active":""); sw.style.background=c;
      sw.addEventListener("click", ()=> onSwatchClick(c));
      colorRow.appendChild(sw);
    });
  }
  function renderWidthRow(){
    widthRow.innerHTML = "";
    [2,4,8].forEach(w=>{
      const btn = document.createElement("button"); btn.className="toolbar__width-button"+(state.penWidth===w?" toolbar__width-button--active":"");
      const i = document.createElement("i"); i.style.width=(w+2)+"px"; i.style.height=(w+2)+"px"; btn.appendChild(i);
      btn.addEventListener("click", ()=>{ state.penWidth=w; renderWidthRow(); });
      widthRow.appendChild(btn);
    });
  }
  function updateColorPanelMode(){
    colorLabel.textContent = state.tool==="draw" ? "Цвет пера" : "Цвет блока";
    widthRow.classList.toggle("toolbar__widths--hidden", state.tool!=="draw");
    renderColorRow();
  }
  function onSwatchClick(c){
    if (state.tool==="draw"){ state.penColor=c; renderColorRow(); return; }
    if (state.selectedIds.block){
      const b = currentScheme().blocks.find(x=>x.id===state.selectedIds.block);
      if (b){ b.color=c; blockStyle(b).background=c; const el=document.getElementById("block-"+b.id); if (el) applyBlockStyleToElement(b, el); syncStylePanel(); }
    }
    state.blockColor = c;
    renderColorRow();
  }
  function updateToolButtons(){
    document.querySelectorAll(".toolbar__button[data-tool]").forEach(b=> b.classList.toggle("toolbar__button--active", b.dataset.tool===state.tool));
  }
  function updateCursor(){
    document.body.dataset.tool=state.tool;
    const cursor=state.tool==="pan" ? "grab" : state.tool==="draw" ? "crosshair" : state.tool==="add" ? "copy" : state.tool==="eraser" ? "cell" : state.tool==="connect" ? "crosshair" : "default";
    viewport.style.cursor=cursor;
  }
  function updateEmptyHint(){
    emptyHint.classList.toggle("empty-state--hidden", currentScheme().blocks.length>0);
  }

  function render(){
    renderTabs();
    renderBreadcrumb();
    renderBlocks();
    renderConnections();
    renderStrokes();
    updateToolButtons();
    updateEmptyHint();
    updateReadout();
    syncStylePanel();
    scheduleWorkspaceSave();
  }

  // ---------- tools ----------
  function setTool(tool){
    state.tool = tool;
    document.body.classList.toggle("connect-mode", tool==="connect");
    document.getElementById("connectHint").classList.toggle("connection-hint--hidden", tool!=="connect");
    state.connectStart = null; updateConnectHighlight();
    updateToolButtons(); updateCursor(); updateColorPanelMode();
    renderConnections(); // toggle pointer-events on hit paths
    renderStrokes();
  }

  // ---------- schemes ----------
  function addScheme(){
    const s = makeScheme("Схема " + (state.schemes.length+1));
    state.schemes.push(s); state.currentSchemeId = s.id; state.navPath=[];
    state.selectedIds = { block:null, connection:null }; state.multiSelectedIds=[]; state.connectStart=null;
    render();
  }
  function switchScheme(id){
    if (id===state.currentSchemeId) return;
    state.currentSchemeId = id; state.navPath=[];
    state.selectedIds = { block:null, connection:null }; state.multiSelectedIds=[]; state.connectStart=null;
    render();
  }
  function deleteScheme(id){
    if (state.schemes.length===1){ alert("Нужна хотя бы одна схема."); return; }
    if (!confirm("Удалить схему целиком? Это действие необратимо.")) return;
    state.schemes = state.schemes.filter(s=>s.id!==id);
    if (state.currentSchemeId===id) state.currentSchemeId = state.schemes[0].id;
    state.navPath=[];
    state.selectedIds = { block:null, connection:null }; state.multiSelectedIds=[]; state.connectStart=null;
    render();
  }
  function renameScheme(id){
    const s = state.schemes.find(x=>x.id===id);
    const name = prompt("Новое имя схемы", s.name);
    if (name && name.trim()){ s.name = name.trim(); render(); }
  }



  // ---------- synchronized text projection ----------
        const parseStructuredText = createStructuredTextParser({
    createScheme: makeScheme,
    createId: uid,
    decodeMeta: decodeTextMeta,
    palette: PALETTE,
    defaultBlockStyle: DEFAULT_BLOCK_STYLE
  });
  const mergeStructuredScheme = createSchemeMerger({
    defaultBlockStyle: DEFAULT_BLOCK_STYLE,
    palette: PALETTE
  });
  function openStructuredTextEditor(){
    const scheme=currentScheme();if(!scheme)return;
    state.textEditMode=true;state.textEditScheme=scheme;state.textImportTargetId=null;resetStructuredDiff();
    importNameEl.value=scheme.name||"Схема";importNameEl.style.display="none";
    importTextEl.value=serializeSchemeText(scheme);
    document.getElementById("importDialogTitle").textContent="ТЕКСТОВОЕ ПРЕДСТАВЛЕНИЕ СХЕМЫ";
    document.querySelector(".text-import__dialog .text-import__subtitle").textContent="Редактируй структуру в тексте. Служебные HTML-комментарии-якоря сохраняют ID заметок; ID контейнеров остаются в метках структуры.";
    document.getElementById("btnInsertOpenTag").style.display="none";
    document.getElementById("btnInsertCloseTag").style.display="none";
    document.getElementById("btnInsertExample").style.display="none";
    document.getElementById("btnApplyText").textContent="ПРИМЕНИТЬ ИЗМЕНЕНИЯ";
    document.querySelector(".text-import__help").innerHTML="Не удаляй комментарии <code>&lt;!--ploskost:block id=...--&gt;</code>: они привязывают обычные абзацы к заметкам. Контейнеры используют <code>kind=container</code>, заметки — <code>kind=note</code>. Связи представлены строками <code>[[СВЯЗЬ:...]]</code>. Изменения применяются только после проверки.";
    textImportOverlay.classList.remove("text-import--hidden");updateStructuredTextStatus();setTimeout(()=>importTextEl.focus(),0);
  }
  function updateStructuredTextStatus(){
    resetStructuredDiff();
    const parsed=parseStructuredText(importTextEl.value);importStatusEl.className=parsed.errors.length?"error":"good";
    importStatusEl.textContent=parsed.errors.length?"Ошибки: "+parsed.errors.join(" "):"Проверка пройдена: "+parsed.stats.n+" блок(ов), уровней: "+parsed.stats.d+". Сначала будет показан список изменений.";
  }

        function renderStructuredDiff(changes){
    const panel=document.getElementById("textDiffPanel");
    if(!changes.length){panel.innerHTML='<div class="text-import__diff-empty">Структурных изменений нет. Схема останется без изменений.</div>';panel.classList.add("text-import__diff--visible");return;}
    const counts={add:0,remove:0,change:0,move:0},names={add:"Добавлено",remove:"Удалено",change:"Изменено",move:"Перемещено"};
    changes.forEach(c=>counts[c.type]++);
    panel.innerHTML='<div class="text-import__diff-summary">'+Object.keys(counts).filter(k=>counts[k]).map(k=>'<span class="text-import__diff-count">'+names[k]+': '+counts[k]+'</span>').join("")+'</div>'+
      '<div class="text-import__diff-select-actions"><button type="button" id="diffSelectAll">Выбрать всё</button><button type="button" id="diffSelectNone">Снять выбор</button><span id="diffSelectedCount"></span></div>'+
      changes.map((c,i)=>'<label class="text-import__diff-item text-import__diff-item--'+c.type+'"><input class="text-import__diff-choice" type="checkbox" data-diff-key="'+escapeDiffHtml(c.key)+'" checked><span><b>'+names[c.type]+': '+escapeDiffHtml(c.label)+'</b><span class="text-import__diff-detail">'+escapeDiffHtml(c.detail)+'</span></span></label>').join("");
    panel.classList.add("text-import__diff--visible");
    const update=()=>{const boxes=[...panel.querySelectorAll(".text-import__diff-choice")],n=boxes.filter(x=>x.checked).length;document.getElementById("diffSelectedCount").textContent="Выбрано: "+n+" / "+boxes.length;};
    panel.querySelectorAll(".text-import__diff-choice").forEach(x=>x.addEventListener("change",update));
    document.getElementById("diffSelectAll").addEventListener("click",()=>{panel.querySelectorAll(".text-import__diff-choice").forEach(x=>x.checked=true);update();});
    document.getElementById("diffSelectNone").addEventListener("click",()=>{panel.querySelectorAll(".text-import__diff-choice").forEach(x=>x.checked=false);update();});
    update();
  }
  function selectedDiffKeys(){
    return new Set([...document.querySelectorAll(".text-import__diff .text-import__diff-choice:checked")].map(x=>x.dataset.diffKey));
  }
  function applySelectedSchemeChanges(target,incoming,selected,originalMap){
    const isRoot=!originalMap;
    if(!originalMap){originalMap=new Map();(function collect(s){(s.blocks||[]).forEach(b=>{originalMap.set(b.id,b);if(b.childSchema)collect(b.childSchema);});})(target);}
    const oldById=new Map((target.blocks||[]).map(b=>[b.id,b]));
    const incomingById=new Map((incoming.blocks||[]).map(b=>[b.id,b]));
    const result=[];
    (incoming.blocks||[]).forEach((fresh,index)=>{
      const old=oldById.get(fresh.id),globalOld=originalMap.get(fresh.id);
      if(!old){
        if(selected.has("add:"+fresh.id)||selected.has("move:"+fresh.id)){
          const moved=JSON.parse(JSON.stringify(fresh));
          if(globalOld&&selected.has("move:"+fresh.id)){
            moved.x=globalOld.x;moved.y=globalOld.y;moved.w=globalOld.w;moved.h=globalOld.h;
            moved.color=globalOld.color;moved.style=JSON.parse(JSON.stringify(globalOld.style||moved.style||{}));
            if(!selected.has("change:"+fresh.id)){moved.text=globalOld.text;moved.kind=globalOld.kind;}
            if(fresh.childSchema&&globalOld.childSchema)moved.childSchema=applySelectedSchemeChanges(globalOld.childSchema,fresh.childSchema,selected,originalMap);
            else if(!selected.has("change:"+fresh.id)&&globalOld.childSchema)moved.childSchema=JSON.parse(JSON.stringify(globalOld.childSchema));
          }
          result.push(moved);
        }
        return;
      }
      if(selected.has("remove:"+fresh.id))return;
      const merged=JSON.parse(JSON.stringify(old));
      if(selected.has("move:"+fresh.id))merged._diffRequestedIndex=index;
      if(selected.has("change:"+fresh.id)){
        merged.text=fresh.text;merged.kind=fresh.kind;
        if(fresh.childSchema&&!old.childSchema)merged.childSchema=JSON.parse(JSON.stringify(fresh.childSchema));
        else if(!fresh.childSchema&&old.childSchema)delete merged.childSchema;
        else if(fresh.childSchema&&old.childSchema)merged.childSchema=applySelectedSchemeChanges(old.childSchema,fresh.childSchema,selected,originalMap);
      }else if(fresh.childSchema&&old.childSchema){
        merged.childSchema=applySelectedSchemeChanges(old.childSchema,fresh.childSchema,selected,originalMap);
      }else if(!fresh.childSchema&&old.childSchema){
        merged.childSchema=applySelectedSchemeChanges(old.childSchema,{blocks:[],connections:[]},selected,originalMap);
      }
      result.push(merged);
    });
    (target.blocks||[]).forEach(old=>{
      if(!incomingById.has(old.id)&&!selected.has("remove:"+old.id)&&!selected.has("move:"+old.id))result.push(JSON.parse(JSON.stringify(old)));
    });
    const moved=result.filter(b=>b._diffRequestedIndex!==undefined).sort((a,b)=>a._diffRequestedIndex-b._diffRequestedIndex);
    moved.forEach(b=>{const at=result.indexOf(b);result.splice(at,1);result.splice(Math.min(b._diffRequestedIndex,result.length),0,b);delete b._diffRequestedIndex;});
    target.blocks=result;
    const oldConnections=target.connections||[],incomingConnections=incoming.connections||[];
    const oldConnMap=new Map(oldConnections.map(c=>[c.id,c])),newConnMap=new Map(incomingConnections.map(c=>[c.id,c]));
    const connections=[];
    incomingConnections.forEach(c=>{
      const old=oldConnMap.get(c.id);
      if(!old){if(selected.has("conn-add:"+c.id))connections.push(JSON.parse(JSON.stringify(c)));}
      else if(selected.has("conn-change:"+c.id))connections.push(JSON.parse(JSON.stringify(c)));
      else connections.push(JSON.parse(JSON.stringify(old)));
    });
    oldConnections.forEach(c=>{if(!newConnMap.has(c.id)&&!selected.has("conn-remove:"+c.id))connections.push(JSON.parse(JSON.stringify(c)));});
    const validBlockIds=new Set(result.map(b=>b.id));
    target.connections=connections.filter(c=>validBlockIds.has(c.fromId)&&validBlockIds.has(c.toId));
    if(isRoot&&selected.has("root-name"))target.name=incoming.name||target.name;
    return target;
  }
  function resetStructuredDiff(){
    state.textDiffArmed=false;state.textDiffSource=null;
    const panel=document.getElementById("textDiffPanel");if(panel){panel.classList.remove("text-import__diff--visible");panel.innerHTML="";}
    const button=document.getElementById("btnApplyText");if(button&&state.textEditMode)button.textContent="ПРОВЕРИТЬ ИЗМЕНЕНИЯ";
  }
  function applyStructuredText(){
    const source=importTextEl.value,parsed=parseStructuredText(source);
    if(parsed.errors.length){updateStructuredTextStatus();return;}
    if(!state.textEditScheme)return;
    const target=state.textEditScheme,changes=buildStructuredDiff(target,parsed.scheme);
    if(!changes.length){importStatusEl.className="text-import__status text-import__status--good";importStatusEl.textContent="Изменений нет. Схема не изменена.";renderStructuredDiff([]);return;}
    if(!state.textDiffArmed||state.textDiffSource!==source){
      state.textDiffArmed=true;state.textDiffSource=source;renderStructuredDiff(changes);
      importStatusEl.className="text-import__status text-import__status--good";importStatusEl.textContent="Проверь список изменений. Повторное нажатие применит их к схеме.";
      document.getElementById("btnApplyText").textContent="ПОДТВЕРДИТЬ ПРИМЕНЕНИЕ";return;
    }
    const selected=selectedDiffKeys();
    if(!selected.size){importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent="Ничего не выбрано. Отметь хотя бы одно изменение или отмени применение.";return;}
    applySelectedSchemeChanges(target,parsed.scheme,selected);
    state.textEditMode=false;state.textEditScheme=null;resetStructuredDiff();
    closeTextImporter();render();fitToContent();
  }

  // ---------- text import / hierarchy ----------
  const textImportOverlay=document.getElementById("textImportOverlay");
  const importTextEl=document.getElementById("importText");
  const importNameEl=document.getElementById("importName");
  const importStatusEl=document.getElementById("importStatus");

  const { parseMarkedText, parseJSONImport } = createImportParsers({
    createScheme: makeScheme,
    createId: uid,
    clamp,
    palette: PALETTE,
    defaultBlockStyle: DEFAULT_BLOCK_STYLE
  });
    function updateImportStatus(){
    const parsed=parseMarkedText(importTextEl.value,importNameEl.value);importStatusEl.className="";
    if(parsed.errors.length){importStatusEl.classList.add("text-import__status--error");importStatusEl.textContent="Проверь разметку: "+parsed.errors.join(" ");}
    else{importStatusEl.classList.add("text-import__status--good");importStatusEl.textContent="Готово к сборке: "+parsed.stats.count+" блок(ов), уровней вложенности: "+parsed.stats.depth+".";}
  }
      function updateJSONAppendPlacementVisibility(){
    const enabled=state.jsonImportMode&&!document.getElementById("jsonAppendToCurrent").checked;
    document.getElementById("jsonPlacementOption").classList.toggle("text-import__json-placement--hidden",!enabled);
  }
  function updateJSONImportStatus(){
    try{
      const imported=parseJSONImport(importTextEl.value);
      const count=imported.reduce((n,s)=>n+(s.blocks||[]).length,0);
      if(state.jsonImportMode&&!document.getElementById("jsonAppendToCurrent")?.checked){
        const conflicts=findAppendConflicts(currentScheme(),imported);
        const placement="после сборки откроется предпросмотр, место вставки выберешь на плоскости";
        importStatusEl.className=conflicts.length?"error":"good";
        importStatusEl.textContent=conflicts.length
          ?"Внутри JSON есть повторяющиеся ID или ссылки на отсутствующие блоки: "+conflicts.slice(0,8).join("; ")+(conflicts.length>8?"; и ещё "+(conflicts.length-8):"")
          :"JSON готов к добавлению. Совпадающие с открытым проектом ID будут автоматически заменены; остальные сохранятся. Размещение: "+placement+". Схем — "+imported.length+", блоков — "+count+".";
      }else{
        importStatusEl.className="text-import__status text-import__status--good";
        importStatusEl.textContent="JSON корректен: схем — "+imported.length+", блоков верхнего уровня — "+count+". Можно собирать.";
      }
    }catch(err){
      importStatusEl.className="text-import__status text-import__status--error";
      importStatusEl.textContent=err instanceof SyntaxError?"JSON пока некорректен: проверь скобки, кавычки и запятые.":err.message;
    }
  }
  function parseHTMLImport(source){
    const doc=new DOMParser().parseFromString(String(source||""),"text/html");
    if(!doc.body||!doc.body.textContent.trim()&&!doc.querySelector("#schemeText,.text-layer")) throw new Error("HTML пустой или не содержит читаемого содержимого.");
    // HTML, созданный самой Плоскостью, содержит полный структурный текстовый слой.
    const textLayer=doc.querySelector("#schemeText,.text-layer,textarea[data-ploskost-text]");
    if(textLayer){
      const sourceText=textLayer.value||textLayer.textContent||"";
      const parsed=parseStructuredText(sourceText);
      if(parsed.errors.length)throw new Error("Не удалось разобрать текстовый слой HTML: "+parsed.errors.join(" "));
      if(!parsed.stats.n)throw new Error("В текстовом слое HTML нет блоков.");
      return [parsed.scheme];
    }
    // Для произвольного HTML используем заголовки как уровни, а абзацы и списки — как заметки.
    const root=makeScheme((doc.title||doc.querySelector("h1")?.textContent||"Схема из HTML").trim());
    const stack=[{level:0,scheme:root}];
    const ignored=new Set(["SCRIPT","STYLE","NOSCRIPT","SVG","NAV","BUTTON","INPUT","TEXTAREA","SELECT","OPTION","FOOTER","HEADER"]);
    const addNote=(parent,text)=>{
      const value=String(text||"").replace(/\\s+/g," ").trim();if(!value)return;
      const i=parent.blocks.length,color=PALETTE[i%PALETTE.length],x=70+(i%2)*350,y=70+Math.floor(i/2)*210;
      parent.blocks.push({id:uid(),x,y,w:290,h:Math.max(90,Math.min(260,90+Math.ceil(value.length/48)*20)),text:value,color,kind:"note",style:Object.assign({},DEFAULT_BLOCK_STYLE,{background:color})});
    };
    const walk=node=>{
      if(node.nodeType!==1||ignored.has(node.tagName))return;
      const tag=node.tagName.toLowerCase(),heading=/^h([1-6])$/.exec(tag);
      if(heading){
        const level=Number(heading[1]),label=node.textContent.trim();
        if(label){
          while(stack.length>1&&stack[stack.length-1].level>=level)stack.pop();
          const parent=stack[stack.length-1].scheme,i=parent.blocks.length,color=PALETTE[i%PALETTE.length];
          const child=makeScheme(label);
          parent.blocks.push({id:uid(),x:70+(i%2)*350,y:70+Math.floor(i/2)*210,w:290,h:126,text:label,color,kind:"container",style:Object.assign({},DEFAULT_BLOCK_STYLE,{background:color}),childSchema:child});
          stack.push({level,scheme:child});
        }
        return;
      }
      if(["p","li","blockquote","pre","figcaption","dt","dd"].includes(tag)){
        addNote(stack[stack.length-1].scheme,node.innerText||node.textContent);return;
      }
      if(tag==="tr"){
        addNote(stack[stack.length-1].scheme,Array.from(node.children).map(c=>c.textContent.trim()).filter(Boolean).join(" · "));return;
      }
      const meaningfulChildren=Array.from(node.children).filter(c=>!ignored.has(c.tagName));
      if(!meaningfulChildren.length){addNote(stack[stack.length-1].scheme,node.innerText||node.textContent);return;}
      meaningfulChildren.forEach(walk);
    };
    Array.from(doc.body.children).filter(el=>!["SCRIPT","STYLE","NAV","HEADER","FOOTER"].includes(el.tagName)).forEach(walk);
    if(!root.blocks.length) addNote(root,doc.body.innerText||doc.body.textContent);
    if(!root.blocks.length)throw new Error("В HTML не нашлось заголовков, абзацев или другого текста для блоков.");
    return [root];
  }
  function updateHTMLImportStatus(){
    try{
      const imported=parseHTMLImport(importTextEl.value);
      const count=imported.reduce((n,scheme)=>n+(scheme.blocks||[]).length,0);
      importStatusEl.className="text-import__status text-import__status--good";
      importStatusEl.textContent="HTML распознан: схем — "+imported.length+", блоков верхнего уровня — "+count+". Можно собирать.";
    }catch(err){
      importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent=err.message;
    }
  }
  function openHTMLImporter(){
    openTextImporter(null);
    state.jsonImportMode=false;state.htmlImportMode=true;state.textEditMode=false;state.textImportTargetId=null;
    document.getElementById("importModeText").classList.remove("text-import__mode-tab--active");document.getElementById("importModeJSON").classList.remove("text-import__mode-tab--active");document.getElementById("importModeHTML").classList.add("text-import__mode-tab--active");
    document.getElementById("importModeText").setAttribute("aria-selected","false");document.getElementById("importModeJSON").setAttribute("aria-selected","false");document.getElementById("importModeHTML").setAttribute("aria-selected","true");
    importNameEl.style.display="none";importTextEl.value="";
    document.getElementById("importDialogTitle").textContent="HTML → СХЕМА";
    document.querySelector(".text-import__dialog .text-import__subtitle").textContent="Вставь HTML-код сохранённой схемы или обычной HTML-страницы.";
    document.querySelector(".text-import__help").innerHTML="HTML из Плоскости восстановит блоки, вложенность, связи, текст и оформление из текстового слоя. Для обычной HTML-страницы заголовки станут разделами, абзацы и пункты списков — заметками. Вставляй именно исходный HTML-код.";
    ["btnInsertOpenTag","btnInsertCloseTag","btnInsertExample"].forEach(id=>document.getElementById(id).style.display="none");
    document.getElementById("btnApplyText").textContent="СОБРАТЬ СХЕМУ";
    textImportOverlay.classList.remove("text-import--hidden");importStatusEl.className="text-import__status";importStatusEl.textContent="Вставь HTML-код в поле выше.";
    setTimeout(()=>importTextEl.focus(),0);
  }
  function openJSONImporter(){
    openTextImporter(null);
    document.getElementById("jsonAppendOption").classList.remove("text-import__json-append--hidden");
    document.getElementById("jsonAppendToCurrent").checked=false;
    state.jsonImportMode=true;state.htmlImportMode=false;state.textEditMode=false;state.textImportTargetId=null;
    updateJSONAppendPlacementVisibility();
    document.getElementById("importModeText").classList.remove("text-import__mode-tab--active");document.getElementById("importModeJSON").classList.add("text-import__mode-tab--active");document.getElementById("importModeHTML").classList.remove("text-import__mode-tab--active");document.getElementById("importModeText").setAttribute("aria-selected","false");document.getElementById("importModeJSON").setAttribute("aria-selected","true");document.getElementById("importModeHTML").setAttribute("aria-selected","false");
    importNameEl.style.display="none";importTextEl.value="";
    document.getElementById("importDialogTitle").textContent="JSON → СХЕМА";
    document.querySelector(".text-import__dialog .text-import__subtitle").textContent="Вставь JSON-код прямо сюда. Плоскость проверит формат и создаст схему без отдельного файла и компилятора.";
    document.querySelector(".text-import__help").innerHTML="Можно вставить JSON из Плоскости — сохранятся блоки, связи, вложенность и оформление. Обычный JSON-объект или массив тоже подойдёт: его поля и элементы превратятся во вложенные блоки.";
    ["btnInsertOpenTag","btnInsertCloseTag","btnInsertExample"].forEach(id=>document.getElementById(id).style.display="none");
    document.getElementById("btnApplyText").textContent="СОБРАТЬ СХЕМУ";
    textImportOverlay.classList.remove("text-import--hidden");
    importStatusEl.className="";importStatusEl.textContent="Вставь JSON-код в поле выше.";
    setTimeout(()=>importTextEl.focus(),0);
  }
  function openTextImporter(targetBlockId){
    document.getElementById("jsonAppendOption").classList.add("text-import__json-append--hidden");
    document.getElementById("jsonPlacementOption").classList.add("text-import__json-placement--hidden");
    document.getElementById("jsonAppendToCurrent").checked=false;
    resetStructuredDiff();state.textEditMode=false;state.textEditScheme=null;state.jsonImportMode=false;state.htmlImportMode=false;
    document.getElementById("importModeText").classList.add("text-import__mode-tab--active");document.getElementById("importModeJSON").classList.remove("text-import__mode-tab--active");document.getElementById("importModeHTML").classList.remove("text-import__mode-tab--active");document.getElementById("importModeText").setAttribute("aria-selected","true");document.getElementById("importModeJSON").setAttribute("aria-selected","false");document.getElementById("importModeHTML").setAttribute("aria-selected","false");
    document.querySelector(".text-import__help").innerHTML="Формат: <code>[[БЛОК:Название]]</code> начинает новый блок-раздел, <code>[[/БЛОК]]</code> закрывает его. Текст между метками становится заметками. Пустые строки разделяют заметки. Вложенные метки создают вложенные уровни.";
    state.textImportTargetId=targetBlockId||null;
    const target=targetBlockId?currentScheme().blocks.find(b=>b.id===targetBlockId):null;
    importNameEl.value=target?(target.text||"Раздел"):"Схема из текста";
    importTextEl.value=target?(target.text||""):"";
    document.getElementById("importDialogTitle").textContent=target?"РАЗЛОЖИТЬ БЛОК НА ЧАСТИ":"ТЕКСТОВЫЙ РАЗБОР";
    document.getElementById("btnApplyText").textContent=target?"СОЗДАТЬ ВЛОЖЕННЫЙ УРОВЕНЬ":"СОБРАТЬ СХЕМУ";
    textImportOverlay.classList.remove("text-import--hidden");updateImportStatus();setTimeout(()=>importTextEl.focus(),0);
  }
  function closeTextImporter(){document.getElementById("jsonAppendOption").classList.add("text-import__json-append--hidden");document.getElementById("jsonPlacementOption").classList.add("text-import__json-placement--hidden");document.getElementById("jsonAppendToCurrent").checked=false;resetStructuredDiff();textImportOverlay.classList.add("text-import--hidden");state.textImportTargetId=null;state.textEditMode=false;state.textEditScheme=null;state.jsonImportMode=false;state.htmlImportMode=false;document.getElementById("btnInsertOpenTag").style.display="";document.getElementById("btnInsertCloseTag").style.display="";document.getElementById("btnInsertExample").style.display="";document.querySelector(".text-import__dialog .text-import__subtitle").textContent="Вставь текст, отметь границы смысловых блоков и собери из них вложенную схему.";importNameEl.style.display="";window.dispatchEvent(new Event("ploskost:text-import-closed"));}
  function insertAtCursor(value){const a=importTextEl.selectionStart,b=importTextEl.selectionEnd;importTextEl.setRangeText(value,a,b,"end");importTextEl.focus();updateImportStatus();}
  function collectSchemeIds(scheme,includeSchemeId=true,result={blocks:new Set(),connections:new Set(),schemes:new Set(),strokes:new Set()}){
    if(!scheme||typeof scheme!=="object")return result;
    if(includeSchemeId&&scheme.id)result.schemes.add(String(scheme.id));
    (scheme.blocks||[]).forEach(block=>{
      if(block.id)result.blocks.add(String(block.id));
      if(block.childSchema)collectSchemeIds(block.childSchema,true,result);
    });
    (scheme.connections||[]).forEach(connection=>{if(connection.id)result.connections.add(String(connection.id));});
    (scheme.strokes||[]).forEach(stroke=>{if(stroke.id)result.strokes.add(String(stroke.id));});
    return result;
  }
  function findAppendConflicts(target,incomingRaw){
    const incoming={blocks:new Set(),connections:new Set(),schemes:new Set(),strokes:new Set()};
    const conflicts=[];
    const visit=(scheme,isRoot=true)=>{
      if(!scheme||typeof scheme!=="object")return;
      if(!isRoot&&scheme.id){
        const id=String(scheme.id);
        if(incoming.schemes.has(id))conflicts.push("повторный ID вложенной схемы "+id);
        incoming.schemes.add(id);
      }
      (scheme.blocks||[]).forEach(block=>{
        if(block.id){
          const id=String(block.id);
          if(incoming.blocks.has(id))conflicts.push("повторный ID блока внутри фрагмента "+id);
          incoming.blocks.add(id);
        }
        if(block.childSchema)visit(block.childSchema,false);
      });
      (scheme.connections||[]).forEach(connection=>{
        if(connection.id){
          const id=String(connection.id);
          if(incoming.connections.has(id))conflicts.push("повторный ID связи внутри фрагмента "+id);
          incoming.connections.add(id);
        }
      });
      (scheme.strokes||[]).forEach(stroke=>{
        if(stroke.id){
          const id=String(stroke.id);
          if(incoming.strokes.has(id))conflicts.push("повторный ID штриха внутри фрагмента "+id);
          incoming.strokes.add(id);
        }
      });
    };
    (incomingRaw||[]).forEach(scheme=>visit(scheme,true));
    const targetBlockIds=new Set((target?.blocks||[]).map(block=>String(block.id)));
    const incomingTopBlockIds=new Set((incomingRaw||[]).flatMap(scheme=>(scheme.blocks||[]).map(block=>String(block.id))));
    (incomingRaw||[]).forEach(scheme=>(scheme.connections||[]).forEach(connection=>{
      for(const field of ["fromId","toId"]){
        const id=String(connection[field]??"");
        if(!targetBlockIds.has(id)&&!incomingTopBlockIds.has(id))conflicts.push("связь "+(connection.id||"(без ID)")+" ссылается на отсутствующий блок "+id);
      }
    }));
    return [...new Set(conflicts)];
  }
  function remapAppendConflictingIds(incomingRaw){
    const used={blocks:new Set(),connections:new Set(),schemes:new Set(),strokes:new Set()};
    state.schemes.forEach(scheme=>collectSchemeIds(scheme,true,used));
    const remapped=[];
    const maps={blocks:new Map(),connections:new Map(),schemes:new Map(),strokes:new Map()};
    const clone=JSON.parse(JSON.stringify(incomingRaw));
    const assign=(kind,object)=>{
      if(!object?.id)return;
      const oldId=String(object.id);
      if(used[kind].has(oldId)){
        let nextId=uid();
        while(used[kind].has(nextId))nextId=uid();
        object.id=nextId;
        if(!maps[kind].has(oldId))maps[kind].set(oldId,nextId);
        remapped.push({kind,oldId,newId:nextId});
      }
      used[kind].add(String(object.id));
    };
    const visit=(scheme,isRoot=true)=>{
      if(!scheme||typeof scheme!=="object")return;
      if(!isRoot)assign("schemes",scheme);
      (scheme.blocks||[]).forEach(block=>{
        assign("blocks",block);
        if(block.childSchema)visit(block.childSchema,false);
      });
      (scheme.connections||[]).forEach(connection=>assign("connections",connection));
      (scheme.strokes||[]).forEach(stroke=>assign("strokes",stroke));
    };
    clone.forEach(scheme=>visit(scheme,true));
    // Переписываем только ссылки на блоки, которые были частью вставляемого фрагмента.
    const rewriteBlockReferences=scheme=>{
      if(!scheme||typeof scheme!=="object")return;
      (scheme.connections||[]).forEach(connection=>{
        if(maps.blocks.has(String(connection.fromId)))connection.fromId=maps.blocks.get(String(connection.fromId));
        if(maps.blocks.has(String(connection.toId)))connection.toId=maps.blocks.get(String(connection.toId));
      });
      (scheme.blocks||[]).forEach(block=>{if(block.childSchema)rewriteBlockReferences(block.childSchema);});
    };
    clone.forEach(rewriteBlockReferences);
    return {schemes:clone,remapped};
  }
  function appendImportedScheme(target,incoming){
    if(!(incoming.blocks||[]).length&&!(incoming.connections||[]).length&&!(incoming.strokes||[]).length)throw new Error("В JSON нет содержимого для добавления.");
    target.blocks=(target.blocks||[]).concat(incoming.blocks||[]);
    target.connections=(target.connections||[]).concat(incoming.connections||[]);
    target.strokes=(target.strokes||[]).concat(incoming.strokes||[]);
  }
  function startJSONPlacement(target, imported, remapped, historyBefore){
    const normalized=imported.map(raw=>normalizeScheme(raw,{preserveIds:true}));
    const incomingBlocks=normalized.flatMap(scheme=>scheme.blocks||[]);
    if(!incomingBlocks.length){importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent="В фрагменте нет блоков для размещения.";return;}
    const minX=Math.min(...incomingBlocks.map(block=>Number(block.x)||0));
    const minY=Math.min(...incomingBlocks.map(block=>Number(block.y)||0));
    const maxX=Math.max(...incomingBlocks.map(block=>(Number(block.x)||0)+(Number(block.w)||220)));
    const maxY=Math.max(...incomingBlocks.map(block=>(Number(block.y)||0)+(Number(block.h)||90)));
    const preview=document.createElement("div");preview.id="jsonPlacementPreviewLayer";preview.className="json-placement-preview";
    const lineSvg=document.createElementNS(SVGNS,"svg");lineSvg.setAttribute("class","json-placement-preview__lines");preview.appendChild(lineSvg);
    const incomingIds=new Set(incomingBlocks.map(block=>String(block.id)));
    const byId=new Map([...target.blocks,...incomingBlocks].map(block=>[String(block.id),block]));
    const previewConnections=[];
    normalized.forEach(scheme=>(scheme.connections||[]).forEach(connection=>{
      const from=byId.get(String(connection.fromId)),to=byId.get(String(connection.toId));if(!from||!to)return;
      const path=document.createElementNS(SVGNS,"path");
      path.setAttribute("fill","none");path.setAttribute("stroke",connection.color||"var(--arrow)");
      path.setAttribute("stroke-width","2");path.setAttribute("stroke-dasharray","7 5");lineSvg.appendChild(path);
      previewConnections.push({connection,from,to,path});
    }));
    normalized.forEach(scheme=>(scheme.strokes||[]).forEach(stroke=>{
      const points=stroke.points||[];if(points.length<2)return;
      const path=document.createElementNS(SVGNS,"path");
      path.setAttribute("fill","none");path.setAttribute("stroke",stroke.color||"var(--arrow)");
      path.setAttribute("stroke-width",String(stroke.width||2));path.setAttribute("stroke-linecap","round");path.setAttribute("stroke-linejoin","round");
      path.setAttribute("stroke-dasharray","5 4");
      path.dataset.previewStroke="true";
      path.setAttribute("d",points.map((point,index)=>(index?"L ":"M ")+point.x+" "+point.y).join(" "));
      lineSvg.appendChild(path);
    }));
    incomingBlocks.forEach(block=>{
      const el=document.createElement("div");el.className="block-card json-placement-preview__block";
      el.style.left=block.x+"px";el.style.top=block.y+"px";
      el.style.width=(block.w||220)+"px";el.style.minHeight=(block.h||90)+"px";
      const text=document.createElement("div");text.className="block-card__text";text.textContent=block.text||"";el.appendChild(text);
      applyBlockStyleToElement(block,el);preview.appendChild(el);
    });
    world.appendChild(preview);
    const controls=document.createElement("div");controls.id="jsonPlacementControls";controls.className="json-placement-controls";
    const message=document.createElement("div");message.className="json-placement-controls__message";
    message.textContent="Предпросмотр фрагмента. Перемещай курсор или коснись нужного места на плоскости; нажми, чтобы закрепить расположение.";
    const actions=document.createElement("div");actions.className="json-placement-controls__actions";
    const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Отмена";
    const confirm=document.createElement("button");confirm.type="button";confirm.id="jsonPlacementConfirm";confirm.className="json-placement-controls__confirm";confirm.textContent="Вставить сюда";confirm.disabled=true;
    actions.append(cancel,confirm);controls.append(message,actions);viewport.appendChild(controls);
    const session={target,normalized,remapped,historyBefore,preview,controls,message,minX,minY,maxX,maxY,dx:0,dy:0,placed:false};
    jsonPlacementSession=session;
    const updateCollisionState=()=>{
      let collisions=0;
      incomingBlocks.forEach(block=>{
        const left=block.x+session.dx,top=block.y+session.dy,right=left+(block.w||220),bottom=top+(block.h||90);
        if(target.blocks.some(existing=>{
          const ex=existing.x,ey=existing.y,er=ex+(existing.w||220),eb=ey+(existing.h||90);
          return left<er&&right>ex&&top<eb&&bottom>ey;
        }))collisions++;
      });
      session.collisions=collisions;
      confirm.disabled=!session.placed||collisions>0;
      if(collisions>0)message.textContent="Предпросмотр пересекается с "+collisions+" существующими блоками. Выбери другое место.";
      else if(session.placed)message.textContent="Место свободно. Нажми в другом месте, чтобы передвинуть фрагмент, или подтверди вставку.";
    };
    const updatePreviewConnections=()=>{
      previewConnections.forEach(({connection,from,to,path})=>{
        const a=incomingIds.has(String(from.id))?from:Object.assign({},from,{x:from.x-session.dx,y:from.y-session.dy});
        const b=incomingIds.has(String(to.id))?to:Object.assign({},to,{x:to.x-session.dx,y:to.y-session.dy});
        const geometry=connectionGeometry(a,b,connection);
        path.setAttribute("d","M "+geometry.p1.x+" "+geometry.p1.y+" C "+geometry.c1.x+" "+geometry.c1.y+", "+geometry.c2.x+" "+geometry.c2.y+", "+geometry.p2.x+" "+geometry.p2.y);
      });
    };
    const moveTo=point=>{session.dx=point.x-(minX+maxX)/2;session.dy=point.y-(minY+maxY)/2;preview.style.transform="translate("+session.dx+"px,"+session.dy+"px)";updatePreviewConnections();updateCollisionState();};
    const r=viewport.getBoundingClientRect();moveTo(screenToWorld(r.left+r.width/2,r.top+r.height/2));
    const onMove=event=>{
      if(jsonPlacementSession!==session||event.target?.closest?.(".json-placement-controls"))return;
      moveTo(screenToWorld(event.clientX,event.clientY));
    };
    const onDown=event=>{
      if(jsonPlacementSession!==session||event.button!==0||event.target?.closest?.(".json-placement-controls"))return;
      event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
      session.placed=true;moveTo(screenToWorld(event.clientX,event.clientY));
    };
    const cleanup=()=>{
      viewport.removeEventListener("pointermove",onMove,true);viewport.removeEventListener("pointerdown",onDown,true);
      window.removeEventListener("keydown",onKeyDown,true);
      preview.remove();controls.remove();jsonPlacementSession=null;
    };
    const onKeyDown=event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();cleanup();}};
    window.addEventListener("keydown",onKeyDown,true);
    cancel.addEventListener("click",cleanup);
    confirm.addEventListener("click",()=>{
      if(!session.placed||session.collisions>0)return;
      const before=session.historyBefore;
      session.normalized.forEach(scheme=>{
        (scheme.blocks||[]).forEach(block=>{block.x+=session.dx;block.y+=session.dy;});
        (scheme.strokes||[]).forEach(stroke=>(stroke.points||[]).forEach(point=>{point.x+=session.dx;point.y+=session.dy;}));
      });
      try{session.normalized.forEach(scheme=>appendImportedScheme(session.target,scheme));}
      catch(error){message.textContent=error.message;return;}
      cleanup();state.selectedIds={block:null,connection:null};state.multiSelectedIds=[];state.connectStart=null;
      render();commitWorkspaceHistory(before);persistWorkspaceNow();
      if(session.remapped.length)console.info("Ploskost: заменены конфликтующие ID",session.remapped);
    });
    viewport.addEventListener("pointermove",onMove,true);viewport.addEventListener("pointerdown",onDown,true);
  }
  function applyTextImport(){
    if(state.htmlImportMode){
      let imported;
      try{imported=parseHTMLImport(importTextEl.value);}
      catch(err){updateHTMLImportStatus();return;}
      const clones=imported.map(raw=>normalizeScheme(raw));
      let lastId=null;clones.forEach(clone=>{state.schemes.push(clone);lastId=clone.id;});
      state.currentSchemeId=lastId;state.navPath=[];
      state.selectedIds={block:null,connection:null};state.connectStart=null;
      closeTextImporter();render();fitToContent();return;
    }
    if(state.jsonImportMode){
      let imported;
      try{imported=parseJSONImport(importTextEl.value);}
      catch(err){updateJSONImportStatus();return;}
      if(!document.getElementById("jsonAppendToCurrent").checked){
        const target=currentScheme();
        if(!target){importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent="Открытая схема не найдена.";return;}
        const conflicts=findAppendConflicts(target,imported);
        if(conflicts.length){
          importStatusEl.className="text-import__status text-import__status--error";
          importStatusEl.textContent="Вставка отменена. Ошибки внутри JSON: "+conflicts.join("; ");
          return;
        }
        const prepared=remapAppendConflictingIds(imported);
        const historyBefore=historySnapshot();
        closeTextImporter();
        startJSONPlacement(target,prepared.schemes,prepared.remapped,historyBefore);
        return;
      }
      const clones=imported.map(raw=>normalizeScheme(raw));
      let lastId=null;
      clones.forEach(clone=>{state.schemes.push(clone);lastId=clone.id;});
      state.currentSchemeId=lastId;state.navPath=[];
      state.selectedIds={block:null,connection:null};state.connectStart=null;
      closeTextImporter();render();fitToContent();return;
    }
    if(state.textEditMode){applyStructuredText();return;}
    const title=importNameEl.value.trim()||"Схема из текста",parsed=parseMarkedText(importTextEl.value,title);
    if(parsed.errors.length){updateImportStatus();return;}
    if(!parsed.stats.count){importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent="В тексте пока нет содержимого для блоков.";return;}
    if(state.textImportTargetId){
      const parent=currentScheme(),block=parent&&parent.blocks.find(b=>b.id===state.textImportTargetId);
      if(!block){importStatusEl.className="text-import__status text-import__status--error";importStatusEl.textContent="Исходный блок больше не найден.";return;}
      if(block.childSchema&&!confirm("Заменить содержимое вложенного уровня?"))return;
      block.text=title;block.kind="container";parsed.scheme.name=title;block.childSchema=parsed.scheme;
      const id=block.id;closeTextImporter();state.selectedIds={block:id,connection:null};render();openChildScheme(id);
    }else{
      parsed.scheme.name=title;state.schemes.push(parsed.scheme);state.currentSchemeId=parsed.scheme.id;state.navPath=[];
      state.selectedIds={block:null,connection:null};closeTextImporter();render();fitToContent();
    }
  }

  // ---------- export / import ----------  // ---------- export / import ----------
    function downloadJSON(data, filename){
    const blob = new Blob([JSON.stringify(data, null, 2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href=url; a.download=filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  }
  function syncSchemeColors(scheme){ return syncLegacySchemeColors(scheme, blockStyle); }
    function exportHTML(){
    const scheme=currentScheme();
    if(!scheme || !scheme.blocks.length){ alert("Схема пуста — сначала добавьте блоки."); return; }
    syncSchemeColors(scheme);
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    scheme.blocks.forEach(b=>{minX=Math.min(minX,b.x);minY=Math.min(minY,b.y);maxX=Math.max(maxX,b.x+b.w);maxY=Math.max(maxY,b.y+b.h);});
    scheme.strokes.forEach(st=>(st.points||[]).forEach(p=>{minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y);}));
    scheme.connections.forEach(c=>{
      const a=scheme.blocks.find(b=>b.id===c.fromId),b=scheme.blocks.find(x=>x.id===c.toId);if(!a||!b)return;
      const g=connectionGeometry(a,b,c);
      [g.p1,g.c1,g.c2,g.p2].forEach(p=>{minX=Math.min(minX,p.x-12);minY=Math.min(minY,p.y-12);maxX=Math.max(maxX,p.x+12);maxY=Math.max(maxY,p.y+12);});
    });
    const pad=48;minX-=pad;minY-=pad;maxX+=pad;maxY+=pad;
    const width=Math.max(1,Math.ceil(maxX-minX)),height=Math.max(1,Math.ceil(maxY-minY));
    const pos=p=>({x:p.x-minX,y:p.y-minY});
    const paths=scheme.connections.map(c=>{
      const a=scheme.blocks.find(b=>b.id===c.fromId),b=scheme.blocks.find(x=>x.id===c.toId);if(!a||!b)return "";
      const g=connectionGeometry(a,b,c),p1=pos(g.p1),p2=pos(g.p2),c1=pos(g.c1),c2=pos(g.c2);
      return '<path d="M '+p1.x+' '+p1.y+' C '+c1.x+' '+c1.y+', '+c2.x+' '+c2.y+', '+p2.x+' '+p2.y+'" marker-end="url(#arrow)"/>'+(c.type==="two"?'<path d="M '+p2.x+' '+p2.y+' C '+c2.x+' '+c2.y+', '+c1.x+' '+c1.y+', '+p1.x+' '+p1.y+'" marker-end="url(#arrow)"/>':"");
    }).join("");
    const strokes=scheme.strokes.map(st=>'<polyline points="'+(st.points||[]).map(p=>{const q=pos(p);return q.x+","+q.y;}).join(" ")+'" stroke="'+htmlEscape(st.color||"#9BA0AA")+'" stroke-width="'+Math.max(1,Number(st.width)||2)+'"/>').join("");
    const blocks=scheme.blocks.map(b=>{
      const st=blockStyle(b),p=pos({x:b.x,y:b.y});
      return '<article class="block-card" style="left:'+p.x+'px;top:'+p.y+'px;width:'+Math.max(40,Number(b.w)||180)+'px;height:'+Math.max(28,Number(b.h)||84)+'px;background:'+htmlEscape(st.background)+';color:'+htmlEscape(st.color)+';border:'+Math.max(0,Number(st.borderWidth)||1)+'px solid '+htmlEscape(st.borderColor)+';font-family:'+htmlEscape(st.fontFamily||"Fira Code")+',monospace;font-size:'+Math.max(8,Number(st.fontSize)||18)+'px;font-weight:'+Math.max(100,Number(st.fontWeight)||500)+';line-height:'+Math.max(.8,Number(st.lineHeight)||1.4)+'"><div class="block-card__handle" aria-hidden="true"></div><div class="block-card__text" style="text-align:'+htmlEscape(st.textAlign)+'">'+htmlEscape(b.text||"").replace(/\\n/g,"<br>")+'</div></article>';
    }).join("");
    const text=serializeSchemeText(scheme);
    const title=htmlEscape(scheme.name||"Схема Ploskost");
    const html='<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>'+
      '@import url("https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600&display=swap");*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0}body{background:#111322;color:#edf0ff;font:14px "Fira Code",monospace}.page{width:100%;max-width:none;min-height:100vh;margin:0;padding:0;display:flex;flex-direction:column}.head{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0;padding:8px 12px;flex:none}.head h1{font-size:18px;margin:0;color:#60d7df}.tabs{display:flex;gap:8px;flex-wrap:wrap}.tabs button,.copy{background:#202744;color:#edf0ff;border:1px solid #48527c;border-radius:8px;padding:10px 13px;font:inherit;cursor:pointer}.tabs button.active{border-color:#60d7df;color:#60d7df}.panel{background:transparent;border:0;border-radius:0;padding:0;overflow:hidden;flex:1;min-height:0;display:flex;flex-direction:column}.stage-tools{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin:0;padding:4px 8px;flex:none}.stage-tools button{background:#202744;color:#edf0ff;border:1px solid #48527c;border-radius:7px;padding:8px 11px;font:inherit;cursor:pointer;min-width:38px}.stage-tools output{min-width:54px;text-align:center;color:#aab4d6;font-size:12px}.stage-viewport{position:relative;width:100%;height:100%;min-height:240px;flex:1;overflow:hidden;border-radius:0;background:#12162a;touch-action:none;cursor:grab}.stage-viewport.dragging{cursor:grabbing}.stage{position:absolute;left:0;top:0;width:'+width+'px;height:'+height+'px;transform-origin:0 0;background-color:#12162a;background-image:radial-gradient(#30385f 1px,transparent 1.4px);background-size:20px 20px}.stage svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.stage path{fill:none;stroke:#9ba9cb;stroke-width:1.8;stroke-linecap:round}.block-card{position:absolute;display:flex;flex-direction:column;box-sizing:border-box;border-radius:7px;white-space:pre-wrap;overflow:visible;overflow-wrap:anywhere;box-shadow:0 3px 10px #0006;z-index:1}.block-card__handle{height:24px;min-height:24px;flex:none;border-radius:6px 6px 0 0;background:#0002}.block-card__text{box-sizing:border-box;flex:none;padding:12px;white-space:pre-wrap;overflow-wrap:anywhere}.text-tools{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px}.text-layer{width:100%;min-height:320px;resize:vertical;background:#0e1223;color:#e8edff;border:1px solid #394365;border-radius:8px;padding:14px;font:13px/1.65 "Fira Code",monospace;white-space:pre;tab-size:2}.note{color:#aab4d6;font-size:12px}@media(max-width:600px){.head{padding:6px 8px}.stage{transform-origin:top left}}@media print{body{background:white;color:#111}.page{min-height:0}.panel{border:0;overflow:visible}.stage{background-color:white;background-image:none}.text-tools .copy,.tabs{display:none}.text-layer{background:white;color:#111;border:0}}'+
      '</style></head><body><main class="page"><header class="head"><h1>'+title+'</h1><nav class="tabs"><button class="active" data-show="visual">Схема</button><button data-show="text">Текстовый слой</button></nav></header><section class="panel" id="visual"><div class="stage-tools"><button type="button" id="zoomOut" aria-label="Уменьшить">−</button><output id="zoomValue">100%</output><button type="button" id="zoomIn" aria-label="Увеличить">+</button><button type="button" id="zoomFit">Вписать</button></div><div class="stage-viewport" id="stageViewport"><div class="stage" id="stage"><svg viewBox="0 0 '+width+' '+height+' " aria-hidden="true"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 Z" fill="#9ba9cb"/></marker></defs>'+paths+strokes+'</svg>'+blocks+'</div></div></section><section class="panel" id="text" hidden><div class="text-tools"><span>Текст схемы — можно выделять и копировать</span><button class="copy" id="copyText">Копировать весь текст</button></div><textarea class="text-layer" id="schemeText" readonly spellcheck="false">'+htmlEscape(text)+'</textarea><p class="note">Текст содержит маркеры блоков и связей, чтобы сохранить структуру при копировании.</p></section></main><script>document.querySelectorAll("[data-show]").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll("[data-show]").forEach(x=>x.classList.toggle("active",x===b));document.getElementById("visual").hidden=b.dataset.show!=="visual";document.getElementById("text").hidden=b.dataset.show!=="text";if(b.dataset.show==="visual")setTimeout(fitStage,0)}));const stage=document.getElementById("stage"),stageViewport=document.getElementById("stageViewport"),zoomValue=document.getElementById("zoomValue");let scale=1,panX=0,panY=0;function applyStage(){stage.style.transform="translate("+panX+"px,"+panY+"px) scale("+scale+")";zoomValue.textContent=Math.round(scale*100)+"%"}function fitStage(){const r=stageViewport.getBoundingClientRect();scale=Math.min((r.width-32)/'+width+', (r.height-32)/'+height+');scale=Math.max(.08,Math.min(3,scale));panX=(r.width-'+width+'*scale)/2;panY=(r.height-'+height+'*scale)/2;applyStage()}function zoomAt(next,cx,cy){const r=stageViewport.getBoundingClientRect(),x=cx-r.left,y=cy-r.top,ratio=next/scale;panX=x-(x-panX)*ratio;panY=y-(y-panY)*ratio;scale=next;applyStage()}document.getElementById("zoomIn").addEventListener("click",()=>zoomAt(Math.min(3,scale*1.2),stageViewport.clientWidth/2+stageViewport.getBoundingClientRect().left,stageViewport.clientHeight/2+stageViewport.getBoundingClientRect().top));document.getElementById("zoomOut").addEventListener("click",()=>zoomAt(Math.max(.08,scale/1.2),stageViewport.clientWidth/2+stageViewport.getBoundingClientRect().left,stageViewport.clientHeight/2+stageViewport.getBoundingClientRect().top));document.getElementById("zoomFit").addEventListener("click",fitStage);let drag=null;stageViewport.addEventListener("pointerdown",e=>{drag={x:e.clientX,y:e.clientY,px:panX,py:panY};stageViewport.setPointerCapture(e.pointerId);stageViewport.classList.add("dragging")});stageViewport.addEventListener("pointermove",e=>{if(!drag)return;panX=drag.px+e.clientX-drag.x;panY=drag.py+e.clientY-drag.y;applyStage()});function stopDrag(){drag=null;stageViewport.classList.remove("dragging")}stageViewport.addEventListener("pointerup",stopDrag);stageViewport.addEventListener("pointercancel",stopDrag);stageViewport.addEventListener("wheel",e=>{e.preventDefault();zoomAt(Math.max(.08,Math.min(3,scale*(e.deltaY<0?1.12:1/1.12))),e.clientX,e.clientY)},{passive:false});window.addEventListener("resize",fitStage);requestAnimationFrame(fitStage);document.getElementById("copyText").addEventListener("click",async()=>{const t=document.getElementById("schemeText");try{await navigator.clipboard.writeText(t.value)}catch(e){t.focus();t.select();document.execCommand("copy")} });<' + '/script></body></html>';
    downloadTextFile(html,sanitizeFilename(scheme.name)+".html","text/html;charset=utf-8");
  }
  function downloadTextFile(content,filename,type){
    const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function exportCurrent(){
    const s = currentScheme();
    syncSchemeColors(s);
    downloadJSON({ type:"whiteboard-scheme", version:1, scheme:s }, sanitizeFilename(s.name)+".json");
  }
  function exportAll(){
    state.schemes.forEach(syncSchemeColors);
    downloadJSON({ type:"whiteboard-workspace", version:1, schemes: state.schemes }, "workspace.json");
  }
  function normalizeScheme(raw,options={}){
    const preserveIds=options.preserveIds===true;
    const idMap={};
    const legacyPalette=["#263653","#263F4B","#3A315A","#552D49","#34465C","#3C4B3D","#514034","#35404A"];
    const blocks=(raw.blocks||[]).map((b,index)=>{
      const nid=preserveIds&&b.id?String(b.id):uid();idMap[b.id]=nid;
      const savedBackground=(b.style&&b.style.background)||b.color||PALETTE[0];
      const background=!preserveIds&&legacyPalette.includes(savedBackground)?PALETTE[index%PALETTE.length]:savedBackground;
      const style=Object.assign({},DEFAULT_BLOCK_STYLE,b.style||{},{background});
      return {id:nid,x:+b.x||0,y:+b.y||0,w:+b.w||180,h:+b.h||84,text:b.text||"",color:background,kind:b.kind||(b.childSchema?"container":"note"),style,
        childSchema:b.childSchema?normalizeScheme(b.childSchema,options):null};
    });
    const connections=(raw.connections||[]).map(c=>({id:preserveIds&&c.id?String(c.id):uid(),
      fromId:preserveIds?c.fromId:idMap[c.fromId],toId:preserveIds?c.toId:idMap[c.toId],
      fromSide:["top","right","bottom","left"].includes(c.fromSide)?c.fromSide:"auto",
      toSide:["top","right","bottom","left"].includes(c.toSide)?c.toSide:"auto",type:c.type==="two"?"two":"one"}))
      .filter(c=>preserveIds||(c.fromId&&c.toId));
    const strokes=(raw.strokes||[]).map(st=>({id:preserveIds&&st.id?String(st.id):uid(),color:st.color||"#23262B",width:+st.width||3,points:Array.isArray(st.points)?st.points.map(p=>({x:+p.x||0,y:+p.y||0})):[]}));
    return {id:preserveIds&&raw.id?String(raw.id):uid(),name:raw.name||"Импортированная схема",blocks,connections,strokes};
  }
  function importFromFile(file){
    const reader = new FileReader();
    reader.onload = () => {
      try{
        const data = JSON.parse(reader.result);
        let imported = [];
        if (data.type==="whiteboard-workspace" && Array.isArray(data.schemes)) imported = data.schemes;
        else if (data.type==="whiteboard-scheme" && data.scheme) imported = [data.scheme];
        else if (Array.isArray(data.blocks)) imported = [data];
        else throw new Error("неизвестный формат файла");
        if (!imported.length) throw new Error("в файле нет схем");
        let lastId = null;
        imported.forEach(raw=>{
          const clone = normalizeScheme(raw);
          state.schemes.push(clone);
          lastId = clone.id;
        });
        state.currentSchemeId = lastId;
        state.selectedIds = { block:null, connection:null }; state.multiSelectedIds=[]; state.connectStart=null;
        render();
      }catch(err){
        alert("Не удалось загрузить файл: " + err.message);
      }
    };
    reader.readAsText(file);
  }

  // ---------- PNG export ----------
  function roundRectPath(ctx,x,y,w,h,r){
    ctx.beginPath();
    ctx.moveTo(x+r,y);
    ctx.arcTo(x+w,y,x+w,y+h,r);
    ctx.arcTo(x+w,y+h,x,y+h,r);
    ctx.arcTo(x,y+h,x,y,r);
    ctx.arcTo(x,y,x+w,y,r);
    ctx.closePath();
  }
  function drawArrowHead(ctx, from, to, size){
    const angle = Math.atan2(to.y-from.y, to.x-from.x);
    ctx.save();
    ctx.translate(to.x, to.y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(-size, size*0.55);
    ctx.lineTo(-size, -size*0.55);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
      async function exportPNG(){
    const s = currentScheme();
    if (!s.blocks.length){ alert("Схема пуста — добавьте хотя бы один блок перед экспортом."); return; }
    if (document.fonts && document.fonts.ready){ try{ await document.fonts.ready; }catch(e){} }

    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    s.blocks.forEach(b=>{ minX=Math.min(minX,b.x); minY=Math.min(minY,b.y); maxX=Math.max(maxX,b.x+b.w); maxY=Math.max(maxY,b.y+b.h); });
    s.strokes.forEach(st=> st.points.forEach(p=>{ minX=Math.min(minX,p.x); minY=Math.min(minY,p.y); maxX=Math.max(maxX,p.x); maxY=Math.max(maxY,p.y); }));
    // Границы PNG учитывают реальные контрольные точки кривых и наконечники связей.
    s.connections.forEach(connection=>{
      const a=s.blocks.find(block=>block.id===connection.fromId);
      const b=s.blocks.find(block=>block.id===connection.toId);
      if(!a||!b)return;
      const geometry=connectionGeometry(a,b,connection);
      [geometry.p1,geometry.c1,geometry.c2,geometry.p2].forEach(point=>{
        minX=Math.min(minX,point.x-10); minY=Math.min(minY,point.y-10);
        maxX=Math.max(maxX,point.x+10); maxY=Math.max(maxY,point.y+10);
      });
    });

    const pad = Math.max(0, Number(document.getElementById("exportPadding").value) || 0);
    minX -= pad; minY -= pad; maxX += pad; maxY += pad;
    const scale = Number(document.getElementById("exportScale").value) || 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((maxX-minX)*scale));
    canvas.height = Math.max(1, Math.round((maxY-minY)*scale));
    const ctx = canvas.getContext("2d");
    const transparent = document.getElementById("exportTransparent").checked;
    if (!transparent){
      ctx.fillStyle = document.getElementById("exportBg").value || "#14161A";
      ctx.fillRect(0,0,canvas.width,canvas.height);
    }

    const originX = minX, originY = minY;
    const tp = (x,y) => ({ x:(x-originX)*scale, y:(y-originY)*scale });

    // Связи: та же геометрия, стороны, кривая и стиль, что и в SVG-редакторе.
    const arrowColor = getComputedStyle(document.documentElement).getPropertyValue("--arrow").trim() || ARROW_DEFAULT;
    const arrowWidth = 1.8;
    ctx.strokeStyle = arrowColor; ctx.fillStyle = arrowColor;
    ctx.lineWidth = arrowWidth*scale; ctx.lineCap = "round"; ctx.lineJoin = "round";
    s.connections.forEach(connection=>{
      const a = s.blocks.find(block=>block.id===connection.fromId);
      const b = s.blocks.find(block=>block.id===connection.toId);
      if (!a || !b) return;
      const {p1,p2,c1,c2} = connectionGeometry(a,b,connection);
      const start = tp(p1.x,p1.y), control1 = tp(c1.x,c1.y);
      const control2 = tp(c2.x,c2.y), end = tp(p2.x,p2.y);
      ctx.beginPath();
      ctx.moveTo(start.x,start.y);
      ctx.bezierCurveTo(control1.x,control1.y,control2.x,control2.y,end.x,end.y);
      ctx.stroke();
      // Наконечник ориентируется по касательной кривой в точке её окончания.
      drawArrowHead(ctx, control2, end, 7.5*scale);
      if (connection.type==="two") drawArrowHead(ctx, control1, start, 7.5*scale);
    });

    // рисование от руки
    s.strokes.forEach(st=>{
      if (st.points.length<2) return;
      ctx.strokeStyle = st.color; ctx.lineWidth = st.width*scale; ctx.lineCap="round"; ctx.lineJoin="round";
      ctx.beginPath();
      st.points.forEach((p,i)=>{ const cp=tp(p.x,p.y); if (i===0) ctx.moveTo(cp.x,cp.y); else ctx.lineTo(cp.x,cp.y); });
      ctx.stroke();
    });

    // блоки
    s.blocks.forEach(b=>{
      const c = tp(b.x,b.y);
      const w = b.w*scale, h = b.h*scale;
      roundRectPath(ctx, c.x, c.y, w, h, 10*scale);
      const st = blockStyle(b);
      roundRectPath(ctx, c.x, c.y, w, h, 10*scale);
      ctx.fillStyle = st.background; ctx.fill();
      if (st.borderWidth > 0){ ctx.lineWidth = st.borderWidth*scale; ctx.strokeStyle = st.borderColor; ctx.stroke(); }

      ctx.fillStyle = st.color;
      ctx.font = st.fontWeight + " " + (st.fontSize*scale) + "px " + JSON.stringify(st.fontFamily);
      ctx.textBaseline = "top";
      const padX = st.padding*scale, padTop = st.padding*scale;
      const maxWidth = Math.max(10, w - padX*2);
      const lines = wrapMultiline(ctx, b.text||"", maxWidth);
      const lineHeight = st.fontSize*st.lineHeight*scale;
      const maxLines = Math.max(0, Math.floor((h - padTop*2) / lineHeight));
      const visibleLines = lines.slice(0, maxLines);
      ctx.textAlign = st.textAlign;
      const textX = st.textAlign === "center" ? c.x+w/2 : st.textAlign === "right" ? c.x+w-padX : c.x+padX;
      let textY = c.y+padTop;
      const textHeight = visibleLines.length * lineHeight;
      if (st.verticalAlign === "center") textY = c.y + Math.max(padTop, (h-textHeight)/2);
      if (st.verticalAlign === "bottom") textY = c.y + h - padTop - textHeight;
      visibleLines.forEach((line,i)=> ctx.fillText(line, textX, textY+i*lineHeight));
    });

    canvas.toBlob(blob=>{
      if (!blob){ alert("Не удалось создать изображение."); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href=url; a.download = sanitizeFilename(s.name)+".png";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url), 1500);
    }, "image/png");
  }

  // ---------- viewport pointer handling ----------
  function startMarqueeSelection(e){
    const additive=e.ctrlKey||e.metaKey||e.shiftKey,initial=new Set(additive?(state.multiSelectedIds||[]):[]);
    const startX=e.clientX,startY=e.clientY,vr=viewport.getBoundingClientRect(),box=document.createElement("div");
    box.className="workspace__selection-marquee";viewport.appendChild(box);let lastX=startX,lastY=startY,moved=false;
    function move(ev){lastX=ev.clientX;lastY=ev.clientY;if(Math.abs(lastX-startX)+Math.abs(lastY-startY)>4)moved=true;if(!moved)return;box.style.left=(Math.min(startX,lastX)-vr.left)+"px";box.style.top=(Math.min(startY,lastY)-vr.top)+"px";box.style.width=Math.abs(lastX-startX)+"px";box.style.height=Math.abs(lastY-startY)+"px";}
    function finish(){window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",finish);window.removeEventListener("pointercancel",finish);if(moved){const l=Math.min(startX,lastX),r=Math.max(startX,lastX),t=Math.min(startY,lastY),bt=Math.max(startY,lastY);const hits=[...blocksLayer.querySelectorAll(".block-card")].filter(el=>{const q=el.getBoundingClientRect();return q.right>=l&&q.left<=r&&q.bottom>=t&&q.top<=bt;}).map(el=>el.id.slice(6));setSelectedBlocks([...new Set([...initial,...hits])]);}else if(!additive){setSelectedBlock(null);setSelectedConnection(null);}box.remove();scheduleWorkspaceSave();}
    window.addEventListener("pointermove",move);window.addEventListener("pointerup",finish);window.addEventListener("pointercancel",finish);
  }
  function moveSelectionToNewSchema(){
    const ids=[...(state.multiSelectedIds||[])];if(!ids.length)return;const scheme=currentScheme(),chosen=scheme.blocks.filter(block=>ids.includes(block.id));if(!chosen.length)return;
    const name=prompt("Название новой вложенной схемы","Выделенная часть");if(!name||!name.trim())return;
    const minX=Math.min(...chosen.map(b=>b.x)),minY=Math.min(...chosen.map(b=>b.y)),maxX=Math.max(...chosen.map(b=>b.x+(b.w||180))),maxY=Math.max(...chosen.map(b=>b.y+(b.h||80)));
    const moved=new Set(chosen.map(b=>b.id)),child=makeScheme(name.trim());child.blocks=chosen;chosen.forEach(b=>{b.x-=minX-40;b.y-=minY-50;});
    child.connections=scheme.connections.filter(c=>moved.has(c.fromId)&&moved.has(c.toId));
    const color=chosen[0].color||PALETTE[0],container={id:uid(),x:minX-55,y:minY-75,w:Math.max(260,maxX-minX+110),h:Math.max(150,maxY-minY+100),text:name.trim(),color,style:Object.assign({},DEFAULT_BLOCK_STYLE,{background:color}),childSchema:child};
    scheme.connections=scheme.connections.filter(c=>{const from=moved.has(c.fromId),to=moved.has(c.toId);if(from&&to)return false;if(from)c.fromId=container.id;if(to)c.toId=container.id;return true;});
    scheme.blocks=scheme.blocks.filter(b=>!moved.has(b.id));scheme.blocks.push(container);
    state.selectedIds={block:container.id,connection:null};state.multiSelectedIds=[container.id];state.connectStart=null;render();scheduleWorkspaceSave();
  }
  document.getElementById("btnMoveSelectionToNewSchema").addEventListener("click",moveSelectionToNewSchema);
  viewport.addEventListener("pointerdown", e=>{
    if(e.button===1){e.preventDefault();startPan(e);return;}if(e.button!==0)return;
    const interactive=e.target.closest&&e.target.closest("button,input,textarea,select,a,[contenteditable='true'],.block-card");if(interactive)return;
    if(state.tool==="pan"){e.preventDefault();startPan(e);return;}
    if(state.tool==="draw"){startDraw(e);return;}if(state.tool==="add"){addBlockAt(screenToWorld(e.clientX,e.clientY));return;}if(state.tool==="connect"){state.connectStart=null;updateConnectHighlight();return;}
    if(state.tool==="select"){e.preventDefault();setSelectedConnection(null);startMarqueeSelection(e);return;}
  });
  document.getElementById("btnCreateFirstBlock").addEventListener("click", ()=>{
    const r = viewport.getBoundingClientRect();
    addBlockAt(screenToWorld(r.left + r.width/2, r.top + r.height/2));
  });
  viewport.addEventListener("wheel", e=>{
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0012);
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive:false });
  window.addEventListener("resize", positionStylePanel);
  // Сохраняем изменения, которые не вызывают полный render (редактирование текста,
  // перемещение/рисование на холсте), и синхронно фиксируем состояние при уходе со страницы.
  "input,change,click,pointerup,keyup".split(",").forEach(type=>document.addEventListener(type, scheduleWorkspaceSave, true));
  // Сначала синхронно фиксируем рабочее пространство перед переходом к настройкам.
  document.getElementById("btnAppearanceSettings").addEventListener("click", persistWorkspaceNow);
  document.addEventListener("visibilitychange", ()=>{ if(document.visibilityState==="hidden") persistWorkspaceNow(); });
  window.addEventListener("pagehide", persistWorkspaceNow);
  window.addEventListener("beforeunload", persistWorkspaceNow);

  // ---------- toolbar wiring ----------
  document.getElementById("btnUndo").addEventListener("click",undoWorkspace);
  document.getElementById("btnRedo").addEventListener("click",redoWorkspace);
  document.querySelectorAll(".toolbar__button[data-tool]").forEach(btn=>{
    btn.addEventListener("click", ()=> setTool(btn.dataset.tool));
  });
  document.getElementById("btnDuplicate").addEventListener("click", duplicateSelected);
  document.getElementById("btnDelete").addEventListener("click", deleteSelected);
  const btnToggleBlockStyles=document.getElementById("btnToggleBlockStyles");
  function syncBlockStylesActivation(){
    document.body.classList.toggle("block-styles-disabled",!state.blockStylesActive);
    btnToggleBlockStyles.classList.toggle("active",state.blockStylesActive);
    btnToggleBlockStyles.setAttribute("aria-pressed",String(state.blockStylesActive));
    btnToggleBlockStyles.title=state.blockStylesActive?"Выключить быстрые стили блоков":"Включить быстрые стили блоков";
    btnToggleBlockStyles.setAttribute("aria-label",btnToggleBlockStyles.title);
    if(!state.blockStylesActive){
      state.stylePanelOpen=false;
      stylePanel.classList.remove("block-style-panel--collapsed");
      syncStylePanel();
    }
  }
  btnToggleBlockStyles.addEventListener("click",()=>{
    state.blockStylesActive=!state.blockStylesActive;
    syncBlockStylesActivation();
  });
  document.getElementById("btnOpenStylePanel").addEventListener("click", ()=>{
    if(!state.blockStylesActive)return;
    state.stylePanelOpen = !state.stylePanelOpen;
    stylePanel.classList.remove("block-style-panel--collapsed");
    syncStylePanel();
  });
  document.getElementById("btnZoomIn").addEventListener("click", ()=>{ const r=viewport.getBoundingClientRect(); zoomAt(r.left+r.width/2, r.top+r.height/2, 1.2); });
  document.getElementById("btnZoomOut").addEventListener("click", ()=>{ const r=viewport.getBoundingClientRect(); zoomAt(r.left+r.width/2, r.top+r.height/2, 1/1.2); });
  document.getElementById("btnFit").addEventListener("click", fitToContent);
  document.getElementById("btnExportMenu").addEventListener("click", ()=>{
    const panel=document.getElementById("exportPanel");
    const opening=panel.classList.contains("export-panel--hidden");
    panel.classList.toggle("export-panel--hidden",!opening);
    document.getElementById("btnExportMenu").setAttribute("aria-expanded",String(opening));
  });
  document.getElementById("btnExportHTML").addEventListener("click", exportHTML);
  document.getElementById("btnExport").addEventListener("click", ()=>{exportCurrent();document.getElementById("exportPanel").classList.add("export-panel--hidden");});
  document.getElementById("btnExportAll").addEventListener("click", ()=>{exportAll();document.getElementById("exportPanel").classList.add("export-panel--hidden");});
  document.getElementById("btnDoExportPNG").addEventListener("click", ()=>{ exportPNG(); document.getElementById("exportPanel").classList.add("export-panel--hidden"); document.getElementById("btnExportMenu").setAttribute("aria-expanded","false"); });
  document.getElementById("btnCloseExport").addEventListener("click", ()=>{document.getElementById("exportPanel").classList.add("export-panel--hidden");document.getElementById("btnExportMenu").setAttribute("aria-expanded","false");});
  document.getElementById("btnToolPanel").addEventListener("click", ()=> document.getElementById("toolpanel").classList.toggle("toolbar--collapsed"));
  document.getElementById("btnStylePanel").addEventListener("click", ()=> stylePanel.classList.toggle("block-style-panel--collapsed"));
  document.getElementById("btnCloseStylePanel").addEventListener("click", ()=>{
    state.stylePanelOpen=false;
    stylePanel.classList.remove("block-style-panel--collapsed");
    syncStylePanel();
  });
  document.getElementById("btnStylePanelLocate").addEventListener("click", ()=>{
    state.stylePanelManual=false; stylePanel.classList.remove("block-style-panel--manual-position"); positionStylePanel();
  });
  const stylePanelHead=stylePanel.querySelector(".block-style-panel__header");
  stylePanelHead.addEventListener("pointerdown", e=>{
    if(e.target.closest("button")) return;
    e.preventDefault();
    const r=stylePanel.getBoundingClientRect(), sx=e.clientX, sy=e.clientY;
    const startLeft=r.left, startTop=r.top;
    stylePanel.setPointerCapture?.(e.pointerId);
    function move(ev){
      const maxLeft=window.innerWidth-stylePanel.offsetWidth-8;
      const maxTop=window.innerHeight-stylePanel.offsetHeight-8;
      const left=clamp(startLeft+(ev.clientX-sx),8,Math.max(8,maxLeft));
      const top=clamp(startTop+(ev.clientY-sy),8,Math.max(8,maxTop));
      stylePanel.style.left=Math.round(left)+"px"; stylePanel.style.top=Math.round(top)+"px";
      stylePanel.style.right="auto"; stylePanel.style.bottom="auto";
      state.stylePanelManual=true; stylePanel.classList.add("block-style-panel--manual-position");
    }
    function up(){
      window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",up);
    }
    window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",up);
  });
  Object.entries(styleInputs).forEach(([key,input]) => {
    input.addEventListener("input", ()=> updateSelectedBlockStyle(key, input.value));
    input.addEventListener("change", ()=> updateSelectedBlockStyle(key, input.value));
  });
  document.getElementById("btnImport").addEventListener("click", ()=> document.getElementById("fileInput").click());
  document.getElementById("btnTextImport").addEventListener("click",()=>openTextImporter(null));
  document.getElementById("importModeText").addEventListener("click",()=>openTextImporter(null));
  document.getElementById("importModeJSON").addEventListener("click",openJSONImporter);
  document.getElementById("importModeHTML").addEventListener("click",openHTMLImporter);
  document.getElementById("btnStructuredText").addEventListener("click",openStructuredTextEditor);
  document.getElementById("btnCloseTextImport").addEventListener("click",closeTextImporter);
  document.getElementById("btnCancelTextImport").addEventListener("click",closeTextImporter);
  document.getElementById("btnApplyText").addEventListener("click",applyTextImport);
  importTextEl.addEventListener("input",()=>state.htmlImportMode?updateHTMLImportStatus():state.jsonImportMode?updateJSONImportStatus():state.textEditMode?updateStructuredTextStatus():updateImportStatus());document.getElementById("jsonAppendToCurrent").addEventListener("change",()=>{updateJSONAppendPlacementVisibility();updateJSONImportStatus();});importNameEl.addEventListener("input",()=>state.textEditMode?updateStructuredTextStatus():updateImportStatus());
  document.getElementById("btnInsertOpenTag").addEventListener("click",()=>insertAtCursor("[[БЛОК:"+(importNameEl.value.trim()||"Новый блок")+"]]\n"));
  document.getElementById("btnInsertCloseTag").addEventListener("click",()=>insertAtCursor("\n[[/БЛОК]]\n"));
  document.getElementById("btnInsertExample").addEventListener("click",()=>{
    importTextEl.value="Общая заметка: исходный текст можно разделить на смысловые части.\n\n[[БЛОК:Первая тема]]\nЗдесь находится описание первой темы.\n\n[[БЛОК:Подтема]]\nОтдельная заметка внутри подтемы.\n[[/БЛОК]]\n[[/БЛОК]]\n\n[[БЛОК:Вторая тема]]\nЗдесь другой самостоятельный фрагмент.\n[[/БЛОК]]";updateImportStatus();
  });
  textImportOverlay.addEventListener("pointerdown",e=>{if(e.target===textImportOverlay)closeTextImporter();});
  window.addEventListener("keydown",e=>{if(e.key==="Escape"&&!textImportOverlay.classList.contains("text-import--hidden"))closeTextImporter();});
  document.getElementById("fileInput").addEventListener("change", e=>{
    const file = e.target.files[0];
    if (file) importFromFile(file);
    e.target.value = "";
  });
  document.getElementById("connOne").addEventListener("click", ()=>{ const c=currentScheme().connections.find(x=>x.id===state.selectedIds.connection); if(c){ c.type="one"; renderConnections(); } });
  document.getElementById("connTwo").addEventListener("click", ()=>{ const c=currentScheme().connections.find(x=>x.id===state.selectedIds.connection); if(c){ c.type="two"; renderConnections(); } });
  document.getElementById("connDel").addEventListener("click", ()=>{ deleteConnection(state.selectedIds.connection); });

  // ---------- keyboard ----------
  window.addEventListener("keydown", e=>{
    const active = document.activeElement;
    const isEditingText = active && active.classList && active.classList.contains("block-card__text");
    if (isEditingText){
      if (e.key==="Escape") active.blur();
      return;
    }
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="z"){e.preventDefault();if(e.shiftKey)redoWorkspace();else undoWorkspace();return;}
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="y"){e.preventDefault();redoWorkspace();return;}
    if (e.key==="Delete" || e.key==="Backspace"){ e.preventDefault(); deleteSelected(); return; }
    if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="d"){ e.preventDefault(); duplicateSelected(); return; }
    if (e.key==="Escape"){ state.connectStart=null; updateConnectHighlight(); setSelectedBlock(null); setSelectedConnection(null); return; }
    if (e.key==="v") setTool("select");
    if (e.key==="b") setTool("add");
    if (e.key==="c") setTool("connect");
    if (e.key==="p") setTool("draw");
    if (e.key==="e") setTool("eraser");
  });

  window.ploskostEditor = {
    getRootScheme(){ return rootScheme(); },
    getCurrentScheme(){ return currentScheme(); },
    replaceRootScheme(next){
      const index=state.schemes.findIndex(s=>s.id===state.currentSchemeId);
      if(index<0)throw new Error("Активная схема больше не найдена");
      if(!next||next.id!==state.currentSchemeId)throw new Error("Синхронизация вернула другую корневую схему");
      state.schemes[index]=next;
      state.selectedIds={block:null,connection:null};
      state.connectStart=null;
      render();fitToContent();
    }
  };

  // ---------- init ----------
  renderWidthRow();
  syncBlockStylesActivation();
  setTool("select");
  document.getElementById("connectHint").classList.add("connection-hint--hidden");
  zoomReset();
  render();
})();
