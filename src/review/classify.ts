/**
 * Game review: move classification, accuracy and explanations.
 *
 * Pure functions over engine evaluations, so they are unit-testable without an
 * engine. All thresholds are documented in docs/REVIEW.md and defined below.
 *
 * Evaluations are converted to *win percentage* for the side to move with the
 * logistic model 50 + 50·(2/(1+e^(−0.00368208·cp)) − 1). A move's cost is the
 * drop in the mover's win percentage between the best line and the line the
 * move led to. Working in win percentage rather than centipawns means that
 * losing 2 pawns when already +9 costs little, while the same loss from an
 * equal position is a real mistake.
 */
import { opposite, PIECE_VALUES, squareName, type Color, type Move, type Position, type Role } from "../chess/core";
import { bookDepth, identifyOpening, type OpeningInfo, type OpeningTable } from "../chess/openings";

export type MoveClass = "exceptional" | "best" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder" | "book" | "forced";

export const CLASS_ORDER: MoveClass[] = ["exceptional", "best", "excellent", "good", "book", "forced", "inaccuracy", "mistake", "blunder"];

export const CLASS_INFO: Record<MoveClass, { label: string; glyph: string; nag?: number }> = {
  exceptional: { label: "Exceptional", glyph: "!!", nag: 3 },
  best: { label: "Best", glyph: "★" },
  excellent: { label: "Excellent", glyph: "✓" },
  good: { label: "Good", glyph: "✓" },
  book: { label: "Book", glyph: "≡" },
  forced: { label: "Forced", glyph: "→" },
  inaccuracy: { label: "Inaccuracy", glyph: "?!", nag: 6 },
  mistake: { label: "Mistake", glyph: "?", nag: 2 },
  blunder: { label: "Blunder", glyph: "??", nag: 4 },
};

/** Win-percentage loss thresholds (upper bounds, inclusive). */
export const THRESHOLDS = { best: 0.5, excellent: 2, good: 5, inaccuracy: 10, mistake: 20 } as const;
/** Losses this close to a threshold are flagged as borderline. */
export const BORDERLINE_MARGIN = 1.5;
/** Exceptional: the second-best line must be this much worse (win %). */
export const ONLY_MOVE_GAP = 10;
/** Shallower searches are too unreliable to call a move exceptional. */
export const EXCEPTIONAL_MIN_DEPTH = 12;
/** A mate this many moves slower than the fastest is no longer "best". */
export const SLOW_MATE_MARGIN = 2;

export interface EngineLine {
  cp?: number;
  mate?: number;
  pv: string[];
  depth: number;
  bound?: "lower" | "upper" | null;
}

/** Engine result for one position, scores from the side to move's point of view. */
export interface PositionEval {
  lines: EngineLine[];
  depth: number;
}

export interface MoveInput {
  nodeId: number;
  uci: string;
  san: string;
}

export interface ReviewedMove {
  index: number;
  nodeId: number;
  color: Color;
  san: string;
  uci: string;
  moveNumber: number;
  cls: MoveClass;
  /** Mover's win % before (best play) and after the move. */
  winBefore: number;
  winAfter: number;
  winLoss: number;
  cpLoss: number;
  accuracy: number;
  bestUci?: string;
  bestSan?: string;
  /** White-POV evaluation after the played move. */
  evalAfter: { cp?: number; mate?: number };
  /** White-POV evaluation of the best move. */
  evalBest: { cp?: number; mate?: number };
  depth: number;
  borderline: boolean;
  confidence: "high" | "medium" | "low";
  explanation: string[];
  /** Opponent's best continuation after the played move (UCI). */
  refutation?: string[];
  /** Best continuation instead of the played move (UCI, starting with the best move). */
  bestLine?: string[];
  critical: boolean;
  /** The opponent's previous move was an error that this move failed to exploit. */
  missed: boolean;
}

