import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Color, Move, Role } from "../chess/core";
import { Position, fileOf, rankOf, FILES } from "../chess/core";
import type { Brush } from "../chess/pgn";
import { pieceSet } from "./pieces";
import { boardStyle, boardView } from "./boardStyle";
import { quadToSquare, type Pt } from "./projection";
import { arrowPath, isKnightJump, layoutArrows } from "./arrows";
import { ClassIcon } from "./ClassIcon";
import type { MoveClass } from "../review/classify";
import { useSettings } from "../state/settings";

export interface DrawShape {
  orig: number;
  dest?: number;
  brush: Brush | "engine";
  /** Explicit colour (engine arrows); user brushes use BRUSH_COLORS. */
  color?: string;
  opacity?: number;
  /** Shaft thickness in board units. */
  width?: number;
}

export interface BoardProps {
  pos: Position;
  orientation: Color;
  lastMove?: { from: number; to: number } | null;
  /** Which side may move pieces; null = view only. */
  movable: Color | "both" | null;
  onMove?: (m: Move) => void;
  shapes?: DrawShape[];
  autoShapes?: DrawShape[];
  onShapesChange?: (shapes: DrawShape[]) => void;
  /** Move classification badge shown at the top-right corner of a square. */
  badges?: { sq: number; cls: MoveClass }[];
  /** Highlight squares (e.g. hints). */
  marks?: { sq: number; color: string }[];
  /** Always draw top-down, whatever the camera angle setting (e.g. the position editor). */
  flat?: boolean;
}

interface PieceItem {
  key: string;
  sq: number;
  color: Color;
  role: Role;
}

let pieceKey = 0;

const BRUSH_COLORS: Record<string, string> = {
  green: "#2fb36e",
  red: "#e5484d",
  blue: "#4a8dff",
  yellow: "#f0b429",
};

function useStablePieces(pos: Position): PieceItem[] {
  const prevRef = useRef<PieceItem[]>([]);
  return useMemo(() => {
    const prev = prevRef.current;
    const used = new Set<string>();
    const next: PieceItem[] = [];
    const pending: Omit<PieceItem, "key">[] = [];
    for (let sq = 0; sq < 64; sq++) {
      const p = pos.get(sq);
      if (!p) continue;
      const same = prev.find((x) => x.sq === sq && x.color === p.color && x.role === p.role && !used.has(x.key));
      if (same) {
        used.add(same.key);
        next.push(same);
      } else pending.push({ sq, color: p.color, role: p.role });
    }
    for (const p of pending) {
      let best: PieceItem | null = null;
      let bestD = Infinity;
      for (const x of prev) {
        if (used.has(x.key) || x.color !== p.color || x.role !== p.role) continue;
        const d = Math.hypot(fileOf(x.sq) - fileOf(p.sq), rankOf(x.sq) - rankOf(p.sq));
        if (d < bestD) {
          bestD = d;
          best = x;
        }
      }
      if (best) {
        used.add(best.key);
        next.push({ ...p, key: best.key });
      } else next.push({ ...p, key: `p${++pieceKey}` });
    }
    prevRef.current = next;
    return next;
  }, [pos]);
}

