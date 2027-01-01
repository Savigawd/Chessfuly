/**
 * Runs a game review with a dedicated Stockfish instance ("stockfish:review"),
 * so it never disturbs interactive analysis, and keeps results per tab.
 *
 * Positions are searched from the last move backwards: the transposition table
 * filled by later positions then informs earlier ones. Positions that the
 * interactive analysis already searched at least as deeply (with two or more
 * lines) are taken from its cache instead of being searched again.
 */
import { create } from "zustand";
import { backend, isDesktop } from "../backend";
import type { AnalysisEvent, PvLine } from "../engine/types";
import { cachedLines, ENGINE_ID, stopAnalysis, useEngine } from "../engine/analysis";
import { activeTab, useApp, type Tab } from "../state/store";
import type { Game, GameNode } from "../chess/game";
import type { Position } from "../chess/core";
import { loadOpenings, openingsTable } from "../chess/openings";
import { liveClass } from "./live";
import { CLASS_INFO, lineWin, reviewGame, terminalEval, THRESHOLDS, type GameReview, type PositionEval, type ReviewedMove } from "./classify";

export const REVIEW_ENGINE = "stockfish:review";

export type ReviewDepth = 14 | 18 | 22;
/**
 * Each level is a depth target plus a node budget per position, whichever is
 * reached first. Without the budget, decided positions (forced mates, ±15)
 * can take minutes to reach the depth with two lines.
 */
export const REVIEW_DEPTHS: { depth: ReviewDepth; nodes: number; label: string; hint: string }[] = [
  { depth: 14, nodes: 1_500_000, label: "Fast", hint: "Depth 14 or 1.5M nodes per position: a quick overview" },
  { depth: 18, nodes: 8_000_000, label: "Standard", hint: "Depth 18 or 8M nodes per position: reliable labels for most games" },
  { depth: 22, nodes: 25_000_000, label: "Thorough", hint: "Depth 22 or 25M nodes per position: slower, fewer borderline calls" },
];
function nodeBudget(depth: number) {
  return REVIEW_DEPTHS.find((d) => d.depth === depth)?.nodes ?? 8_000_000;
}

export interface StoredReview {
  review: GameReview;
  /** Mainline UCI moves the review was computed for. */
  line: string[];
  depth: number;
  elapsedMs: number;
  finishedAt: number;
}

export interface RetryState {
  tabId: string;
  /** Index into review.moves. */
  index: number;
  /** Indices of moves to practise, in order. */
  queue: number[];
  status: "waiting" | "checking" | "correct" | "wrong" | "revealed";
  message?: string;
  tries: number;
}

interface ReviewStore {
  running: { tabId: string; done: number; total: number; depth: number; startedAt: number } | null;
  reviews: Record<string, StoredReview>;
  error?: string;
  retry: RetryState | null;
  /** Bumped when saved reviews change, so views reading them from storage redraw. */
  version: number;
}

export const useReview = create<ReviewStore>(() => ({ running: null, reviews: {}, retry: null, version: 0 }));

// ---------------------------------------------------------------------------
// Single-search helper on the review engine

let session = 1_000_000;
const pending = new Map<number, (e: AnalysisEvent | null) => void>();
let listening = false;

function ensureListener() {
  if (listening) return;
  listening = true;
  backend.onAnalysis((e) => {
    if (e.engine !== REVIEW_ENGINE || !e.done) return;
    const cb = pending.get(e.session);
    if (cb) {
      pending.delete(e.session);
      cb(e);
    }
  });
  backend.onEngineStatus((e) => {
    if (e.engine !== REVIEW_ENGINE || (e.status !== "crashed" && e.status !== "error")) return;
    for (const [k, cb] of pending) {
      pending.delete(k);
      cb(null);
    }
  });
}

function reviewThreads(): number {
  const cores = useEngine.getState().system?.logicalCores ?? navigator.hardwareConcurrency ?? 4;
  return Math.max(1, cores - 2);
}

async function startEngine() {
  ensureListener();
  const bundled = await backend.engineBundled();
  await backend.engineStart(REVIEW_ENGINE, bundled[0]?.path);
}

async function search(game: Game, node: GameNode, depth: number, multipv: number): Promise<PositionEval> {
  const s = ++session;
  const path = game.path(node).slice(1);
  const result = new Promise<AnalysisEvent | null>((resolve) => pending.set(s, resolve));
  await backend.engineAnalyze(REVIEW_ENGINE, {
    session: s,
    fen: game.root.pos.fen(),
    moves: path.map((n) => n.uci),
    multipv,
    chess960: game.chess960,
    limit: { kind: "depthNodes", depth, nodes: nodeBudget(depth) },
    options: [
      ["Threads", String(reviewThreads())],
      ["Hash", "256"],
    ],
  });
  const ev = await result;
  if (!ev) throw new Error("The review engine stopped unexpectedly");
  return toPositionEval(ev.lines);
}

