(() => {
  const KEY = "ploskost.appearance.v1";
  const themes = {
    electric:{bg:"#090B18",panel:"#11152A",panel2:"#191E38",line:"#30375D",text:"#F0EDFF",muted:"#9B9BB9",accent:"#00D9E8",blocks:["#25205F","#087FBA","#C52DAE","#6546B8","#174C70","#713C88"]},
    pixel:{bg:"#100D1C",panel:"#1A152B",panel2:"#251B38",line:"#493454",text:"#FFF0FA",muted:"#B7A2C0",accent:"#F08ACF",blocks:["#514A91","#827BC4","#B6A1E2","#A84F91","#754B83","#D17CA8"]},
    frozen:{bg:"#080F1A",panel:"#111C2B",panel2:"#1A2A3D",line:"#304B68",text:"#E8F2FC",muted:"#9DB2C9",accent:"#75BDEB",blocks:["#233B59","#426B91","#75A9D0","#456C83","#647FAD","#A0B8D1"]},
    violet:{bg:"#0A0719",panel:"#15102A",panel2:"#21163D",line:"#422B6D",text:"#F2E9FF",muted:"#B29ACD",accent:"#C34BE0",blocks:["#20145D","#3825A0","#642BC0","#A52EAE","#56328D","#873DAD"]}
  };
  try {
    const fontLink=document.createElement("link"); fontLink.rel="stylesheet"; fontLink.href="https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;500;600&family=Fira+Sans:wght@400;500;600;700&family=Golos+Text:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600;700&family=Source+Sans+3:wght@400;500;600;700&display=swap"; document.head.appendChild(fontLink);
    const s = JSON.parse(localStorage.getItem(KEY) || "{}");
    const b = themes[s.background] || themes.electric;
    const p = themes[s.blocks] || themes.electric;
    const root = document.documentElement;
    const vars = {"--bg":b.bg,"--panel":b.panel,"--panel-2":b.panel2,"--panel2":b.panel2,"--border":b.line,"--line":b.line,"--text":b.text,"--text-dim":b.muted,"--muted":b.muted,"--accent":b.accent,"--accent-dim":b.panel2,"--arrow":b.muted,"--grid-dot":b.line,"--ink":b.text,"--ploskost-block-1":p.blocks[0],"--ploskost-block-2":p.blocks[1],"--ploskost-block-3":p.blocks[2],"--ploskost-block-4":p.blocks[3],"--ploskost-block-5":p.blocks[4],"--ploskost-block-6":p.blocks[5],"--ploskost-font":"'" + (s.font || "Fira Code") + "',monospace","--ploskost-font-size":(s.fontSize || 16)+"px","--radius":(s.corners ?? 3)+"px"};
    Object.entries(vars).forEach(([k,v])=>root.style.setProperty(k,v));
    const style=document.createElement("style");
    style.textContent = `
      body *:not(svg):not(path),html,body,button,input,textarea,select,#logo,#logo span,.file-btn,.tool-btn,.tool-label,.tab-name,.mono,
      #readout,#zoomPct,#zoomBar,.settings-head,.setting-field,.settings-note,.check-field,
      .conn-action-bar span,.sync-conflict-title,.sync-conflict-choice,.sync-merge-text,.sync-delete-confirm,.sync-apply,.sync-error {
        font-family:var(--ploskost-font)!important;
      }
      .block-text {font-size:var(--ploskost-font-size)!important}
      #logo,.tab-name,.file-btn,.tool-label,.setting-field,.settings-head {font-size:calc(var(--ploskost-font-size) * .78)!important}
      .tool-btn,#zoomBar button {font-size:calc(var(--ploskost-font-size) * 1.05)!important}
      .block,.node-card,.tree-node,.bulk,.inspector-empty,button,input,textarea,select {border-radius:var(--radius)!important}
      .block:nth-child(6n+1){--theme-block:var(--ploskost-block-1)}
      .block:nth-child(6n+2){--theme-block:var(--ploskost-block-2)}
      .block:nth-child(6n+3){--theme-block:var(--ploskost-block-3)}
      .block:nth-child(6n+4){--theme-block:var(--ploskost-block-4)}
      .block:nth-child(6n+5){--theme-block:var(--ploskost-block-5)}
      .block:nth-child(6n){--theme-block:var(--ploskost-block-6)}
      .block:not([data-user-color="true"]){background:var(--theme-block)!important}
      .node-card{background:var(--ploskost-block-1)!important}
      .node-head{background:var(--panel-2)!important;color:var(--accent)!important}
      .stage-body,#viewport{background-color:var(--bg)!important}
      .topbar,#topbar,.stage-head,.statusbar,#readout,#zoomBar,#toolpanel,.rail,.inspector{background-color:var(--panel)!important}
      button:hover,.tool-btn.active,.tab.active{border-color:var(--accent)!important}
    `;
    document.head.appendChild(style);
  } catch (e) { console.warn("Ploskost appearance settings could not be applied",e); }
})();