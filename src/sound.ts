/**
 * Board sounds, synthesised by Chessfuly itself (no recorded or third-party audio).
 *
 * Each sound is rendered once into an AudioBuffer by modal synthesis: a piece
 * landing on a board is modelled as a short contact click plus a handful of
 * exponentially decaying resonances (the "body" of the piece and board). The
 * rendering is deterministic and pure (see renderSound), so it can be tested,
 * and playback is a single buffer start with almost no latency. A small random
 * detune per play keeps repeated moves from sounding mechanical.
 */
import { getSettings, type SoundPack } from "./state/settings";

export type SoundKind = "move" | "capture" | "check" | "castle" | "promote" | "end" | "error";

interface Mode {
  /** Frequency in Hz. */
  f: number;
  /** Time for the mode to fall to 1/e, seconds. */
  decay: number;
  amp: number;
}

interface Hit {
  at: number;
  modes: Mode[];
  /** Contact click: brightness (Hz of the one-pole high-pass) and level. */
  click: { hp: number; amp: number; len: number };
  gain: number;
}

interface Voice {
  hits: Hit[];
  /** Sine partials for chimes (check / game end). */
  bells?: { at: number; f: number; decay: number; amp: number }[];
  length: number;
}

/** Board character per pack: frequency scale, decay scale, click brightness. */
const PACKS: Record<SoundPack, { fs: number; ds: number; click: number; body: number }> = {
  wood: { fs: 1, ds: 1, click: 1, body: 1 },
  soft: { fs: 0.78, ds: 0.75, click: 0.45, body: 1.25 },
  crisp: { fs: 1.28, ds: 0.8, click: 1.5, body: 0.75 },
};

function placeHit(at: number, pitch: number, gain: number, p: (typeof PACKS)[SoundPack]): Hit {
  const f = pitch * p.fs;
  return {
    at,
    gain,
    // Wood resonances are inharmonic; the lowest is the "thock", the upper ones give it definition.
    modes: [
      { f: 150 * f, decay: 0.02 * p.ds, amp: 0.55 * p.body },
      { f: 460 * f, decay: 0.022 * p.ds, amp: 1 },
      { f: 1130 * f, decay: 0.013 * p.ds, amp: 0.5 },
      { f: 1985 * f, decay: 0.009 * p.ds, amp: 0.3 },
      { f: 3240 * f, decay: 0.005 * p.ds, amp: 0.18 },
    ],
    click: { hp: 2600 * p.click, amp: 0.55 * p.click, len: 0.004 },
  };
}

function strikeHit(at: number, gain: number, p: (typeof PACKS)[SoundPack]): Hit {
  // Piece knocking piece: higher, shorter and brighter than landing on the board.
  return {
    at,
    gain,
    modes: [
      { f: 820 * p.fs, decay: 0.014 * p.ds, amp: 0.8 },
      { f: 1720 * p.fs, decay: 0.01 * p.ds, amp: 0.6 },
      { f: 2980 * p.fs, decay: 0.006 * p.ds, amp: 0.4 },
      { f: 4630 * p.fs, decay: 0.004 * p.ds, amp: 0.2 },
    ],
    click: { hp: 3800 * p.click, amp: 0.8 * p.click, len: 0.003 },
  };
}

export function voiceFor(kind: SoundKind, pack: SoundPack): Voice {
  const p = PACKS[pack];
  switch (kind) {
    case "move":
      return { hits: [placeHit(0, 1, 0.9, p)], length: 0.16 };
    case "capture":
      return { hits: [strikeHit(0, 0.75, p), placeHit(0.012, 1.08, 1, p)], length: 0.18 };
    case "castle":
      return { hits: [placeHit(0, 1, 0.85, p), placeHit(0.105, 0.93, 0.8, p)], length: 0.28 };
    case "promote":
      return {
        hits: [placeHit(0, 1.05, 0.9, p)],
        bells: [
          { at: 0.03, f: 1046.5, decay: 0.12, amp: 0.12 },
          { at: 0.1, f: 1568, decay: 0.16, amp: 0.1 },
        ],
        length: 0.5,
      };
    case "check":
      return {
        hits: [placeHit(0, 1.04, 0.9, p)],
        // A short, bright two-partial ping on top of the move: recognisable but not shrill.
        bells: [
          { at: 0.012, f: 1318.5, decay: 0.07, amp: 0.16 },
          { at: 0.012, f: 1318.5 * 2.76, decay: 0.03, amp: 0.05 },
        ],
        length: 0.3,
      };
    case "end":
      return {
        hits: [],
        bells: [
          { at: 0, f: 659.25, decay: 0.28, amp: 0.2 },
          { at: 0.14, f: 987.77, decay: 0.38, amp: 0.18 },
          { at: 0.14, f: 987.77 * 2.01, decay: 0.12, amp: 0.04 },
        ],
        length: 1.1,
      };
    case "error":
      return {
        hits: [{ ...placeHit(0, 0.55, 0.55, p), click: { hp: 900, amp: 0.15, len: 0.004 } }],
        length: 0.14,
      };
  }
}