function toPositionEval(lines: PvLine[]): PositionEval {
  const sorted = [...lines].sort((a, b) => a.multipv - b.multipv);
  return {
    lines: sorted.map((l) => ({ cp: l.cp ?? undefined, mate: l.mate ?? undefined, pv: l.pv, depth: l.depth, bound: l.bound ?? null })),
    depth: sorted[0]?.depth ?? 0,
  };
}

// ---------------------------------------------------------------------------

let cancelled = false;

export function mainlineData(game: Game) {
  const nodes = game.mainline();
  const positions: Position[] = [game.root.pos, ...nodes.map((n) => n.pos)];
  const allNodes = [game.root, ...nodes];
  return { nodes, positions, allNodes };
}

export async function startReview(depth: ReviewDepth) {
  if (!isDesktop) {
    useApp.getState().toast("Game review uses Stockfish in the Chessfuly desktop app", "error");
    return;
  }
  if (useReview.getState().running) return;
  const tab = activeTab();
  const game = tab.game;
  const { nodes, positions, allNodes } = mainlineData(game);
  if (!nodes.length) {
    useApp.getState().toast("There are no moves to review", "info");
    return;
  }
  // Interactive analysis would compete for the same cores.
  if (useEngine.getState().analyzing) stopAnalysis();
  cancelled = false;
  const started = performance.now();
  useReview.setState({ running: { tabId: tab.id, done: 0, total: allNodes.length, depth, startedAt: Date.now() }, error: undefined, retry: null });

  try {
    const [table] = await Promise.all([loadOpenings(), startEngine()]);
    const evals: PositionEval[] = new Array(allNodes.length);
    let done = 0;
    for (let i = allNodes.length - 1; i >= 0; i--) {
      if (cancelled) throw new Error("cancelled");
      const node = allNodes[i];
      const term = terminalEval(node.pos);
      let ev: PositionEval | null = term;
      // Reuse interactive results only when they came from bundled Stockfish, like the review itself.
      if (!ev && useEngine.getState().engineId === ENGINE_ID) {
        const cached = cachedLines(node.pos.key());
        if (cached && cached.depth >= depth && cached.lines.length >= 2 && cached.lines.every((l) => l.bound == null)) ev = toPositionEval(cached.lines);
      }
      if (!ev) ev = await search(game, node, depth, 2);
      evals[i] = ev;
      // Fill the evaluation graph as we go (White's point of view).
      const top = ev.lines[0];
      if (top && !term) {
        const white = node.pos.turn === "w";
        const cp = top.cp !== undefined ? (white ? top.cp : -top.cp) : undefined;
        const mate = top.mate !== undefined ? (white ? top.mate : -top.mate) : undefined;
        if (!node.eval || (node.eval.depth ?? 0) <= ev.depth) node.eval = { cp, mate, depth: ev.depth };
      }
      done++;
      useReview.setState((s) => ({ running: s.running && { ...s.running, done } }));
      useEngine.setState((s) => ({ evalVersion: s.evalVersion + 1 }));
    }
    const review = reviewGame(
      positions,
      nodes.map((n) => ({ nodeId: n.id, uci: n.uci, san: n.san })),
      evals,
      table,
    );
    const stored: StoredReview = { review, line: nodes.map((n) => n.uci), depth, elapsedMs: performance.now() - started, finishedAt: Date.now() };
    useReview.setState((s) => ({ reviews: { ...s.reviews, [tab.id]: stored }, running: null }));
    persist(game, stored);
    backend.log("info", `review: ${nodes.length} moves at depth ${depth} in ${Math.round(stored.elapsedMs)} ms`);
  } catch (e) {
    // Cancelling also rejects the pending search, which surfaces as an engine error: not a failure.
    const msg = cancelled ? "cancelled" : String((e as Error)?.message ?? e);
    useReview.setState({ running: null, error: msg === "cancelled" ? undefined : msg });
    if (msg !== "cancelled") {
      backend.log("error", `review failed: ${msg}`);
      useApp.getState().toast(`Review failed: ${msg}`, "error");
    }
  } finally {
    // Free the engine's memory; the next review starts a fresh process in ~0.3 s.
    backend.engineQuit(REVIEW_ENGINE).catch(() => {});
  }
}

export function cancelReview() {
  cancelled = true;
  backend.engineStop(REVIEW_ENGINE).catch(() => {});
  for (const [k, cb] of pending) {
    pending.delete(k);
    cb(null);
  }
}

