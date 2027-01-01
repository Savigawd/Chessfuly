import { describe, expect, it } from "vitest";
import { Position, STARTING_FEN, isFenError } from "../src/chess/core";
import { hashKey, positionHash } from "../src/chess/poshash";
import { INDEX_PLIES, applySource, prepareChunk, prepareGame, prepareGames, splitGames } from "../src/db/prepare";

const G1 = `[Event "One"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 e5 2. Nf3 {a comment
[%clk 0:01:00] continues on a line starting with a bracket} Nc6 3. Bb5 1-0
`;
const G2 = `[Event "Two"]
[White "Carol"]
[Black "Dan"]
[Result "0-1"]

1. d4 d5 2. c4 (2. Nf3 Nf6) 2... e6 0-1
`;

function start() {
  const p = Position.fromFen(STARTING_FEN);
  if (isFenError(p)) throw new Error(p.error);
  return p;
}

describe("splitGames", () => {
  it("splits on tag lines after movetext, not inside comments", () => {
    const { games, rest } = splitGames(G1 + "\n" + G2, true);
    expect(games).toHaveLength(2);
    expect(rest).toBe("");
    expect(games[0]).toContain("Bb5");
    expect(games[1]).toContain('[Event "Two"]');
  });

  it("keeps an unfinished game as the rest until the final chunk", () => {
    const text = G1 + "\n" + G2;
    const cut = text.indexOf("2. c4");
    const a = splitGames(text.slice(0, cut), false);
    expect(a.games).toHaveLength(1);
    const b = splitGames(a.rest + text.slice(cut), true);
    expect(b.games).toHaveLength(1);
    expect(prepareGame(b.games[0])!.moves).toBe("d2d4 d7d5 c2c4 e7e6");
  });
});

describe("prepareGame", () => {
  it("validates moves and returns UCI, ply count and the raw PGN", () => {
    const r = prepareGame(G1)!;
    expect(r.moves).toBe("e2e4 e7e5 g1f3 b8c6 f1b5");
    expect(r.plyCount).toBe(5);
    expect(r.headers.White).toBe("Alice");
    expect(r.pgn).toContain("{a comment");
    expect(r.positions).toHaveLength(6);
    expect(r.positions[0]).toBe(positionHash(start()));
  });

  it("main line only for the index; variations stay in the PGN", () => {
    const r = prepareGame(G2)!;
    expect(r.moves).not.toContain("g1f3");
    expect(r.pgn).toContain("(2. Nf3 Nf6)");
  });

  it("rejects illegal moves with the move number", () => {
    expect(() => prepareGame('[White "X"]\n\n1. e4 e5 2. Ke3 Nc6 *')).toThrow(/"Ke3" at move 2\./);
    expect(() => prepareGame('[White "X"]\n\n1. e4 e5 2. Nf3 Rh6 *')).toThrow(/"Rh6" at move 2…/);
  });

  it("supports FEN start positions and Chess960", () => {
    const r = prepareGame('[FEN "8/8/8/4k3/8/8/4P3/4K3 w - - 0 1"]\n[SetUp "1"]\n\n1. e4+ Kxe4 *')!;
    expect(r.moves).toBe("e2e4 e5e4");
    const c = prepareGame('[Variant "Chess960"]\n[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O-O *')!;
    // Chess960 castling is written king-takes-rook in UCI.
    expect(c.moves.split(" ").at(-1)).toBe("e1h1");
  });

  it("splits consecutive games without tag pairs", () => {
    const rs = prepareGames("1. e4 e5 1-0\n\n1. d4 d5 0-1\n");
    expect(rs.map((r) => r.moves)).toEqual(["e2e4 e7e5", "d2d4 d7d5"]);
  });

  it("indexes at most INDEX_PLIES + 1 positions", () => {
    // Knights shuffling: 1. Nf3 Nf6 2. Ng1 Ng8 ... long but legal.
    const moves: string[] = [];
    for (let i = 1; i <= 40; i++) moves.push(`${i}. ${i % 2 ? "Nf3 Nf6" : "Ng1 Ng8"}`);
    const r = prepareGame(`[White "X"]\n\n${moves.join(" ")} *`)!;
    expect(r.plyCount).toBe(80);
    expect(r.positions).toHaveLength(INDEX_PLIES + 1);
  });
});

describe("position hashes", () => {
  it("transpositions hash equal, move counters ignored, side to move matters", () => {
    const a = prepareGame("1. Nf3 Nf6 2. d4 *")!;
    const b = prepareGame("1. d4 Nf6 2. Nf3 *")!;
    expect(a.positions[3]).toBe(b.positions[3]);
    expect(a.positions[2]).not.toBe(b.positions[2]);
    expect(Number.isSafeInteger(a.positions[3])).toBe(true);
  });

  it("matches Position.key(): same key ⇔ same hash over 150k random positions", () => {
    let seed = 99;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const byKey = new Map<string, number>();
    const byHash = new Map<number, string>();
    for (let g = 0; g < 1500; g++) {
      let pos = start();
      for (let ply = 0; ply < 100; ply++) {
        const key = pos.key();
        const h = positionHash(pos);
        if (byKey.has(key)) expect(byKey.get(key)).toBe(h);
        else byKey.set(key, h);
        if (byHash.has(h)) expect(byHash.get(h)).toBe(key);
        else byHash.set(h, key);
        const legal = pos.legalMoves();
        if (!legal.length) break;
        pos = pos.play(legal[Math.floor(rnd() * legal.length)]);
      }
    }
    expect(byKey.size).toBeGreaterThan(100_000);
    // En passant only counts when the capture is legal.
    const a = Position.fromFen("4k3/8/8/8/4P3/8/8/4K3 b - e3 0 1");
    const b = Position.fromFen("4k3/8/8/8/4P3/8/8/4K3 b - - 0 1");
    if (isFenError(a) || isFenError(b)) throw new Error("fen");
    expect(positionHash(a)).toBe(positionHash(b));
  }, 30_000); // CPU-heavy sweep: room for a busy machine

  it("is well distributed (no collisions on 200k distinct keys)", () => {
    const seen = new Set<number>();
    for (let i = 0; i < 200_000; i++) seen.add(hashKey(`k${i} w KQkq -`));
    expect(seen.size).toBe(200_000);
  });
});

