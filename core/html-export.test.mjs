import test from "node:test";
import assert from "node:assert/strict";
import { createCanonicalModel, addNode, addRelationship } from "./model.mjs";
import { createStandaloneHtml } from "./html-export.mjs";

function sampleModel() {
  const model = createCanonicalModel("Демо");
  const rootSchemaId = model.schemas[0].id;
  const first = addNode(model, { id: "node-a", schemaId: rootSchemaId, content: "Первый блок", type: "container" });
  const second = addNode(model, { id: "node-b", schemaId: rootSchemaId, content: "Второй блок" });
  addRelationship(model, {
    id: "rel-ab", schemaId: rootSchemaId, fromId: first.id, toId: second.id,
    type: "depends_on", direction: "directed", label: "зависит от"
  });
  const childSchemaId = "schema-child";
  model.schemas.push({ id: childSchemaId, name: "Вложенная схема", parentNodeId: first.id });
  model.views.graph.schemas[childSchemaId] = { placements: {}, relationshipStyles: {}, strokes: [] };
  addNode(model, { id: "node-child", schemaId: childSchemaId, content: "Вложенный блок" });
  return model;
}

test("exports every schema, node and relationship into one vector HTML document", () => {
  const model = sampleModel();
  const html = createStandaloneHtml(model);
  assert.match(html, /<svg[^>]+viewBox=/);
  assert.match(html, /Демо/);
  assert.match(html, /Вложенная схема/);
  assert.match(html, /data-node-id="node-a"/);
  assert.match(html, /data-node-id="node-child"/);
  assert.match(html, /data-relationship-id="rel-ab"/);
  assert.match(html, /marker-end="url\(#arrow\)"/);
});

test("embeds a round-trippable canonical JSON payload and does not mutate the model", () => {
  const model = sampleModel();
  const before = JSON.stringify(model);
  const html = createStandaloneHtml(model);
  const match = html.match(/<script type="application\/json" id="ploskost-model">([\s\S]*?)<\/script>/);
  assert.ok(match, "embedded model payload exists");
  assert.deepEqual(JSON.parse(match[1]), model);
  assert.equal(JSON.stringify(model), before);
  assert.match(html, /id="download-json"/);
});

test("escapes untrusted text in HTML and script payload and uses no external assets", () => {
  const model = sampleModel();
  model.name = '</script><script>alert("x")</script>';
  model.nodes[0].content = '<img src=x onerror="alert(1)"> & title';
  const html = createStandaloneHtml(model);
  assert.doesNotMatch(html, /<\/script><script>alert/);
  assert.match(html, /&lt;img src=x onerror=/);
  assert.doesNotMatch(html, /<script\s+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=/i);
  assert.doesNotMatch(html, /<img[^>]+src=/i);
  const match = html.match(/<script type="application\/json" id="ploskost-model">([\s\S]*?)<\/script>/);
  assert.equal(JSON.parse(match[1]).name, model.name);
});


test("preserves editor placements, grows cards for full text and anchors edges at card borders", () => {
  const model = sampleModel();
  const root = model.schemas[0].id;
  const first = model.nodes.find(node => node.id === "node-a");
  const second = model.nodes.find(node => node.id === "node-b");
  first.content = "Очень длинный заголовок блока который должен полностью переноситься на несколько строк без обрезания в автономном HTML";
  first.placement = { x: 420, y: 260, width: 300, height: 110 };
  // The editor prefers node.placement over the older graph placement record.
  model.views.graph.schemas[root].placements[first.id] = { x: 20, y: 30, width: 220, height: 100 };
  model.views.graph.schemas[root].placements[second.id] = { x: 900, y: 260, width: 240, height: 100 };

  const html = createStandaloneHtml(model);
  assert.match(html, /<rect class="node-card" x="520" y="392" width="300" height="1[4-9][0-9]"/);
  assert.match(html, /несколько строк без обрезания в автономном HTML/);

  const edge = html.match(/<g class="relationship" data-relationship-id="rel-ab">([\s\S]*?)<\/g>/);
  assert.ok(edge, "relationship is exported");
  const path = edge[1].match(/<path d="([^"]+)"/);
  assert.ok(path, "relationship has a routed path");
  const points = [...path[1].matchAll(/[ML]\s*([\d.]+)\s+([\d.]+)/g)]
    .map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
  assert.ok(points.length >= 2, "route has boundary endpoints");
  assert.ok(points[0].x > 670, "edge leaves the first card at its border, not its center");
  assert.ok(points.at(-1).x < 1120, "edge reaches the second card at its border, not its center");
});


