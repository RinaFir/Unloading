export function borderPoint(block, towardX, towardY) {
  const cx = block.x + block.w / 2;
  const cy = block.y + block.h / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const hw = block.w / 2;
  const hh = block.h / 2;
  const sx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  const scale = Math.min(sx, sy);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

export function sidePoint(block, side, toward) {
  if (!side || side === "auto") return borderPoint(block, toward.x, toward.y);
  if (side === "top") return { x: block.x + block.w / 2, y: block.y };
  if (side === "right") return { x: block.x + block.w, y: block.y + block.h / 2 };
  if (side === "bottom") return { x: block.x + block.w / 2, y: block.y + block.h };
  return { x: block.x, y: block.y + block.h / 2 };
}

export function connectionGeometry(a, b, connection) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const p1 = sidePoint(a, connection.fromSide, cb);
  const p2 = sidePoint(b, connection.toSide, ca);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const length = Math.hypot(dx, dy) || 1;
  const toward = { x: dx / length, y: dy / length };
  const away = { x: -toward.x, y: -toward.y };
  const distance = Math.min(110, Math.max(22, length * 0.28));
  const vector = side => side === "top" ? { x: 0, y: -1 }
    : side === "right" ? { x: 1, y: 0 }
    : side === "bottom" ? { x: 0, y: 1 }
    : side === "left" ? { x: -1, y: 0 }
    : null;
  let v1 = vector(connection.fromSide);
  let v2 = vector(connection.toSide);
  // If a chosen side points away from the other block, turn the tangent toward the target.
  if (!v1 || v1.x * toward.x + v1.y * toward.y < 0.15) v1 = toward;
  if (!v2 || v2.x * away.x + v2.y * away.y < 0.15) v2 = away;
  return {
    p1,
    p2,
    c1: { x: p1.x + v1.x * distance, y: p1.y + v1.y * distance },
    c2: { x: p2.x + v2.x * distance, y: p2.y + v2.y * distance }
  };
}