export function clearReview(tabId: string) {
  const tab = useApp.getState().tabs.find((t) => t.id === tabId);
  if (tab) {
    const key = gameKey(tab.game, tab.game.mainline().map((n) => n.uci));
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(loadPersisted().filter((e) => e.key !== key)));
    } catch {
      /* ignore */
    }
    persistedCache = null;
  }
  useReview.setState((s) => {
    const reviews = { ...s.reviews };
    delete reviews[tabId];
    return { reviews, retry: s.retry?.tabId === tabId ? null : s.retry, version: s.version + 1 };
  });
}

// ---------------------------------------------------------------------------
// Persistence: the most recent reviews survive restarts, matched by start
// position + main line, so reopening the same game shows its review again.

const STORE_KEY = "chessfuly.reviews.v1";
const KEEP = 12;

function gameKey(game: Game, line: string[]) {
  return `${game.root.pos.fen()}|${line.join(" ")}`;
}

function loadPersisted(): { key: string; stored: StoredReview }[] {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function persist(game: Game, stored: StoredReview) {
  const key = gameKey(game, stored.line);
  const list = [{ key, stored }, ...loadPersisted().filter((e) => e.key !== key)].slice(0, KEEP);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
    persistedCache = null;
  } catch {
    // Storage full: keep the review in memory only.
  }
}

let persistedCache: Map<string, StoredReview> | null = null;
function persistedFor(game: Game): StoredReview | undefined {
  persistedCache ??= new Map(loadPersisted().map((e) => [e.key, e.stored]));
  return persistedCache.get(gameKey(game, game.mainline().map((n) => n.uci)));
}

/** The review of a tab and whether it still matches the tab's main line. */
export function reviewFor(tab: Tab): { stored: StoredReview; stale: boolean; byNode: Map<number, ReviewedMove> } | null {
  const stored = useReview.getState().reviews[tab.id] ?? persistedFor(tab.game);
  if (!stored) return null;
  const nodes = tab.game.mainline();
  const byNode = new Map<number, ReviewedMove>();
  // Stale: the main line no longer matches the reviewed line. The moves that still
  // match keep their labels (playing on after a review must not wipe them).
  let stale = nodes.length !== stored.line.length;
  for (let i = 0; i < Math.min(nodes.length, stored.line.length); i++) {
    if (nodes[i].uci !== stored.line[i]) {
      stale = true;
      break;
    }
    // Node ids change when a game is restored by undo, so map by main-line index.
    byNode.set(nodes[i].id, stored.review.moves[i]);
  }
  return { stored, stale, byNode };
}

export function useTabReview(tab: Tab) {
  // Subscribe to review changes; recompute when the tab's game changes too.
  useReview((s) => s.reviews[tab.id]);
  useReview((s) => s.version);
  return reviewFor(tab);
}

/**
 * Label for every move of a tab: the game review where it covers the move,
 * otherwise a live label from the analysis cache (see review/live.ts).
 */
export function useMoveClasses(tab: Tab): (node: GameNode) => ReviewedMove | undefined {
  const review = useTabReview(tab);
  useEngine((s) => s.liveVersion);
  const byNode = review?.byNode;
  return (node) => byNode?.get(node.id) ?? liveClass(node);
}

// ---------------------------------------------------------------------------
// Annotate: write the review into the game as NAGs, comments and variations.

export function annotateGame(tab: Tab) {
  const r = reviewFor(tab);
  if (!r) return;
  useApp.getState().mutate((t) => {
    const nodes = t.game.mainline();
    r.stored.review.moves.forEach((m, i) => {
      const node = nodes[i];
      if (!node || node.uci !== m.uci) return;
      const nag = CLASS_INFO[m.cls].nag;
      node.nags = node.nags.filter((x) => ![1, 2, 3, 4, 5, 6].includes(x));
      if (nag) node.nags.push(nag);
      if (m.cls === "inaccuracy" || m.cls === "mistake" || m.cls === "blunder") {
        const note = `${CLASS_INFO[m.cls].label}. ${m.explanation.filter((s) => !s.startsWith("Borderline")).join(" ")}`;
        if (!node.comment.includes(note)) node.comment = node.comment ? `${node.comment} ${note}` : note;
        // Best line as a variation from the position before the move.
        if (m.bestLine?.length && node.parent) t.game.addUciLine(node.parent, m.bestLine.slice(0, 8));
      }
    });
    const op = r.stored.review.opening;
    if (op) {
      if (!t.game.header("ECO")) t.game.setHeader("ECO", op.eco);
      if (!t.game.header("Opening")) t.game.setHeader("Opening", op.name);
    }
    t.game.setHeader("Annotator", `Chessfuly review (Stockfish 19, depth ${r.stored.depth})`);
  });
  useApp.getState().toast("Review added to the game as annotations", "success");
}

// ---------------------------------------------------------------------------
// Retry mistakes

