import {
  createCanonicalModel, createBranch, createLayer, deserializeModel, fromLegacyScheme, getSchemaPath,
  projectBranch, projectGraph, projectLayers, projectTree, serializeModel, toLegacyScheme, validateModel
} from "./core/model.mjs";
import {getNestedSummary, projectFlow} from "./core/views.mjs";
import {parseTextDocument} from "./core/text-import.mjs";
import {createStandaloneHtml} from "./core/html-export.mjs";
import {
  archiveNodes, connectNodes, createNodes, createOperationHistory, deleteNodes,
  deleteRelationship, moveNodesInHierarchy, moveNodesOnCanvas, moveNodesToNewSchema, updateNodes, updateRelationship
} from "./core/operations.mjs";

const STORAGE_KEY = "ploskost.model.v12";
const UI_STATE_KEY = STORAGE_KEY + ".ui";
let model = loadModel();
let history = createOperationHistory(model);
const restoredUi = loadUiState();
let schemaId = model.schemas.some(item=>item.id===restoredUi.schemaId) ? restoredUi.schemaId : model.schemas[0].id;
let activeBranchId = model.branches.some(item=>item.id===restoredUi.activeBranchId) ? restoredUi.activeBranchId : null;
let currentView = ["graph","tree","flow","text","layers"].includes(restoredUi.currentView) ? restoredUi.currentView : "graph";
let navigationStack = Array.isArray(restoredUi.navigationStack) ? restoredUi.navigationStack.filter(item=>model.schemas.some(schema=>schema.id===item.schemaId)) : [];
let selectedIds = new Set(Array.isArray(restoredUi.selectedIds) ? restoredUi.selectedIds.filter(id=>model.nodes.some(node=>node.id===id)) : []);
let selectedRelationshipId = null;

const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[char]));
const activeSchema = () => model.schemas.find(schema => schema.id === schemaId) || model.schemas[0];
const currentNodes = () => model.nodes.filter(node => node.schemaId === schemaId);
const currentRelations = () => model.relationships.filter(relation => relation.schemaId === schemaId);
const nodeById = id => model.nodes.find(node => node.id === id);
const isArchived = node => node.attributes?.archived === true;

