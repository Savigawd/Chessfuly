/**
 * Turns raw PGN text into database records: splits a stream into games,
 * validates every main-line move against the rules core, and computes the
 * UCI move list and position hashes for the position index.
 *
 * Pure functions, used both in the import worker and in tests.
 */
import { Position, STARTING_FEN, isFenError } from "../chess/core";
import { PgnParser, type ParsedGame } from "../chess/pgn";
import { positionHash } from "../chess/poshash";
import { Game } from "../chess/game";

/** Main-line plies indexed per game (keep in sync with INDEX_PLIES in db.rs). */
export const INDEX_PLIES = 60;

export interface GameRecord {
  headers: Record<string, string>;
  pgn: string;
  moves: string;
  plyCount: number;
  positions: number[];
  source?: string;
  sourceId?: string;
  /** Index of the raw game in the worker request that produced this record. */
  index?: number;
}

export interface PrepareError {
  /** 1-based game number in the file. */
  game: number;
  message: string;
  white?: string;
  black?: string;
}

/**
 * Split PGN text into raw game texts. Returns complete games and the trailing
 * text that may belong to a game continuing in the next chunk (unless final).
 */
export function splitGames(text: string, final: boolean): { games: string[]; rest: string } {
  const games: string[] = [];
  let start = 0;
  let seenMoves = false;
  let inComment = false;
  let lineStart = 0;
  const n = text.length;
  while (lineStart < n) {
    let lineEnd = text.indexOf("\n", lineStart);
    if (lineEnd === -1) lineEnd = n;
    // First non-blank character of the line.
    let i = lineStart;
    while (i < lineEnd && (text[i] === " " || text[i] === "\t" || text[i] === "\r" || text[i] === "\uFEFF")) i++;
    if (!inComment && i < lineEnd && text[i] === "[" && seenMoves) {
      // A tag line after movetext starts a new game.
      games.push(text.slice(start, lineStart));
      start = lineStart;
      seenMoves = false;
    }
    if (i < lineEnd && !(text[i] === "[" && !inComment) && text[i] !== "%") {
      for (let j = i; j < lineEnd; j++) {
        const c = text[j];
        if (inComment) {
          if (c === "}") inComment = false;
        } else if (c === "{") inComment = true;
        else if (c === ";") break;
        else if (c !== " " && c !== "\t" && c !== "\r") seenMoves = true;
      }
    }
    lineStart = lineEnd + 1;
  }
  const tail = text.slice(start);
  if (final) {
    if (tail.trim()) games.push(tail);
    return { games, rest: "" };
  }
  return { games, rest: tail };
}

function mainline(pg: ParsedGame) {
  const out: string[] = [];
  let list = pg.root;
  while (list.length) {
    out.push(list[0].san);
    list = list[0].children;
  }
  return out;
}

/**
 * Parse and validate one raw game text. Usually one game; several games without
 * tag pairs in a row come back as several records (their PGN is regenerated).
 * Throws with a readable message on illegal input.
 */
export function prepareGames(raw: string): GameRecord[] {
  const p = new PgnParser();
  p.feed(raw);
  const parsed = p.finish();
  if (parsed.length <= 1) return parsed.map((pg) => toRecord(pg, raw.trim()));
  return parsed.map((pg) => toRecord(pg, Game.fromParsed(pg).toPgn()));
}

export function prepareGame(raw: string): GameRecord | null {
  return prepareGames(raw)[0] ?? null;
}

function toRecord(pg: ParsedGame, pgnText: string): GameRecord {
  const headers: Record<string, string> = {};
  for (const [k, v] of pg.headers) headers[k] = v;
  if (!headers.Result && pg.result) headers.Result = pg.result;
  const variant = (headers.Variant ?? "").toLowerCase();
  const chess960 = variant.includes("960") || variant.includes("fischer");
  if (variant && !chess960 && variant !== "standard" && variant !== "from position") {
    throw new Error(`Unsupported variant "${headers.Variant}"`);
  }
  const start = Position.fromFen(headers.FEN ?? STARTING_FEN, { chess960 });
  if (isFenError(start)) throw new Error(`Invalid FEN: ${start.error}`);
  let pos = start;
  const uci: string[] = [];
  const positions: number[] = [positionHash(pos)];
  const sans = mainline(pg);
  for (let i = 0; i < sans.length; i++) {
    const san = sans[i];
    if (san === "--") throw new Error(`Null move at ply ${i + 1}`);
    const m = pos.parseSan(san);
    if (!m) throw new Error(`Illegal or ambiguous move "${san}" at move ${Math.floor(i / 2) + 1}${i % 2 ? "…" : "."}`);
    uci.push(pos.toUci(m));
    pos = pos.play(m);
    if (i < INDEX_PLIES) positions.push(positionHash(pos));
  }
  return { headers, pgn: pgnText, moves: uci.join(" "), plyCount: uci.length, positions };
}

/** Sources whose games come from an online platform's API. */
export const ONLINE_SOURCES = new Set(["lichess", "chesscom"]);

/**
 * Online imports are for completed games only: refuse anything still in
 * progress (the APIs are already asked for finished games; this is a second
 * line of defence), and key the game by its URL so re-imports skip it.
 */
export function applySource(r: GameRecord, source: string | undefined) {
  if (!source) return;
  r.source = source;
  if (!ONLINE_SOURCES.has(source)) return;
  const result = r.headers.Result;
  if (!result || result === "*") throw new Error("Game still in progress, not imported (online imports are for completed games only)");
  const url = r.headers.Link || r.headers.Site;
  if (url && /^https:\/\/(www\.)?(lichess\.org|chess\.com)\//.test(url)) r.sourceId = url;
}

/** Process a chunk: split, validate, collect errors with the global game numbers. */
export function prepareChunk(text: string, final: boolean, firstGameNo: number) {
  const { games, rest } = splitGames(text, final);
  const records: GameRecord[] = [];
  const errors: PrepareError[] = [];
  games.forEach((raw, k) => {
    try {
      records.push(...prepareGames(raw));
    } catch (e) {
      const w = /\[White\s+"([^"]*)"/.exec(raw)?.[1];
      const b = /\[Black\s+"([^"]*)"/.exec(raw)?.[1];
      errors.push({ game: firstGameNo + k, message: String((e as Error)?.message ?? e), white: w, black: b });
    }
  });
  return { records, errors, rest, count: games.length };
}