describe("parseSan fast path", () => {
  it("agrees with the full legal-move generator on every move of 400 random positions", () => {
    let seed = 777;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    let checked = 0;
    for (let g = 0; g < 40; g++) {
      let pos = start();
      for (let ply = 0; ply < 120; ply++) {
        const legal = pos.legalMoves();
        if (!legal.length) break;
        if (ply % 12 === 0) {
          for (const m of legal) {
            // Fresh copy without the cached move list, so the fast path is used.
            const fresh = Position.fromFen(pos.fen(), { chess960: false });
            if (isFenError(fresh)) throw new Error(fresh.error);
            const parsed = fresh.parseSan(pos.san(m));
            expect(parsed && fresh.toUci(parsed)).toBe(pos.toUci(m));
            checked++;
          }
        }
        pos = pos.play(legal[Math.floor(rnd() * legal.length)]);
      }
    }
    // Illegal SAN is rejected by both paths.
    const p = start();
    expect(p.parseSan("Ke2")).toBeNull();
    expect(p.parseSan("e5")).toBeNull();
    expect(p.parseSan("Nd2")).toBeNull();
    expect(checked).toBeGreaterThan(5000);
  });

  it("handles en passant, promotions and pins", () => {
    const ep = Position.fromFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2");
    if (isFenError(ep)) throw new Error(ep.error);
    expect(ep.toUci(ep.parseSan("exd6")!)).toBe("e5d6");
    const pr = Position.fromFen("8/4P1k1/8/8/8/8/8/4K3 w - - 0 1");
    if (isFenError(pr)) throw new Error(pr.error);
    expect(pr.toUci(pr.parseSan("e8=N")!)).toBe("e7e8n");
    expect(pr.toUci(pr.parseSan("e8")!)).toBe("e7e8q");
    // Knight on d2 pinned by the bishop: Nf3 is illegal, so "Nf3" means the g1 knight.
    const pin = Position.fromFen("4k3/8/8/b7/8/8/3N4/4K1N1 w - - 0 1");
    if (isFenError(pin)) throw new Error(pin.error);
    expect(pin.toUci(pin.parseSan("Nf3")!)).toBe("g1f3");
  });
});

describe("prepareChunk throughput (measured)", () => {
  it("parses generated games and reports games per second", () => {
    // Deterministic pseudo-random legal games, 80 plies max.
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const texts: string[] = [];
    for (let g = 0; g < 2000; g++) {
      let pos = start();
      const sans: string[] = [];
      for (let ply = 0; ply < 80; ply++) {
        const legal = pos.legalMoves();
        if (!legal.length) break;
        const m = legal[Math.floor(rnd() * legal.length)];
        sans.push((ply % 2 ? "" : `${ply / 2 + 1}. `) + pos.san(m));
        pos = pos.play(m);
      }
      texts.push(`[Event "Gen"]\n[White "W${g}"]\n[Black "B${g}"]\n[Result "*"]\n\n${sans.join(" ")} *\n`);
    }
    const text = texts.join("\n");
    const t0 = performance.now();
    const r = prepareChunk(text, true, 1);
    const ms = performance.now() - t0;
    expect(r.errors).toEqual([]);
    expect(r.records).toHaveLength(2000);
    const perSec = Math.round((2000 / ms) * 1000);
    console.log(`prepareChunk: 2000 games (${(text.length / 1e6).toFixed(2)} MB) in ${ms.toFixed(0)} ms = ${perSec} games/s`);
    // This test reports a measurement rather than enforcing a speed, so it gets a generous
    // timeout: generating the 2000 games alone can exceed 5 s on a busy machine.
  }, 60_000);
});

describe("online sources", () => {
  const game = (result: string, extra = "") => prepareGame(`[Event "x"]\n[Result "${result}"]\n${extra}\n1. e4 e5 ${result}`)!;

  it("keys Lichess games by their URL", () => {
    const r = game("1-0", '[Site "https://lichess.org/AbCd1234"]');
    applySource(r, "lichess");
    expect(r.source).toBe("lichess");
    expect(r.sourceId).toBe("https://lichess.org/AbCd1234");
  });

  it("keys Chess.com games by their Link header", () => {
    const r = game("0-1", '[Site "Chess.com"]\n[Link "https://www.chess.com/game/live/123456"]');
    applySource(r, "chesscom");
    expect(r.sourceId).toBe("https://www.chess.com/game/live/123456");
  });

  it("refuses games still in progress from online sources", () => {
    expect(() => applySource(game("*", '[Site "https://lichess.org/AbCd1234"]'), "lichess")).toThrow(/in progress/);
  });

  it("keeps unfinished games from PGN files", () => {
    const r = game("*");
    applySource(r, "pgn");
    expect(r.source).toBe("pgn");
    expect(r.sourceId).toBeUndefined();
  });

  it("ignores Site values that are not game URLs", () => {
    const r = game("1/2-1/2", '[Site "Wijk aan Zee"]');
    applySource(r, "lichess");
    expect(r.sourceId).toBeUndefined();
  });
});
