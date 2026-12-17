import { validateModel } from "./model.mjs";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
}[char]));

function wrapText(value, maxChars) {
  const source = String(value ?? "").replace(/\r/g, "");
  const lines = [];
  for (const paragraph of source.split("\n")) {
    const words = paragraph.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (!words.length) { if (source.includes("\n")) lines.push(""); continue; }
    let line = "";
    for (const word of words) {
      if (line && (line + " " + word).length > maxChars) { lines.push(line); line = word; }
      else line = line ? line + " " + word : word;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : ["Без названия"];
}

function boundaryPoint(rect, targetX, targetY) {
  const centerX = rect.x + rect.width / 2, centerY = rect.y + rect.height / 2;
  const dx = targetX - centerX, dy = targetY - centerY;
  if (!dx && !dy) return { x: centerX, y: centerY };
  const scaleX = dx ? (rect.width / 2) / Math.abs(dx) : Infinity;
  const scaleY = dy ? (rect.height / 2) / Math.abs(dy) : Infinity;
  const scale = Math.min(scaleX, scaleY);
  return { x: centerX + dx * scale, y: centerY + dy * scale };
}


const ROUTE_CLEARANCE = 16;
const ROUTE_STUB = 22;
const ROUTE_BEND_COST = 34;

function segmentBlocked(a, b, obstacles) {
  return obstacles.some(rect => {
    if (Math.abs(a.y - b.y) < 0.001) {
      const y = a.y;
      return y > rect.y && y < rect.y + rect.height &&
        Math.max(Math.min(a.x, b.x), rect.x) < Math.min(Math.max(a.x, b.x), rect.x + rect.width);
    }
    if (Math.abs(a.x - b.x) < 0.001) {
      const x = a.x;
      return x > rect.x && x < rect.x + rect.width &&
        Math.max(Math.min(a.y, b.y), rect.y) < Math.min(Math.max(a.y, b.y), rect.y + rect.height);
    }
    return true;
  });
}


function routeSegmentsClear(points, obstacles) {
  for (let i = 1; i < points.length; i++) {
    if (segmentBlocked(points[i - 1], points[i], obstacles)) return false;
  }
  return true;
}

function fallbackOrthogonalRoute(start, end, obstacles, allRects) {
  const minX = Math.min(start.stub.x, end.stub.x, ...allRects.map(rect => rect.x)) - ROUTE_CLEARANCE * 3;
  const maxX = Math.max(start.stub.x, end.stub.x, ...allRects.map(rect => rect.x + rect.width)) + ROUTE_CLEARANCE * 3;
  const minY = Math.min(start.stub.y, end.stub.y, ...allRects.map(rect => rect.y)) - ROUTE_CLEARANCE * 3;
  const maxY = Math.max(start.stub.y, end.stub.y, ...allRects.map(rect => rect.y + rect.height)) + ROUTE_CLEARANCE * 3;
  const candidates = [
    [start.point, start.stub, { x: start.stub.x, y: minY }, { x: end.stub.x, y: minY }, end.stub, end.point],
    [start.point, start.stub, { x: start.stub.x, y: maxY }, { x: end.stub.x, y: maxY }, end.stub, end.point],
    [start.point, start.stub, { x: minX, y: start.stub.y }, { x: minX, y: end.stub.y }, end.stub, end.point],
    [start.point, start.stub, { x: maxX, y: start.stub.y }, { x: maxX, y: end.stub.y }, end.stub, end.point]
  ];
  let best = null;
  for (const candidate of candidates) {
    const compact = [];
    for (const point of candidate) {
      const last = compact.at(-1);
      if (last && last.x === point.x && last.y === point.y) continue;
      if (compact.length >= 2) {
        const a = compact.at(-2), b = compact.at(-1);
        if ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y)) {
          compact[compact.length - 1] = point;
          continue;
        }
      }
      compact.push(point);
    }
    if (routeSegmentsClear(compact, obstacles) && (!best || compact.length < best.length)) best = compact;
  }
  return best;
}
function heapPush(heap, item) {
  let index = heap.length;
  heap.push(item);
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    const previous = heap[parent];
    if (previous.priority < item.priority ||
      (previous.priority === item.priority && previous.cost <= item.cost)) break;
    heap[index] = previous;
    index = parent;
  }
  heap[index] = item;
}

