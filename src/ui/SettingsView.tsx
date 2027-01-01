import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useSettings, HOTKEY_LABELS, DEFAULT_HOTKEYS, DEFAULT_ALT_ARROWS, BADGE_SHAPES, type Settings } from "../state/settings";
import { PIECE_SETS } from "./pieces";
import { BOARD_THEMES, BOARD_VIEWS, CUSTOM_THEME_ID, boardTheme } from "./boardStyle";
import { backend, isDesktop, type AppPaths } from "../backend";
import { useEngine } from "../engine/analysis";
import { comboFromEvent } from "../hotkeys";
import { playSound, SOUND_PACKS, type SoundKind } from "../sound";
import { Position, isFenError, parseSquare, type Move } from "../chess/core";
import type { Score } from "../engine/types";
import { Board, type DrawShape } from "./Board";
import { EvalBar } from "./EvalBar";
import { ClassIcon, CLASS_META } from "./ClassIcon";
import { CLASS_ORDER } from "../review/classify";
import { Icon } from "./Icon";

function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <div className="set-label">{label}</div>
        {hint && <div className="set-hint">{hint}</div>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button className={"toggle" + (value ? " on" : "")} role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} />;
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

function ColorPick({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="color-pick" title={label}>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      <span style={{ background: value }} />
    </label>
  );
}

const SECTIONS = [
  ["appearance", "Interface"],
  ["board", "Board"],
  ["arrows", "Arrows"],
  ["evalbar", "Evaluation bar"],
  ["review", "Game review"],
  ["sound", "Sound"],
  ["engine", "Engine"],
  ["keys", "Shortcuts"],
  ["data", "Data & privacy"],
  ["about", "About"],
] as const;

/** Ruy Lopez after 3...a6: a familiar position with a few natural candidate moves. */
const PREVIEW_FEN = "r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4";
const PREVIEW_SCORE = { cp: 32 } as Score;

/** A small playable board that reflects every appearance setting as it changes. */
function Preview() {
  const s = useSettings();
  const start = useMemo(() => {
    const p = Position.fromFen(PREVIEW_FEN);
    if (isFenError(p)) throw new Error(p.error);
    return p;
  }, []);
  const [pos, setPos] = useState(start);
  const [last, setLast] = useState<{ from: number; to: number } | null>(null);
  const fresh = pos === start;
  const arrows: DrawShape[] = useMemo(() => {
    if (!s.showEngineArrows || !fresh) return [];
    const out: DrawShape[] = [];
    ["b5a4", "b5c6", "e1g1", "b1c3", "d2d4"].slice(0, s.arrowCount).forEach((u, i) => {
      const m = start.parseUci(u);
      if (!m) return;
      const best = i === 0;
      out.push({
        orig: m.from,
        dest: m.to,
        brush: "engine",
        color: best ? s.arrowBestColor : s.arrowAltColors[(i - 1) % s.arrowAltColors.length],
        width: (best ? 0.19 : 0.145) * s.arrowWidth,
        opacity: best ? s.arrowOpacity : s.arrowOpacity * 0.78,
      });
    });
    return out.reverse();
  }, [s.showEngineArrows, s.arrowCount, s.arrowBestColor, s.arrowAltColors, s.arrowWidth, s.arrowOpacity, fresh, start]);
  // The untouched position shows ...a6 as the last move.
  const shownLast = fresh ? { from: parseSquare("a7"), to: parseSquare("a6") } : last;
  const onMove = (m: Move) => {
    const san = pos.san(m);
    setPos(pos.play(m));
    setLast({ from: m.from, to: m.to });
    playSound(san.includes("+") ? "check" : san.startsWith("O-O") ? "castle" : san.includes("x") ? "capture" : "move", true);
  };
  return (
    <div className="preview">
      <div className="preview-head">
        <span className="eyebrow">Live preview</span>
        <button className="btn ghost small" onClick={() => (setPos(start), setLast(null))} disabled={fresh} title="Reset the preview position">
          <Icon name="undo" size={14} /> Reset
        </button>
      </div>
      <div className="preview-stage">
        {s.showEvalBar && <EvalBar score={PREVIEW_SCORE} orientation="w" active={false} />}
        <div className="preview-board">
          <Board
            pos={pos}
            orientation="w"
            lastMove={shownLast}
            movable="both"
            onMove={onMove}
            autoShapes={arrows}
            badges={s.showClassifications && fresh ? [{ sq: parseSquare("a6"), cls: "book" }] : []}
          />
        </div>
      </div>
      <p className="preview-note">Move the pieces to try the legal-move indicators, animation and sound.</p>
    </div>
  );
}

