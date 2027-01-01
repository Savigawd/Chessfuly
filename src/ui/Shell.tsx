import { useMemo, useState } from "react";
import { useApp, type Workspace } from "../state/store";
import { Icon } from "./Icon";
import { Modal } from "./Dialogs";
import { importParsedToDatabase, openParsed, usePgnBrowser } from "../actions";
import { isDesktop } from "../backend";
import { SocialLinks } from "./Socials";
import { useSettings } from "../state/settings";

const NAV: { id: Workspace; label: string; icon: string }[] = [
  { id: "analysis", label: "Analyze", icon: "board" },
  { id: "openings", label: "Openings", icon: "target" },
  { id: "library", label: "Library", icon: "library" },
  { id: "games", label: "My Games", icon: "database" },
  { id: "engines", label: "Engines", icon: "engine" },
];

/** Side panel: brand, workspaces, settings, social links; collapses to icons. */
export function Sidebar() {
  const workspace = useApp((s) => s.workspace);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const setSettings = useSettings((s) => s.set);
  const item = (n: { id: Workspace; label: string; icon: string }) => (
    <button
      key={n.id}
      className={"rail-item" + (workspace === n.id ? " on" : "")}
      onClick={() => setWorkspace(n.id)}
      aria-current={workspace === n.id ? "page" : undefined}
      title={collapsed ? n.label : undefined}
    >
      <Icon name={n.icon} size={20} />
      <span className="rail-label">{n.label}</span>
    </button>
  );
  return (
    <nav className={"rail" + (collapsed ? " collapsed" : "")} aria-label="Workspaces">
      <button className="rail-brand" title="Main menu" aria-label="Main menu" onClick={() => setWorkspace("home")}>
        <img src="/chessfuly.png" alt="" width={36} height={36} />
        <span className="rail-word">Chessfuly</span>
      </button>
      <div className="rail-items">{NAV.map(item)}</div>
      <span className="spacer" />
      {item({ id: "settings", label: "Settings", icon: "settings" })}
      <div className="rail-foot">
        <SocialLinks className="rail-socials" />
        <a className="rail-by" href="https://savigawd.com" target="_blank" rel="noreferrer" title="savigawd.com">
          by <b>Savigawd</b>
        </a>
        <button className="icon-btn rail-collapse" onClick={() => setSettings({ sidebarCollapsed: !collapsed })} title={collapsed ? "Expand side panel" : "Collapse side panel"} aria-label={collapsed ? "Expand side panel" : "Collapse side panel"} aria-expanded={!collapsed}>
          <Icon name="sidebar" size={18} />
        </button>
      </div>
    </nav>
  );
}
export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={"toast " + t.kind} onClick={() => dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function PgnBrowser() {
  const { games, source } = usePgnBrowser();
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useApp((s) => s.toast);
  const list = useMemo(() => {
    if (!games) return [];
    const f = filter.toLowerCase();
    return games
      .map((g, i) => ({ g, i, h: Object.fromEntries(g.headers) as Record<string, string> }))
      .filter(({ h }) => !f || `${h.White} ${h.Black} ${h.Event} ${h.Site} ${h.Date}`.toLowerCase().includes(f));
  }, [games, filter]);
  if (!games) return null;
  const close = () => usePgnBrowser.setState({ games: null, source: "" });
  const shown = list.slice(0, 2000);
  return (
    <Modal title={`${source} — ${games.length.toLocaleString()} games`} onClose={close} wide>
      <div className="modal-body">
        <input className="input" placeholder="Filter by player, event, site or date" value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
        <div className="pgn-list">
          {shown.map(({ g, i, h }) => (
            <button
              key={i}
              className="pgn-item"
              onClick={() => {
                openParsed(g);
                close();
              }}
            >
              <span className="pgn-players">
                {h.White ?? "?"} – {h.Black ?? "?"}
              </span>
              <span className="muted">{h.Result ?? g.result}</span>
              <span className="muted small">
                {[h.Event, h.Date].filter((x) => x && x !== "?").join(" · ")}
              </span>
            </button>
          ))}
          {list.length > shown.length && <div className="muted small pad">Showing the first {shown.length} matches. Refine the filter to see more.</div>}
        </div>
      </div>
      <div className="modal-foot">
        <span className="muted small">Click a game to open it in a new tab.</span>
        <span className="spacer" />
        {isDesktop && (
          <button
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await importParsedToDatabase(games);
              setBusy(false);
              toast(`Imported ${r.saved} games${r.duplicates ? ` (${r.duplicates} duplicates)` : ""}${r.failed ? `, ${r.failed} failed` : ""}`, r.failed ? "error" : "success");
              close();
            }}
          >
            {busy ? "Importing…" : "Save all to My Games"}
          </button>
        )}
      </div>
    </Modal>
  );
}