function heapPop(heap) {
  if (!heap.length) return null;
  const first = heap[0];
  const last = heap.pop();
  if (heap.length) {
    let index = 0;
    while (true) {
      const left = index * 2 + 1, right = left + 1;
      if (left >= heap.length) break;
      let child = left;
      if (right < heap.length &&
        (heap[right].priority < heap[left].priority ||
          (heap[right].priority === heap[left].priority && heap[right].cost < heap[left].cost))) child = right;
      if (heap[child].priority > last.priority ||
        (heap[child].priority === last.priority && heap[child].cost >= last.cost)) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
  }
  return first;
}

function routeOrthogonal(from, to, allRects, routed) {
  const obstacles = allRects.filter(rect => rect !== from && rect !== to).map(rect => ({
    x: rect.x - ROUTE_CLEARANCE, y: rect.y - ROUTE_CLEARANCE,
    width: rect.width + ROUTE_CLEARANCE * 2, height: rect.height + ROUTE_CLEARANCE * 2
  }));
  const pointOnBoundary = (point, rect) =>
    ((Math.abs(point.x - rect.x) < 0.001 || Math.abs(point.x - (rect.x + rect.width)) < 0.001) &&
      point.y >= rect.y && point.y <= rect.y + rect.height) ||
    ((Math.abs(point.y - rect.y) < 0.001 || Math.abs(point.y - (rect.y + rect.height)) < 0.001) &&
      point.x >= rect.x && point.x <= rect.x + rect.width);
  const portIndexFor = rect => routed.filter(route => [route[0], route.at(-1)].some(point => pointOnBoundary(point, rect))).length;
  const offsetSequence = [0.5, 0.32, 0.68, 0.18, 0.82, 0.08, 0.92];
  const sides = rect => {
    const fraction = offsetSequence[portIndexFor(rect) % offsetSequence.length];
    return [
    { side: "right", point: { x: rect.x + rect.width, y: rect.y + rect.height * fraction }, stub: { x: rect.x + rect.width + ROUTE_STUB, y: rect.y + rect.height * fraction } },
    { side: "left", point: { x: rect.x, y: rect.y + rect.height * fraction }, stub: { x: rect.x - ROUTE_STUB, y: rect.y + rect.height * fraction } },
    { side: "bottom", point: { x: rect.x + rect.width * fraction, y: rect.y + rect.height }, stub: { x: rect.x + rect.width * fraction, y: rect.y + rect.height + ROUTE_STUB } },
    { side: "top", point: { x: rect.x + rect.width * fraction, y: rect.y }, stub: { x: rect.x + rect.width * fraction, y: rect.y - ROUTE_STUB } }
    ];
  };
  const xs = new Set(), ys = new Set();
  for (const rect of obstacles) {
    xs.add(rect.x); xs.add(rect.x + rect.width);
    ys.add(rect.y); ys.add(rect.y + rect.height);
  }
  const routedSegments = routed.flatMap(route => route.slice(1).map((point, i) => [route[i], point]));
  let best = null;
  for (const start of sides(from)) for (const end of sides(to)) {
    const sx = start.stub.x, sy = start.stub.y, tx = end.stub.x, ty = end.stub.y;
    const xValues = [...new Set([sx, tx, ...xs])].sort((a,b)=>a-b);
    const yValues = [...new Set([sy, ty, ...ys])].sort((a,b)=>a-b);
    const points = [], index = new Map();
    for (let yi=0; yi<yValues.length; yi++) for (let xi=0; xi<xValues.length; xi++) {
      const p={x:xValues[xi],y:yValues[yi]};
      if (obstacles.some(r=>p.x>r.x&&p.x<r.x+r.width&&p.y>r.y&&p.y<r.y+r.height)) continue;
      index.set(xi+","+yi,points.length); points.push({...p,xi,yi});
    }
    const startId=index.get(xValues.indexOf(sx)+","+yValues.indexOf(sy));
    const endId=index.get(xValues.indexOf(tx)+","+yValues.indexOf(ty));
    if(startId===undefined||endId===undefined) continue;
    const adjacency=points.map(()=>[]);
    for(let i=0;i<points.length;i++){
      const p=points[i];
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
        let xi=p.xi+dx, yi=p.yi+dy;
        while(xi>=0&&xi<xValues.length&&yi>=0&&yi<yValues.length&&!index.has(xi+","+yi)){xi+=dx;yi+=dy;}
        const j=index.get(xi+","+yi);
        if(j===undefined)continue;
        const q=points[j];
        if(!segmentBlocked(p,q,obstacles)){
          const length=Math.abs(p.x-q.x)+Math.abs(p.y-q.y);
          let crossing=0;
          for(const [a,b] of routedSegments){
            if(Math.abs(p.y-q.y)<.001 && Math.abs(a.x-b.x)<.001){
              if(a.x>Math.min(p.x,q.x)&&a.x<Math.max(p.x,q.x)&&Math.min(a.y,b.y)<p.y&&Math.max(a.y,b.y)>p.y)crossing+=90;
            } else if(Math.abs(p.x-q.x)<.001 && Math.abs(a.y-b.y)<.001){
              if(a.y>Math.min(p.y,q.y)&&a.y<Math.max(p.y,q.y)&&Math.min(a.x,b.x)<p.x&&Math.max(a.x,b.x)>p.x)crossing+=90;
            } else if(Math.abs(p.y-q.y)<.001 && Math.abs(a.y-b.y)<.001 && Math.abs(p.y-a.y)<.001){
              const overlap=Math.min(Math.max(p.x,q.x),Math.max(a.x,b.x))-Math.max(Math.min(p.x,q.x),Math.min(a.x,b.x));
              if(overlap>0)crossing+=160+overlap*.2;
            } else if(Math.abs(p.x-q.x)<.001 && Math.abs(a.x-b.x)<.001 && Math.abs(p.x-a.x)<.001){
              const overlap=Math.min(Math.max(p.y,q.y),Math.max(a.y,b.y))-Math.max(Math.min(p.y,q.y),Math.min(a.y,b.y));
              if(overlap>0)crossing+=160+overlap*.2;
            }
          }
          adjacency[i].push({to:j,cost:length+crossing,direction:dx?"h":"v"});
        }
      }
    }
    const heuristic = id => Math.abs(points[id].x - points[endId].x) + Math.abs(points[id].y - points[endId].y);
    const dist=new Map(),prev=new Map(),queue=[];
    dist.set(startId+"|",0);
    heapPush(queue,{id:startId,dir:"",cost:0,priority:heuristic(startId)});
    while(queue.length){
      const cur=heapPop(queue), key=cur.id+"|"+cur.dir;
      if(cur.cost!==dist.get(key))continue;
      if(cur.id===endId)break;
      for(const edge of adjacency[cur.id]){
        const nextCost=cur.cost+edge.cost+(cur.dir&&cur.dir!==edge.direction?ROUTE_BEND_COST:0);
        const nextKey=edge.to+"|"+edge.direction;
        if(nextCost<(dist.get(nextKey)??Infinity)){
          dist.set(nextKey,nextCost);prev.set(nextKey,key);
          heapPush(queue,{id:edge.to,dir:edge.direction,cost:nextCost,priority:nextCost+heuristic(edge.to)});
        }
      }
    }
    const terminal=[...dist.keys()].filter(key=>key.startsWith(endId+"|")).sort((a,b)=>dist.get(a)-dist.get(b))[0];
    if(!terminal)continue;
    const path=[];let cursor=terminal;
    while(cursor){const [id]=cursor.split("|");path.push(points[Number(id)]);cursor=prev.get(cursor);}
    path.reverse();
    const full=[start.point,start.stub,...path.slice(1,-1),end.stub,end.point];
    const compact=[];
    for(const point of full){
      const last=compact[compact.length-1];
      if(last&&last.x===point.x&&last.y===point.y)continue;
      if(compact.length>=2){
        const a=compact[compact.length-2],b=compact[compact.length-1];
        if((a.x===b.x&&b.x===point.x)||(a.y===b.y&&b.y===point.y)){compact[compact.length-1]=point;continue;}
      }
      compact.push(point);
    }
    const score=dist.get(terminal)+ROUTE_STUB*2;
    if(!best||score<best.score)best={points:compact,score};
  }
  if (best) return best.points;

  // Do not draw a straight line through a card when routing fails.
  let fallback = null;
  for (const start of sides(from)) for (const end of sides(to)) {
    const candidate = fallbackOrthogonalRoute(start, end, obstacles, allRects);
    if (candidate && (!fallback || candidate.length < fallback.length)) fallback = candidate;
  }
  return fallback;
}

