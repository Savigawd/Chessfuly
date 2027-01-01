/**
 * The Openings catalogue: every named line of lichess-org/chess-openings (CC0),
 * grouped into families ("Sicilian Defense") and variations ("Najdorf Variation").
 * Descriptions are short summaries of each family's ideas, written for Chessfuly.
 */
import { Position, STARTING_FEN, type Move } from "../chess/core";

export type Side = "w" | "b";

export interface OpeningLine {
  id: number;
  eco: string;
  /** Full name, e.g. "Sicilian Defense: Najdorf Variation, English Attack". */
  name: string;
  family: string;
  /** Variation group inside the family ("" = the family's own main line). */
  variation: string;
  /** Everything after the variation name ("English Attack"). */
  sub: string;
  sans: string[];
}

export interface OpeningFamily {
  name: string;
  side: Side;
  ecos: string[];
  lines: OpeningLine[];
  /** The family's defining (shortest) line. */
  main: OpeningLine;
  description?: string;
}

/** Families shown first when nothing is searched, roughly by how often they are played. */
export const POPULAR = [
  "Sicilian Defense", "Ruy Lopez", "Italian Game", "French Defense", "Caro-Kann Defense", "Queen's Gambit",
  "Queen's Gambit Declined", "Slav Defense", "King's Indian Defense", "Nimzo-Indian Defense", "English Opening",
  "London System", "Scotch Game", "Petrov's Defense", "Grünfeld Defense", "Catalan Opening", "Scandinavian Defense",
  "Pirc Defense", "Dutch Defense", "King's Gambit",
];

