import { beforeAll, describe, expect, it } from "vitest";
import { Game } from "../src/chess/game";
import { loadOpenings } from "../src/chess/openings";
import { liveClass } from "../src/review/live";

describe("live classification", () => {
  beforeAll(async () => {
    await loadOpenings();
  });

  it("labels opening theory as book without engine data", () => {
    const [g] = Game.fromPgn("1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Qd3 Qa5+ 7. Kd1 *");
    const line = g.mainline();
    expect(liveClass(line[0])?.cls).toBe("book"); // 1. e4
    expect(liveClass(line[9])?.cls).toBe("book"); // 5... a6, the Najdorf
    // 7. Kd1 leaves theory; with no engine lines there is no label yet.
    expect(liveClass(line[line.length - 1])).toBeUndefined();
  });
});
