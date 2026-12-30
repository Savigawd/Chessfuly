/**
 * Opening identification from the public-domain lichess-org/chess-openings
 * data set (built into src/data/openings.json by scripts/build-openings.ts).
 * Positions are matched by Position.key(), so transpositions are recognised.
 */
import type { Position } from "./core";

export interface OpeningInfo {
  eco: string;
  name: string;
  /** Ply at which the named position was reached in the game. */
  ply: number;
}

export interface OpeningTable {
  named: Map<string, [string, string, number]>;
  /** Every position on a named line (named ones included). */
  book: Set<string>;
}

let table: OpeningTable | null = null;
let loading: Promise<OpeningTable> | null = null;

export function buildTable(raw: { n: Record<string, [string, string, number]>; b: string[] }): OpeningTable {
  const named = new Map(Object.entries(raw.n));
  const book = new Set<string>(raw.b);
  for (const k of named.keys()) book.add(k);
  return { named, book };
}

/** Load the table (code-split chunk, parsed once). */
export function loadOpenings(): Promise<OpeningTable> {
  if (table) return Promise.resolve(table);
  loading ??= import("../data/openings.json").then((m) => {
    const raw = ((m as { default?: unknown }).default ?? m) as { n: Record<string, [string, string, number]>; b: string[] };
    return (table = buildTable(raw));
  });
  return loading;
}

export function openingsTable(): OpeningTable | null {
  return table;
}

/** Synchronous lookup of a named position; undefined until loadOpenings() resolved. */
export function lookupOpening(pos: Position): [string, string, number] | undefined {
  return table?.named.get(pos.key());
}

export function isBookPosition(pos: Position, t: OpeningTable | null = table): boolean {
  return !!t?.book.has(pos.key());
}

/**
 * The most specific named opening along a sequence of positions (index = ply).
 * Short excursions that transpose back into a named line are allowed.
 */
export function identifyOpening(positions: Position[], t: OpeningTable | null = table): OpeningInfo | undefined {
  if (!t) return undefined;
  let found: OpeningInfo | undefined;
  let misses = 0;
  for (let ply = 1; ply < positions.length; ply++) {
    const hit = t.named.get(positions[ply].key());
    if (hit) {
      found = { eco: hit[0], name: hit[1], ply };
      misses = 0;
    } else if (!t.book.has(positions[ply].key()) && ++misses > 6) break;
  }
  return found;
}

/** Last ply of the unbroken run of book positions from the start (0 = none). */
export function bookDepth(positions: Position[], t: OpeningTable | null = table): number {
  if (!t) return 0;
  let depth = 0;
  for (let ply = 1; ply < positions.length; ply++) {
    if (!t.book.has(positions[ply].key())) break;
    depth = ply;
  }
  return depth;
}
