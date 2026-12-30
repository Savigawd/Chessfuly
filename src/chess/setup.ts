/**
 * Position editor model: pure functions over a 64-cell board, so every editing
 * rule (placing, replacing, removing, moving, validation, FEN output) is
 * unit-tested without the UI.
 */
import { Position, isFenError, type Color, type Role } from "./core";

export type Cell = { color: Color; role: Role } | null;
export type Tool = { color: Color; role: Role } | "erase";

export const ROLES: Role[] = ["k", "q", "r", "b", "n", "p"];
const ROLE_NAMES: Record<Role, string> = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" };

export function emptyBoard(): Cell[] {
  return Array(64).fill(null);
}

export function parsePlacement(fen: string): Cell[] {
  const cells = emptyBoard();
  const rows = fen.trim().split(/\s+/)[0].split("/");
  rows.forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += +ch;
      else {
        const lower = ch.toLowerCase() as Role;
        if (i < 8 && f < 8 && ROLES.includes(lower)) cells[(7 - i) * 8 + f] = { color: ch === lower ? "b" : "w", role: lower };
        f++;
      }
    }
  });
  return cells;
}

export function placement(cells: Cell[]): string {
  let out = "";
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const c = cells[r * 8 + f];
      if (!c) empty++;
      else {
        if (empty) out += empty;
        empty = 0;
        out += c.color === "w" ? c.role.toUpperCase() : c.role;
      }
    }
    if (empty) out += empty;
    if (r) out += "/";
  }
  return out;
}

const same = (a: Cell, b: Cell) => !!a && !!b && a.color === b.color && a.role === b.role;

/**
 * A click on a square. Left places the selected piece, right places the same
 * piece in the opposite colour. Clicking a square that already holds exactly
 * that piece removes it, so a second click undoes the first. The eraser
 * removes with either button. `paint` (dragging across squares) only places,
 * never toggles, so a stroke does not flicker pieces on and off.
 */
export function applyClick(cells: Cell[], sq: number, tool: Tool, button: "left" | "right", paint = false): Cell[] {
  const next = cells.slice();
  if (tool === "erase") {
    next[sq] = null;
    return next;
  }
  const color: Color = button === "left" ? tool.color : tool.color === "w" ? "b" : "w";
  const piece: Cell = { color, role: tool.role };
  if (same(next[sq], piece)) {
    if (!paint) next[sq] = null;
    return next;
  }
  // A side can only have one king: placing a king moves it.
  if (piece.role === "k") for (let i = 0; i < 64; i++) if (same(next[i], piece)) next[i] = null;
  next[sq] = piece;
  return next;
}

/** Move a piece between squares (replacing whatever is on the target); to = null removes it. */
export function movePiece(cells: Cell[], from: number, to: number | null): Cell[] {
  const next = cells.slice();
  const p = next[from];
  if (!p || from === to) return next;
  next[from] = null;
  if (to !== null) next[to] = p;
  return next;
}

/** Castling rights that the board allows (king and rook on their home squares, standard chess). */
export function castlingAvailable(cells: Cell[]): Record<"K" | "Q" | "k" | "q", boolean> {
  const at = (sq: number, color: Color, role: Role) => same(cells[sq], { color, role });
  const wk = at(4, "w", "k");
  const bk = at(60, "b", "k");
  return { K: wk && at(7, "w", "r"), Q: wk && at(0, "w", "r"), k: bk && at(63, "b", "r"), q: bk && at(56, "b", "r") };
}

/** Squares that may be given as the en passant target: a pawn that could just have advanced two squares. */
export function epCandidates(cells: Cell[], turn: Color): string[] {
  const out: string[] = [];
  const rank = turn === "w" ? 5 : 2; // target square rank (0-based)
  const pawnRank = turn === "w" ? 4 : 3;
  const fromRank = turn === "w" ? 6 : 1;
  const them: Color = turn === "w" ? "b" : "w";
  for (let f = 0; f < 8; f++) {
    if (!same(cells[pawnRank * 8 + f], { color: them, role: "p" })) continue;
    if (cells[rank * 8 + f] || cells[fromRank * 8 + f]) continue;
    out.push("abcdefgh"[f] + (rank + 1));
  }
  return out;
}

export interface SetupState {
  cells: Cell[];
  turn: Color;
  castling: string;
  ep: string;
  halfmove: number;
  fullmove: number;
  chess960: boolean;
}

export interface SetupResult {
  /** FEN exactly as the editor will hand it over (normalized by the rules core). */
  fen: string | null;
  errors: string[];
  notes: string[];
  position: Position | null;
}

export function setupFen(s: SetupState): string {
  const avail = castlingAvailable(s.cells);
  const castling = s.chess960 ? s.castling : s.castling.split("").filter((c) => avail[c as keyof typeof avail]).join("");
  const ep = s.ep && epCandidates(s.cells, s.turn).includes(s.ep) ? s.ep : "-";
  return `${placement(s.cells)} ${s.turn} ${castling || "-"} ${ep} ${Math.max(0, s.halfmove | 0)} ${Math.max(1, s.fullmove | 0)}`;
}

/** Validate an edited position. Errors block analysis; notes are informative. */
export function validateSetup(s: SetupState): SetupResult {
  const errors: string[] = [];
  const notes: string[] = [];
  for (const color of ["w", "b"] as Color[]) {
    const mine = s.cells.filter((c) => c?.color === color);
    const name = color === "w" ? "White" : "Black";
    const pawns = mine.filter((c) => c!.role === "p").length;
    if (pawns > 8) errors.push(`${name} has ${pawns} pawns (at most 8).`);
    if (mine.length > 16) errors.push(`${name} has ${mine.length} pieces (at most 16).`);
    // Extra pieces beyond the starting set must come from promotions, which use up pawns.
    const extras = (["q", "r", "b", "n"] as Role[]).reduce((n, r) => {
      const have = mine.filter((c) => c!.role === r).length;
      return n + Math.max(0, have - (r === "q" ? 1 : 2));
    }, 0);
    if (extras + pawns > 8) errors.push(`${name} has more promoted pieces than missing pawns allow.`);
    const kings = mine.filter((c) => c!.role === "k").length;
    if (kings === 0) errors.push(`${name} needs a king.`);
  }
  const fen = setupFen(s);
  const p = Position.fromFen(fen, { chess960: s.chess960 });
  if (isFenError(p)) {
    if (!errors.some((e) => e.includes("needs a king"))) errors.push(p.error.endsWith(".") ? p.error : p.error + ".");
    return { fen: null, errors, notes, position: null };
  }
  if (errors.length) return { fen: null, errors, notes, position: null };
  if (p.isCheckmate()) notes.push(`${p.turn === "w" ? "White" : "Black"} is checkmated.`);
  else if (p.isStalemate()) notes.push("Stalemate: the side to move has no legal moves.");
  else if (p.inCheck()) notes.push(`${p.turn === "w" ? "White" : "Black"} is in check.`);
  if (p.isInsufficientMaterial()) notes.push("Neither side has enough material to mate.");
  const dropped = s.castling.split("").filter((c) => !p.castlingFen().includes(c));
  if (dropped.length && !s.chess960) notes.push(`Castling ${dropped.join("")} removed: king or rook is not on its starting square.`);
  return { fen: p.fen(), errors, notes, position: p };
}

export function describeCell(c: Cell): string {
  return c ? `${c.color === "w" ? "white" : "black"} ${ROLE_NAMES[c.role]}` : "empty";
}

export function roleName(r: Role): string {
  return ROLE_NAMES[r];
}
