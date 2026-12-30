/**
 * 52-bit position hash for the database position index.
 *
 * Zobrist-style: XOR of fixed random numbers for every (piece, square), the
 * side to move, each castling rook square and a *legal* en passant file. It
 * identifies the same thing as `Position.key()` (placement, side to move,
 * castling rights, legal en passant square), so transpositions map to the
 * same value and move counters are ignored, without building a string.
 *
 * 52 bits keep the value an exact JavaScript number and a plain SQLite
 * INTEGER. With 50 million distinct positions the chance of any collision at
 * all is about 3 in 10 000 (birthday bound n²/2⁵³).
 *
 * The random tables come from a fixed-seed generator: changing the seed or
 * the layout changes every stored hash, so never change them.
 */
import type { Position } from "./core";

function makeTables() {
  // mulberry32: non-linear (multiplicative) output. A linear generator such as
  // xorshift would put every table entry in a 32-dimensional GF(2) subspace,
  // and XOR-combining them would leave only ~32 effective bits.
  let s = 0x9e3779b9 >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  // 16 piece codes (colour bit 8 + role 1..6) × 64 squares, hi and lo words.
  const hi = new Uint32Array(16 * 64);
  const lo = new Uint32Array(16 * 64);
  for (let i = 0; i < hi.length; i++) {
    hi[i] = next() >>> 12; // 20 bits
    lo[i] = next();
  }
  const extraHi = new Uint32Array(64 + 8 + 1);
  const extraLo = new Uint32Array(64 + 8 + 1);
  for (let i = 0; i < extraHi.length; i++) {
    extraHi[i] = next() >>> 12;
    extraLo[i] = next();
  }
  return { hi, lo, extraHi, extraLo };
}

const T = makeTables();
const CASTLE = 0; // + rook square (0..63)
const EP = 64; // + file (0..7)
const BLACK_TO_MOVE = 72;

export function positionHash(pos: Position): number {
  let hi = 0;
  let lo = 0;
  const b = pos.board;
  for (let sq = 0; sq < 64; sq++) {
    const code = b[sq];
    if (!code) continue;
    const i = code * 64 + sq;
    hi ^= T.hi[i];
    lo ^= T.lo[i];
  }
  if (pos.turn === "b") {
    hi ^= T.extraHi[BLACK_TO_MOVE];
    lo ^= T.extraLo[BLACK_TO_MOVE];
  }
  for (let i = 0; i < 4; i++) {
    const r = pos.castling[i];
    if (r < 0) continue;
    hi ^= T.extraHi[CASTLE + r];
    lo ^= T.extraLo[CASTLE + r];
  }
  if (pos.ep !== -1 && pos.hasLegalEp()) {
    hi ^= T.extraHi[EP + (pos.ep & 7)];
    lo ^= T.extraLo[EP + (pos.ep & 7)];
  }
  return (hi >>> 0) * 0x100000000 + (lo >>> 0);
}

/** String hash with the same 52-bit range, for keys that are not positions. */
export function hashKey(key: string): number {
  let a = 0x811c9dc5 | 0;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return (fmix(a) >>> 12) * 0x100000000 + (fmix(b ^ key.length) >>> 0);
}

function fmix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h;
}
