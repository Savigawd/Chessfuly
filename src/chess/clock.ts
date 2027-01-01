/**
 * Time spent per move, from the clocks a PGN records: [%emt] when present,
 * otherwise the difference between the mover's [%clk] readings (plus the
 * increment from the TimeControl tag). Nothing is estimated: a move without
 * clock data has no time.
 */
import type { GameNode } from "./game";

export interface TimeControl {
  base: number;
  inc: number;
}

/** "600+5" -> { base: 600, inc: 5 }; "40/7200:3600" -> first period; "-" / "?" -> null. */
export function parseTimeControl(tag: string | undefined): TimeControl | null {
  if (!tag) return null;
  const first = tag.split(":")[0];
  const m = /^(?:\d+\/)?(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/.exec(first.trim());
  return m ? { base: +m[1], inc: m[2] ? +m[2] : 0 } : null;
}

export function moveSeconds(node: GameNode, tc: TimeControl | null): number | undefined {
  if (node.emt !== undefined) return node.emt;
  if (node.clock === undefined || !node.parent) return undefined;
  const inc = tc?.inc ?? 0;
  const prev = node.parent.parent;
  if (prev?.parent && prev.clock !== undefined) return Math.max(0, prev.clock - node.clock + inc);
  // The mover's first move: compare with the starting time.
  if (!prev?.parent && tc) return Math.max(0, tc.base - node.clock + inc);
  return undefined;
}

export function formatMoveTime(s: number): string {
  if (s < 10) return `${Number.isInteger(s) ? s : s.toFixed(1)}s`;
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s % 60);
  if (m < 60) return `${m}:${String(rest).padStart(2, "0")}`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}
