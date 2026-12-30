import type { Color } from "../chess/core";
import { formatScore, winPercent, type Score } from "../engine/types";
import { useSettings } from "../state/settings";

export function EvalBar({ score, orientation, active }: { score: Score | null; orientation: Color; active: boolean }) {
  const style = useSettings((s) => s.evalBarStyle);
  const numbers = useSettings((s) => s.evalBarNumbers);
  const pct = score ? winPercent(score) : 50;
  const label = score ? (score.over ? formatScore(score) : formatScore(score, { sign: false }).replace("-", "")) : "";
  const whiteAhead = score ? (score.over ? score.over !== "b" : score.mate !== undefined ? score.mate > 0 : (score.cp ?? 0) >= 0) : true;
  // White's share grows from the bottom when White is at the bottom.
  const flipped = orientation === "b";
  return (
    <div
      className={"evalbar " + style + (active ? " active" : "") + (flipped ? " flipped" : "")}
      aria-label={score ? `Evaluation ${formatScore(score)}` : "No evaluation"}
      role="meter"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className="evalbar-white" style={{ height: `${pct}%` }} />
      <div className="evalbar-mid" />
      {score && numbers && <span className={"evalbar-label " + (whiteAhead !== flipped ? "bottom on-white" : "top on-black")}>{label}</span>}
    </div>
  );
}
