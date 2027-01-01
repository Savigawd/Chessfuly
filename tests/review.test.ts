import { describe, expect, it } from "vitest";
import { Position, STARTING_FEN, isFenError } from "../src/chess/core";
import { Game } from "../src/chess/game";
import { buildTable, identifyOpening, bookDepth } from "../src/chess/openings";
import raw from "../src/data/openings.json";
import {
  classifyLoss,
  forkTargets,
  hangingPieces,
  lineWin,
  materialSwing,
  moveAccuracy,
  reviewGame,
  sideStats,
  winFromCp,
  type PositionEval,
} from "../src/review/classify";
import { parseSquare } from "../src/chess/core";

const table = buildTable(raw as unknown as { n: Record<string, [string, string, number]>; b: string[] });

function pos(fen: string) {
  const p = Position.fromFen(fen);
  if (isFenError(p)) throw new Error(p.error);
  return p;
}

/** Positions and move inputs along a SAN sequence from a FEN. */
function line(fen: string, sans: string[]) {
  const positions = [pos(fen)];
  const moves = sans.map((s, i) => {
    const p = positions[i];
    const m = p.parseSan(s);
    if (!m) throw new Error(`bad san ${s}`);
    positions.push(p.play(m));
    return { nodeId: i + 1, uci: p.toUci(m), san: p.san(m) };
  });
  return { positions, moves };
}

const ev = (...lines: { cp?: number; mate?: number; pv: string[] }[]): PositionEval => ({
  lines: lines.map((l) => ({ ...l, depth: 20 })),
  depth: 20,
});

describe("win percentage and accuracy", () => {
  it("is symmetric around 50%", () => {
    expect(winFromCp(0)).toBeCloseTo(50, 6);
    expect(winFromCp(300) + winFromCp(-300)).toBeCloseTo(100, 6);
    expect(winFromCp(100)).toBeGreaterThan(58);
    expect(winFromCp(100)).toBeLessThan(60);
    expect(lineWin({ mate: 3 })).toBe(100);
    expect(lineWin({ mate: -2 })).toBe(0);
    expect(lineWin({ mate: 0 })).toBe(0);
  });
  it("maps loss to accuracy monotonically", () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(5));
    expect(moveAccuracy(100)).toBe(0);
  });
  it("uses the documented thresholds", () => {
    expect(classifyLoss(1.9)).toBe("excellent");
    expect(classifyLoss(4.9)).toBe("good");
    expect(classifyLoss(9.9)).toBe("inaccuracy");
    expect(classifyLoss(19.9)).toBe("mistake");
    expect(classifyLoss(20.1)).toBe("blunder");
  });
});

describe("board motifs", () => {
  it("measures material won along a line at a quiet point", () => {
    // White wins the e5 knight: Nxe5 and Black cannot recapture.
    const p = pos("r1bqkbnr/pppp1ppp/8/4n3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 1");
    const sw = materialSwing(p, ["f3e5", "d7d6", "e5f3"], "w");
    expect(sw.swing).toBe(3);
  });
  it("waits for exchanges to finish", () => {
    // Bxf7+ Kxf7 Nxe5+: the capture sequence continues through Nxe5, so the
    // result is bishop for two pawns (−1), not the intermediate −2.
    const p = pos("rnbqk1nr/pppp1ppp/8/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1");
    const sw = materialSwing(p, ["c4f7", "e8f7", "f3e5", "d7d6"], "w", 8, 1);
    expect(sw.swing).toBe(-1);
    expect(sw.plies).toBe(3);
    expect(sw.lost).toEqual(["b"]);
  });
  it("finds hanging pieces and forks", () => {
    const p = pos("4k3/8/8/3q4/8/8/3N4/4K3 b - - 0 1");
    expect(hangingPieces(p, "w")).toEqual([]);
    // Knight on c7 forks king e8 and rook a8.
    const f = pos("r3k3/2N5/8/8/8/8/8/4K3 b - - 0 1");
    const t = forkTargets(f, parseSquare("c7"));
    expect(t.sort()).toEqual([parseSquare("a8"), parseSquare("e8")].sort());
    // Undefended queen attacked by a pawn is hanging.
    const h = pos("4k3/8/8/3Q4/4p3/8/8/4K3 b - - 0 1");
    expect(hangingPieces(h, "w")).toEqual([]);
    const h2 = pos("4k3/8/2p5/3Q4/8/8/8/4K3 b - - 0 1");
    expect(hangingPieces(h2, "w")).toEqual([parseSquare("d5")]);
  });
});

