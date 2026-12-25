export function createImportParsers({
  createScheme,
  createId,
  clamp,
  palette,
  defaultBlockStyle
}) {
function addParsedNotes(scheme,rawText){
    const normalized=(rawText||"").replace(/\r\n?/g,"\n");
    const paragraphs=normalized.split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean);
    paragraphs.forEach(paragraph=>{
      const index=scheme.blocks.length,lines=Math.ceil(paragraph.length/58);
      const height=clamp(104+Math.max(0,lines-3)*18,104,280),color=palette[index%palette.length];
      scheme.blocks.push({id:createId(),x:70+(index%2)*350,y:70+Math.floor(index/2)*210,w:290,h:height,text:paragraph,color,style:Object.assign({},defaultBlockStyle,{background:color}),kind:"note"});
    });
  }

function parseMarkedText(source,title){
    const root=createScheme(title||"Схема из текста"),stack=[root],errors=[];
    const marker=/\[\[\s*(\/?)БЛОК(?:\s*:\s*([^\]]+))?\s*\]\]/gi;
    let cursor=0,match;
    while((match=marker.exec(source||""))){
      addParsedNotes(stack[stack.length-1],source.slice(cursor,match.index));
      if(match[1]){
        if(stack.length===1)errors.push("Закрывающая метка без открытого блока (позиция "+(match.index+1)+").");
        else stack.pop();
      }else{
        const label=(match[2]||"Новый блок").trim(),parent=stack[stack.length-1],index=parent.blocks.length;
        const child=createScheme(label),color=palette[index%palette.length];
        parent.blocks.push({id:createId(),x:70+(index%2)*350,y:70+Math.floor(index/2)*210,w:290,h:126,text:label,color,style:Object.assign({},defaultBlockStyle,{background:color}),kind:"container",childSchema:child});
        stack.push(child);
      }
      cursor=marker.lastIndex;
    }
    addParsedNotes(stack[stack.length-1],(source||"").slice(cursor));
    if(stack.length>1)errors.push("Не закрыты блоки: "+stack.slice(1).map(s=>s.name).join(" → ")+".");
    function stats(s){let count=s.blocks.length,depth=1;s.blocks.forEach(b=>{if(b.childSchema){const sub=stats(b.childSchema);count+=sub.count;depth=Math.max(depth,sub.depth+1);}});return {count,depth};}
    return {scheme:root,errors,stats:stats(root)};
  }

function jsonValueToScheme(value,name){
    const scheme={id:createId(),name:name||"JSON-структура",blocks:[],connections:[],strokes:[]};
    function addValue(parent,key,item,index){
      const label=String(key),x=70+(index%2)*350,y=70+Math.floor(index/2)*210;
      const nested=item!==null&&typeof item==="object";
      const color=palette[index%palette.length];
      if(nested){
        const childName=Array.isArray(item)?"Массив "+label:"Объект "+label;
        const child={id:createId(),name:childName,blocks:[],connections:[],strokes:[]};
        parent.blocks.push({id:createId(),x,y,w:290,h:126,text:label, color,kind:"container",style:Object.assign({},defaultBlockStyle,{background:color}),childSchema:child});
        const entries=Array.isArray(item)?item.map((v,i)=>[i,v]):Object.entries(item);
        entries.forEach(([childKey,childValue],i)=>addValue(child,String(childKey),childValue,i));
      }else{
        const valueText=typeof item==="string"?item:item===null?"null":String(item);
        const text=label==="Значение"?valueText:label+": "+valueText;
        const height=clamp(104+Math.ceil(text.length/58)*18,104,280);
        parent.blocks.push({id:createId(),x,y,w:290,h:height,text,color,kind:"note",style:Object.assign({},defaultBlockStyle,{background:color})});
      }
    }
    const entries=Array.isArray(value)?value.map((v,i)=>[i,v]):Object.entries(value);
    entries.forEach(([key,item],index)=>addValue(scheme,String(key),item,index));
    if(!entries.length){
      const color=palette[0];
      scheme.blocks.push({id:createId(),x:70,y:70,w:290,h:104,text:Array.isArray(value)?"Пустой массив":"Пустой объект",color,kind:"note",style:Object.assign({},defaultBlockStyle,{background:color})});
    }
    return scheme;
  }

function parseJSONImport(source){
    const data=JSON.parse(source);
    let imported=[];
    if(data&&data.type==="whiteboard-workspace"&&Array.isArray(data.schemes)) imported=data.schemes;
    else if(data&&data.type==="whiteboard-scheme"&&data.scheme) imported=[data.scheme];
    else if(data&&Array.isArray(data.blocks)&&(data.blocks.length===0||data.blocks.every(b=>b&&typeof b==="object"&&("x" in b||"y" in b||"text" in b||"childSchema" in b)))) imported=[data];
    else if(data&&typeof data==="object") imported=[jsonValueToScheme(data,Array.isArray(data)?"JSON-массив":"JSON-объект")];
    else throw new Error("Для построения схемы нужен JSON-объект или массив.");
    if(!imported.length) throw new Error("В JSON нет схем.");
    imported.forEach((scheme,index)=>{
      if(!scheme||typeof scheme!=="object"||!Array.isArray(scheme.blocks)) throw new Error("Схема №"+(index+1)+" не содержит массив blocks.");
    });
    return imported;
  }
  return { parseMarkedText, parseJSONImport };
}
