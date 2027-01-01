import { useSettings } from "../state/settings";
import { createContext, Fragment, useContext, useEffect, useRef, useState } from "react";
import type { Game, GameNode } from "../chess/game";
import { nagGlyph } from "../chess/game";
import { useApp, useActiveTab } from "../state/store";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { formatScore } from "../engine/types";
import { promptText } from "./Dialogs";
import { useMoveClasses } from "../review/runner";
import { formatMoveTime, moveSeconds, parseTimeControl, type TimeControl } from "../chess/clock";
import type { ReviewedMove } from "../review/classify";
import { CLASS_META, ClassIcon } from "./ClassIcon";

/** Move labels (review or live) and the time control, for the active tab. */
const MoveCtx = createContext<{ classOf: (n: GameNode) => ReviewedMove | undefined; tc: TimeControl | null }>({ classOf: () => undefined, tc: null });
const NO_CLASSES = () => undefined;

const MOVE_NAGS = [1, 2, 3, 4, 5, 6];
const POS_NAGS = [10, 13, 14, 15, 16, 17, 18, 19];

function Move({ node, current, onSelect, onMenu, showNumber, inline }: {
  node: GameNode;
  current: number;
  onSelect: (n: GameNode) => void;
  onMenu: (n: GameNode, e: React.MouseEvent) => void;
  showNumber?: boolean;
  inline?: boolean;
}) {
  const white = node.ply % 2 === 1;
  const no = Math.floor((node.ply - 1) / 2) + 1;
  const glyphs = node.nags.map(nagGlyph).join("");
  const { classOf, tc } = useContext(MoveCtx);
  const rev = classOf(node);
  const secs = moveSeconds(node, tc);
  const cls = "mv" + (node.id === current ? " current" : "") + (inline ? " inline" : "") + nagClass(node.nags);
  return (
    <span
      className={cls}
      data-node={node.id}
      onClick={() => onSelect(node)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(node, e);
      }}
      role="button"
      tabIndex={-1}
    >
      {inline && (showNumber || white) && <span className="mv-no">{white ? `${no}.` : `${no}…`}</span>}
      <span className="mv-san">{figurine(node.san)}</span>
      {glyphs && <span className="mv-nag">{glyphs}</span>}
      {rev && (
        <span className={"mv-class c-" + rev.cls}>
          <ClassIcon cls={rev.cls} size={15} title={`${CLASS_META[rev.cls].label}${rev.borderline ? " (borderline)" : ""}: ${CLASS_META[rev.cls].tip}`} />
        </span>
      )}
      {secs !== undefined && <span className="mv-time" title="Time spent on this move (from the game's clock)">{formatMoveTime(secs)}</span>}
    </span>
  );
}

function nagClass(nags: number[]) {
  if (nags.includes(3)) return " brilliant";
  if (nags.includes(1)) return " good";
  if (nags.includes(5)) return " interesting";
  if (nags.includes(6)) return " dubious";
  if (nags.includes(2)) return " mistake";
  if (nags.includes(4)) return " blunder";
  return "";
}

const FIGURINES: Record<string, string> = { K: "♔", Q: "♕", R: "♖", B: "♗", N: "♘" };
function figurine(san: string) {
  const c = san[0];
  if (FIGURINES[c]) {
    return (
      <>
        <span className="fig">{FIGURINES[c]}</span>
        {san.slice(1)}
      </>
    );
  }
  return san;
}

function Comment({ text }: { text: string }) {
  if (!text) return null;
  return <span className="mv-comment">{text}</span>;
}

