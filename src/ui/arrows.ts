/**
 * Arrow geometry for the board, in board units (one square = 1, board = 8×8),
 * so arrows scale with the board without any pixel maths.
 *
 * An arrow is one closed outline (shaft + head) rather than a line with a
 * marker: the head stays proportionate to the shaft at every thickness, never
 * overshoots the target square, and overlapping arrows blend cleanly.
 */

export interface ArrowSpec {
  /** Square centres in board units (col + 0.5, row + 0.5). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Shaft thickness in board units. */
  width: number;
  /** Knight moves are drawn as an L. */
  knight?: boolean;
  /** Pull the tip back from the target centre (used when several arrows share a target). */
  tipInset?: number;
  /** Shift sideways (used for opposing arrows on the same line). */
  offset?: number;
}

/** Head proportions relative to the shaft width. */
const HEAD_LEN = 2.3;
const HEAD_HALF = 1.55;

function pt(x: number, y: number) {
  return `${+x.toFixed(4)} ${+y.toFixed(4)}`;
}

/** Outline path ("d" attribute) for a straight or L-shaped arrow. */
export function arrowPath(a: ArrowSpec): string {
  const w = a.width;
  const headLen = Math.min(w * HEAD_LEN, 0.42);
  const headHalf = Math.max(w * HEAD_HALF, w * 0.9);
  let { x1, y1, x2, y2 } = a;
  if (a.offset) {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const nx = -(y2 - y1) / len;
    const ny = (x2 - x1) / len;
    x1 += nx * a.offset;
    y1 += ny * a.offset;
    x2 += nx * a.offset;
    y2 += ny * a.offset;
  }
  // Start slightly off the origin centre so the moving piece stays visible.
  const startInset = 0.18;
  // The tip stops short of the target centre so it points at the square, not through it.
  const tipInset = 0.14 + (a.tipInset ?? 0);

  if (a.knight) {
    // Long leg first, then the short leg into the target.
    const dx = x2 - x1;
    const dy = y2 - y1;
    const horizontalFirst = Math.abs(dx) > Math.abs(dy);
    const cx = horizontalFirst ? x2 : x1;
    const cy = horizontalFirst ? y1 : y2;
    const s1 = segDir(x1, y1, cx, cy);
    const s2 = segDir(cx, cy, x2, y2);
    const sx = x1 + s1.ux * startInset;
    const sy = y1 + s1.uy * startInset;
    const tx = x2 - s2.ux * tipInset;
    const ty = y2 - s2.uy * tipInset;
    const bx = tx - s2.ux * headLen;
    const by = ty - s2.uy * headLen;
    const h = w / 2;
    // Outline: left side of leg 1, corner, left side of leg 2, head, right side back.
    const n1 = { x: -s1.uy, y: s1.ux };
    const n2 = { x: -s2.uy, y: s2.ux };
    // The legs are perpendicular, so each side's offset lines meet at the elbow ± h·(n1 + n2).
    const cornerL = { x: cx + (n1.x + n2.x) * h, y: cy + (n1.y + n2.y) * h };
    const cornerR = { x: cx - (n1.x + n2.x) * h, y: cy - (n1.y + n2.y) * h };
    return [
      "M",
      pt(sx + n1.x * h, sy + n1.y * h),
      "L",
      pt(cornerL.x, cornerL.y),
      "L",
      pt(bx + n2.x * h, by + n2.y * h),
      "L",
      pt(bx + n2.x * headHalf, by + n2.y * headHalf),
      "L",
      pt(tx, ty),
      "L",
      pt(bx - n2.x * headHalf, by - n2.y * headHalf),
      "L",
      pt(bx - n2.x * h, by - n2.y * h),
      "L",
      pt(cornerR.x, cornerR.y),
      "L",
      pt(sx - n1.x * h, sy - n1.y * h),
      "Z",
    ].join(" ");
  }

  const d = segDir(x1, y1, x2, y2);
  const sx = x1 + d.ux * startInset;
  const sy = y1 + d.uy * startInset;
  const tx = x2 - d.ux * tipInset;
  const ty = y2 - d.uy * tipInset;
  const bx = tx - d.ux * headLen;
  const by = ty - d.uy * headLen;
  const nx = -d.uy;
  const ny = d.ux;
  const h = w / 2;
  return [
    "M",
    pt(sx + nx * h, sy + ny * h),
    "L",
    pt(bx + nx * h, by + ny * h),
    "L",
    pt(bx + nx * headHalf, by + ny * headHalf),
    "L",
    pt(tx, ty),
    "L",
    pt(bx - nx * headHalf, by - ny * headHalf),
    "L",
    pt(bx - nx * h, by - ny * h),
    "L",
    pt(sx - nx * h, sy - ny * h),
    "Z",
  ].join(" ");
}

function segDir(x1: number, y1: number, x2: number, y2: number) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  return { ux: (x2 - x1) / len, uy: (y2 - y1) / len, len };
}

export function isKnightJump(dc: number, dr: number) {
  const a = Math.abs(dc);
  const b = Math.abs(dr);
  return (a === 1 && b === 2) || (a === 2 && b === 1);
}

export interface PlacedArrow {
  key: string;
  orig: number;
  dest: number;
  tipInset: number;
  offset: number;
}

/**
 * Resolve overlaps between arrows (given in drawing order):
 * - exact duplicates are drawn once (the later one wins),
 * - arrows sharing a target stop at the edge of the square so their heads don't pile up,
 * - two arrows on the same line in opposite directions are moved apart.
 */
export function layoutArrows(list: { orig: number; dest: number }[]): PlacedArrow[] {
  const seen = new Map<string, number>();
  list.forEach((a, i) => seen.set(`${a.orig}-${a.dest}`, i));
  const unique = list.filter((a, i) => seen.get(`${a.orig}-${a.dest}`) === i);
  const intoCount = new Map<number, number>();
  for (const a of unique) intoCount.set(a.dest, (intoCount.get(a.dest) ?? 0) + 1);
  const keys = new Set(unique.map((a) => `${a.orig}-${a.dest}`));
  return unique.map((a) => {
    const opposite = keys.has(`${a.dest}-${a.orig}`);
    return {
      key: `${a.orig}-${a.dest}`,
      orig: a.orig,
      dest: a.dest,
      tipInset: (intoCount.get(a.dest) ?? 1) > 1 ? 0.16 : 0,
      offset: opposite ? 0.11 : 0,
    };
  });
}