const DESCRIPTIONS: Record<string, string> = {
  "Sicilian Defense": "Black meets 1.e4 with 1...c5, fighting for d4 from the side instead of mirroring White. The game becomes unbalanced: Black usually gets the half-open c-file and queenside play, while White often attacks on the kingside.",
  "Ruy Lopez": "After 1.e4 e5 2.Nf3 Nc6 3.Bb5, White puts pressure on the knight that defends e5. One of the oldest and most deeply studied openings, usually leading to slow, strategic manoeuvring.",
  "French Defense": "1.e4 e6 followed by ...d5. Black accepts a slightly cramped position and a blocked light-squared bishop in return for a solid pawn chain, then hits back with ...c5 and ...f6.",
  "Queen's Gambit Declined": "Black keeps a firm grip on d5 instead of taking the c4 pawn. Classical and solid: the main questions are how Black frees the c8 bishop and when to break with ...c5 or ...e5.",
  "Italian Game": "1.e4 e5 2.Nf3 Nc6 3.Bc4 aims the bishop at f7. It ranges from slow modern play with d3 to sharp gambits such as the Evans.",
  "English Opening": "1.c4 controls d5 from the flank. Very flexible: it often transposes to queen's pawn openings, or becomes a reversed Sicilian after 1...e5.",
  "King's Gambit": "1.e4 e5 2.f4 offers a pawn to open the f-file and take the centre. Romantic, tactical chess where both kings can come under fire.",
  "King's Gambit Accepted": "Black takes the f4 pawn. White seeks fast development and pressure on f7; Black tries to hold the extra pawn or return it at the right moment.",
  "King's Gambit Declined": "Black refuses the f4 pawn, usually with 2...Bc5 or 2...d5, and avoids the wildest lines of the accepted gambit.",
  "King's Indian Defense": "Black lets White build a big centre and attacks it later with ...e5 or ...c5, after ...Nf6, ...g6, ...Bg7 and ...d6. Famous for sharp attacks on opposite wings.",
  "Caro-Kann Defense": "1.e4 c6 and 2...d5. As solid as the French, but the light-squared bishop can develop before ...e6. Black aims for a healthy structure and good endgames.",
  "Nimzo-Indian Defense": "3...Bb4 pins the c3 knight to stop e4. Black often gives the bishop for the knight to double White's pawns. One of Black's most respected defences to 1.d4.",
  "Queen's Pawn Game": "Openings that begin 1.d4 without a named system. Many quiet set-ups are collected here.",
  "Semi-Slav Defense": "Black combines ...c6 and ...e6 against the Queen's Gambit, keeping d5 very solid and preparing ...dxc4 with ...b5. Includes sharp lines such as the Meran and the Botvinnik.",
  "Dutch Defense": "1.d4 f5 grabs e4 from the side and prepares kingside play. Ambitious and unbalanced, at the cost of slightly loosening Black's king.",
  "Benoni Defense": "Black plays ...c5 against d4 and accepts less space for a queenside pawn majority and active pieces. Dynamic and double-edged.",
  "Queen's Gambit Accepted": "Black takes on c4 without trying to keep the pawn, and uses the time to hit White's centre with ...c5 and ...e6.",
  "Grünfeld Defense": "Black plays ...g6 and ...d5, allowing White a big pawn centre in order to attack it with pieces, above all the g7 bishop, and the ...c5 break.",
  "Queen's Indian Defense": "3...b6 against 3.Nf3 fights for e4 and d5 with a fianchettoed bishop. Sound and positional.",
  "Alekhine Defense": "1.e4 Nf6 invites White's pawns forward to chase the knight, planning to undermine the advanced centre later.",
  "Indian Defense": "1.d4 Nf6: the starting move of the Indian systems (King's Indian, Nimzo-Indian, Queen's Indian, Grünfeld and more), which control e4 with pieces rather than pawns.",
  "Scotch Game": "1.e4 e5 2.Nf3 Nc6 3.d4 opens the centre straight away. White gets free piece play; Black usually takes on d4 and counterattacks e4.",
  "Slav Defense": "2...c6 supports d5 with a pawn while keeping the c8 bishop free to develop. Very solid and popular at the highest level.",
  "Petrov's Defense": "2...Nf6 counterattacks e4 instead of defending e5. Symmetrical and famously solid.",
  "Four Knights Game": "Both sides develop their knights to c3, f3, c6 and f6. Classical and symmetrical; White often continues with Bb5 or d4.",
  "Zukertort Opening": "1.Nf3 keeps White's choice of pawn structure open and often transposes to other openings.",
  "Scandinavian Defense": "1.e4 d5 challenges e4 at once. After 2.exd5 Black recaptures with the queen or the knight and develops simply.",
  "Philidor Defense": "2...d6 defends e5 with a pawn. Solid but somewhat passive; Black keeps a compact position.",
  "Réti Opening": "1.Nf3 with c4, often with a kingside fianchetto: White attacks the centre from the flanks in hypermodern style.",
  "Nimzowitsch Defense": "1.e4 Nc6 is an unusual hypermodern reply that invites d4 and attacks the centre later.",
  "Bishop's Opening": "2.Bc4 develops the bishop first, aiming at f7 and keeping the option of f4.",
  "Vienna Game": "2.Nc3 supports an early f4 push, a flexible route into King's Gambit-style attacks.",
  "Vienna Gambit": "The Vienna Game with an early f4, offering the f-pawn after 2.Nc3 and ...Nc6.",
  "Modern Defense": "1...g6 and ...Bg7: Black lets White take the centre and attacks it later, often without an early ...Nf6.",
  "King's Pawn Game": "Openings that begin 1.e4 without falling into a named system.",
  "Catalan Opening": "White combines d4 and c4 with a g2 fianchetto, pressing on the long diagonal and the queenside.",
  "Bird Opening": "1.f4 controls e5 and heads for a Dutch-style set-up with the colours reversed.",
  "Pirc Defense": "1.e4 d6 2.d4 Nf6 3.Nc3 g6: Black fianchettoes, lets White build a centre, then counters with ...e5 or ...c5.",
  "Tarrasch Defense": "3...c5 against the Queen's Gambit: Black accepts an isolated d-pawn in return for free piece play.",
  "London System": "White develops with d4, Nf3, Bf4 and e3 against almost anything: a solid system that avoids a lot of theory.",
  "King's Indian Attack": "Nf3, g3, Bg2, O-O, d3 and e4: a King's Indian with the colours reversed, usable against many defences.",
  "Trompowsky Attack": "2.Bg5 against 1...Nf6 threatens to damage Black's pawns by taking the knight.",
  "Benko Gambit": "Black offers the b-pawn with ...b5 for lasting pressure on the a- and b-files.",
  "Colle System": "White builds with d4, Nf3, e3, Bd3 and c3, preparing a central e4 break and kingside play.",
  "Torre Attack": "White develops with d4, Nf3 and Bg5, putting pressure on the f6 knight.",
  "Englund Gambit": "1.d4 e5 gives up a pawn on the first move: risky, but with traps for the unprepared.",
  "Danish Gambit": "White gives up pawns with c3 and Bc4 for a big lead in development and open attacking diagonals.",
  "Latvian Gambit": "2...f5 is an aggressive and risky counter-gambit against 2.Nf3.",
  "Queen's Gambit": "1.d4 d5 2.c4 offers a pawn to pull Black's d-pawn away from the centre. Black can accept or decline.",
  "Center Game": "2.d4 opens the centre at once; after 2...exd4 3.Qxd4 White's queen comes out early.",
  "Ponziani Opening": "3.c3 prepares d4 to build a full pawn centre.",
  "Blackmar-Diemer Gambit": "White gambits a pawn with 2.e4 and f3 for quick development and attacking chances.",
  "Bogo-Indian Defense": "3...Bb4+ against 3.Nf3: a flexible check that eases Black's development.",
  "Old Indian Defense": "...d6, ...Nf6 and ...e5 without ...g6: solid and less theoretical than the King's Indian.",
  "Neo-Grünfeld Defense": "The Grünfeld set-up when White avoids Nc3, often with g3 or f3.",
  "Polish Opening": "1.b4 grabs space on the queenside straight away.",
  "Grob Opening": "1.g4: provocative and risky.",
  "Nimzo-Larsen Attack": "1.b3 fianchettoes the queen's bishop immediately.",
  "Hungarian Opening": "1.g3: a flexible kingside fianchetto.",
  "Three Knights Opening": "3.Nc3 against 2...Nc6, usually transposing to the Four Knights when Black plays ...Nf6.",
};

