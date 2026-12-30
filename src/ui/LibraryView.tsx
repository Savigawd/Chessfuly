import { useEffect, useMemo, useState } from "react";
import { COLLECTIONS, LEGENDS, LIBRARY, displayName, hasPlayer, libraryPgn, replay, year, type CollectionId, type LibraryGame } from "../library";
import { identifyOpening, loadOpenings, type OpeningInfo } from "../chess/openings";
import { openPgnText } from "../actions";
import { Board } from "./Board";
import { Icon } from "./Icon";

type Sort = "oldest" | "newest" | "shortest";

/** Opening family for the filter: the part of the name before the first colon. */
const family = (o?: OpeningInfo) => (o ? o.name.split(":")[0].trim() : "Other");

function resultLabel(r: string) {
  return r === "1/2-1/2" ? "½–½" : r.replace("-", "–");
}

export function LibraryView() {
  const [openings, setOpenings] = useState<Map<string, OpeningInfo | undefined>>(new Map());
  const [collection, setCollection] = useState<CollectionId | "all">("all");
  const [query, setQuery] = useState("");
  const [player, setPlayer] = useState("");
  const [opening, setOpening] = useState("");
  const [sort, setSort] = useState<Sort>("oldest");
  const [selected, setSelected] = useState<string>(LIBRARY[0].id);

  useEffect(() => {
    let alive = true;
    loadOpenings()
      .then((t) => {
        if (!alive) return;
        const m = new Map<string, OpeningInfo | undefined>();
        for (const g of LIBRARY) m.set(g.id, g.opening ? { ...g.opening, ply: 0 } : identifyOpening(replay(g), t));
        setOpenings(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const families = useMemo(() => [...new Set(LIBRARY.map((g) => family(openings.get(g.id))))].sort(), [openings]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = LIBRARY.filter((g) => {
      if (collection !== "all" && !g.collections.includes(collection)) return false;
      if (player && !hasPlayer(g, player)) return false;
      const o = openings.get(g.id);
      if (opening && family(o) !== opening) return false;
      if (!q) return true;
      return [g.title, g.white, g.black, g.event, g.site, g.date, g.description, o?.name, o?.eco].join(" ").toLowerCase().includes(q);
    });
    const plies = (g: LibraryGame) => g.moves.split(" ").length;
    out.sort((a, b) => (sort === "oldest" ? year(a) - year(b) : sort === "newest" ? year(b) - year(a) : plies(a) - plies(b)));
    return out;
  }, [collection, player, opening, query, sort, openings]);

  const current = LIBRARY.find((g) => g.id === selected) ?? list[0];
  const filtered = collection !== "all" || player || opening || query;

  return (
    <div className="workspace library">
      <nav className="lib-nav" aria-label="Collections">
        <h1 className="ws-title">Library</h1>
        <p className="lib-sub">{LIBRARY.length} landmark games, each checked move by move against its source.</p>
        <button className={"lib-col" + (collection === "all" ? " on" : "")} onClick={() => setCollection("all")}>
          <span>All games</span>
          <em>{LIBRARY.length}</em>
        </button>
        {COLLECTIONS.map((c) => (
          <button key={c.id} className={"lib-col" + (collection === c.id ? " on" : "")} onClick={() => setCollection(c.id)} title={c.blurb}>
            <span>{c.name}</span>
            <em>{LIBRARY.filter((g) => g.collections.includes(c.id)).length}</em>
          </button>
        ))}
        <div className="lib-legends">
          <div className="eyebrow">Players</div>
          <div className="chip-row">
            {LEGENDS.map((p) => (
              <button key={p} className={"chip" + (player === p ? " on" : "")} onClick={() => setPlayer(player === p ? "" : p)} aria-pressed={player === p}>
                {p}
              </button>
            ))}
          </div>
        </div>
      </nav>

      <section className="lib-main">
        <div className="lib-filters">
          <div className="search">
            <Icon name="search" size={15} />
            <input className="input" placeholder="Search players, events, openings…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the library" />
          </div>
          <select className="input" value={opening} onChange={(e) => setOpening(e.target.value)} aria-label="Opening">
            <option value="">All openings</option>
            {families.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <select className="input" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
            <option value="shortest">Shortest first</option>
          </select>
        </div>
        <div className="lib-meta muted small">
          {collection !== "all" && <span>{COLLECTIONS.find((c) => c.id === collection)!.blurb} · </span>}
          {list.length} {list.length === 1 ? "game" : "games"}
          {filtered && (
            <button
              className="link-btn"
              onClick={() => {
                setCollection("all");
                setPlayer("");
                setOpening("");
                setQuery("");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="lib-list" role="listbox" aria-label="Games">
          {list.map((g) => {
            const o = openings.get(g.id);
            return (
              <button key={g.id} role="option" aria-selected={current?.id === g.id} className={"lib-card" + (current?.id === g.id ? " on" : "")} onClick={() => setSelected(g.id)} onDoubleClick={() => openPgnText(libraryPgn(g), g.title)}>
                <span className="lib-year">{year(g) || "—"}</span>
                <span className="lib-card-body">
                  <span className="lib-title">{g.title}</span>
                  <span className="lib-players">
                    {displayName(g.white)} <i>vs</i> {displayName(g.black)}
                  </span>
                  <span className="lib-line muted">
                    {g.event}
                    {o ? ` · ${o.eco} ${family(o)}` : ""}
                  </span>
                </span>
                <span className={"result-pill r-" + (g.result === "1-0" ? "w" : g.result === "0-1" ? "b" : "d")}>{resultLabel(g.result)}</span>
              </button>
            );
          })}
          {!list.length && <div className="empty-hint">No games match these filters.</div>}
        </div>
      </section>

      {current && <GameDetail key={current.id} g={current} opening={openings.get(current.id)} />}
    </div>
  );
}

function GameDetail({ g, opening }: { g: LibraryGame; opening?: OpeningInfo }) {
  const positions = useMemo(() => replay(g), [g]);
  const sans = useMemo(() => g.moves.split(" "), [g]);
  const [ply, setPly] = useState(positions.length - 1);
  const pos = positions[ply];
  const last = ply > 0 ? positions[ply - 1].parseSan(sans[ply - 1]) : null;
  const moveLabel = ply === 0 ? "Start" : `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${sans[ply - 1]}`;
  const host = (() => {
    try {
      return new URL(g.source).hostname.replace(/^en\./, "");
    } catch {
      return g.source;
    }
  })();
  return (
    <aside className="lib-detail" aria-label="Game details">
      <div className="lib-detail-board">
        <Board pos={pos} orientation="w" lastMove={last ? { from: last.from, to: last.to } : null} movable={null} />
      </div>
      <div className="lib-scrub">
        <button className="icon-btn" onClick={() => setPly(0)} disabled={ply === 0} aria-label="Start">
          <Icon name="start" size={16} />
        </button>
        <button className="icon-btn" onClick={() => setPly(Math.max(0, ply - 1))} disabled={ply === 0} aria-label="Previous move">
          <Icon name="back" size={16} />
        </button>
        <input className="range" type="range" min={0} max={positions.length - 1} value={ply} onChange={(e) => setPly(+e.target.value)} aria-label="Move" />
        <button className="icon-btn" onClick={() => setPly(Math.min(positions.length - 1, ply + 1))} disabled={ply === positions.length - 1} aria-label="Next move">
          <Icon name="forward" size={16} />
        </button>
        <button className="icon-btn" onClick={() => setPly(positions.length - 1)} disabled={ply === positions.length - 1} aria-label="End">
          <Icon name="end" size={16} />
        </button>
        <span className="lib-ply mono">{moveLabel}</span>
      </div>
      <div className="lib-detail-body">
        <h2>{g.title}</h2>
        <div className="lib-vs">
          <span className="side-dot w" /> {displayName(g.white)}
          {g.whiteElo && <span className="muted"> {g.whiteElo}</span>}
          <span className="lib-res">{resultLabel(g.result)}</span>
          <span className="side-dot b" /> {displayName(g.black)}
          {g.blackElo && <span className="muted"> {g.blackElo}</span>}
        </div>
        <p className="lib-desc">{g.description}</p>
        <dl className="kv">
          <dt>Event</dt>
          <dd>
            {g.event}
            {g.round ? `, round ${g.round}` : ""}
          </dd>
          {g.site && (
            <>
              <dt>Site</dt>
              <dd>{g.site}</dd>
            </>
          )}
          <dt>Date</dt>
          <dd>{(g.date ?? "").replace(/\.\?\?/g, "")}</dd>
          <dt>Opening</dt>
          <dd>{opening ? `${opening.eco} · ${opening.name}` : "—"}</dd>
          <dt>Length</dt>
          <dd>{Math.ceil(sans.length / 2)} moves</dd>
          <dt>Source</dt>
          <dd>
            <a href={g.source} target="_blank" rel="noreferrer">
              {host}
            </a>
          </dd>
        </dl>
        <div className="btn-row">
          <button className="btn primary" onClick={() => openPgnText(libraryPgn(g), g.title)}>
            <Icon name="board" size={16} /> Open in analysis
          </button>
        </div>
      </div>
    </aside>
  );
}
