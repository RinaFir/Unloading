const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));

export function projectFlow(model,schemaId=model?.schemas?.[0]?.id){
  if(!model?.schemas?.some(schema=>schema.id===schemaId))throw new Error("Схема не найдена: "+schemaId);
  const nodes=model.nodes.filter(node=>node.schemaId===schemaId);
  const visibleIds=new Set(nodes.map(node=>node.id));
  const relationships=model.relationships.filter(relation=>
    visibleIds.has(relation.fromId)||visibleIds.has(relation.toId)
  );
  const incoming=new Map(nodes.map(node=>[node.id,[]]));
  const outgoing=new Map(nodes.map(node=>[node.id,[]]));
  for(const relation of relationships){
    if(outgoing.has(relation.fromId))outgoing.get(relation.fromId).push(relation.id);
    if(incoming.has(relation.toId))incoming.get(relation.toId).push(relation.id);
  }
  return {
    schemaId,
    nodes:nodes.map(node=>({
      ...clone(node),
      incomingRelationshipIds:[...(incoming.get(node.id)||[])],
      outgoingRelationshipIds:[...(outgoing.get(node.id)||[])]
    })),
    relationships:relationships.map(clone)
  };
}

export function getNestedSummary(model,nodeId){
  const first=model.schemas.find(schema=>schema.parentNodeId===nodeId);
  if(!first)return null;
  const schemaIds=new Set([first.id]);
  let changed=true;
  while(changed){
    changed=false;
    for(const schema of model.schemas){
      if(schemaIds.has(schema.id)||!schema.parentNodeId)continue;
      const parent=model.nodes.find(node=>node.id===schema.parentNodeId);
      if(parent&&schemaIds.has(parent.schemaId)){
        schemaIds.add(schema.id);
        changed=true;
      }
    }
  }
  const nodeIds=new Set(model.nodes.filter(node=>schemaIds.has(node.schemaId)).map(node=>node.id));
  const relationshipIds=model.relationships
    .filter(relation=>nodeIds.has(relation.fromId)||nodeIds.has(relation.toId))
    .map(relation=>relation.id);
  return {
    schemaIds:[...schemaIds],
    nodeIds:[...nodeIds],
    relationshipIds,
    nodeCount:nodeIds.size,
    relationshipCount:relationshipIds.length
  };
}
