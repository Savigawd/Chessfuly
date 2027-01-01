import { useEffect, useMemo, useRef } from "react";
import { version } from "../../package.json";
import { LIBRARY, replay } from "../library";
import { useApp, type Workspace } from "../state/store";
import { useSettings } from "../state/settings";
import { pieceSet } from "./pieces";
import { boardTheme } from "./boardStyle";
import { Icon } from "./Icon";
import { SocialLinks } from "./Socials";

const MODES: { id: Workspace; title: string; blurb: string; icon: string }[] = [
  { id: "analysis", title: "Analyze", blurb: "Stockfish analysis, game review and move-by-move accuracy", icon: "board" },
  { id: "openings", title: "Openings", blurb: "Every named opening and variation, with master games and a trainer", icon: "target" },
  { id: "library", title: "Library", blurb: "Landmark games from the history of chess, checked move by move", icon: "library" },
  { id: "games", title: "My Games", blurb: "Your database, PGN files and finished games from Lichess and Chess.com", icon: "database" },
];

/** The Opera Game's final position (Morphy, Paris 1858), drawn as a slowly turning 3D board. */
const SHOWCASE = "opera-1858";

export function HomeView() {
  const setWorkspace = useApp((s) => s.setWorkspace);
  const tabs = useApp((s) => s.tabs);
  const moves = tabs.reduce((n, t) => n + t.game.mainline().length - 1, 0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    refs.current[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement).matches("input, textarea, select")) return;
      const n = Number(e.key);
      if (n >= 1 && n <= MODES.length) {
        e.preventDefault();
        setWorkspace(MODES[n - 1].id);
        return;
      }
      const i = refs.current.findIndex((r) => r === document.activeElement);
      const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (step) {
        e.preventDefault();
        refs.current[(Math.max(i, 0) + step + MODES.length) % MODES.length]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setWorkspace]);

  return (
    <div className="home">
      <div className="home-glow" aria-hidden="true" />
      <ShowcaseBoard />
      <header className="home-top">
        <button className="icon-btn" onClick={() => setWorkspace("engines")} title="Engines" aria-label="Engines">
          <Icon name="engine" size={18} />
        </button>
        <button className="icon-btn" onClick={() => setWorkspace("settings")} title="Settings" aria-label="Settings">
          <Icon name="settings" size={18} />
        </button>
      </header>

      <div className="home-center">
        <div className="home-brand">
          <img src="/chessfuly.png" alt="" width={84} height={84} />
          <h1 className="home-word">Chessfuly</h1>
          <p className="home-tag">Analyze, study and learn chess</p>
        </div>
        <nav className="home-modes" aria-label="Main menu">
          {MODES.map((m, i) => (
            <button key={m.id} ref={(el) => void (refs.current[i] = el)} className={"home-mode m-" + m.id} onClick={() => setWorkspace(m.id)}>
              <span className="home-key mono">{i + 1}</span>
              <span className="home-mode-icon">
                <Icon name={m.icon} size={30} />
              </span>
              <span className="home-mode-title">{m.title}</span>
              <span className="home-mode-blurb">{m.id === "analysis" && moves > 0 ? `Continue: ${tabs.length} open ${tabs.length === 1 ? "tab" : "tabs"}` : m.blurb}</span>
              <span className="home-mode-go">
                Enter <Icon name="forward" size={14} />
              </span>
            </button>
          ))}
        </nav>
        <p className="home-hint muted small">Press 1–4 or use the arrow keys</p>
      </div>

      <footer className="home-foot">
        <SocialLinks />
        <span className="home-by">
          by <a href="https://savigawd.com">Savigawd</a>
        </span>
        <span className="spacer" />
        <span className="home-ver mono">v{version}</span>
      </footer>
    </div>
  );
}

function ShowcaseBoard() {
  const settings = useSettings();
  const set = pieceSet(settings.pieceSet);
  const theme = boardTheme(settings.boardTheme, settings);
  const pos = useMemo(() => {
    const g = LIBRARY.find((x) => x.id === SHOWCASE);
    if (!g) return null;
    const ps = replay(g);
    return ps[ps.length - 1];
  }, []);
  if (!pos) return null;
  const cells = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = (7 - row) * 8 + col;
      const p = pos.get(sq);
      cells.push(
        <div key={sq} className={"sc-sq " + ((row + col) % 2 ? "d" : "l")}>
          {p && <i className="sc-piece" style={{ backgroundImage: `url("${set.url(p.color, p.role)}")` }} />}
        </div>,
      );
    }
  }
  return (
    <div className="showcase" aria-hidden="true" style={{ "--sq-light": theme.light, "--sq-dark": theme.dark } as React.CSSProperties}>
      <div className="sc-board">{cells}</div>
    </div>
  );
}