function loadModel(){
  try{
    const saved = localStorage.getItem(STORAGE_KEY);
    if(saved){
      const restored = deserializeModel(saved);
      if(restored.schemas.length) return restored;
    }
  }catch(error){ console.warn("Не удалось загрузить сохранённую модель:", error); }
  return createCanonicalModel("Новая модель");
}
function loadUiState(){
  try{return JSON.parse(localStorage.getItem(UI_STATE_KEY)||"{}");}
  catch{return {};}
}
function saveLocal(){
  try{
    localStorage.setItem(STORAGE_KEY, serializeModel(model));
    localStorage.setItem(UI_STATE_KEY,JSON.stringify({
      schemaId,currentView,activeBranchId,selectedIds:[...selectedIds],navigationStack
    }));
  }catch(error){ notify("Локальное сохранение недоступно: " + error.message); }
}
function graphViewState(){
  const views=model.views.graph||(model.views.graph={id:"graph",type:"graph",schemas:{}});
  return views.schemas[schemaId]||(views.schemas[schemaId]={placements:{},relationshipStyles:{},strokes:[]});
}
function currentZoom(){
  const zoom=Number(graphViewState().zoom);
  return Number.isFinite(zoom)?Math.min(2,Math.max(.25,zoom)):1;
}
function setZoom(value){
  graphViewState().zoom=Math.min(2,Math.max(.25,Number(value)||1));
  render();
  notify("Масштаб холста: "+Math.round(currentZoom()*100)+"%");
}
function fitGraph(){
  const projection=currentProjection();
  const positions=projection.nodes.map((node,index)=>positionOf(node,index));
  const width=Math.max(900,...positions.map(p=>p.x+p.width+80));
  const height=Math.max(650,...positions.map(p=>p.y+p.height+80));
  const host=$("stageBody");
  const zoom=Math.min(1, (host.clientWidth-40)/width, (host.clientHeight-40)/height);
  setZoom(Math.max(.25,zoom));
  host.scrollTo({left:0,top:0,behavior:"auto"});
}
function schemaForNode(nodeId){
  return model.schemas.find(schema=>schema.parentNodeId===nodeId)||null;
}
function enterNodeContents(nodeId){
  const node=nodeById(nodeId);
  const childSchema=schemaForNode(nodeId);
  if(!node||!childSchema){notify("У этого узла нет вложенного содержимого");return;}
  navigationStack.push({
    schemaId,selectedIds:[...selectedIds],currentView,
    scrollLeft:$("stageBody").scrollLeft,scrollTop:$("stageBody").scrollTop
  });
  schemaId=childSchema.id;
  setSelection([]);
  render();
  notify("Открыто содержимое: "+childSchema.name);
}
function navigateToSchema(targetSchemaId){
  if(!model.schemas.some(schema=>schema.id===targetSchemaId))return;
  const path=getSchemaPath(model,targetSchemaId);
  const currentPath=getSchemaPath(model,schemaId);
  const currentIndex=currentPath.findIndex(item=>item.schemaId===targetSchemaId);
  if(currentIndex>=0){
    while(navigationStack.length && navigationStack[navigationStack.length-1].schemaId!==targetSchemaId) navigationStack.pop();
    const previous=navigationStack.pop();
    schemaId=targetSchemaId;
    if(previous) {currentView=previous.currentView||currentView;setSelection(previous.selectedIds||[]);}
    else setSelection([]);
  }else{
    navigationStack.push({schemaId,selectedIds:[...selectedIds],currentView,scrollLeft:$("stageBody").scrollLeft,scrollTop:$("stageBody").scrollTop});
    schemaId=targetSchemaId;
    setSelection([]);
  }
  render();
}
function notify(message){ $("status").textContent = message; }
function operation(label, mutate){
  try{
    const result = history.execute(label, mutate);
    render();
    notify(label);
    return result;
  }catch(error){
    render();
    notify("Операция не выполнена: " + error.message);
    return null;
  }
}
function positionOf(node, index, overrides){
  const override = overrides?.get(node.id);
  if(override) return override;
  const saved = node.placement || model.views.graph.schemas?.[schemaId]?.placements?.[node.id];
  if(saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)){
    return { x:saved.x, y:saved.y, width:saved.width || 220, height:saved.height || 120 };
  }
  return { x:100+(index%3)*300, y:100+Math.floor(index/3)*210, width:220, height:120 };
}
function currentProjection(){
  const base=projectGraph(model,schemaId);
  const branchIds=activeBranchId
    ? new Set(projectBranch(model,activeBranchId,schemaId).nodes.map(node=>node.id))
    : null;
  const layerIds=new Set(projectLayers(model,null,schemaId).nodes.map(node=>node.id));
  const nodes=base.nodes.filter(node=>
    (!branchIds||branchIds.has(node.id)) && layerIds.has(node.id)
  );
  const visibleIds=new Set(nodes.map(node=>node.id));
  return {
    nodes,
    relationships:base.relationships.filter(relation=>
      visibleIds.has(relation.fromId)&&visibleIds.has(relation.toId)
    )
  };
}
function visibleNodes(){
  return currentProjection().nodes.filter(node => $("showArchived").checked || !isArchived(node));
}
function renderBreadcrumbs(){
  const host=$("breadcrumbs");
  if(!host)return;
  host.replaceChildren();
  const path=getSchemaPath(model,schemaId);
  path.forEach((item,index)=>{
    if(index){
      const separator=document.createElement("span");
      separator.className="breadcrumb-separator";
      separator.textContent="›";
      host.appendChild(separator);
    }
    const button=document.createElement("button");
    button.className="breadcrumb"+(index===path.length-1?" current":"");
    button.textContent=item.name;
    button.disabled=index===path.length-1;
    button.addEventListener("click",()=>navigateToSchema(item.schemaId));
    host.appendChild(button);
  });
  $("navBack").disabled=navigationStack.length===0;
}
function renderFlowView(visibleIds){
  const host=$("treeView");
  const projection=currentProjection();
  const flowProjection=projectFlow(model,schemaId);
  const flowRelations=flowProjection.relationships;
  const relationByNode=new Map();
  flowRelations.forEach(relation=>{
    if(!relationByNode.has(relation.fromId))relationByNode.set(relation.fromId,[]);
    relationByNode.get(relation.fromId).push(relation);
  });
  const wrap=document.createElement("div");
  wrap.className="flow-list";
  projection.nodes.filter(node=>visibleIds.has(node.id)).forEach((node,index)=>{
    const card=document.createElement("article");
    card.className="flow-card"+(selectedIds.has(node.id)?" selected":"");
    card.dataset.nodeId=node.id;
    const title=document.createElement("strong");
    title.textContent=(index+1)+". "+(node.content||"Без названия");
    const meta=document.createElement("div");
    meta.className="hint";
    const outgoing=relationByNode.get(node.id)||[];
    const incoming=flowRelations.filter(relation=>relation.toId===node.id).length;
    meta.textContent="Входящих: "+incoming+" · исходящих: "+outgoing.length;
    card.append(title,meta);
    outgoing.forEach(relation=>{
      const target=nodeById(relation.toId);
      const link=document.createElement("div");
      link.className="flow-link";
      link.textContent="→ "+(relation.label||relation.type)+" → "+(target?.content||relation.toId);
      card.appendChild(link);
    });
    card.addEventListener("click",event=>toggleNodeSelection(node.id,event.ctrlKey||event.metaKey||event.shiftKey));
    card.addEventListener("dblclick",()=>enterNodeContents(node.id));
    wrap.appendChild(card);
  });
  host.replaceChildren(wrap);
}
function renderLayersView(visibleIds){
  const host=$("treeView");
  const projection=currentProjection();
  const wrap=document.createElement("div");
  wrap.className="layer-view";
  const groups=[
    {id:null,name:"Общие элементы",nodes:projection.nodes.filter(node=>!node.layerIds?.length)}
  ];
  model.layers.filter(layer=>layer.visible!==false).forEach(layer=>{
    groups.push({
      id:layer.id,name:layer.name,
      nodes:projection.nodes.filter(node=>(node.layerIds||[]).includes(layer.id))
    });
  });
  groups.forEach(group=>{
    const section=document.createElement("section");
    section.className="layer-group";
    const heading=document.createElement("h3");
    heading.textContent=group.name+" · "+group.nodes.length;
    section.appendChild(heading);
    group.nodes.filter(node=>visibleIds.has(node.id)).forEach(node=>{
      const button=document.createElement("button");
      button.className="layer-node"+(selectedIds.has(node.id)?" selected":"");
      button.dataset.nodeId=node.id;
      button.textContent=node.content||"Без названия";
      button.addEventListener("click",event=>toggleNodeSelection(node.id,event.ctrlKey||event.metaKey||event.shiftKey));
      button.addEventListener("dblclick",()=>enterNodeContents(node.id));
      section.appendChild(button);
    });
    wrap.appendChild(section);
  });
  host.replaceChildren(wrap);
}
function renderTextView(visibleIds){
  const host=$("treeView");
  const wrap=document.createElement("div");
  wrap.className="text-outline";
  const append=(parent,node,depth=0)=>{
    if(!visibleIds.has(node.id)||isArchived(node)&&!$("showArchived").checked)return;
    const line=document.createElement("div");
    line.className="text-outline-line"+(selectedIds.has(node.id)?" selected":"");
    line.dataset.nodeId=node.id;
    line.style.paddingLeft=(depth*22)+"px";
    line.textContent=(node.content||"Без названия");
    line.tabIndex=0;
    line.addEventListener("click",event=>toggleNodeSelection(node.id,event.ctrlKey||event.metaKey||event.shiftKey));
    line.addEventListener("dblclick",()=>enterNodeContents(node.id));
    parent.appendChild(line);
    (node.children||[]).forEach(child=>append(parent,child,depth+1));
  };
  projectTree(model,schemaId).forEach(node=>append(wrap,node));
  host.replaceChildren(wrap);
}
function renderSliceControls(){
  const branchSelect=$("branchFilter");
  if(!branchSelect)return;
  branchSelect.innerHTML=[
    '<option value="">Все ветви</option>',
    ...model.branches.map(branch=>{
      const base=model.branches.find(item=>item.id===branch.baseBranchId);
      const label=branch.name+(base?" ← "+base.name:"");
      return '<option value="'+escapeHtml(branch.id)+'">'+escapeHtml(label)+'</option>';
    })
  ].join("");
  branchSelect.value=activeBranchId||"";
  const layerHost=$("layerFilters");
  layerHost.replaceChildren();
  if(!model.layers.length){
    const empty=document.createElement("div");
    empty.className="hint";
    empty.textContent="Слоёв пока нет";
    layerHost.appendChild(empty);
    return;
  }
  model.layers.forEach(layer=>{
    const label=document.createElement("label");
    label.className="checkline layer-toggle";
    const input=document.createElement("input");
    input.type="checkbox";
    input.checked=layer.visible!==false;
    input.dataset.layerId=layer.id;
    input.addEventListener("change",()=>{
      operation(input.checked?"Показать слой":"Скрыть слой",()=>{
        const target=model.layers.find(item=>item.id===layer.id);
        if(target)target.visible=input.checked;
      });
    });
    const name=document.createElement("span");
    name.textContent=layer.name;
    label.append(input,name);
    layerHost.appendChild(label);
  });
}
function setSelection(ids, relationshipId = null){
  selectedIds = new Set(ids);
  selectedRelationshipId = relationshipId;
  updateSelectionUI();
}
function toggleNodeSelection(id, additive){
  if(!additive){ setSelection([id]); return; }
  if(selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  selectedRelationshipId = null;
  updateSelectionUI();
}
function updateSelectionUI(){
  document.querySelectorAll("[data-node-id]").forEach(element => {
    element.classList.toggle("selected", selectedIds.has(element.dataset.nodeId));
  });
  document.querySelectorAll("[data-relationship-id]").forEach(element => {
    element.classList.toggle("selected", selectedRelationshipId === element.dataset.relationshipId);
  });
  $("selectionStatus").textContent = selectedRelationshipId
    ? "ВЫДЕЛЕНА СВЯЗЬ"
    : selectedIds.size ? selectedIds.size + " ВЫДЕЛЕНО" : "НИЧЕГО НЕ ВЫДЕЛЕНО";
  $("undo").disabled = !history.canUndo;
  $("redo").disabled = !history.canRedo;
  $("linkSelected").disabled = selectedIds.size < 2;
  $("moveToNewSchema").disabled = selectedIds.size === 0;
  $("archiveSelected").disabled = selectedIds.size === 0;
  $("deleteSelected").disabled = selectedIds.size === 0 && !selectedRelationshipId;
  const selectedNodes=[...selectedIds].map(nodeById).filter(Boolean);
  $("archiveSelected").textContent=selectedNodes.length&&selectedNodes.every(isArchived)?"Из архива":"В архив";
  renderInspector();
}
function render(){
  renderSliceControls();
  const schema = activeSchema();
  $("modelName").textContent = model.name || schema.name || "Новая модель";
  const projection=currentProjection();
  $("modelCounts").textContent = projection.nodes.length + " / " + currentNodes().length + " УЗЛОВ · " + projection.relationships.length + " СВЯЗЕЙ";
  $("graphView").hidden = currentView !== "graph";
  $("treeView").hidden = !["tree","flow","text","layers"].includes(currentView);
  $("viewCaption").textContent = ({
    graph:"Сеть · масштаб холста не меняет уровень смысла",
    tree:"Иерархия · состав и вложенность",
    flow:"Поток · последовательность связей и переходов",
    text:"Текст · структура модели без геометрии",
    layers:"Слои · смысловые срезы одной модели"
  })[currentView];
  renderBreadcrumbs();
  $("zoomControls").hidden=currentView!=="graph";
  document.querySelectorAll("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === currentView));
  if(currentView === "graph") renderGraph();
  else renderTree();
  $("zoomValue").textContent=Math.round(currentZoom()*100)+"%";
  updateSelectionUI();
  saveLocal();
}
function drawEdges(projection, overrides){
  const svg = $("edges");
  svg.replaceChildren();
  const positions = new Map();
  projection.nodes.forEach((node,index) => positions.set(node.id, positionOf(node,index,overrides)));
  const visibleIds = new Set(projection.nodes.filter(node => $("showArchived").checked || !isArchived(node)).map(node=>node.id));
  for(const relation of projection.relationships){
    if(!visibleIds.has(relation.fromId) || !visibleIds.has(relation.toId)) continue;
    const a = positions.get(relation.fromId), b = positions.get(relation.toId);
    if(!a || !b) continue;
    const x1=a.x+a.width/2, y1=a.y+a.height/2, x2=b.x+b.width/2, y2=b.y+b.height/2;
    const group=document.createElementNS("http://www.w3.org/2000/svg","g");
    group.dataset.relationshipId=relation.id;
    const line=document.createElementNS("http://www.w3.org/2000/svg","path");
    line.setAttribute("d","M "+x1+" "+y1+" L "+x2+" "+y2);
    line.setAttribute("class","edge"+(selectedRelationshipId===relation.id?" selected":""));
    line.style.pointerEvents="stroke";
    line.addEventListener("click",event=>{
      event.stopPropagation();
      setSelection([],relation.id);
    });
    group.appendChild(line);
    if(relation.label || relation.type){
      const label=document.createElementNS("http://www.w3.org/2000/svg","text");
      label.setAttribute("x",(x1+x2)/2);
      label.setAttribute("y",(y1+y2)/2-7);
      label.setAttribute("text-anchor","middle");
      label.setAttribute("class","edge-label");
      label.textContent=relation.label || relation.type;
      group.appendChild(label);
    }
    svg.appendChild(group);
  }
}
function renderGraph(){
  const projection=currentProjection();
  $("graphBoard").style.zoom=String(currentZoom());
  const nodes=projection.nodes.filter(node => $("showArchived").checked || !isArchived(node));
  const positions=nodes.map((node,index)=>positionOf(node,index));
  const maxX=Math.max(1600,...positions.map(p=>p.x+p.width+120));
  const maxY=Math.max(1100,...positions.map(p=>p.y+p.height+120));
  $("graphBoard").style.width=maxX+"px";
  $("graphBoard").style.height=maxY+"px";
  $("edges").setAttribute("width",maxX);
  $("edges").setAttribute("height",maxY);
  drawEdges({ ...projection, nodes },null);
  const layer=$("nodeLayer");
  layer.replaceChildren();
  nodes.forEach((node,index)=>{
    const p=positionOf(node,index);
    const card=document.createElement("article");
    card.className="node-card"+(selectedIds.has(node.id)?" selected":"")+(isArchived(node)?" archived":"");
    card.dataset.nodeId=node.id;
    card.style.left=p.x+"px";
    card.style.top=p.y+"px";
    card.style.width=p.width+"px";
    card.style.minHeight=p.height+"px";
    const head=document.createElement("div");
    head.className="node-head";
    head.innerHTML="<span>"+escapeHtml(node.type)+"</span><span>"+(isArchived(node)?"АРХИВ":"")+"</span>";
    const title=document.createElement("div");
    title.className="node-title";
    title.textContent=node.content || "Без названия";
    const meta=document.createElement("div");
    meta.className="node-meta";
    meta.textContent=node.id;
    const summary=getNestedSummary(model,node.id);
    if(summary){
      const aggregate=document.createElement("span");
      aggregate.className="aggregate";
      aggregate.textContent="Внутри "+summary.nodeCount+" · связей "+summary.relationshipCount;
      meta.appendChild(aggregate);
    }
    card.append(head,title,meta);
    card.addEventListener("pointerdown",event=>startGraphDrag(event,node.id));
    card.addEventListener("dblclick",()=>enterNodeContents(node.id));
    layer.appendChild(card);
  });
  if(!nodes.length) showGraphEmpty();
  else document.querySelector(".empty-state")?.remove();
}
function showGraphEmpty(){
  if(document.querySelector(".empty-state")) return;
  const empty=document.createElement("div");
  empty.className="empty-state";
  empty.innerHTML="<strong>Модель пока пуста</strong>Добавьте узел или импортируйте существующую схему";
  $("graphBoard").appendChild(empty);
}
function startGraphDrag(event,nodeId){
  if(event.button!==0) return;
  event.preventDefault();
  const additive=event.ctrlKey||event.metaKey||event.shiftKey;
  if(additive){
    toggleNodeSelection(nodeId,true);
    if(!selectedIds.has(nodeId)) return;
  }else if(!selectedIds.has(nodeId)){
    setSelection([nodeId]);
  }
  selectedRelationshipId=null;
  const startX=event.clientX,startY=event.clientY;
  const projection=projectGraph(model,schemaId);
  const selected=[...selectedIds].map((id,index)=>{
    const node=projection.nodes.find(item=>item.id===id);
    return node?{id,...positionOf(node,Math.max(0,projection.nodes.indexOf(node)))}:null;
  }).filter(Boolean);
  let moved=false;
  let lastX=startX,lastY=startY;
  const move=moveEvent=>{
    lastX=moveEvent.clientX;lastY=moveEvent.clientY;
    const dx=(lastX-startX)/currentZoom(),dy=(lastY-startY)/currentZoom();
    if(Math.abs(dx)+Math.abs(dy)>3) moved=true;
    if(!moved) return;
    const overrides=new Map(selected.map(item=>[item.id,{...item,x:item.x+dx,y:item.y+dy}]));
    selected.forEach(item=>{
      const card=document.querySelector('.node-card[data-node-id="'+CSS.escape(item.id)+'"]');
      if(card){card.style.left=(item.x+dx)+"px";card.style.top=(item.y+dy)+"px";}
    });
    drawEdges(projection,overrides);
  };
  const up=()=>{
    window.removeEventListener("pointermove",move);
    window.removeEventListener("pointerup",up);
    if(moved){
      const dx=(lastX-startX)/currentZoom(),dy=(lastY-startY)/currentZoom();
      const placements=selected.map(item=>({id:item.id,x:item.x+dx,y:item.y+dy}));
      operation("Переместить на холсте",()=>moveNodesOnCanvas(model,schemaId,placements));
    }else updateSelectionUI();
  };
  window.addEventListener("pointermove",move);
  window.addEventListener("pointerup",up);
}
function startMarqueeSelection(event){
  if(event.button!==0 || currentView!=="graph")return;
  const board=$("graphBoard");
  const additive=event.ctrlKey||event.metaKey||event.shiftKey;
  if(!board.contains(event.target)){
    if(!additive)setSelection([]);
    return;
  }
  event.preventDefault();
  const startX=event.clientX,startY=event.clientY;
  const initial=new Set(additive?selectedIds:[]);
  const marquee=document.createElement("div");
  marquee.className="selection-marquee";
  marquee.hidden=true;
  board.appendChild(marquee);
  let lastX=startX,lastY=startY,moved=false;
  const draw=moveEvent=>{
    lastX=moveEvent.clientX;lastY=moveEvent.clientY;
    if(Math.abs(lastX-startX)+Math.abs(lastY-startY)>4)moved=true;
    if(!moved)return;
    const rect=board.getBoundingClientRect();
    const zoom=currentZoom();
    const left=Math.min(startX,lastX),top=Math.min(startY,lastY);
    const width=Math.abs(lastX-startX),height=Math.abs(lastY-startY);
    marquee.hidden=false;
    marquee.style.left=((left-rect.left)/zoom)+"px";
    marquee.style.top=((top-rect.top)/zoom)+"px";
    marquee.style.width=(width/zoom)+"px";
    marquee.style.height=(height/zoom)+"px";
  };
  const finish=()=>{
    window.removeEventListener("pointermove",draw);
    window.removeEventListener("pointerup",finish);
    window.removeEventListener("pointercancel",finish);
    if(moved){
      const left=Math.min(startX,lastX),right=Math.max(startX,lastX);
      const top=Math.min(startY,lastY),bottom=Math.max(startY,lastY);
      const hits=[...$("nodeLayer").querySelectorAll(".node-card")].filter(card=>{
        const rect=card.getBoundingClientRect();
        return rect.right>=left&&rect.left<=right&&rect.bottom>=top&&rect.top<=bottom;
      }).map(card=>card.dataset.nodeId);
      setSelection([...new Set([...initial,...hits])]);
      notify(hits.length+" блок(а) выделено рамкой");
    }else{
      setSelection([...initial]);
    }
    marquee.remove();
  };
  window.addEventListener("pointermove",draw);
  window.addEventListener("pointerup",finish);
  window.addEventListener("pointercancel",finish);
}

function moveSelectionToNewSchema(){
  const ids=[...selectedIds];
  if(!ids.length)return;
  const name=prompt("Название новой схемы","Выделенная часть");
  if(!name?.trim())return;
  const projection=projectGraph(model,schemaId);
  const positions=Object.fromEntries(ids.map(id=>{
    const node=projection.nodes.find(item=>item.id===id);
    return node?[id,positionOf(node,projection.nodes.indexOf(node))]:null;
  }).filter(Boolean));
  const result=operation("Перенести выделенное в новую схему",()=>moveNodesToNewSchema(
    model,ids,{name:name.trim(),positions}
  ));
  if(!result)return;
  navigationStack.push({
    schemaId,selectedIds:ids,currentView,
    scrollLeft:$("stageBody").scrollLeft,scrollTop:$("stageBody").scrollTop
  });
  schemaId=result.schema.id;
  setSelection(result.movedNodeIds);
  render();
  notify("Перенесено в новую схему: "+result.schema.name);
}

function renderTree(){
  const visibleIds=new Set(currentProjection().nodes.map(node=>node.id));
  const keepCurrentSchema=node=>({...node,children:(node.children||[])
    .filter(child=>child.schemaId===schemaId&&visibleIds.has(child.id))
    .map(keepCurrentSchema)});
  const tree=projectTree(model,schemaId)
    .filter(node=>visibleIds.has(node.id))
    .map(keepCurrentSchema);
  const root=document.createElement("ul");
  root.className="tree-root";
  if(currentView==="flow") return renderFlowView(visibleIds);
  if(currentView==="text") return renderTextView(visibleIds);
  if(currentView==="layers") return renderLayersView(visibleIds);
  const appendNode=(parent,node)=>{
    if(isArchived(node)&&!$("showArchived").checked) return;
    const item=document.createElement("li");
    item.className="tree-item";
    const button=document.createElement("button");
    button.className="tree-node"+(selectedIds.has(node.id)?" selected":"")+(isArchived(node)?" archived":"");
    button.dataset.nodeId=node.id;
    const kind=document.createElement("span");kind.className="kind";kind.textContent=node.type;
    const label=document.createElement("span");label.className="node-label";label.textContent=node.content||"Без названия";
    const id=document.createElement("span");id.className="node-id";id.textContent=node.id;
    button.append(kind,label,id);
    button.addEventListener("click",event=>toggleNodeSelection(node.id,event.ctrlKey||event.metaKey||event.shiftKey));
    button.addEventListener("dblclick",()=>enterNodeContents(node.id));
    item.appendChild(button);
    if(node.children?.length){
      const list=document.createElement("ul");
      node.children.forEach(child=>appendNode(list,child));
      item.appendChild(list);
    }
    parent.appendChild(item);
  };
  tree.forEach(node=>appendNode(root,node));
  const host=$("treeView");
  host.replaceChildren(root);
  if(!root.childElementCount){
    const empty=document.createElement("div");
    empty.className="inspector-empty";
    empty.textContent="В этой схеме пока нет узлов. Создайте первый узел или импортируйте JSON.";
    host.appendChild(empty);
  }
}
let branchMembershipChanged=false;
let layerMembershipChanged=false;
function renderInspector(){
  const host=$("inspectorContent");
  if(selectedRelationshipId){
    const relation=model.relationships.find(item=>item.id===selectedRelationshipId);
    if(!relation){selectedRelationshipId=null;return renderInspector();}
    host.innerHTML=`
      <div class="inspector-head"><h2>Свойства связи</h2><span>${escapeHtml(relation.id)}</span></div>
      <div class="field"><label>Тип связи</label><input id="relType" value="${escapeHtml(relation.type)}"></div>
      <div class="field"><label>Подпись</label><input id="relLabel" value="${escapeHtml(relation.label)}"></div>
      <div class="field"><label>Направление</label><select id="relDirection">
        <option value="directed" ${relation.direction==="directed"?"selected":""}>Направленная</option>
        <option value="bidirectional" ${relation.direction==="bidirectional"?"selected":""}>Двусторонняя</option>
        <option value="undirected" ${relation.direction==="undirected"?"selected":""}>Без направления</option>
      </select></div>
      <div class="hint">От: ${escapeHtml(nodeById(relation.fromId)?.content||relation.fromId)}<br>К: ${escapeHtml(nodeById(relation.toId)?.content||relation.toId)}<br>Происхождение: ${escapeHtml(relation.provenance?.kind||"manual")}${relation.provenance?.sourcePath?" · "+escapeHtml(relation.provenance.sourcePath):""}${relation.provenance?.note?"<br>"+escapeHtml(relation.provenance.note):""}</div>
      <div class="inspector-actions"><button id="saveRelation" class="primary">Применить</button><button id="removeRelation" class="danger">Удалить</button></div>`;
    $("saveRelation").addEventListener("click",()=>{
      operation("Изменить связь",()=>updateRelationship(model,relation.id,{
        type:$("relType").value,label:$("relLabel").value,direction:$("relDirection").value
      }));
    });
    $("removeRelation").addEventListener("click",()=>{
      operation("Удалить связь",()=>deleteRelationship(model,relation.id));
      setSelection([]);
    });
    return;
  }
  const ids=[...selectedIds];
  const nodes=ids.map(nodeById).filter(Boolean);
  if(!nodes.length){
    host.innerHTML=`
      <div class="inspector-head"><h2>Инспектор</h2><span>МОДЕЛЬ</span></div>
      <div class="inspector-empty">Выберите узел или связь. Здесь редактируются смысловые свойства, вложенность, происхождение и членство в ветвях/слоях.</div>
      <div class="divider"></div>
      <div class="section-title">Связи схемы</div>
      <div class="related-list" id="allRelations"></div>`;
    const list=$("allRelations");
    currentRelations().forEach(relation=>{
      const button=document.createElement("button");
      button.textContent=(relation.label||relation.type)+" · "+relation.fromId+" → "+relation.toId;
      button.addEventListener("click",()=>setSelection([],relation.id));
      list.appendChild(button);
    });
    return;
  }
  const first=nodes[0];
  const sharedBranchIds=model.branches.filter(branch=>nodes.every(node=>(node.branchIds||[]).includes(branch.id))).map(branch=>branch.id);
  const sharedLayerIds=model.layers.filter(layer=>nodes.every(node=>(node.layerIds||[]).includes(layer.id))).map(layer=>layer.id);
  const sameParent=nodes.every(node=>node.parentId===first.parentId);
  const parentValue=sameParent?(first.parentId||""):"__mixed__";
  const containers=currentNodes().filter(node=>node.type==="container"&&!ids.includes(node.id));
  const parentOptions=[
    `<option value="" ${parentValue===""?"selected":""}>Корень схемы</option>`,
    ...(parentValue==="__mixed__"?[`<option value="__mixed__" selected disabled>Разные родители</option>`]:[]),
    ...containers.map(node=>`<option value="${escapeHtml(node.id)}" ${parentValue===node.id?"selected":""}>${escapeHtml(node.content||node.id)}</option>`)
  ].join("");
  const branchOptions=model.branches.map(branch=>{
    const base=model.branches.find(item=>item.id===branch.baseBranchId);
    const label=branch.name+(base?" ← "+base.name:"");
    return `<option value="${escapeHtml(branch.id)}" ${sharedBranchIds.includes(branch.id)?"selected":""}>${escapeHtml(label)}</option>`;
  }).join("");
  const layerOptions=model.layers.map(layer=>`<option value="${escapeHtml(layer.id)}" ${sharedLayerIds.includes(layer.id)?"selected":""}>${escapeHtml(layer.name)}</option>`).join("");
  const related=model.relationships.filter(relation=>ids.includes(relation.fromId)||ids.includes(relation.toId));
  const single=nodes.length===1;
  const currentTags=Array.isArray(first.attributes?.tags)?first.attributes.tags:[];
  host.innerHTML=`
    <div class="inspector-head"><h2>${single?"Свойства узла":"Групповое редактирование"}</h2><span>${nodes.length} ОБЪЕКТ(А)</span></div>
    ${single?`
      <div class="field"><label>Название / содержимое</label><input id="nodeContent" value="${escapeHtml(first.content)}"></div>
      <div class="field"><label>Описание</label><textarea id="nodeDescription">${escapeHtml(first.attributes?.description||"")}</textarea></div>
      <div class="field"><label>Метки</label><input id="nodeTags" value="${escapeHtml(currentTags.join(", "))}" placeholder="важно, проверить"></div>
      <div class="field"><label>Тип узла</label><select id="nodeType">${["note","container","question","idea","task","source","code"].map(type=>`<option value="${type}" ${first.type===type?"selected":""}>${type}</option>`).join("")}</select></div>
    `:`<div class="inspector-empty">Поля ниже применяются ко всем ${nodes.length} выбранным узлам. Пустые поля названия и описания оставляют значения без изменений.</div><div class="field"><label>Задать название всей группе</label><input id="groupContent" placeholder="Оставить без изменений"></div><div class="field"><label>Задать описание всей группе</label><textarea id="groupDescription" placeholder="Оставить без изменений"></textarea></div>`}
    <div class="field"><label>Родитель · иерархия</label><select id="nodeParent">${parentOptions}</select><small>Это меняет parentId. Координаты на холсте остаются прежними.</small></div>
    <div class="field"><label>Происхождение</label><select id="provenanceKind">
      <option value="manual" ${first.provenance?.kind==="manual"?"selected":""}>Добавлено человеком</option>
      <option value="imported" ${first.provenance?.kind==="imported"?"selected":""}>Импортировано</option>
      <option value="derived" ${first.provenance?.kind==="derived"?"selected":""}>Вычислено</option>
    </select></div>
    <div class="field"><label>Путь источника</label><input id="sourcePath" value="${escapeHtml(first.provenance?.sourcePath||"")}" placeholder="src/module/file.js"></div>
    <div class="field"><label>Примечание к происхождению</label><input id="provenanceNote" value="${escapeHtml(first.provenance?.note||"")}"></div>
    <div class="field"><label>Ветви</label><select id="branchMembership" multiple>${branchOptions}</select>${model.branches.length?"":"<small>Ветвей пока нет — добавьте их слева.</small>"}</div>
    <div class="field"><label>Слои</label><select id="layerMembership" multiple>${layerOptions}</select>${model.layers.length?"":"<small>Слоёв пока нет — добавьте их слева.</small>"}</div>
    <div class="inspector-actions"><button id="applyNodeChanges" class="primary">Применить</button><button id="focusSelection">Показать</button></div>
    ${single&&schemaForNode(first.id)?`<button id="enterContents" class="primary" style="width:100%;margin-top:7px">Открыть содержимое →</button>`:""}
    <div class="divider"></div>
    <div class="section-title">Связи выбранных узлов</div>
    <div class="related-list" id="relatedRelations"></div>
    <div class="hint">ID остаются стабильными. Перемещение в иерархии не меняет размещение на холсте.</div>`;
  branchMembershipChanged=false;
  layerMembershipChanged=false;
  $("branchMembership").addEventListener("change",()=>branchMembershipChanged=true);
  $("layerMembership").addEventListener("change",()=>layerMembershipChanged=true);
  $("applyNodeChanges").addEventListener("click",()=>{
    const patch={};
    const nextProvenance={kind:$("provenanceKind").value,sourcePath:$("sourcePath").value.trim(),note:$("provenanceNote").value.trim()};
    const currentProvenance=first.provenance||{kind:"manual"};
    if(nextProvenance.kind!==currentProvenance.kind || nextProvenance.sourcePath!==(currentProvenance.sourcePath||"") || nextProvenance.note!==(currentProvenance.note||"")) patch.provenance=nextProvenance;
    if(branchMembershipChanged) patch.branchIds=[...$("branchMembership").selectedOptions].map(option=>option.value);
    if(layerMembershipChanged) patch.layerIds=[...$("layerMembership").selectedOptions].map(option=>option.value);
    if(single){
      const nextContent=$("nodeContent").value;
      const nextType=$("nodeType").value;
      const nextDescription=$("nodeDescription").value;
      const nextTags=$("nodeTags").value.split(",").map(tag=>tag.trim()).filter(Boolean);
      if(nextContent!==first.content) patch.content=nextContent;
      if(nextType!==first.type) patch.type=nextType;
      if(nextDescription!==(first.attributes?.description||"") || JSON.stringify(nextTags)!==JSON.stringify(currentTags)){
        patch.attributes={description:nextDescription,tags:nextTags};
      }
    }else{
      const groupContent=$("groupContent").value;
      const groupDescription=$("groupDescription").value;
      if(groupContent.trim()) patch.content=groupContent;
      if(groupDescription.trim()) patch.attributes={description:groupDescription};
    }
    const parent=$("nodeParent").value;
    operation("Изменить свойства узлов",()=>{
      updateNodes(model,ids,patch);
      if(parent!=="__mixed__" && parent!==parentValue){
        moveNodesInHierarchy(model,ids,parent||null);
      }
    });
  });
  $("enterContents")?.addEventListener("click",()=>enterNodeContents(first.id));
  $("focusSelection").addEventListener("click",()=>{
    if(currentView==="graph"){
      const firstCard=document.querySelector('.node-card[data-node-id="'+CSS.escape(ids[0])+'"]');
      firstCard?.scrollIntoView({behavior:"smooth",block:"center",inline:"center"});
    }else{
      const firstTree=document.querySelector('.tree-node[data-node-id="'+CSS.escape(ids[0])+'"]');
      firstTree?.scrollIntoView({behavior:"smooth",block:"center"});
    }
  });
  const relationList=$("relatedRelations");
  related.forEach(relation=>{
    const button=document.createElement("button");
    const incoming=ids.includes(relation.toId)&&!ids.includes(relation.fromId);
    const from=nodeById(relation.fromId),to=nodeById(relation.toId);
    const source=from?.content||relation.fromId,target=to?.content||relation.toId;
    button.textContent=(incoming?"← Входящая · ":"Исходящая · ")+(relation.label||relation.type)+" · "+source+" → "+target;
    button.title="Происхождение: "+(relation.provenance?.kind||"manual")+(relation.provenance?.sourcePath?" · "+relation.provenance.sourcePath:"");
    button.addEventListener("click",()=>setSelection([],relation.id));
    relationList.appendChild(button);
  });
}
function createAtNextPosition(){
  const index=currentNodes().length;
  return {x:100+(index%3)*300,y:100+Math.floor(index/3)*210};
}
function addOne(type="note"){
  let created=[];
  const position=createAtNextPosition();
  const result=operation(type==="container"?"Создать контейнер":"Создать узел",()=>{
    created=createNodes(model,[{type,content:type==="container"?"Новый контейнер":"Новый узел"}],{
      schemaId,positions:[position]
    });
    return created;
  });
  if(result){setSelection(created.map(node=>node.id));}
}
function importDocument(){
  const source=$("documentInput").value;
  let parsed;
  try{ parsed=parseTextDocument(source); }
  catch(error){ notify("Разбор не выполнен: "+error.message); return; }
  if(!parsed.blocks.length){ notify("В тексте не найдено ни одного блока"); return; }
  const created=operation("Импорт документа в схему",()=>{
    const inputs=parsed.blocks.map((block,index)=>({
      content:block.text,
      type:block.type,
      schemaId,
      parentId:block.parentIndex===null?activeSchema().parentNodeId||null:null,
      provenance:{kind:"imported",note:"Импортировано из текста"}
    }));
    const nodes=createNodes(model,inputs,{schemaId});
    parsed.blocks.forEach((block,index)=>{
      if(block.parentIndex!==null) nodes[index].parentId=nodes[block.parentIndex].id;
    });
    parsed.links.forEach(link=>{
      connectNodes(model,[nodes[link.fromIndex].id,nodes[link.toIndex].id],{
        type:"depends_on",direction:"directed",label:link.label||"связано",
        provenance:{kind:"derived",note:"Связь извлечена из строки со стрелкой"}
      });
    });
    return nodes;
  });
  if(!created)return;
  setSelection(created.map(node=>node.id));
  $("documentInput").value="";
  const unresolved=parsed.unresolved.length;
  notify("Создано блоков: "+created.length+" · связей: "+parsed.links.length+(unresolved?" · не разобрано связей: "+unresolved:""));
  if(unresolved) alert("Некоторые связи не созданы:\n"+parsed.unresolved.map(item=>item.from+" → "+item.to+" — "+item.reason).join("\n"));
}

function createBulk(){
  const lines=$("bulkInput").value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(!lines.length){notify("Введите хотя бы одну непустую строку");return;}
  const start=currentNodes().length;
  const positions=lines.map((_,index)=>({
    x:100+((start+index)%3)*300,
    y:100+Math.floor((start+index)/3)*210
  }));
  let created=[];
  const result=operation("Создать "+lines.length+" узлов",()=>{
    created=createNodes(model,lines.map(content=>({content})),{schemaId,positions});
    return created;
  });
  if(result){$("bulkInput").value="";setSelection(created.map(node=>node.id));}
}
function createLink(){
  if(selectedIds.size<2){notify("Выделите минимум два узла");return;}
  const ids=[...selectedIds];
  const result=operation("Связать выделенные узлы",()=>connectNodes(model,ids,{type:"related",label:""}));
  if(result && result.length)setSelection(ids);
  else if(result)notify("Такие связи уже существуют");
}
function toggleArchive(){
  const nodes=[...selectedIds].map(nodeById).filter(Boolean);
  if(!nodes.length)return;
  const archive=nodes.some(node=>!isArchived(node));
  operation(archive?"Архивировать узлы":"Вернуть узлы из архива",()=>archiveNodes(model,nodes.map(node=>node.id),archive));
  $("archiveSelected").textContent=archive?"Из архива":"В архив";
}
function removeSelected(){
  if(selectedRelationshipId){
    const id=selectedRelationshipId;
    operation("Удалить связь",()=>deleteRelationship(model,id));
    setSelection([]);
    return;
  }
  if(!selectedIds.size)return;
  if(!confirm("Удалить выбранные узлы и их вложенные элементы? Это действие можно отменить."))return;
  const ids=[...selectedIds];
  operation("Удалить узлы",()=>deleteNodes(model,ids));
  setSelection([]);
}
function exportModel(){
  try{
    const data=serializeModel(model);
    const blob=new Blob([data],{type:"application/json;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;link.download=(model.name||"ploskost-model").replace(/[^\p{L}\p{N}_-]+/gu,"_")+".json";
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    notify("JSON экспортирован");
  }catch(error){notify("Экспорт не выполнен: "+error.message);}
}
function exportHtml(){
  try{
    const html=createStandaloneHtml(model);
    const blob=new Blob([html],{type:"text/html;charset=utf-8"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.href=url;
    link.download=(model.name||"ploskost-model").replace(/[^\p{L}\p{N}_-]+/gu,"_")+".html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    notify("Автономный HTML экспортирован");
  }catch(error){notify("HTML экспорт не выполнен: "+error.message);}
}
async function importFile(file){
  try{
    const parsed=JSON.parse(await file.text());
    const imported=parsed.modelVersion===1?deserializeModel(parsed):fromLegacyScheme(parsed);
    const validation=validateModel(imported);
    if(!validation.valid)throw new Error(validation.errors.map(item=>item.message).join("; "));
    model=imported;
    history=createOperationHistory(model);
    schemaId=model.schemas[0].id;
    activeBranchId=null;
    navigationStack=[];
    currentView="graph";
    setSelection([]);
    render();
    notify("Модель импортирована");
  }catch(error){notify("Импорт не выполнен: "+error.message);}
}
function newModel(){
  if(!confirm("Создать новую пустую модель? Текущая модель будет заменена в локальном хранилище. Перед этим экспортируйте её, если нужна копия."))return;
  model=createCanonicalModel("Новая модель");
  history=createOperationHistory(model);
  schemaId=model.schemas[0].id;
  activeBranchId=null;
  navigationStack=[];
  currentView="graph";
  setSelection([]);
  render();
  notify("Создана новая модель");
}
function addNamedCollection(kind){
  const name=prompt(kind==="branch"?"Название новой ветви":"Название нового слоя",kind==="branch"?"Новая ветвь":"Новый слой");
  if(!name?.trim())return;
  let baseBranchId=null;
  if(kind==="branch"&&model.branches.length){
    const choices=["0 — Независимая ветвь",...model.branches.map((item,index)=>(index+1)+" — "+item.name)].join(" | ");
    const answer=prompt("Базовая ветвь (номер; 0 — независимая): "+choices,"0");
    if(answer===null)return;
    const index=Number(answer);
    if(!Number.isInteger(index)||index<0||index>model.branches.length){
      notify("Неизвестный номер базовой ветви");
      return;
    }
    baseBranchId=index===0?null:model.branches[index-1].id;
  }
  operation(kind==="branch"?"Создать ветвь":"Создать слой",()=>{
    if(kind==="branch"){
      const created=createBranch(model,{name:name.trim(),baseBranchId});
      activeBranchId=created.id;
    }else createLayer(model,{name:name.trim()});
  });
}
function undo(){
  const label=history.undo();
  if(!label){notify("Нечего отменять");return;}
  render();notify("Отменено: "+label);
}
function redo(){
  const label=history.redo();
  if(!label){notify("Нечего повторять");return;}
  render();notify("Повторено: "+label);
}

$("newModel").addEventListener("click",newModel);
$("openModel").addEventListener("click",()=>$("fileInput").click());
$("exportModel").addEventListener("click",exportModel);
$("exportHtml")?.addEventListener("click",exportHtml);
$("fileInput").addEventListener("change",event=>{
  const file=event.target.files?.[0];
  if(file)importFile(file);
  event.target.value="";
});
$("addNode").addEventListener("click",()=>addOne("note"));
$("addContainer").addEventListener("click",()=>addOne("container"));
$("bulkCreate").addEventListener("click",createBulk);
$("importDocument").addEventListener("click",importDocument);
$("linkSelected").addEventListener("click",createLink);
$("moveToNewSchema").addEventListener("click",moveSelectionToNewSchema);
$("selectAll").addEventListener("click",()=>setSelection(visibleNodes().map(node=>node.id)));
$("archiveSelected").addEventListener("click",toggleArchive);
$("deleteSelected").addEventListener("click",removeSelected);
$("undo").addEventListener("click",undo);
$("redo").addEventListener("click",redo);
$("addBranch").addEventListener("click",()=>addNamedCollection("branch"));
$("addLayer").addEventListener("click",()=>addNamedCollection("layer"));
$("branchFilter").addEventListener("change",event=>{
  activeBranchId=event.target.value||null;
  setSelection([]);
  render();
  notify(activeBranchId?"Показана ветвь":"Показаны все ветви");
});
$("showArchived").addEventListener("change",render);
$("zoomIn").addEventListener("click",()=>setZoom(currentZoom()+.1));
$("zoomOut").addEventListener("click",()=>setZoom(currentZoom()-.1));
$("zoomReset").addEventListener("click",()=>setZoom(1));
$("zoomFit").addEventListener("click",fitGraph);
$("navBack").addEventListener("click",()=>{
  const previous=navigationStack.pop();
  if(!previous){notify("Вы уже на верхнем уровне");return;}
  schemaId=previous.schemaId;
  currentView=previous.currentView||currentView;
  selectedIds=new Set((previous.selectedIds||[]).filter(id=>model.nodes.some(node=>node.id===id)));
  selectedRelationshipId=null;
  render();
  $("stageBody").scrollTo({left:previous.scrollLeft||0,top:previous.scrollTop||0,behavior:"auto"});
  notify("Возврат на предыдущий уровень");
});
document.querySelectorAll("[data-view]").forEach(button=>{
  button.addEventListener("click",()=>{
    currentView=button.dataset.view;
    render();
  });
});
$("stageBody").addEventListener("pointerdown",event=>{
  if(currentView!=="graph")return;
  if(event.target.closest?.(".node-card")||event.target.closest?.("[data-relationship-id]"))return;
  startMarqueeSelection(event);
});
window.addEventListener("keydown",event=>{
  const tag=document.activeElement?.tagName;
  const editing=tag==="INPUT"||tag==="TEXTAREA"||tag==="SELECT"||document.activeElement?.isContentEditable;
  if(editing)return;
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="z"){
    event.preventDefault();
    if(event.shiftKey)redo();else undo();
  }else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="y"){
    event.preventDefault();redo();
  }else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="a"){
    event.preventDefault();setSelection(visibleNodes().map(node=>node.id));
  }else if(event.key==="Delete"||event.key==="Backspace"){
    event.preventDefault();removeSelected();
  }else if(event.key==="Escape"){
    setSelection([]);
  }
});

render();

window.ploskostEditor = {
  getRootScheme(){ return toLegacyScheme(model, model.schemas[0].id); },
  getCurrentScheme(){ return toLegacyScheme(model, schemaId); },
  replaceRootScheme(rootScheme){
    const imported=fromLegacyScheme(rootScheme);
    const validation=validateModel(imported);
    if(!validation.valid) throw new Error(validation.errors.map(item=>item.message).join("; "));
    history.execute("Синхронизация текста и модели",()=>{
      for(const key of Object.keys(model)) delete model[key];
      Object.assign(model,imported);
    });
    schemaId=model.schemas.some(item=>item.id===schemaId)?schemaId:model.schemas[0].id;
    activeBranchId=null;
    navigationStack=[];
    currentView="graph";
    setSelection([]);
    render();
    notify("Синхронизация применена");
    return true;
  }
};
