export function flattenSchemeForDiff(scheme,parentId=null,path=[],out=[]){
    (scheme.blocks||[]).forEach((block,index)=>{
      const item={block,parentId,index,path:path.concat(block.text||"Без названия")};
      out.push(item);
      if(block.childSchema)flattenSchemeForDiff(block.childSchema,block.id,item.path,out);
    });
    return out;
  }

export function buildStructuredDiff(before,after){
    const oldItems=flattenSchemeForDiff(before),newItems=flattenSchemeForDiff(after);
    const oldMap=new Map(oldItems.map(x=>[x.block.id,x])),newMap=new Map(newItems.map(x=>[x.block.id,x]));
    const changes=[],label=x=>x.path.join(" / ");
    newItems.forEach(item=>{
      const id=item.block.id,old=oldMap.get(id);
      if(!old){changes.push({type:"add",key:"add:"+id,id,label:label(item),detail:"Новый блок"});return;}
      const a=old.block,b=item.block;
      if(old.parentId!==item.parentId||old.index!==item.index)changes.push({type:"move",key:"move:"+id,id,label:label(item),detail:"Было: "+label(old)+" · стало: "+label(item)});
      if((a.text||"")!==(b.text||""))changes.push({type:"change",key:"change:"+id,id,label:label(item),detail:"Изменено содержимое или название"});
      if(!!a.childSchema!==!!b.childSchema)changes.push({type:"change",key:"change:"+id,id,label:label(item),detail:b.childSchema?"Блок станет контейнером":"Вложенный уровень будет удалён"});
      else if(a.childSchema&&b.childSchema&&(a.childSchema.name||"")!==(b.childSchema.name||""))changes.push({type:"change",key:"change:"+id,id,label:label(item),detail:"Переименован вложенный уровень"});
    });
    oldItems.forEach(item=>{if(!newMap.has(item.block.id))changes.push({type:"remove",key:"remove:"+item.block.id,id:item.block.id,label:label(item),detail:"Блок и его вложенное содержимое будут удалены"});});
    function connectionMap(root){const map=new Map();function walk(scheme){(scheme.connections||[]).forEach(c=>map.set(c.id,c));(scheme.blocks||[]).forEach(b=>{if(b.childSchema)walk(b.childSchema);});}walk(root);return map;}
    const oldC=connectionMap(before),newC=connectionMap(after);
    newC.forEach((c,id)=>{
      const prev=oldC.get(id);
      if(!prev)changes.push({type:"add",key:"conn-add:"+id,id,label:"Связь "+c.fromId+" → "+c.toId,detail:"Новая связь"});
      else if(JSON.stringify(prev)!==JSON.stringify(c))changes.push({type:"change",key:"conn-change:"+id,id,label:"Связь "+id,detail:"Изменены параметры связи"});
    });
    oldC.forEach((c,id)=>{if(!newC.has(id))changes.push({type:"remove",key:"conn-remove:"+id,id,label:"Связь "+id,detail:"Связь будет удалена"});});
    if((before.name||"")!==(after.name||""))changes.unshift({type:"change",key:"root-name",label:"Схема",detail:"Название: "+before.name+" → "+after.name});
    return changes;
  }