function pathData(points) {
  return points.map((point,index)=>(index?"L ":"M ")+point.x+" "+point.y).join(" ");
}

function safeJsonForHtml(value) {
  return JSON.stringify(value).replace(/[<>&]/g, char => ({
    "<": "\\u003c", ">": "\\u003e", "&": "\\u0026"
  }[char]));
}

export function createStandaloneHtml(model) {
  const validation = validateModel(model);
  if (!validation.valid) {
    throw new Error("Нельзя экспортировать некорректную модель: " + validation.errors.map(item => item.message).join("; "));
  }

  const positions = new Map();
  const rectsBySchema = new Map();
  const panels = [];
  let panelTop = 40;
  let maxPanelWidth = 760;

  for (const schema of model.schemas) {
    const nodes = model.nodes.filter(node => node.schemaId === schema.id);
    const local = nodes.map((node, index) => {
      // Match editor_v12.positionOf(): node placement first, then graph view placement.
      const saved = node.placement || model.views?.graph?.schemas?.[schema.id]?.placements?.[node.id] || {};
      const width = Number.isFinite(saved.width) && saved.width > 0 ? saved.width : 220;
      const minHeight = Math.max(100, Number.isFinite(saved.height) && saved.height > 0 ? saved.height : 120);
      const x = Number.isFinite(saved.x) ? saved.x : 100 + (index % 3) * 300;
      const y = Number.isFinite(saved.y) ? saved.y : 100 + Math.floor(index / 3) * 210;
      const lines = wrapText(node.content, Math.max(14, Math.floor((width - 28) / 8)));
      // Editor cards grow with content; do not clip long text in the exported SVG.
      const height = Math.max(minHeight, 61 + lines.length * 20);
      return { node, x, y, width, height, lines };
    });

    const minX = Math.min(0, ...local.map(item => item.x));
    const minY = Math.min(0, ...local.map(item => item.y));
    const maxX = Math.max(640, ...local.map(item => item.x + item.width));
    const maxY = Math.max(180, ...local.map(item => item.y + item.height));
    const panelWidth = Math.max(760, maxX - minX + 120);
    // Keep a deliberate buffer below the lowest card so the next schema heading
    // cannot visually collide with a tall card or its footer.
    const nodeTopOffset = 92;
    const panelBottomPadding = 96;
    const panelHeight = Math.max(260, nodeTopOffset + maxY - minY + panelBottomPadding);
    const panel = {
      schema,
      x: 40,
      y: panelTop,
      width: panelWidth,
      height: panelHeight,
      nodeCount: nodes.length
    };
    panels.push(panel);
    maxPanelWidth = Math.max(maxPanelWidth, panelWidth);

    for (const item of local) {
      positions.set(item.node.id, {
        x: panel.x + 60 + item.x - minX,
        y: panel.y + 92 + item.y - minY,
        width: item.width,
        height: item.height
      });
    }
    rectsBySchema.set(schema.id, local.map(item => positions.get(item.node.id)));
    panelTop += panelHeight + 48;
  }

  const canvasWidth = maxPanelWidth + 80;
  const canvasHeight = Math.max(360, panelTop);
  const panelMarkup = panels.map(panel => {
    const heading = escapeHtml(panel.schema.name || "Схема");
    return '<g class="schema-panel">' +
      '<rect class="schema-bg" x="' + panel.x + '" y="' + panel.y + '" width="' + panel.width + '" height="' + panel.height + '" rx="16"/>' +
      '<text class="schema-title" x="' + (panel.x + 22) + '" y="' + (panel.y + 38) + '">' + heading + '</text>' +
      '<text class="schema-meta" x="' + (panel.x + panel.width - 22) + '" y="' + (panel.y + 38) + '" text-anchor="end">' + panel.nodeCount + ' блоков</text>' +
      (panel.nodeCount ? "" : '<text class="empty" x="' + (panel.x + 24) + '" y="' + (panel.y + 100) + '">Пустая схема</text>') +
      '</g>';
  }).join("");

  const allRects = [...positions.values()];
  const routedPaths = [];
  let unroutedEdgeCount = 0;
  const hierarchyMarkup = model.nodes.map(node => {
    const parent = node.parentId ? positions.get(node.parentId) : null;
    const child = positions.get(node.id);
    if (!parent || !child) return "";
    const points = routeOrthogonal(parent, child, allRects, routedPaths);
    if (!points) { unroutedEdgeCount++; return ""; }
    routedPaths.push(points);
    return '<path class="hierarchy-edge" d="' + pathData(points) + '"/>';
  }).join("");

  const relationshipMarkup = model.relationships.map(relation => {
    const from = positions.get(relation.fromId);
    const to = positions.get(relation.toId);
    if (!from || !to) return "";
    const routeRects = rectsBySchema.get(relation.schemaId) || allRects;
    const points = routeOrthogonal(from, to, routeRects, routedPaths);
    if (!points) { unroutedEdgeCount++; return ""; }
    routedPaths.push(points);
    const segments = points.slice(1).map((point, index) => {
      const previous = points[index];
      const horizontal = Math.abs(previous.y - point.y) < 0.001;
      return { a: previous, b: point, horizontal, length: Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) };
    }).filter(segment => segment.length > 0);
    const middleSegment = segments.sort((a, b) => b.length - a.length || Number(b.horizontal) - Number(a.horizontal))[0];
    const middle = middleSegment ? {
      x: (middleSegment.a.x + middleSegment.b.x) / 2,
      y: (middleSegment.a.y + middleSegment.b.y) / 2
    } : points[0];
    const markerEnd = relation.direction === "undirected" ? "" : ' marker-end="url(#arrow)"';
    const markerStart = relation.direction === "bidirectional" ? ' marker-start="url(#arrow)"' : "";
    const label = escapeHtml(relation.label || relation.type || "Связь");
    return '<g class="relationship" data-relationship-id="' + escapeHtml(relation.id) + '">' +
      '<path d="' + pathData(points) + '"' + markerStart + markerEnd + '/>' +
      '<text class="edge-label" x="' + middle.x + '" y="' + (middle.y - 7) + '" text-anchor="middle">' + label + '</text>' +
      '</g>';
  }).join("");

  const nodeMarkup = model.nodes.map(node => {
    const p = positions.get(node.id);
    if (!p) return "";
    const content = wrapText(node.content, Math.max(14, Math.floor((p.width - 28) / 8)));
    const contentMarkup = content.map((line, index) =>
      '<tspan x="' + (p.x + 14) + '" dy="' + (index === 0 ? 0 : 19) + '">' + escapeHtml(line) + '</tspan>'
    ).join("");
    const provenance = escapeHtml(node.provenance?.kind || "manual");
    const title = escapeHtml((node.content || "Без названия") + (node.attributes?.description ? "\n" + node.attributes.description : ""));
    return '<g class="node" data-node-id="' + escapeHtml(node.id) + '">' +
      '<title>' + title + '</title>' +
      '<rect class="node-card" x="' + p.x + '" y="' + p.y + '" width="' + p.width + '" height="' + p.height + '" rx="10"/>' +
      '<text class="node-kind" x="' + (p.x + 14) + '" y="' + (p.y + 22) + '">' + escapeHtml(node.type || "note") + '</text>' +
      '<text class="node-content" x="' + (p.x + 14) + '" y="' + (p.y + 48) + '">' + contentMarkup + '</text>' +
      '<text class="node-origin" x="' + (p.x + 14) + '" y="' + (p.y + p.height - 12) + '">Источник: ' + provenance + '</text>' +
      '</g>';
  }).join("");

  const modelJson = safeJsonForHtml(model);
  const title = escapeHtml(model.name || "Ploskost");
  const fileStem = String(model.name || "ploskost-model").replace(/[^\p{L}\p{N}_-]+/gu, "_");
  const nodeCount = model.nodes.length;
  const relationCount = model.relationships.length;

  return '<!doctype html>\n' +
    '<html lang="ru">\n<head>\n' +
    '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n' +
    '<meta name="color-scheme" content="dark">\n' +
    '<title>' + title + ' — Ploskost</title>\n' +
    '<style>\n' +
    '*{box-sizing:border-box}html,body{margin:0;min-height:100%;background:#0e1122;color:#e8edf8;font:14px/1.45 system-ui,sans-serif}' +
    'header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:12px 18px;background:#12172a;border-bottom:1px solid #2b3450}' +
    'h1{font-size:15px;margin:0;flex:1;min-width:0;overflow-wrap:anywhere}button{border:1px solid #35405c;border-radius:7px;background:#1b2137;color:#e8edf8;padding:7px 10px;cursor:pointer}' +
    'button:hover{border-color:#60a4a1}#zoom-label{min-width:42px;text-align:center;color:#b8c4e0;font:11px monospace}' +
    '#viewport{height:calc(100vh - 58px);overflow:auto;padding:20px;background-image:radial-gradient(#252d46 1px,transparent 1.2px);background-size:22px 22px}' +
    '#diagram{display:block;max-width:none;background:#0e1122;border:1px solid #2b3450;border-radius:14px}' +
    '.schema-bg{fill:#151a2d;stroke:#35405c;stroke-width:1.5}.schema-title{fill:#b8c4e0;font-size:17px;font-weight:650}.schema-meta,.empty{fill:#8f9bb8;font-size:11px}' +
    '.hierarchy-edge{fill:none;stroke:#52617f;stroke-width:1.5;stroke-dasharray:5 6;opacity:.8}' +
    '.relationship path{fill:none;stroke:#60a4a1;stroke-width:2.2}.edge-label{fill:#b8c4e0;font-size:11px;paint-order:stroke;stroke:#0e1122;stroke-width:5px;stroke-linejoin:round}' +
    '.node-card{fill:#202941;stroke:#586583;stroke-width:1.5}.node-kind{fill:#60a4a1;font-size:10px;letter-spacing:1px;text-transform:uppercase}.node-content{fill:#f0f3ff;font-size:14px;font-weight:600}.node-origin{fill:#8f9bb8;font-size:9px}' +
    'footer{padding:10px 18px;color:#8f9bb8;font-size:11px;border-top:1px solid #2b3450}' +
    '@media print{header{position:static;background:#fff;color:#111}button{display:none}#viewport{height:auto;overflow:visible;background:#fff;padding:0}#diagram{border:0}body{background:#fff;color:#111}footer{color:#555}}\n' +
    '</style>\n</head>\n<body>\n' +
    '<header><h1>' + title + '</h1><button id="zoom-out" type="button" aria-label="Уменьшить">−</button><span id="zoom-label">100%</span><button id="zoom-in" type="button" aria-label="Увеличить">＋</button><button id="zoom-fit" type="button">Вписать</button><button id="download-json" type="button">Скачать JSON</button></header>\n' +
    '<main id="viewport"><svg id="diagram" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Схема ' + title + '" viewBox="0 0 ' + canvasWidth + ' ' + canvasHeight + '" width="' + canvasWidth + '" height="' + canvasHeight + '" data-width="' + canvasWidth + '" data-height="' + canvasHeight + '">' +
    '<defs><marker id="arrow" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto-start-reverse"><path d="M0,0 L9,4.5 L0,9 z" fill="#60a4a1"/></marker></defs>' +
    panelMarkup + hierarchyMarkup + relationshipMarkup + nodeMarkup +
    '</svg></main>\n' +
    '<footer>' + nodeCount + ' блоков · ' + relationCount + ' связей' +
    (unroutedEdgeCount ? ' · Не удалось безопасно проложить: ' + unroutedEdgeCount + ' связей' : '') +
    ' · автономный экспорт Ploskost, без внешних ресурсов</footer>\n' +
    '<script type="application/json" id="ploskost-model">' + modelJson + '</script>\n' +
    '<script>\n(function(){\n' +
    'const svg=document.getElementById("diagram"),viewport=document.getElementById("viewport");' +
    'const width=Number(svg.dataset.width),height=Number(svg.dataset.height);let scale=1;' +
    'function setScale(value){scale=Math.max(.2,Math.min(3,value));svg.style.width=(width*scale)+"px";svg.style.height=(height*scale)+"px";document.getElementById("zoom-label").textContent=Math.round(scale*100)+"%";}' +
    'document.getElementById("zoom-in").addEventListener("click",()=>setScale(scale*1.2));' +
    'document.getElementById("zoom-out").addEventListener("click",()=>setScale(scale/1.2));' +
    'document.getElementById("zoom-fit").addEventListener("click",()=>{const fit=Math.min(viewport.clientWidth/width,viewport.clientHeight/height,1);setScale(Math.max(.2,fit));viewport.scrollTo(0,0);});' +
    'document.getElementById("download-json").addEventListener("click",()=>{const source=document.getElementById("ploskost-model").textContent;const blob=new Blob([source],{type:"application/json;charset=utf-8"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="' + escapeHtml(fileStem) + '.json";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);});' +
    '})();\n</script>\n</body>\n</html>';
}
