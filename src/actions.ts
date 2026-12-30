/**
 * User-level actions shared by menus, toolbar buttons and keyboard shortcuts.
 */
import { open, save } from "@tauri-apps/plugin-dialog";
import { backend, isDesktop } from "./backend";
import { Position, isFenError, chess960Fen, type Move } from "./chess/core";
import { Game } from "./chess/game";
import { parsePgn, type ParsedGame } from "./chess/pgn";
import { activeTab, currentNode, useApp } from "./state/store";
import { soundForSan } from "./sound";
import { positionHash } from "./chess/poshash";
import { INDEX_PLIES } from "./db/prepare";
import { activeDbPath } from "./db/dbState";
import { create } from "zustand";
import { checkRetryMove, useReview } from "./review/runner";

/** The active database (My Games unless the user picked another in the Games view). */
export async function defaultDbPath(): Promise<string> {
  return activeDbPath();
}

function toast(text: string, kind: "info" | "error" | "success" = "info") {
  useApp.getState().toast(text, kind);
}

/** Play a move on the active tab with sound. */
export function playMove(m: Move) {
  const node = currentNode();
  const capture = node.pos.isCapture(m);
  const child = useApp.getState().playMove(m);
  if (child) {
    soundForSan(child.san, capture);
    if (useReview.getState().retry) void checkRetryMove(child);
  }
}

export function newGame(fen?: string, chess960 = false) {
  try {
    const g = new Game(fen, chess960);
    useApp.getState().newTab(g);
  } catch (e) {
    toast(`Invalid position: ${(e as Error).message}`, "error");
  }
}

export function newChess960() {
  const n = Math.floor(Math.random() * 960);
  const g = new Game(chess960Fen(n), true);
  g.setHeader("Event", `Chess960 #${n}`);
  useApp.getState().newTab(g);
}

/** Games pending selection from a multi-game PGN (shown by PgnBrowser). */
export const usePgnBrowser = create<{ games: ParsedGame[] | null; source: string }>(() => ({ games: null, source: "" }));

export function openPgnText(text: string, source = "Clipboard") {
  const trimmed = text.trim();
  if (!trimmed) return;
  // FEN?
  if (!trimmed.includes("\n") && trimmed.split(/\s+/).length >= 2 && trimmed.includes("/")) {
    const p = Position.fromFen(trimmed);
    if (!isFenError(p)) {
      newGame(p.fen(), p.chess960);
      toast("Position loaded from FEN", "success");
      return;
    }
  }
  let games: ParsedGame[];
  try {
    games = parsePgn(trimmed);
  } catch (e) {
    toast(`Could not read PGN: ${(e as Error).message}`, "error");
    return;
  }
  if (!games.length) {
    toast("No games or FEN found in the text", "error");
    return;
  }
  if (games.length === 1) {
    openParsed(games[0]);
  } else {
    usePgnBrowser.setState({ games, source });
  }
}

export function openParsed(pg: ParsedGame) {
  const g = Game.fromParsed(pg);
  useApp.getState().newTab(g);
  if (g.importErrors.length) toast(g.importErrors[0], "error");
}

export async function openPgnFile() {
  if (!isDesktop) return toast("Opening files needs the desktop app", "error");
  const path = await open({ multiple: false, filters: [{ name: "Chess games", extensions: ["pgn", "txt"] }] });
  if (!path || Array.isArray(path)) return;
  await openPgnPath(path);
}

export async function openPgnPath(path: string) {
  try {
    const text = await backend.readText(path);
    openPgnText(text, path.split(/[\\/]/).pop() ?? path);
  } catch (e) {
    toast(String(e), "error");
  }
}

export async function exportPgnFile() {
  const tab = activeTab();
  const name = (tab.game.header("White") ?? "game") + "-" + (tab.game.header("Black") ?? "") + ".pgn";
  if (!isDesktop) return toast("Exporting files needs the desktop app", "error");
  const path = await save({ defaultPath: name.replace(/[^\w.-]+/g, "_"), filters: [{ name: "PGN", extensions: ["pgn"] }] });
  if (!path) return;
  try {
    await backend.writeText(path, tab.game.toPgn());
    toast("Game exported", "success");
  } catch (e) {
    toast(String(e), "error");
  }
}

export async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`, "success");
  } catch {
    toast("Clipboard is not available", "error");
  }
}

export function copyFen() {
  return copyText(currentNode().pos.fen(), "FEN");
}

export function copyPgn() {
  return copyText(activeTab().game.toPgn(), "PGN");
}

export async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    openPgnText(text);
  } catch {
    toast("Clipboard is not available", "error");
  }
}

export function gamePayload(game: Game) {
  const headers: Record<string, string> = {};
  for (const [k, v] of game.headers) headers[k] = v;
  const main = game.mainline();
  const positions = [game.root, ...main.slice(0, INDEX_PLIES)].map((n) => positionHash(n.pos));
  return { headers, pgn: game.toPgn(), moves: main.map((n) => n.uci).join(" "), plyCount: main.length, positions };
}

export async function saveToDatabase() {
  if (!isDesktop) return toast("Databases need the desktop app", "error");
  const tab = activeTab();
  try {
    const path = tab.dbPath ?? (await defaultDbPath());
    const res = await backend.dbSave(path, { id: tab.dbId, ...gamePayload(tab.game) });
    useApp.getState().markSaved(tab.id, res.id, path);
    toast(res.duplicateOf ? "Saved (a game with the same moves already exists)" : "Game saved", "success");
  } catch (e) {
    toast(`Save failed: ${e}`, "error");
  }
}

export async function importParsedToDatabase(games: ParsedGame[]): Promise<{ saved: number; duplicates: number; failed: number }> {
  const path = await defaultDbPath();
  let saved = 0,
    duplicates = 0,
    failed = 0;
  for (const pg of games) {
    try {
      const g = Game.fromParsed(pg);
      const r = await backend.dbSave(path, { ...gamePayload(g), source: "pgn" });
      saved++;
      if (r.duplicateOf) duplicates++;
    } catch {
      failed++;
    }
  }
  return { saved, duplicates, failed };
}

export async function toggleFullscreen() {
  if (!isDesktop) {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
    return;
  }
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const w = getCurrentWindow();
  await w.setFullscreen(!(await w.isFullscreen()));
}
