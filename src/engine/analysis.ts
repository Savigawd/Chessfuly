/**
 * One-click analysis controller.
 *
 * Owns a single engine process. When analysis is on, any change of the
 * current position (navigation, new move, tab switch) re-targets the same
 * engine with a new session id; events from older sessions are dropped both in
 * the backend and here. Results are cached per position so revisiting a
 * position shows the deepest known lines instantly.
 */
import { create } from "zustand";
import { backend, isDesktop } from "../backend";
import type { Color } from "../chess/core";
import { Position } from "../chess/core";
import { activeTab, currentNode, useApp } from "../state/store";
import { getSettings, useSettings, type AnalysisPreset, type CustomEngine } from "../state/settings";
import type { EngineMeta, Limit, PvLine, SystemInfo } from "./types";
import { toWhitePov } from "./types";

export const ENGINE_ID = "stockfish";

/** The engine chosen for interactive analysis (bundled Stockfish unless the user picked another). */
export function activeEngine(): { id: string; path?: string; custom?: CustomEngine } {
  const s = getSettings();
  const c = s.customEngines.find((e) => e.id === s.analysisEngine);
  return c ? { id: c.id, path: c.path, custom: c } : { id: ENGINE_ID };
}

/** Options Chessfuly manages itself; custom values for these are ignored. */
export const MANAGED_OPTIONS = new Set(["Threads", "Hash", "MultiPV", "UCI_Chess960", "UCI_ShowWDL", "UCI_AnalyseMode", "Ponder"]);

export interface EngineStore {
  status: "idle" | "starting" | "ready" | "error";
  /** Id of the running analysis engine. */
  engineId: string;
  error?: string;
  meta?: EngineMeta;
  system?: SystemInfo;
  analyzing: boolean;
  session: number;
  /** Key of the analysed position. */
  key: string;
  turn: Color;
  lines: PvLine[];
  done: boolean;
  fromCache: boolean;
  evalVersion: number;
  /** Bumped when a cached evaluation becomes deep enough for live move labels. */
  liveVersion: number;
  resources: { threads: number; hashMb: number; multipv: number; limit: Limit };
}

export const useEngine = create<EngineStore>(() => ({
  status: "idle",
  engineId: ENGINE_ID,
  analyzing: false,
  session: 0,
  key: "",
  turn: "w",
  lines: [],
  done: false,
  fromCache: false,
  evalVersion: 0,
  liveVersion: 0,
  resources: { threads: 1, hashMb: 16, multipv: 3, limit: { kind: "infinite" } },
}));

interface CacheEntry {
  lines: PvLine[];
  depth: number;
  turn: Color;
}
const cache = new Map<string, CacheEntry>();
const CACHE_LIMIT = 5000;

function pow2Floor(n: number) {
  return Math.pow(2, Math.floor(Math.log2(Math.max(16, n))));
}

export function presetResources(preset: AnalysisPreset, sys?: SystemInfo) {
  const s = getSettings();
  const cores = sys?.logicalCores ?? navigator.hardwareConcurrency ?? 4;
  const mem = sys?.totalMemoryMb ?? 8192;
  // Never let an automatic hash size push the machine into paging: stay within half of the
  // memory that was free when Chessfuly started (but always allow a useful 256 MB).
  const freeCap = sys?.availableMemoryMb ? pow2Floor(Math.max(256, sys.availableMemoryMb / 2)) : Infinity;
  switch (preset) {
    case "quick":
      return { threads: Math.max(1, Math.floor(cores / 2)), hashMb: 128, multipv: Math.min(3, s.multiPv), limit: { kind: "depth", value: 20 } as Limit };
    case "deep":
      return { threads: Math.max(1, cores - 2), hashMb: Math.min(1024, pow2Floor(mem / 16), freeCap), multipv: s.multiPv, limit: { kind: "infinite" } as Limit };
    case "maximum":
      return {
        threads: s.maxThreads > 0 ? Math.min(s.maxThreads, cores) : cores,
        hashMb: s.maxHashMb > 0 ? s.maxHashMb : Math.min(8192, pow2Floor(mem / 4), freeCap),
        multipv: s.multiPv,
        limit: { kind: "infinite" } as Limit,
      };
  }
}

