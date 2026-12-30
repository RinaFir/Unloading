export function createBlockRenderer({
  container,
  createBlockElement,
  onMeasureBlock
}) {
  function render(blocks) {
    container.innerHTML = "";
    blocks.forEach(block => {
      const element = createBlockElement(block);
      container.appendChild(element);
      if (!block.isResized) {
        onMeasureBlock({
          blockId: block.id,
          width: element.offsetWidth,
          height: element.offsetHeight
        });
      }
    });
  }
  return { render };
}