function BoardImpl(props: BoardProps) {
  const { pos, orientation, lastMove, movable, onMove, shapes = [], autoShapes = [], onShapesChange, badges = [], marks = [], flat } = props;
  const settings = useSettings();
  const set = pieceSet(settings.pieceSet);
  const ref = useRef<HTMLDivElement>(null);
  const corners = useRef<(HTMLSpanElement | null)[]>([]);
  const view = boardView(flat ? "flat" : settings.boardView);
  const is3d = view.rx !== 0;
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Pieces and badges are turned back by the camera angles so they stand up and face the viewer.
  const standUp = is3d ? ` rotateZ(${-view.rz}deg) rotateX(${-view.rx}deg)` : "";
  const [selected, setSelected] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ sq: number; x: number; y: number; started: boolean; wasSelected: boolean } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const [drawing, setDrawing] = useState<{ orig: number; dest: number; brush: Brush } | null>(null);
  const pieces = useStablePieces(pos);

  // Reset interaction state when the position changes.
  useEffect(() => {
    setSelected(null);
    setPromo(null);
    setDrag(null);
  }, [pos]);

  const toXY = useCallback(
    (sq: number) => {
      const f = fileOf(sq),
        r = rankOf(sq);
      return orientation === "w" ? { col: f, row: 7 - r } : { col: 7 - f, row: r };
    },
    [orientation],
  );

  /** Pointer position in board units (0..1 across, 0..1 down), through the camera projection. */
  const toBoard = useCallback(
    (clientX: number, clientY: number): Pt | null => {
      const el = ref.current;
      if (!el) return null;
      if (!is3d) {
        const rect = el.getBoundingClientRect();
        return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
      }
      const q = corners.current.map((c) => {
        const r = c!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }) as [Pt, Pt, Pt, Pt];
      return quadToSquare(q, { x: clientX, y: clientY });
    },
    [is3d],
  );

  const squareAt = useCallback(
    (clientX: number, clientY: number): number | null => {
      const p = toBoard(clientX, clientY);
      if (!p) return null;
      const col = Math.floor(p.x * 8);
      const row = Math.floor(p.y * 8);
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      return orientation === "w" ? (7 - row) * 8 + col : row * 8 + (7 - col);
    },
    [orientation, toBoard],
  );

  const canMove = (sq: number) => {
    const c = pos.colorAt(sq);
    if (!c || !movable) return false;
    if (c !== pos.turn) return false;
    return movable === "both" || movable === c;
  };

  const dests = useMemo(() => {
    const from = drag?.sq ?? selected;
    if (from === null || from === undefined) return new Set<number>();
    const set = new Set<number>();
    for (const m of pos.legalMovesFrom(from)) {
      set.add(m.to);
      if (m.castle && m.rookFrom !== undefined) set.add(m.rookFrom);
    }
    return set;
  }, [pos, selected, drag?.sq]);

  const tryMove = (from: number, to: number) => {
    if (from === to) return false;
    if (pos.isPromotion(from, to)) {
      setPromo({ from, to });
      return true;
    }
    const m = pos.findMove(from, to);
    if (m) {
      onMove?.(m);
      setSelected(null);
      return true;
    }
    return false;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (promo) return;
    // In 3D a standing piece covers squares behind it: a click on the piece means its own square.
    const hit = is3d ? ((e.target as HTMLElement).closest?.("[data-sq]") as HTMLElement | null)?.dataset.sq : undefined;
    const sq = hit !== undefined ? Number(hit) : squareAt(e.clientX, e.clientY);
    if (sq === null) return;
    if (e.button === 2) {
      const brush: Brush = e.shiftKey ? "red" : e.altKey ? "blue" : e.ctrlKey ? "yellow" : "green";
      setDrawing({ orig: sq, dest: sq, brush });
      (e.target as Element).setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    if (shapes.length && onShapesChange) onShapesChange([]);
    if (selected !== null && selected !== sq && dests.has(sq) && !canMove(sq)) {
      tryMove(selected, sq);
      return;
    }
    if (canMove(sq)) {
      // Castling by clicking own rook when the king is selected.
      if (selected !== null && selected !== sq && dests.has(sq)) {
        tryMove(selected, sq);
        return;
      }
      setDrag({ sq, x: e.clientX, y: e.clientY, started: false, wasSelected: selected === sq });
      setSelected(sq);
      (e.target as Element).setPointerCapture?.(e.pointerId);
    } else {
      setSelected(null);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (drawing) {
      const sq = squareAt(e.clientX, e.clientY);
      if (sq !== null && sq !== drawing.dest) setDrawing({ ...drawing, dest: sq });
      return;
    }
    if (!drag) return;
    const started = drag.started || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, started });
    setHover(squareAt(e.clientX, e.clientY));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (drawing) {
      const { orig, dest, brush } = drawing;
      setDrawing(null);
      if (!onShapesChange) return;
      const isSame = (s: DrawShape) => s.orig === orig && (s.dest ?? orig) === dest;
      const existing = shapes.find(isSame);
      let next = shapes.filter((s) => !isSame(s));
      if (!existing || existing.brush !== brush) next = [...next, orig === dest ? { orig, brush } : { orig, dest, brush }];
      onShapesChange(next);
      return;
    }
    if (!drag) return;
    const target = squareAt(e.clientX, e.clientY);
    const d = drag;
    setDrag(null);
    setHover(null);
    if (d.started) {
      if (target !== null && target !== d.sq && tryMove(d.sq, target)) return;
      // Dropped off-target: keep the piece selected for click-to-move.
    } else if (d.wasSelected) {
      setSelected(null);
    }
  };

  const squareSize = width / 8;

  const check = pos.inCheck() ? pos.kings[pos.turn === "w" ? 0 : 1] : -1;
  const allShapes: DrawShape[] = [...autoShapes, ...shapes];
  if (drawing && drawing.orig !== drawing.dest) allShapes.push({ orig: drawing.orig, dest: drawing.dest, brush: drawing.brush });
  else if (drawing) allShapes.push({ orig: drawing.orig, brush: drawing.brush });

  const style: React.CSSProperties = boardStyle(settings);
  if (is3d) {
    const p = Math.max(900, width * 2.6);
    style.transform = `perspective(${p}px) translateY(${view.ty}%) rotateX(${view.rx}deg) rotateZ(${view.rz}deg) scale(${view.scale})`;
  }

  const sqStyle = (sq: number): React.CSSProperties => {
    const { col, row } = toXY(sq);
    return { transform: `translate(${col * 100}%, ${row * 100}%)` };
  };

  return (
    <div
      className={"board legal-" + settings.legalMoveStyle + (settings.coordinates === "outside" ? " coords-outside" : "") + (is3d ? " view-3d" : "")}
      ref={ref}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label="Chessboard"
    >
      <div className="board-texture" aria-hidden="true" />
      {is3d && [0, 1, 2, 3].map((i) => <span key={"k" + i} ref={(el) => void (corners.current[i] = el)} className={"board-corner c" + i} aria-hidden="true" />)}
      {settings.showLastMove && lastMove && (
        <>
          <div className="sq-hl last" style={sqStyle(lastMove.from)} />
          <div className="sq-hl last" style={sqStyle(lastMove.to)} />
        </>
      )}
      {marks.map((m, i) => (
        <div key={"m" + i} className="sq-hl" style={{ ...sqStyle(m.sq), background: m.color }} />
      ))}
      {selected !== null && <div className="sq-hl selected" style={sqStyle(selected)} />}
      {check >= 0 && <div className="sq-hl check" style={sqStyle(check)} />}
      {drag?.started && hover !== null && dests.has(hover) && <div className="sq-hl hover" style={sqStyle(hover)} />}
      {settings.showLegalMoves &&
        [...dests].map((sq) => <div key={"d" + sq} className={"dest" + (pos.get(sq) && pos.colorAt(sq) !== pos.turn ? " capture" : "")} style={sqStyle(sq)} />)}

      {settings.coordinates !== "off" && <Coordinates orientation={orientation} outside={settings.coordinates === "outside"} />}

      {is3d && <div className="board-edge" aria-hidden="true" />}
      {is3d &&
        pieces.map((p) => {
          if (drag?.started && drag.sq === p.sq) return null;
          const { col, row } = toXY(p.sq);
          return <div key={"s" + p.key} className="piece-shadow" style={{ transform: `translate(${col * 100}%, ${row * 100}%)` }} />;
        })}

      {pieces.map((p) => {
        const isDragged = drag?.started && drag.sq === p.sq;
        let transform: string;
        const at = isDragged ? toBoard(drag!.x, drag!.y) : null;
        if (isDragged && at) {
          const x = at.x * width - squareSize / 2;
          const y = at.y * width - squareSize / 2;
          transform = `translate(${x}px, ${y}px)${standUp} scale(1.08)`;
        } else {
          const { col, row } = toXY(p.sq);
          transform = `translate(${col * 100}%, ${row * 100}%)${standUp}`;
        }
        return (
          <div
            key={p.key}
            data-sq={p.sq}
            className={"piece" + (isDragged ? " dragging" : "") + (promo && promo.from === p.sq ? " ghost" : "")}
            style={{ transform, backgroundImage: `url("${set.url(p.color, p.role)}")` }}
          >
            {/* Standing pieces overlap the squares behind them: only the body of the piece takes clicks. */}
            {is3d && <i className="piece-hit" />}
          </div>
        );
      })}

      <Arrows shapes={allShapes} toXY={toXY} />

      {badges.map((b, i) => (
        <div key={"b" + i + b.cls} className="sq-badge-wrap" style={sqStyle(b.sq)}>
          <span className="sq-badge" style={is3d ? { transform: `translateZ(${Math.round(squareSize * 0.8)}px)${standUp}` } : undefined /* float at head height, above standing pieces */}>
            <ClassIcon cls={b.cls} size={26} />
          </span>
        </div>
      ))}

      {promo && (
        <Promotion
          color={pos.turn}
          to={promo.to}
          toXY={toXY}
          pieceUrl={set.url}
          onPick={(role) => {
            const m = pos.findMove(promo.from, promo.to, role);
            setPromo(null);
            if (m) onMove?.(m);
          }}
          onCancel={() => setPromo(null)}
        />
      )}
    </div>
  );
}