let starting: Promise<void> | null = null;

export async function ensureEngine(): Promise<void> {
  const st = useEngine.getState();
  const want = activeEngine();
  if (st.status === "ready" && st.engineId === want.id) return;
  if (starting) return starting;
  if (!isDesktop) {
    useEngine.setState({ status: "error", error: "Native Stockfish runs in the Chessfuly desktop app." });
    throw new Error("not desktop");
  }
  if (st.engineId !== want.id) {
    // Switching engines: stop the old process and forget its cached lines.
    if (st.status === "ready") backend.engineQuit(st.engineId).catch(() => {});
    cache.clear();
  }
  useEngine.setState({ status: "starting", error: undefined, engineId: want.id, meta: undefined });
  starting = (async () => {
    try {
      const [meta, system] = await Promise.all([backend.engineStart(want.id, want.path), st.system ? Promise.resolve(st.system) : backend.systemInfo()]);
      useEngine.setState({ status: "ready", meta, system });
      backend.log("info", `engine ${meta.name} started in ${meta.startupMs} ms`);
    } catch (e) {
      useEngine.setState({ status: "error", error: String(e) });
      backend.log("error", `engine start failed: ${e}`);
      throw e;
    } finally {
      starting = null;
    }
  })();
  return starting;
}

let debounce: number | undefined;

function requestAnalysis() {
  window.clearTimeout(debounce);
  debounce = window.setTimeout(runAnalysis, 30);
}

async function runAnalysis() {
  const st = useEngine.getState();
  if (!st.analyzing) return;
  try {
    await ensureEngine();
  } catch {
    useEngine.setState({ analyzing: false });
    return;
  }
  const tab = activeTab();
  const node = currentNode(tab);
  const pos = node.pos;
  const key = pos.key();
  const settings = getSettings();
  const res = presetResources(settings.preset, useEngine.getState().system);
  const session = useEngine.getState().session + 1;
  const cached = cache.get(key);
  const terminal = pos.legalMoves().length === 0;
  useEngine.setState({
    session,
    key,
    turn: pos.turn,
    lines: cached ? cached.lines : [],
    done: terminal,
    fromCache: !!cached,
    resources: res,
  });
  const id = useEngine.getState().engineId;
  if (terminal) {
    await backend.engineStop(id).catch(() => {});
    return;
  }
  const path = tab.game.path(node).slice(1);
  const supported = new Set((useEngine.getState().meta?.options ?? []).map((o) => o.name));
  const options: [string, string][] = [];
  if (supported.has("Threads")) options.push(["Threads", String(res.threads)]);
  if (supported.has("Hash")) options.push(["Hash", String(res.hashMb)]);
  if (settings.syzygyPath && supported.has("SyzygyPath")) options.push(["SyzygyPath", settings.syzygyPath]);
  const custom = activeEngine().custom;
  if (custom) for (const [k, v] of Object.entries(custom.options)) if (!MANAGED_OPTIONS.has(k) && supported.has(k)) options.push([k, v]);
  try {
    await backend.engineAnalyze(id, {
      session,
      fen: tab.game.root.pos.fen(),
      moves: path.map((n) => n.uci),
      multipv: res.multipv,
      chess960: tab.game.chess960,
      limit: res.limit,
      options,
    });
  } catch (e) {
    useEngine.setState({ status: "error", error: String(e), analyzing: false });
  }
}

export function startAnalysis() {
  useEngine.setState({ analyzing: true });
  requestAnalysis();
}

export function stopAnalysis() {
  window.clearTimeout(debounce);
  useEngine.setState({ analyzing: false, done: true });
  if (isDesktop && useEngine.getState().status === "ready") backend.engineStop(useEngine.getState().engineId).catch(() => {});
}

export function toggleAnalysis() {
  if (useEngine.getState().analyzing) stopAnalysis();
  else startAnalysis();
}

