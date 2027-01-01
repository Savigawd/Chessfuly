import { useEffect, useMemo, useRef, useState } from "react";
import type { Move } from "../chess/core";
import { LIBRARY, displayName, libraryPgn, replay, year } from "../library";
import {
  lineText,
  loadCatalogue,
  openingRequest,
  tailText,
  matches,
  replayLine,
  type OpeningFamily,
  type OpeningLine,
} from "../openings/data";
import {
  fetchMasters,
  fetchMastersPgn,
  type MastersResult,
} from "../openings/masters";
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

const FIRST_MOVES = [
  { id: "e4", label: "1.e4", name: "King's pawn" },
  { id: "d4", label: "1.d4", name: "Queen's pawn" },
  { id: "c4", label: "1.c4", name: "English" },
  { id: "Nf3", label: "1.Nf3", name: "Réti" },
  { id: "other", label: "Other", name: "Flank and rare" },
] as const;
type First = (typeof FIRST_MOVES)[number]["id"];

const firstOf = (f: OpeningFamily): First =>
  ["e4", "d4", "c4", "Nf3"].includes(f.main.sans[0])
    ? (f.main.sans[0] as First)
    : "other";

interface Group {
  key: string;
  label: string;
  families: OpeningFamily[];
  lines: number;
}

/** Families under one first move, grouped by Black's reply (or by the first move itself for "Other"). */
function groupsFor(families: OpeningFamily[], first: First): Group[] {
  const m = new Map<string, Group>();
  for (const f of families) {
    if (firstOf(f) !== first) continue;
    const key = first === "other" ? f.main.sans[0] : (f.main.sans[1] ?? "");
    const label =
      first === "other" ? `1.${key}` : key ? `1…${key}` : "White's set-ups";
    const g = m.get(key) ?? { key, label, families: [], lines: 0 };
    g.families.push(f);
    g.lines += f.lines.length;
    m.set(key, g);
  }
  const out = [...m.values()];
  for (const g of out)
    g.families.sort((a, b) => b.lines.length - a.lines.length);
  return out.sort((a, b) =>
    a.key === "" ? 1 : b.key === "" ? -1 : b.lines - a.lines,
  );
}

