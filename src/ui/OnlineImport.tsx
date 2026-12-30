/**
 * Import a player's completed games from Lichess or Chess.com through their
 * official public APIs. Downloading happens in the backend (one request at a
 * time, as both APIs ask); the result then goes through the regular PGN
 * import, which de-duplicates by game URL so repeat imports only add new games.
 *
 * This is for studying finished games. Games in progress are never requested
 * or imported.
 */
import { useEffect, useRef, useState } from "react";
import { backend, type OnlineProgress, type OnlineResult, type OnlineSite } from "../backend";
import { Modal } from "./Dialogs";

const KEY = "chessfuly.online.v1";

interface Remembered {
  usernames: Partial<Record<OnlineSite, string>>;
  /** `${site}:${lowercase username}` → start time (ms) of the last successful import. */
  last: Record<string, number>;
}

function load(): Remembered {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? "");
    return { usernames: r.usernames ?? {}, last: r.last ?? {} };
  } catch {
    return { usernames: {}, last: {} };
  }
}

export function rememberImport(site: OnlineSite, username: string, startedMs: number) {
  const r = load();
  r.usernames[site] = username;
  r.last[`${site}:${username.toLowerCase()}`] = startedMs;
  localStorage.setItem(KEY, JSON.stringify(r));
}

export const SITE_NAME: Record<OnlineSite, string> = { lichess: "Lichess", chesscom: "Chess.com" };

const CLASSES: [string, string][] = [
  ["bullet", "Bullet"],
  ["blitz", "Blitz"],
  ["rapid", "Rapid"],
  ["classical", "Classical"],
  ["daily", "Daily / correspondence"],
];

type Period = "new" | "1m" | "3m" | "12m" | "all";
const DAY = 86_400_000;

export function OnlineImportDialog({
  onClose,
  onDownloaded,
}: {
  onClose: () => void;
  onDownloaded: (r: OnlineResult, site: OnlineSite, username: string) => void;
}) {
  const remembered = useRef(load()).current;
  const [site, setSite] = useState<OnlineSite>("lichess");
  const [username, setUsername] = useState(remembered.usernames.lichess ?? "");
  const [period, setPeriod] = useState<Period>("3m");
  const [classes, setClasses] = useState<string[]>([]);
  const [ratedOnly, setRatedOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<OnlineProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lastKey = `${site}:${username.trim().toLowerCase()}`;
  const last = remembered.last[lastKey];

  useEffect(() => {
    setUsername(remembered.usernames[site] ?? "");
  }, [site, remembered]);

  useEffect(() => {
    // Default to "new since last import" when there was one.
    setPeriod((p) => (last ? "new" : p === "new" ? "3m" : p));
  }, [last]);

  useEffect(() => {
    let un: (() => void) | undefined;
    backend.onOnlineProgress(setProgress).then((u) => (un = u));
    return () => un?.();
  }, []);

  const start = async () => {
    const name = username.trim();
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(name)) {
      setError("Enter a username: letters, digits, _ and - only.");
      return;
    }
    setError(null);
    setBusy(true);
    setProgress(null);
    const now = Date.now();
    const sinceMs = period === "new" ? last : period === "1m" ? now - 31 * DAY : period === "3m" ? now - 92 * DAY : period === "12m" ? now - 366 * DAY : undefined;
    try {
      const r = await backend.onlineDownload({ site, username: name, sinceMs, timeClasses: classes, ratedOnly });
      onDownloaded(r, site, name);
    } catch (e) {
      const msg = String(e);
      if (msg !== "cancelled") setError(msg);
      setBusy(false);
    }
  };

  const toggle = (c: string) => setClasses((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));

  return (
    <Modal title="Import games from an online account" onClose={busy ? () => {} : onClose}>
      <div className="modal-body online-import">
        <div className="segmented" role="radiogroup" aria-label="Site">
          {(["lichess", "chesscom"] as OnlineSite[]).map((s) => (
            <button key={s} role="radio" aria-checked={site === s} className={site === s ? "on" : ""} disabled={busy} onClick={() => setSite(s)}>
              {SITE_NAME[s]}
            </button>
          ))}
        </div>

        <label className="field">
          <span>Username</span>
          <input
            className="input"
            value={username}
            disabled={busy}
            autoFocus
            spellCheck={false}
            placeholder={site === "lichess" ? "Lichess username" : "Chess.com username"}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !busy && start()}
          />
        </label>

        <label className="field">
          <span>Games</span>
          <select className="input" value={period} disabled={busy} onChange={(e) => setPeriod(e.target.value as Period)}>
            {last && <option value="new">New since last import ({new Date(last).toLocaleDateString()})</option>}
            <option value="1m">Last month</option>
            <option value="3m">Last 3 months</option>
            <option value="12m">Last 12 months</option>
            <option value="all">All games</option>
          </select>
        </label>

        <div className="field">
          <span>Time controls</span>
          <div className="check-row">
            {CLASSES.map(([id, label]) => (
              <label key={id} className="check">
                <input type="checkbox" checked={classes.includes(id)} disabled={busy} onChange={() => toggle(id)} /> {label}
              </label>
            ))}
          </div>
          <span className="muted small">None ticked imports every time control.</span>
        </div>

        <label className="check">
          <input type="checkbox" checked={ratedOnly} disabled={busy} onChange={(e) => setRatedOnly(e.target.checked)} /> Rated games only
        </label>

        {busy && (
          <div className="online-progress" aria-live="polite">
            <div className="progress indeterminate">
              <span />
            </div>
            <div className="small">
              {progress?.step ?? `Contacting ${SITE_NAME[site]}…`}
              {progress && progress.games > 0 ? ` · ${progress.games.toLocaleString()} games, ${(progress.bytes / 1e6).toFixed(1)} MB` : ""}
            </div>
          </div>
        )}
        {error && <div className="err small">{error}</div>}

        <p className="muted small">
          Only completed games are downloaded, through the {SITE_NAME[site]} public API, for analysis, preparation and study. Games in progress are never
          requested or imported. No sign-in is needed and nothing is sent except the username and filters. Games already in this database are skipped.
          {site === "lichess" ? " Lichess streams about 25 games per second, so large histories take a while." : ""}
        </p>
        <p className="muted small">
          Take Take Take and other apps: there is no public API Chessfuly can use. If the app lets you export your games as a PGN file, import that file
          with Import PGN….
        </p>

        <div className="btn-row">
          {busy ? (
            <button className="btn" onClick={() => backend.onlineCancel()}>
              Cancel
            </button>
          ) : (
            <>
              <button className="btn" onClick={onClose}>
                Close
              </button>
              <button className="btn primary" onClick={start} disabled={!username.trim()}>
                Download and import
              </button>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
