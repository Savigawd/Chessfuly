import { useEffect, useState } from "react";
import { useApp } from "./state/store";
import { useSettings } from "./state/settings";
import { Sidebar, Toasts, PgnBrowser } from "./ui/Shell";
import { AnalysisView } from "./ui/AnalysisView";
import { GamesView } from "./ui/GamesView";
import { LibraryView } from "./ui/LibraryView";
import { OpeningsView } from "./ui/OpeningsView";
import { HomeView } from "./ui/HomeView";
import { EnginesView } from "./ui/EnginesView";
import { SettingsView } from "./ui/SettingsView";
import { DialogHost } from "./ui/Dialogs";
import { SvgDefs } from "./ui/ClassIcon";
import { openPgnText } from "./actions";
import { warmSounds } from "./sound";

export function App() {
  const workspace = useApp((s) => s.workspace);
  const zen = useApp((s) => s.zen);
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);
  const uiMotion = useSettings((s) => s.uiMotion);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => (root.dataset.theme = theme === "system" ? (mq.matches ? "light" : "dark") : theme);
    apply();
    root.dataset.accent = accent;
    root.dataset.motion = uiMotion ? "on" : "off";
    if (theme !== "system") return;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme, accent, uiMotion]);

  useEffect(() => {
    // Render the board sounds ahead of the first move.
    const t = window.setTimeout(() => warmSounds(), 800);
    return () => window.clearTimeout(t);
  }, []);

  // Drag-and-drop PGN/FEN files or text anywhere in the window.
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (files.length) {
      for (const f of files) openPgnText(await f.text(), f.name);
      return;
    }
    const text = e.dataTransfer.getData("text/plain");
    if (text) openPgnText(text, "Dropped text");
  };

  return (
    <div
      className={"app" + (zen ? " zen" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {!zen && workspace !== "home" && <Sidebar />}
      <main className="main">
        {workspace === "home" && <HomeView />}
        {workspace === "analysis" && <AnalysisView />}
        {workspace === "openings" && <OpeningsView />}
        {workspace === "library" && <LibraryView />}
        {workspace === "games" && <GamesView />}
        {workspace === "engines" && <EnginesView />}
        {workspace === "settings" && <SettingsView />}
      </main>
      {dragging && <div className="drop-overlay">Drop PGN or FEN to open</div>}
      <PgnBrowser />
      <SvgDefs />
      <DialogHost />
      <Toasts />
    </div>
  );
}
