export function createSchemeMerger({ defaultBlockStyle, palette }) {
  function mergeStructuredScheme(target,incoming){
    const oldBlocks=new Map((target.blocks||[]).map(b=>[b.id,b]));
    const merged=incoming.blocks.map((fresh,index)=>{
      const old=oldBlocks.get(fresh.id);
      if(old){
        fresh.x=old.x;fresh.y=old.y;fresh.w=old.w;fresh.h=old.h;
        fresh.color=old.color;fresh.style=old.style;
        if(fresh.childSchema&&old.childSchema){fresh.childSchema.id=old.childSchema.id;mergeStructuredScheme(old.childSchema,fresh.childSchema);fresh.childSchema=old.childSchema;}
      }else{
        fresh.style=fresh.style||Object.assign({},defaultBlockStyle,{background:fresh.color||palette[index%palette.length]});
      }
      return fresh;
    });
    target.name=incoming.name||target.name;target.blocks=merged;
    const valid=new Set(merged.map(b=>b.id));
    target.connections=(incoming.connections||[]).filter(c=>valid.has(c.fromId)&&valid.has(c.toId));
    target.strokes=target.strokes||[];
    return target;
  }
  return mergeStructuredScheme;
}
