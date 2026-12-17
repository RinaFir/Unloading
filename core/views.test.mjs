import test from "node:test";
import assert from "node:assert/strict";
import {fromLegacyScheme} from "./model.mjs";
import {getNestedSummary,projectFlow} from "./views.mjs";

const source={
  id:"root",name:"System",blocks:[
    {id:"container",text:"Subsystem",childSchema:{id:"child",name:"Child",blocks:[
      {id:"component",text:"Component",childSchema:{id:"grandchild",name:"Grandchild",blocks:[{id:"detail",text:"Detail"}],connections:[]}}
    ],connections:[]}},
    {id:"outside",text:"Outside"}
  ],
  connections:[{id:"cross",fromId:"component",toId:"outside",type:"one"}]
};

test("flow projection keeps the same canonical nodes and reports incoming/outgoing links",()=>{
  const model=fromLegacyScheme(source);
  const before=JSON.stringify(model);
  const flow=projectFlow(model,"root");
  assert.deepEqual(flow.nodes.map(node=>node.id),["container","outside"]);
  assert.equal(JSON.stringify(model),before);
  const child=projectFlow(model,"child");
  assert.equal(child.nodes[0].id,"component");
  assert.deepEqual(child.nodes[0].outgoingRelationshipIds,["cross"]);
  assert.deepEqual(child.nodes[0].incomingRelationshipIds,[]);
});

test("nested summary aggregates descendant objects and cross-level relationships",()=>{
  const model=fromLegacyScheme(source);
  const summary=getNestedSummary(model,"container");
  assert.equal(summary.nodeCount,2);
  assert.equal(summary.relationshipCount,1);
  assert.deepEqual(summary.nodeIds,["component","detail"]);
  assert.equal(getNestedSummary(model,"outside"),null);
});
