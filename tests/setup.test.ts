import { describe, expect, it } from "vitest";
import { STARTING_FEN, parseSquare as sq } from "../src/chess/core";
import { applyClick, castlingAvailable, emptyBoard, epCandidates, movePiece, parsePlacement, placement, setupFen, validateSetup, type SetupState } from "../src/chess/setup";

const state = (fen: string, extra: Partial<SetupState> = {}): SetupState => {
  const [, turn = "w", castling = "-", ep = "-"] = fen.split(" ");
  return { cells: parsePlacement(fen), turn: turn as "w" | "b", castling: castling === "-" ? "" : castling, ep: ep === "-" ? "" : ep, halfmove: 0, fullmove: 1, chess960: false, ...extra };
};

describe("position editor: clicks", () => {
  it("left-click places the selected piece and colour", () => {
    const c = applyClick(emptyBoard(), sq("e4"), { color: "w", role: "n" }, "left");
    expect(c[sq("e4")]).toEqual({ color: "w", role: "n" });
  });

  it("right-click places the same piece in the opposite colour", () => {
    const c = applyClick(emptyBoard(), sq("d5"), { color: "w", role: "q" }, "right");
    expect(c[sq("d5")]).toEqual({ color: "b", role: "q" });
    const c2 = applyClick(emptyBoard(), sq("d5"), { color: "b", role: "p" }, "right");
    expect(c2[sq("d5")]).toEqual({ color: "w", role: "p" });
  });

  it("replaces a different piece and removes an identical one", () => {
    let c = applyClick(emptyBoard(), sq("a1"), { color: "w", role: "r" }, "left");
    c = applyClick(c, sq("a1"), { color: "w", role: "b" }, "left");
    expect(c[sq("a1")]).toEqual({ color: "w", role: "b" });
    c = applyClick(c, sq("a1"), { color: "w", role: "b" }, "left");
    expect(c[sq("a1")]).toBeNull();
  });

  it("painting never toggles a piece off", () => {
    let c = applyClick(emptyBoard(), sq("b2"), { color: "w", role: "p" }, "left");
    c = applyClick(c, sq("b2"), { color: "w", role: "p" }, "left", true);
    expect(c[sq("b2")]).toEqual({ color: "w", role: "p" });
  });

  it("placing a king moves that side's existing king", () => {
    let c = applyClick(emptyBoard(), sq("e1"), { color: "w", role: "k" }, "left");
    c = applyClick(c, sq("g1"), { color: "w", role: "k" }, "left");
    expect(c[sq("e1")]).toBeNull();
    expect(c[sq("g1")]).toEqual({ color: "w", role: "k" });
    c = applyClick(c, sq("e8"), { color: "w", role: "k" }, "right");
    expect(c[sq("g1")]).toEqual({ color: "w", role: "k" });
    expect(c[sq("e8")]).toEqual({ color: "b", role: "k" });
  });

  it("eraser removes with either button", () => {
    const start = parsePlacement(STARTING_FEN);
    expect(applyClick(start, sq("e2"), "erase", "left")[sq("e2")]).toBeNull();
    expect(applyClick(start, sq("e7"), "erase", "right")[sq("e7")]).toBeNull();
  });

  it("moves pieces, replacing the target, and deletes when dropped off the board", () => {
    const start = parsePlacement(STARTING_FEN);
    const moved = movePiece(start, sq("g1"), sq("f3"));
    expect(moved[sq("g1")]).toBeNull();
    expect(moved[sq("f3")]).toEqual({ color: "w", role: "n" });
    const captured = movePiece(start, sq("d1"), sq("d7"));
    expect(captured[sq("d7")]).toEqual({ color: "w", role: "q" });
    expect(movePiece(start, sq("a8"), null)[sq("a8")]).toBeNull();
  });
});

describe("position editor: FEN and validation", () => {
  it("round-trips placement", () => {
    expect(placement(parsePlacement(STARTING_FEN))).toBe("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR");
  });

  it("produces the starting FEN", () => {
    const r = validateSetup(state(STARTING_FEN));
    expect(r.errors).toEqual([]);
    expect(r.fen).toBe(STARTING_FEN);
  });

  it("drops castling rights the board does not allow and says so", () => {
    const s = state("r3k2r/8/8/8/8/8/8/4K3 w KQkq - 0 1");
    expect(castlingAvailable(s.cells)).toEqual({ K: false, Q: false, k: true, q: true });
    expect(setupFen(s)).toBe("r3k2r/8/8/8/8/8/8/4K3 w kq - 0 1");
    const r = validateSetup(s);
    expect(r.fen).toBe("r3k2r/8/8/8/8/8/8/4K3 w kq - 0 1");
    expect(r.notes.join(" ")).toMatch(/Castling KQ removed/);
  });

  it("offers only plausible en passant squares", () => {
    const cells = parsePlacement("4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1");
    expect(epCandidates(cells, "w")).toEqual(["d6"]);
    expect(epCandidates(cells, "b")).toEqual([]);
    const r = validateSetup(state("4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1", { ep: "d6" }));
    expect(r.fen).toBe("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  });

  it("rejects missing kings, too many pawns and impossible promotions", () => {
    expect(validateSetup(state("8/8/8/8/8/8/8/4K3 w - - 0 1")).errors.join(" ")).toMatch(/Black needs a king/);
    expect(validateSetup(state("4k3/8/8/8/8/8/PPPPPPPP/P3K3 w - - 0 1")).errors.join(" ")).toMatch(/9 pawns/);
    expect(validateSetup(state("4k3/8/8/8/8/8/PPPPPPPP/QQ2K3 w - - 0 1")).errors.join(" ")).toMatch(/promoted pieces/);
    expect(validateSetup(state("4k3/8/8/8/8/8/8/P3K3 w - - 0 1")).errors.join(" ")).toMatch(/first or last rank/);
  });

  it("rejects a position where the side not to move is in check", () => {
    const r = validateSetup(state("4k3/8/8/8/8/8/8/R3K3 w - - 0 1"));
    expect(r.errors).toEqual([]);
    const bad = validateSetup(state("4k3/4R3/8/8/8/8/8/4K3 w - - 0 1"));
    expect(bad.errors.join(" ")).toMatch(/not to move is in check/);
  });

  it("notes checkmate and stalemate", () => {
    expect(validateSetup(state("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1")).notes.join(" ")).toMatch(/checkmated/);
    expect(validateSetup(state("7k/8/6QK/8/8/8/8/8 b - - 0 1")).notes.join(" ")).toMatch(/Stalemate/);
  });
});
