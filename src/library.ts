/**
 * Built-in game library: hand-picked historic games plus the top-rated master games of
 * every opening family. Game scores come from the Lichess masters database or
 * from published scores on Wikipedia and were replayed and checked when the
 * data file was built (see docs/LIBRARY.md); `source` links to each one.
 * Descriptions are written for Chessfuly.
 */
import raw from "./data/library.json";
import { Position, STARTING_FEN, isFenError } from "./chess/core";

export interface LibraryGame {
  id: string;
  title: string;
  white: string;
  black: string;
  whiteElo?: string;
  blackElo?: string;
  event: string;
  site?: string;
  date?: string;
  round?: string;
  result: "1-0" | "0-1" | "1/2-1/2";
  collections: CollectionId[];
  description: string;
  /**
   * Opening as stated by the game's source, used where Chessfuly's position
   * matching gives a different answer (e.g. a late transposition).
   */
  opening?: { eco: string; name: string };
  source: string;
  /** Space-separated SAN moves. */
  moves: string;
}

export type CollectionId = "worldchampionship" | "attacking" | "sacrifices" | "endgame" | "positional" | "historic" | "modern" | "openings";

export const COLLECTIONS: { id: CollectionId; name: string; blurb: string }[] = [
  { id: "worldchampionship", name: "World Championship", blurb: "Decisive and celebrated games from title matches, 1921–2021." },
  { id: "attacking", name: "Legendary Attacks", blurb: "Kingside storms, king hunts and mating attacks." },
  { id: "sacrifices", name: "Brilliant Sacrifices", blurb: "Queens, rooks and pieces given up for the initiative or mate." },
  { id: "endgame", name: "Endgame Masterclasses", blurb: "Long technical fights decided after the queens came off." },
  { id: "positional", name: "Positional Masterpieces", blurb: "Squeezes, outposts and long-range planning." },
  { id: "historic", name: "Historic Games", blurb: "From the Immortal Game of 1851 to Deep Blue in 1997." },
  { id: "modern", name: "Modern Grandmaster Games", blurb: "Elite chess since the late 1990s." },
  { id: "openings", name: "Games by Opening", blurb: "The top-rated games of every opening family in the Lichess masters database." },
];

/** Players the library is organised around (matched by surname). */
export const LEGENDS = ["Carlsen", "Kasparov", "Fischer", "Tal", "Karpov", "Capablanca", "Anand", "Nakamura", "Polgár", "Morphy"];

export const LIBRARY: LibraryGame[] = raw as LibraryGame[];

export function surname(name: string): string {
  return name.split(",")[0].trim();
}

/** Display form: "Carlsen, Magnus" -> "Magnus Carlsen". */
export function displayName(name: string): string {
  const [last, first] = name.split(",").map((s) => s.trim());
  return first ? `${first} ${last}` : last;
}

export function hasPlayer(g: LibraryGame, legend: string): boolean {
  return surname(g.white) === legend || surname(g.black) === legend;
}

export function year(g: LibraryGame): number {
  return parseInt((g.date ?? "").slice(0, 4), 10) || 0;
}

/** Positions after each move (index 0 = start). Throws if a move is illegal. */
export function replay(g: LibraryGame): Position[] {
  const start = Position.fromFen(STARTING_FEN);
  if (isFenError(start)) throw new Error(start.error);
  const out = [start];
  for (const san of g.moves.split(" ")) {
    const p = out[out.length - 1];
    const m = p.parseSan(san);
    if (!m) throw new Error(`${g.id}: illegal move ${san} at ply ${out.length}`);
    out.push(p.play(m));
  }
  return out;
}

export function libraryPgn(g: LibraryGame): string {
  const tags: [string, string | undefined][] = [
    ["Event", g.event],
    ["Site", g.site],
    ["Date", g.date],
    ["Round", g.round],
    ["White", g.white],
    ["Black", g.black],
    ["Result", g.result],
    ["WhiteElo", g.whiteElo],
    ["BlackElo", g.blackElo],
    ["ECO", g.opening?.eco],
    ["Opening", g.opening?.name],
    ["Source", g.source],
  ];
  const head = tags
    .filter(([, v]) => v)
    .map(([k, v]) => `[${k} "${v!.replace(/"/g, "'")}"]`)
    .join("\n");
  const sans = g.moves.split(" ");
  const body = sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${s}` : s)).join(" ");
  return `${head}\n\n{ ${g.title}. ${g.description.replace(/[{}]/g, "")} }\n${body} ${g.result}\n`;
}
