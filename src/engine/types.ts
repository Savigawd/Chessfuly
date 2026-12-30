import type { Color } from "../chess/core";

export interface PvLine {
  multipv: number;
  depth: number;
  seldepth?: number | null;
  /** Side-to-move point of view (raw UCI). */
  cp?: number | null;
  mate?: number | null;
  bound?: "lower" | "upper" | null;
  wdl?: [number, number, number] | null;
  nodes?: number | null;
  nps?: number | null;
  timeMs?: number | null;
  hashfull?: number | null;
  tbhits?: number | null;
  pv: string[];
}

export interface AnalysisEvent {
  engine: string;
  session: number;
  lines: PvLine[];
  done: boolean;
  bestmove?: string | null;
}

export interface StatusEvent {
  engine: string;
  status: "crashed" | "error" | "ready";
  message?: string | null;
}

export interface UciOption {
  name: string;
  kind: string;
  default?: string | null;
  min?: number | null;
  max?: number | null;
  vars: string[];
}

export interface EngineMeta {
  id: string;
  name: string;
  author: string;
  path: string;
  options: UciOption[];
  startupMs: number;
}

export interface BundledEngine {
  id: string;
  name: string;
  path: string;
  exists: boolean;
  license: string;
}

export interface SystemInfo {
  logicalCores: number;
  physicalCores?: number | null;
  totalMemoryMb: number;
  availableMemoryMb: number;
  cpuBrand: string;
  cpuFeatures: string[];
  os: string;
  arch: string;
}

export interface BenchResult {
  nodes: number;
  nps: number;
  timeMs: number;
  wallMs: number;
  threads: number;
  hashMb: number;
  depth: number;
}

export type Limit =
  | { kind: "infinite" }
  | { kind: "depth"; value: number }
  | { kind: "movetime"; value: number }
  | { kind: "nodes"; value: number }
  | { kind: "depthNodes"; depth: number; nodes: number };

/** Evaluation from White's point of view. */
export interface Score {
  cp?: number;
  mate?: number;
  /** Game over in this position: winner, or draw. */
  over?: "w" | "b" | "draw";
}

export function toWhitePov(line: { cp?: number | null; mate?: number | null }, turn: Color): Score {
  const s = turn === "w" ? 1 : -1;
  if (line.mate !== undefined && line.mate !== null) return { mate: line.mate * s };
  return { cp: (line.cp ?? 0) * s };
}

/** Win probability (0-100) for White, using the logistic model popularised by Lichess. */
export function winPercent(score: Score): number {
  if (score.over) return score.over === "w" ? 100 : score.over === "b" ? 0 : 50;
  if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, score.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export function formatScore(score: Score, opts: { sign?: boolean } = {}): string {
  if (score.over) return score.over === "w" ? "1-0" : score.over === "b" ? "0-1" : "½-½";
  if (score.mate !== undefined) {
    if (score.mate === 0) return "#";
    return score.mate > 0 ? `#${score.mate}` : `#-${Math.abs(score.mate)}`;
  }
  const v = (score.cp ?? 0) / 100;
  const s = v.toFixed(Math.abs(v) >= 10 ? 1 : 2);
  if (opts.sign === false) return s;
  return v > 0 ? `+${s}` : v === 0 ? "0.00" : s;
}

export function formatNodes(n?: number | null): string {
  if (!n) return "–";
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "G";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + "k";
  return String(n);
}

/** Convert a score to a single comparable number (centipawns, mates mapped far out). */
export function scoreValue(score: Score): number {
  if (score.mate !== undefined) {
    const m = score.mate;
    if (m === 0) return 0;
    return m > 0 ? 100000 - m * 100 : -100000 - m * 100;
  }
  return score.cp ?? 0;
}
