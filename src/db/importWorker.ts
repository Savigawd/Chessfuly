/// <reference lib="webworker" />
/**
 * Import worker: validates raw games and computes their index data off the UI
 * thread. Several of these run in parallel during a bulk import.
 */
import { applySource, prepareGames, type GameRecord, type PrepareError } from "./prepare";

export interface WorkerRequest {
  id: number;
  games: string[];
  /** Game number (1-based, in the file) of games[0], for error messages. */
  firstGameNo: number;
  source?: string;
}

export interface WorkerResponse {
  id: number;
  records: GameRecord[];
  errors: PrepareError[];
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const { id, games, firstGameNo, source } = e.data;
  const records: GameRecord[] = [];
  const errors: PrepareError[] = [];
  games.forEach((raw, k) => {
    try {
      const out = prepareGames(raw);
      for (const r of out) {
        applySource(r, source);
        r.index = k;
      }
      records.push(...out);
    } catch (err) {
      errors.push({
        game: firstGameNo + k,
        message: String((err as Error)?.message ?? err),
        white: /\[White\s+"([^"]*)"/.exec(raw)?.[1],
        black: /\[Black\s+"([^"]*)"/.exec(raw)?.[1],
      });
    }
  });
  (self as unknown as Worker).postMessage({ id, records, errors } satisfies WorkerResponse);
};
