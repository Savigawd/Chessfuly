import { useEffect, useMemo, useRef, useState } from "react";
import type { Move } from "../chess/core";
import { LIBRARY, displayName, libraryPgn, replay, year } from "../library";
import { POPULAR, lineText, loadCatalogue, openingRequest, tailText, matches, replayLine, type OpeningFamily, type OpeningLine, type Side } from "../openings/data";
import { fetchMasters, fetchMastersPgn, type MastersResult } from "../openings/masters";
import { openPgnText } from "../actions";
import { useApp } from "../state/store";
import { Board } from "./Board";
import { Icon } from "./Icon";

/** Library games indexed by every position they pass through. */
let libIndex: Map<string, string[]> | null = null;
function libraryGamesAt(key: string): string[] {
  if (!libIndex) {
    libIndex = new Map();
    for (const g of LIBRARY) {
      for (const p of replay(g)) {
        const k = p.key();
        const ids = libIndex.get(k) ?? [];
        if (!ids.includes(g.id)) ids.push(g.id);
        libIndex.set(k, ids);
      }
    }
  }
  return libIndex.get(key) ?? [];
}

export function OpeningsView() {
  const [families, setFamilies] = useState<OpeningFamily[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [side, setSide] = useState<Side | "all">("all");
  const [familyName, setFamilyName] = useState("Sicilian Defense");
  const [lineId, setLineId] = useState<number | null>(null);

  useEffect(() => {
    loadCatalogue()
      .then((c) => {
        setFamilies(c.families);
        const want = c.lines.find((l) => l.name === openingRequest.name);
        openingRequest.name = "";
        if (want) {
          setFamilyName(want.family);
          setLineId(want.id);
        }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const shown = useMemo(() => (families ?? []).filter((f) => (side === "all" || f.side === side) && matches(f, query.trim())), [families, side, query]);
  const popular = useMemo(() => (query.trim() ? [] : POPULAR.map((n) => shown.find((f) => f.name === n)).filter((f): f is OpeningFamily => !!f)), [shown, query]);
  // Typing a search jumps to its first match once the typing pauses.
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (!q || !shown.length) return;
    const t = window.setTimeout(() => {
      const f = shown[0];
      const hit = f.name.toLowerCase().includes(q) || f.ecos.some((e) => e.toLowerCase() === q) ? f.lines.find((l) => l.eco.toLowerCase() === q) ?? f.main : f.lines.filter((l) => l.name.toLowerCase().includes(q)).sort((a, b) => a.sans.length - b.sans.length)[0];
      setFamilyName(f.name);
      setLineId(hit?.id ?? null);
    }, 300);
    return () => window.clearTimeout(t);
  }, [query, shown]);

  const family = families?.find((f) => f.name === familyName) ?? shown[0];
  const line = family?.lines.find((l) => l.id === lineId) ?? family?.main;

  if (error) return <div className="workspace"><div className="empty-hint">Could not load the openings: {error}</div></div>;
  if (!families || !family || !line) return <div className="workspace"><div className="empty-hint">Loading openings…</div></div>;

  const total = families.reduce((n, f) => n + f.lines.length, 0);
  const pick = (f: OpeningFamily) => {
    setFamilyName(f.name);
    // A search for a variation name jumps straight to it.
    const q = query.trim().toLowerCase();
    const hit = q && !f.name.toLowerCase().includes(q) ? f.lines.filter((l) => l.name.toLowerCase().includes(q)).sort((a, b) => a.sans.length - b.sans.length)[0] : undefined;
    setLineId(hit ? hit.id : null);
  };
  const famButton = (f: OpeningFamily) => (
    <button key={f.name} className={"lib-col" + (f.name === family.name ? " on" : "")} onClick={() => pick(f)}>
      <span className={"side-dot " + f.side} title={f.side === "w" ? "Played by White" : "Played by Black"} />
      <span>{f.name}</span>
      <em>{f.lines.length}</em>
    </button>
  );

  return (
    <div className="workspace library openings">
      <nav className="lib-nav op-nav" aria-label="Opening families">
        <h1 className="ws-title">Openings</h1>
        <p className="lib-sub">
          {total.toLocaleString()} named lines in {families.length} families, from the open lichess-org/chess-openings list.
        </p>
        <div className="search op-search">
          <Icon name="search" size={15} />
          <input className="input" placeholder="Name, variation or ECO (B90)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search openings" />
        </div>
        <div className="segmented op-side" role="radiogroup" aria-label="Side">
          {(["all", "w", "b"] as const).map((s) => (
            <button key={s} role="radio" aria-checked={side === s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
              {s === "all" ? "All" : s === "w" ? "White" : "Black"}
            </button>
          ))}
        </div>
        {popular.length > 0 && (
          <>
            <div className="eyebrow op-group">Popular</div>
            {popular.map(famButton)}
            <div className="eyebrow op-group">A–Z</div>
          </>
        )}
        {shown.map(famButton)}
        {!shown.length && <div className="empty-hint">No opening matches “{query}”.</div>}
      </nav>

      <section className="lib-main op-main">
        <FamilyHeader f={family} />
        <VariationTree f={family} selected={line.id} onSelect={setLineId} query={query.trim().toLowerCase()} />
      </section>

      <LineDetail key={line.id} f={family} line={line} />
    </div>
  );
}

function FamilyHeader({ f }: { f: OpeningFamily }) {
  const ecoRange = f.ecos.length > 1 ? `${f.ecos[0]}–${f.ecos[f.ecos.length - 1]}` : f.ecos[0];
  return (
    <header className="op-head">
      <div className="op-head-row">
        <h2>{f.name}</h2>
        <span className={"op-badge " + f.side}>{f.side === "w" ? "White's opening" : "Black's defence"}</span>
        <span className="op-badge">{ecoRange}</span>
        <span className="op-badge">{f.lines.length} lines</span>
      </div>
      <div className="op-mainline mono">{lineText(f.main.sans)}</div>
      {f.description && <p className="op-desc">{f.description}</p>}
    </header>
  );
}

function VariationTree({ f, selected, onSelect, query }: { f: OpeningFamily; selected: number; onSelect: (id: number) => void; query: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, OpeningLine[]>();
    for (const l of f.lines) {
      const k = l.variation || "Main line";
      const list = m.get(k) ?? [];
      list.push(l);
      m.set(k, list);
    }
    return [...m];
  }, [f]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const selectedGroup = f.lines.find((l) => l.id === selected)?.variation || "Main line";
  const sel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    sel.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <div className="lib-list op-tree" role="tree" aria-label={`${f.name} variations`}>
      {groups.map(([name, lines]) => {
        const hit = query && lines.some((l) => l.name.toLowerCase().includes(query));
        const expanded = open.has(name) || name === selectedGroup || !!hit || groups.length === 1;
        const head = lines[0];
        return (
          <div key={name} className={"op-group-box" + (expanded ? " open" : "")} role="treeitem" aria-expanded={expanded}>
            <button
              className={"op-var" + (head.id === selected ? " on" : "")}
              ref={head.id === selected ? sel : undefined}
              onClick={() => {
                onSelect(head.id);
                setOpen((s) => new Set(s).add(name));
              }}
            >
              <span className="op-eco mono">{head.eco}</span>
              <span className="op-var-name">{name}</span>
              <span className="op-var-moves mono muted">{head.id === f.main.id ? lineText(head.sans) : tailText(head.sans, f.main.sans)}</span>
              {lines.length > 1 && (
                <span
                  className="op-toggle"
                  role="button"
                  aria-label={expanded ? "Collapse" : "Expand"}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen((s) => {
                      const n = new Set(s);
                      if (n.has(name)) n.delete(name);
                      else n.add(name);
                      return n;
                    });
                  }}
                >
                  {lines.length - 1}
                  <Icon name="chevron" size={14} />
                </span>
              )}
            </button>
            {expanded &&
              lines.slice(1).map((l) => (
                <button key={l.id} ref={l.id === selected ? sel : undefined} className={"op-sub" + (l.id === selected ? " on" : "")} onClick={() => onSelect(l.id)}>
                  <span className="op-eco mono">{l.eco}</span>
                  <span className="op-var-name">{l.sub || l.variation || l.name}</span>
                  <span className="op-var-moves mono muted">{tailText(l.sans, head.sans)}</span>
                </button>
              ))}
          </div>
        );
      })}
    </div>
  );
}

function LineDetail({ f, line }: { f: OpeningFamily; line: OpeningLine }) {
  const { positions, moves } = useMemo(() => replayLine(line.sans), [line]);
  const end = positions.length - 1;
  const [ply, setPly] = useState(end);
  const [training, setTraining] = useState(false);
  const [hint, setHint] = useState(false);
  const [misses, setMisses] = useState(0);
  const toast = useApp((s) => s.toast);
  const pos = positions[ply];
  const last = ply > 0 ? moves[ply - 1] : null;
  const you = f.side;

  // Trainer: the opponent's moves play themselves.
  useEffect(() => {
    if (!training || ply >= end || pos.turn === you) return;
    const t = window.setTimeout(() => setPly((p) => p + 1), 450);
    return () => window.clearTimeout(t);
  }, [training, ply, end, pos, you]);
  useEffect(() => {
    if (training && ply === end) toast(misses ? `Line complete, with ${misses} wrong ${misses === 1 ? "try" : "tries"}.` : "Line complete, no mistakes!", "success");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training, ply === end]);

  const startTraining = () => {
    setTraining(true);
    setMisses(0);
    setHint(false);
    setPly(0);
  };
  const onMove = (m: Move) => {
    const want = moves[ply];
    if (want && m.from === want.from && m.to === want.to && (m.promotion ?? null) === (want.promotion ?? null)) {
      setHint(false);
      setPly(ply + 1);
    } else {
      setMisses((n) => n + 1);
      toast(`${pos.san(m)} is not the move of this line. Try again.`, "error");
    }
  };

  const openInAnalysis = () => {
    const pgn = `[Event "${line.name}"]\n[ECO "${line.eco}"]\n[Opening "${line.name}"]\n[Result "*"]\n\n${lineText(line.sans)} *\n`;
    openPgnText(pgn, line.name);
  };

  const label = ply === 0 ? "Start" : `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${line.sans[ply - 1]}`;
  const canMove = training && ply < end && pos.turn === you;

  return (
    <aside className="lib-detail op-detail" aria-label="Line">
      <div className="lib-detail-board">
        <Board
          pos={pos}
          orientation={you}
          lastMove={last ? { from: last.from, to: last.to } : null}
          movable={canMove ? you : null}
          onMove={onMove}
          marks={hint && canMove ? [{ sq: moves[ply].from, color: "rgba(124, 92, 255, 0.55)" }] : []}
        />
      </div>
      <div className="lib-scrub">
        <button className="icon-btn" onClick={() => setPly(0)} disabled={training || ply === 0} aria-label="Start">
          <Icon name="start" size={16} />
        </button>
        <button className="icon-btn" onClick={() => setPly(Math.max(0, ply - 1))} disabled={training || ply === 0} aria-label="Previous move">
          <Icon name="back" size={16} />
        </button>
        <input className="range" type="range" min={0} max={end} value={ply} onChange={(e) => setPly(+e.target.value)} disabled={training} aria-label="Move" />
        <button className="icon-btn" onClick={() => setPly(Math.min(end, ply + 1))} disabled={training || ply === end} aria-label="Next move">
          <Icon name="forward" size={16} />
        </button>
        <button className="icon-btn" onClick={() => setPly(end)} disabled={training || ply === end} aria-label="End">
          <Icon name="end" size={16} />
        </button>
        <span className="lib-ply mono">{label}</span>
      </div>

      <div className="op-line-head">
        <span className="op-eco mono">{line.eco}</span>
        <h3>{line.name}</h3>
      </div>
      <div className="op-moves" aria-label="Moves of the line">
        {line.sans.map((s, i) => (
          <button key={i} className={"op-ply" + (i + 1 === ply ? " on" : "") + (i + 1 > ply && training ? " hidden" : "")} onClick={() => !training && setPly(i + 1)} disabled={training}>
            {i % 2 === 0 && <em>{i / 2 + 1}.</em>}
            {i + 1 > ply && training ? "?" : s}
          </button>
        ))}
      </div>

      <div className="btn-row">
        {training ? (
          <>
            <button className="btn" onClick={() => setHint(true)} disabled={!canMove}>
              <Icon name="bulb" size={16} /> Hint
            </button>
            <button className="btn" onClick={startTraining}>
              <Icon name="undo" size={16} /> Restart
            </button>
            <button className="btn" onClick={() => setTraining(false)}>
              <Icon name="close" size={16} /> Stop
            </button>
          </>
        ) : (
          <>
            <button className="btn primary" onClick={startTraining} title={`Play ${you === "w" ? "White" : "Black"}'s moves of this line from memory`}>
              <Icon name="target" size={16} /> Practice as {you === "w" ? "White" : "Black"}
            </button>
            <button className="btn" onClick={openInAnalysis}>
              <Icon name="board" size={16} /> Analyze
            </button>
          </>
        )}
      </div>
      {training && <p className="muted small op-train-note">{canMove ? "Your move: play the next move of the line on the board." : ply === end ? "Done. Restart to drill it again." : "Opponent to move…"}</p>}

      <LibraryGames posKey={pos.key()} />
      <Masters ucis={moves.slice(0, ply).map((m) => positions[0].toUci(m))} />
    </aside>
  );
}

function LibraryGames({ posKey }: { posKey: string }) {
  const ids = libraryGamesAt(posKey);
  if (!ids.length) return null;
  return (
    <section className="op-section">
      <div className="eyebrow">Famous games from the library</div>
      {ids.map((id) => {
        const g = LIBRARY.find((x) => x.id === id)!;
        return (
          <button key={id} className="op-game" onClick={() => openPgnText(libraryPgn(g), g.title)} title="Open in analysis">
            <span className="op-game-main">
              <b>{g.title}</b>
              <span className="muted">
                {displayName(g.white)} – {displayName(g.black)} · {year(g) || "—"}
              </span>
            </span>
            <span className={"result-pill r-" + (g.result === "1-0" ? "w" : g.result === "0-1" ? "b" : "d")}>{g.result === "1/2-1/2" ? "½–½" : g.result.replace("-", "–")}</span>
          </button>
        );
      })}
    </section>
  );
}

function Masters({ ucis }: { ucis: string[] }) {
  const key = ucis.join(",");
  const [res, setRes] = useState<{ key: string; data?: MastersResult; error?: string } | null>(null);
  const [opening, setOpening] = useState("");
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(() => {
      fetchMasters(key ? key.split(",") : [])
        .then((data) => alive && setRes({ key, data }))
        .catch((e: Error) => alive && setRes({ key, error: e.message }));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [key]);

  const data = res?.key === key ? res.data : undefined;
  const err = res?.key === key ? res.error : undefined;
  const total = data ? data.white + data.draws + data.black : 0;
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const bar = (w: number, d: number, b: number) => {
    const t = w + d + b;
    return (
      <span className="op-wdl" title={`White ${pct(w, t)}% · Draw ${pct(d, t)}% · Black ${pct(b, t)}%`}>
        <i className="w" style={{ width: `${pct(w, t)}%` }}>{pct(w, t) >= 14 ? pct(w, t) + "%" : ""}</i>
        <i className="d" style={{ width: `${pct(d, t)}%` }}>{pct(d, t) >= 14 ? pct(d, t) + "%" : ""}</i>
        <i className="b" style={{ width: `${pct(b, t)}%` }}>{pct(b, t) >= 14 ? pct(b, t) + "%" : ""}</i>
      </span>
    );
  };

  return (
    <section className="op-section">
      <div className="eyebrow">
        Masters database <span className="muted">· Lichess, over-the-board games</span>
      </div>
      {err && <p className="muted small">{err}</p>}
      {!data && !err && <p className="muted small">Loading master games…</p>}
      {data && total === 0 && <p className="muted small">No master games reached this exact position.</p>}
      {data && total > 0 && (
        <>
          <div className="op-total">
            <span className="mono">{total.toLocaleString()}</span> games {bar(data.white, data.draws, data.black)}
          </div>
          <div className="op-mm">
            {data.moves.map((m) => {
              const n = m.white + m.draws + m.black;
              return (
                <div key={m.uci} className="op-mm-row">
                  <b className="mono">{m.san}</b>
                  <span className="mono muted">{n.toLocaleString()}</span>
                  {bar(m.white, m.draws, m.black)}
                </div>
              );
            })}
          </div>
          {data.topGames.length > 0 && (
            <>
              <div className="eyebrow op-sub-eyebrow">Top games through this position</div>
              {data.topGames.map((g) => (
                <button
                  key={g.id}
                  className="op-game"
                  disabled={opening === g.id}
                  title="Download the game and open it in analysis"
                  onClick={async () => {
                    setOpening(g.id);
                    try {
                      openPgnText(await fetchMastersPgn(g.id), `${g.white.name} – ${g.black.name}`);
                    } catch (e) {
                      toast((e as Error).message, "error");
                    } finally {
                      setOpening("");
                    }
                  }}
                >
                  <span className="op-game-main">
                    <b>
                      {g.white.name} <span className="muted">{g.white.rating}</span> – {g.black.name} <span className="muted">{g.black.rating}</span>
                    </b>
                    <span className="muted">{g.year}</span>
                  </span>
                  <span className={"result-pill r-" + (g.winner === "white" ? "w" : g.winner === "black" ? "b" : "d")}>{g.winner === "white" ? "1–0" : g.winner === "black" ? "0–1" : "½–½"}</span>
                </button>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
