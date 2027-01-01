import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Board, type DrawShape } from "./Board";
import { EvalBar } from "./EvalBar";
import { MoveList } from "./MoveList";
import { EnginePanel } from "./EnginePanel";
import { Icon } from "./Icon";
import { Splitter } from "./Splitter";
import { EvalGraph } from "./EvalGraph";
import { GameInfo } from "./GameInfo";
import { PositionSetup } from "./PositionSetup";
import { currentNode, nav, tabTitle, useActiveTab, useApp } from "../state/store";
import { useSettings } from "../state/settings";
import { cachedLines, useEngine } from "../engine/analysis";
import { toWhitePov, type Score } from "../engine/types";
import { materialImbalance, parseSquare, squareName, type Color } from "../chess/core";
import { pieceSet } from "./pieces";
import { formatClock } from "../chess/pgn";
import * as A from "../actions";
import { ReviewPanel } from "./ReviewPanel";
import { ExplorerPanel } from "./ExplorerPanel";
import { useMoveClasses, useReview } from "../review/runner";
import { identifyOpening, loadOpenings, openingsTable } from "../chess/openings";
import { openingRequest } from "../openings/data";

/** Board badge colours per move class (CSS variables defined in app.css). */
const BADGE_CLASSES = new Set(["exceptional", "best", "excellent", "good", "book", "forced", "inaccuracy", "mistake", "blunder"]);

export function AnalysisView() {
  const settings = useSettings();
  const zen = useApp((s) => s.zen);
  const [setupOpen, setSetupOpen] = useState(false);
  const dragBase = useRef(0);

  return (
    <div className={"analysis" + (zen ? " zen" : "")} style={{ "--right-w": `${settings.rightPanelWidth}px` } as React.CSSProperties}>
      {!zen && <TabsBar />}
      <div className="analysis-main">
        <BoardColumn onSetup={() => setSetupOpen(true)} />
        {!zen && (
          <>
            <Splitter
              dir="col"
              label="Resize side panel"
              onDrag={(d, start) => {
                if (start) dragBase.current = settings.rightPanelWidth;
                else settings.set({ rightPanelWidth: Math.max(340, Math.min(900, dragBase.current - d)) });
              }}
              onDoubleClick={() => settings.set({ rightPanelWidth: 420 })}
            />
            <aside className="inspector" aria-label="Analysis">
              <EnginePanel />
              <div className="inspector-graph">
                <EvalGraph />
              </div>
              <Inspector />
            </aside>
          </>
        )}
      </div>
      {setupOpen && <PositionSetup onClose={() => setSetupOpen(false)} />}
    </div>
  );
}
function UndoRedo() {
  const tab = useActiveTab();
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  return (
    <div className="btn-group">
      <button className="icon-btn" disabled={!tab.undo.length} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">
        <Icon name="undo" size={16} />
      </button>
      <button className="icon-btn" disabled={!tab.redo.length} onClick={redo} title="Redo (Ctrl+Y)" aria-label="Redo">
        <Icon name="redo" size={16} />
      </button>
    </div>
  );
}

