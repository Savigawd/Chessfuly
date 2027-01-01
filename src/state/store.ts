/**
 * Application state: game tabs, the current node in each game, undo/redo and
 * session persistence. Games are mutable trees; `version` is bumped on every
 * change so React components re-render.
 */
import { create } from "zustand";
import { Game, GameNode } from "../chess/game";
import type { Move } from "../chess/core";
import { STARTING_FEN } from "../chess/core";

export type Workspace = "home" | "analysis" | "openings" | "library" | "games" | "engines" | "settings";

interface Snapshot {
  pgn: string;
  path: string[];
}

export interface Tab {
  id: string;
  game: Game;
  currentId: number;
  version: number;
  orientation: "w" | "b";
  /** Database row id when the game was loaded from / saved to a database. */
  dbId?: number;
  dbPath?: string;
  dirty: boolean;
  undo: Snapshot[];
  redo: Snapshot[];
}

interface Toast {
  id: number;
  kind: "info" | "error" | "success";
  text: string;
}

interface AppState {
  tabs: Tab[];
  activeId: string;
  workspace: Workspace;
  zen: boolean;
  toasts: Toast[];
  setWorkspace: (w: Workspace) => void;
  setZen: (z: boolean) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;
  newTab: (game?: Game, opts?: { dbId?: number; dbPath?: string; activate?: boolean; atEnd?: boolean }) => string;
  closeTab: (id: string) => void;
  activate: (id: string) => void;
  /** Mutate the active game (records an undo snapshot first). */
  mutate: (fn: (tab: Tab) => void, opts?: { snapshot?: boolean }) => void;
  goTo: (nodeId: number) => void;
  playMove: (move: Move) => GameNode | null;
  flip: () => void;
  undo: () => void;
  redo: () => void;
  markSaved: (tabId: string, dbId: number, dbPath: string) => void;
}

let tabCounter = 0;
let toastCounter = 0;

function makeTab(game: Game, opts: { dbId?: number; dbPath?: string; atEnd?: boolean } = {}): Tab {
  const current = opts.atEnd ? game.mainlineEnd() : game.root;
  return {
    id: `t${++tabCounter}`,
    game,
    currentId: current.id,
    version: 0,
    orientation: "w",
    dbId: opts.dbId,
    dbPath: opts.dbPath,
    dirty: false,
    undo: [],
    redo: [],
  };
}

function snapshot(tab: Tab): Snapshot {
  const node = tab.game.find(tab.currentId) ?? tab.game.root;
  return { pgn: tab.game.toPgn(), path: tab.game.path(node).slice(1).map((n) => n.uci) };
}

function restore(snap: Snapshot): { game: Game; currentId: number } {
  const [game] = Game.fromPgn(snap.pgn);
  let n = game.root;
  for (const u of snap.path) {
    const c = n.children.find((x) => x.uci === u);
    if (!c) break;
    n = c;
  }
  return { game, currentId: n.id };
}

const UNDO_LIMIT = 100;

export const useApp = create<AppState>((set, get) => {
  const first = makeTab(new Game());
  return {
    tabs: [first],
    activeId: first.id,
    workspace: "home",
    zen: false,
    toasts: [],
    setWorkspace: (workspace) => set({ workspace }),
    setZen: (zen) => set({ zen }),
    toast: (text, kind = "info") => {
      const id = ++toastCounter;
      set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
      window.setTimeout(() => get().dismissToast(id), kind === "error" ? 7000 : 3500);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    newTab: (game, opts = {}) => {
      const tab = makeTab(game ?? new Game(), opts);
      set((s) => {
        // Replace a pristine empty tab instead of piling up blank tabs.
        const active = s.tabs.find((t) => t.id === s.activeId);
        const pristine = active && !active.dirty && !active.dbId && active.game.root.children.length === 0 && active.game.root.pos.fen() === STARTING_FEN;
        const tabs = pristine && opts.activate !== false ? s.tabs.map((t) => (t.id === active!.id ? tab : t)) : [...s.tabs, tab];
        return { tabs, activeId: opts.activate === false ? s.activeId : tab.id, workspace: opts.activate === false ? s.workspace : "analysis" };
      });
      return tab.id;
    },
    closeTab: (id) =>
      set((s) => {
        let tabs = s.tabs.filter((t) => t.id !== id);
        if (!tabs.length) tabs = [makeTab(new Game())];
        let activeId = s.activeId;
        if (activeId === id) {
          const idx = s.tabs.findIndex((t) => t.id === id);
          activeId = tabs[Math.min(idx, tabs.length - 1)].id;
        }
        return { tabs, activeId };
      }),
    activate: (activeId) => set({ activeId, workspace: "analysis" }),
    mutate: (fn, opts = {}) =>
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== s.activeId) return t;
          const undo = opts.snapshot === false ? t.undo : [...t.undo.slice(-UNDO_LIMIT + 1), snapshot(t)];
          const copy: Tab = { ...t, undo, redo: opts.snapshot === false ? t.redo : [] };
          fn(copy);
          copy.version = t.version + 1;
          if (opts.snapshot !== false) copy.dirty = true;
          return copy;
        }),
      })),
    goTo: (nodeId) =>
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === s.activeId && t.currentId !== nodeId ? { ...t, currentId: nodeId, version: t.version + 1 } : t)),
      })),
    playMove: (move) => {
      const tab = get().tabs.find((t) => t.id === get().activeId)!;
      const node = tab.game.find(tab.currentId)!;
      const uci = node.pos.toUci(move);
      const existing = node.children.find((c) => c.uci === uci);
      if (existing) {
        get().goTo(existing.id);
        return existing;
      }
      let child: GameNode | null = null;
      get().mutate((t) => {
        child = t.game.addMove(node, move);
        t.currentId = child.id;
      });
      return child;
    },
    flip: () =>
      set((s) => ({
        tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, orientation: t.orientation === "w" ? "b" : "w", version: t.version + 1 } : t)),
      })),
    undo: () =>
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== s.activeId || !t.undo.length) return t;
          const prev = t.undo[t.undo.length - 1];
          const cur = snapshot(t);
          const { game, currentId } = restore(prev);
          return { ...t, game, currentId, undo: t.undo.slice(0, -1), redo: [...t.redo, cur], version: t.version + 1, dirty: true };
        }),
      })),
    redo: () =>
      set((s) => ({
        tabs: s.tabs.map((t) => {
          if (t.id !== s.activeId || !t.redo.length) return t;
          const next = t.redo[t.redo.length - 1];
          const cur = snapshot(t);
          const { game, currentId } = restore(next);
          return { ...t, game, currentId, redo: t.redo.slice(0, -1), undo: [...t.undo, cur], version: t.version + 1, dirty: true };
        }),
      })),
    markSaved: (tabId, dbId, dbPath) =>
      set((s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, dbId, dbPath, dirty: false, version: t.version + 1 } : t)) })),
  };
});

