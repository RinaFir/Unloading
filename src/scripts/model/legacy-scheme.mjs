export function createLegacyScheme(name, createId) {
  return { id: createId(), name, blocks: [], connections: [], strokes: [] };
}

export function getRootScheme(state) {
  return state.schemes.find(scheme => scheme.id === state.currentSchemeId);
}

export function getCurrentScheme(state) {
  let scheme = getRootScheme(state);
  if (!scheme) return null;
  for (const blockId of (state.navPath || [])) {
    const parent = scheme.blocks.find(block => block.id === blockId);
    if (!parent || !parent.childSchema) break;
    scheme = parent.childSchema;
  }
  return scheme;
}

export function syncLegacySchemeColors(scheme, normalizeStyle) {
  (scheme.blocks || []).forEach(block => {
    const style = normalizeStyle(block);
    block.color = style.background;
    if (block.childSchema) syncLegacySchemeColors(block.childSchema, normalizeStyle);
  });
}