function TabsBar() {
  const tabs = useApp((s) => s.tabs);
  const activeId = useApp((s) => s.activeId);
  const activate = useApp((s) => s.activate);
  const closeTab = useApp((s) => s.closeTab);
  return (
    <div className="tabs-bar" role="tablist">
      {tabs.map((t) => (
        <div
          key={t.id}
          role="tab"
          aria-selected={t.id === activeId}
          className={"game-tab" + (t.id === activeId ? " active" : "")}
          onClick={() => activate(t.id)}
          onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
          title={tabTitle(t)}
        >
          <span className="game-tab-title">{tabTitle(t)}</span>
          {t.dirty && <span className="dirty-dot" title="Unsaved changes" />}
          <button
            className="tab-close"
            aria-label="Close tab"
            onClick={(e) => {
              e.stopPropagation();
              closeTab(t.id);
            }}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
      <button className="icon-btn tab-new" onClick={() => A.newGame()} title="New analysis (Ctrl+N)" aria-label="New tab">
        <Icon name="plus" size={16} />
      </button>
      <span className="spacer" />
      <div className="btn-group">
        <button className="icon-btn" onClick={() => A.openPgnFile()} title="Open PGN (Ctrl+O)" aria-label="Open PGN">
          <Icon name="open" size={16} />
        </button>
        <button className="icon-btn" onClick={() => A.pasteFromClipboard()} title="Paste PGN or FEN (Ctrl+V)" aria-label="Paste">
          <Icon name="paste" size={16} />
        </button>
        <button className="icon-btn" onClick={() => A.saveToDatabase()} title="Save to database (Ctrl+S)" aria-label="Save">
          <Icon name="save" size={16} />
        </button>
        <button className="icon-btn" onClick={() => A.exportPgnFile()} title="Export PGN file" aria-label="Export PGN">
          <Icon name="export" size={16} />
        </button>
        <button className="icon-btn" onClick={() => A.copyPgn()} title="Copy PGN (Ctrl+Shift+C)" aria-label="Copy PGN">
          <Icon name="copy" size={16} />
        </button>
      </div>
    </div>
  );
}

function useBestScore(): Score | null {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const engine = useEngine();
  const key = node.pos.key();
  const lines = engine.key === key && engine.lines.length ? engine.lines : cachedLines(key)?.lines;
  if (lines?.length) return toWhitePov(lines[0], node.pos.turn);
  if (node.pos.isCheckmate()) return { over: node.pos.turn === "w" ? "b" : "w" };
  if (node.pos.isStalemate() || node.pos.isInsufficientMaterial()) return { over: "draw" };
  if (node.eval) return { cp: node.eval.cp, mate: node.eval.mate };
  return null;
}

function BoardColumn({ onSetup }: { onSetup: () => void }) {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const settings = useSettings();
  const engine = useEngine();
  const mutate = useApp((s) => s.mutate);
  const flip = useApp((s) => s.flip);
  const zen = useApp((s) => s.zen);
  const setZen = useApp((s) => s.setZen);
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(560);
  const score = useBestScore();
  const practising = useReview((s) => s.retry?.tabId === tab.id);
  const classOf = useMoveClasses(tab);
  const reviewed = classOf(node);
  const badges = useMemo(() => {
    if (!settings.showClassifications || !reviewed || !node.move || !BADGE_CLASSES.has(reviewed.cls)) return [];
    return [{ sq: node.move.to, cls: reviewed.cls }];
  }, [reviewed, node, settings.showClassifications]);

  const evalW = settings.showEvalBar ? (settings.evalBarStyle === "slim" ? 22 : 26) : 0;
  // Coordinates drawn outside the board need a gutter on the left and bottom.
  const gutter = settings.coordinates === "outside" ? 18 : 0;
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth - evalW - 12 - gutter;
      const h = el.clientHeight - 2 * 30 - 8 - gutter;
      setSize(Math.max(240, Math.floor(Math.min(w, h) / 8) * 8));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [evalW, gutter]);

  const lastMove = useMemo(() => {
    const m = node.move;
    if (!m) return null;
    return { from: m.from, to: m.castle ? m.to : m.to };
  }, [node]);

  const key = node.pos.key();
  const lines = engine.key === key && engine.lines.length ? engine.lines : cachedLines(key)?.lines ?? [];
  const autoShapes: DrawShape[] = useMemo(() => {
    if (!settings.showEngineArrows || (!engine.analyzing && !lines.length)) return [];
    if (!engine.analyzing || practising) return [];
    const out: DrawShape[] = [];
    const seen = new Set<string>();
    for (const l of lines.slice(0, settings.arrowCount)) {
      const u = l.pv[0];
      if (!u || seen.has(u)) continue;
      seen.add(u);
      const m = node.pos.parseUci(u);
      if (!m) continue;
      const i = out.length;
      const best = i === 0;
      out.push({
        orig: m.from,
        dest: m.to,
        brush: "engine",
        color: best ? settings.arrowBestColor : settings.arrowAltColors[(i - 1) % settings.arrowAltColors.length],
        width: (best ? 0.19 : 0.145) * settings.arrowWidth,
        opacity: best ? settings.arrowOpacity : settings.arrowOpacity * 0.78,
      });
    }
    // Draw the best move last so it sits on top of the alternatives.
    return out.reverse();
  }, [lines, settings.showEngineArrows, settings.arrowCount, settings.arrowBestColor, settings.arrowAltColors, settings.arrowWidth, settings.arrowOpacity, engine.analyzing, node.pos, practising]);

  const shapes: DrawShape[] = useMemo(
    () => node.shapes.map((s) => ({ orig: parseSquare(s.orig), dest: s.dest ? parseSquare(s.dest) : undefined, brush: s.brush })),
    [node, node.shapes],
  );

  const wheelLock = useRef(0);
  const onWheel = (e: React.WheelEvent) => {
    const now = performance.now();
    if (now - wheelLock.current < 60) return;
    wheelLock.current = now;
    if (e.deltaY > 0) nav.forward();
    else if (e.deltaY < 0) nav.back();
  };

  const top: Color = tab.orientation === "w" ? "b" : "w";
  return (
    <div className="board-col">
      <div className="board-stage" ref={stageRef} onWheel={onWheel}>
        <div className="board-frame" style={{ width: size + gutter + evalW + (evalW ? 10 : 0) }}>
          <PlayerStrip color={top} />
          <div className="board-row">
            {settings.showEvalBar && (
              <div style={{ height: size }}>
                <EvalBar score={practising ? null : score} orientation={tab.orientation} active={engine.analyzing && !practising} />
              </div>
            )}
            <div className={"board-box" + (gutter ? " coords-out" : "")} style={{ width: size, height: size, marginLeft: gutter, marginBottom: gutter }}>
              <Board
                pos={node.pos}
                orientation={tab.orientation}
                lastMove={lastMove}
                movable="both"
                onMove={A.playMove}
                shapes={shapes}
                autoShapes={autoShapes}
                badges={practising ? [] : badges}
                onShapesChange={(next) =>
                  mutate(
                    () => {
                      node.shapes = next
                        .filter((s) => s.brush !== "engine")
                        .map((s) => ({ orig: squareName(s.orig), dest: s.dest !== undefined ? squareName(s.dest) : undefined, brush: s.brush as "green" }));
                    },
                    { snapshot: false },
                  )
                }
              />
            </div>
          </div>
          <PlayerStrip color={tab.orientation} />
        </div>
      </div>
      <div className="transport">
        <div className="btn-group tools-left">
          <button className="icon-btn" onClick={onSetup} title="Position editor" aria-label="Position editor">
            <Icon name="setup" />
          </button>
          <button className="icon-btn" onClick={() => A.newChess960()} title="New Chess960 position" aria-label="New Chess960">
            <Icon name="dice" />
          </button>
          <button className="icon-btn" onClick={() => A.copyFen()} title="Copy FEN (Ctrl+Shift+F)" aria-label="Copy FEN">
            <Icon name="copy" />
          </button>
        </div>
        <NavBar />
        <div className="btn-group tools-right">
          <button className="icon-btn" onClick={flip} title="Flip board (F)" aria-label="Flip board">
            <Icon name="flip" />
          </button>
          <button className={"icon-btn" + (zen ? " on" : "")} onClick={() => setZen(!zen)} title="Focus mode (Z)" aria-label="Focus mode">
            <Icon name="zen" />
          </button>
          <button className="icon-btn" onClick={() => A.toggleFullscreen()} title="Fullscreen (F11)" aria-label="Fullscreen">
            <Icon name="fullscreen" />
          </button>
        </div>
      </div>
    </div>
  );
}

function PlayerStrip({ color }: { color: Color }) {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const settings = useSettings();
  const set = pieceSet(settings.pieceSet);
  const name = tab.game.header(color === "w" ? "White" : "Black") ?? "?";
  const elo = tab.game.header(color === "w" ? "WhiteElo" : "BlackElo");
  const imb = materialImbalance(node.pos);
  const mine = color === "w" ? imb.w : imb.b;
  const diff = color === "w" ? imb.diff : -imb.diff;
  // Clock: the last stored clock for this side at or before the current node.
  let clock: number | undefined;
  for (let n: typeof node | null = node; n && n.parent; n = n.parent) {
    const moverIsWhite = n.ply % 2 === 1;
    if ((color === "w") === moverIsWhite && n.clock !== undefined) {
      clock = n.clock;
      break;
    }
  }
  const toMove = node.pos.turn === color;
  return (
    <div className="player-strip">
      <span className={"side-dot " + color + (toMove ? " to-move" : "")} aria-hidden="true" />
      <span className="player-name">{name === "?" ? (color === "w" ? "White" : "Black") : name}</span>
      {elo && elo !== "?" && <span className="player-elo">{elo}</span>}
      <span className="material">
        {mine.map((r, i) => (
          <span key={i} className="mat-piece" style={{ backgroundImage: `url("${set.url(color === "w" ? "b" : "w", r)}")` }} />
        ))}
        {diff > 0 && <span className="mat-diff">+{diff}</span>}
      </span>
      <span className="spacer" />
      {clock !== undefined && <span className="clock">{formatClock(clock).replace(/^0:/, "")}</span>}
    </div>
  );
}

function NavBar() {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const moveNo = node.parent ? `${Math.floor((node.ply - 1) / 2) + 1}${node.ply % 2 ? "." : "…"} ${node.san}` : "Start";
  return (
    <div className="nav-bar">
      <button className="icon-btn" onClick={nav.start} disabled={!node.parent} title="Start (Home)" aria-label="Go to start">
        <Icon name="start" />
      </button>
      <button className="icon-btn" onClick={nav.back} disabled={!node.parent} title="Previous (←)" aria-label="Previous move">
        <Icon name="back" />
      </button>
      <span className="nav-pos" aria-live="polite">{moveNo}</span>
      <button className="icon-btn" onClick={nav.forward} disabled={!node.children.length} title="Next (→)" aria-label="Next move">
        <Icon name="forward" />
      </button>
      <button className="icon-btn" onClick={nav.end} disabled={!node.children.length} title="End (End)" aria-label="Go to end">
        <Icon name="end" />
      </button>
    </div>
  );
}

type InspectorTab = "moves" | "review" | "explorer" | "info" | "notes";

const INSPECTOR_TABS: [InspectorTab, string][] = [
  ["moves", "Moves"],
  ["review", "Review"],
  ["explorer", "Explorer"],
  ["info", "Game"],
  ["notes", "Notes"],
];

/** The named opening of the current position, linked to the Openings view. */
function OpeningBar() {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const [, setLoaded] = useState(false);
  useEffect(() => {
    if (!openingsTable()) loadOpenings().then(() => setLoaded(true), () => {});
  }, []);
  const positions = [];
  for (let n: typeof node | null = node; n; n = n.parent) positions.push(n.pos);
  const info = identifyOpening(positions.reverse());
  // Always rendered, so the move list below never jumps when an opening appears.
  if (!info)
    return (
      <div className="opening-bar empty">
        <span className="ob-name muted">{node.parent ? "No named opening" : "Starting position"}</span>
      </div>
    );
  return (
    <div className="opening-bar">
      <span className="op-eco mono">{info.eco}</span>
      <span className="ob-name" title={info.name}>
        {info.name}
      </span>
      <button
        className="link-btn"
        onClick={() => {
          openingRequest.name = info.name;
          setWorkspace("openings");
        }}
      >
        Study
      </button>
    </div>
  );
}

function Inspector() {
  const [tab, setTab] = useState<InspectorTab>(() => {
    const v = localStorage.getItem("chessfuly.inspectorTab") as InspectorTab | null;
    return v && INSPECTOR_TABS.some(([id]) => id === v) ? v : "moves";
  });
  useEffect(() => localStorage.setItem("chessfuly.inspectorTab", tab), [tab]);
  // Starting a review elsewhere (e.g. the Review shortcut) brings its tab forward.
  useEffect(() => {
    const show = (e: Event) => setTab((e as CustomEvent<InspectorTab>).detail);
    window.addEventListener("chessfuly:inspector", show);
    return () => window.removeEventListener("chessfuly:inspector", show);
  }, []);
  return (
    <div className="inspector-body">
      <OpeningBar />
      <div className="inspector-tabs" role="tablist">
        {INSPECTOR_TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={"insp-tab" + (tab === id ? " on" : "")} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        <span className="spacer" />
        {tab === "moves" && <UndoRedo />}
      </div>
      <div className={"inspector-pane pane-" + tab} role="tabpanel">
        {tab === "moves" && <MoveList />}
        {tab === "review" && <ReviewPanel />}
        {tab === "explorer" && <ExplorerPanel />}
        {tab === "info" && <GameInfo />}
        {tab === "notes" && <Notes />}
      </div>
    </div>
  );
}
function Notes() {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const mutate = useApp((s) => s.mutate);
  const [text, setText] = useState(node.comment);
  useEffect(() => setText(node.comment), [node, node.comment]);
  const commit = () => {
    if (text.trim() !== node.comment) mutate(() => (node.comment = text.trim()));
  };
  return (
    <div className="notes">
      <label className="muted small" htmlFor="note-area">
        {node.parent ? `Comment after ${Math.floor((node.ply - 1) / 2) + 1}${node.ply % 2 ? "." : "…"} ${node.san}` : "Comment before the first move"}
      </label>
      <textarea id="note-area" className="input notes-area" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} placeholder="Write your notes for this position…" />
    </div>
  );
}
