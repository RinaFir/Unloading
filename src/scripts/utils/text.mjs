export function encodeTextMeta(value){ return encodeURIComponent(String(value==null?"":value)); }

export function decodeTextMeta(value){ try{return decodeURIComponent(value||"");}catch(_){return value||"";} }

export function escapeDiffHtml(value){
    return String(value==null?"":value).replace(/[&<>"]/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
  }

export function sanitizeFilename(name){
    return (name||"scheme").replace(/[^a-zA-Zа-яА-Я0-9 _-]/g,"").trim().replace(/\s+/g,"_") || "scheme";
  }

export function htmlEscape(value){
    return String(value==null?"":value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  }

export function wrapText(ctx, text, maxWidth){
    const words = text.split(/\s+/).filter(Boolean);
    const lines = []; let line = "";
    words.forEach(w=>{
      const test = line ? line+" "+w : w;
      if (ctx.measureText(test).width > maxWidth && line){ lines.push(line); line = w; }
      else line = test;
    });
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }

export function wrapMultiline(ctx, text, maxWidth){
    const paras = (text||"").split("\n");
    let lines = [];
    paras.forEach(p=>{ if (p===""){ lines.push(""); } else { lines = lines.concat(wrapText(ctx,p,maxWidth)); } });
    return lines;
  }