test("routes relationship paths around intervening cards without moving saved placements", () => {
  const model = sampleModel();
  const schemaId = model.schemas[0].id;
  const a = model.nodes.find(node => node.id === "node-a");
  const b = model.nodes.find(node => node.id === "node-b");
  const obstacle = addNode(model, { id: "node-obstacle", schemaId, content: "Препятствие" });
  a.placement = { x: 100, y: 200, width: 220, height: 120 };
  obstacle.placement = { x: 450, y: 160, width: 220, height: 120 };
  b.placement = { x: 800, y: 200, width: 220, height: 120 };

  const html = createStandaloneHtml(model);
  const card = html.match(/<rect class="node-card" x="550" y="292" width="220" height="120"/);
  assert.ok(card, "the obstacle keeps its saved coordinates in the export");
  const relation = html.match(/<g class="relationship" data-relationship-id="rel-ab">([\s\S]*?)<\/g>/);
  assert.ok(relation, "relationship is present");
  const path = relation[1].match(/<path d="([^"]+)"/);
  assert.ok(path, "relationship has a routed SVG path");
  const points = [...path[1].matchAll(/[ML]\s*([\d.]+)\s+([\d.]+)/g)]
    .map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
  assert.ok(points.length >= 4, "route bends around the intervening card");
  const obstacleRect = { x: 534, y: 276, width: 252, height: 152 };
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    if (Math.abs(p.y - q.y) < .001) {
      assert.ok(!(p.y > obstacleRect.y && p.y < obstacleRect.y + obstacleRect.height &&
        Math.max(Math.min(p.x,q.x),obstacleRect.x) < Math.min(Math.max(p.x,q.x),obstacleRect.x+obstacleRect.width)),
      "horizontal route segment must not cross the obstacle clearance");
    } else {
      assert.ok(!(p.x > obstacleRect.x && p.x < obstacleRect.x + obstacleRect.width &&
        Math.max(Math.min(p.y,q.y),obstacleRect.y) < Math.min(Math.max(p.y,q.y),obstacleRect.y+obstacleRect.height)),
      "vertical route segment must not cross the obstacle clearance");
    }
  }
});


