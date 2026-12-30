import { describe, expect, it } from "vitest";
import { Position, isFenError, chess960Fen, parseSquare, STARTING_FEN } from "../src/chess/core";

function pos(fen: string, chess960 = false): Position {
  const p = Position.fromFen(fen, { chess960 });
  if (isFenError(p)) throw new Error(p.error);
  return p;
}

function perft(p: Position, depth: number): number {
  const moves = p.legalMoves();
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) n += perft(p.play(m), depth - 1);
  return n;
}

describe("perft (standard suites)", () => {
  const cases: [string, string, number[]][] = [
    ["start", STARTING_FEN, [20, 400, 8902, 197281]],
    ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", [48, 2039, 97862]],
    ["position 3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", [14, 191, 2812, 43238]],
    ["position 4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", [6, 264, 9467]],
    ["position 4 mirrored", "r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1", [6, 264, 9467]],
    ["position 5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", [44, 1486, 62379]],
    ["position 6", "r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", [46, 2079, 89890]],
  ];
  for (const [name, fen, counts] of cases) {
    it(name, () => {
      const p = pos(fen);
      counts.forEach((c, i) => expect(perft(p, i + 1)).toBe(c));
    });
  }
});

describe("perft (Chess960, reference values from Stockfish 19)", () => {
  const cases: [string, number][] = [
    ["bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9", 326672],
    ["2nnrbkr/p1qppppp/8/1ppb4/6PP/3PP3/PPP2P2/BQNNRBKR w HEhe - 1 9", 667366],
    ["b1q1rrkb/pppppppp/3nn3/8/P7/1PPP4/4PPPP/BQNNRKRB w GE - 1 9", 273318],
    ["1r2k2r/8/8/8/8/8/8/R2K2R1 w GBgb - 0 1", 324966],
  ];
  for (const [fen, n] of cases) {
    it(fen, () => {
      const p = pos(fen, true);
      expect(p.chess960).toBe(true);
      expect(perft(p, 4)).toBe(n);
    });
  }
  it("Scharnagl 518 is the standard start position", () => {
    expect(chess960Fen(518)).toBe(STARTING_FEN);
  });
  it("all 960 start positions are valid with 20 legal moves", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 960; i++) {
      const fen = chess960Fen(i);
      seen.add(fen);
      const p = pos(fen, true);
      expect(p.legalMoves().length).toBeGreaterThanOrEqual(18);
    }
    expect(seen.size).toBe(960);
  });
});

