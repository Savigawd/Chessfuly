/**
 * Streaming bulk PGN import.
 *
 * Pipeline, all bounded so memory stays flat for files of any size:
 *   Rust reads ~4 MB of complete games  →  a pool of workers validates the
 *   moves and computes index data in parallel  →  Rust inserts each batch in
 *   one SQLite transaction.
 * Cancelling stops reading; batches already inserted stay in the database.
 */
import { backend, type ImportOptions } from "../backend";
import type { PrepareError } from "./prepare";
import type { WorkerRequest, WorkerResponse } from "./importWorker";

export interface ImportProgress {
  file: string;
  bytes: number;
  size: number;
  /** Games read from the file so far. */
  games: number;
  inserted: number;
  duplicates: number;
  errorCount: number;
  /** First errors (capped) with game numbers, for the report. */
  errors: PrepareError[];
  elapsedMs: number;
  /** Rebuilding search indexes after the last batch. */
  indexing: boolean;
  indexMs?: number;
  done: boolean;
  cancelled: boolean;
  failure?: string;
}

const CHUNK_BYTES = 4 * 1024 * 1024;
/**
 * Files at least this large (~20k games) use bulk mode. Below it, inserting
 * into the live indexes is faster than rebuilding them over a big database.
 */
const BULK_MIN_BYTES = 10 * 1024 * 1024;
const SLICE = 250;
const MAX_ERRORS_KEPT = 200;

class WorkerPool {
  private idle: Worker[] = [];
  private waiting: ((w: Worker) => void)[] = [];
  private all: Worker[] = [];
  private nextId = 1;

  constructor(n: number) {
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL("./importWorker.ts", import.meta.url), { type: "module" });
      this.all.push(w);
      this.idle.push(w);
    }
  }

  private acquire(): Promise<Worker> {
    const w = this.idle.pop();
    if (w) return Promise.resolve(w);
    return new Promise((r) => this.waiting.push(r));
  }

  private release(w: Worker) {
    const next = this.waiting.shift();
    if (next) next(w);
    else this.idle.push(w);
  }

  async run(req: Omit<WorkerRequest, "id">): Promise<WorkerResponse> {
    const w = await this.acquire();
    const id = this.nextId++;
    try {
      return await new Promise<WorkerResponse>((resolve, reject) => {
        w.onmessage = (e: MessageEvent<WorkerResponse>) => (e.data.id === id ? resolve(e.data) : undefined);
        w.onerror = (e) => reject(new Error(e.message || "Import worker failed"));
        w.postMessage({ ...req, id } satisfies WorkerRequest);
      });
    } finally {
      this.release(w);
    }
  }

  terminate() {
    for (const w of this.all) w.terminate();
  }
}

export function importWorkers() {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(8, cores - 2));
}

