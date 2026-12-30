import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { backend, isDesktop, type Collection, type DbStats, type GameQuery, type GameRow, type OnlineResult, type OnlineSite } from "../backend";
import { OnlineImportDialog, rememberImport, SITE_NAME } from "./OnlineImport";
import { Game } from "../chess/game";
import { activeDbPath, dbChanged, dbName, setActiveDb, useDb } from "../db/dbState";
import { importPgnFile, importWorkers, reindexDatabase, type ImportProgress, type ReindexProgress } from "../db/importer";
import { useApp } from "../state/store";
import { Icon } from "./Icon";
import { confirmDialog, Modal, promptText } from "./Dialogs";

const ROW_H = 38;
const PAGE = 200;

type SortKey = "updated" | "white" | "black" | "date" | "eco" | "result" | "moves";
/** "all", "favorites" or a collection id. */
type Scope = "all" | "favorites" | number;

const COLUMNS: { key: SortKey | null; label: string; cls: string }[] = [
  { key: null, label: "", cls: "c-fav" },
  { key: "white", label: "White", cls: "c-player" },
  { key: "black", label: "Black", cls: "c-player" },
  { key: "result", label: "Result", cls: "c-result" },
  { key: "date", label: "Date", cls: "c-date" },
  { key: "eco", label: "ECO", cls: "c-eco" },
  { key: null, label: "Event", cls: "c-event" },
  { key: "moves", label: "Moves", cls: "c-moves" },
];