describe("openings", () => {
  it("identifies openings by position, including transpositions", () => {
    const { positions } = line(STARTING_FEN, ["e4", "e6", "d4", "d5"]);
    const op = identifyOpening(positions, table)!;
    expect(op.eco).toBe("C00");
    expect(op.name).toMatch(/^French Defense/);
    // Same French position reached by 1.d4 e6 2.e4 d5.
    const t = line(STARTING_FEN, ["d4", "e6", "e4", "d5"]);
    expect(identifyOpening(t.positions, table)?.name).toBe(op.name);
    expect(bookDepth(t.positions, table)).toBeGreaterThanOrEqual(3);
  });
  it("stops the book run at the first unknown position", () => {
    const { positions } = line(STARTING_FEN, ["e4", "e5", "Ke2", "Ke7", "Ke1", "Ke8", "Ke2"]);
    const d = bookDepth(positions, table);
    expect(d).toBeGreaterThanOrEqual(2);
    expect(d).toBeLessThan(7);
  });
});

describe("reviewGame", () => {
  it("labels a mate-allowing move a blunder and explains the mate", () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    const { positions, moves } = line(fen, ["Nf6", "Qxf7#"]);
    const evals = [
      ev({ cp: 20, pv: ["g7g6", "h5f3"] }, { cp: 5, pv: ["d8e7"] }), // Black to move
      ev({ mate: 1, pv: ["h5f7"] }), // White to move: mate in 1
      ev(), // final position: terminal (checkmate)
    ];
    const r = reviewGame(positions, moves, evals, table);
    const m = r.moves[0];
    expect(m.cls).toBe("blunder");
    expect(m.winLoss).toBeGreaterThan(50);
    expect(m.explanation.join(" ")).toContain("Allows mate in 1: 4.Qxf7#");
    expect(m.bestSan).toBe("g6");
    // White's mating move is the engine's move.
    expect(r.moves[1].cls).toBe("best");
    expect(r.critical[0]).toBe(0);
  });

  it("marks the only legal move as forced", () => {
    // Black king in check from a rook with a single escape square.
    const { positions, moves } = line("7k/8/8/8/8/8/6R1/K7 b - - 0 1", ["Kh7"]);
    const evals = [ev({ cp: -800, pv: ["h8h7"] }), ev({ cp: 800, pv: ["g2g3"] })];
    const r = reviewGame(positions, moves, evals, table);
    expect(positions[0].legalMoves().length).toBe(1);
    expect(r.moves[0].cls).toBe("forced");
  });

  it("labels opening theory as book", () => {
    const { positions, moves } = line(STARTING_FEN, ["e4", "e5"]);
    const evals = [ev({ cp: 30, pv: ["e2e4"] }, { cp: 25, pv: ["d2d4"] }), ev({ cp: -30, pv: ["e7e5"] }), ev({ cp: 30, pv: ["g1f3"] })];
    const r = reviewGame(positions, moves, evals, table);
    expect(r.moves.map((m) => m.cls)).toEqual(["book", "book"]);
    expect(r.opening?.eco).toMatch(/^C2/);
  });

  it("finds an exceptional sacrifice", () => {
    // 1.Qg8+! Rxg8 2.Nf7# — the queen sacrifice is the only move that keeps the win.
    const fen = "r6k/6pp/7N/3Q4/8/8/6PP/6K1 w - - 0 1";
    const { positions, moves } = line(fen, ["Qg8+"]);
    const evals = [ev({ mate: 2, pv: ["d5g8", "a8g8", "h6f7"] }, { cp: 150, pv: ["h6f7", "h8g8"] }), ev({ mate: -1, pv: ["a8g8", "h6f7"] })];
    const r = reviewGame(positions, moves, evals, table);
    expect(r.moves[0].cls).toBe("exceptional");
    expect(r.moves[0].explanation[0]).toContain("gives up material");
  });

  it("does not call an only move exceptional when the alternatives still win", () => {
    // 1.Qg8+ mates, but 1.Nf7+ is also clearly winning: strong, not exceptional.
    const fen = "r6k/6pp/7N/3Q4/8/8/6PP/6K1 w - - 0 1";
    const { positions, moves } = line(fen, ["Qg8+"]);
    const evals = [ev({ mate: 2, pv: ["d5g8", "a8g8", "h6f7"] }, { cp: 600, pv: ["h6f7", "h8g8"] }), ev({ mate: -1, pv: ["a8g8", "h6f7"] })];
    expect(reviewGame(positions, moves, evals, table).moves[0].cls).toBe("best");
  });

  it("does not call a quiet move exceptional in an already decided position", () => {
    // A quiet only move, but White is already completely winning.
    const fen = "4k3/8/8/8/8/8/Q7/4K3 w - - 0 1";
    const { positions, moves } = line(fen, ["Qb2"]);
    const evals = [ev({ cp: 900, pv: ["a2b2"] }, { cp: 200, pv: ["a2a6"] }), ev({ cp: -900, pv: ["e8d7"] })];
    expect(reviewGame(positions, moves, evals, table).moves[0].cls).toBe("best");
  });

  it("needs a deep enough search to call a move exceptional", () => {
    const fen = "r6k/6pp/7N/3Q4/8/8/6PP/6K1 w - - 0 1";
    const { positions, moves } = line(fen, ["Qg8+"]);
    const shallow = { ...ev({ mate: 2, pv: ["d5g8", "a8g8", "h6f7"] }, { cp: 150, pv: ["h6f7", "h8g8"] }), depth: 9 };
    expect(reviewGame(positions, moves, [shallow, ev({ mate: -1, pv: ["a8g8", "h6f7"] })], table).moves[0].cls).toBe("best");
    // The search after the move counts too.
    const shallowAfter = { ...ev({ mate: -1, pv: ["a8g8", "h6f7"] }), depth: 9 };
    const deep = ev({ mate: 2, pv: ["d5g8", "a8g8", "h6f7"] }, { cp: 150, pv: ["h6f7", "h8g8"] });
    expect(reviewGame(positions, moves, [deep, shallowAfter], table).moves[0].cls).toBe("best");
  });

  it("does not call a plain recapture exceptional", () => {
    // 1.Bxc6 dxc6 — the recapture is forced in practice but obvious.
    const fen = "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1";
    const { positions, moves } = line(fen, ["Bxc6", "dxc6"]);
    const evals = [
      ev({ cp: 10, pv: ["b5c6", "d7c6"] }, { cp: 5, pv: ["e1g1"] }),
      ev({ cp: 0, pv: ["d7c6"] }, { cp: -350, pv: ["g8f6"] }),
      ev({ cp: 0, pv: ["e1g1"] }),
    ];
    const r = reviewGame(positions, moves, evals, table);
    expect(r.moves[1].cls).toBe("best");
  });

  it("explains a lost piece and flags borderline losses", () => {
    // White's 1.Qd3?? hangs the queen to ...Bb5 is too contrived; use a simple hanging knight.
    const fen = "4k3/8/8/3p4/8/2N5/8/4K3 w - - 0 1";
    const { positions, moves } = line(fen, ["Nb5"]);
    const evals = [ev({ cp: 250, pv: ["c3d5"] }, { cp: 150, pv: ["e1e2"] }), ev({ cp: 150, pv: ["e8d7"] })];
    const r = reviewGame(positions, moves, evals, table);
    const m = r.moves[0];
    expect(m.cls).not.toBe("best");
    expect(m.explanation.join(" ")).toContain("Stronger was Nxd5");
  });

  it("computes side statistics", () => {
    const st = sideStats(
      [
        { color: "w", cls: "best", accuracy: 100, cpLoss: 0 },
        { color: "w", cls: "blunder", accuracy: 10, cpLoss: 400 },
        { color: "w", cls: "forced", accuracy: 100, cpLoss: 0 },
        { color: "b", cls: "good", accuracy: 80, cpLoss: 20 },
      ] as never,
      "w",
    );
    expect(st.moves).toBe(3);
    expect(st.counts.blunder).toBe(1);
    expect(st.acpl).toBe(200);
    // mean 55, harmonic 2/(1/100 + 1/10) ≈ 18.2 → ≈ 36.6
    expect(st.accuracy).toBeCloseTo((55 + 2 / (1 / 100 + 1 / 10)) / 2, 5);
  });

  it("reviews a real game structure end to end", () => {
    const g = Game.fromPgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *")[0];
    const nodes = g.mainline();
    const positions = [g.root.pos, ...nodes.map((n) => n.pos)];
    const moves = nodes.map((n) => ({ nodeId: n.id, uci: n.uci, san: n.san }));
    const evals = positions.map((p) => ev({ cp: p.turn === "w" ? 30 : -30, pv: [p.legalMoves()[0] ? p.toUci(p.legalMoves()[0]) : ""] }));
    const r = reviewGame(positions, moves, evals, table);
    expect(r.moves).toHaveLength(6);
    expect(r.opening?.name).toMatch(/Ruy Lopez/);
    expect(r.moves.every((m) => m.cls === "book")).toBe(true);
  });
});

