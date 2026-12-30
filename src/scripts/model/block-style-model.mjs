export function normalizeBlockStyle(block, defaultBlockStyle) {
  const hasSavedBackground = !!(block.style && block.style.background);
  block.style = Object.assign({}, defaultBlockStyle, block.style || {});
  if (!hasSavedBackground && block.color) block.style.background = block.color;
  // Migrate the previous dark-on-light defaults to readable light text on dark blocks.
  if (block.style.color === "#23262B") block.style.color = defaultBlockStyle.color;
  if (Number(block.style.padding) === 6) block.style.padding = 4;
  // Saved block color is the source of truth; opening a scheme must not recolor it.
  block.color = block.style.background;
  return block.style;
}