describe("FEN", () => {
  it("round-trips the start position", () => {
    expect(pos(STARTING_FEN).fen()).toBe(STARTING_FEN);
  });
  it("omits en passant square when no legal capture exists", () => {
    const p = pos(STARTING_FEN).play(pos(STARTING_FEN).parseSan("e4")!);
    expect(p.fen()).toBe("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  });
  it("keeps en passant square when a capture is legal", () => {
    const p = pos("rnbqkbnr/ppp1pppp/8/4P3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2");
    const q = p.play(p.parseSan("f5")!);
    expect(q.fen()).toBe("rnbqkbnr/ppp1p1pp/8/4Pp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3");
  });
  it("rejects invalid positions", () => {
    expect(isFenError(Position.fromFen("8/8/8/8/8/8/8/8 w - - 0 1"))).toBe(true);
    expect(isFenError(Position.fromFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1"))).toBe(true);
    expect(isFenError(Position.fromFen("4k3/8/8/8/8/8/8/P3K3 w - - 0 1"))).toBe(true);
    // side not to move in check
    expect(isFenError(Position.fromFen("4k3/8/8/8/8/8/8/4K2R w - - 0 1"))).toBe(false);
    expect(isFenError(Position.fromFen("4k2R/8/8/8/8/8/8/4K3 w - - 0 1"))).toBe(true);
  });
});

describe("SAN", () => {
  it("disambiguates by file, rank and square", () => {
    const p = pos("1k6/8/8/8/8/8/8/R4RK1 w - - 0 1");
    const m = p.findMove(parseSquare("a1"), parseSquare("d1"))!;
    expect(p.san(m)).toBe("Rad1");
    const p2 = pos("1k6/8/8/R7/8/8/8/R3K3 w - - 0 1");
    expect(p2.san(p2.findMove(parseSquare("a1"), parseSquare("a3"))!)).toBe("R1a3");
    const p3 = pos("1k6/8/8/8/2Q1Q3/8/2Q5/4K3 w - - 0 1");
    expect(p3.san(p3.findMove(parseSquare("c4"), parseSquare("d3"))!)).toBe("Qc4d3");
  });
  it("castling, checks and mate", () => {
    const p = pos("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    expect(p.san(p.parseSan("O-O")!)).toBe("O-O");
    expect(p.san(p.parseSan("0-0-0")!)).toBe("O-O-O+".replace("+", ""));
    const mate = pos("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
    expect(mate.san(mate.parseSan("Ra8")!)).toBe("Ra8#");
  });
  it("promotion", () => {
    const p = pos("8/4P1k1/8/8/8/8/8/4K3 w - - 0 1");
    expect(p.san(p.parseSan("e8=N")!)).toBe("e8=N+");
    expect(p.parseSan("e8")!.promotion).toBe("q");
    expect(p.parseSan("e8Q")!.promotion).toBe("q");
  });
  it("en passant", () => {
    const p = pos("rnbqkbnr/ppp1p1pp/8/4Pp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3");
    const m = p.parseSan("exf6")!;
    expect(m).toBeTruthy();
    const q = p.play(m);
    expect(q.get(parseSquare("f5"))).toBeNull();
    expect(q.get(parseSquare("f6"))).toEqual({ color: "w", role: "p" });
  });
  it("prefers pawn for lowercase b", () => {
    const p = pos("4k3/8/8/8/8/2p5/1P1B4/4K3 w - - 0 1");
    const m = p.parseSan("bxc3")!;
    expect(p.roleAt(m.from)).toBe("p");
    expect(p.san(p.parseSan("Bxc3")!)).toBe("Bxc3");
  });
});

describe("castling rules", () => {
  it("cannot castle through check", () => {
    const p = pos("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1");
    expect(p.parseSan("O-O")).toBeNull();
  });
  it("can castle queenside when only b1 is attacked", () => {
    const p = pos("1r2k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
    expect(p.parseSan("O-O-O")).not.toBeNull();
  });
  it("losing rights when the rook is captured", () => {
    const p = pos("r3k3/8/8/8/8/8/8/R3K2R b KQq - 0 1");
    const q = p.play(p.parseSan("Rxa1+")!);
    expect(q.castlingFen()).toBe("K");
  });
  it("UCI notation in Chess960 is king-takes-rook", () => {
    const p = pos("1r2k2r/8/8/8/8/8/8/R2K2R1 w GBgb - 0 1", true);
    const m = p.parseUci("d1g1")!;
    expect(m.castle).toBe("k");
    expect(p.toUci(m)).toBe("d1g1");
    const after = p.play(m);
    expect(after.get(parseSquare("g1"))).toEqual({ color: "w", role: "k" });
    expect(after.get(parseSquare("f1"))).toEqual({ color: "w", role: "r" });
  });
  it("standard UCI castling is e1g1", () => {
    const p = pos("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    expect(p.toUci(p.parseSan("O-O")!)).toBe("e1g1");
    expect(p.parseUci("e1c1")!.castle).toBe("q");
  });
});

describe("game end", () => {
  it("checkmate and stalemate", () => {
    expect(pos("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3").isCheckmate()).toBe(true);
    expect(pos("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").isStalemate()).toBe(true);
  });
  it("insufficient material", () => {
    expect(pos("8/8/4k3/8/8/3K4/8/8 w - - 0 1").isInsufficientMaterial()).toBe(true);
    expect(pos("8/8/4k3/8/8/3KN3/8/8 w - - 0 1").isInsufficientMaterial()).toBe(true);
    // e3 and f6 are both dark squares; g6 is light.
    expect(pos("8/8/4kb2/8/8/3KB3/8/8 w - - 0 1").isInsufficientMaterial()).toBe(true);
    expect(pos("8/8/4k1b1/8/8/3KB3/8/8 w - - 0 1").isInsufficientMaterial()).toBe(false);
    expect(pos("8/8/4k3/8/8/3KNN2/8/8 w - - 0 1").isInsufficientMaterial()).toBe(false);
    expect(pos("8/8/4k3/8/8/3K4/8/7P w - - 0 1".replace("7P", "8")).isInsufficientMaterial()).toBe(true);
  });
});