function plural(n: number, word: string) {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

function fmtBytes(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

export function GamesView() {
  const dbPath = useDb((s) => s.path);
  const version = useDb((s) => s.version);
  const positionFilter = useDb((s) => s.positionFilter);
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [sort, setSort] = useState<SortKey>("updated");
  const [desc, setDesc] = useState(true);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState<Map<number, GameRow[]>>(new Map());
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(600);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [databases, setDatabases] = useState<[string, number][]>([]);
  const [stats, setStats] = useState<DbStats | null>(null);
  const [importing, setImporting] = useState<ImportProgress | null>(null);
  const [importLabel, setImportLabel] = useState<string | null>(null);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [unindexed, setUnindexed] = useState(0);
  const [reindexing, setReindexing] = useState<ReindexProgress | null>(null);
  const abort = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loading = useRef(new Set<number>());
  const generation = useRef(0);
  const newTab = useApp((s) => s.newTab);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    if (isDesktop && !dbPath) activeDbPath().catch((e) => setError(String(e)));
  }, [dbPath]);

  const reloadMeta = useCallback(async () => {
    if (!dbPath) return;
    try {
      const [c, d, s, u] = await Promise.all([
        backend.dbCollections(dbPath),
        backend.dbList(),
        backend.dbStats(dbPath),
        backend.dbUnindexedCount(dbPath),
      ]);
      setCollections(c);
      setDatabases(d);
      setStats(s);
      setUnindexed(u);
    } catch (e) {
      setError(String(e));
    }
  }, [dbPath]);

  useEffect(() => {
    reloadMeta();
  }, [reloadMeta, version]);

  // A collection that no longer exists (deleted, or another database) falls back to all games.
  useEffect(() => {
    if (typeof scope === "number" && !collections.some((c) => c.id === scope)) setScope("all");
  }, [collections, scope]);

  const query = useCallback(
    (offset: number): GameQuery => ({
      text,
      result: result || undefined,
      favorites: scope === "favorites",
      collectionId: typeof scope === "number" ? scope : undefined,
      positionHash: positionFilter?.hash,
      sort,
      desc,
      offset,
      limit: PAGE,
    }),
    [text, result, scope, sort, desc, positionFilter],
  );

  const loadPage = useCallback(
    async (page: number, gen: number) => {
      if (!dbPath || loading.current.has(page)) return;
      loading.current.add(page);
      try {
        const t0 = performance.now();
        const res = await backend.dbQuery(dbPath, query(page * PAGE));
        if (gen !== generation.current) return;
        if (page === 0) setElapsed(performance.now() - t0);
        setTotal(res.total);
        setPages((p) => new Map(p).set(page, res.rows));
        setError(null);
      } catch (e) {
        setError(String(e));
      } finally {
        loading.current.delete(page);
      }
    },
    [dbPath, query],
  );

  // Reset when the query or the database changes.
  useEffect(() => {
    const gen = ++generation.current;
    loading.current.clear();
    setPages(new Map());
    setSelected(null);
    const t = window.setTimeout(() => loadPage(0, gen), text ? 150 : 0);
    return () => window.clearTimeout(t);
  }, [loadPage, text, version]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - 10);
  const last = Math.min(total, Math.ceil((scrollTop + height) / ROW_H) + 10);
  useEffect(() => {
    for (let p = Math.floor(first / PAGE); p <= Math.floor(Math.max(first, last - 1) / PAGE); p++) {
      if (!pages.has(p)) loadPage(p, generation.current);
    }
  }, [first, last, pages, loadPage]);

  const rowAt = (i: number): GameRow | undefined => pages.get(Math.floor(i / PAGE))?.[i % PAGE];

  const openGame = async (row: GameRow) => {
    if (!dbPath) return;
    try {
      const pgn = await backend.dbGet(dbPath, row.id);
      const [g] = Game.fromPgn(pgn);
      if (!g) throw new Error("Stored game could not be read");
      newTab(g, { dbId: row.id, dbPath, atEnd: false });
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const refresh = () => dbChanged();

  const toggleFav = async (row: GameRow) => {
    if (!dbPath) return;
    await backend.dbFavorite(dbPath, row.id, !row.favorite);
    const gen = ++generation.current;
    loading.current.clear();
    setPages(new Map());
    loadPage(0, gen);
  };

  const remove = async (row: GameRow) => {
    if (!dbPath) return;
    const ok = await confirmDialog("Delete game", `Delete ${row.white || "?"} – ${row.black || "?"} from the database? This cannot be undone.`, "Delete", true);
    if (!ok) return;
    await backend.dbDelete(dbPath, [row.id]);
    refresh();
  };

  // ---- Database-level actions -------------------------------------------------

  const importOnline = async (r: OnlineResult, site: OnlineSite, username: string) => {
    setOnlineOpen(false);
    if (!dbPath) return;
    const ctl = new AbortController();
    abort.current = ctl;
    const collectionId = typeof scope === "number" ? scope : null;
    setImportLabel(`${SITE_NAME[site]} · ${username}`);
    try {
      if (!r.games) {
        toast(`No new completed games for ${username} on ${SITE_NAME[site]}${r.skipped ? ` (${r.skipped} left out by the filters or variants)` : ""}`, "info");
        rememberImport(site, username, r.startedMs);
        return;
      }
      const final = await importPgnFile(dbPath, r.path, { skipDuplicates: true, collectionId, source: site }, setImporting, ctl.signal);
      setImporting(final);
      if (!final.failure && !final.cancelled) rememberImport(site, username, r.startedMs);
    } finally {
      abort.current = null;
      backend.onlineDiscard(r.path).catch(() => {});
      refresh();
    }
  };

  const runImport = async () => {
    if (!dbPath) return;
    const picked = await open({ multiple: true, title: "Import PGN files", filters: [{ name: "PGN", extensions: ["pgn"] }, { name: "All files", extensions: ["*"] }] });
    if (!picked) return;
    const files = Array.isArray(picked) ? picked : [picked];
    setImportLabel(null);
    const ctl = new AbortController();
    abort.current = ctl;
    const collectionId = typeof scope === "number" ? scope : null;
    for (const file of files) {
      if (ctl.signal.aborted) break;
      const final = await importPgnFile(dbPath, file, { skipDuplicates: true, collectionId, source: "pgn" }, setImporting, ctl.signal);
      setImporting(final);
      if (final.failure) break;
    }
    abort.current = null;
    refresh();
  };

  const newDatabase = async () => {
    const name = await promptText("New database", "", { placeholder: "Name, e.g. Tournament prep" });
    if (!name?.trim()) return;
    const dir = (await backend.appPaths()).databases;
    const safe = name.trim().replace(/[\\/:*?"<>|]+/g, "-");
    const path = `${dir}\\${safe}.chessfuly.db`;
    if (databases.some(([p]) => p.toLowerCase() === path.toLowerCase())) return toast("A database with that name already exists", "error");
    await backend.dbStats(path); // creates the file with the schema
    setActiveDb(path);
    toast(`Created ${safe}`, "success");
  };

  const openDatabaseFile = async () => {
    const picked = await open({ multiple: false, title: "Open a Chessfuly database", filters: [{ name: "Chessfuly database", extensions: ["db"] }] });
    if (!picked || Array.isArray(picked)) return;
    try {
      await backend.dbStats(picked);
      setActiveDb(picked);
    } catch (e) {
      toast(`Not a Chessfuly database: ${e}`, "error");
    }
  };

  const exportPgn = async () => {
    if (!dbPath || !total) return;
    const filtered = !!(positionFilter || text || result || scope !== "all");
    const dest = await save({
      title: filtered ? `Export ${plural(total, "game")} (current filter)` : `Export all ${plural(total, "game")}`,
      defaultPath: `${dbName(dbPath)}${filtered ? " (filtered)" : ""}.pgn`,
      filters: [{ name: "PGN", extensions: ["pgn"] }],
    });
    if (!dest) return;
    try {
      const t0 = performance.now();
      const { offset: _o, limit: _l, ...q } = query(0);
      // The save dialog has already asked before replacing an existing file.
      const n = await backend.dbExportPgn(dbPath, q, dest, true);
      const secs = (performance.now() - t0) / 1000;
      toast(`Exported ${plural(n, "game")} in ${secs.toFixed(1)} s`, "success");
      backend.log("info", `export ${dbPath} -> ${dest}: ${n} games in ${secs.toFixed(1)} s`);
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const backup = async () => {
    if (!dbPath) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = await save({ title: "Back up database", defaultPath: `${dbName(dbPath)} backup ${stamp}.chessfuly.db`, filters: [{ name: "Chessfuly database", extensions: ["db"] }] });
    if (!dest) return;
    try {
      const t0 = performance.now();
      await backend.dbBackup(dbPath, dest);
      toast(`Backup written in ${((performance.now() - t0) / 1000).toFixed(1)} s`, "success");
      backend.log("info", `backup ${dbPath} -> ${dest}`);
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const merge = async () => {
    if (!dbPath) return;
    const picked = await open({ multiple: false, title: "Merge another database into this one", filters: [{ name: "Chessfuly database", extensions: ["db"] }] });
    if (!picked || Array.isArray(picked)) return;
    try {
      const r = await backend.dbMerge(dbPath, picked);
      toast(`Merged ${r.inserted.toLocaleString()} games (${r.duplicates.toLocaleString()} already here) in ${(r.ms / 1000).toFixed(1)} s`, "success");
      refresh();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const removeDuplicates = async () => {
    if (!dbPath || !stats?.duplicates) return;
    const ok = await confirmDialog(
      "Remove duplicates",
      `${stats.duplicates.toLocaleString()} games are exact copies (same players, date, result and moves) of another game. Keep the oldest copy of each and delete the rest? This cannot be undone; make a backup first if unsure.`,
      "Remove duplicates",
      true,
    );
    if (!ok) return;
    const n = await backend.dbRemoveDuplicates(dbPath);
    toast(`Removed ${n.toLocaleString()} duplicates`, "success");
    refresh();
  };

  const reindex = async () => {
    if (!dbPath) return;
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const r = await reindexDatabase(dbPath, setReindexing, ctl.signal);
      toast(`Indexed ${plural(r.done - r.failed, "game")}${r.failed ? ` (${r.failed} could not be read)` : ""}`, r.failed ? "error" : "success");
    } catch (e) {
      toast(String(e), "error");
    } finally {
      abort.current = null;
      setReindexing(null);
      refresh();
    }
  };

  const newCollection = async () => {
    if (!dbPath) return;
    const name = await promptText("New collection", "", { placeholder: "Collection name" });
    if (!name?.trim()) return;
    const id = await backend.dbCollectionCreate(dbPath, name);
    await reloadMeta();
    setScope(id);
  };

  const renameCollection = async (c: Collection) => {
    if (!dbPath) return;
    const name = await promptText("Rename collection", c.name);
    if (!name?.trim()) return;
    await backend.dbCollectionRename(dbPath, c.id, name);
    reloadMeta();
  };

  const deleteCollection = async (c: Collection) => {
    if (!dbPath) return;
    const ok = await confirmDialog("Delete collection", `Delete the collection "${c.name}"? Its ${c.games.toLocaleString()} games stay in the database.`, "Delete collection", true);
    if (!ok) return;
    await backend.dbCollectionDelete(dbPath, c.id);
    setScope("all");
    refresh();
  };

  const moveToCollection = async (row: GameRow, collection: number | null) => {
    if (!dbPath) return;
    await backend.dbSetCollection(dbPath, [row.id], collection);
    refresh();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!total || (e.target as HTMLElement).tagName === "INPUT") return;
    const cur = selected ?? -1;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.min(total - 1, cur + 1);
      setSelected(next);
      ensureVisible(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.max(0, cur - 1);
      setSelected(next);
      ensureVisible(next);
    } else if (e.key === "Enter" && cur >= 0) {
      const r = rowAt(cur);
      if (r) openGame(r);
    } else if (e.key === "Delete" && cur >= 0) {
      const r = rowAt(cur);
      if (r) remove(r);
    }
  };

  const ensureVisible = (i: number) => {
    const el = listRef.current;
    if (!el) return;
    if (i * ROW_H < el.scrollTop) el.scrollTop = i * ROW_H;
    else if ((i + 1) * ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW_H - el.clientHeight;
  };

  if (!isDesktop) {
    return (
      <div className="workspace pad">
        <h1 className="ws-title">Games</h1>
        <p className="muted">The local game database is available in the Chessfuly desktop app.</p>
      </div>
    );
  }

  const rows = [];
  for (let i = first; i < last; i++) {
    const r = rowAt(i);
    rows.push(
      <div
        key={i}
        className={"g-row" + (selected === i ? " sel" : "")}
        style={{ transform: `translateY(${i * ROW_H}px)` }}
        onClick={() => setSelected(i)}
        onDoubleClick={() => r && openGame(r)}
        role="row"
        aria-selected={selected === i}
      >
        {r ? (
          <>
            <span className="c-fav">
              <button
                className={"fav-btn" + (r.favorite ? " on" : "")}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFav(r);
                }}
                aria-label={r.favorite ? "Remove favourite" : "Add favourite"}
              >
                <Icon name="star" size={14} />
              </button>
            </span>
            <span className="c-player">
              {r.white || "?"} {r.whiteElo ? <em>{r.whiteElo}</em> : null}
            </span>
            <span className="c-player">
              {r.black || "?"} {r.blackElo ? <em>{r.blackElo}</em> : null}
            </span>
            <span className={"c-result r" + r.result.replace(/[^0-9]/g, "")}>{r.result === "1/2-1/2" ? "½-½" : r.result}</span>
            <span className="c-date">{r.date.replace(/\.\?\?/g, "")}</span>
            <span className="c-eco">{r.eco}</span>
            <span className="c-event">{r.event}</span>
            <span className="c-moves">{Math.ceil(r.plyCount / 2)}</span>
          </>
        ) : (
          <span className="muted">…</span>
        )}
      </div>,
    );
  }

  const selRow = selected !== null ? rowAt(selected) : undefined;
  const scopeLabel = scope === "all" ? "All games" : scope === "favorites" ? "Favourites" : (collections.find((c) => c.id === scope)?.name ?? "Collection");

  return (
    <div className="workspace games-split" onKeyDown={onKey}>
      <aside className="db-side" aria-label="Databases and collections">
        <div className="db-side-head">Database</div>
        <select className="input" value={dbPath ?? ""} onChange={(e) => setActiveDb(e.target.value)} aria-label="Active database">
          {dbPath && !databases.some(([p]) => p === dbPath) && <option value={dbPath}>{dbName(dbPath)}</option>}
          {databases.map(([p]) => (
            <option key={p} value={p}>
              {dbName(p)}
            </option>
          ))}
        </select>
        <div className="btn-row tight">
          <button className="btn small" onClick={newDatabase}>
            <Icon name="plus" size={13} /> New
          </button>
          <button className="btn small" onClick={openDatabaseFile}>
            <Icon name="open" size={13} /> Open file…
          </button>
        </div>
        {stats && (
          <div className="muted small db-stats">
            {plural(stats.games, "game")} · {fmtBytes(stats.fileBytes)}
            <br />
            {stats.positions.toLocaleString()} indexed positions
          </div>
        )}

        <div className="db-side-head">Games</div>
        <nav className="db-scopes">
          <button className={"db-scope" + (scope === "all" ? " on" : "")} onClick={() => setScope("all")}>
            <Icon name="database" size={14} /> All games
          </button>
          <button className={"db-scope" + (scope === "favorites" ? " on" : "")} onClick={() => setScope("favorites")}>
            <Icon name="star" size={14} /> Favourites
          </button>
        </nav>
        <div className="db-side-head">
          Collections
          <button className="icon-btn" onClick={newCollection} aria-label="New collection" title="New collection">
            <Icon name="plus" size={14} />
          </button>
        </div>
        <nav className="db-scopes">
          {collections.length === 0 && <div className="muted small">No collections yet.</div>}
          {collections.map((c) => (
            <div key={c.id} className={"db-scope" + (scope === c.id ? " on" : "")}>
              <button className="db-scope-main" onClick={() => setScope(c.id)}>
                {c.name} <span className="muted small">{c.games.toLocaleString()}</span>
              </button>
              <button className="icon-btn" onClick={() => renameCollection(c)} aria-label={`Rename ${c.name}`} title="Rename">
                <Icon name="edit" size={13} />
              </button>
              <button className="icon-btn" onClick={() => deleteCollection(c)} aria-label={`Delete ${c.name}`} title="Delete collection (games are kept)">
                <Icon name="trash" size={13} />
              </button>
            </div>
          ))}
        </nav>

        <div className="db-side-head">Maintenance</div>
        <div className="db-actions">
          {unindexed > 0 && (
            <button
              className="btn small primary"
              disabled={!!reindexing}
              onClick={reindex}
              title="Games saved before the position index existed are not found by position search or the explorer until indexed"
            >
              {reindexing
                ? `Indexing ${reindexing.done.toLocaleString()} / ${reindexing.total.toLocaleString()}…`
                : `Index ${plural(unindexed, "game")}`}
            </button>
          )}
          <button className="btn small" onClick={exportPgn} disabled={!total} title="Export the games in the list (with the current search and filters) as one PGN file">
            <Icon name="save" size={13} /> Export PGN…
          </button>
          <button className="btn small" onClick={backup}>
            <Icon name="save" size={13} /> Back up…
          </button>
          <button className="btn small" onClick={merge}>
            <Icon name="database" size={13} /> Merge database…
          </button>
          <button className="btn small" disabled={!stats?.duplicates} onClick={removeDuplicates}>
            <Icon name="trash" size={13} /> Remove duplicates{stats?.duplicates ? ` (${stats.duplicates.toLocaleString()})` : ""}
          </button>
          {dbPath && (
            <button className="btn small ghost" onClick={() => backend.reveal(dbPath)}>
              Show in Explorer
            </button>
          )}
        </div>
      </aside>

      <div className="games">
        <div className="ws-head">
          <h1 className="ws-title">{scopeLabel}</h1>
          <span className="muted small">
            {dbPath ? dbName(dbPath) : ""} · {plural(total, "game")}{elapsed !== null ? ` · query ${elapsed.toFixed(0)} ms` : ""}
          </span>
          <span className="spacer" />
          <div className="search">
            <Icon name="search" size={15} />
            <input className="input" placeholder="Search players, events, openings…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search games" />
          </div>
          <select className="input" value={result} onChange={(e) => setResult(e.target.value)} aria-label="Filter by result">
            <option value="">All results</option>
            <option value="1-0">1-0</option>
            <option value="0-1">0-1</option>
            <option value="1/2-1/2">½-½</option>
            <option value="*">Unfinished</option>
          </select>
          <button className="btn small" onClick={() => setOnlineOpen(true)} disabled={!!importing && !importing.done} title="Import completed games from Lichess or Chess.com">
            <Icon name="database" size={14} /> Online account…
          </button>
          <button className="btn primary small" onClick={runImport} disabled={!!importing && !importing.done}>
            <Icon name="open" size={14} /> Import PGN…
          </button>
        </div>
        {positionFilter && (
          <div className="filter-chip-row">
            <span className="filter-chip">
              Reached the position after {positionFilter.label}
              <button className="icon-btn" onClick={() => useDb.setState({ positionFilter: null })} aria-label="Clear position filter">
                <Icon name="close" size={12} />
              </button>
            </span>
            <span className="muted small">Searches the first 30 moves of each game.</span>
          </div>
        )}
        {error && <div className="err pad-x">{error}</div>}
        <div className="g-table" role="grid" aria-rowcount={total}>
          <div className="g-head" role="row">
            {COLUMNS.map((c, i) => (
              <button
                key={i}
                className={c.cls + (c.key && sort === c.key ? " sorted" : "")}
                disabled={!c.key}
                onClick={() => {
                  if (!c.key) return;
                  if (sort === c.key) setDesc(!desc);
                  else {
                    setSort(c.key);
                    setDesc(c.key === "updated" || c.key === "date");
                  }
                }}
              >
                {c.label}
                {c.key && sort === c.key ? (desc ? " ↓" : " ↑") : ""}
              </button>
            ))}
          </div>
          <div className="g-body" ref={listRef} tabIndex={0} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}>
            <div style={{ height: total * ROW_H, position: "relative" }}>{rows}</div>
            {!total && !error && (
              <div className="empty-hint">
                {!pages.has(0)
                  ? "Loading…"
                  : positionFilter || text || result || scope !== "all"
                  ? "No games match."
                  : "No games yet. Import PGN files, save a game from the analysis board (Ctrl+S), or use Online account… to import completed games from Lichess or Chess.com."}
              </div>
            )}
          </div>
        </div>
        {selRow && (
          <div className="g-actions">
            <span className="muted small">
              {selRow.white || "?"} – {selRow.black || "?"} · {selRow.event || "no event"} {selRow.site ? `· ${selRow.site}` : ""}
            </span>
            <span className="spacer" />
            {collections.length > 0 && (
              <select
                className="input"
                value=""
                aria-label="Add to collection"
                onChange={(e) => {
                  const v = e.target.value;
                  if (v) moveToCollection(selRow, v === "none" ? null : Number(v));
                }}
              >
                <option value="">Move to collection…</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="none">No collection</option>
              </select>
            )}
            <button className="btn small primary" onClick={() => openGame(selRow)}>
              Open
            </button>
            <button className="btn small danger" onClick={() => remove(selRow)}>
              <Icon name="trash" size={14} /> Delete
            </button>
          </div>
        )}
      </div>
      {importing && <ImportDialog p={importing} label={importLabel} onCancel={() => abort.current?.abort()} onClose={() => setImporting(null)} />}
      {onlineOpen && <OnlineImportDialog onClose={() => setOnlineOpen(false)} onDownloaded={importOnline} />}
    </div>
  );
}

function ImportDialog({ p, label, onCancel, onClose }: { p: ImportProgress; label?: string | null; onCancel: () => void; onClose: () => void }) {
  const pct = p.size ? Math.min(100, (p.bytes / p.size) * 100) : 0;
  const secs = p.elapsedMs / 1000;
  const rate = secs > 0.2 ? Math.round(p.games / secs) : 0;
  const name = label ?? p.file.split(/[\\/]/).pop();
  return (
    <Modal
      title={p.done ? (p.failure ? "Import stopped" : p.cancelled ? "Import cancelled" : "Import finished") : p.indexing ? "Building search indexes…" : `Importing ${name}`}
      onClose={p.done ? onClose : () => {}}
    >
      <div className="modal-body import-box">
        <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <div className="kv">
          <span>{label ? "Source" : "File"}</span>
          <span className={label ? "small" : "mono small"}>{name}</span>
          <span>Read</span>
          <span>
            {fmtBytes(p.bytes)} of {fmtBytes(p.size)} ({pct.toFixed(0)}%)
          </span>
          <span>Games read</span>
          <span>
            {p.games.toLocaleString()}
            {rate ? ` · ${rate.toLocaleString()} games/s` : ""}
          </span>
          <span>Added</span>
          <span>{p.inserted.toLocaleString()}</span>
          <span>Skipped duplicates</span>
          <span>{p.duplicates.toLocaleString()}</span>
          <span>Rejected</span>
          <span className={p.errorCount ? "err" : ""}>{p.errorCount.toLocaleString()}</span>
          <span>Time</span>
          <span>
            {secs.toFixed(1)} s · {importWorkers()} parallel workers
            {p.indexMs != null ? ` · indexes rebuilt in ${(p.indexMs / 1000).toFixed(1)} s` : ""}
          </span>
        </div>
        {p.failure && <div className="err small">{p.failure}</div>}
        {p.cancelled && <div className="muted small">Games added before cancelling stay in the database.</div>}
        {p.errors.length > 0 && (
          <details className="import-errors">
            <summary>
              {p.errorCount.toLocaleString()} game{p.errorCount === 1 ? "" : "s"} could not be read{p.errorCount > p.errors.length ? ` (first ${p.errors.length} shown)` : ""}
            </summary>
            <ul>
              {p.errors.map((e, i) => (
                <li key={i}>
                  Game {e.game.toLocaleString()}
                  {e.white || e.black ? ` (${e.white ?? "?"} – ${e.black ?? "?"})` : ""}: {e.message}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="modal-foot">
        <span className="spacer" />
        {p.done ? (
          <button className="btn primary" onClick={onClose}>
            Close
          </button>
        ) : (
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </Modal>
  );
}
