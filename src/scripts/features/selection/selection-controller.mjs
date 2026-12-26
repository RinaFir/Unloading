export function createSelectionController({
  state,
  getCurrentScheme,
  documentRef,
  stylePanel,
  renderConnections,
  syncStylePanel
}) {
  function setSelectedBlocks(ids) {
    const scheme = getCurrentScheme();
    const available = scheme ? scheme.blocks : [];
    const unique = [...new Set((ids || []).filter(id => available.some(block => block.id === id)))];
    const previous = state.selectedIds.block;
    state.multiSelectedIds = unique;
    state.selectedIds.block = unique[0] || null;

    if (previous !== state.selectedIds.block) {
      state.stylePanelManual = false;
      stylePanel.classList.remove("block-style-panel--manual-position");
    }

    documentRef.querySelectorAll(".block-card--selected")
      .forEach(element => element.classList.remove("block-card--selected"));
    unique.forEach(id => {
      const element = documentRef.getElementById("block-" + id);
      if (element) element.classList.add("block-card--selected");
    });
    renderConnections();
    syncStylePanel();
  }

  function setSelectedBlock(id) {
    setSelectedBlocks(id ? [id] : []);
  }

  function toggleSelectedBlock(id) {
    const next = new Set(state.multiSelectedIds || []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedBlocks([...next]);
  }

  function setSelectedConnection(id) {
    state.selectedIds.connection = id;
    if (id) setSelectedBlock(null);
    renderConnections();
    syncStylePanel();
  }

  function updateConnectHighlight() {
    documentRef.querySelectorAll(".block-card--pending")
      .forEach(element => element.classList.remove("block-card--pending"));
    if (state.connectStart) {
      const blockId = typeof state.connectStart === "string"
        ? state.connectStart
        : state.connectStart.blockId;
      const element = documentRef.getElementById("block-" + blockId);
      if (element) element.classList.add("block-card--pending");
    }
  }

  return {
    setSelectedBlocks,
    setSelectedBlock,
    toggleSelectedBlock,
    setSelectedConnection,
    updateConnectHighlight
  };
}
