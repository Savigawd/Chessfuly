import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "./Dialogs";
import { STARTING_FEN, chess960Fen, squareName, type Color, type Role } from "../chess/core";
import {
  ROLES,
  applyClick,
  castlingAvailable,
  describeCell,
  emptyBoard,
  epCandidates,
  movePiece,
  parsePlacement,
  roleName,
  validateSetup,
  type Cell,
  type SetupState,
  type Tool,
} from "../chess/setup";
import { Position, isFenError } from "../chess/core";
import { pieceSet } from "./pieces";
import { boardStyle } from "./boardStyle";
import { useSettings } from "../state/settings";
import { currentNode, useApp } from "../state/store";
import { Icon } from "./Icon";
import * as A from "../actions";

function fromPosition(p: Position): SetupState {
  return {
    cells: parsePlacement(p.fen()),
    turn: p.turn,
    castling: p.castlingFen().replace("-", ""),
    ep: p.epFen() === "-" ? "" : p.epFen(),
    halfmove: p.halfmove,
    fullmove: p.fullmove,
    chess960: p.chess960,
  };
}

type Drag = { from: number | "palette"; piece: NonNullable<Cell>; x: number; y: number; moved: boolean; button: "left" | "right" };

export function PositionSetup({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const set = pieceSet(settings.pieceSet);
  const toast = useApp((s) => s.toast);
  const [state, setState] = useState<SetupState>(() => fromPosition(currentNode().pos));
  const [history, setHistory] = useState<SetupState[]>([]);
  const [tool, setTool] = useState<Tool>({ color: "w", role: "p" });
  const [flipped, setFlipped] = useState(() => useApp.getState().tabs.find((t) => t.id === useApp.getState().activeId)?.orientation === "b");
  const [fenDraft, setFenDraft] = useState<string | null>(null);
  const [fenError, setFenError] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const paintRef = useRef<{ button: "left" | "right"; last: number } | null>(null);

  const result = useMemo(() => validateSetup(state), [state]);
  const avail = useMemo(() => castlingAvailable(state.cells), [state.cells]);
  const eps = useMemo(() => epCandidates(state.cells, state.turn), [state.cells, state.turn]);

  const commit = useCallback((patch: Partial<SetupState> | ((s: SetupState) => Partial<SetupState>)) => {
    setState((s) => {
      const p = typeof patch === "function" ? patch(s) : patch;
      setHistory((h) => [...h.slice(-99), s]);
      return { ...s, ...p };
    });
    setFenDraft(null);
    setFenError(null);
  }, []);
  const setCells = (fn: (c: Cell[]) => Cell[]) => commit((s) => ({ cells: fn(s.cells) }));

  const undo = () => {
    setHistory((h) => {
      if (!h.length) return h;
      setState(h[h.length - 1]);
      return h.slice(0, -1);
    });
  };

  const squareAt = (x: number, y: number): number | null => {
    const el = boardRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const col = Math.floor(((x - r.left) / r.width) * 8);
    const row = Math.floor(((y - r.top) / r.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col;
  };

  const onBoardDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    const sq = squareAt(e.clientX, e.clientY);
    if (sq === null) return;
    const button = e.button === 0 ? "left" : "right";
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const piece = state.cells[sq];
    if (piece && button === "left") {
      // Might become a drag (move); decided on pointer move / up.
      setDrag({ from: sq, piece, x: e.clientX, y: e.clientY, moved: false, button });
    } else {
      setCells((c) => applyClick(c, sq, tool, button));
      paintRef.current = { button, last: sq };
    }
  };

  const onBoardMove = (e: React.PointerEvent) => {
    const sq = squareAt(e.clientX, e.clientY);
    setHover(sq);
    if (drag) {
      const moved = drag.moved || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5;
      setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
      return;
    }
    const paint = paintRef.current;
    if (paint && sq !== null && sq !== paint.last) {
      paint.last = sq;
      // Part of the same stroke as the first click, so no extra undo step.
      setState((s) => ({ ...s, cells: applyClick(s.cells, sq, tool, paint.button, true) }));
    }
  };

  const onBoardUp = (e: React.PointerEvent) => {
    paintRef.current = null;
    if (!drag) return;
    const d = drag;
    setDrag(null);
    const sq = squareAt(e.clientX, e.clientY);
    if (d.from === "palette") {
      if (sq !== null) setCells((c) => {
        const next = c.slice();
        if (d.piece.role === "k") for (let i = 0; i < 64; i++) if (next[i]?.role === "k" && next[i]?.color === d.piece.color) next[i] = null;
        next[sq] = d.piece;
        return next;
      });
      return;
    }
    if (d.moved) {
      // Dropped off the board removes the piece.
      setCells((c) => movePiece(c, d.from as number, sq));
    } else {
      setCells((c) => applyClick(c, d.from as number, tool, "left"));
    }
  };

  const startPaletteDrag = (e: React.PointerEvent, piece: NonNullable<Cell>) => {
    if (e.button !== 0) return;
    setTool(piece);
    setDrag({ from: "palette", piece, x: e.clientX, y: e.clientY, moved: false, button: "left" });
    boardRef.current?.setPointerCapture?.(e.pointerId);
  };

  // Keyboard: K Q R B N P pick a white piece, with Shift a black one; X or Delete = eraser; F = flip; Ctrl+Z = undo.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      if (e.ctrlKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const l = e.key.toLowerCase();
      if ((ROLES as string[]).includes(l)) {
        e.preventDefault();
        setTool({ color: e.shiftKey ? "b" : "w", role: l as Role });
      } else if (l === "x" || e.key === "Delete") setTool("erase");
      else if (l === "f") setFlipped((f) => !f);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const loadFen = (text: string) => {
    const t = text.trim();
    const p = Position.fromFen(t, { chess960: state.chess960 });
    if (isFenError(p)) {
      setFenError(p.error);
      return false;
    }
    commit(fromPosition(p));
    return true;
  };

  const toggleCastle = (ch: string) =>
    commit((s) => {
      const next = s.castling.includes(ch) ? s.castling.replace(ch, "") : s.castling + ch;
      return { castling: "KQkq".split("").filter((c) => next.includes(c)).join("") + next.split("").filter((c) => !"KQkq".includes(c)).join("") };
    });

  const style = boardStyle(settings);
  const squares = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = flipped ? row * 8 + (7 - col) : (7 - row) * 8 + col;
      const light = (row + col) % 2 === 0;
      const c = state.cells[sq];
      const dragging = drag && drag.moved && drag.from === sq;
      squares.push(
        <div
          key={sq}
          className={"setup-sq " + (light ? "light" : "dark") + (hover === sq && drag?.moved ? " target" : "")}
          role="gridcell"
          aria-label={`${squareName(sq)}: ${describeCell(c)}`}
        >
          {c && !dragging && <span className="setup-piece" style={{ backgroundImage: `url("${set.url(c.color, c.role)}")` }} />}
          {settings.coordinates !== "off" && col === 0 && <span className="setup-coord rank">{flipped ? row + 1 : 8 - row}</span>}
          {settings.coordinates !== "off" && row === 7 && <span className="setup-coord file">{"abcdefgh"[flipped ? 7 - col : col]}</span>}
        </div>,
      );
    }
  }

  const toolLabel = tool === "erase" ? "Eraser" : `${tool.color === "w" ? "White" : "Black"} ${roleName(tool.role)}`;
  const counts = (color: Color) => state.cells.filter((c) => c?.color === color).length;

  return (
    <Modal title="Position editor" onClose={onClose} wide>
      <div className="modal-body setup">
        <div className="setup-board-col">
          <div
            className="setup-board"
            ref={boardRef}
            style={style}
            role="grid"
            aria-label="Position editor board"
            onPointerDown={onBoardDown}
            onPointerMove={onBoardMove}
            onPointerUp={onBoardUp}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
          >
            {squares}
          </div>
          {drag && drag.moved && (
            <span className="setup-ghost" style={{ left: drag.x, top: drag.y, backgroundImage: `url("${set.url(drag.piece.color, drag.piece.role)}")` }} />
          )}
          <p className="setup-help">
            <b>Left-click</b> places the {toolLabel.toLowerCase()}
            {tool !== "erase" && (
              <>
                , <b>right-click</b> places it in {tool.color === "w" ? "black" : "white"}
              </>
            )}
            . Click again to remove, drag to move, drag off the board to delete. Keys: K Q R B N P (Shift for black), X eraser, F flip, Ctrl+Z undo.
          </p>
        </div>

        <div className="setup-options">
          <div className="setup-palette" role="toolbar" aria-label="Pieces">
            {(["w", "b"] as Color[]).map((color) => (
              <div key={color} className="palette-row">
                {ROLES.map((role) => {
                  const on = tool !== "erase" && tool.color === color && tool.role === role;
                  return (
                    <button
                      key={role}
                      className={"palette-piece" + (on ? " on" : "")}
                      style={{ backgroundImage: `url("${set.url(color, role)}")` }}
                      onPointerDown={(e) => startPaletteDrag(e, { color, role })}
                      onClick={() => setTool({ color, role })}
                      aria-pressed={on}
                      aria-label={`${color === "w" ? "White" : "Black"} ${roleName(role)}`}
                      title={`${color === "w" ? "White" : "Black"} ${roleName(role)} (${color === "w" ? "" : "Shift+"}${role.toUpperCase()})`}
                    />
                  );
                })}
              </div>
            ))}
            <button className={"palette-erase" + (tool === "erase" ? " on" : "")} onClick={() => setTool("erase")} aria-pressed={tool === "erase"} title="Eraser (X)">
              <Icon name="eraser" size={18} /> Eraser
            </button>
          </div>

          <div className="setup-group">
            <span className="setup-label">Side to move</span>
            <div className="segmented">
              <button className={state.turn === "w" ? "on" : ""} onClick={() => commit({ turn: "w", ep: "" })}>
                White
              </button>
              <button className={state.turn === "b" ? "on" : ""} onClick={() => commit({ turn: "b", ep: "" })}>
                Black
              </button>
            </div>
          </div>

          <div className="setup-group">
            <span className="setup-label">Castling rights</span>
            <div className="castle-grid">
              {(
                [
                  ["K", "White O-O"],
                  ["Q", "White O-O-O"],
                  ["k", "Black O-O"],
                  ["q", "Black O-O-O"],
                ] as const
              ).map(([ch, label]) => {
                const possible = state.chess960 || avail[ch];
                return (
                  <label key={ch} className={"check" + (possible ? "" : " disabled")} title={possible ? undefined : "King or rook is not on its starting square"}>
                    <input type="checkbox" disabled={!possible} checked={possible && state.castling.includes(ch)} onChange={() => toggleCastle(ch)} /> {label}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="setup-group two">
            <label className="field">
              <span className="setup-label">En passant</span>
              <select className="input" value={eps.includes(state.ep) ? state.ep : ""} onChange={(e) => commit({ ep: e.target.value })} disabled={!eps.length}>
                <option value="">None</option>
                {eps.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="setup-label">Move number</span>
              <input className="input" type="number" min={1} value={state.fullmove} onChange={(e) => commit({ fullmove: Math.max(1, +e.target.value || 1) })} />
            </label>
          </div>

          <label className="check">
            <input type="checkbox" checked={state.chess960} onChange={(e) => commit({ chess960: e.target.checked })} /> Chess960 castling rules
          </label>

          <div className="setup-actions">
            <button className="btn small" onClick={() => loadFen(STARTING_FEN)}>
              Starting position
            </button>
            <button className="btn small" onClick={() => commit({ cells: emptyBoard(), castling: "", ep: "" })}>
              Clear board
            </button>
            <button className="btn small" onClick={() => commit({ ...fromPosition(Position.fromFen(chess960Fen(Math.floor(Math.random() * 960)), { chess960: true }) as Position) })}>
              Random Chess960
            </button>
            <button className="btn small" onClick={() => setFlipped(!flipped)} title="Flip board (F)">
              Flip board
            </button>
            <button className="btn small" disabled={!history.length} onClick={undo} title="Undo (Ctrl+Z)">
              Undo
            </button>
          </div>

          <label className="field">
            <span className="setup-label">FEN</span>
            <div className="fen-row">
              <input
                className={"input mono" + (fenError ? " invalid" : "")}
                value={fenDraft ?? result.fen ?? ""}
                placeholder="Fix the errors below to get a FEN"
                onChange={(e) => {
                  setFenDraft(e.target.value);
                  setFenError(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && fenDraft !== null && loadFen(fenDraft)}
                onBlur={() => fenDraft !== null && loadFen(fenDraft)}
                aria-invalid={!!fenError}
                spellCheck={false}
              />
              <button
                className="icon-btn"
                disabled={!result.fen}
                title="Copy FEN"
                aria-label="Copy FEN"
                onClick={() => result.fen && navigator.clipboard.writeText(result.fen).then(() => toast("FEN copied", "success"))}
              >
                <Icon name="copy" size={16} />
              </button>
            </div>
          </label>

          <div className="setup-status" aria-live="polite">
            {fenError && <div className="status-line err">FEN not loaded: {fenError}</div>}
            {result.errors.map((e) => (
              <div key={e} className="status-line err">
                {e}
              </div>
            ))}
            {!result.errors.length && <div className="status-line ok">Valid position · White {counts("w")} pieces, Black {counts("b")}</div>}
            {result.notes.map((n) => (
              <div key={n} className="status-line note">
                {n}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn ghost" onClick={onClose}>
          Cancel
        </button>
        <span className="spacer" />
        <button
          className="btn primary"
          disabled={!result.position}
          onClick={() => {
            if (!result.position) return;
            A.newGame(result.position.fen(), result.position.chess960);
            onClose();
          }}
        >
          Analyze this position
        </button>
      </div>
    </Modal>
  );
}
