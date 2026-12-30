/**
 * Thin typed wrapper over Tauri commands. Every call goes through here so the
 * rest of the UI never touches `invoke` directly.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AnalysisEvent,
  BenchResult,
  BundledEngine,
  EngineMeta,
  Limit,
  StatusEvent,
  SystemInfo,
} from "./engine/types";

export const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isDesktop) return Promise.reject(new Error("This feature needs the Chessfuly desktop app"));
  return invoke<T>(cmd, args);
}

export interface AppPaths {
  data: string;
  logs: string;
  databases: string;
  engines: string;
  defaultDatabase: string;
}

export interface AnalyzeRequest {
  session: number;
  fen: string;
  moves: string[];
  multipv: number;
  chess960: boolean;
  limit: Limit;
  options: [string, string][];
}

export interface GameRow {
  id: number;
  white: string;
  black: string;
  whiteElo?: number | null;
  blackElo?: number | null;
  result: string;
  date: string;
  event: string;
  site: string;
  eco: string;
  opening: string;
  timeControl: string;
  plyCount: number;
  favorite: boolean;
  source: string;
  updatedAt: number;
  viewedAt?: number | null;
}

export interface GameQuery {
  text?: string;
  player?: string;
  result?: string;
  eco?: string;
  dateFrom?: string;
  dateTo?: string;
  favorites?: boolean;
  collectionId?: number;
  movesPrefix?: string;
  positionHash?: number;
  sort?: string;
  desc?: boolean;
  offset?: number;
  limit?: number;
}

export interface SaveGamePayload {
  id?: number;
  headers: Record<string, string>;
  pgn: string;
  moves: string;
  plyCount: number;
  source?: string;
  sourceId?: string;
  /** Position hashes along the main line (see src/chess/poshash.ts). */
  positions?: number[];
}

export interface ImportOptions {
  skipDuplicates: boolean;
  collectionId?: number | null;
  source?: string;
}
export interface ImportResult {
  inserted: number;
  duplicates: number;
  ms: number;
}
export interface ExplorerMove {
  uci: string | null;
  games: number;
  white: number;
  draws: number;
  black: number;
}
export interface ExplorerResult {
  total: number;
  moves: ExplorerMove[];
  ms: number;
}
export interface Collection {
  id: number;
  name: string;
  games: number;
}
export interface DbStats {
  games: number;
  positions: number;
  fileBytes: number;
  duplicates: number;
}
export type OnlineSite = "lichess" | "chesscom";
export interface OnlineRequest {
  site: OnlineSite;
  username: string;
  sinceMs?: number;
  timeClasses: string[];
  ratedOnly: boolean;
}
export interface OnlineProgress {
  bytes: number;
  games: number;
  step: string;
}
export interface OnlineResult {
  path: string;
  bytes: number;
  games: number;
  skipped: number;
  startedMs: number;
  ms: number;
}
export interface GamesChunk {
  games: string[];
  nextOffset: number;
  size: number;
  done: boolean;
}

