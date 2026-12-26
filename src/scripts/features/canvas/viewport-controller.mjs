const MIN_SCALE = 0.05;
const MAX_SCALE = 3;

export function createViewportController({
  state,
  viewport,
  world,
  dotgrid,
  readout,
  zoomPct,
  clamp,
  getCurrentScheme,
  positionStylePanel
}) {
  function screenToWorld(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return {
      x: (x - state.pan.x) / state.scale,
      y: (y - state.pan.y) / state.scale
    };
  }

  function applyTransform() {
    world.style.transform = "translate(" + state.pan.x + "px," + state.pan.y + "px) scale(" + state.scale + ")";
    dotgrid.style.backgroundPosition = state.pan.x + "px " + state.pan.y + "px";
    dotgrid.style.backgroundSize = (20 * state.scale) + "px " + (20 * state.scale) + "px";
    zoomPct.textContent = Math.round(state.scale * 100) + "%";
  }

  function updateReadout() {
    const rect = viewport.getBoundingClientRect();
    const center = screenToWorld(
      viewport.clientWidth / 2 + rect.left,
      viewport.clientHeight / 2 + rect.top
    );
    readout.textContent = "x:" + Math.round(center.x) + " y:" + Math.round(center.y) + "  " + Math.round(state.scale * 100) + "%";
  }

  function zoomAt(clientX, clientY, factor) {
    const rect = viewport.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const worldX = (mx - state.pan.x) / state.scale;
    const worldY = (my - state.pan.y) / state.scale;
    const newScale = clamp(state.scale * factor, MIN_SCALE, MAX_SCALE);
    state.pan.x = mx - worldX * newScale;
    state.pan.y = my - worldY * newScale;
    state.scale = newScale;
    applyTransform();
    updateReadout();
    positionStylePanel();
  }

  function zoomReset() {
    state.scale = 1;
    state.pan = {
      x: viewport.clientWidth / 2 - 200,
      y: viewport.clientHeight / 2 - 150
    };
    applyTransform();
    updateReadout();
  }

  function fitToContent() {
    const scheme = getCurrentScheme();
    const blocks = scheme ? scheme.blocks : [];
    if (!blocks.length) {
      zoomReset();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    blocks.forEach(block => {
      minX = Math.min(minX, block.x);
      minY = Math.min(minY, block.y);
      maxX = Math.max(maxX, block.x + block.w);
      maxY = Math.max(maxY, block.y + block.h);
    });
    const padding = 90;
    const width = (maxX - minX) + padding * 2;
    const height = (maxY - minY) + padding * 2;
    const viewportWidth = viewport.clientWidth;
    const viewportHeight = viewport.clientHeight;
    const scale = clamp(Math.min(viewportWidth / width, viewportHeight / height), MIN_SCALE, 2);
    state.scale = scale;
    state.pan.x = viewportWidth / 2 - ((minX + maxX) / 2) * scale;
    state.pan.y = viewportHeight / 2 - ((minY + maxY) / 2) * scale;
    applyTransform();
    updateReadout();
    positionStylePanel();
  }

  return { screenToWorld, applyTransform, updateReadout, zoomAt, zoomReset, fitToContent };
}
