export function createBlockResizeController({
  state,
  documentRef,
  windowRef,
  setSelectedBlock,
  renderConnections,
  positionStylePanel,
  scheduleSave
}) {
  function startBlockResize(event, block) {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    setSelectedBlock(block.id);

    const startX = event.clientX;
    const startY = event.clientY;
    const originalWidth = Math.max(70, Number(block.w) || 180);
    const originalHeight = Math.max(44, Number(block.h) || 84);
    const pointerId = event.pointerId;
    const captureTarget = event.currentTarget;
    let changed = false;
    let finished = false;

    try { captureTarget.setPointerCapture(pointerId); } catch (_) {}

    function cleanup() {
      if (finished) return;
      finished = true;
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", finish);
      windowRef.removeEventListener("pointercancel", finish);
      try {
        if (captureTarget.hasPointerCapture(pointerId)) captureTarget.releasePointerCapture(pointerId);
      } catch (_) {}
    }

    function move(nextEvent) {
      if (finished || nextEvent.pointerId !== pointerId) return;
      const width = Math.max(70, originalWidth + (nextEvent.clientX - startX) / state.scale);
      const height = Math.max(44, originalHeight + (nextEvent.clientY - startY) / state.scale);
      if (Math.abs(width - block.w) < 0.01 && Math.abs(height - block.h) < 0.01) return;

      block.w = width;
      block.h = height;
      block.isResized = true;
      changed = true;

      const element = documentRef.getElementById("block-" + block.id);
      if (element) {
        element.classList.add("block-card--resized");
        element.style.width = width + "px";
        element.style.height = height + "px";
        const text = element.querySelector(".block-card__text");
        if (text) {
          text.style.width = "100%";
          text.style.maxWidth = "100%";
        }
      }
      renderConnections();
      positionStylePanel();
    }

    function finish(nextEvent) {
      if (nextEvent && nextEvent.pointerId !== pointerId) return;
      cleanup();
      if (changed) scheduleSave();
    }

    windowRef.addEventListener("pointermove", move);
    windowRef.addEventListener("pointerup", finish);
    windowRef.addEventListener("pointercancel", finish);
  }

  return { startBlockResize };
}