export interface SideStats {
  accuracy: number;
  acpl: number;
  moves: number;
  counts: Record<MoveClass, number>;
}

export interface GameReview {
  moves: ReviewedMove[];
  white: SideStats;
  black: SideStats;
  opening?: OpeningInfo;
  bookPlies: number;
  /** Indices into moves, most significant first. */
  critical: number[];
  minDepth: number;
}

// ---------------------------------------------------------------------------
// Scores

const WIN_K = 0.00368208;

export function winFromCp(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * cp)) - 1);
}

/** Win % for the side to move. */
export function lineWin(l: { cp?: number; mate?: number }): number {
  if (l.mate !== undefined && l.mate !== null) return l.mate > 0 ? 100 : 0;
  return winFromCp(l.cp ?? 0);
}

/** Centipawns for the side to move, mates mapped to ±1000 and clamped. */
export function lineCp(l: { cp?: number; mate?: number }): number {
  if (l.mate !== undefined && l.mate !== null) return l.mate > 0 ? 1000 : -1000;
  return Math.max(-1000, Math.min(1000, l.cp ?? 0));
}

/** Per-move accuracy from win-% loss (exponential fit, 100 = no loss). */
export function moveAccuracy(winLoss: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * Math.max(0, winLoss)) - 3.1669;
  return Math.max(0, Math.min(100, a));
}

function negate(l: { cp?: number; mate?: number }) {
  return l.mate !== undefined && l.mate !== null ? { mate: -l.mate } : { cp: -(l.cp ?? 0) };
}

function toWhite(l: { cp?: number; mate?: number }, turn: Color) {
  return turn === "w" ? (l.mate != null ? { mate: l.mate } : { cp: l.cp ?? 0 }) : negate(l);
}

/** Evaluation of a terminal position without asking the engine. */
export function terminalEval(pos: Position): PositionEval | null {
  if (pos.legalMoves().length) return null;
  const line: EngineLine = pos.inCheck() ? { mate: 0, pv: [], depth: 99 } : { cp: 0, pv: [], depth: 99 };
  return { lines: [line], depth: 99 };
}

export function classifyLoss(winLoss: number): MoveClass {
  if (winLoss <= THRESHOLDS.excellent) return "excellent";
  if (winLoss <= THRESHOLDS.good) return "good";
  if (winLoss <= THRESHOLDS.inaccuracy) return "inaccuracy";
  if (winLoss <= THRESHOLDS.mistake) return "mistake";
  return "blunder";
}

function isBorderline(winLoss: number) {
  return [THRESHOLDS.excellent, THRESHOLDS.good, THRESHOLDS.inaccuracy, THRESHOLDS.mistake].some((t) => Math.abs(winLoss - t) < BORDERLINE_MARGIN);
}

// ---------------------------------------------------------------------------
// Board motifs used by the explanations

const ROLE_NAME: Record<Role, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const COLOR_NAME: Record<Color, string> = { w: "White", b: "Black" };

function material(pos: Position, c: Color): number {
  let s = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.get(sq);
    if (p && p.color === c) s += PIECE_VALUES[p.role];
  }
  return s;
}

function balance(pos: Position, c: Color) {
  return material(pos, c) - material(pos, opposite(c));
}

/** Play a UCI line; returns positions after each move (stops at the first illegal move). */
function playLine(pos: Position, pv: string[], max: number): { pos: Position; move: Move; san: string }[] {
  const out: { pos: Position; move: Move; san: string }[] = [];
  let p = pos;
  for (const u of pv.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    const san = p.san(m);
    p = p.play(m);
    out.push({ pos: p, move: m, san });
  }
  return out;
}

/**
 * Material change for `side` along a line, measured at the first quiet point
 * (the next move is not a capture) at or after `minPlies`.
 */
