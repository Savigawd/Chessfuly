/**
 * Chessfuly chess rules core.
 *
 * Mailbox board (a1 = 0 … h8 = 63), copy-make move application and
 * pseudo-legal generation filtered by a king-safety test. Supports standard
 * chess and Chess960 (castling rights are stored as rook squares).
 *
 * Verified against standard perft suites in tests/core.test.ts.
 */

export type Color = "w" | "b";
export type Role = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
  color: Color;
  role: Role;
}

export interface Move {
  from: number;
  /** Destination square. For castling this is the king's destination (c/g file). */
  to: number;
  promotion?: Role;
  castle?: "k" | "q";
  /** Rook origin square when castling. */
  rookFrom?: number;
}

export const STARTING_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

// ---------------------------------------------------------------------------
// Encoding

const P = 1,
  N = 2,
  B = 3,
  R = 4,
  Q = 5,
  K = 6;
const BLACK = 8;
const ROLE_CODES: Record<Role, number> = { p: P, n: N, b: B, r: R, q: Q, k: K };
const CODE_ROLES: (Role | null)[] = [null, "p", "n", "b", "r", "q", "k"];

export const FILES = "abcdefgh";

export function squareName(sq: number): string {
  return FILES[sq & 7] + ((sq >> 3) + 1);
}

export function parseSquare(name: string): number {
  if (name.length !== 2) return -1;
  const f = name.charCodeAt(0) - 97;
  const r = name.charCodeAt(1) - 49;
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return r * 8 + f;
}

export const fileOf = (sq: number) => sq & 7;
export const rankOf = (sq: number) => sq >> 3;
export const opposite = (c: Color): Color => (c === "w" ? "b" : "w");

function encode(color: Color, role: Role): number {
  return ROLE_CODES[role] | (color === "b" ? BLACK : 0);
}

function decode(code: number): Piece | null {
  if (!code) return null;
  return { color: code & BLACK ? "b" : "w", role: CODE_ROLES[code & 7]! };
}

// ---------------------------------------------------------------------------
// Attack tables

const KNIGHT_ATT: number[][] = [];
const KING_ATT: number[][] = [];
/** RAYS[sq][dir]: squares along a direction, nearest first. dirs 0-3 orthogonal, 4-7 diagonal. */
const RAYS: number[][][] = [];
const DIRS: [number, number][] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

(function init() {
  const kn: [number, number][] = [
    [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
  ];
  for (let sq = 0; sq < 64; sq++) {
    const f = sq & 7,
      r = sq >> 3;
    KNIGHT_ATT[sq] = [];
    for (const [df, dr] of kn) {
      const nf = f + df,
        nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) KNIGHT_ATT[sq].push(nr * 8 + nf);
    }
    KING_ATT[sq] = [];
    RAYS[sq] = [];
    for (let d = 0; d < 8; d++) {
      const [df, dr] = DIRS[d];
      const nf = f + df,
        nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) KING_ATT[sq].push(nr * 8 + nf);
      const ray: number[] = [];
      let cf = f + df,
        cr = r + dr;
      while (cf >= 0 && cf < 8 && cr >= 0 && cr < 8) {
        ray.push(cr * 8 + cf);
        cf += df;
        cr += dr;
      }
      RAYS[sq][d] = ray;
    }
  }
})();

// ---------------------------------------------------------------------------
// Position

export interface FenError {
  error: string;
}

export class Position {
  board: Int8Array;
  turn: Color;
  /** Castling rook squares: [white h-side, white a-side, black h-side, black a-side]; -1 = none. */
  castling: Int8Array;
  /** En passant target square after a double push, or -1. */
  ep: number;
  halfmove: number;
  fullmove: number;
  chess960: boolean;
  kings: Int8Array;

  private _legal: Move[] | null = null;

  constructor() {
    this.board = new Int8Array(64);
    this.turn = "w";
    this.castling = new Int8Array([-1, -1, -1, -1]);
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.chess960 = false;
    this.kings = new Int8Array([-1, -1]);
  }

  static initial(): Position {
    return Position.fromFen(STARTING_FEN) as Position;
  }

