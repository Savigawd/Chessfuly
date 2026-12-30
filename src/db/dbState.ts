/** Which database is active, and cross-view filters (e.g. "games with this position"). */
import { create } from "zustand";
import { backend } from "../backend";
import type { Position } from "../chess/core";
import { positionHash } from "../chess/poshash";
import { useApp } from "../state/store";

const KEY = "chessfuly.activeDatabase";

interface DbState {
  /** Active database file; null until resolved to the default. */
  path: string | null;
  /** Restrict the games list to games that reached this position. */
  positionFilter: { hash: number; label: string } | null;
  /** Bumped after imports/merges so open views reload. */
  version: number;
}

export const useDb = create<DbState>(() => ({
  path: localStorage.getItem(KEY),
  positionFilter: null,
  version: 0,
}));

let defaultPath: string | null = null;

export async function activeDbPath(): Promise<string> {
  const p = useDb.getState().path;
  if (p) return p;
  defaultPath ??= (await backend.appPaths()).defaultDatabase;
  useDb.setState({ path: defaultPath });
  return defaultPath;
}

export function setActiveDb(path: string) {
  localStorage.setItem(KEY, path);
  useDb.setState({ path, positionFilter: null, version: useDb.getState().version + 1 });
}

export function dbChanged() {
  useDb.setState({ version: useDb.getState().version + 1 });
}

export function showGamesWithPosition(pos: Position, label: string) {
  useDb.setState({ positionFilter: { hash: positionHash(pos), label } });
  useApp.getState().setWorkspace("games");
}

export function dbName(path: string) {
  return (path.split(/[\\/]/).pop() ?? path).replace(/\.chessful(l|y)\.db$/, "");
}