export function materialSwing(pos: Position, pv: string[], side: Color, maxPlies = 8, minPlies = 2): { swing: number; plies: number; lost: Role[] } {
  const start = balance(pos, side);
  const steps = playLine(pos, pv, maxPlies);
  if (!steps.length) return { swing: 0, plies: 0, lost: [] };
  let end = steps.length - 1;
  for (let i = Math.min(minPlies, steps.length) - 1; i < steps.length; i++) {
    const next = steps[i + 1];
    if (!next || !steps[i].pos.isCapture(next.move)) {
      end = i;
      break;
    }
  }
  // Pieces of `side` captured along the line up to the quiet point.
  const lost: Role[] = [];
  let p = pos;
  for (let i = 0; i <= end; i++) {
    const m = steps[i].move;
    if (p.turn !== side && p.isCapture(m)) {
      const role = p.roleAt(m.to) ?? "p";
      lost.push(role);
    }
    p = steps[i].pos;
  }
  return { swing: balance(steps[end].pos, side) - start, plies: end + 1, lost };
}

function pieceValueAt(pos: Position, sq: number) {
  const r = pos.roleAt(sq);
  return r ? PIECE_VALUES[r] : 0;
}

/** Pieces of `side` (value ≥ 3) that `by` can win: undefended and attacked, or attacked by something cheaper. */
export function hangingPieces(pos: Position, side: Color): number[] {
  const by = opposite(side);
  const out: number[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.get(sq);
    if (!p || p.color !== side || p.role === "k" || PIECE_VALUES[p.role] < 3) continue;
    const att = pos.attackers(sq, by);
    if (!att.length) continue;
    const def = pos.attackers(sq, side);
    const cheapest = Math.min(...att.map((a) => pieceValueAt(pos, a) || 100));
    if (!def.length || cheapest < PIECE_VALUES[p.role]) out.push(sq);
  }
  return out;
}

/** Does the piece that just moved to `sq` attack two or more valuable targets (a fork)? */
export function forkTargets(pos: Position, sq: number): number[] {
  const piece = pos.get(sq);
  if (!piece) return [];
  const victim = opposite(piece.color);
  const myVal = PIECE_VALUES[piece.role] || 0;
  const targets: number[] = [];
  for (let t = 0; t < 64; t++) {
    const p = pos.get(t);
    if (!p || p.color !== victim) continue;
    if (!pos.attackers(t, piece.color).includes(sq)) continue;
    const val = p.role === "k" ? 100 : PIECE_VALUES[p.role];
    const defended = pos.attackers(t, victim).length > 0;
    if (p.role === "k" || val > myVal || (!defended && val >= 3)) targets.push(t);
  }
  return targets.length >= 2 ? targets : [];
}

function describeRoles(roles: Role[]): string {
  const valuable = [...roles].sort((a, b) => PIECE_VALUES[b] - PIECE_VALUES[a]);
  const top = valuable[0];
  if (!top) return "material";
  const pawns = roles.filter((r) => r === "p").length;
  if (top === "p") return pawns > 1 ? `${pawns} pawns` : "a pawn";
  return `the ${ROLE_NAME[top]}`;
}

function sanLine(pos: Position, pv: string[], max = 6): string {
  let p = pos;
  const parts: string[] = [];
  for (const u of pv.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    const no = p.fullmove;
    const s = p.san(m);
    if (p.turn === "w") parts.push(`${no}.${s}`);
    else parts.push(parts.length === 0 ? `${no}…${s}` : s);
    p = p.play(m);
  }
  return parts.join(" ");
}

