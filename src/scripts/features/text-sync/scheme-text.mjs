import { encodeTextMeta } from "../../utils/text.mjs";

export function serializeSchemeText(scheme, depth=0){
    const pad="  ".repeat(depth), lines=[];
    if(depth===0) lines.push("[[СХЕМА:"+encodeTextMeta(scheme.name)+"|id="+scheme.id+"]]", "");
    (scheme.blocks||[]).forEach(block=>{
      if(block.childSchema){
        lines.push(pad+"[[БЛОК:"+encodeTextMeta(block.text||"Раздел")+"|id="+block.id+"|kind=container|childId="+block.childSchema.id+"|childName="+encodeTextMeta(block.childSchema.name||block.text||"Раздел")+"]]");
        lines.push(serializeSchemeText(block.childSchema,depth+1).replace(/^\[\[СХЕМА:[^\n]*\]\]\n?/, ""));
        lines.push(pad+"[[/БЛОК]]", "");
      }else{
        // Stable source anchor: preserves note identity across text edits and reordering.
        lines.push(pad+"<!--ploskost:block id="+block.id+"-->");
        lines.push(String(block.text||""));
        lines.push("");
      }
    });
    (scheme.connections||[]).forEach(c=>{
      lines.push(pad+"[[СВЯЗЬ:"+c.fromId+"->"+c.toId+"|id="+c.id+"|type="+(c.type==="two"?"two":"one")+"|from="+(c.fromSide||"auto")+"|to="+(c.toSide||"auto")+"]]");
    });
    return lines.join("\n").trim();
  }
