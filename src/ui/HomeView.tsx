import { useEffect, useRef } from "react";
import { version } from "../../package.json";
import { useApp, type Workspace } from "../state/store";
import { pieceSet } from "./pieces";
import { Icon } from "./Icon";
import { SocialLinks } from "./Socials";

const MODES: { id: Workspace; title: string; blurb: string; icon: string }[] = [
  { id: "analysis", title: "Analyze", blurb: "Stockfish analysis, game review and move-by-move accuracy", icon: "board" },
  { id: "openings", title: "Openings", blurb: "Every named opening and variation, with master games and a trainer", icon: "target" },
  { id: "library", title: "Library", blurb: "Landmark games from the history of chess, checked move by move", icon: "library" },
  { id: "games", title: "My Games", blurb: "Your database, PGN files and finished games from Lichess and Chess.com", icon: "database" },
];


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
      <Scene />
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
          <div className="home-emblem">
            <span className="home-halo" aria-hidden="true" />
            <img src="/chessfuly.png" alt="" width={104} height={104} />
          </div>
          <h1 className="home-word">Chessfuly</h1>
          <p className="home-tag">Analyze · Learn · Master</p>
        </div>
        <nav className="home-modes" aria-label="Main menu">
          {MODES.map((m, i) => (
            <button key={m.id} ref={(el) => void (refs.current[i] = el)} className={"home-mode m-" + m.id} onClick={() => setWorkspace(m.id)}>
              <span className="home-key mono">{i + 1}</span>
              <span className="home-mode-icon">
                <Icon name={m.icon} size={28} />
              </span>
              <span className="home-mode-title">{m.title}</span>
              <span className="home-mode-blurb">{m.id === "analysis" && moves > 0 ? `Continue: ${tabs.length} open ${tabs.length === 1 ? "tab" : "tabs"}` : m.blurb}</span>
            </button>
          ))}
        </nav>
        <p className="home-hint muted small">Press 1–4, or use the arrow keys and Enter</p>
      </div>

      <footer className="home-foot">
        <SocialLinks />
        <a className="home-by" href="https://savigawd.com" target="_blank" rel="noreferrer">
          by <b>Savigawd</b>
        </a>
        <span className="spacer" />
        <span className="home-ver mono">v{version}</span>
      </footer>
    </div>
  );
}

/** Backdrop: a neon grid floor running to the horizon, with piece silhouettes standing on it. */
function Scene() {
  const set = pieceSet("chessfuly");
  const piece = (cls: string, role: "k" | "q" | "n" | "r" | "b" | "p") => <i className={"home-piece " + cls} style={{ backgroundImage: `url("${set.url("b", role)}")` }} />;
  return (
    <div className="home-scene" aria-hidden="true">
      <div className="home-sky" />
      <div className="home-floor">
        <div className="home-grid" />
      </div>
      <div className="home-horizon" />
      {piece("pk", "k")}
      {piece("pq", "q")}
      {piece("pn", "n")}
      {piece("pr", "r")}
      {piece("pb", "b")}
      {piece("pp", "p")}
    </div>
  );
}