/** Small deterministic PRNG so the rendered click is identical every time. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Render a sound to mono samples in [-1, 1]. Pure: same input, same output. */
export function renderSound(kind: SoundKind, pack: SoundPack, sampleRate: number): Float32Array {
  const v = voiceFor(kind, pack);
  const n = Math.ceil(v.length * sampleRate);
  const out = new Float32Array(n);
  const rand = rng(kind.length * 7919 + pack.length * 104729);
  const attack = Math.max(1, Math.round(0.0006 * sampleRate));

  for (const h of v.hits) {
    const start = Math.round(h.at * sampleRate);
    for (const m of h.modes) {
      if (m.f >= sampleRate / 2) continue;
      const w = (2 * Math.PI * m.f) / sampleRate;
      const k = Math.exp(-1 / (m.decay * sampleRate));
      const end = Math.min(n, start + Math.ceil(m.decay * 7 * sampleRate));
      let env = h.gain * m.amp;
      const phase = rand() * Math.PI * 2;
      for (let i = start; i < end; i++) {
        const j = i - start;
        const a = j < attack ? j / attack : 1;
        out[i] += env * a * Math.sin(w * j + phase);
        env *= k;
      }
    }
    // Contact click: high-passed noise with a very fast decay.
    const len = Math.round(h.click.len * sampleRate);
    const rc = 1 / (2 * Math.PI * h.click.hp);
    const alpha = rc / (rc + 1 / sampleRate);
    let prevIn = 0;
    let prevOut = 0;
    for (let j = 0; j < len * 4 && start + j < n; j++) {
      const x = (rand() * 2 - 1) * Math.exp(-j / len);
      const y = alpha * (prevOut + x - prevIn);
      prevIn = x;
      prevOut = y;
      out[start + j] += y * h.click.amp * h.gain;
    }
  }

  for (const b of v.bells ?? []) {
    const start = Math.round(b.at * sampleRate);
    const w = (2 * Math.PI * b.f) / sampleRate;
    const k = Math.exp(-1 / (b.decay * sampleRate));
    const att = Math.round(0.004 * sampleRate);
    let env = b.amp;
    for (let i = start; i < n; i++) {
      const j = i - start;
      out[i] += env * Math.min(1, j / att) * Math.sin(w * j);
      env *= k;
    }
  }

  // Normalise to a consistent peak, soft-clip, and fade the tail so nothing clicks at the end.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const target = kind === "end" || kind === "error" ? 0.5 : kind === "capture" ? 0.9 : 0.8;
  const g = peak > 0 ? target / peak : 0;
  const fade = Math.round(0.01 * sampleRate);
  for (let i = 0; i < n; i++) {
    let x = Math.tanh(out[i] * g * 1.1) / Math.tanh(1.1);
    if (i > n - fade) x *= (n - i) / fade;
    out[i] = x;
  }
  return out;
}

let ctx: AudioContext | null = null;
const cache = new Map<string, AudioBuffer>();

function ac(): AudioContext | null {
  try {
    ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function buffer(c: AudioContext, kind: SoundKind, pack: SoundPack): AudioBuffer {
  const key = `${pack}:${kind}:${c.sampleRate}`;
  let b = cache.get(key);
  if (!b) {
    const data = renderSound(kind, pack, c.sampleRate);
    b = c.createBuffer(1, data.length, c.sampleRate);
    b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    cache.set(key, b);
  }
  return b;
}

/** Play a sound. `force` plays it even when sounds are off (used by the settings preview). */
export function playSound(kind: SoundKind, force = false) {
  const s = getSettings();
  if ((!s.sounds && !force) || s.soundVolume <= 0) return;
  const c = ac();
  if (!c) return;
  const src = c.createBufferSource();
  src.buffer = buffer(c, kind, s.soundPack);
  // ±2.5% detune on board hits so repeated moves sound natural.
  if (kind !== "end" && kind !== "check" && kind !== "promote") src.playbackRate.value = 1 + (Math.random() - 0.5) * 0.05;
  const g = c.createGain();
  // Perceptual volume curve.
  g.gain.value = Math.pow(s.soundVolume, 1.6);
  src.connect(g).connect(c.destination);
  src.start();
}

/** Pre-render the sounds for the current pack (called once at start-up). */
export function warmSounds() {
  const c = ac();
  if (!c) return;
  const pack = getSettings().soundPack;
  for (const k of ["move", "capture", "check", "castle", "promote", "end", "error"] as SoundKind[]) buffer(c, k, pack);
}

export function soundForSan(san: string, isCapture: boolean) {
  if (san.includes("#")) return playSound("end");
  if (san.includes("+")) return playSound("check");
  if (san.startsWith("O-O")) return playSound("castle");
  if (san.includes("=")) return playSound("promote");
  playSound(isCapture ? "capture" : "move");
}