export async function importPgnFile(
  dbPath: string,
  file: string,
  options: ImportOptions,
  onProgress: (p: ImportProgress) => void,
  signal: AbortSignal,
): Promise<ImportProgress> {
  const t0 = performance.now();
  const p: ImportProgress = {
    file,
    bytes: 0,
    size: 0,
    games: 0,
    inserted: 0,
    duplicates: 0,
    errorCount: 0,
    errors: [],
    elapsedMs: 0,
    indexing: false,
    done: false,
    cancelled: false,
  };
  const report = () => {
    p.elapsedMs = performance.now() - t0;
    onProgress({ ...p, errors: p.errors.slice() });
  };
  const n = importWorkers();
  const pool = new WorkerPool(n);
  const inflight = new Set<Promise<void>>();
  let inserts: Promise<void> = Promise.resolve();
  let pendingInserts = 0;
  let failure: string | undefined;
  let lastReport = 0;

  const insert = (res: WorkerResponse) => {
    for (const e of res.errors) {
      p.errorCount++;
      if (p.errors.length < MAX_ERRORS_KEPT) p.errors.push(e);
    }
    if (!res.records.length) return;
    pendingInserts++;
    inserts = inserts
      .then(async () => {
        if (failure) return;
        const r = await backend.dbImportBatch(dbPath, res.records, options);
        p.inserted += r.inserted;
        p.duplicates += r.duplicates;
      })
      .catch((e) => {
        failure ??= String(e);
      })
      .finally(() => pendingInserts--);
  };

  // Large imports drop the secondary indexes and rebuild them once at the end;
  // small ones insert into the live indexes, which is cheaper than a rebuild.
  let bulk = false;
  try {
    let offset = 0;
    for (;;) {
      if (signal.aborted || failure) break;
      const chunk = await backend.pgnReadGames(file, offset, CHUNK_BYTES);
      p.size = chunk.size;
      if (offset === 0 && chunk.size >= BULK_MIN_BYTES) {
        await backend.dbBulkBegin(dbPath);
        bulk = true;
      }
      for (let i = 0; i < chunk.games.length; i += SLICE) {
        // Back-pressure: keep at most 2 slices per worker and a few inserts queued.
        while ((inflight.size >= 2 * n || pendingInserts > 4) && !failure) {
          if (inflight.size) await Promise.race(inflight);
          else await inserts;
        }
        const games = chunk.games.slice(i, i + SLICE);
        const firstGameNo = p.games + 1;
        p.games += games.length;
        const job = pool.run({ games, firstGameNo, source: options.source }).then(insert, (e) => {
          failure ??= String(e);
        });
        inflight.add(job);
        job.finally(() => inflight.delete(job));
      }
      offset = chunk.nextOffset;
      p.bytes = offset;
      const now = performance.now();
      if (now - lastReport > 150) {
        lastReport = now;
        report();
      }
      if (chunk.done) break;
    }
    await Promise.all(inflight);
    await inserts;
  } catch (e) {
    failure ??= String(e);
  } finally {
    pool.terminate();
    // Always rebuild the indexes, also after a cancel or failure.
    if (bulk) {
      p.indexing = true;
      report();
    }
    try {
      if (bulk) p.indexMs = await backend.dbBulkEnd(dbPath);
    } catch (e) {
      failure ??= `Rebuilding indexes failed: ${e}`;
    }
    p.indexing = false;
  }
  p.cancelled = signal.aborted;
  p.failure = failure;
  p.done = true;
  report();
  backend.log(
    failure ? "error" : "info",
    `import ${file}: ${p.games} games read, ${p.inserted} inserted, ${p.duplicates} duplicates, ${p.errorCount} errors, ` +
      `${(p.bytes / 1e6).toFixed(1)} MB in ${(p.elapsedMs / 1000).toFixed(1)} s with ${n} workers (index rebuild ${p.indexMs ?? "?"} ms)${p.cancelled ? " (cancelled)" : ""}${failure ? `: ${failure}` : ""}`,
  );
  return p;
}

export interface ReindexProgress {
  total: number;
  done: number;
  failed: number;
  finished: boolean;
}

/** Compute index rows for games stored without them (saved before the index existed). */
export async function reindexDatabase(dbPath: string, onProgress: (p: ReindexProgress) => void, signal: AbortSignal) {
  const total = await backend.dbUnindexedCount(dbPath);
  const p: ReindexProgress = { total, done: 0, failed: 0, finished: false };
  onProgress({ ...p });
  if (!total) {
    p.finished = true;
    onProgress({ ...p });
    return p;
  }
  const pool = new WorkerPool(importWorkers());
  let after = 0;
  const bulk = total >= 20_000;
  try {
    if (bulk) await backend.dbBulkBegin(dbPath);
    while (!signal.aborted) {
      const rows = await backend.dbUnindexedGames(dbPath, after, 2000);
      if (!rows.length) break;
      after = rows[rows.length - 1].id;
      const slices: { id: number; pgn: string }[][] = [];
      for (let i = 0; i < rows.length; i += SLICE) slices.push(rows.slice(i, i + SLICE));
      const results = await Promise.all(slices.map((s) => pool.run({ games: s.map((r) => r.pgn), firstGameNo: 0 }).then((res) => ({ s, res }))));
      const items: { id: number; positions: number[] }[] = [];
      for (const { s, res } of results) {
        const seen = new Set<number>();
        for (const rec of res.records) {
          // A stored game is one game: take the first record of each input.
          if (rec.index == null || seen.has(rec.index)) continue;
          seen.add(rec.index);
          items.push({ id: s[rec.index].id, positions: rec.positions });
        }
        p.failed += res.errors.length;
      }
      if (items.length) await backend.dbSetPositions(dbPath, items);
      p.done += rows.length;
      onProgress({ ...p });
    }
  } finally {
    pool.terminate();
    if (bulk) await backend.dbBulkEnd(dbPath).catch(() => {});
  }
  p.finished = true;
  onProgress({ ...p });
  backend.log("info", `reindex ${dbPath}: ${p.done} games processed, ${p.failed} could not be read`);
  return p;
}