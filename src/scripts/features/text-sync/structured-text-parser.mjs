export function createStructuredTextParser({
  createScheme,
  createId,
  decodeMeta,
  palette,
  defaultBlockStyle
}) {
  return function parseStructuredText(source){
    const text=String(source||"").replace(/\r\n?/g,"\n");
    const header=/^\s*\[\[СХЕМА:([^\]|]*)\|id=([^\]]+)\]\]\s*/i.exec(text);
    const root=createScheme(header?decodeMeta(header[1]):"Схема из текста");
    if(header) root.id=header[2];
    const stack=[root],errors=[],ids=new Set([root.id]);
    const token=/\[\[\s*(\/?)БЛОК(?:\s*:([^\]|]*))?(?:\|([^\]]*))?\s*\]\]|\[\[\s*СВЯЗЬ:([^\]]+)\]\]|<!--\s*ploskost:block\s+id=([A-Za-z0-9_-]+)\s*-->/gi;
    let cursor=header?header[0].length:0,match,activeNote=null,noteStart=0,pendingPlainAnchor=null;
    function attrs(raw){const o={};(raw||"").split("|").forEach(part=>{const i=part.indexOf("=");if(i>0)o[part.slice(0,i).trim()]=part.slice(i+1).trim();});return o;}
    function addPlain(raw,scheme){
      const paras=raw.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
      paras.forEach((p,i)=>{
        let id=i===0&&pendingPlainAnchor?pendingPlainAnchor:createId();
        if(i===0)pendingPlainAnchor=null;
        if(ids.has(id)){errors.push("Повторяется ID якоря заметки: "+id);id=createId();}
        ids.add(id);
        const index=scheme.blocks.length,color=palette[index%palette.length];
        scheme.blocks.push({id,x:70+(index%2)*350,y:70+Math.floor(index/2)*210,w:290,h:120,text:p,color,kind:"note",style:Object.assign({},defaultBlockStyle,{background:color})});
      });
    }
    while((match=token.exec(text))){
      if(activeNote){ // A note is an atomic text body; its closing marker ends it.
        if(match[1]){activeNote.text=text.slice(noteStart,match.index).trim();stack[stack.length-1].blocks.push(activeNote);activeNote=null;cursor=token.lastIndex;continue;}
        errors.push("Внутри заметки обнаружена вложенная метка. Закрой заметку перед следующим блоком.");
        cursor=token.lastIndex;continue;
      }
      addPlain(text.slice(cursor,match.index),stack[stack.length-1]);
      if(match[5]){
        pendingPlainAnchor=match[5];
      }else if(match[4]){
        const raw=match[4],m=/^\s*(.*?)\s*->\s*([^|]+)(.*)$/.exec(raw);
        if(!m){errors.push("Некорректная связь: "+raw);cursor=token.lastIndex;continue;}
        const a=attrs(m[3]),c={id:a.id||createId(),fromId:m[1].trim(),toId:m[2].trim(),type:a.type==="two"?"two":"one",fromSide:a.from||"auto",toSide:a.to||"auto"};
        stack[stack.length-1].connections.push(c);
      }else if(match[1]){
        if(stack.length===1) errors.push("Закрывающая метка без открытого блока (позиция "+(match.index+1)+").");
        else stack.pop();
      }else{
        const a=attrs(match[3]),kind=a.kind==="container"?"container":"note",id=a.id||createId();
        if(ids.has(id))errors.push("Повторяется ID блока: "+id);ids.add(id);
        if(kind==="container"){
          const label=decodeMeta((match[2]||"Раздел").trim());
          const child={id:a.childId||createId(),name:decodeMeta(a.childName)||label,blocks:[],connections:[],strokes:[]};
          stack[stack.length-1].blocks.push({id,text:label,x:70+(stack[stack.length-1].blocks.length%2)*350,y:70+Math.floor(stack[stack.length-1].blocks.length/2)*210,w:290,h:126,color:palette[stack[stack-1]?.blocks?.length%palette.length||0],kind:"container",childSchema:child});
          stack.push(child);
        }else{
          activeNote={id,text:"",x:70+(stack[stack.length-1].blocks.length%2)*350,y:70+Math.floor(stack[stack.length-1].blocks.length/2)*210,w:290,h:120,color:palette[stack[stack.length-1].blocks.length%palette.length],kind:"note",style:Object.assign({},defaultBlockStyle,{background:palette[stack[stack.length-1].blocks.length%palette.length]})};
          noteStart=token.lastIndex;
        }
      }
      cursor=token.lastIndex;
    }
    if(activeNote)errors.push("Не закрыта заметка с ID "+activeNote.id+".");
    addPlain(text.slice(cursor),stack[stack.length-1]);
    if(stack.length>1)errors.push("Не закрыты вложенные блоки: "+stack.slice(1).map(s=>s.name).join(" → ")+".");
    function validate(s){
      const idsHere=new Set(s.blocks.map(b=>b.id));
      s.connections=s.connections.filter(c=>{
        if(!idsHere.has(c.fromId)||!idsHere.has(c.toId)){errors.push("Связь ссылается на отсутствующий блок: "+c.fromId+" → "+c.toId);return false;}
        return true;
      });
      s.blocks.forEach(b=>{if(b.childSchema)validate(b.childSchema);});
    }
    validate(root);
    function count(s){let n=s.blocks.length,d=1;s.blocks.forEach(b=>{if(b.childSchema){const x=count(b.childSchema);n+=x.n;d=Math.max(d,x.d+1);}});return {n,d};}
    return {scheme:root,errors,stats:count(root)};
  };
}
