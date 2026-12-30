import { describe, expect, it } from "vitest";
import { COLLECTIONS, LEGENDS, LIBRARY, hasPlayer, libraryPgn, replay } from "../src/library";
import { parsePgn } from "../src/chess/pgn";

describe("built-in library", () => {
  it("has unique ids and valid metadata", () => {
    const ids = new Set(LIBRARY.map((g) => g.id));
    expect(ids.size).toBe(LIBRARY.length);
    const cols = new Set(COLLECTIONS.map((c) => c.id));
    for (const g of LIBRARY) {
      expect(["1-0", "0-1", "1/2-1/2"]).toContain(g.result);
      expect(g.collections.length).toBeGreaterThan(0);
      for (const c of g.collections) expect(cols.has(c)).toBe(true);
      expect(g.source).toMatch(/^https:\/\/(lichess\.org\/masters|en\.wikipedia\.org\/wiki)\//);
      expect(g.description.length).toBeGreaterThan(40);
    }
  });

  it("replays every game legally with Chessfuly's own move generator", () => {
    for (const g of LIBRARY) {
      const positions = replay(g);
      const last = positions[positions.length - 1];
      // A game that ends in mate must be scored for the side that delivered it.
      if (last.isCheckmate()) expect(g.result).toBe(last.turn === "w" ? "0-1" : "1-0");
    }
  });

  it("round-trips through the PGN parser", () => {
    for (const g of LIBRARY) {
      const [parsed] = parsePgn(libraryPgn(g));
      expect(parsed).toBeTruthy();
      const header = Object.fromEntries(parsed.headers);
      expect(header.White).toBe(g.white);
      expect(header.Result).toBe(g.result);
    }
  });

  it("covers every collection and featured player", () => {
    for (const c of COLLECTIONS) expect(LIBRARY.filter((g) => g.collections.includes(c.id)).length).toBeGreaterThanOrEqual(5);
    for (const p of LEGENDS) expect(LIBRARY.some((g) => hasPlayer(g, p))).toBe(true);
  });
});