function sideOf(family: string, main: string[]): Side {
  if (/\b(Defen[cs]e|Countergambit)\b/.test(family)) return "b";
  if (/\b(Attack|System|Opening)\b/.test(family)) return "w";
  // Otherwise the side that made the defining move.
  return main.length % 2 === 1 ? "w" : "b";
}

export function familyOf(name: string): string {
  return name.split(":")[0].split(", with")[0].trim();
}

/** Set by "Study this opening" in analysis; the Openings view opens this line name once. */
export const openingRequest = { name: "" };

let cache: { families: OpeningFamily[]; lines: OpeningLine[] } | null = null;

export async function loadCatalogue(): Promise<{ families: OpeningFamily[]; lines: OpeningLine[] }> {
  if (cache) return cache;
  const mod = await import("../data/opening-lines.json");
  const raw = ((mod as { default?: unknown }).default ?? mod) as [string, string, string][];
  const lines: OpeningLine[] = raw.map(([eco, name, moves], id) => {
    const family = familyOf(name);
    const rest = name.slice(family.length).replace(/^[:,]\s*/, "").replace(/^with\s+/, "with ");
    const [variation = "", ...sub] = rest.split(", ");
    return { id, eco, name, family, variation, sub: sub.join(", "), sans: moves.split(" ") };
  });
  const byFamily = new Map<string, OpeningLine[]>();
  for (const l of lines) {
    const list = byFamily.get(l.family) ?? [];
    list.push(l);
    byFamily.set(l.family, list);
  }
  const families: OpeningFamily[] = [...byFamily].map(([name, ls]) => {
    const main = ls.reduce((a, b) => (b.sans.length < a.sans.length ? b : a));
    return { name, side: sideOf(name, main.sans), ecos: [...new Set(ls.map((l) => l.eco))].sort(), lines: ls, main, description: DESCRIPTIONS[name] };
  });
  families.sort((a, b) => a.name.localeCompare(b.name));
  cache = { families, lines };
  return cache;
}

/** Positions and moves along a line (index 0 = start). */
export function replayLine(sans: string[]): { positions: Position[]; moves: Move[] } {
  const positions = [Position.fromFen(STARTING_FEN) as Position];
  const moves: Move[] = [];
  for (const san of sans) {
    const p = positions[positions.length - 1];
    const m = p.parseSan(san);
    if (!m) break;
    moves.push(m);
    positions.push(p.play(m));
  }
  return { positions, moves };
}

/** "1. e4 c5 2. Nf3" style text, starting at ply index `from` ("5… a6 6. Be3"). */
export function lineText(sans: string[], from = 0): string {
  return sans
    .slice(from)
    .map((s, k) => {
      const i = k + from;
      return i % 2 === 0 ? `${i / 2 + 1}. ${s}` : k === 0 ? `${(i + 1) / 2}… ${s}` : s;
    })
    .join(" ");
}

/** Moves of `line` after the longest prefix it shares with `base`. */
export function tailText(line: string[], base: string[]): string {
  let n = 0;
  while (n < base.length && n < line.length && line[n] === base[n]) n++;
  if (n === line.length) n = Math.max(0, n - 1);
  // Long tails keep their last moves, which are what tell the lines apart.
  if (line.length - n > 6) return "… " + lineText(line, line.length - 5);
  return lineText(line, n);
}

export function matches(f: OpeningFamily, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return f.name.toLowerCase().includes(s) || f.ecos.some((e) => e.toLowerCase() === s) || f.lines.some((l) => l.name.toLowerCase().includes(s));
}
