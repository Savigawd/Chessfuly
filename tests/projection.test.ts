import { describe, expect, it } from "vitest";
import { quadToSquare, squareToQuad, type Pt } from "../src/ui/projection";

function forward(q: [Pt, Pt, Pt, Pt], u: number, v: number): Pt {
  const [a, b, c, d, e, f, g, h] = squareToQuad(q);
  const w = g * u + h * v + 1;
  return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
}

describe("board projection", () => {
  it("is exact for a flat square board", () => {
    const q: [Pt, Pt, Pt, Pt] = [{ x: 10, y: 20 }, { x: 410, y: 20 }, { x: 410, y: 420 }, { x: 10, y: 420 }];
    const p = quadToSquare(q, { x: 110, y: 320 });
    expect(p.x).toBeCloseTo(0.25);
    expect(p.y).toBeCloseTo(0.75);
  });

  it("round-trips through a perspective (trapezoid) board", () => {
    // A board tilted away from the viewer: the far edge is narrower.
    const q: [Pt, Pt, Pt, Pt] = [{ x: 140, y: 60 }, { x: 460, y: 60 }, { x: 560, y: 380 }, { x: 40, y: 380 }];
    for (const [u, v] of [[0, 0], [1, 1], [0.5, 0.5], [0.1, 0.9], [0.93, 0.07]]) {
      const s = forward(q, u, v);
      const back = quadToSquare(q, s);
      expect(back.x).toBeCloseTo(u, 6);
      expect(back.y).toBeCloseTo(v, 6);
    }
    // Corners land on the corners.
    const c = forward(q, 1, 0);
    expect(c.x).toBeCloseTo(460);
    expect(c.y).toBeCloseTo(60);
  });

  it("handles a rotated, skewed board", () => {
    const q: [Pt, Pt, Pt, Pt] = [{ x: 300, y: 40 }, { x: 560, y: 210 }, { x: 310, y: 470 }, { x: 60, y: 230 }];
    const s = forward(q, 0.3, 0.6);
    const back = quadToSquare(q, s);
    expect(back.x).toBeCloseTo(0.3, 6);
    expect(back.y).toBeCloseTo(0.6, 6);
  });
});