export function OpeningsView() {
  const [families, setFamilies] = useState<OpeningFamily[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [first, setFirst] = useState<First>("e4");
  const [side, setSide] = useState<"all" | "w" | "b">("all");
  const [familyName, setFamilyName] = useState("Sicilian Defense");
  const [lineId, setLineId] = useState<number | null>(null);
  const [tab, setTab] = useState<"lines" | "games">("lines");

  useEffect(() => {
    loadCatalogue()
      .then((c) => {
        setFamilies(c.families);
        const want = c.lines.find((l) => l.name === openingRequest.name);
        openingRequest.name = "";
        if (want) {
          setFamilyName(want.family);
          setLineId(want.id);
          const f = c.families.find((x) => x.name === want.family);
          if (f) setFirst(firstOf(f));
        }
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const q = query.trim().toLowerCase();
  const bySide = useMemo(
    () => (families ?? []).filter((f) => side === "all" || f.side === side),
    [families, side],
  );
  const shown = useMemo(() => bySide.filter((f) => matches(f, q)), [bySide, q]);
  const groups = useMemo(() => groupsFor(bySide, first), [bySide, first]);
  const sideCount = (sd: "w" | "b") =>
    (families ?? []).filter(
      (f) => f.side === sd && (q ? matches(f, q) : firstOf(f) === first),
    ).length;
  // Typing a search jumps to its best match once the typing pauses.
  useEffect(() => {
    if (!q || !shown.length) return;
    const t = window.setTimeout(() => {
      const f = shown[0];
      const hit =
        f.name.toLowerCase().includes(q) ||
        f.ecos.some((e) => e.toLowerCase() === q)
          ? (f.lines.find((l) => l.eco.toLowerCase() === q) ?? f.main)
          : f.lines
              .filter((l) => l.name.toLowerCase().includes(q))
              .sort((a, b) => a.sans.length - b.sans.length)[0];
      setFamilyName(f.name);
      setLineId(hit?.id ?? null);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q, shown]);

  const family = families?.find((f) => f.name === familyName) ?? shown[0];
  const line = family?.lines.find((l) => l.id === lineId) ?? family?.main;

  if (error)
    return (
      <div className="workspace">
        <div className="empty-hint">Could not load the openings: {error}</div>
      </div>
    );
  if (!families || !family || !line)
    return (
      <div className="workspace">
        <div className="empty-hint">Loading openings…</div>
      </div>
    );

  const total = families.reduce((n, f) => n + f.lines.length, 0);
  const pick = (f: OpeningFamily) => {
    setFamilyName(f.name);
    const hit =
      q && !f.name.toLowerCase().includes(q)
        ? f.lines
            .filter((l) => l.name.toLowerCase().includes(q))
            .sort((a, b) => a.sans.length - b.sans.length)[0]
        : undefined;
    setLineId(hit ? hit.id : null);
  };
  const famButton = (f: OpeningFamily) => (
    <button
      key={f.name}
      className={"lib-col op-fam" + (f.name === family.name ? " on" : "")}
      onClick={() => pick(f)}
    >
      <span
        className={"side-dot " + f.side}
        title={f.side === "w" ? "Played by White" : "Played by Black"}
      />
      <span>{f.name}</span>
      <em>{f.lines.length}</em>
    </button>
  );

  const sideFilter = (
    <div className="segmented op-side" role="radiogroup" aria-label="Openings for">
      {(["all", "w", "b"] as const).map((v) => (
        <button key={v} role="radio" aria-checked={side === v} className={side === v ? "on" : ""} onClick={() => setSide(v)} title={v === "w" ? "Openings White chooses" : v === "b" ? "Defences Black chooses" : "White and Black openings"}>
          {v !== "all" && <span className={"side-dot " + v} />}
          {v === "all" ? "All" : v === "w" ? "White" : "Black"}
          {v !== "all" && <em>{sideCount(v)}</em>}
        </button>
      ))}
    </div>
  );

  return (
    <div className="workspace openings">
      <nav className="lib-nav op-nav" aria-label="Openings">
        <h1 className="ws-title">Openings</h1>
        <p className="lib-sub">
          {total.toLocaleString()} named lines in {families.length} families.
          Pick a first move, then a reply.
        </p>
        <div className="search op-search">
          <Icon name="search" size={15} />
          <input
            className="input"
            placeholder="Name, variation or ECO (B90)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search openings"
          />
        </div>
        {q ? (
          <>
            <div className="eyebrow op-group">
              {shown.length} {shown.length === 1 ? "match" : "matches"}
            </div>
            {sideFilter}
            {shown.map(famButton)}
            {!shown.length && (
              <div className="empty-hint">No opening matches “{query}”.</div>
            )}
          </>
        ) : (
          <>
            <div className="op-first" role="tablist" aria-label="First move">
              {FIRST_MOVES.map((m) => (
                <button
                  key={m.id}
                  role="tab"
                  aria-selected={first === m.id}
                  className={"op-first-btn" + (first === m.id ? " on" : "")}
                  onClick={() => setFirst(m.id)}
                >
                  <b className="mono">{m.label}</b>
                  <span>{m.name}</span>
                </button>
              ))}
            </div>
            {sideFilter}
            {!groups.length && (
              <div className="empty-hint">
                No {side === "w" ? "White" : "Black"} openings after this first
                move.
              </div>
            )}
            {groups.map((g) => (
              <div key={g.key} className="op-reply">
                <div className="op-reply-head">
                  <span className="mono">{g.label}</span>
                  <em>{g.lines}</em>
                </div>
                {g.families.map(famButton)}
              </div>
            ))}
          </>
        )}
      </nav>
      <LineWorkspace
        key={line.id}
        f={family}
        line={line}
        onSelect={setLineId}
        tab={tab}
        setTab={setTab}
        query={q}
      />
    </div>
  );
}

function FamilyHeader({ f }: { f: OpeningFamily }) {
  const ecoRange =
    f.ecos.length > 1 ? `${f.ecos[0]}–${f.ecos[f.ecos.length - 1]}` : f.ecos[0];
  return (
    <header className="op-head">
      <div className="op-head-row">
        <h2>{f.name}</h2>
        <span className={"op-badge " + f.side}>
          {f.side === "w" ? "White's opening" : "Black's defence"}
        </span>
        <span className="op-badge">{ecoRange}</span>
        <span className="op-badge">{f.lines.length} lines</span>
      </div>
      <div className="op-mainline mono">{lineText(f.main.sans)}</div>
      {f.description && <p className="op-desc">{f.description}</p>}
    </header>
  );
}

function VariationTree({
  f,
  selected,
  onSelect,
  query,
}: {
  f: OpeningFamily;
  selected: number;
  onSelect: (id: number) => void;
  query: string;
}) {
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
  const selectedGroup =
    f.lines.find((l) => l.id === selected)?.variation || "Main line";
  const [open, setOpen] = useState<Set<string>>(() => new Set([selectedGroup]));
  const toggle = (name: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  // Selecting a line (from the board, search or the list) opens its group; the user can still fold it.
  useEffect(
    () =>
      setOpen((s) =>
        s.has(selectedGroup) ? s : new Set(s).add(selectedGroup),
      ),
    [selectedGroup],
  );
  const sel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    sel.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const anyOpen = groups.some(
    ([name, lines]) => lines.length > 1 && open.has(name),
  );

  return (
    <div
      className="lib-list op-tree"
      role="tree"
      aria-label={`${f.name} variations`}
    >
      {groups.length > 1 && (
        <div className="op-tree-bar">
          <span className="muted small">{groups.length} variations</span>
          <button
            className="link-btn small"
            onClick={() =>
              setOpen(anyOpen ? new Set() : new Set(groups.map(([n]) => n)))
            }
          >
            {anyOpen ? "Collapse all" : "Expand all"}
          </button>
        </div>
      )}
      {groups.map(([name, lines]) => {
        const hit =
          query && lines.some((l) => l.name.toLowerCase().includes(query));
        const expanded = open.has(name) || !!hit || groups.length === 1;
        const head = lines[0];
        return (
          <div
            key={name}
            className={"op-group-box" + (expanded ? " open" : "")}
            role="treeitem"
            aria-expanded={expanded}
          >
            <button
              className={"op-var" + (head.id === selected ? " on" : "")}
              ref={head.id === selected ? sel : undefined}
              onClick={() => {
                // A second click on the selected, open group folds it away.
                if (head.id === selected && expanded && lines.length > 1)
                  toggle(name);
                else {
                  onSelect(head.id);
                  setOpen((s) => new Set(s).add(name));
                }
              }}
            >
              <span className="op-eco mono">{head.eco}</span>
              <span className="op-var-name">{name}</span>
              <span className="op-var-moves mono muted">
                {head.id === f.main.id
                  ? lineText(head.sans)
                  : tailText(head.sans, f.main.sans)}
              </span>
              {lines.length > 1 && (
                <span
                  className="op-toggle"
                  role="button"
                  aria-label={expanded ? "Collapse" : "Expand"}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(name);
                  }}
                >
                  {lines.length - 1}
                  <Icon name="chevron" size={14} />
                </span>
              )}
            </button>
            {expanded &&
              lines.slice(1).map((l) => (
                <button
                  key={l.id}
                  ref={l.id === selected ? sel : undefined}
                  className={"op-sub" + (l.id === selected ? " on" : "")}
                  onClick={() => onSelect(l.id)}
                >
                  <span className="op-eco mono">{l.eco}</span>
                  <span className="op-var-name">
                    {l.sub || l.variation || l.name}
                  </span>
                  <span className="op-var-moves mono muted">
                    {tailText(l.sans, head.sans)}
                  </span>
                </button>
              ))}
          </div>
        );
      })}
    </div>
  );
}

function LineWorkspace({
  f,
  line,
  onSelect,
  tab,
  setTab,
  query,
}: {
  f: OpeningFamily;
  line: OpeningLine;
  onSelect: (id: number) => void;
  tab: "lines" | "games";
  setTab: (t: "lines" | "games") => void;
  query: string;
}) {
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
    if (training && ply === end)
      toast(
        misses
          ? `Line complete, with ${misses} wrong ${misses === 1 ? "try" : "tries"}.`
          : "Line complete, no mistakes!",
        "success",
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [training, ply === end]);
  // Arrow keys step through the line.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        training ||
        (e.target as HTMLElement).matches("input, textarea, select")
      )
        return;
      const step = { ArrowLeft: -1, ArrowRight: 1, Home: -999, End: 999 }[
        e.key
      ];
      if (!step) return;
      e.preventDefault();
      setPly((p) => Math.max(0, Math.min(end, p + step)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [training, end]);

  const startTraining = () => {
    setTraining(true);
    setMisses(0);
    setHint(false);
    setPly(0);
  };
  const onMove = (m: Move) => {
    const want = moves[ply];
    if (
      want &&
      m.from === want.from &&
      m.to === want.to &&
      (m.promotion ?? null) === (want.promotion ?? null)
    ) {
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
  const canMove = training && ply < end && pos.turn === you;

  return (
    <>
      <section className="op-stage" aria-label="Line">
        <div className="op-line-head">
          <span className="op-eco mono">{line.eco}</span>
          <h2>{line.name}</h2>
        </div>
        <div className="op-board">
          <Board
            flat
            pos={pos}
            orientation={you}
            lastMove={last ? { from: last.from, to: last.to } : null}
            movable={canMove ? you : null}
            onMove={onMove}
            marks={
              hint && canMove
                ? [{ sq: moves[ply].from, color: "rgba(124, 92, 255, 0.55)" }]
                : []
            }
          />
        </div>
        <div className="op-controls">
          <button
            className="icon-btn"
            onClick={() => setPly(0)}
            disabled={training || ply === 0}
            aria-label="Start"
            title="Start (Home)"
          >
            <Icon name="start" size={17} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setPly(Math.max(0, ply - 1))}
            disabled={training || ply === 0}
            aria-label="Previous move"
            title="Previous (←)"
          >
            <Icon name="back" size={17} />
          </button>
          <div className="op-moves" aria-label="Moves of the line">
            {line.sans.map((s, i) => (
              <button
                key={i}
                className={
                  "op-ply" +
                  (i + 1 === ply ? " on" : "") +
                  (i + 1 > ply && training ? " hidden" : "")
                }
                onClick={() => !training && setPly(i + 1)}
                disabled={training}
              >
                {i % 2 === 0 && <em>{i / 2 + 1}.</em>}
                {i + 1 > ply && training ? "?" : s}
              </button>
            ))}
          </div>
          <button
            className="icon-btn"
            onClick={() => setPly(Math.min(end, ply + 1))}
            disabled={training || ply === end}
            aria-label="Next move"
            title="Next (→)"
          >
            <Icon name="forward" size={17} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setPly(end)}
            disabled={training || ply === end}
            aria-label="End"
            title="End"
          >
            <Icon name="end" size={17} />
          </button>
        </div>
        <div className="btn-row op-actions">
          {training ? (
            <>
              <span className="muted small op-train-note">
                {canMove
                  ? "Your move: play the next move of the line."
                  : ply === end
                    ? "Done. Restart to drill it again."
                    : "Opponent to move…"}
              </span>
              <button
                className="btn"
                onClick={() => setHint(true)}
                disabled={!canMove}
              >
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
              <button
                className="btn primary"
                onClick={startTraining}
                title={`Play ${you === "w" ? "White" : "Black"}'s moves of this line from memory`}
              >
                <Icon name="target" size={16} /> Practice as{" "}
                {you === "w" ? "White" : "Black"}
              </button>
              <button className="btn" onClick={openInAnalysis}>
                <Icon name="board" size={16} /> Analyze
              </button>
            </>
          )}
        </div>
      </section>

      <aside className="op-panel" aria-label={f.name}>
        <FamilyHeader f={f} />
        <div className="inspector-tabs op-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === "lines"}
            className={"insp-tab" + (tab === "lines" ? " on" : "")}
            onClick={() => setTab("lines")}
          >
            Variations <em className="op-count">{f.lines.length}</em>
          </button>
          <button
            role="tab"
            aria-selected={tab === "games"}
            className={"insp-tab" + (tab === "games" ? " on" : "")}
            onClick={() => setTab("games")}
          >
            Master games
          </button>
        </div>
        <div className="op-panel-body">
          {tab === "lines" ? (
            <VariationTree
              f={f}
              selected={line.id}
              onSelect={onSelect}
              query={query}
            />
          ) : (
            <>
              <LibraryGames posKey={pos.key()} />
              <Masters
                ucis={moves.slice(0, ply).map((m) => positions[0].toUci(m))}
              />
            </>
          )}
        </div>
      </aside>
    </>
  );
}

const SHOW_GAMES = 8;
const avgElo = (g: (typeof LIBRARY)[number]) => (Number(g.whiteElo) || 0) + (Number(g.blackElo) || 0);

function LibraryGames({ posKey }: { posKey: string }) {
  const [all, setAll] = useState(false);
  const matched = useMemo(
    () =>
      libraryGamesAt(posKey)
        .map((id) => LIBRARY.find((x) => x.id === id)!)
        // Hand-picked famous games first, then the strongest master games.
        .sort((a, b) => Number(a.collections.includes("openings")) - Number(b.collections.includes("openings")) || avgElo(b) - avgElo(a)),
    [posKey],
  );
  useEffect(() => setAll(false), [posKey]);
  if (!matched.length) return null;
  const ids = (all ? matched : matched.slice(0, SHOW_GAMES)).map((g) => g.id);
  return (
    <section className="op-section">
      <div className="eyebrow">Games from the library · {matched.length}</div>
      {ids.map((id) => {
        const g = LIBRARY.find((x) => x.id === id)!;
        return (
          <button
            key={id}
            className="op-game"
            onClick={() => openPgnText(libraryPgn(g), g.title)}
            title="Open in analysis"
          >
            <span className="op-game-main">
              <b>{g.title}</b>
              <span className="muted">
                {displayName(g.white)} – {displayName(g.black)} ·{" "}
                {year(g) || "—"}
              </span>
            </span>
            <span
              className={
                "result-pill r-" +
                (g.result === "1-0" ? "w" : g.result === "0-1" ? "b" : "d")
              }
            >
              {g.result === "1/2-1/2" ? "½–½" : g.result.replace("-", "–")}
            </span>
          </button>
        );
      })}
      {matched.length > SHOW_GAMES && (
        <button className="link-btn small op-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${matched.length} games`}
        </button>
      )}
    </section>
  );
}

function Masters({ ucis }: { ucis: string[] }) {
  const key = ucis.join(",");
  const [res, setRes] = useState<{
    key: string;
    data?: MastersResult;
    error?: string;
  } | null>(null);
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
      <span
        className="op-wdl"
        title={`White ${pct(w, t)}% · Draw ${pct(d, t)}% · Black ${pct(b, t)}%`}
      >
        <i className="w" style={{ width: `${pct(w, t)}%` }}>
          {pct(w, t) >= 14 ? pct(w, t) + "%" : ""}
        </i>
        <i className="d" style={{ width: `${pct(d, t)}%` }}>
          {pct(d, t) >= 14 ? pct(d, t) + "%" : ""}
        </i>
        <i className="b" style={{ width: `${pct(b, t)}%` }}>
          {pct(b, t) >= 14 ? pct(b, t) + "%" : ""}
        </i>
      </span>
    );
  };

  return (
    <section className="op-section">
      <div className="eyebrow">
        Masters database{" "}
        <span className="muted">· Lichess, over-the-board games</span>
      </div>
      {err && <p className="muted small">{err}</p>}
      {!data && !err && <p className="muted small">Loading master games…</p>}
      {data && total === 0 && (
        <p className="muted small">
          No master games reached this exact position.
        </p>
      )}
      {data && total > 0 && (
        <>
          <div className="op-total">
            <span className="mono">{total.toLocaleString()}</span> games{" "}
            {bar(data.white, data.draws, data.black)}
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
              <div className="eyebrow op-sub-eyebrow">
                Top games through this position
              </div>
              {data.topGames.map((g) => (
                <button
                  key={g.id}
                  className="op-game"
                  disabled={opening === g.id}
                  title="Download the game and open it in analysis"
                  onClick={async () => {
                    setOpening(g.id);
                    try {
                      openPgnText(
                        await fetchMastersPgn(g.id),
                        `${g.white.name} – ${g.black.name}`,
                      );
                    } catch (e) {
                      toast((e as Error).message, "error");
                    } finally {
                      setOpening("");
                    }
                  }}
                >
                  <span className="op-game-main">
                    <b>
                      {g.white.name}{" "}
                      <span className="muted">{g.white.rating}</span> –{" "}
                      {g.black.name}{" "}
                      <span className="muted">{g.black.rating}</span>
                    </b>
                    <span className="muted">{g.year}</span>
                  </span>
                  <span
                    className={
                      "result-pill r-" +
                      (g.winner === "white"
                        ? "w"
                        : g.winner === "black"
                          ? "b"
                          : "d")
                    }
                  >
                    {g.winner === "white"
                      ? "1–0"
                      : g.winner === "black"
                        ? "0–1"
                        : "½–½"}
                  </span>
                </button>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