/** Inline rendering of a variation starting at `start`, including nested sub-variations. */
function Line({ start, current, onSelect, onMenu, depth }: {
  start: GameNode;
  current: number;
  onSelect: (n: GameNode) => void;
  onMenu: (n: GameNode, e: React.MouseEvent) => void;
  depth: number;
}) {
  const parts: React.ReactNode[] = [];
  let n: GameNode | undefined = start;
  let first = true;
  let needNumber = true;
  while (n) {
    if (n.preComment) parts.push(<Comment key={`pc${n.id}`} text={n.preComment} />);
    parts.push(<Move key={n.id} node={n} current={current} onSelect={onSelect} onMenu={onMenu} showNumber={needNumber} inline />);
    needNumber = false;
    if (n.comment) {
      parts.push(<Comment key={`c${n.id}`} text={n.comment} />);
      needNumber = true;
    }
    const parent: GameNode = n.parent!;
    if (!first && parent.children[0] === n && parent.children.length > 1) {
      for (const alt of parent.children.slice(1)) {
        parts.push(
          <span key={`v${alt.id}`} className="var-nested">
            (<Line start={alt} current={current} onSelect={onSelect} onMenu={onMenu} depth={depth + 1} />)
          </span>,
        );
      }
      needNumber = true;
    }
    first = false;
    n = n.children[0];
  }
  return <>{parts}</>;
}

function Variations({ node, current, onSelect, onMenu }: {
  node: GameNode;
  current: number;
  onSelect: (n: GameNode) => void;
  onMenu: (n: GameNode, e: React.MouseEvent) => void;
}) {
  const alts = node.parent!.children.slice(1);
  return (
    <div className="var-block">
      {node.comment && <div className="var-comment">{node.comment}</div>}
      {alts.map((alt) => (
        <div key={alt.id} className="var-line">
          <Line start={alt} current={current} onSelect={onSelect} onMenu={onMenu} depth={1} />
        </div>
      ))}
    </div>
  );
}

export function MoveList() {
  const tab = useActiveTab();
  const game = tab.game;
  const goTo = useApp((s) => s.goTo);
  const mutate = useApp((s) => s.mutate);
  const [menu, setMenu] = useState<{ x: number; y: number; node: GameNode } | null>(null);
  const classes = useMoveClasses(tab);
  const showClasses = useSettings((s) => s.showClassifications);
  const ctx = { classOf: showClasses ? classes : NO_CLASSES, tc: parseTimeControl(game.header("TimeControl")) };
  const scrollRef = useRef<HTMLDivElement>(null);

  // Keep the current move visible.
  useEffect(() => {
    const el = scrollRef.current?.querySelector(`[data-node="${tab.currentId}"]`) as HTMLElement | null;
    if (el) el.scrollIntoView({ block: "nearest" });
    else if (tab.currentId === game.root.id) scrollRef.current?.scrollTo({ top: 0 });
  }, [tab.currentId, tab.version, game]);

  const onSelect = (n: GameNode) => goTo(n.id);
  const onMenu = (n: GameNode, e: React.MouseEvent) => setMenu({ x: e.clientX, y: e.clientY, node: n });

  const rows: React.ReactNode[] = [];
  let n: GameNode | undefined = game.root.children[0];
  if (game.root.comment) rows.push(<div key="rc" className="var-block"><div className="var-comment">{game.root.comment}</div></div>);
  let needIndex = true;
  while (n) {
    const white = n.ply % 2 === 1;
    const no = Math.floor((n.ply - 1) / 2) + 1;
    const interrupt = n.comment || n.parent!.children.length > 1;
    if (white) {
      rows.push(<span key={`i${n.id}`} className="mv-index">{no}</span>);
      rows.push(<Move key={n.id} node={n} current={tab.currentId} onSelect={onSelect} onMenu={onMenu} />);
      if (interrupt) {
        rows.push(<span key={`e${n.id}`} className="mv-empty">…</span>);
        rows.push(<Variations key={`vb${n.id}`} node={n} current={tab.currentId} onSelect={onSelect} onMenu={onMenu} />);
        needIndex = true;
      } else needIndex = false;
    } else {
      if (needIndex) {
        rows.push(<span key={`i${n.id}`} className="mv-index">{no}</span>);
        rows.push(<span key={`e${n.id}`} className="mv-empty">…</span>);
      }
      rows.push(<Move key={n.id} node={n} current={tab.currentId} onSelect={onSelect} onMenu={onMenu} />);
      if (interrupt) rows.push(<Variations key={`vb${n.id}`} node={n} current={tab.currentId} onSelect={onSelect} onMenu={onMenu} />);
      needIndex = !!interrupt;
    }
    n = n.children[0];
  }

  const result = game.header("Result");
  const outcome = game.outcome(game.mainlineEnd());

  return (
    <MoveCtx.Provider value={ctx}>
    <div className="movelist" ref={scrollRef}>
      {rows.length === 0 ? (
        <div className="empty-hint">
          Make a move on the board, paste a PGN or FEN (Ctrl+V), or drop a PGN file here.
        </div>
      ) : (
        <div className="mv-grid">
          {rows.map((r, i) => (
            <Fragment key={i}>{r}</Fragment>
          ))}
        </div>
      )}
      {(result && result !== "*") || outcome ? (
        <div className="mv-result">
          {outcome ? `${outcome.result} · ${outcome.reason}` : result}
        </div>
      ) : null}
      {menu && <MoveMenu game={game} node={menu.node} x={menu.x} y={menu.y} onClose={() => setMenu(null)} mutate={mutate} goTo={goTo} />}
    </div>
    </MoveCtx.Provider>
  );
}

