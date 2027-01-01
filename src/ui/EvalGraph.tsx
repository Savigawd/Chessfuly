import { useLayoutEffect, useRef, useState } from "react";
import { useEngine } from "../engine/analysis";
import { formatScore, winPercent, type Score } from "../engine/types";
import { currentNode, useActiveTab, useApp } from "../state/store";
import type { GameNode } from "../chess/game";
import { useMoveClasses } from "../review/runner";
import { CLASS_INFO } from "../review/classify";

const MARKED = new Set(["exceptional", "inaccuracy", "mistake", "blunder"]);

function nodeScore(n: GameNode): Score | null {
  if (n.pos.isCheckmate()) return { over: n.pos.turn === "w" ? "b" : "w" };
  if (n.eval && (n.eval.cp !== undefined || n.eval.mate !== undefined)) return { cp: n.eval.cp, mate: n.eval.mate };
  return null;
}

export function EvalGraph() {
  const tab = useActiveTab();
  useEngine((s) => s.evalVersion);
  const goTo = useApp((s) => s.goTo);
  const ref = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 600, h: 150 });
  const [hover, setHover] = useState<number | null>(null);

  const classOf = useMoveClasses(tab);
  const nodes = [tab.game.root, ...tab.game.mainline()];
  const hasGraph = nodes.length > 1;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setDims({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasGraph]);

  const cur = currentNode(tab);
  const curIdx = nodes.indexOf(cur);
  const n = nodes.length;
  const evaluated = nodes.filter((x) => nodeScore(x)).length;

  if (n <= 1) {
    return <div className="graph-empty muted">The evaluation graph fills in as positions of the main line are analysed or imported with evaluations.</div>;
  }

  const { w, h } = dims;
  const pad = 6;
  const x = (i: number) => pad + (i / (n - 1)) * (w - 2 * pad);
  const y = (pct: number) => pad + ((100 - pct) / 100) * (h - 2 * pad);

  // Build area segments over consecutive evaluated positions.
  const segments: { i: number; pct: number }[][] = [];
  let seg: { i: number; pct: number }[] = [];
  nodes.forEach((node, i) => {
    const s = nodeScore(node);
    if (s) seg.push({ i, pct: winPercent(s) });
    else if (seg.length) {
      segments.push(seg);
      seg = [];
    }
  });
  if (seg.length) segments.push(seg);

  const idxFromEvent = (e: React.MouseEvent) => {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = (e.clientX - r.left - pad) / (r.width - 2 * pad);
    return Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
  };

  const hoverNode = hover !== null ? nodes[hover] : null;
  const hoverScore = hoverNode ? nodeScore(hoverNode) : null;

  return (
    <div className="graph-wrap">
      <div className="graph" ref={ref}>
        <svg
          width={w}
          height={h}
          onMouseMove={(e) => setHover(idxFromEvent(e))}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => goTo(nodes[idxFromEvent(e)].id)}
          role="img"
          aria-label="Evaluation graph"
        >
          <rect x={0} y={0} width={w} height={h} className="graph-black" />
          {segments.map((s, k) => {
            if (s.length === 1) return <circle key={k} cx={x(s[0].i)} cy={y(s[0].pct)} r={2} className="graph-dot" />;
            const line = s.map((p) => `${x(p.i)},${y(p.pct)}`).join(" L");
            const area = `M${x(s[0].i)},${h} L${line} L${x(s[s.length - 1].i)},${h} Z`;
            return (
              <g key={k}>
                <path d={area} className="graph-white" />
                <path d={`M${line}`} className="graph-line" />
              </g>
            );
          })}
          <line x1={0} x2={w} y1={y(50)} y2={y(50)} className="graph-mid" />
          {nodes.slice(1).map((node, k) => {
              const m = classOf(node);
              const s = nodeScore(node);
              if (!m || !s || !MARKED.has(m.cls)) return null;
              return <circle key={"r" + node.id} cx={x(k + 1)} cy={y(winPercent(s))} r={m.cls === "inaccuracy" ? 3 : 4} className={"graph-mark c-" + m.cls} />;
            })}
          {curIdx >= 0 && <line x1={x(curIdx)} x2={x(curIdx)} y1={0} y2={h} className="graph-cursor" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={h} className="graph-hover" />}
        </svg>
        {hoverNode && (
          <div className="graph-tip" style={{ left: Math.min(w - 120, Math.max(0, x(hover!) + 8)) }}>
            {hoverNode.parent ? `${Math.floor((hoverNode.ply - 1) / 2) + 1}${hoverNode.ply % 2 ? "." : "…"} ${hoverNode.san}` : "Start"}
            {hoverScore ? ` · ${formatScore(hoverScore)}` : " · not analysed"}
            {hoverNode && classOf(hoverNode) ? ` · ${CLASS_INFO[classOf(hoverNode)!.cls].label}` : ""}
          </div>
        )}
      </div>
      <div className="graph-foot muted small">
        {evaluated}/{n} positions evaluated · click to jump
      </div>
    </div>
  );
}
