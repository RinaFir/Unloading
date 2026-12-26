export function createPanController({
  state,
  viewport,
  windowRef,
  applyTransform,
  updateReadout,
  positionStylePanel,
  updateCursor
}) {
  function startPan(event) {
    if (event.button !== undefined && event.button !== 0 && event.button !== 1) return;
    event.preventDefault();

    const startX = event.clientX;
    const startY = event.clientY;
    const original = { x: state.pan.x, y: state.pan.y };
    const pointerId = event.pointerId;
    const target = event.currentTarget && event.currentTarget.setPointerCapture
      ? event.currentTarget
      : viewport;
    try {
      if (pointerId !== undefined) target.setPointerCapture(pointerId);
    } catch (_) {}

    let finished = false;
    viewport.style.cursor = "grabbing";

    function cleanup() {
      if (finished) return;
      finished = true;
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", up);
      windowRef.removeEventListener("pointercancel", up);
      try {
        if (pointerId !== undefined && target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
      } catch (_) {}
      updateCursor();
    }

    function move(nextEvent) {
      if (finished || (pointerId !== undefined && nextEvent.pointerId !== pointerId)) return;
      state.pan.x = original.x + (nextEvent.clientX - startX);
      state.pan.y = original.y + (nextEvent.clientY - startY);
      applyTransform();
      updateReadout();
      positionStylePanel();
    }

    function up(nextEvent) {
      if (nextEvent && pointerId !== undefined && nextEvent.pointerId !== pointerId) return;
      cleanup();
    }

    windowRef.addEventListener("pointermove", move);
    windowRef.addEventListener("pointerup", up);
    windowRef.addEventListener("pointercancel", up);
  }

  return { startPan };
}