export function startRetry(tab: Tab, fromIndex?: number) {
  const r = reviewFor(tab);
  if (!r || r.stale) return;
  const queue = r.stored.review.moves.filter((m) => m.cls === "mistake" || m.cls === "blunder" || m.cls === "inaccuracy").map((m) => m.index);
  if (!queue.length) {
    useApp.getState().toast("No inaccuracies, mistakes or blunders to practise", "info");
    return;
  }
  if (useEngine.getState().analyzing) stopAnalysis(); // no hints while practising
  const index = fromIndex !== undefined && queue.includes(fromIndex) ? fromIndex : queue[0];
  useReview.setState({ retry: { tabId: tab.id, index, queue, status: "waiting", tries: 0 } });
  goToRetryPosition();
}

function retryTarget() {
  const st = useReview.getState().retry;
  if (!st) return null;
  const tab = useApp.getState().tabs.find((t) => t.id === st.tabId);
  if (!tab) return null;
  const r = reviewFor(tab);
  if (!r) return null;
  const node = tab.game.mainline()[st.index];
  const move = r.stored.review.moves[st.index];
  if (!node?.parent || !move) return null;
  return { st, tab, node, parent: node.parent, move, depth: r.stored.depth };
}

function goToRetryPosition() {
  const t = retryTarget();
  if (!t) return;
  if (useApp.getState().activeId !== t.tab.id) useApp.getState().activate(t.tab.id);
  useApp.getState().goTo(t.parent.id);
}

export function nextRetry(step = 1) {
  const st = useReview.getState().retry;
  if (!st) return;
  const k = st.queue.indexOf(st.index) + step;
  if (k < 0 || k >= st.queue.length) {
    stopRetry();
    useApp.getState().toast("Practice finished", "success");
    return;
  }
  useReview.setState({ retry: { ...st, index: st.queue[k], status: "waiting", message: undefined, tries: 0 } });
  goToRetryPosition();
}

export function stopRetry() {
  useReview.setState({ retry: null });
  if (isDesktop && !useReview.getState().running) backend.engineQuit(REVIEW_ENGINE).catch(() => {});
}

export function revealRetry() {
  const t = retryTarget();
  if (!t || !t.move.bestUci) return;
  useReview.setState({ retry: { ...t.st, status: "revealed", message: `The engine's choice was ${t.move.bestSan}.` } });
  useApp.getState().mutate((tab) => {
    const last = tab.game.addUciLine(t.parent, [t.move.bestUci!]);
    tab.currentId = last.id;
  });
}

/**
 * Called after the user plays a move on the board. Returns true when the move
 * was handled as a practice attempt.
 */
export async function checkRetryMove(played: GameNode): Promise<boolean> {
  const t = retryTarget();
  if (!t || t.st.status === "checking" || played.parent?.id !== t.parent.id) return false;
  const { st, move } = t;
  const tries = st.tries + 1;
  if (played.uci === move.uci) {
    useReview.setState({ retry: { ...st, tries, status: "wrong", message: `That is the game move (${move.san}). Look for something better.` } });
    window.setTimeout(() => useApp.getState().goTo(t.parent.id), 650);
    return true;
  }
  if (played.uci === move.bestUci) {
    useReview.setState({ retry: { ...st, tries, status: "correct", message: `Correct: ${played.san} is the engine's top choice.` } });
    return true;
  }
  useReview.setState({ retry: { ...st, tries, status: "checking", message: `Checking ${played.san}…` } });
  try {
    await startEngine();
    const ev = terminalEval(played.pos) ?? (await search(t.tab.game, played, Math.max(12, t.depth - 2), 1));
    const winAfter = 100 - lineWin(ev.lines[0] ?? { cp: 0 });
    const loss = Math.max(0, move.winBefore - winAfter);
    const ok = loss <= THRESHOLDS.good;
    const cur = useReview.getState().retry;
    if (!cur || cur.index !== st.index) return true;
    useReview.setState({
      retry: {
        ...cur,
        tries,
        status: ok ? "correct" : "wrong",
        message: ok
          ? `Good find: ${played.san} keeps the position (${loss.toFixed(1)}% below the best line).`
          : `${played.san} is still ${loss.toFixed(1)}% worse than the best move. Try again.`,
      },
    });
    if (!ok) {
      // Remove the failed attempt so practice does not litter the game.
      window.setTimeout(() => {
        useApp.getState().mutate((tab) => {
          const n = tab.game.find(played.id);
          if (n && n.children.length === 0 && n.parent) {
            tab.game.deleteNode(n);
            tab.currentId = n.parent.id;
          }
        });
      }, 900);
    }
  } catch (e) {
    useReview.setState({ retry: { ...st, tries, status: "waiting", message: `Could not check the move: ${e}` } });
  }
  return true;
}

export function isReviewEngineBusy() {
  return !!useReview.getState().running;
}

export { openingsTable };
