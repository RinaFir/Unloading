export function createBlockView({
  documentRef,
  palette,
  getViewState,
  applyStyle,
  onTextInput,
  onColorSelect,
  onSelect,
  onToggleSelect,
  onClearConnection,
  onPanStart,
  onConnectBlock,
  onConnectPort,
  onOpenChild,
  onOpenTextImporter,
  onDuplicate,
  onDelete,
  onDragStart,
  onResizeStart
}) {
  function createElement(block, styleSnapshot) {
    const viewState = getViewState();
    const selectedIds = viewState.selectedBlockIds || [];
    const element = documentRef.createElement("div");
    element.className = "block-card"
      + (selectedIds.includes(block.id) ? " block-card--selected" : "")
      + (viewState.connectStartBlockId === block.id ? " block-card--pending" : "");
    element.id = "block-" + block.id;
    element.style.left = block.x + "px";
    element.style.top = block.y + "px";

    if (block.isResized) {
      element.classList.add("block-card--resized");
      element.style.width = Math.max(70, Number(block.w) || 180) + "px";
      element.style.height = Math.max(44, Number(block.h) || 84) + "px";
    }

    const handle = documentRef.createElement("div");
    handle.className = "block-card__handle";
    const grip = documentRef.createElement("div");
    grip.className = "block-card__grip";
    handle.appendChild(grip);
    element.appendChild(handle);

    ["top", "right", "bottom", "left"].forEach(side => {
      const port = documentRef.createElement("button");
      port.type = "button";
      port.className = "block-card__port";
      port.dataset.side = side;
      port.title = "Начало / конец связи: " + ({
        top: "сверху", right: "справа", bottom: "снизу", left: "слева"
      }[side]);
      port.addEventListener("pointerdown", event => event.stopPropagation());
      port.addEventListener("click", event => {
        event.stopPropagation();
        if (getViewState().tool === "connect") onConnectPort({ blockId: block.id, side });
      });
      element.appendChild(port);
    });

    const text = documentRef.createElement("div");
    text.className = "block-card__text";
    text.contentEditable = "true";
    text.spellcheck = false;
    text.textContent = block.text || "";
    if (block.isResized) {
      text.style.width = "100%";
      text.style.maxWidth = "100%";
    }
    text.addEventListener("focus", () => onSelect({ blockId: block.id }));
    text.addEventListener("input", () => {
      onTextInput({ blockId: block.id, text: text.innerText });
    });
    text.addEventListener("pointerdown", event => event.stopPropagation());
    element.appendChild(text);

    if (block.childSchema) {
      element.classList.add("block-card--container");
      const meta = documentRef.createElement("div");
      meta.className = "block-card__submeta";
      const label = documentRef.createElement("span");
      label.textContent = "РАЗДЕЛ · " + block.childSchema.blocks.length + " БЛОК(ОВ)";
      const enter = documentRef.createElement("button");
      enter.type = "button";
      enter.textContent = "ОТКРЫТЬ ↗";
      enter.addEventListener("pointerdown", event => event.stopPropagation());
      enter.addEventListener("click", event => {
        event.stopPropagation();
        onOpenChild({ blockId: block.id });
      });
      meta.appendChild(label);
      meta.appendChild(enter);
      element.appendChild(meta);
    }

    const toolbar = documentRef.createElement("div");
    toolbar.className = "block-card__toolbar";
    const breakdown = documentRef.createElement("button");
    breakdown.className = "block-card__action";
    breakdown.title = "Разложить текст на вложенные блоки";
    breakdown.textContent = "Разложить";
    breakdown.addEventListener("pointerdown", event => event.stopPropagation());
    breakdown.addEventListener("click", () => onOpenTextImporter({ blockId: block.id }));
    toolbar.appendChild(breakdown);

    if (block.childSchema) {
      const enter = documentRef.createElement("button");
      enter.className = "block-card__action";
      enter.title = "Открыть вложенную схему";
      enter.textContent = "Внутрь ↗";
      enter.addEventListener("pointerdown", event => event.stopPropagation());
      enter.addEventListener("click", () => onOpenChild({ blockId: block.id }));
      toolbar.appendChild(enter);
    }

    const duplicate = documentRef.createElement("button");
    duplicate.className = "block-card__action";
    duplicate.title = "Дублировать";
    duplicate.textContent = "⧉";
    duplicate.addEventListener("pointerdown", event => event.stopPropagation());
    duplicate.addEventListener("click", () => onDuplicate({ blockId: block.id }));

    const remove = documentRef.createElement("button");
    remove.className = "block-card__action";
    remove.title = "Удалить";
    remove.textContent = "✕";
    remove.addEventListener("pointerdown", event => event.stopPropagation());
    remove.addEventListener("click", () => onDelete({ blockId: block.id }));

    const colors = documentRef.createElement("div");
    colors.className = "block-card__palette";
    palette.forEach(color => {
      const swatch = documentRef.createElement("button");
      swatch.className = "block-card__swatch";
      swatch.style.background = color;
      swatch.addEventListener("pointerdown", event => event.stopPropagation());
      swatch.addEventListener("click", () => onColorSelect({ blockId: block.id, color }));
      colors.appendChild(swatch);
    });

    toolbar.appendChild(duplicate);
    toolbar.appendChild(remove);
    toolbar.appendChild(colors);
    element.appendChild(toolbar);

    const resizeHandle = documentRef.createElement("button");
    resizeHandle.type = "button";
    resizeHandle.className = "block-card__resize-handle";
    resizeHandle.setAttribute("aria-label", "Изменить размер блока");
    resizeHandle.title = "Изменить размер блока";
    resizeHandle.textContent = "◢";
    resizeHandle.addEventListener("pointerdown", event => {
      onResizeStart({ event, blockId: block.id });
    });
    element.appendChild(resizeHandle);

    applyStyle(styleSnapshot, element);

    handle.addEventListener("pointerdown", event => {
      event.stopPropagation();
      const tool = getViewState().tool;
      if (tool === "pan") onPanStart({ event, blockId: block.id });
      if (tool === "select") onDragStart({ event, blockId: block.id });
    });

    element.addEventListener("click", event => {
      if (getViewState().tool === "connect") {
        event.stopPropagation();
        onConnectBlock({ blockId: block.id });
      }
    });

    element.addEventListener("pointerdown", event => {
      const tool = getViewState().tool;
      if (tool === "pan") {
        event.stopPropagation();
        onPanStart({ event, blockId: block.id });
        return;
      }
      event.stopPropagation();
      if (tool === "connect") return;
      if (tool === "select") {
        const currentSelectedIds = getViewState().selectedBlockIds || [];
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
          onToggleSelect({ blockId: block.id });
        } else if (!currentSelectedIds.includes(block.id)) {
          onSelect({ blockId: block.id });
        }
        onClearConnection();
      }
    });

    return element;
  }

  return { createElement };
}
