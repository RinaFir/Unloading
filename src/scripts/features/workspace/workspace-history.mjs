export function createWorkspaceHistory({
  state,
  storage,
  clamp,
  render,
  fitToContent,
  onButtonsChange,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout
}) {
  const STORAGE_KEY = "ploskost.workspace.v1";
  const HISTORY_LIMIT = 100;
  let saveTimer = null;
  let lastSnapshot = "";
  let applyingHistory = false;
  const undoStack = [];
  const redoStack = [];

  function snapshot() {
    return JSON.stringify({
      schemes: state.schemes,
      currentSchemeId: state.currentSchemeId,
      navPath: state.navPath
    });
  }

  function notifyButtons() {
    onButtonsChange(undoStack.length > 0, redoStack.length > 0);
  }

  function commit(beforeSnapshot) {
    if (applyingHistory) return;
    const next = snapshot();
    if (next === beforeSnapshot) return;
    undoStack.push(beforeSnapshot);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    lastSnapshot = next;
    notifyButtons();
  }

  function trackChanges() {
    if (applyingHistory) return;
    const next = snapshot();
    if (!lastSnapshot) {
      lastSnapshot = next;
      return;
    }
    if (next === lastSnapshot) return;
    undoStack.push(lastSnapshot);
    if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    redoStack.length = 0;
    lastSnapshot = next;
    notifyButtons();
  }

  function persistNow() {
    try {
      const payload = {
        version: 1,
        schemes: state.schemes,
        currentSchemeId: state.currentSchemeId,
        navPath: state.navPath,
        pan: state.pan,
        scale: state.scale
      };
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (error) {
      console.warn("Не удалось сохранить рабочее пространство Ploskost", error);
    }
  }

  function restore() {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || saved.version !== 1 || !Array.isArray(saved.schemes) || !saved.schemes.length) return;
      const valid = saved.schemes.filter(scheme =>
        scheme && typeof scheme.id === "string" &&
        Array.isArray(scheme.blocks) && Array.isArray(scheme.connections)
      );
      if (!valid.length) return;
      state.schemes = valid;
      state.currentSchemeId = valid.some(scheme => scheme.id === saved.currentSchemeId)
        ? saved.currentSchemeId
        : valid[0].id;
      state.navPath = Array.isArray(saved.navPath)
        ? saved.navPath.filter(value => typeof value === "string")
        : [];
      state.pan = saved.pan && Number.isFinite(saved.pan.x) && Number.isFinite(saved.pan.y)
        ? saved.pan
        : { x: 0, y: 0 };
      state.scale = Number.isFinite(saved.scale) ? clamp(saved.scale, 0.05, 3) : 1;

      // Не оставляем путь к вложенному уровню, которого больше нет.
      let scheme = state.schemes.find(item => item.id === state.currentSchemeId);
      const safePath = [];
      for (const id of state.navPath) {
        const parent = scheme && scheme.blocks.find(block => block.id === id);
        if (!parent || !parent.childSchema) break;
        safePath.push(id);
        scheme = parent.childSchema;
      }
      state.navPath = safePath;
    } catch (error) {
      console.warn("Не удалось восстановить рабочее пространство Ploskost", error);
    }
  }

  function applySnapshot(value) {
    applyingHistory = true;
    try {
      const data = JSON.parse(value);
      state.schemes = data.schemes;
      state.currentSchemeId = data.currentSchemeId;
      state.navPath = data.navPath || [];
      state.selectedIds = { block: null, connection: null };
      state.multiSelectedIds = [];
      state.connectStart = null;
      lastSnapshot = snapshot();
    } finally {
      applyingHistory = false;
    }
    render();
    fitToContent();
    persistNow();
    notifyButtons();
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    applySnapshot(undoStack.pop());
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    applySnapshot(redoStack.pop());
  }

  function scheduleSave() {
    if (saveTimer !== null) clearTimeoutFn(saveTimer);
    saveTimer = setTimeoutFn(() => {
      saveTimer = null;
      trackChanges();
      persistNow();
    }, 180);
  }

  function initialize() {
    lastSnapshot = snapshot();
    notifyButtons();
  }

  return {
    snapshot,
    commit,
    restore,
    persistNow,
    scheduleSave,
    undo,
    redo,
    initialize
  };
}
