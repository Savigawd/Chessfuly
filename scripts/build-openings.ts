/**
 * Builds src/data/openings.json from the lichess-org/chess-openings TSV files
 * (public domain / CC0: https://github.com/lichess-org/chess-openings).
 *
 *   node scripts/build-openings.ts <dir-with-a..e.tsv>
 *
 * Output: { n: { "<position key>": ["ECO", "Name", plies] }, b: ["<key>", ...] }
 * where n holds named positions and b the other positions on those lines, plus
 * src/data/opening-lines.json: [["ECO", "Name", "e4 c5 Nf3 ..."], ...] for the
 * Openings view (every named line with its moves, in data-set order). Keys
 * are Position.key() (placement, side to move, castling, legal en passant), so
 * transpositions are recognised.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Position, STARTING_FEN } from "../src/chess/core.ts";

const dir = process.argv[2];
if (!dir) throw new Error("usage: node scripts/build-openings.ts <tsv-dir>");

const out: Record<string, [string, string, number]> = {};
const named: [string, string, string][] = [];
const along = new Set<string>();
let lines = 0;
let dupes = 0;
for (const f of ["a", "b", "c", "d", "e"]) {
  const rows = readFileSync(join(dir, `${f}.tsv`), "utf8").split(/\r?\n/).slice(1);
  for (const row of rows) {
    if (!row.trim()) continue;
    const [eco, name, pgn] = row.split("\t");
    let pos = Position.fromFen(STARTING_FEN);
    let plies = 0;
    const sans: string[] = [];
    for (const tok of pgn.split(/\s+/)) {
      if (!tok || /^\d+\.+$/.test(tok)) continue;
      sans.push(tok);
      const m = pos.parseSan(tok);
      if (!m) throw new Error(`bad move ${tok} in ${eco} ${name}: ${pgn}`);
      pos = pos.play(m);
      plies++;
      along.add(pos.key());
    }
    named.push([eco, name, sans.join(" ")]);
    const key = pos.key();
    if (out[key]) dupes++;
    else out[key] = [eco, name, plies];
    lines++;
  }
}
// Unnamed positions that lie on a named line still count as book moves.
const book = [...along].filter((k) => !out[k]);
mkdirSync("src/data", { recursive: true });
writeFileSync("src/data/openings.json", JSON.stringify({ n: out, b: book }));
writeFileSync("src/data/opening-lines.json", JSON.stringify(named));
console.log(`${lines} lines, ${Object.keys(out).length} named positions, ${book.length} further book positions, ${dupes} transpositions`);