export function activeTab(): Tab {
  const s = useApp.getState();
  return s.tabs.find((t) => t.id === s.activeId)!;
}

export function currentNode(tab: Tab = activeTab()): GameNode {
  return tab.game.find(tab.currentId) ?? tab.game.root;
}

export function useActiveTab(): Tab {
  return useApp((s) => s.tabs.find((t) => t.id === s.activeId)!);
}

// ---------------------------------------------------------------------------
// Navigation helpers

export const nav = {
  back() {
    const n = currentNode();
    if (n.parent) useApp.getState().goTo(n.parent.id);
  },
  forward() {
    const n = currentNode();
    if (n.children[0]) useApp.getState().goTo(n.children[0].id);
  },
  start() {
    useApp.getState().goTo(activeTab().game.root.id);
  },
  end() {
    let n = currentNode();
    while (n.children[0]) n = n.children[0];
    useApp.getState().goTo(n.id);
  },
  /** Switch to the sibling variation above/below the current move. */
  variation(delta: number) {
    const n = currentNode();
    if (!n.parent) return;
    const sib = n.parent.children;
    const i = sib.indexOf(n);
    const j = i + delta;
    if (j >= 0 && j < sib.length) useApp.getState().goTo(sib[j].id);
  },
};

// ---------------------------------------------------------------------------
// Session persistence (tabs survive restarts and crashes)

const SESSION_KEY = "chessfuly.session.v1";

interface SavedSession {
  tabs: { pgn: string; path: string[]; orientation: "w" | "b"; dbId?: number; dbPath?: string; dirty: boolean }[];
  active: number;
}

export function restoreSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const s: SavedSession = JSON.parse(raw);
    const tabs: Tab[] = [];
    for (const t of s.tabs) {
      const { game, currentId } = restore({ pgn: t.pgn, path: t.path });
      const tab = makeTab(game, { dbId: t.dbId, dbPath: t.dbPath });
      tab.currentId = currentId;
      tab.orientation = t.orientation;
      tab.dirty = t.dirty;
      tabs.push(tab);
    }
    if (tabs.length) useApp.setState({ tabs, activeId: tabs[Math.min(s.active, tabs.length - 1)].id });
  } catch (e) {
    console.warn("Session restore failed", e);
  }
}

let sessionTimer: number | undefined;
export function startSessionAutosave() {
  useApp.subscribe((s, prev) => {
    if (s.tabs === prev.tabs && s.activeId === prev.activeId) return;
    window.clearTimeout(sessionTimer);
    sessionTimer = window.setTimeout(() => {
      const st = useApp.getState();
      const data: SavedSession = {
        tabs: st.tabs.map((t) => ({ ...snapshot(t), orientation: t.orientation, dbId: t.dbId, dbPath: t.dbPath, dirty: t.dirty })),
        active: st.tabs.findIndex((t) => t.id === st.activeId),
      };
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(data));
      } catch {
        /* quota exceeded: ignore */
      }
    }, 600);
  });
}

export function tabTitle(tab: Tab): string {
  const w = tab.game.header("White");
  const b = tab.game.header("Black");
  if (w && b && (w !== "?" || b !== "?")) return `${w === "?" ? "?" : w} – ${b === "?" ? "?" : b}`;
  const ev = tab.game.header("Event");
  if (ev && ev !== "?" && ev !== "Analysis") return ev;
  return "Analysis";
}