export function formatEval(e: { cp?: number; mate?: number }): string {
  if (e.mate != null) return e.mate === 0 ? "#" : `${e.mate > 0 ? "+" : "−"}M${Math.abs(e.mate)}`;
  const v = (e.cp ?? 0) / 100;
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Review

/**
 * @param positions positions[i] is the position before moves[i]; positions[n] is the final position.
 * @param evals evals[i] is the engine result for positions[i] (n + 1 entries).
 */
export function reviewGame(positions: Position[], moves: MoveInput[], evals: PositionEval[], table: OpeningTable | null): GameReview {
  const n = moves.length;
  const book = bookDepth(positions, table);
  const opening = identifyOpening(positions, table);
  const out: ReviewedMove[] = [];

  for (let i = 0; i < n; i++) {
    const pos = positions[i];
    const next = positions[i + 1];
    const mv = moves[i];
    const color = pos.turn;
    const evBefore = evals[i];
    const evAfter = terminalEval(next) ?? evals[i + 1];
    const top = evBefore.lines[0];
    const played = mv.uci;
    const bestUci = top?.pv[0];
    const legal = pos.legalMoves().length;

    const winBefore = top ? lineWin(top) : 50;
    // Prefer the score of the played move from the same MultiPV search (consistent depth/hash).
    const sameSearch = evBefore.lines.find((l) => l.pv[0] === played);
    const afterLine = evAfter?.lines[0];
    const winAfter = sameSearch ? lineWin(sameSearch) : afterLine ? 100 - lineWin(afterLine) : winBefore;
    const cpBefore = top ? lineCp(top) : 0;
    const cpAfter = sameSearch ? lineCp(sameSearch) : afterLine ? -lineCp(afterLine) : cpBefore;
    let winLoss = Math.max(0, winBefore - winAfter);
    let cpLoss = Math.max(0, cpBefore - cpAfter);
    if (played === bestUci) {
      // The engine's own choice costs nothing; differences are search noise between depths.
      winLoss = 0;
      cpLoss = 0;
    }

    let cls: MoveClass;
    if (legal === 1) cls = "forced";
    else if (i < book) cls = "book";
    else if (played === bestUci || winLoss <= THRESHOLDS.best) cls = "best";
    else cls = classifyLoss(winLoss);

    const explanation: string[] = [];

    // Forced mates: win % cannot tell a mate in 2 from a mate in 9, so compare distances.
    const playedMate = sameSearch?.mate ?? (afterLine?.mate != null ? -afterLine.mate : undefined);
    if (cls === "best" && played !== bestUci && top?.mate != null && top.mate > 0 && playedMate != null && playedMate > 0 && playedMate > top.mate + SLOW_MATE_MARGIN) {
      cls = "excellent";
      explanation.push(`Still forces mate, but in ${playedMate} instead of ${top.mate}.`);
    }

    // Missed opportunity: the opponent's last move gave something away and this move doesn't take it.
    const prev = i > 0 ? out[i - 1] : undefined;
    const missed = !!prev && prev.winLoss >= THRESHOLDS.inaccuracy && winLoss >= THRESHOLDS.good && cls !== "book" && cls !== "forced";
    if (missed) explanation.push(`Missed the chance to punish ${prev!.san}: the opponent's mistake is not exploited.`);
    const afterPos = next;
    const refutation = afterLine?.pv?.length ? afterLine.pv : undefined;
    const evalAfterWhite = sameSearch ? toWhite(sameSearch, color) : afterLine ? toWhite(afterLine, next.turn) : { cp: 0 };
    const evalBestWhite = top ? toWhite(top, color) : { cp: 0 };
    const bestMove = bestUci ? pos.parseUci(bestUci) : null;
    const bestSan = bestMove ? pos.san(bestMove) : undefined;

    // Exceptional: the only move that holds, and hard to find.
    if (cls === "best" && played === bestUci && evBefore.lines.length >= 2 && legal > 1) {
      const gap = lineWin(top) - lineWin(evBefore.lines[1]);
      const m = pos.parseUci(played)!;
      const prevMove = i > 0 ? positions[i - 1].parseUci(moves[i - 1].uci) : null;
      const obviousRecapture = !!prevMove && positions[i - 1].isCapture(prevMove) && prevMove.to === m.to;
      const quiet = !pos.isCapture(m) && !afterPos.inCheck();
      // A sacrifice must really cost material in the engine's own line, with the moved piece
      // itself taken (immediately, or left en prise); a piece that only looks loose is not one.
      const swing = materialSwing(pos, top.pv, color, 6, 2).swing;
      const reply = top.pv[1] ? afterPos.parseUci(top.pv[1]) : null;
      const pieceTaken = (!!reply && reply.to === m.to && afterPos.isCapture(reply)) || hangingPieces(afterPos, color).includes(m.to);
      const sacrifice = swing <= -2 && pieceTaken;
      const mating = top.mate != null && top.mate > 0;
      const evasion = pos.inCheck() && legal <= 3;
      // Rare on purpose: the alternatives must really fail (not merely be a bit worse while
      // still winning), and a quiet move only counts in a balanced fight with a big gap.
      const secondWin = lineWin(evBefore.lines[1]);
      const realOnly = gap >= ONLY_MOVE_GAP && secondWin <= 80 && winAfter >= 35 && Math.min(evBefore.depth, evAfter?.depth ?? evBefore.depth) >= EXCEPTIONAL_MIN_DEPTH && (winBefore <= 95 || mating);
      const quietOnly = quiet && gap >= 25 && winBefore <= 85 && winAfter >= 45;
      if (realOnly && !obviousRecapture && !evasion && (sacrifice || quietOnly)) {
        cls = "exceptional";
        explanation.push(
          sacrifice
            ? `An only move that gives up material: every alternative is at least ${gap.toFixed(0)}% worse.`
            : `A quiet only move: every alternative is at least ${gap.toFixed(0)}% worse.`,
        );
      }
    }

    // Explanations grounded in the engine lines and the board.
    if (cls === "forced") explanation.push("The only legal move.");
    else if (cls === "book") explanation.push(opening ? `Opening theory (${opening.name}).` : "Opening theory.");
    else if (cls === "best" && explanation.length === 0) explanation.push(played === bestUci ? "The engine's top choice." : "As good as the engine's top choice.");
    else if (cls === "excellent" || cls === "good") {
      if (bestSan && played !== bestUci) explanation.push(`${bestSan} was slightly more precise (${formatEval(evalBestWhite)}).`);
    } else if (cls === "inaccuracy" || cls === "mistake" || cls === "blunder") {
      explanation.push(`Lowers ${COLOR_NAME[color]}'s winning chances by ${winLoss.toFixed(1)}% (${formatEval(evalBestWhite)} → ${formatEval(evalAfterWhite)}).`);
      // What the opponent can now do.
      if (afterLine?.mate != null && afterLine.mate > 0 && refutation) {
        explanation.push(`Allows mate in ${afterLine.mate}: ${sanLine(afterPos, refutation, afterLine.mate * 2 - 1)}.`);
      } else if (refutation) {
        const sw = materialSwing(afterPos, refutation, color, 8, 2);
        const hanging = hangingPieces(afterPos, color);
        const reply = afterPos.parseUci(refutation[0]);
        const replyPos = reply ? afterPos.play(reply) : null;
        const fork = reply && replyPos ? forkTargets(replyPos, reply.to) : [];
        if (fork.length && sw.swing <= -2) {
          const names = fork.map((t) => `${ROLE_NAME[replyPos!.roleAt(t)!]} on ${squareName(t)}`);
          explanation.push(`${afterPos.san(reply!)} forks the ${names.slice(0, 2).join(" and the ")}.`);
        } else if (hanging.length && reply && hanging.includes(reply.to) && sw.swing <= -2) {
          explanation.push(`Leaves the ${ROLE_NAME[afterPos.roleAt(reply.to)!]} on ${squareName(reply.to)} insufficiently protected.`);
        }
        if (sw.swing <= -2) explanation.push(`After ${sanLine(afterPos, refutation, sw.plies)}, ${COLOR_NAME[color]} loses ${describeRoles(sw.lost)}.`);
        else if (refutation.length) explanation.push(`The opponent's best reply is ${sanLine(afterPos, refutation, 4)}.`);
      }
      // What was missed.
      if (top && bestSan) {
        if (top.mate != null && top.mate > 0) explanation.push(`Missed mate in ${top.mate} starting with ${bestSan}.`);
        else {
          const gain = materialSwing(pos, top.pv, color, 8, 2);
          if (gain.swing >= 2 && played !== bestUci) explanation.push(`Stronger was ${bestSan}, winning material: ${sanLine(pos, top.pv, gain.plies)}.`);
          else explanation.push(`Stronger was ${bestSan} (${formatEval(evalBestWhite)}).`);
        }
      }
    }

    const depth = Math.min(evBefore.depth, evAfter?.depth ?? evBefore.depth);
    const borderline = cls !== "book" && cls !== "forced" && cls !== "exceptional" && played !== bestUci && isBorderline(winLoss);
    const bounded = !!top?.bound || !!afterLine?.bound;
    // A forced mate on the board is exact even when the search stopped early.
    const exact = top?.mate != null && (sameSearch?.mate != null || afterLine?.mate != null);
    const confidence: ReviewedMove["confidence"] =
      (depth >= 18 || exact) && !borderline && !bounded ? "high" : (depth >= 12 || exact) && !bounded ? "medium" : "low";
    if (borderline) explanation.push(`Borderline: within ${BORDERLINE_MARGIN}% of a category boundary at depth ${depth}; a deeper search could change the label.`);

    out.push({
      index: i,
      nodeId: mv.nodeId,
      color,
      san: mv.san,
      uci: played,
      moveNumber: pos.fullmove,
      cls,
      winBefore,
      winAfter: played === bestUci ? winBefore : winAfter,
      winLoss,
      cpLoss,
      accuracy: moveAccuracy(winLoss),
      bestUci,
      bestSan,
      evalAfter: evalAfterWhite,
      evalBest: evalBestWhite,
      depth,
      borderline,
      confidence,
      explanation,
      refutation,
      bestLine: top?.pv,
      critical: false,
      missed,
    });
  }

  // Critical moments: the biggest swings, plus moves that turned the game.
  const scored = out
    .map((m) => {
      const turned = (m.winBefore >= 40 && m.winAfter < 30) || (m.winBefore >= 70 && m.winAfter < 55);
      return { i: m.index, s: m.winLoss + (turned ? 5 : 0) };
    })
    .filter((x) => x.s >= THRESHOLDS.inaccuracy)
    .sort((a, b) => b.s - a.s)
    .slice(0, 5);
  for (const c of scored) out[c.i].critical = true;

  return {
    moves: out,
    white: sideStats(out, "w"),
    black: sideStats(out, "b"),
    opening,
    bookPlies: book,
    critical: scored.map((c) => c.i),
    minDepth: out.length ? Math.min(...out.map((m) => m.depth)) : 0,
  };
}

function emptyCounts(): Record<MoveClass, number> {
  return { exceptional: 0, best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0, book: 0, forced: 0 };
}

/**
 * Side accuracy: the mean of the arithmetic and harmonic means of per-move
 * accuracy (forced moves excluded). The harmonic mean makes a few serious
 * errors weigh more than a plain average would.
 */
export function sideStats(moves: ReviewedMove[], color: Color): SideStats {
  const mine = moves.filter((m) => m.color === color);
  const counts = emptyCounts();
  for (const m of mine) counts[m.cls]++;
  const scored = mine.filter((m) => m.cls !== "forced");
  if (!scored.length) return { accuracy: 100, acpl: 0, moves: mine.length, counts };
  const accs = scored.map((m) => m.accuracy);
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harmonic = accs.length / accs.reduce((a, b) => a + 1 / Math.max(1, b), 0);
  const acpl = scored.reduce((a, m) => a + m.cpLoss, 0) / scored.length;
  return { accuracy: (mean + harmonic) / 2, acpl, moves: mine.length, counts };
}
