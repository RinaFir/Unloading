export function createBlockDragController({
  state,
  getCurrentScheme,
  documentRef,
  windowRef,
  setSelectedBlock,
  setSelectedConnection,
  renderConnections,
  positionStylePanel,
  scheduleSave
}) {
  function startBlockDrag(event, block) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();

    if (!(state.multiSelectedIds || []).includes(block.id)) {
      setSelectedBlock(block.id);
    }
    setSelectedConnection(null);

    const group = (state.multiSelectedIds || [block.id])
      .map(id => getCurrentScheme().blocks.find(item => item.id === id))
      .filter(Boolean);
    const origins = group.map(item => ({ block: item, x: item.x, y: item.y }));
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const captureTarget = event.currentTarget;

    try {
      captureTarget.setPointerCapture(pointerId);
    } catch (_) {}

    let moved = false;
    let finished = false;

    function cleanup() {
      if (finished) return;
      finished = true;
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", up);
      windowRef.removeEventListener("pointercancel", up);
      try {
        if (captureTarget.hasPointerCapture(pointerId)) {
          captureTarget.releasePointerCapture(pointerId);
        }
      } catch (_) {}
    }

    function move(nextEvent) {
      if (nextEvent.pointerId !== pointerId || finished) return;
      const dx = (nextEvent.clientX - startX) / state.scale;
      const dy = (nextEvent.clientY - startY) / state.scale;
      if (Math.abs(dx) + Math.abs(dy) > 0.5) moved = true;

      origins.forEach(({ block: item, x, y }) => {
        item.x = x + dx;
        item.y = y + dy;
        const element = documentRef.getElementById("block-" + item.id);
        if (element) {
          element.style.left = item.x + "px";
          element.style.top = item.y + "px";
        }
      });

      renderConnections();
      positionStylePanel();
    }

    function up(nextEvent) {
      if (nextEvent && nextEvent.pointerId !== pointerId) return;
      cleanup();
      if (moved) scheduleSave();
    }

    windowRef.addEventListener("pointermove", move);
    windowRef.addEventListener("pointerup", up);
    windowRef.addEventListener("pointercancel", up);
  }

  return { startBlockDrag };
}
