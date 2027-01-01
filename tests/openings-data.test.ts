import { describe, expect, it } from "vitest";
import { lineText, loadCatalogue, replayLine, tailText } from "../src/openings/data";

describe("openings catalogue", () => {
  it("numbers moves from any ply", () => {
    expect(lineText(["e4", "c5", "Nf3"])).toBe("1. e4 c5 2. Nf3");
    expect(lineText(["e4", "c5", "Nf3", "d6"], 3)).toBe("2… d6");
    expect(tailText(["e4", "c5", "Nf3", "d6", "d4"], ["e4", "c5"])).toBe("2. Nf3 d6 3. d4");
    expect(tailText(["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"], ["e4", "c5"])).toBe("… 3… cxd4 4. Nxd4 Nf6 5. Nc3 a6");
  });

  it("groups every line into a family and every line replays legally", async () => {
    const { families, lines } = await loadCatalogue();
    expect(lines.length).toBeGreaterThan(3000);
    const sicilian = families.find((f) => f.name === "Sicilian Defense")!;
    expect(sicilian.side).toBe("b");
    expect(sicilian.main.sans).toEqual(["e4", "c5"]);
    expect(families.find((f) => f.name === "Ruy Lopez")!.side).toBe("w");
    expect(sicilian.lines.some((l) => l.variation === "Najdorf Variation")).toBe(true);
    for (const l of lines) expect(replayLine(l.sans).moves.length, l.name).toBe(l.sans.length);
  });
});
