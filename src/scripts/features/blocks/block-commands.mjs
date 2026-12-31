/**
 * Model-level block operations.
 *
 * These commands mutate only the supplied scheme. UI state, rendering,
 * focus, tool switching, and persistence stay in the application composition root.
 */
export function createBlockCommands({
  createId,
  palette,
  defaultBlockStyle,
  normalizeScheme,
  random = Math.random
}) {
  if (typeof createId !== "function") throw new TypeError("createId must be a function");
  if (!Array.isArray(palette) || palette.length === 0) throw new TypeError("palette must be a non-empty array");
  if (!defaultBlockStyle || typeof defaultBlockStyle !== "object") {
    throw new TypeError("defaultBlockStyle must be an object");
  }
  if (typeof normalizeScheme !== "function") throw new TypeError("normalizeScheme must be a function");

  function addBlockAt(scheme, position) {
    if (!scheme) throw new Error("Активная схема не найдена");
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
      throw new TypeError("position must contain finite x and y coordinates");
    }
    const color = palette[Math.floor(random() * palette.length)];
    const block = {
      id: createId(),
      x: position.x - 30,
      y: position.y - 22,
      w: 60,
      h: 30,
      text: "",
      color,
      style: Object.assign({}, defaultBlockStyle, { background: color })
    };
    scheme.blocks.push(block);
    return block;
  }

  function deleteBlock(scheme, id) {
    if (!scheme) throw new Error("Активная схема не найдена");
    const previousLength = scheme.blocks.length;
    scheme.blocks = scheme.blocks.filter(block => block.id !== id);
    scheme.connections = scheme.connections.filter(connection =>
      connection.fromId !== id && connection.toId !== id
    );
    return scheme.blocks.length !== previousLength;
  }

  function duplicateBlock(scheme, id) {
    if (!scheme) throw new Error("Активная схема не найдена");
    const block = scheme.blocks.find(item => item.id === id);
    if (!block) return null;
    const copy = Object.assign({}, block, {
      id: createId(),
      x: block.x + 26,
      y: block.y + 26,
      childSchema: block.childSchema ? normalizeScheme(block.childSchema) : null
    });
    scheme.blocks.push(copy);
    return copy;
  }

  return { addBlockAt, deleteBlock, duplicateBlock };
}
