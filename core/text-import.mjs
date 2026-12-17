const clean = value => String(value ?? "").replace(/\r/g, "").trim();

function classifyLine(line) {
  const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
  if (heading) return { text: clean(heading[2]), level: heading[1].length - 1, kind: "heading" };
  const bullet = line.match(/^(\s*)(?:[-+*]|\d+[.)])\s+(.+)$/);
  if (bullet) return { text: clean(bullet[2]), level: 6 + Math.min(5, Math.floor(bullet[1].replace(/\t/g,"  ").length / 2)), kind: "item" };
  return null;
}

/**
 * Converts a Markdown-like document into a deterministic block/link draft.
 * Explicit relations use: Source title -> Target title: optional relation label
 */
export function parseTextDocument(source) {
  if (typeof source !== "string" || !source.trim()) throw new Error("Добавьте текст для разбора");
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks = [];
  const relations = [];
  const stack = [];
  let paragraph = [];

  const flushParagraph = () => {
    const value = clean(paragraph.join(" "));
    paragraph = [];
    if (!value) return;
    const arrow = value.match(/^(.+?)\s+(?:->|→)\s+(.+?)(?:\s*:\s*(.+))?$/);
    if (arrow) { relations.push({ from: clean(arrow[1]), to: clean(arrow[2]), label: clean(arrow[3]) }); return; }
    blocks.push({ text: value, level: stack.length ? stack[stack.length - 1].level + 1 : 0, kind: "paragraph", parentIndex: stack.length ? stack[stack.length - 1].index : null });
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushParagraph(); continue; }
    const arrowLine = line.match(/^(.+?)\s+(?:->|→)\s+(.+?)(?:\s*:\s*(.+))?$/);
    if (arrowLine) {
      flushParagraph();
      relations.push({ from: clean(arrowLine[1]), to: clean(arrowLine[2]), label: clean(arrowLine[3]) });
      continue;
    }
    const structured = classifyLine(raw);
    if (structured) {
      flushParagraph();
      while (stack.length && stack[stack.length - 1].level >= structured.level) stack.pop();
      const parentIndex = stack.length ? stack[stack.length - 1].index : null;
      const index = blocks.push({ ...structured, parentIndex }) - 1;
      stack.push({ level: structured.level, index });
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();

  for (const block of blocks) {
    if (block.parentIndex !== null && block.parentIndex !== undefined) {
      blocks[block.parentIndex].hasChildren = true;
    }
  }
  const byTitle = new Map();
  blocks.forEach((block, index) => {
    const key = block.text.toLocaleLowerCase();
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(index);
  });
  const links = [];
  const unresolved = [];
  for (const relation of relations) {
    const from = byTitle.get(relation.from.toLocaleLowerCase()) || [];
    const to = byTitle.get(relation.to.toLocaleLowerCase()) || [];
    if (from.length !== 1 || to.length !== 1) {
      unresolved.push({ ...relation, reason: from.length > 1 || to.length > 1 ? "Неоднозначное название" : "Узел не найден" });
      continue;
    }
    if (from[0] === to[0]) { unresolved.push({ ...relation, reason: "Нельзя связать узел с самим собой" }); continue; }
    links.push({ fromIndex: from[0], toIndex: to[0], label: relation.label });
  }
  return {
    blocks: blocks.map(({ text, kind, level, parentIndex, hasChildren }) => ({
      text, type: hasChildren ? "container" : kind === "heading" ? "container" : "note",
      level, parentIndex: parentIndex ?? null
    })),
    links,
    unresolved
  };
}
