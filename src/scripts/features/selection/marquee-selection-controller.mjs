export function createMarqueeSelectionController({
  state,
  viewport,
  blocksLayer,
  documentRef,
  windowRef,
  setSelectedBlocks,
  setSelectedBlock,
  setSelectedConnection,
  scheduleSave
}) {
  function startMarqueeSelection(event) {
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const initial = new Set(additive ? (state.multiSelectedIds || []) : []);
    const startX = event.clientX;
    const startY = event.clientY;
    const viewportRect = viewport.getBoundingClientRect();
    const box = documentRef.createElement("div");
    box.className = "workspace__selection-marquee";
    viewport.appendChild(box);

    let lastX = startX;
    let lastY = startY;
    let moved = false;
    let finished = false;

    function move(nextEvent) {
      lastX = nextEvent.clientX;
      lastY = nextEvent.clientY;
      if (Math.abs(lastX - startX) + Math.abs(lastY - startY) > 4) moved = true;
      if (!moved) return;

      box.style.left = (Math.min(startX, lastX) - viewportRect.left) + "px";
      box.style.top = (Math.min(startY, lastY) - viewportRect.top) + "px";
      box.style.width = Math.abs(lastX - startX) + "px";
      box.style.height = Math.abs(lastY - startY) + "px";
    }

    function cleanup() {
      if (finished) return;
      finished = true;
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", finish);
      windowRef.removeEventListener("pointercancel", finish);
      box.remove();
    }

    function finish() {
      if (finished) return;
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", finish);
      windowRef.removeEventListener("pointercancel", finish);
      if (moved) {
        const left = Math.min(startX, lastX);
        const right = Math.max(startX, lastX);
        const top = Math.min(startY, lastY);
        const bottom = Math.max(startY, lastY);
        const hits = [...blocksLayer.querySelectorAll(".block-card")]
          .filter(element => {
            const rect = element.getBoundingClientRect();
            return rect.right >= left && rect.left <= right
              && rect.bottom >= top && rect.top <= bottom;
          })
          .map(element => element.id.slice(6));
        setSelectedBlocks([...new Set([...initial, ...hits])]);
      } else if (!additive) {
        setSelectedBlock(null);
        setSelectedConnection(null);
      }
      cleanup();
      scheduleSave();
    }

    windowRef.addEventListener("pointermove", move);
    windowRef.addEventListener("pointerup", finish);
    windowRef.addEventListener("pointercancel", finish);
  }

  return { startMarqueeSelection };
}
