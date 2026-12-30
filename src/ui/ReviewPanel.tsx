import { useState } from "react";
import { currentNode, useActiveTab, useApp, type Tab } from "../state/store";
import { CLASS_META, ClassIcon } from "./ClassIcon";
import { CLASS_INFO, CLASS_ORDER, formatEval, THRESHOLDS, type MoveClass, type ReviewedMove, type SideStats } from "../review/classify";
import {
  annotateGame,
  cancelReview,
  clearReview,
  nextRetry,
  revealRetry,
  REVIEW_DEPTHS,
  startRetry,
  startReview,
  stopRetry,
  useReview,
  useTabReview,
  type ReviewDepth,
} from "../review/runner";
import { isDesktop } from "../backend";
import { Icon } from "./Icon";

function moveLabel(m: ReviewedMove) {
  return `${m.moveNumber}${m.color === "w" ? "." : "…"} ${m.san}`;
}

export function ReviewPanel() {
  const tab = useActiveTab();
  const running = useReview((s) => s.running);
  const retry = useReview((s) => s.retry);
  const r = useTabReview(tab);
  const [depth, setDepth] = useState<ReviewDepth>(() => (Number(localStorage.getItem("chessfuly.reviewDepth")) as ReviewDepth) || 18);
  const plies = tab.game.mainline().length;

  if (running && running.tabId === tab.id) {
    const pct = running.total ? (running.done / running.total) * 100 : 0;
    const elapsed = (Date.now() - running.startedAt) / 1000;
    return (
      <div className="review review-progress">
        <div className="review-progress-head">
          <b>Reviewing with Stockfish 19</b>
          <span className="muted small">
            position {running.done} of {running.total} · depth {running.depth} · {elapsed.toFixed(0)} s
          </span>
          <span className="spacer" />
          <button className="btn small" onClick={cancelReview}>
            Cancel
          </button>
        </div>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={running.total} aria-valuenow={running.done}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="muted small">Positions are searched from the last move backwards. The evaluation graph fills in as each one finishes.</p>
      </div>
    );
  }
  if (running) {
    return <div className="review muted small">A review of another tab is running. It will finish before a new one starts.</div>;
  }
  if (retry && retry.tabId === tab.id) return <RetryView tab={tab} />;

  if (!r) {
    return (
      <div className="review review-intro">
        <div>
          <h3>Game review</h3>
          <p className="muted small">
            Stockfish 19 checks each main-line position with two lines. You get accuracy and average centipawn loss for each side, a label and explanation for every move, the opening, the critical moments, and a way to replay your
            mistakes. Labels follow fixed, documented thresholds on lost winning chances. Positions already analysed deeply enough are reused.
          </p>
        </div>
        <div className="review-start">
          <div className="segmented" role="radiogroup" aria-label="Review depth">
            {REVIEW_DEPTHS.map((d) => (
              <button
                key={d.depth}
                role="radio"
                aria-checked={depth === d.depth}
                className={depth === d.depth ? "on" : ""}
                title={d.hint}
                onClick={() => {
                  setDepth(d.depth);
                  localStorage.setItem("chessfuly.reviewDepth", String(d.depth));
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          <button className="btn primary" disabled={!plies || !isDesktop} onClick={() => startReview(depth)}>
            <Icon name="review" size={16} /> Review game
          </button>
          <span className="muted small">{plies ? `${plies} moves (plies) on the main line` : "Play or open a game first"}</span>
        </div>
      </div>
    );
  }

  const rev = r.stored.review;
  return (
    <div className="review review-done">
      {r.stale && (
        <div className="review-stale small">
          The main line has changed since this review.
          <button className="btn small" onClick={() => startReview(r.stored.depth as ReviewDepth)}>
            Review again
          </button>
        </div>
      )}
      <div className="review-grid">
        <div className="review-sides">
          <SideCard tab={tab} color="w" stats={rev.white} />
          <SideCard tab={tab} color="b" stats={rev.black} />
        </div>
        <CurrentMove tab={tab} byNode={r.stale ? null : r.byNode} />
        <div className="review-side-col">
          <div className="review-block">
            <div className="review-label">Opening</div>
            {rev.opening ? (
              <div>
                <span className="eco">{rev.opening.eco}</span> {rev.opening.name}
                <div className="muted small">{rev.bookPlies ? `Book moves until ply ${rev.bookPlies}` : "Left known theory immediately"}</div>
              </div>
            ) : (
              <div className="muted small">Not in the opening book</div>
            )}
          </div>
          <div className="review-block">
            <div className="review-label">Critical moments</div>
            {rev.critical.length ? (
              <ul className="critical-list">
                {rev.critical.map((i) => (
                  <CriticalItem key={i} tab={tab} m={rev.moves[i]} />
                ))}
              </ul>
            ) : (
              <div className="muted small">No move lost more than {THRESHOLDS.inaccuracy}% winning chances.</div>
            )}
          </div>
          <div className="btn-row wrap">
            <button className="btn small primary" disabled={r.stale} onClick={() => startRetry(tab)} title="Replay each inaccuracy, mistake and blunder and look for a better move">
              <Icon name="target" size={15} /> Practise mistakes
            </button>
            <button className="btn small" disabled={r.stale} onClick={() => annotateGame(tab)} title="Write labels, explanations and best lines into the game (undoable)">
              <Icon name="edit" size={15} /> Annotate game
            </button>
            <button className="btn small ghost" onClick={() => clearReview(tab.id)}>
              Clear
            </button>
          </div>
          <div className="muted tiny">
            Stockfish 19 · target depth {r.stored.depth} (lowest reached {rev.minDepth}) · {(r.stored.elapsedMs / 1000).toFixed(1)} s
          </div>
        </div>
      </div>
    </div>
  );
}

function SideCard({ tab, color, stats }: { tab: Tab; color: "w" | "b"; stats: SideStats }) {
  const name = tab.game.header(color === "w" ? "White" : "Black");
  const shown: MoveClass[] = CLASS_ORDER.filter((c) => stats.counts[c] > 0);
  return (
    <div className="side-card">
      <div className="side-card-head">
        <span className={"side-dot " + color} aria-hidden="true" />
        <span className="side-name">{name && name !== "?" ? name : color === "w" ? "White" : "Black"}</span>
      </div>
      <div className="side-metrics">
        <div>
          <div className="metric">{stats.accuracy.toFixed(1)}</div>
          <div className="muted tiny">accuracy</div>
        </div>
        <div>
          <div className="metric small">{Math.round(stats.acpl)}</div>
          <div className="muted tiny">avg. centipawn loss</div>
        </div>
      </div>
      <div className="class-counts">
        {shown.map((c) => (
          <span key={c} className={"class-count c-" + c} title={`${CLASS_META[c].label}: ${CLASS_META[c].tip}`}>
            <ClassIcon cls={c} size={16} title={false} />
            {stats.counts[c]} {CLASS_INFO[c].label.toLowerCase()}
          </span>
        ))}
      </div>
    </div>
  );
}

function CriticalItem({ tab, m }: { tab: Tab; m: ReviewedMove }) {
  const goTo = useApp((s) => s.goTo);
  const node = tab.game.mainline()[m.index];
  return (
    <li>
      <button className="link-btn" onClick={() => node && goTo(node.id)}>
        <ClassIcon cls={m.cls} size={16} /> {moveLabel(m)}
      </button>
      <span className="muted small">
        {" "}
        −{m.winLoss.toFixed(0)}% · {formatEval(m.evalBest)} → {formatEval(m.evalAfter)}
      </span>
    </li>
  );
}

function CurrentMove({ tab, byNode }: { tab: Tab; byNode: Map<number, ReviewedMove> | null }) {
  const node = currentNode(tab);
  const mutate = useApp((s) => s.mutate);
  const m = byNode?.get(node.id);
  if (!m) {
    const next = node.children[0] && byNode?.get(node.children[0].id);
    return (
      <div className="review-current empty muted small">
        {byNode ? (next ? "Step forward (→) to see the next move's label and explanation." : "Select a main-line move to see its label and explanation.") : "Review again to see explanations for the new main line."}
      </div>
    );
  }
  const info = CLASS_INFO[m.cls];
  const showLine = (from: "best" | "threat") =>
    mutate((t) => {
      const n = t.game.find(node.id);
      if (!n) return;
      if (from === "best" && m.bestLine?.length && n.parent) {
        const last = t.game.addUciLine(n.parent, m.bestLine.slice(0, 10));
        t.currentId = last.id;
      } else if (from === "threat" && m.refutation?.length) {
        const last = t.game.addUciLine(n, m.refutation.slice(0, 10));
        t.currentId = last.id;
      }
    });
  const bad = m.cls === "inaccuracy" || m.cls === "mistake" || m.cls === "blunder";
  return (
    <div className="review-current">
      <div className="review-current-head">
        <span className={"class-pill c-" + m.cls} title={CLASS_META[m.cls].tip}>
          <ClassIcon cls={m.cls} size={18} title={false} /> {info.label}
        </span>
        <b>{moveLabel(m)}</b>
        <span className="spacer" />
        <span className={"confidence " + m.confidence} title="How reliable the label is, based on search depth and distance from a category boundary">
          {m.confidence} confidence
        </span>
      </div>
      <ul className="explanation">
        {m.explanation.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
      <div className="review-numbers muted small">
        Winning chances {m.winBefore.toFixed(0)}% → {m.winAfter.toFixed(0)}% · accuracy {m.accuracy.toFixed(0)} · depth {m.depth}
      </div>
      <div className="btn-row wrap">
        {m.bestLine?.length && m.uci !== m.bestUci ? (
          <button className="btn small" onClick={() => showLine("best")}>
            <Icon name="bulb" size={15} /> Show {m.bestSan} line
          </button>
        ) : null}
        {bad && m.refutation?.length ? (
          <button className="btn small" onClick={() => showLine("threat")}>
            Show the punishment
          </button>
        ) : null}
        {bad && (
          <button className="btn small primary" onClick={() => startRetry(tab, m.index)}>
            <Icon name="target" size={15} /> Retry this move
          </button>
        )}
      </div>
    </div>
  );
}

function RetryView({ tab }: { tab: Tab }) {
  const retry = useReview((s) => s.retry)!;
  const r = useTabReview(tab);
  const m = r?.stored.review.moves[retry.index];
  const k = retry.queue.indexOf(retry.index);
  if (!m) return null;
  const side = m.color === "w" ? "White" : "Black";
  return (
    <div className="review retry">
      <div className="retry-head">
        <span className={"class-pill c-" + m.cls} title={CLASS_META[m.cls].tip}>
          <ClassIcon cls={m.cls} size={18} title={false} /> {CLASS_INFO[m.cls].label}
        </span>
        <b>
          Find a better move for {side} instead of {moveLabel(m)}
        </b>
        <span className="spacer" />
        <span className="muted small">
          {k + 1} of {retry.queue.length}
        </span>
      </div>
      <p className={"retry-msg " + retry.status} aria-live="polite">
        {retry.message ?? `Play your move on the board. A move counts as found when it costs at most ${THRESHOLDS.good}% winning chances compared with the best line. The engine is hidden while you practise.`}
      </p>
      <div className="btn-row wrap">
        <button className="btn small" onClick={() => nextRetry(-1)} disabled={k <= 0}>
          Previous
        </button>
        <button className="btn small" onClick={revealRetry} disabled={retry.status === "checking"}>
          Show solution
        </button>
        <button className="btn small primary" onClick={() => nextRetry(1)}>
          {k + 1 < retry.queue.length ? "Next mistake" : "Finish"}
        </button>
        <span className="spacer" />
        <button className="btn small ghost" onClick={stopRetry}>
          Stop practising
        </button>
      </div>
    </div>
  );
}
