export function createBlockStylePanel({
  panel,
  hint,
  inputs,
  openButton,
  toggleButton,
  closeButton,
  locateButton,
  header,
  state,
  getSelectedBlock,
  getBlockStyle,
  onStyleChange,
  windowRef = window
}) {
  function sync() {
    const block = getSelectedBlock();
    if (state.selectedIds.connection) state.stylePanelOpen = false;
    const visible = state.blockStylesActive && state.stylePanelOpen && !state.selectedIds.connection;
    panel.classList.toggle("block-style-panel--hidden", !visible);
    hint.textContent = block
      ? "Изменения оформления применяются к выбранному блоку."
      : "Общая ширина применяется ко всем блокам.";
    Object.entries(inputs).forEach(([key, input]) => {
      input.disabled = !block;
      if (block) input.value = getBlockStyle(block)[key];
    });
  }

  function setOpen(open) {
    state.stylePanelOpen = Boolean(open);
    panel.classList.remove("block-style-panel--collapsed");
    sync();
  }

  openButton.addEventListener("click", () => {
    if (!state.blockStylesActive) return;
    setOpen(!state.stylePanelOpen);
  });

  toggleButton.addEventListener("click", () => {
    panel.classList.toggle("block-style-panel--collapsed");
  });

  closeButton.addEventListener("click", () => setOpen(false));

  locateButton.addEventListener("click", () => {
    state.stylePanelManual = false;
    panel.classList.remove("block-style-panel--manual-position");
  });

  header.addEventListener("pointerdown", event => {
    if (event.target.closest("button")) return;
    event.preventDefault();
    const rect = panel.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    panel.setPointerCapture?.(event.pointerId);

    function move(moveEvent) {
      const maxLeft = windowRef.innerWidth - panel.offsetWidth - 8;
      const maxTop = windowRef.innerHeight - panel.offsetHeight - 8;
      const left = Math.min(Math.max(startLeft + moveEvent.clientX - startX, 8), Math.max(8, maxLeft));
      const top = Math.min(Math.max(startTop + moveEvent.clientY - startY, 8), Math.max(8, maxTop));
      panel.style.left = Math.round(left) + "px";
      panel.style.top = Math.round(top) + "px";
      panel.style.right = "auto";
      panel.style.bottom = "auto";
      state.stylePanelManual = true;
      panel.classList.add("block-style-panel--manual-position");
    }

    function up() {
      windowRef.removeEventListener("pointermove", move);
      windowRef.removeEventListener("pointerup", up);
    }

    windowRef.addEventListener("pointermove", move);
    windowRef.addEventListener("pointerup", up);
  });

  Object.entries(inputs).forEach(([key, input]) => {
    const change = () => onStyleChange(key, input.value);
    input.addEventListener("input", change);
    input.addEventListener("change", change);
  });

  return { sync, setOpen };
}
