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

type Wave = "sine" | "square";

interface Voice {
  hits: Hit[];
  /** Tonal partials for chimes (check, promotion, game end) and the arcade set. */
  bells?: { at: number; f: number; decay: number; amp: number; wave?: Wave }[];
  length: number;
  /** Attack of each resonance in seconds; longer is softer (default 0.6 ms). */
  attack?: number;
  /** Peak level relative to the other sets (default 1). */
  level?: number;
}

/**
 * One material per sound set. `place` is a piece landing on the board, `strike` a piece
 * knocking another (captures). Mode frequencies are inharmonic, as in real wood or stone.
 */
interface Material {
  place: Mode[];
  strike: Mode[];
  click: { hp: number; amp: number; len: number };
  /** Chime colour: a marimba-like mallet, a glassy ping, or a plain sine. */
  chime: "mallet" | "glass" | "sine";
  /** Chime pitch factor (gentle sets sit an octave lower). */
  chimePitch?: number;
  attack?: number;
  level?: number;
}

const MATERIALS: Record<Exclude<SoundPack, "arcade">, Material> = {
  // Short, bright, woody "tock": the default.
  classic: {
    place: [
      { f: 260, decay: 0.018, amp: 0.35 },
      { f: 760, decay: 0.02, amp: 1 },
      { f: 1340, decay: 0.012, amp: 0.55 },
      { f: 2380, decay: 0.007, amp: 0.32 },
      { f: 3900, decay: 0.004, amp: 0.16 },
    ],
    strike: [
      { f: 980, decay: 0.012, amp: 0.9 },
      { f: 1870, decay: 0.009, amp: 0.6 },
      { f: 3150, decay: 0.005, amp: 0.4 },
      { f: 5200, decay: 0.003, amp: 0.2 },
    ],
    click: { hp: 3000, amp: 0.7, len: 0.003 },
    chime: "mallet",
  },
  // A heavy club board: lower, rounder thud.
  deep: {
    place: [
      { f: 150, decay: 0.02, amp: 0.55 },
      { f: 460, decay: 0.022, amp: 1 },
      { f: 1130, decay: 0.013, amp: 0.5 },
      { f: 1985, decay: 0.009, amp: 0.3 },
      { f: 3240, decay: 0.005, amp: 0.18 },
    ],
    strike: [
      { f: 820, decay: 0.014, amp: 0.8 },
      { f: 1720, decay: 0.01, amp: 0.6 },
      { f: 2980, decay: 0.006, amp: 0.4 },
      { f: 4630, decay: 0.004, amp: 0.2 },
    ],
    click: { hp: 2600, amp: 0.55, len: 0.004 },
    chime: "mallet",
  },
  // Felt-bottomed pieces: muffled, almost no click.
  felt: {
    place: [
      { f: 120, decay: 0.018, amp: 0.7 },
      { f: 360, decay: 0.016, amp: 1 },
      { f: 880, decay: 0.009, amp: 0.35 },
      { f: 1550, decay: 0.006, amp: 0.15 },
    ],
    strike: [
      { f: 640, decay: 0.011, amp: 0.8 },
      { f: 1340, decay: 0.008, amp: 0.45 },
      { f: 2320, decay: 0.005, amp: 0.2 },
    ],
    click: { hp: 1200, amp: 0.2, len: 0.004 },
    chime: "sine",
  },
  // Stone on stone: a hard, glassy clack with a little ring.
  marble: {
    place: [
      { f: 480, decay: 0.01, amp: 0.3 },
      { f: 1450, decay: 0.03, amp: 1 },
      { f: 2870, decay: 0.022, amp: 0.6 },
      { f: 4410, decay: 0.014, amp: 0.4 },
      { f: 6800, decay: 0.008, amp: 0.2 },
    ],
    strike: [
      { f: 2230, decay: 0.022, amp: 0.9 },
      { f: 3910, decay: 0.016, amp: 0.6 },
      { f: 6020, decay: 0.01, amp: 0.35 },
    ],
    click: { hp: 5000, amp: 1, len: 0.002 },
    chime: "glass",
  },
  // A soft, low wooden tap with a rounded attack: easy on the ears.
  gentle: {
    place: [
      { f: 140, decay: 0.03, amp: 0.8 },
      { f: 310, decay: 0.024, amp: 1 },
      { f: 640, decay: 0.012, amp: 0.3 },
      { f: 1120, decay: 0.006, amp: 0.08 },
    ],
    strike: [
      { f: 420, decay: 0.02, amp: 0.8 },
      { f: 860, decay: 0.012, amp: 0.35 },
      { f: 1500, decay: 0.006, amp: 0.1 },
    ],
    click: { hp: 700, amp: 0.05, len: 0.004 },
    chime: "sine",
    chimePitch: 0.5,
    attack: 0.0025,
    level: 0.75,
  },
  // The quietest set: a muffled thump, like a piece set down on a cloth.
  calm: {
    place: [
      { f: 95, decay: 0.035, amp: 1 },
      { f: 200, decay: 0.022, amp: 0.7 },
      { f: 420, decay: 0.01, amp: 0.2 },
    ],
    strike: [
      { f: 260, decay: 0.022, amp: 1 },
      { f: 540, decay: 0.012, amp: 0.3 },
    ],
    click: { hp: 500, amp: 0.02, len: 0.004 },
    chime: "sine",
    chimePitch: 0.5,
    attack: 0.004,
    level: 0.6,
  },
  // Quiet UI ticks for long study sessions.
  minimal: {
    place: [
      { f: 880, decay: 0.012, amp: 1 },
      { f: 1760, decay: 0.005, amp: 0.2 },
    ],
    strike: [
      { f: 1175, decay: 0.012, amp: 1 },
      { f: 2350, decay: 0.005, amp: 0.25 },
    ],
    click: { hp: 4000, amp: 0.08, len: 0.002 },
    chime: "sine",
  },
};

