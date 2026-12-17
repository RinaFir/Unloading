(() => {
  const KEY = "ploskost.appearance.v1";
  const LIBRARY_KEY = "ploskost.theme-library.v1";
  const defaults = window.PLOSKOST_THEMES || {};
  const validColor = value => /^#[0-9a-f]{6}$/i.test(value || "");
  function readLibrary(){
    try{
      const data=JSON.parse(localStorage.getItem(LIBRARY_KEY)||"{}");
      return data&&data.version===1?data:{version:1,overrides:{},custom:[],hidden:[]};
    }catch(_){return {version:1,overrides:{},custom:[],hidden:[]};}
  }
  function allThemes(){
    const lib=readLibrary(), result={};
    Object.entries(defaults).forEach(([id,theme])=>{
      if((lib.hidden||[]).includes(id))return;
      result[id]=Object.assign({},theme,lib.overrides?.[id]||{});
    });
    (lib.custom||[]).forEach(theme=>{if(theme&&theme.id)result[theme.id]=theme;});
    return result;
  }
  try{
    const s=JSON.parse(localStorage.getItem(KEY)||"{}");
    const themes=allThemes();
    const b=themes[s.background]||themes.electric||Object.values(themes)[0];
    const p=themes[s.blocks]||b;
    if(!b||!p)return;
    window.PLOSKOST_APPEARANCE={backgroundTheme:s.background||"electric",blockTheme:s.blocks||"electric",blockPalette:(p.blocks||[]).filter(validColor)};
    const root=document.documentElement;
    const vars={"--bg":b.bg,"--panel":b.panel,"--panel-2":b.panel2,"--panel2":b.panel2,"--border":b.line,"--line":b.line,"--text":b.text,"--text-dim":b.muted,"--muted":b.muted,"--accent":b.accent,"--accent-dim":b.panel2,"--arrow":b.muted,"--grid-dot":b.line,"--ink":b.text,"--ploskost-block-1":p.blocks?.[0],"--ploskost-block-2":p.blocks?.[1],"--ploskost-block-3":p.blocks?.[2],"--ploskost-block-4":p.blocks?.[3],"--ploskost-block-5":p.blocks?.[4],"--ploskost-block-6":p.blocks?.[5],"--ploskost-font":"'Fira Code',monospace","--ploskost-font-size":(s.fontSize||16)+"px","--radius":(s.corners??3)+"px"};
    Object.entries(vars).forEach(([k,v])=>{if(v)root.style.setProperty(k,v);});
    const style=document.createElement("style");
    style.textContent=`
      body,body *:not(svg):not(path),html,button,input,textarea,select {font-family:var(--ploskost-font)!important}
      body {font-size:var(--ploskost-font-size)!important}
      .block-text {font-size:var(--ploskost-font-size)!important}
      #logo,.tab-name,.file-btn,.tool-label,.setting-field,.settings-head {font-size:var(--ploskost-font-size)!important}
      .tool-btn,#zoomBar button {font-size:calc(var(--ploskost-font-size) * 1.1)!important}
      .block,.node-card,.tree-node,.bulk,.inspector-empty,button,input,textarea,select {border-radius:var(--radius)!important}
      .node-card{background:var(--ploskost-block-1)!important}
      .node-head{background:var(--panel-2)!important;color:var(--accent)!important}
      .stage-body,#viewport{background-color:var(--bg)!important}
      .topbar,#topbar,.stage-head,.statusbar,#readout,#zoomBar,#toolpanel,.rail,.inspector {background-color:var(--panel)!important}
      button:hover,.tool-btn.active,.tab.active {border-color:var(--accent)!important}
    `;
    document.head.appendChild(style);
  }catch(e){console.warn("Ploskost appearance settings could not be applied",e);}
})();