export function SettingsView() {
  const s = useSettings();
  const sys = useEngine((e) => e.system);
  const [paths, setPaths] = useState<AppPaths | null>(null);
  const [recording, setRecording] = useState<string | null>(null);
  const [enginePath, setEnginePath] = useState<string | null>(null);
  const [active, setActive] = useState<string>("appearance");
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isDesktop) return;
    backend.appPaths().then(setPaths).catch(() => {});
    backend.engineBundled().then((e) => setEnginePath(e[0]?.exists ? e[0].path : null)).catch(() => {});
  }, []);
  const reveal = (p: string) => backend.reveal(p).catch((e) => backend.log("warn", `reveal failed: ${e}`));

  useEffect(() => {
    if (!recording) return;
    const k = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const combo = comboFromEvent(e);
      if (!combo || ["Ctrl", "Alt", "Shift"].includes(combo)) return;
      s.set({ hotkeys: { ...s.hotkeys, [recording]: combo } });
      setRecording(null);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [recording, s]);

  // Highlight the section in view.
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    // The active section is the last one whose top has scrolled past the upper
    // third of the pane; at the very bottom it is the last section.
    const update = () => {
      const sections = [...root.querySelectorAll<HTMLElement>("section[id^=set-]")];
      if (!sections.length) return;
      const limit = root.getBoundingClientRect().top + root.clientHeight / 3;
      let current = sections[0];
      for (const el of sections) if (el.getBoundingClientRect().top <= limit) current = el;
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 2) current = sections[sections.length - 1];
      setActive(current.id.replace("set-", ""));
    };
    update();
    root.addEventListener("scroll", update, { passive: true });
    return () => root.removeEventListener("scroll", update);
  }, []);

  const go = (id: string) => scroller.current?.querySelector(`#set-${id}`)?.scrollIntoView({ behavior: s.uiMotion ? "smooth" : "auto", block: "start" });
  const cores = sys?.logicalCores ?? navigator.hardwareConcurrency ?? 4;
  const memMb = sys?.totalMemoryMb ?? 8192;
  const resetGroup = (keys: (keyof Settings)[]) => s.resetKeys(keys);
  const custom = boardTheme(CUSTOM_THEME_ID, s);

  return (
    <div className="workspace settings-ws">
      <nav className="set-nav" aria-label="Settings sections">
        <h1 className="ws-title">Settings</h1>
        {SECTIONS.map(([id, label]) => (
          <button key={id} className={"set-nav-item" + (active === id ? " on" : "")} onClick={() => go(id)}>
            {label}
          </button>
        ))}
      </nav>

      <div className="set-main scroll" ref={scroller}>
        <section id="set-appearance" className="set-section">
          <h2>Interface</h2>
          <Row label="Theme" hint="System follows the Windows light/dark setting.">
            <Segmented label="Theme" value={s.theme} onChange={(v) => s.set({ theme: v })} options={[["dark", "Dark"], ["light", "Light"], ["system", "System"]]} />
          </Row>
          <Row label="Accent colour">
            <div className="accent-row" role="radiogroup" aria-label="Accent colour">
              {(["violet", "blue", "teal", "amber"] as const).map((a) => (
                <button key={a} role="radio" aria-checked={s.accent === a} className={"accent-dot a-" + a + (s.accent === a ? " on" : "")} onClick={() => s.set({ accent: a })} title={a[0].toUpperCase() + a.slice(1)} />
              ))}
            </div>
          </Row>
          <Row label="Interface motion" hint="Panel transitions and hover effects. Piece animation is under Board.">
            <Toggle value={s.uiMotion} onChange={(v) => s.set({ uiMotion: v })} label="Interface motion" />
          </Row>
        </section>

        <section id="set-board" className="set-section">
          <div className="set-section-head">
            <h2>Board</h2>
            <button className="btn ghost small" onClick={() => resetGroup(["boardTheme", "pieceSet", "coordinates", "animationMs", "showLegalMoves", "legalMoveStyle", "showLastMove", "lastMoveColor", "customLight", "customDark"])}>
              Reset board
            </button>
          </div>
          <div className="set-block">
            <div className="set-label">Board theme</div>
            <div className="theme-grid">
              {[...BOARD_THEMES, custom].map((t) => (
                <button key={t.id} className={"theme-tile" + (s.boardTheme === t.id ? " on" : "")} onClick={() => s.set({ boardTheme: t.id })} aria-pressed={s.boardTheme === t.id}>
                  <span className={"theme-sample" + (t.texture ? " tex-" + t.texture : "")} style={{ "--a": t.light, "--b": t.dark } as React.CSSProperties} />
                  <span className="theme-name">
                    {t.name}
                    {t.texture && <em>Texture</em>}
                  </span>
                </button>
              ))}
            </div>
            {s.boardTheme === CUSTOM_THEME_ID && (
              <div className="row gap custom-colors">
                <span className="muted small">Light squares</span>
                <ColorPick value={s.customLight} onChange={(v) => s.set({ customLight: v })} label="Light squares" />
                <span className="muted small">Dark squares</span>
                <ColorPick value={s.customDark} onChange={(v) => s.set({ customDark: v })} label="Dark squares" />
              </div>
            )}
          </div>
          <div className="set-block">
            <div className="set-label">Pieces</div>
            <div className="piece-sets">
              {PIECE_SETS.map((p) => (
                <button key={p.id} className={"piece-set" + (s.pieceSet === p.id ? " on" : "")} onClick={() => s.set({ pieceSet: p.id })} title={`${p.name} by ${p.author} (${p.license})`} aria-pressed={s.pieceSet === p.id}>
                  <span className="ps-row">
                    <span style={{ backgroundImage: `url("${p.url("w", "k")}")` }} />
                    <span style={{ backgroundImage: `url("${p.url("w", "n")}")` }} />
                    <span style={{ backgroundImage: `url("${p.url("b", "q")}")` }} />
                    <span style={{ backgroundImage: `url("${p.url("b", "p")}")` }} />
                  </span>
                  <em>{p.name}</em>
                </button>
              ))}
            </div>
          </div>
          <div className="set-block">
            <div className="set-label">Camera angle</div>
            <div className="view-chips" role="radiogroup" aria-label="Camera angle">
              {BOARD_VIEWS.map((v) => (
                <button key={v.id} role="radio" aria-checked={s.boardView === v.id} className={"view-chip" + (s.boardView === v.id ? " on" : "")} onClick={() => s.set({ boardView: v.id })}>
                  <span className="view-chip-stage">
                    <span className="mini" style={{ transform: `rotateX(${v.rx}deg) rotateZ(${v.rz}deg)` }} />
                  </span>
                  {v.name}
                </button>
              ))}
            </div>
          </div>
          <Row label="Coordinates">
            <Segmented label="Coordinates" value={s.coordinates} onChange={(v) => s.set({ coordinates: v })} options={[["inside", "On squares"], ["outside", "Around board"], ["off", "Off"]]} />
          </Row>
          <Row label="Legal moves" hint="Shown when a piece is selected or dragged.">
            <div className="row gap">
              <Toggle value={s.showLegalMoves} onChange={(v) => s.set({ showLegalMoves: v })} label="Legal moves" />
              <Segmented label="Indicator style" value={s.legalMoveStyle} onChange={(v) => s.set({ legalMoveStyle: v })} options={[["dots", "Dots"], ["rings", "Rings"], ["squares", "Squares"]]} />
            </div>
          </Row>
          <Row label="Highlight last move">
            <div className="row gap">
              <Toggle value={s.showLastMove} onChange={(v) => s.set({ showLastMove: v })} label="Last move" />
              <ColorPick value={s.lastMoveColor} onChange={(v) => s.set({ lastMoveColor: v })} label="Last-move colour" />
            </div>
          </Row>
          <Row label="Piece animation" hint={s.animationMs === 0 ? "Off" : `${s.animationMs} ms`}>
            <input className="range" type="range" min={0} max={400} step={10} value={s.animationMs} onChange={(e) => s.set({ animationMs: +e.target.value })} aria-label="Animation speed" />
          </Row>
        </section>

        <section id="set-arrows" className="set-section">
          <div className="set-section-head">
            <h2>Arrows</h2>
            <button className="btn ghost small" onClick={() => resetGroup(["showEngineArrows", "arrowCount", "arrowBestColor", "arrowAltColors", "arrowWidth", "arrowOpacity"])}>
              Reset arrows
            </button>
          </div>
          <Row label="Engine arrows" hint="Drawn for the engine's top lines while analysis runs.">
            <div className="row gap">
              <Toggle value={s.showEngineArrows} onChange={(v) => s.set({ showEngineArrows: v })} label="Engine arrows" />
              <select className="input" value={s.arrowCount} onChange={(e) => s.set({ arrowCount: +e.target.value })} aria-label="Number of arrows">
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "Best move only" : `Top ${n} moves`}
                  </option>
                ))}
              </select>
            </div>
          </Row>
          <Row label="Colours" hint="Best move first, then the alternatives in engine order.">
            <div className="row gap">
              <ColorPick value={s.arrowBestColor} onChange={(v) => s.set({ arrowBestColor: v })} label="Best move" />
              <span className="sep" />
              {s.arrowAltColors.map((c, i) => (
                <ColorPick key={i} value={c} onChange={(v) => s.set({ arrowAltColors: s.arrowAltColors.map((x, j) => (j === i ? v : x)) })} label={`Alternative ${i + 1}`} />
              ))}
            </div>
          </Row>
          <Row label="Thickness" hint={`${Math.round(s.arrowWidth * 100)}%`}>
            <input className="range" type="range" min={0.5} max={1.8} step={0.05} value={s.arrowWidth} onChange={(e) => s.set({ arrowWidth: +e.target.value })} aria-label="Arrow thickness" />
          </Row>
          <Row label="Opacity" hint={`${Math.round(s.arrowOpacity * 100)}%`}>
            <input className="range" type="range" min={0.3} max={1} step={0.05} value={s.arrowOpacity} onChange={(e) => s.set({ arrowOpacity: +e.target.value })} aria-label="Arrow opacity" />
          </Row>
          <p className="set-note">
            Your own arrows: right-drag on the board (Shift, Ctrl or Alt for red, blue or yellow); right-click a square to circle it.
            {s.arrowAltColors.join() !== DEFAULT_ALT_ARROWS.join() ? " Custom alternative colours are in use." : ""}
          </p>
        </section>

        <section id="set-evalbar" className="set-section">
          <h2>Evaluation bar</h2>
          <Row label="Show evaluation bar">
            <Toggle value={s.showEvalBar} onChange={(v) => s.set({ showEvalBar: v })} label="Evaluation bar" />
          </Row>
          <Row label="Style">
            <Segmented label="Evaluation bar style" value={s.evalBarStyle} onChange={(v) => s.set({ evalBarStyle: v })} options={[["classic", "Classic"], ["slim", "Slim"]]} />
          </Row>
          <Row label="Show the score on the bar">
            <Toggle value={s.evalBarNumbers} onChange={(v) => s.set({ evalBarNumbers: v })} label="Score on bar" />
          </Row>
        </section>

        <section id="set-review" className="set-section">
          <h2>Game review</h2>
          <Row label="Move classifications" hint="Labels in the move list and a badge on the board after a review.">
            <Toggle value={s.showClassifications} onChange={(v) => s.set({ showClassifications: v })} label="Move classifications" />
          </Row>
          <Row label="Badge shape" hint="Outline of the classification badges on the board and in the move list.">
            <div className="shape-chips" role="radiogroup" aria-label="Badge shape">
              {BADGE_SHAPES.map((sh) => (
                <button key={sh} role="radio" aria-checked={s.badgeShape === sh} className={"shape-chip" + (s.badgeShape === sh ? " on" : "")} onClick={() => s.set({ badgeShape: sh })} title={sh[0].toUpperCase() + sh.slice(1)}>
                  <ClassIcon cls="exceptional" size={24} title={false} shape={sh} />
                  <span>{sh[0].toUpperCase() + sh.slice(1)}</span>
                </button>
              ))}
            </div>
          </Row>
          <div className="class-legend">
            {CLASS_ORDER.map((c) => (
              <div key={c} className="class-legend-item">
                <ClassIcon cls={c} size={22} title={false} />
                <div>
                  <b>{CLASS_META[c].label}</b>
                  <span>{CLASS_META[c].tip}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section id="set-sound" className="set-section">
          <h2>Sound</h2>
          <Row label="Board sounds">
            <Toggle value={s.sounds} onChange={(v) => s.set({ sounds: v })} label="Sounds" />
          </Row>
          <Row label="Volume" hint={`${Math.round(s.soundVolume * 100)}%`}>
            <input className="range" type="range" min={0} max={1} step={0.05} value={s.soundVolume} onChange={(e) => s.set({ soundVolume: +e.target.value })} onPointerUp={() => playSound("move", true)} aria-label="Volume" />
          </Row>
          <Row label="Sound set" hint="All sets are synthesised by Chessfuly; no recorded audio is used.">
            <div className="shape-chips" role="radiogroup" aria-label="Sound set">
              {SOUND_PACKS.map(([v, l]) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={s.soundPack === v}
                  className={"shape-chip sound-chip" + (s.soundPack === v ? " on" : "")}
                  onClick={() => {
                    s.set({ soundPack: v });
                    window.setTimeout(() => playSound("move", true), 0);
                  }}
                >
                  <Icon name="volume" size={16} />
                  <span>{l}</span>
                </button>
              ))}
            </div>
          </Row>
          <div className="sound-try">
            {(
              [
                ["move", "Move"],
                ["capture", "Capture"],
                ["castle", "Castle"],
                ["check", "Check"],
                ["promote", "Promotion"],
                ["end", "Game end"],
              ] as [SoundKind, string][]
            ).map(([k, l]) => (
              <button key={k} className="btn small" onClick={() => playSound(k, true)}>
                <Icon name="volume" size={14} /> {l}
              </button>
            ))}
          </div>
        </section>

        <section id="set-engine" className="set-section">
          <h2>Engine</h2>
          <Row label="Maximum preset: threads" hint={`0 = all ${cores} logical cores`}>
            <input className="input narrow" type="number" min={0} max={cores} value={s.maxThreads} onChange={(e) => s.set({ maxThreads: Math.max(0, Math.min(cores, +e.target.value || 0)) })} />
          </Row>
          <Row label="Maximum preset: hash (MB)" hint={`0 = automatic (a quarter of ${Math.round(memMb / 1024)} GB RAM, up to 8 GB)`}>
            <input className="input narrow" type="number" min={0} max={Math.floor(memMb * 0.75)} step={64} value={s.maxHashMb} onChange={(e) => s.set({ maxHashMb: Math.max(0, Math.min(Math.floor(memMb * 0.75), +e.target.value || 0)) })} />
          </Row>
          <Row label="Syzygy tablebases" hint="Folder with .rtbw/.rtbz files; separate several folders with ;">
            <div className="row gap">
              <input className="input" value={s.syzygyPath} onChange={(e) => s.set({ syzygyPath: e.target.value })} placeholder="Not configured" />
              {isDesktop && (
                <button
                  className="btn small"
                  onClick={async () => {
                    const dir = await open({ directory: true });
                    if (typeof dir === "string") s.set({ syzygyPath: dir });
                  }}
                >
                  Browse…
                </button>
              )}
            </div>
          </Row>
        </section>

        <section id="set-keys" className="set-section">
          <div className="set-section-head">
            <h2>Keyboard shortcuts</h2>
            <button className="btn ghost small" onClick={() => s.set({ hotkeys: DEFAULT_HOTKEYS })}>
              Restore defaults
            </button>
          </div>
          <div className="hotkeys">
            {Object.keys(DEFAULT_HOTKEYS).map((a) => (
              <div key={a} className="hotkey-row">
                <span>{HOTKEY_LABELS[a]}</span>
                <button className={"kbd-btn" + (recording === a ? " rec" : "")} onClick={() => setRecording(a)}>
                  {recording === a ? "Press keys…" : s.hotkeys[a]}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section id="set-data" className="set-section">
          <h2>Data & privacy</h2>
          <p className="set-note">Chessfuly works offline. Games, databases and settings are stored only on this computer; no account is needed.</p>
          {paths && (
            <div className="kv">
              <span>Data folder</span>
              <span className="mono small">{paths.data}</span>
              <span>Default database</span>
              <span className="mono small">{paths.defaultDatabase}</span>
              <span>Diagnostic logs</span>
              <span className="mono small">{paths.logs}</span>
            </div>
          )}
          <div className="btn-row">
            {paths && (
              <>
                <button className="btn small" onClick={() => reveal(paths.defaultDatabase)}>
                  Show database in Explorer
                </button>
                <button className="btn small" onClick={() => reveal(paths.logs)}>
                  Show logs
                </button>
              </>
            )}
            <button className="btn small danger" onClick={() => s.reset()}>
              Reset all settings
            </button>
          </div>
        </section>

        <section id="set-about" className="set-section about">
          <h2>About</h2>
          <div className="about-head">
            <img src="/chessfuly.png" alt="" width={56} height={56} />
            <div>
              <b>Chessfuly</b> 0.2.0
              <div className="muted small">
                Created by Savigawd ·{" "}
                <a href="https://savigawd.com" target="_blank" rel="noreferrer">
                  savigawd.com
                </a>
              </div>
            </div>
          </div>
          <p className="set-note">
            Includes Stockfish 19, free software under the GNU GPL v3 or later, © the Stockfish developers (see AUTHORS). Its complete source code ships with Chessfuly as{" "}
            <span className="mono">stockfish-19-source.zip</span> next to the engine, and is published at{" "}
            <a href="https://github.com/official-stockfish/Stockfish/tree/sf_19">github.com/official-stockfish/Stockfish</a>. Stockfish runs as a separate program; you may replace it with any build you
            like. Piece sets: Chessnut by Alexis Luengas (Apache-2.0); Fantasy and Spatial by Maurizio Monge (MIT). Chessfuly pieces, icons, board textures and sounds are original. Library game scores
            are historical records; their descriptions were written for Chessfuly.
          </p>
          {enginePath && (
            <div className="btn-row">
              <button className="btn small" onClick={() => reveal(enginePath)}>
                Show Stockfish, its license and source
              </button>
            </div>
          )}
        </section>
      </div>

      <aside className="set-preview">
        <Preview />
      </aside>
    </div>
  );
}