export const SOUND_PACKS: [SoundPack, string][] = [
  ["classic", "Classic"],
  ["deep", "Deep wood"],
  ["felt", "Felt"],
  ["marble", "Marble"],
  ["gentle", "Gentle"],
  ["calm", "Calm"],
  ["arcade", "Arcade"],
  ["minimal", "Minimal"],
];

const hit = (at: number, modes: Mode[], pitch: number, gain: number, click: Hit["click"]): Hit => ({
  at,
  gain,
  modes: modes.map((m) => ({ ...m, f: m.f * pitch })),
  click,
});

/** A chime note in the material's colour. */
function chime(m: Material, at: number, f0: number, decay: number, amp: number): NonNullable<Voice["bells"]> {
  const f = f0 * (m.chimePitch ?? 1);
  if (m.chime === "mallet") return [{ at, f, decay, amp }, { at, f: f * 3.93, decay: decay * 0.25, amp: amp * 0.3 }];
  if (m.chime === "glass") return [{ at, f, decay, amp }, { at, f: f * 2.76, decay: decay * 0.5, amp: amp * 0.35 }];
  return [{ at, f, decay, amp }];
}

/** 8-bit style blips: square waves with a fast decay. */
function arcade(kind: SoundKind): Voice {
  const sq = (at: number, f: number, decay = 0.05, amp = 0.2) => ({ at, f, decay, amp, wave: "square" as const });
  switch (kind) {
    case "move":
      return { hits: [], bells: [sq(0, 660, 0.03)], length: 0.14 };
    case "capture":
      return { hits: [], bells: [sq(0, 990, 0.025), sq(0.04, 495, 0.04)], length: 0.2 };
    case "castle":
      return { hits: [], bells: [sq(0, 660, 0.03), sq(0.09, 784, 0.03)], length: 0.24 };
    case "check":
      return { hits: [], bells: [sq(0, 1320, 0.04), sq(0.07, 1320, 0.06)], length: 0.3 };
    case "promote":
      return { hits: [], bells: [sq(0, 523, 0.04), sq(0.06, 659, 0.04), sq(0.12, 784, 0.04), sq(0.18, 1047, 0.1)], length: 0.5 };
    case "end":
      return { hits: [], bells: [sq(0, 784, 0.08), sq(0.13, 659, 0.08), sq(0.26, 523, 0.25)], length: 1 };
    case "error":
      return { hits: [], bells: [sq(0, 165, 0.05, 0.15)], length: 0.14 };
  }
}

export function voiceFor(kind: SoundKind, pack: SoundPack): Voice {
  if (pack === "arcade") return arcade(kind);
  const m = MATERIALS[pack] ?? MATERIALS.classic;
  return { attack: m.attack, level: m.level, ...materialVoice(kind, m) };
}

function materialVoice(kind: SoundKind, m: Material): Voice {
  const place = (at: number, pitch: number, gain: number) => hit(at, m.place, pitch, gain, m.click);
  switch (kind) {
    case "move":
      return { hits: [place(0, 1, 0.9)], length: 0.16 };
    case "capture":
      return { hits: [hit(0, m.strike, 1, 0.8, { ...m.click, amp: m.click.amp * 1.3 }), place(0.012, 1.06, 1)], length: 0.18 };
    case "castle":
      return { hits: [place(0, 1, 0.85), place(0.105, 0.93, 0.8)], length: 0.28 };
    case "promote":
      return { hits: [place(0, 1.05, 0.9)], bells: [...chime(m, 0.03, 1046.5, 0.12, 0.12), ...chime(m, 0.1, 1568, 0.16, 0.1)], length: 0.5 };
    case "check":
      // The move, then a short bright ping: recognisable but not shrill.
      return { hits: [place(0, 1.04, 0.9)], bells: chime(m, 0.012, 1318.5, 0.08, 0.17), length: 0.3 };
    case "end":
      return { hits: [], bells: [...chime(m, 0, 659.25, 0.28, 0.2), ...chime(m, 0.14, 987.77, 0.38, 0.18)], length: 1.1 };
    case "error":
      return { hits: [{ ...place(0, 0.55, 0.55), click: { hp: 900, amp: 0.15, len: 0.004 } }], length: 0.14 };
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
  const attack = Math.max(1, Math.round((v.attack ?? 0.0006) * sampleRate));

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
    const att = Math.round((b.wave === "square" ? 0.001 : 0.004) * sampleRate);
    let env = b.amp;
    for (let i = start; i < n; i++) {
      const j = i - start;
      const x = Math.sin(w * j);
      // Soft square (tanh-shaped) keeps the 8-bit colour without harsh aliasing.
      out[i] += env * Math.min(1, j / att) * (b.wave === "square" ? Math.tanh(4 * x) : x);
      env *= k;
    }
  }

  // Normalise to a consistent peak, soft-clip, and fade the tail so nothing clicks at the end.
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const target = (kind === "end" || kind === "error" ? 0.5 : kind === "capture" ? 0.9 : 0.8) * (v.level ?? 1);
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