  clone(): Position {
    const p = new Position();
    p.board.set(this.board);
    p.turn = this.turn;
    p.castling.set(this.castling);
    p.ep = this.ep;
    p.halfmove = this.halfmove;
    p.fullmove = this.fullmove;
    p.chess960 = this.chess960;
    p.kings.set(this.kings);
    return p;
  }

  get(sq: number): Piece | null {
    return decode(this.board[sq]);
  }

  /** Raw access without allocation. */
  roleAt(sq: number): Role | null {
    return CODE_ROLES[this.board[sq] & 7];
  }

  colorAt(sq: number): Color | null {
    const c = this.board[sq];
    if (!c) return null;
    return c & BLACK ? "b" : "w";
  }

  // ---- FEN -----------------------------------------------------------------

  static fromFen(fen: string, opts: { chess960?: boolean } = {}): Position | FenError {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 1 || !parts[0]) return { error: "Empty FEN" };
    const p = new Position();
    const rows = parts[0].split("/");
    if (rows.length !== 8) return { error: "Board must have 8 ranks" };
    for (let i = 0; i < 8; i++) {
      const rank = 7 - i;
      let file = 0;
      for (const ch of rows[i]) {
        if (ch >= "1" && ch <= "8") {
          file += ch.charCodeAt(0) - 48;
        } else {
          const lower = ch.toLowerCase();
          if (!"pnbrqk".includes(lower)) return { error: `Invalid piece '${ch}'` };
          if (file > 7) return { error: `Rank ${rank + 1} is too long` };
          const color: Color = ch === lower ? "b" : "w";
          const sq = rank * 8 + file;
          p.board[sq] = encode(color, lower as Role);
          if (lower === "k") {
            const ci = color === "w" ? 0 : 1;
            if (p.kings[ci] !== -1) return { error: `More than one ${color === "w" ? "white" : "black"} king` };
            p.kings[ci] = sq;
          }
          file++;
        }
      }
      if (file !== 8) return { error: `Rank ${rank + 1} does not have 8 squares` };
    }
    if (p.kings[0] === -1 || p.kings[1] === -1) return { error: "Both sides need exactly one king" };
    for (let f = 0; f < 8; f++) {
      if ((p.board[f] & 7) === P || (p.board[56 + f] & 7) === P) return { error: "Pawns cannot be on the first or last rank" };
    }

    const turn = parts[1] ?? "w";
    if (turn !== "w" && turn !== "b") return { error: "Side to move must be w or b" };
    p.turn = turn;

    const castle = parts[2] ?? "-";
    if (castle !== "-") {
      for (const ch of castle) {
        const color: Color = ch === ch.toUpperCase() ? "w" : "b";
        const ci = color === "w" ? 0 : 1;
        const rank = ci === 0 ? 0 : 7;
        const king = p.kings[ci];
        if (rankOf(king) !== rank) continue; // ignore impossible rights
        const rook = encode(color, "r");
        const lc = ch.toLowerCase();
        let rookSq = -1;
        if (lc === "k") {
          for (let f = 7; f > fileOf(king); f--) if (p.board[rank * 8 + f] === rook) { rookSq = rank * 8 + f; break; }
        } else if (lc === "q") {
          for (let f = 0; f < fileOf(king); f++) if (p.board[rank * 8 + f] === rook) { rookSq = rank * 8 + f; break; }
        } else if (lc >= "a" && lc <= "h") {
          const sq = rank * 8 + (lc.charCodeAt(0) - 97);
          if (p.board[sq] === rook) rookSq = sq;
        } else {
          return { error: `Invalid castling field '${castle}'` };
        }
        if (rookSq === -1) continue;
        const side = fileOf(rookSq) > fileOf(king) ? 0 : 1;
        p.castling[ci * 2 + side] = rookSq;
      }
    }

    const ep = parts[3] ?? "-";
    if (ep !== "-") {
      const sq = parseSquare(ep);
      if (sq === -1) return { error: `Invalid en passant square '${ep}'` };
      const expectedRank = turn === "w" ? 5 : 2;
      if (rankOf(sq) === expectedRank) p.ep = sq;
    }
    p.halfmove = Math.max(0, parseInt(parts[4] ?? "0", 10) || 0);
    p.fullmove = Math.max(1, parseInt(parts[5] ?? "1", 10) || 1);

