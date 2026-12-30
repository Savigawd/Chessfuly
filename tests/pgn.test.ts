import { describe, expect, it } from "vitest";
import { Game } from "../src/chess/game";
import { PgnParser, parsePgn } from "../src/chess/pgn";

const OPERA = `[Event "Paris"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
[ECO "C41"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 {This is a weak move already.} 4. dxe5 Bxf3 5. Qxf3
dxe5 6. Bc4 Nf6 7. Qb3 qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12.
O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0
`;

describe("PGN parsing", () => {
  it("parses headers and reports illegal moves without crashing", () => {
    const [g] = Game.fromPgn(OPERA);
    expect(g.header("White")).toBe("Paul Morphy");
    // "qe7" is lowercase -> not valid SAN, import stops with an error.
    expect(g.importErrors.length).toBe(1);
    expect(g.mainline().length).toBe(13);
  });

  it("parses the full Opera game", () => {
    const [g] = Game.fromPgn(OPERA.replace("qe7", "Qe7"));
    expect(g.importErrors).toEqual([]);
    const line = g.mainline();
    expect(line.length).toBe(33);
    expect(line[line.length - 1].san).toBe("Rd8#");
    expect(g.outcome(line[line.length - 1])?.reason).toBe("Checkmate");
    expect(line[5].comment).toBe("This is a weak move already.");
  });

  it("handles nested variations, NAGs and comment commands", () => {
    const pgn = `[Event "t"]\n\n{Intro} 1. e4!? (1. d4 d5 (1... Nf6 2. c4) 2. c4) 1... e5 $2 {[%eval 0.35,20] [%clk 0:05:00] Good [%cal Ge2e4,Rd7d5] [%csl Yd4]} 2. Nf3 *`;
    const [g] = Game.fromPgn(pgn);
    expect(g.importErrors).toEqual([]);
    expect(g.root.comment).toBe("Intro");
    const e4 = g.root.children[0];
    expect(e4.san).toBe("e4");
    expect(e4.nags).toEqual([5]);
    expect(g.root.children.map((c) => c.san)).toEqual(["e4", "d4"]);
    const d4 = g.root.children[1];
    expect(d4.children.map((c) => c.san)).toEqual(["d5", "Nf6"]);
    expect(d4.children[1].children[0].san).toBe("c4");
    const e5 = e4.children[0];
    expect(e5.nags).toEqual([2]);
    expect(e5.comment).toBe("Good");
    expect(e5.eval).toEqual({ cp: 35, mate: undefined, depth: 20 });
    expect(e5.clock).toBe(300);
    expect(e5.shapes).toEqual([
      { brush: "green", orig: "e2", dest: "e4" },
      { brush: "red", orig: "d7", dest: "d5" },
      { brush: "yellow", orig: "d4", dest: undefined },
    ]);
  });

  it("round-trips through export", () => {
    const pgn = `[Event "t"]\n[Result "*"]\n\n1. e4 (1. d4 d5 (1... Nf6 2. c4) 2. c4) 1... e5 $1 {nice} 2. Nf3 Nc6 *`;
    const [g] = Game.fromPgn(pgn);
    const out = g.toPgn();
    expect(out).toContain("1. e4 (1. d4 d5 (1... Nf6 2. c4) 2. c4) 1... e5 $1 { nice } 2. Nf3 Nc6 *");
    const [g2] = Game.fromPgn(out);
    expect(g2.toPgn()).toBe(out);
  });

  it("splits multi-game files and streams in chunks", () => {
    const two = OPERA.replace("qe7", "Qe7") + "\n" + `[Event "B"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1\n`;
    const all = parsePgn(two);
    expect(all.length).toBe(2);
    const streamed: string[] = [];
    const parser = new PgnParser((g) => streamed.push(g.headers.find(([k]) => k === "Event")![1]));
    for (let i = 0; i < two.length; i += 7) parser.feed(two.slice(i, i + 7));
    parser.finish();
    expect(streamed).toEqual(["Paris", "B"]);
    const g = Game.fromParsed(all[1]);
    expect(g.outcome(g.mainlineEnd())?.result).toBe("0-1");
  });

  it("supports FEN setup games and black to move first", () => {
    const pgn = `[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"]\n\n1... Kd7 2. e4 Kc6 *`;
    const [g] = Game.fromPgn(pgn);
    expect(g.importErrors).toEqual([]);
    expect(g.mainline().map((n) => n.san)).toEqual(["Kd7", "e4", "Kc6"]);
    expect(g.toPgn()).toContain("1... Kd7 2. e4 Kc6 *");
  });

  it("detects threefold repetition", () => {
    const [g] = Game.fromPgn(`1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 *`);
    expect(g.outcome(g.mainlineEnd())?.reason).toBe("Threefold repetition");
  });

  it("parses Chess960 games", () => {
    const pgn = `[Variant "Chess960"]\n[FEN "1r2k2r/8/8/8/8/8/8/R2K2R1 w GBgb - 0 1"]\n\n1. O-O O-O-O *`;
    const [g] = Game.fromPgn(pgn);
    expect(g.importErrors).toEqual([]);
    expect(g.chess960).toBe(true);
    const line = g.mainline();
    expect(line.map((n) => n.uci)).toEqual(["d1g1", "e8b8"]);
    expect(line[1].pos.placementFen()).toBe("2kr3r/8/8/8/8/8/8/R4RK1");
  });
});
