import { describe, expect, it } from "vitest";
import { renderSound, type SoundKind } from "../src/sound";

const KINDS: SoundKind[] = ["move", "capture", "check", "castle", "promote", "end", "error"];
const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
};

describe("synthesised sounds", () => {
  for (const kind of KINDS) {
    it(`${kind} renders a clean, bounded buffer`, () => {
      const a = renderSound(kind, "wood", 48000);
      expect(a.length).toBeGreaterThan(48000 * 0.1);
      let peak = 0;
      for (const x of a) {
        expect(Number.isFinite(x)).toBe(true);
        peak = Math.max(peak, Math.abs(x));
      }
      expect(peak).toBeLessThanOrEqual(1);
      expect(peak).toBeGreaterThan(0.3);
      // Silent at the very end (no click when the buffer stops).
      expect(Math.abs(a[a.length - 1])).toBeLessThan(1e-3);
    });
  }

  it("is deterministic", () => {
    expect(renderSound("capture", "wood", 44100)).toEqual(renderSound("capture", "wood", 44100));
  });

  it("is short and percussive: most energy in the first 40 ms", () => {
    const sr = 48000;
    const a = renderSound("move", "wood", sr);
    expect(rms(a, 0, sr * 0.04)).toBeGreaterThan(rms(a, sr * 0.06, sr * 0.1) * 8);
  });

  it("castling has two distinct hits", () => {
    const sr = 48000;
    const a = renderSound("castle", "wood", sr);
    const gap = rms(a, sr * 0.08, sr * 0.1);
    const second = rms(a, sr * 0.106, sr * 0.13);
    expect(second).toBeGreaterThan(gap * 3);
  });

  it("packs differ", () => {
    const w = renderSound("move", "wood", 48000);
    const s = renderSound("move", "soft", 48000);
    expect(w).not.toEqual(s);
  });
});