test("separates parallel routes and keeps every route outside multiple card obstacles", () => {
  const model = sampleModel();
  const schemaId = model.schemas[0].id;
  const a = model.nodes.find(node => node.id === "node-a");
  const b = model.nodes.find(node => node.id === "node-b");
  a.placement = { x: 80, y: 380, width: 220, height: 120 };
  b.placement = { x: 1120, y: 380, width: 220, height: 120 };
  const obstacleA = addNode(model, { id: "route-obstacle-a", schemaId, content: "Upper obstacle" });
  const obstacleB = addNode(model, { id: "route-obstacle-b", schemaId, content: "Middle obstacle" });
  const obstacleC = addNode(model, { id: "route-obstacle-c", schemaId, content: "Lower obstacle" });
  obstacleA.placement = { x: 390, y: 220, width: 210, height: 130 };
  obstacleB.placement = { x: 650, y: 360, width: 210, height: 130 };
  obstacleC.placement = { x: 900, y: 220, width: 150, height: 130 };
  addRelationship(model, { id: "rel-ab-parallel-2", schemaId, fromId: a.id, toId: b.id, type: "related_to", direction: "directed", label: "parallel two" });
  addRelationship(model, { id: "rel-ab-parallel-3", schemaId, fromId: a.id, toId: b.id, type: "related_to", direction: "directed", label: "parallel three" });

  const html = createStandaloneHtml(model);
  const routes = ["rel-ab", "rel-ab-parallel-2", "rel-ab-parallel-3"].map(id => {
    const group = html.match(new RegExp('<g class="relationship" data-relationship-id="' + id + '">([\\s\\S]*?)</g>'));
    assert.ok(group, "route " + id + " is rendered");
    const path = group[1].match(/<path d="([^"]+)"/);
    assert.ok(path);
    return [...path[1].matchAll(/[ML]\s*([\d.]+)\s+([\d.]+)/g)]
      .map(match => ({ x: Number(match[1]), y: Number(match[2]) }));
  });

  assert.equal(new Set(routes.map(route => route.map(point => point.x + "," + point.y).join(";"))).size, 3,
    "parallel connections should not all occupy the same path");
  assert.equal(new Set(routes.map(route => route[0].x + "," + route[0].y)).size, 3,
    "parallel connections use separate source attachment points");
  assert.equal(new Set(routes.map(route => route.at(-1).x + "," + route.at(-1).y)).size, 3,
    "parallel connections use separate target attachment points");

  const obstacles = [
    { x: 474, y: 336, width: 242, height: 162 },
    { x: 734, y: 476, width: 242, height: 162 },
    { x: 984, y: 336, width: 182, height: 162 }
  ];
  for (const route of routes) {
    for (let i = 1; i < route.length; i++) {
      const p = route[i - 1], q = route[i];
      for (const obstacle of obstacles) {
        if (Math.abs(p.y - q.y) < .001) {
          assert.ok(!(p.y > obstacle.y && p.y < obstacle.y + obstacle.height &&
            Math.max(Math.min(p.x,q.x),obstacle.x) < Math.min(Math.max(p.x,q.x),obstacle.x+obstacle.width)),
          "horizontal route avoids every expanded card obstacle");
        } else {
          assert.ok(!(p.x > obstacle.x && p.x < obstacle.x + obstacle.width &&
            Math.max(Math.min(p.y,q.y),obstacle.y) < Math.min(Math.max(p.y,q.y),obstacle.y+obstacle.height)),
          "vertical route avoids every expanded card obstacle");
        }
      }
    }
  }
});


test("does not replace an impossible route with a line through a blocking card", () => {
  const model = sampleModel();
  const schemaId = model.schemas[0].id;
  const source = model.nodes.find(node => node.id === "node-a");
  const target = model.nodes.find(node => node.id === "node-b");
  const blocker = addNode(model, { id: "route-blocker", schemaId, content: "Blocking card" });
  source.placement = { x: 100, y: 200, width: 220, height: 120 };
  target.placement = { x: 800, y: 200, width: 220, height: 120 };
  blocker.placement = { x: 50, y: 150, width: 400, height: 300 };

  const html = createStandaloneHtml(model);
  assert.doesNotMatch(html, /data-relationship-id="rel-ab"/,
    "an impossible path is not drawn through the blocking card");
  assert.match(html, /Не удалось безопасно проложить: \d+ связей/,
    "the export reports that a relationship could not be routed safely");
});


test("keeps the next schema heading clear of the tallest card in the previous schema", () => {
  const model = sampleModel();
  const first = model.nodes.find(node => node.id === "node-a");
  first.content = "Карточка с большим количеством текста\\n".repeat(12) + "Нижняя строка карточки";
  first.placement = { x: 100, y: 800, width: 220, height: 100 };

  const html = createStandaloneHtml(model);
  const firstCardGroup = html.match(/<g class="node" data-node-id="node-a">([\\s\\S]*?)<\\/g>/);
  assert.ok(firstCardGroup, "the tall card is rendered");
  const cardRect = firstCardGroup[1].match(/<rect class="node-card" x="[^"]+" y="([\\d.]+)" width="[^"]+" height="([\\d.]+)"/);
  assert.ok(cardRect, "the tall card has measurable bounds");
  const cardBottom = Number(cardRect[1]) + Number(cardRect[2]);

  const nextHeading = html.match(/<text class="schema-title" x="[^"]+" y="([\\d.]+)">Вложенная схема<\\/text>/);
  assert.ok(nextHeading, "the following schema heading is rendered");
  const headingBaseline = Number(nextHeading[1]);

  assert.ok(headingBaseline - cardBottom >= 180,
    "the next schema heading must stay at least 180 SVG units below the previous schema's tallest card");
});