function Coordinates({ orientation, outside }: { orientation: Color; outside: boolean }) {
  const files = orientation === "w" ? FILES.split("") : FILES.split("").reverse();
  const ranks = orientation === "w" ? ["8", "7", "6", "5", "4", "3", "2", "1"] : ["1", "2", "3", "4", "5", "6", "7", "8"];
  // The top-left square is light in both orientations, so label contrast depends only on the index.
  return (
    <>
      {ranks.map((r, i) => (
        <span key={"r" + r} className={"coord rank " + (outside ? "out" : i % 2 === 0 ? "on-light" : "on-dark")} style={{ top: `${i * 12.5}%` }}>
          {r}
        </span>
      ))}
      {files.map((f, i) => (
        <span key={"f" + f} className={"coord file " + (outside ? "out" : i % 2 === 1 ? "on-light" : "on-dark")} style={{ left: `${i * 12.5}%` }}>
          {f}
        </span>
      ))}
    </>
  );
}

function Arrows({ shapes, toXY }: { shapes: DrawShape[]; toXY: (sq: number) => { col: number; row: number } }) {
  const placed = useMemo(() => layoutArrows(shapes.filter((s) => s.dest !== undefined && s.dest !== s.orig) as { orig: number; dest: number }[]), [shapes]);
  if (!shapes.length) return null;
  const byKey = new Map<string, DrawShape>();
  for (const s of shapes) if (s.dest !== undefined && s.dest !== s.orig) byKey.set(`${s.orig}-${s.dest}`, s);
  return (
    <svg className="arrows" viewBox="0 0 8 8" aria-hidden="true">
      {shapes
        .filter((s) => s.dest === undefined || s.dest === s.orig)
        .map((s, i) => {
          const a = toXY(s.orig);
          return (
            <circle
              key={"c" + i}
              cx={a.col + 0.5}
              cy={a.row + 0.5}
              r={0.45}
              fill="none"
              stroke={s.color ?? BRUSH_COLORS[s.brush]}
              strokeWidth={0.075}
              opacity={s.opacity ?? 0.85}
            />
          );
        })}
      {placed.map((p) => {
        const s = byKey.get(p.key)!;
        const a = toXY(p.orig);
        const b = toXY(p.dest);
        const d = arrowPath({
          x1: a.col + 0.5,
          y1: a.row + 0.5,
          x2: b.col + 0.5,
          y2: b.row + 0.5,
          width: s.width ?? 0.16,
          knight: isKnightJump(b.col - a.col, b.row - a.row),
          tipInset: p.tipInset,
          offset: p.offset,
        });
        // Solid body, a light-to-dark sheen and a thin rim, lifted off the board by a shadow.
        return (
          <g key={p.key} opacity={s.opacity ?? 0.88} filter="url(#cf-arrow-shadow)">
            <path d={d} fill={s.color ?? BRUSH_COLORS[s.brush]} />
            <path d={d} fill="url(#cf-arrow-sheen)" stroke="rgba(0,0,0,0.28)" strokeWidth={0.022} strokeLinejoin="round" />
          </g>
        );
      })}
    </svg>
  );
}
function Promotion(props: {
  color: Color;
  to: number;
  toXY: (sq: number) => { col: number; row: number };
  pieceUrl: (c: Color, r: Role) => string;
  onPick: (r: Role) => void;
  onCancel: () => void;
}) {
  const { col, row } = props.toXY(props.to);
  const roles: Role[] = ["q", "n", "r", "b"];
  const down = row === 0;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onCancel();
      const map: Record<string, Role> = { q: "q", n: "n", r: "r", b: "b" };
      if (map[e.key.toLowerCase()]) props.onPick(map[e.key.toLowerCase()]);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  return (
    <div className="promo-backdrop" onPointerDown={(e) => { e.stopPropagation(); props.onCancel(); }}>
      {roles.map((r, i) => (
        <button
          key={r}
          className="promo-choice"
          aria-label={`Promote to ${({ q: "queen", n: "knight", r: "rook", b: "bishop" } as Record<string, string>)[r]}`}
          style={{ left: `${col * 12.5}%`, top: `${(down ? row + i : row - i) * 12.5}%`, backgroundImage: `url("${props.pieceUrl(props.color, r)}")` }}
          onPointerDown={(e) => {
            e.stopPropagation();
            props.onPick(r);
          }}
        />
      ))}
    </div>
  );
}

export const Board = memo(BoardImpl);
