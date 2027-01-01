import { describe, expect, it } from "vitest";
import { Game } from "../src/chess/game";
import { formatMoveTime, moveSeconds, parseTimeControl } from "../src/chess/clock";

const PGN = `[TimeControl "180+2"]

1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] } 2. Nf3 { [%clk 0:02:55] } 2... Nc6 { [%clk 0:02:41.5] } 3. Bb5 { [%emt 0:00:12] } *`;

describe("move times", () => {
  it("parses time controls", () => {
    expect(parseTimeControl("180+2")).toEqual({ base: 180, inc: 2 });
    expect(parseTimeControl("600")).toEqual({ base: 600, inc: 0 });
    expect(parseTimeControl("40/7200:3600")).toEqual({ base: 7200, inc: 0 });
    expect(parseTimeControl("-")).toBeNull();
  });

  it("derives time spent from clocks, increments and emt", () => {
    const [g] = Game.fromPgn(PGN);
    const tc = parseTimeControl(g.header("TimeControl"));
    const [e4, e5, nf3, nc6, bb5] = g.mainline();
    expect(moveSeconds(e4, tc)).toBe(2); // 180 - 180 + 2
    expect(moveSeconds(e5, tc)).toBe(2);
    expect(moveSeconds(nf3, tc)).toBe(7); // 180 - 175 + 2
    expect(moveSeconds(nc6, tc)).toBeCloseTo(20.5);
    expect(moveSeconds(bb5, tc)).toBe(12);
  });

  it("has no time without clock data", () => {
    const [g] = Game.fromPgn("1. e4 e5 *");
    expect(moveSeconds(g.mainline()[0], null)).toBeUndefined();
  });

  it("formats times", () => {
    expect(formatMoveTime(2)).toBe("2s");
    expect(formatMoveTime(3.25)).toBe("3.3s");
    expect(formatMoveTime(42)).toBe("42s");
    expect(formatMoveTime(125)).toBe("2:05");
  });
});