function MoveMenu({ game, node, x, y, onClose, mutate, goTo }: {
  game: Game;
  node: GameNode;
  x: number;
  y: number;
  onClose: () => void;
  mutate: ReturnType<typeof useApp.getState>["mutate"];
  goTo: (id: number) => void;
}) {
  const mainline = game.isMainline(node);
  const toggleNag = (nag: number, group: number[]) =>
    mutate(() => {
      const had = node.nags.includes(nag);
      node.nags = node.nags.filter((x) => !group.includes(x));
      if (!had) node.nags.push(nag);
    });
  const items: MenuItem[] = [
    { label: "Promote variation", disabled: mainline, action: () => mutate(() => game.promote(node)) },
    { label: "Make main line", disabled: mainline, action: () => mutate(() => game.makeMainline(node)) },
    {
      label: "Delete from here",
      danger: true,
      action: () =>
        mutate((t) => {
          const parent = game.deleteNode(node);
          if (parent) {
            // Keep the cursor valid.
            if (!game.find(t.currentId)) t.currentId = parent.id;
          }
        }),
    },
    { sep: true },
    {
      label: node.comment ? "Edit comment…" : "Add comment…",
      action: async () => {
        const text = await promptText("Comment", node.comment, { multiline: true });
        if (text !== null) mutate(() => (node.comment = text.trim()));
      },
    },
    { sep: true },
    ...MOVE_NAGS.map((nag) => ({ label: `${nagGlyph(nag)}  ${NAG_NAMES[nag]}`, checked: node.nags.includes(nag), action: () => toggleNag(nag, MOVE_NAGS) })),
    { sep: true },
    ...POS_NAGS.map((nag) => ({ label: `${nagGlyph(nag)}  ${NAG_NAMES[nag]}`, checked: node.nags.includes(nag), action: () => toggleNag(nag, POS_NAGS) })),
    { sep: true },
    { label: "Clear annotations", action: () => mutate(() => { node.nags = []; node.comment = ""; node.shapes = []; }) },
    ...(node.eval ? [{ sep: true } as MenuItem, { label: `Stored eval ${formatScore(node.eval)} (d${node.eval.depth ?? "?"})`, disabled: true }] : []),
  ];
  return <ContextMenu x={x} y={y} items={[{ label: "Go to move", action: () => goTo(node.id) }, { sep: true }, ...items]} onClose={onClose} />;
}

const NAG_NAMES: Record<number, string> = {
  1: "Good move",
  2: "Mistake",
  3: "Brilliant move",
  4: "Blunder",
  5: "Interesting move",
  6: "Dubious move",
  10: "Equal position",
  13: "Unclear",
  14: "White is slightly better",
  15: "Black is slightly better",
  16: "White is better",
  17: "Black is better",
  18: "White is winning",
  19: "Black is winning",
};