/** Restart with new settings (preset / MultiPV change). */
export function refreshAnalysis() {
  if (useEngine.getState().analyzing) requestAnalysis();
}

export function cachedLines(key: string): CacheEntry | undefined {
  return cache.get(key);
}

let initialised = false;
export function initAnalysis() {
  if (initialised) return;
  initialised = true;

  // Re-analyse when the current position changes.
  let lastKey = "";
  useApp.subscribe(() => {
    const node = currentNode();
    const key = node.pos.key() + "|" + useApp.getState().activeId + "|" + node.id;
    if (key === lastKey) return;
    lastKey = key;
    if (useEngine.getState().analyzing) requestAnalysis();
  });
  useSettings.subscribe((s, prev) => {
    if (s.analysisEngine !== prev.analysisEngine || s.customEngines !== prev.customEngines) {
      // Options or the engine itself changed: cached lines no longer describe what the engine would say.
      cache.clear();
      refreshAnalysis();
      return;
    }
    if (s.preset !== prev.preset || s.multiPv !== prev.multiPv || s.maxThreads !== prev.maxThreads || s.maxHashMb !== prev.maxHashMb || s.syzygyPath !== prev.syzygyPath)
      refreshAnalysis();
  });

  backend.onAnalysis((e) => {
    const st = useEngine.getState();
    if (e.session !== st.session || e.engine !== st.engineId) return;
    const lines = [...e.lines].sort((a, b) => a.multipv - b.multipv);
    if (!lines.length && !e.done) return;
    const depth = lines[0]?.depth ?? 0;
    const prev = cache.get(st.key);
    // Keep deeper cached lines until the live search catches up.
    if (prev && prev.depth > depth && !e.done) {
      useEngine.setState({ fromCache: true });
      return;
    }
    let liveVersion = st.liveVersion;
    if (lines.length) {
      // Live labels need depth >= 14; re-label every 4 plies of depth after that.
      const bucket = (d: number) => (d >= 14 ? Math.floor((d - 14) / 4) : -1);
      if (bucket(depth) > bucket(prev?.depth ?? 0)) liveVersion++;
      if (!prev || depth >= prev.depth) {
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        cache.set(st.key, { lines, depth, turn: st.turn });
      }
      // Store the evaluation on the node for graphs/review.
      const node = currentNode();
      if (node.pos.key() === st.key && lines[0].bound == null) {
        const sc = toWhitePov(lines[0], st.turn);
        if (!node.eval || (node.eval.depth ?? 0) <= depth) {
          node.eval = { cp: sc.cp, mate: sc.mate, depth };
        }
      }
    }
    useEngine.setState({ lines: lines.length ? lines : st.lines, done: e.done, fromCache: false, evalVersion: st.evalVersion + 1, liveVersion });
  });

  backend.onEngineStatus((e) => {
    if (e.engine !== useEngine.getState().engineId) return;
    if (e.status === "crashed") {
      backend.log("error", `engine crashed: ${e.message}`);
      useEngine.setState({ status: "idle", meta: undefined });
      useApp.getState().toast(`${useEngine.getState().meta?.name ?? "The engine"} stopped unexpectedly — restarting`, "error");
      // Recovery: restart transparently if analysis was running.
      if (useEngine.getState().analyzing) window.setTimeout(requestAnalysis, 300);
    } else if (e.status === "error") {
      backend.log("error", `engine error: ${e.message}`);
      useApp.getState().toast(e.message ?? "Engine error", "error");
    }
  });
}

/** Convert a UCI PV into SAN moves from a position. */
export function pvToSan(pos: Position, pv: string[], max = 24): { san: string; uci: string; ply: number; white: boolean }[] {
  const out: { san: string; uci: string; ply: number; white: boolean }[] = [];
  let p = pos;
  let ply = (p.fullmove - 1) * 2 + (p.turn === "b" ? 1 : 0);
  for (const u of pv.slice(0, max)) {
    const m = p.parseUci(u);
    if (!m) break;
    out.push({ san: p.san(m), uci: u, ply: ply + 1, white: p.turn === "w" });
    p = p.play(m);
    ply++;
  }
  return out;
}
