import * as A from "./actions";
import { toggleAnalysis } from "./engine/analysis";
import { getSettings } from "./state/settings";
import { activeTab, currentNode, nav, useApp } from "./state/store";

export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  let k = e.key;
  if (k === " ") k = "Space";
  else if (k.length === 1) k = k.toUpperCase();
  if (["Control", "Shift", "Alt", "Meta"].includes(k)) return parts.join("+");
  parts.push(k);
  return parts.join("+");
}

const ACTIONS: Record<string, () => void> = {
  back: nav.back,
  forward: nav.forward,
  start: nav.start,
  end: nav.end,
  variationUp: () => nav.variation(-1),
  variationDown: () => nav.variation(1),
  toggleAnalysis,
  flip: () => useApp.getState().flip(),
  newGame: () => A.newGame(),
  openFile: () => void A.openPgnFile(),
  save: () => void A.saveToDatabase(),
  copyFen: () => void A.copyFen(),
  copyPgn: () => void A.copyPgn(),
  paste: () => void A.pasteFromClipboard(),
  undo: () => useApp.getState().undo(),
  redo: () => useApp.getState().redo(),
  deleteMove: () => {
    const n = currentNode();
    if (!n.parent) return;
    useApp.getState().mutate((t) => {
      const parent = t.game.deleteNode(n);
      if (parent) t.currentId = parent.id;
    });
  },
  zen: () => useApp.getState().setZen(!useApp.getState().zen),
  fullscreen: () => void A.toggleFullscreen(),
  closeTab: () => useApp.getState().closeTab(activeTab().id),
  nextTab: () => {
    const s = useApp.getState();
    const i = s.tabs.findIndex((t) => t.id === s.activeId);
    s.activate(s.tabs[(i + 1) % s.tabs.length].id);
  },
};

/** Actions that only make sense while the analysis board is visible. */
const BOARD_ONLY = new Set(["back", "forward", "start", "end", "variationUp", "variationDown", "toggleAnalysis", "flip", "deleteMove", "zen", "undo", "redo"]);

export function installHotkeys() {
  const handler = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
    if (typing) return;
    if (document.querySelector(".modal-backdrop")) return;
    const combo = comboFromEvent(e);
    const map = getSettings().hotkeys;
    const action = Object.keys(map).find((a) => map[a] === combo);
    if (!action) {
      if (e.key === "Escape" && useApp.getState().zen) useApp.getState().setZen(false);
      return;
    }
    if (BOARD_ONLY.has(action) && useApp.getState().workspace !== "analysis") return;
    e.preventDefault();
    ACTIONS[action]?.();
  };
  window.addEventListener("keydown", handler);
  // Mouse wheel over the board navigates moves.
  return () => window.removeEventListener("keydown", handler);
}
