import "./migrate";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { restoreSession, startSessionAutosave } from "./state/store";
import { initAnalysis } from "./engine/analysis";
import { installHotkeys } from "./hotkeys";
import { backend } from "./backend";
import { loadOpenings } from "./chess/openings";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./styles/app.css";

window.addEventListener("error", (e) => backend.log("error", `ui error: ${e.message} @ ${e.filename}:${e.lineno}`));
window.addEventListener("unhandledrejection", (e) => backend.log("error", `ui rejection: ${String(e.reason)}`));

// External links open in the system browser; the app window never navigates away.
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.getAttribute("href")?.startsWith("#")) return;
  e.preventDefault();
  backend.openUrl(a.href).catch((err) => backend.log("warn", `open url failed: ${err}`));
});

restoreSession();
startSessionAutosave();
initAnalysis();
installHotkeys();
// Opening names and book moves (used by live move labels and the Openings view).
loadOpenings().catch((e) => backend.log("warn", `openings failed to load: ${e}`));

createRoot(document.getElementById("root")!).render(<App />);

// Fade out the splash once the first frame is painted.
requestAnimationFrame(() => {
  const s = document.getElementById("splash");
  if (!s) return;
  s.classList.add("hide");
  window.setTimeout(() => s.remove(), 450);
});
