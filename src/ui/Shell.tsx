import { useMemo, useState } from "react";
import { useApp, type Workspace } from "../state/store";
import { Icon } from "./Icon";
import { Modal } from "./Dialogs";
import { importParsedToDatabase, openParsed, usePgnBrowser } from "../actions";
import { isDesktop } from "../backend";

const NAV: { id: Workspace; label: string; icon: string }[] = [
  { id: "analysis", label: "Analyze", icon: "board" },
  { id: "library", label: "Library", icon: "library" },
  { id: "games", label: "Games", icon: "database" },
  { id: "engines", label: "Engines", icon: "engine" },
];

/** Navigation rail: brand mark, workspaces, settings pinned at the bottom. */
export function Sidebar() {
  const workspace = useApp((s) => s.workspace);
  const setWorkspace = useApp((s) => s.setWorkspace);
  const item = (n: { id: Workspace; label: string; icon: string }) => (
    <button key={n.id} className={"rail-item" + (workspace === n.id ? " on" : "")} onClick={() => setWorkspace(n.id)} aria-current={workspace === n.id ? "page" : undefined}>
      <Icon name={n.icon} size={20} />
      <span>{n.label}</span>
    </button>
  );
  return (
    <nav className="rail" aria-label="Workspaces">
      <div className="rail-brand" title="Chessfuly by Savigawd">
        <img src="/chessfuly.png" alt="Chessfuly" width={34} height={34} />
      </div>
      <div className="rail-items">{NAV.map(item)}</div>
      <span className="spacer" />
      {item({ id: "settings", label: "Settings", icon: "settings" })}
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