export const backend = {
  appPaths: () => call<AppPaths>("app_paths"),
  log: (level: "info" | "warn" | "error", message: string) =>
    isDesktop ? call<void>("diag_log", { level, message }).catch(() => {}) : Promise.resolve(),
  systemInfo: () => call<SystemInfo>("system_info"),

  engineBundled: () => call<BundledEngine[]>("engine_bundled"),
  engineStart: (id: string, path?: string) => call<EngineMeta>("engine_start", { id, path }),
  engineAnalyze: (id: string, request: AnalyzeRequest) => call<void>("engine_analyze", { id, request }),
  engineStop: (id: string) => call<void>("engine_stop", { id }),
  engineNewGame: (id: string) => call<void>("engine_new_game", { id }),
  engineQuit: (id: string) => call<void>("engine_quit", { id }),
  engineBench: (threads: number, hashMb: number, depth: number, path?: string) =>
    call<BenchResult>("engine_bench", { path, threads, hashMb, depth }),
  onAnalysis: (cb: (e: AnalysisEvent) => void): Promise<UnlistenFn> =>
    isDesktop ? listen<AnalysisEvent>("engine://analysis", (e) => cb(e.payload)) : Promise.resolve(() => {}),
  onEngineStatus: (cb: (e: StatusEvent) => void): Promise<UnlistenFn> =>
    isDesktop ? listen<StatusEvent>("engine://status", (e) => cb(e.payload)) : Promise.resolve(() => {}),

  dbSave: (path: string, game: SaveGamePayload) =>
    call<{ id: number; duplicateOf?: number | null }>("db_save", { path, game }),
  dbQuery: (path: string, query: GameQuery) => call<{ total: number; rows: GameRow[] }>("db_query", { path, query }),
  dbGet: (path: string, id: number) => call<string>("db_get", { path, id }),
  dbDelete: (path: string, ids: number[]) => call<number>("db_delete", { path, ids }),
  dbFavorite: (path: string, id: number, favorite: boolean) => call<void>("db_favorite", { path, id, favorite }),
  dbImportBatch: (path: string, games: SaveGamePayload[], options: ImportOptions) =>
    call<ImportResult>("db_import_batch", { path, games, options }),
  dbExplore: (path: string, hash: number) => call<ExplorerResult>("db_explore", { path, hash }),
  dbCollections: (path: string) => call<Collection[]>("db_collections", { path }),
  dbCollectionCreate: (path: string, name: string) => call<number>("db_collection_create", { path, name }),
  dbCollectionRename: (path: string, id: number, name: string) => call<void>("db_collection_rename", { path, id, name }),
  dbCollectionDelete: (path: string, id: number) => call<void>("db_collection_delete", { path, id }),
  dbSetCollection: (path: string, ids: number[], collection: number | null) =>
    call<number>("db_set_collection", { path, ids, collection }),
  dbStats: (path: string) => call<DbStats>("db_stats", { path }),
  dbRemoveDuplicates: (path: string) => call<number>("db_remove_duplicates", { path }),
  dbBackup: (path: string, dest: string) => call<void>("db_backup", { path, dest }),
  dbMerge: (path: string, other: string) => call<ImportResult>("db_merge", { path, other }),
  dbList: () => call<[string, number][]>("db_list"),
  dbExportPgn: (path: string, query: GameQuery, out: string, overwrite: boolean) =>
    call<number>("db_export_pgn", { path, query, out, overwrite }),
  onlineDownload: (request: OnlineRequest) => call<OnlineResult>("online_download", { request }),
  onlineCancel: () => call<void>("online_cancel"),
  onlineDiscard: (path: string) => call<void>("online_discard", { path }),
  onOnlineProgress: (cb: (p: OnlineProgress) => void): Promise<UnlistenFn> =>
    isDesktop ? listen<OnlineProgress>("online-progress", (e) => cb(e.payload)) : Promise.resolve(() => {}),
  dbBulkBegin: (path: string) => call<void>("db_bulk_begin", { path }),
  dbBulkEnd: (path: string) => call<number>("db_bulk_end", { path }),
  dbUnindexedCount: (path: string) => call<number>("db_unindexed_count", { path }),
  dbUnindexedGames: (path: string, afterId: number, limit: number) =>
    call<{ id: number; pgn: string }[]>("db_unindexed_games", { path, afterId, limit }),
  dbSetPositions: (path: string, items: { id: number; positions: number[] }[]) => call<number>("db_set_positions", { path, items }),
  pgnReadGames: (path: string, offset: number, maxBytes: number) =>
    call<GamesChunk>("pgn_read_games", { path, offset, maxBytes }),

  readText: (path: string) => call<string>("fs_read_text", { path }),
  writeText: (path: string, contents: string) => call<void>("fs_write_text", { path, contents }),

  /** Open an https link in the user's default browser (never inside the app window). */
  openUrl: async (url: string) => {
    if (!/^https:\/\//i.test(url)) return;
    if (!isDesktop) {
      window.open(url, "_blank", "noopener");
      return;
    }
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  /** Show a file or folder in File Explorer. */
  reveal: async (path: string) => {
    if (!isDesktop) return;
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  },
};
