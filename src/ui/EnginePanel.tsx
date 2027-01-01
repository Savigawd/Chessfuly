import { useMemo } from "react";
import { cachedLines, pvToSan, toggleAnalysis, useEngine } from "../engine/analysis";
import { formatNodes, formatScore, toWhitePov, type PvLine } from "../engine/types";
import { useSettings, type AnalysisPreset } from "../state/settings";
import { currentNode, useActiveTab, useApp } from "../state/store";
import { isDesktop } from "../backend";
import { Icon } from "./Icon";
import { useReview } from "../review/runner";

const PRESETS: { id: AnalysisPreset; label: string; hint: string }[] = [
  { id: "quick", label: "Quick", hint: "Depth 20, half the cores, 128 MB hash" },
  { id: "deep", label: "Deep", hint: "Infinite search, most cores, larger hash" },
  { id: "maximum", label: "Maximum", hint: "Infinite search with the resources set in Settings → Engine" },
];

function fmtTime(ms?: number | null) {
  if (!ms) return "0s";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function EnginePanel() {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const engine = useEngine();
  const settings = useSettings();
  const key = node.pos.key();

  // Live lines when they belong to this position; otherwise cached lines.
  const live = engine.key === key ? engine.lines : [];
  const cached = cachedLines(key);
  const lines: PvLine[] = live.length ? live : cached?.lines ?? [];
  const showingCache = !live.length && !!cached;
  const top = lines[0];
  // One slot per requested line (the Quick preset searches at most three).
  const slots = settings.preset === "quick" ? Math.min(3, settings.multiPv) : settings.multiPv;
  const terminal = node.pos.legalMoves().length === 0;
  const practising = useReview((s) => s.retry?.tabId === tab.id);

  const status = useMemo(() => {
    if (!isDesktop) return "Native Stockfish runs in the Chessfuly desktop app";
    if (engine.status === "error") return engine.error ?? "Engine error";
    if (engine.status === "starting") return `Starting ${engineLabel()}…`;
    return null;
  }, [engine.status, engine.error]);

  if (practising) {
    return (
      <section className="engine-panel" aria-label="Engine analysis">
        <div className="engine-head">
          <span className="panel-title">
            <Icon name="engine" size={15} /> Engine hidden
          </span>
        </div>
        <div className="engine-status">
          <span className="muted">Lines and evaluations are hidden while you practise. Stop practising in the Review panel to see them again.</span>
        </div>
      </section>
    );
  }

  return (
    <section className={"engine-panel" + (engine.analyzing ? " live" : "")} aria-label="Engine analysis">
      <div className="engine-head">
        <AnalyzeControls />
        <span className="spacer" />
        <span className="muted small">Lines</span>
        <div className="stepper" title="Number of lines (MultiPV)">
          <button aria-label="Fewer lines" onClick={() => settings.set({ multiPv: Math.max(1, settings.multiPv - 1) })}>
            −
          </button>
          <span>{settings.multiPv}</span>
          <button aria-label="More lines" onClick={() => settings.set({ multiPv: Math.min(8, settings.multiPv + 1) })}>
            +
          </button>
        </div>
      </div>

      <div className="engine-status">
        <span className="engine-name">{engine.meta?.name ?? engineLabel()}</span>
        {status ? (
          <span className={engine.status === "error" ? "err" : "muted"}>{status}</span>
        ) : terminal ? (
          <span className="muted">{node.pos.isCheckmate() ? "Checkmate" : "Stalemate"} — no moves to analyse</span>
        ) : top ? (
          <>
            <span title="Depth / selective depth">
              depth <b>{top.depth}</b>
              {top.seldepth ? `/${top.seldepth}` : ""}
            </span>
            {!showingCache && (
              <>
                <span title="Nodes per second">{formatNodes(top.nps)}n/s</span>
                <span title="Nodes searched">{formatNodes(top.nodes)} nodes</span>
                {top.hashfull != null && <span title="Hash table usage">hash {Math.round(top.hashfull / 10)}%</span>}
                {!!top.tbhits && <span title="Tablebase hits">TB {formatNodes(top.tbhits)}</span>}
                <span>{fmtTime(top.timeMs)}</span>
                <span className="muted" title="Threads / hash used by this preset">
                  {engine.resources.threads}t · {engine.resources.hashMb >= 1024 ? `${engine.resources.hashMb / 1024}GB` : `${engine.resources.hashMb}MB`}
                </span>
              </>
            )}
            {showingCache && <span className="muted">cached</span>}
            {engine.analyzing && engine.done && !showingCache && <span className="muted">· complete</span>}
          </>
        ) : engine.analyzing ? (
          <span className="muted">Searching…</span>
        ) : (
          <span className="muted">Press Analyze or Space to evaluate this position with {engine.meta?.name ?? engineLabel()}.</span>
        )}
      </div>

      {/* Fixed slots: the panel keeps its height while lines arrive, change or disappear. */}
      {top?.wdl ? <Wdl wdl={top.wdl} turn={node.pos.turn} /> : <div className="wdl placeholder" aria-hidden="true" />}

      <div className={"pv-lines" + (showingCache && !engine.analyzing ? " stale" : "")} style={{ "--pv-slots": slots } as React.CSSProperties}>
        {Array.from({ length: slots }, (_, i) => {
          const l = lines[i];
          if (!l) return <div key={"empty" + i} className="pv-row empty" aria-hidden="true" />;
          return <PvRow key={i} line={l} color={settings.showEngineArrows && engine.analyzing && i < settings.arrowCount ? (i === 0 ? settings.arrowBestColor : settings.arrowAltColors[(i - 1) % settings.arrowAltColors.length]) : undefined} />;
        })}
      </div>
    </section>
  );
}

/** The one-click Analyze control with the preset switch. */
export function AnalyzeControls() {
  const engine = useEngine();
  const settings = useSettings();
  return (
    <div className="analyze-controls">
      <button
        className={"analyze-btn" + (engine.analyzing ? " running" : "")}
        onClick={toggleAnalysis}
        disabled={!isDesktop}
        title={isDesktop ? (engine.analyzing ? "Stop analysis (Space)" : "Analyze this position (Space)") : "Native analysis needs the desktop app"}
      >
        <Icon name={engine.analyzing ? "stop" : "spark"} />
        <span>{engine.analyzing ? "Stop" : "Analyze"}</span>
        {engine.analyzing && !engine.done && <span className="pulse" aria-hidden="true" />}
      </button>
      <div className="segmented" role="radiogroup" aria-label="Analysis preset">
        {PRESETS.map((p) => (
          <button key={p.id} role="radio" aria-checked={settings.preset === p.id} className={settings.preset === p.id ? "on" : ""} title={p.hint} onClick={() => settings.set({ preset: p.id })}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Wdl({ wdl, turn }: { wdl: [number, number, number]; turn: "w" | "b" }) {
  // Engine WDL is from the side to move; show from White's point of view.
  const [w, d, l] = turn === "w" ? wdl : [wdl[2], wdl[1], wdl[0]];
  const pct = (x: number) => `${(x / 10).toFixed(1)}%`;
  return (
    <div className="wdl" title={`White wins ${pct(w)} · draw ${pct(d)} · Black wins ${pct(l)} (engine estimate)`}>
      <div className="wdl-bar">
        <span className="w" style={{ width: pct(w) }} />
        <span className="d" style={{ width: pct(d) }} />
        <span className="l" style={{ width: pct(l) }} />
      </div>
      <div className="wdl-legend">
        <span>W {pct(w)}</span>
        <span>D {pct(d)}</span>
        <span>B {pct(l)}</span>
      </div>
    </div>
  );
}

function PvRow({ line, color }: { line: PvLine; color?: string }) {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const moves = useMemo(() => pvToSan(node.pos, line.pv, 22), [node.pos, line.pv]);
  const score = toWhitePov(line, node.pos.turn);
  const mutate = useApp((s) => s.mutate);
  const goTo = useApp((s) => s.goTo);

  const jump = (i: number) => {
    const ucis = moves.slice(0, i + 1).map((m) => m.uci);
    // Re-use existing nodes when present; otherwise add as a variation.
    let n = node;
    let created = false;
    for (const u of ucis) {
      const c = n.children.find((x) => x.uci === u);
      if (c) n = c;
      else {
        created = true;
        break;
      }
    }
    if (!created) return goTo(n.id);
    mutate((t) => {
      const last = t.game.addUciLine(node, ucis);
      t.currentId = last.id;
    });
  };

  const positive = score.mate !== undefined ? score.mate > 0 : (score.cp ?? 0) >= 0;
  return (
    <div className="pv-row" style={color ? ({ "--pv-color": color } as React.CSSProperties) : undefined} data-arrow={color ? "" : undefined}>
      <span className={"pv-score " + (positive ? "pos" : "neg")} title={line.bound ? (line.bound === "lower" ? "Lower bound" : "Upper bound") : `Depth ${line.depth}`}>
        {line.bound === "lower" ? "≥" : line.bound === "upper" ? "≤" : ""}
        {formatScore(score)}
      </span>
      <span className="pv-moves">
        {moves.map((m, i) => (
          <button key={i} className="pv-move" onClick={() => jump(i)} title="Click to play this line on the board">
            {(m.white || i === 0) && <span className="mv-no">{m.white ? `${Math.floor((m.ply - 1) / 2) + 1}.` : `${Math.floor((m.ply - 1) / 2) + 1}…`}</span>}
            {m.san}
          </button>
        ))}
      </span>
    </div>
  );
}

function engineLabel() {
  const s = useSettings.getState();
  return s.customEngines.find((e) => e.id === s.analysisEngine)?.name ?? "Stockfish 19";
}