    // Chess960 if castling rights point to non-standard squares.
    p.chess960 = !!opts.chess960;
    for (let ci = 0; ci < 2; ci++) {
      const rank = ci === 0 ? 0 : 7;
      const hasRights = p.castling[ci * 2] !== -1 || p.castling[ci * 2 + 1] !== -1;
      if (!hasRights) continue;
      if (p.kings[ci] !== rank * 8 + 4) p.chess960 = true;
      if (p.castling[ci * 2] !== -1 && p.castling[ci * 2] !== rank * 8 + 7) p.chess960 = true;
      if (p.castling[ci * 2 + 1] !== -1 && p.castling[ci * 2 + 1] !== rank * 8) p.chess960 = true;
    }

    // Side not to move must not be in check.
    const them = turn === "w" ? 1 : 0;
    if (p.isAttacked(p.kings[them], 1 - them)) return { error: "The side not to move is in check" };
    return p;
  }

  /** Placement, side, castling, en passant (only when legal). */
  fen(): string {
    return `${this.placementFen()} ${this.turn} ${this.castlingFen()} ${this.epFen()} ${this.halfmove} ${this.fullmove}`;
  }

  /** Key used for repetition detection and caching. */
  key(): string {
    return `${this.placementFen()} ${this.turn} ${this.castlingFen()} ${this.epFen()}`;
  }

  placementFen(): string {
    let out = "";
    for (let rank = 7; rank >= 0; rank--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const code = this.board[rank * 8 + f];
        if (!code) {
          empty++;
          continue;
        }
        if (empty) {
          out += empty;
          empty = 0;
        }
        const ch = CODE_ROLES[code & 7]!;
        out += code & BLACK ? ch : ch.toUpperCase();
      }
      if (empty) out += empty;
      if (rank > 0) out += "/";
    }
    return out;
  }

  castlingFen(): string {
    let out = "";
    for (let ci = 0; ci < 2; ci++) {
      const rank = ci === 0 ? 0 : 7;
      for (let side = 0; side < 2; side++) {
        const sq = this.castling[ci * 2 + side];
        if (sq === -1) continue;
        let ch: string;
        // X-FEN: use K/Q when the rook is the outermost on that side, otherwise the file letter.
        let outermost = true;
        const rook = encode(ci === 0 ? "w" : "b", "r");
        if (side === 0) {
          for (let f = fileOf(sq) + 1; f < 8; f++) if (this.board[rank * 8 + f] === rook) outermost = false;
        } else {
          for (let f = fileOf(sq) - 1; f >= 0; f--) if (this.board[rank * 8 + f] === rook) outermost = false;
        }
        if (outermost) ch = side === 0 ? "k" : "q";
        else ch = FILES[fileOf(sq)];
        out += ci === 0 ? ch.toUpperCase() : ch;
      }
    }
    return out || "-";
  }

  epFen(): string {
    if (this.ep === -1) return "-";
    return this.hasLegalEp() ? squareName(this.ep) : "-";
  }

  /** Whether the en passant square can actually be captured on (FEN/key semantics). */
  hasLegalEp(): boolean {
    return this.legalMoves().some((m) => m.to === this.ep && this.roleAt(m.from) === "p" && fileOf(m.from) !== fileOf(m.to));
  }

  // ---- Attacks ---------------------------------------------------------------

  /** Is `sq` attacked by side `by` (0 white, 1 black)? */
  isAttacked(sq: number, by: number): boolean {
    const b = this.board;
    const col = by === 1 ? BLACK : 0;
    const f = sq & 7,
      r = sq >> 3;
    const pr = by === 0 ? r - 1 : r + 1;
    const pawn = P | col;
    if (pr >= 0 && pr < 8) {
      if (f > 0 && b[pr * 8 + f - 1] === pawn) return true;
      if (f < 7 && b[pr * 8 + f + 1] === pawn) return true;
    }
    const knight = N | col;
    for (const t of KNIGHT_ATT[sq]) if (b[t] === knight) return true;
    const king = K | col;
    for (const t of KING_ATT[sq]) if (b[t] === king) return true;
    const rook = R | col,
      bishop = B | col,
      queen = Q | col;
    const rays = RAYS[sq];
    for (let d = 0; d < 8; d++) {
      const ray = rays[d];
      for (let i = 0; i < ray.length; i++) {
        const code = b[ray[i]];
        if (!code) continue;
        if (code === queen || code === (d < 4 ? rook : bishop)) return true;
        break;
      }
    }
    return false;
  }

  /** Squares of `by` pieces attacking `sq`. */
  attackers(sq: number, by: Color): number[] {
    const out: number[] = [];
    const bi = by === "w" ? 0 : 1;
    const b = this.board;
    const col = bi === 1 ? BLACK : 0;
    const f = sq & 7,
      r = sq >> 3;
    const pr = bi === 0 ? r - 1 : r + 1;
    if (pr >= 0 && pr < 8) {
      if (f > 0 && b[pr * 8 + f - 1] === (P | col)) out.push(pr * 8 + f - 1);
      if (f < 7 && b[pr * 8 + f + 1] === (P | col)) out.push(pr * 8 + f + 1);
    }
    for (const t of KNIGHT_ATT[sq]) if (b[t] === (N | col)) out.push(t);
    for (const t of KING_ATT[sq]) if (b[t] === (K | col)) out.push(t);
    for (let d = 0; d < 8; d++) {
      for (const t of RAYS[sq][d]) {
        const code = b[t];
        if (!code) continue;
        if (code === (Q | col) || code === ((d < 4 ? R : B) | col)) out.push(t);
        break;
      }
    }
    return out;
  }

  inCheck(): boolean {
    const ci = this.turn === "w" ? 0 : 1;
    return this.isAttacked(this.kings[ci], 1 - ci);
  }

  // ---- Move generation ---------------------------------------------------------

  private pseudoMoves(): Move[] {
    const moves: Move[] = [];
    const b = this.board;
    const ci = this.turn === "w" ? 0 : 1;
    const own = ci === 1 ? BLACK : 0;
    const isOwn = (code: number) => code !== 0 && (code & BLACK) === own;
    const isEnemy = (code: number) => code !== 0 && (code & BLACK) !== own;

    for (let sq = 0; sq < 64; sq++) {
      const code = b[sq];
      if (!code || (code & BLACK) !== own) continue;
      const role = code & 7;
      if (role === P) {
        const dir = ci === 0 ? 8 : -8;
        const startRank = ci === 0 ? 1 : 6;
        const promoRank = ci === 0 ? 7 : 0;
        const one = sq + dir;
        const push = (to: number) => {
          if (rankOf(to) === promoRank) {
            for (const pr of ["q", "r", "b", "n"] as Role[]) moves.push({ from: sq, to, promotion: pr });
          } else moves.push({ from: sq, to });
        };
        if (one >= 0 && one < 64 && !b[one]) {
          push(one);
          const two = one + dir;
          if (rankOf(sq) === startRank && !b[two]) moves.push({ from: sq, to: two });
        }
        const f = fileOf(sq);
        for (const df of [-1, 1]) {
          if (f + df < 0 || f + df > 7) continue;
          const to = one + df;
          if (to < 0 || to >= 64) continue;
          if (isEnemy(b[to])) push(to);
          else if (to === this.ep && !b[to]) moves.push({ from: sq, to });
        }
      } else if (role === N || role === K) {
        const table = role === N ? KNIGHT_ATT : KING_ATT;
        for (const to of table[sq]) if (!isOwn(b[to])) moves.push({ from: sq, to });
      } else {
        const d0 = role === B ? 4 : 0;
        const d1 = role === R ? 4 : 8;
        for (let d = d0; d < d1; d++) {
          for (const to of RAYS[sq][d]) {
            const t = b[to];
            if (!t) moves.push({ from: sq, to });
            else {
              if (isEnemy(t)) moves.push({ from: sq, to });
              break;
            }
          }
        }
      }
    }
    this.castlingMoves(moves);
    return moves;
  }

  private castlingMoves(moves: Move[]) {
    const ci = this.turn === "w" ? 0 : 1;
    const king = this.kings[ci];
    const rank = ci === 0 ? 0 : 7;
    if (rankOf(king) !== rank) return;
    const rookCode = R | (ci === 1 ? BLACK : 0);
    for (let side = 0; side < 2; side++) {
      const rookSq = this.castling[ci * 2 + side];
      if (rookSq === -1 || this.board[rookSq] !== rookCode) continue;
      const kTo = rank * 8 + (side === 0 ? 6 : 2);
      const rTo = rank * 8 + (side === 0 ? 5 : 3);
      let ok = true;
      const span = (a: number, c: number) => [Math.min(a, c), Math.max(a, c)];
      const [k0, k1] = span(king, kTo);
      const [r0, r1] = span(rookSq, rTo);
      for (let s = Math.min(k0, r0); s <= Math.max(k1, r1) && ok; s++) {
        const inKingPath = s >= k0 && s <= k1;
        const inRookPath = s >= r0 && s <= r1;
        if (!inKingPath && !inRookPath) continue;
        if (s !== king && s !== rookSq && this.board[s]) ok = false;
      }
      if (!ok) continue;
      for (let s = k0; s <= k1; s++) {
        if (this.isAttacked(s, 1 - ci)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      moves.push({ from: king, to: kTo, castle: side === 0 ? "k" : "q", rookFrom: rookSq });
    }
  }

  legalMoves(): Move[] {
    if (this._legal) return this._legal;
    const ci = this.turn === "w" ? 0 : 1;
    const out: Move[] = [];
    for (const m of this.pseudoMoves()) {
      const n = this.play(m);
      if (!n.isAttacked(n.kings[ci], 1 - ci)) out.push(m);
    }
    this._legal = out;
    return out;
  }

  /**
   * Legal moves that could match a SAN string: same destination square (or any
   * castling move for castling notation, or the king's moves for king-to-rook
   * castling), legality-checked one by one. Falls back to all legal moves when
   * the string is not plain SAN.
   */
  private matchingLegal(san: string): Move[] {
    const castle = /^(O-O(-O)?|0-0(-0)?)$/i.test(san);
    const dest = /([a-h][1-8])(?:=?[NBRQnbrq])?$/.exec(san);
    if (!castle && (!dest || /^[a-h][1-8][a-h][1-8]/.test(san))) return this.legalMoves();
    const ci = this.turn === "w" ? 0 : 1;
    const cands: Move[] = [];
    if (castle) this.castlingMoves(cands);
    else this.movesTo(parseSquare(dest![1]), "PNBRQK".indexOf(san[0]) > 0 ? san[0] : "P", cands);
    const out: Move[] = [];
    for (const m of cands) {
      const n = this.play(m);
      if (!n.isAttacked(n.kings[ci], 1 - ci)) out.push(m);
    }
    return out;
  }

  /** Pseudo-legal moves of `roleCh` pieces (side to move) that land on `to`, by reverse lookup. */
  private movesTo(to: number, roleCh: string, out: Move[]) {
    const b = this.board;
    const ci = this.turn === "w" ? 0 : 1;
    const own = ci === 1 ? BLACK : 0;
    const target = b[to];
    const ownTarget = target !== 0 && (target & BLACK) === own;
    if (roleCh === "K") {
      // King-to-rook castling notation ("Kh1" in some Chess960 sources).
      const c: Move[] = [];
      this.castlingMoves(c);
      for (const m of c) if (m.rookFrom === to) out.push(m);
    }
    if (ownTarget) return;
    const f = to & 7;
    if (roleCh === "P") {
      const dir = ci === 0 ? 8 : -8;
      const promo = (to >> 3) === (ci === 0 ? 7 : 0);
      const add = (from: number) => {
        if (promo) for (const pr of ["q", "r", "b", "n"] as Role[]) out.push({ from, to, promotion: pr });
        else out.push({ from, to });
      };
      if (!target) {
        const one = to - dir;
        if (one >= 0 && one < 64) {
          if (b[one] === (P | own)) add(one);
          else if (!b[one]) {
            const two = one - dir;
            if (two >= 0 && two < 64 && (two >> 3) === (ci === 0 ? 1 : 6) && b[two] === (P | own)) out.push({ from: two, to });
          }
        }
      }
      if (target || to === this.ep) {
        for (const df of [-1, 1]) {
          if (f + df < 0 || f + df > 7) continue;
          const from = to - dir + df;
          if (from >= 0 && from < 64 && b[from] === (P | own)) add(from);
        }
      }
      return;
    }
    const code = ROLE_CODES[roleCh.toLowerCase() as Role] | own;
    if (roleCh === "N" || roleCh === "K") {
      for (const from of (roleCh === "N" ? KNIGHT_ATT : KING_ATT)[to]) if (b[from] === code) out.push({ from, to });
      return;
    }
    const d0 = roleCh === "B" ? 4 : 0;
    const d1 = roleCh === "R" ? 4 : 8;
    for (let d = d0; d < d1; d++) {
      for (const from of RAYS[to][d]) {
        const c = b[from];
        if (!c) continue;
        if (c === code) out.push({ from, to });
        break;
      }
    }
  }

  legalMovesFrom(sq: number): Move[] {
    return this.legalMoves().filter((m) => m.from === sq);
  }

  /** Apply a move (assumed legal) and return the new position. */
  play(m: Move): Position {
    const p = this.clone();
    const b = p.board;
    const ci = this.turn === "w" ? 0 : 1;
    const piece = b[m.from];
    const role = piece & 7;
    p.ep = -1;
    if (m.castle) {
      const rank = ci === 1 ? 7 : 0;
      const kTo = rank * 8 + (m.castle === "k" ? 6 : 2);
      const rTo = rank * 8 + (m.castle === "k" ? 5 : 3);
      const rookFrom = m.rookFrom!;
      const rook = b[rookFrom];
      b[m.from] = 0;
      b[rookFrom] = 0;
      b[kTo] = piece;
      b[rTo] = rook;
      p.kings[ci] = kTo;
      p.castling[ci * 2] = -1;
      p.castling[ci * 2 + 1] = -1;
      p.halfmove = this.halfmove + 1;
    } else {
      let captured = b[m.to];
      b[m.from] = 0;
      if (role === P && m.to === this.ep && fileOf(m.from) !== fileOf(m.to) && !captured) {
        const capSq = m.to + (ci === 0 ? -8 : 8);
        captured = b[capSq];
        b[capSq] = 0;
      }
      b[m.to] = m.promotion ? ROLE_CODES[m.promotion] | (ci === 1 ? BLACK : 0) : piece;
      if (role === P && Math.abs(m.to - m.from) === 16) p.ep = (m.from + m.to) >> 1;
      if (role === K) {
        p.kings[ci] = m.to;
        p.castling[ci * 2] = -1;
        p.castling[ci * 2 + 1] = -1;
      }
      for (let i = 0; i < 4; i++) if (p.castling[i] === m.from || p.castling[i] === m.to) p.castling[i] = -1;
      p.halfmove = role === P || captured ? 0 : this.halfmove + 1;
    }
    if (ci === 1) p.fullmove = this.fullmove + 1;
    p.turn = ci === 0 ? "b" : "w";
    return p;
  }

  isCapture(m: Move): boolean {
    if (m.castle) return false;
    if (this.board[m.to]) return true;
    return this.roleAt(m.from) === "p" && fileOf(m.from) !== fileOf(m.to);
  }

  /** Find a legal move from a board gesture (UI): handles king-to-rook castling and promotions. */
  findMove(from: number, to: number, promotion?: Role): Move | null {
    const legal = this.legalMovesFrom(from);
    const normal = legal.filter((m) => !m.castle && m.to === to);
    if (normal.length) {
      if (normal.length === 1) return normal[0];
      return normal.find((m) => m.promotion === (promotion ?? "q")) ?? null;
    }
    const castle = legal.find((m) => m.castle && (m.rookFrom === to || m.to === to));
    return castle ?? null;
  }

  isPromotion(from: number, to: number): boolean {
    return this.legalMovesFrom(from).some((m) => m.to === to && !!m.promotion);
  }

  // ---- Notation --------------------------------------------------------------

  toUci(m: Move): string {
    if (m.castle) {
      const to = this.chess960 ? m.rookFrom! : m.to;
      return squareName(m.from) + squareName(to);
    }
    return squareName(m.from) + squareName(m.to) + (m.promotion ?? "");
  }

  parseUci(uci: string): Move | null {
    if (uci.length < 4) return null;
    const from = parseSquare(uci.slice(0, 2));
    const to = parseSquare(uci.slice(2, 4));
    if (from < 0 || to < 0) return null;
    const promo = uci.length > 4 ? (uci[4].toLowerCase() as Role) : undefined;
    const legal = this.legalMovesFrom(from);
    if (this.chess960) {
      const c = legal.find((m) => m.castle && m.rookFrom === to);
      if (c) return c;
      return legal.find((m) => !m.castle && m.to === to && m.promotion === promo) ?? null;
    }
    const n = legal.find((m) => !m.castle && m.to === to && m.promotion === promo);
    if (n) return n;
    return legal.find((m) => m.castle && (m.to === to || m.rookFrom === to)) ?? null;
  }

  san(m: Move): string {
    let s: string;
    if (m.castle) s = m.castle === "k" ? "O-O" : "O-O-O";
    else {
      const role = this.roleAt(m.from)!;
      const capture = this.isCapture(m);
      if (role === "p") {
        s = capture ? FILES[fileOf(m.from)] + "x" : "";
        s += squareName(m.to);
        if (m.promotion) s += "=" + m.promotion.toUpperCase();
      } else {
        s = role.toUpperCase();
        const others = this.legalMoves().filter(
          (o) => !o.castle && o.to === m.to && o.from !== m.from && this.roleAt(o.from) === role,
        );
        if (others.length) {
          const sameFile = others.some((o) => fileOf(o.from) === fileOf(m.from));
          const sameRank = others.some((o) => rankOf(o.from) === rankOf(m.from));
          if (!sameFile) s += FILES[fileOf(m.from)];
          else if (!sameRank) s += rankOf(m.from) + 1;
          else s += squareName(m.from);
        }
        if (capture) s += "x";
        s += squareName(m.to);
      }
    }
    const next = this.play(m);
    if (next.inCheck()) s += next.legalMoves().length === 0 ? "#" : "+";
    return s;
  }

  parseSan(input: string): Move | null {
    let s = input.trim().replace(/e\.p\.?$/i, "").replace(/[+#!?]+$/g, "").trim();
    if (!s) return null;
    // Fast path for bulk parsing: test legality only for moves that match the SAN,
    // instead of generating every legal move. Identical results to the full path.
    const legal = this._legal ?? this.matchingLegal(s);
    if (/^(O-O-O|0-0-0)$/i.test(s)) return legal.find((m) => m.castle === "q") ?? null;
    if (/^(O-O|0-0)$/i.test(s)) return legal.find((m) => m.castle === "k") ?? null;
    const re = /^([NBRQK])?([a-h])?([1-8])?[x:]?([a-h][1-8])(?:=?([NBRQnbrq]))?$/;
    const mm = re.exec(s);
    if (!mm) {
      // UCI fallback (e.g. "e2e4", "e7e8q").
      if (/^[a-h][1-8][a-h][1-8][nbrq]?$/.test(s)) return this.parseUci(s);
      return null;
    }
    const role: Role = mm[1] ? (mm[1].toLowerCase() as Role) : "p";
    const fromFile = mm[2] ? mm[2].charCodeAt(0) - 97 : -1;
    const fromRank = mm[3] ? mm[3].charCodeAt(0) - 49 : -1;
    const to = parseSquare(mm[4]);
    let promo = mm[5] ? (mm[5].toLowerCase() as Role) : undefined;
    const candidates = legal.filter(
      (m) =>
        !m.castle &&
        m.to === to &&
        this.roleAt(m.from) === role &&
        (fromFile < 0 || fileOf(m.from) === fromFile) &&
        (fromRank < 0 || rankOf(m.from) === fromRank),
    );
    if (role === "p" && candidates.some((m) => m.promotion) && !promo) promo = "q";
    const matched = candidates.filter((m) => (m.promotion ?? undefined) === promo);
    if (matched.length === 1) return matched[0];
    // King-to-rook castling written as a king move in some 960 sources.
    if (role === "k" && !matched.length) {
      const c = legal.find((m) => m.castle && m.rookFrom === to);
      if (c) return c;
    }
    return null;
  }

  // ---- Status ----------------------------------------------------------------

  isCheckmate(): boolean {
    return this.inCheck() && this.legalMoves().length === 0;
  }

  isStalemate(): boolean {
    return !this.inCheck() && this.legalMoves().length === 0;
  }

  isInsufficientMaterial(): boolean {
    let minors = 0;
    let bishopsLight = 0,
      bishopsDark = 0,
      knights = 0;
    for (let sq = 0; sq < 64; sq++) {
      const role = this.board[sq] & 7;
      if (!role || role === K) continue;
      if (role === P || role === R || role === Q) return false;
      minors++;
      if (role === N) knights++;
      else if (((sq >> 3) + (sq & 7)) % 2 === 0) bishopsDark++;
      else bishopsLight++;
    }
    if (minors <= 1) return true;
    if (knights === 0 && (bishopsLight === 0 || bishopsDark === 0)) return true;
    return false;
  }

  /** Material by role for each color. */
  material(): { w: Record<Role, number>; b: Record<Role, number> } {
    const zero = (): Record<Role, number> => ({ p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 });
    const out = { w: zero(), b: zero() };
    for (let sq = 0; sq < 64; sq++) {
      const code = this.board[sq];
      if (!code) continue;
      out[code & BLACK ? "b" : "w"][CODE_ROLES[code & 7]!]++;
    }
    return out;
  }
}

export function isFenError(x: Position | FenError): x is FenError {
  return (x as FenError).error !== undefined;
}

export const PIECE_VALUES: Record<Role, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material imbalance: pieces each side has in surplus, and the point difference (white − black). */
export function materialImbalance(pos: Position): { w: Role[]; b: Role[]; diff: number } {
  const m = pos.material();
  const w: Role[] = [],
    b: Role[] = [];
  let diff = 0;
  for (const role of ["q", "r", "b", "n", "p"] as Role[]) {
    const d = m.w[role] - m.b[role];
    for (let i = 0; i < d; i++) w.push(role);
    for (let i = 0; i < -d; i++) b.push(role);
    diff += d * PIECE_VALUES[role];
  }
  return { w, b, diff };
}

/** Generate a Chess960 starting position by Scharnagl number (0-959). */
export function chess960Fen(n: number): string {
  n = ((n % 960) + 960) % 960;
  const rank: (string | null)[] = Array(8).fill(null);
  let x = n;
  const b1 = x % 4;
  x = Math.floor(x / 4);
  rank[b1 * 2 + 1] = "b";
  const b2 = x % 4;
  x = Math.floor(x / 4);
  rank[b2 * 2] = "b";
  const q = x % 6;
  x = Math.floor(x / 6);
  const placeNth = (piece: string, idx: number) => {
    let c = 0;
    for (let i = 0; i < 8; i++) {
      if (rank[i] === null) {
        if (c === idx) {
          rank[i] = piece;
          return;
        }
        c++;
      }
    }
  };
  placeNth("q", q);
  const knightTable = [
    [0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4],
  ];
  const [n1, n2] = knightTable[x];
  placeNth("n", n2);
  placeNth("n", n1);
  placeNth("r", 0);
  placeNth("k", 0);
  placeNth("r", 0);
  const black = rank.join("");
  const white = black.toUpperCase();
  return `${black}/pppppppp/8/8/8/8/PPPPPPPP/${white} w KQkq - 0 1`;
}
