import { describe, expect, it } from "vitest";
import { renderSound, SOUND_PACKS, type SoundKind } from "../src/sound";

const KINDS: SoundKind[] = ["move", "capture", "check", "castle", "promote", "end", "error"];
const rms = (a: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
};

describe("synthesised sounds", () => {
  for (const [pack] of SOUND_PACKS) for (const kind of KINDS) {
    it(`${pack} ${kind} renders a clean, bounded buffer`, () => {
      const a = renderSound(kind, pack, 48000);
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
    expect(renderSound("capture", "classic", 44100)).toEqual(renderSound("capture", "classic", 44100));
  });

  for (const [pack] of SOUND_PACKS)
    it(`${pack} move is short and percussive: most energy in the first 40 ms`, () => {
      const sr = 48000;
      const a = renderSound("move", pack, sr);
      expect(rms(a, 0, sr * 0.04)).toBeGreaterThan(rms(a, sr * 0.06, sr * 0.1) * 5);
    });

  it("castling has two distinct hits", () => {
    const sr = 48000;
    const a = renderSound("castle", "classic", sr);
    const gap = rms(a, sr * 0.08, sr * 0.1);
    const second = rms(a, sr * 0.106, sr * 0.13);
    expect(second).toBeGreaterThan(gap * 3);
  });

  it("Gentle and Calm are lower, softer and quieter than Classic", () => {
    const sr = 48000;
    // Zero crossings per second: a simple measure of how bright/high a sound is.
    const zcr = (a: Float32Array) => {
      let n = 0;
      for (let i = 1; i < sr * 0.05; i++) if (Math.sign(a[i]) !== Math.sign(a[i - 1])) n++;
      return n / 0.05;
    };
    const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    const classic = renderSound("move", "classic", sr);
    for (const p of ["gentle", "calm"] as const) {
      const a = renderSound("move", p, sr);
      expect(zcr(a)).toBeLessThan(zcr(classic) * 0.6);
      expect(peak(a)).toBeLessThan(peak(classic));
    }
  });

  it("packs differ", () => {
    const all = SOUND_PACKS.map(([p]) => renderSound("move", p, 48000));
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(all[i]).not.toEqual(all[j]);
  });
});