describe("mates and missed chances", () => {
  it("labels a much slower mate as excellent, not best", () => {
    // White: Kg6, Qa2, Black Kh8. Qa8# is mate in 1; a quiet queen move that still mates in 4 is slower.
    const { positions, moves } = line("7k/8/6K1/8/8/8/Q7/8 w - - 0 1", ["Qb1"]);
    const evals = [
      ev({ mate: 1, pv: ["a2a8"] }, { mate: 4, pv: ["a2b1"] }),
      ev({ mate: -3, pv: ["h8g8"] }),
    ];
    const r = reviewGame(positions, moves, evals, null);
    expect(r.moves[0].cls).toBe("excellent");
    expect(r.moves[0].explanation.join(" ")).toMatch(/mate, but in 4 instead of 1/);
  });

  it("keeps a slightly slower mate as best", () => {
    const { positions, moves } = line("7k/8/6K1/8/8/8/Q7/8 w - - 0 1", ["Qb1"]);
    const evals = [ev({ mate: 1, pv: ["a2a8"] }, { mate: 2, pv: ["a2b1"] }), ev({ mate: -1, pv: ["h8g8"] })];
    expect(reviewGame(positions, moves, evals, null).moves[0].cls).toBe("best");
  });

  it("flags a move that fails to punish the opponent's error", () => {
    // 1.e4 e5 2.Qh5 Ke7?? (gives White a big chance) 3.Qh4 (misses Qxe5#).
    const { positions, moves } = line(STARTING_FEN, ["e4", "e5", "Qh5", "Ke7", "Qh4"]);
    const evals = [
      ev({ cp: 30, pv: ["e2e4"] }),
      ev({ cp: -30, pv: ["e7e5"] }),
      ev({ cp: 30, pv: ["d1h5"] }),
      ev({ cp: 0, pv: ["b8c6"] }, { cp: -2000, pv: ["e8e7"] }),
      ev({ mate: 1, pv: ["h5e5"] }, { cp: 50, pv: ["h5h4"] }),
      ev({ cp: -50, pv: ["g8f6"] }),
    ];
    const r = reviewGame(positions, moves, evals, null);
    expect(r.moves[3].cls).toBe("blunder");
    expect(r.moves[4].missed).toBe(true);
    expect(r.moves[4].explanation.join(" ")).toMatch(/Missed the chance to punish Ke7/);
    expect(r.moves[2].missed).toBe(false);
  });
});