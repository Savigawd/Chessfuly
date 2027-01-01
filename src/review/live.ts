/**
 * Live move classification: a move that is not covered by a game review is
 * classified as soon as the analysis cache holds both the position before it
 * and the position after it at a useful depth. Uses the same rules as the full
 * review (reviewGame), so the two never disagree at the same depth.
 */
import type { GameNode } from "../chess/game";
import { cachedLines } from "../engine/analysis";
import type { PvLine } from "../engine/types";
import { isBookPosition, openingsTable } from "../chess/openings";
import { reviewGame, terminalEval, type PositionEval, type ReviewedMove } from "./classify";

/** Below this depth a live label would flicker as the search deepens. */
export const LIVE_MIN_DEPTH = 14;

function toEval(lines: PvLine[]): PositionEval {
  return {
    lines: lines.map((l) => ({ cp: l.cp ?? undefined, mate: l.mate ?? undefined, pv: l.pv, depth: l.depth, bound: l.bound ?? null })),
    depth: lines[0]?.depth ?? 0,
  };
}

const memo = new Map<string, ReviewedMove>();

/** Book needs no engine: every position from the start to this move is opening theory (as in reviewGame's bookDepth). */
function bookMove(node: GameNode, parent: GameNode): ReviewedMove | undefined {
  const t = openingsTable();
  if (!t || parent.pos.legalMoves().length === 1) return undefined;
  for (let n: GameNode | null = node; n?.parent; n = n.parent) if (!isBookPosition(n.pos, t)) return undefined;
  return {
    index: 0,
    nodeId: node.id,
    color: parent.pos.turn,
    san: node.san,
    uci: node.uci,
    moveNumber: Math.floor((node.ply - 1) / 2) + 1,
    cls: "book",
    winBefore: 50,
    winAfter: 50,
    winLoss: 0,
    cpLoss: 0,
    accuracy: 100,
    evalAfter: {},
    evalBest: {},
    depth: 0,
    borderline: false,
    confidence: "high",
    explanation: ["Opening theory."],
    critical: false,
    missed: false,
  };
}

export function liveClass(node: GameNode): ReviewedMove | undefined {
  const parent = node.parent;
  if (!parent || !node.move) return undefined;
  const book = bookMove(node, parent);
  if (book) return book;
  const before = cachedLines(parent.pos.key());
  if (!before || before.depth < LIVE_MIN_DEPTH || !before.lines.length) return undefined;
  const terminal = terminalEval(node.pos);
  const after = terminal ? null : cachedLines(node.pos.key());
  if (!terminal && (!after || after.depth < LIVE_MIN_DEPTH || !after.lines.length)) return undefined;
  const k = `${parent.pos.key()}|${node.uci}|${before.depth}|${after?.depth ?? "t"}`;
  const hit = memo.get(k);
  if (hit) return { ...hit, nodeId: node.id };
  const evals = [toEval(before.lines), terminal ?? toEval(after!.lines)];
  const r = reviewGame([parent.pos, node.pos], [{ nodeId: node.id, uci: node.uci, san: node.san }], evals, openingsTable()).moves[0];
  if (memo.size > 4000) memo.clear();
  memo.set(k, r);
  return r;
}
