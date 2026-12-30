/**
 * Opening explorer over the active local database: the moves played from the
 * current position, how often, and how those games ended. Purely statistical:
 * counts are shown next to every percentage so small samples are obvious.
 */
import { useEffect, useState } from "react";
import { backend, isDesktop, type ExplorerResult } from "../backend";
import { positionHash } from "../chess/poshash";
import { moveNumberLabel } from "../chess/game";
import { playMove } from "../actions";
import { activeDbPath, dbName, showGamesWithPosition, useDb } from "../db/dbState";
import { INDEX_PLIES } from "../db/prepare";
import { currentNode, useActiveTab } from "../state/store";
import { Icon } from "./Icon";

/** Below this many games a line's percentages are flagged as a small sample. */
const SMALL_SAMPLE = 10;

function pct(n: number, of: number) {
  return of ? (n / of) * 100 : 0;
}

export function ExplorerPanel() {
  const tab = useActiveTab();
  const node = currentNode(tab);
  const dbPath = useDb((s) => s.path);
  const version = useDb((s) => s.version);
  // The result together with the position it was fetched for, so a stale
  // result is never rendered against the new position while the next loads.
  const [shown, setShown] = useState<{ hash: number; pos: typeof node.pos; label: string; result: ExplorerResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const pos = node.pos;
  const hash = positionHash(pos);
  const label = node.ply === 0 ? "the starting position" : `${moveNumberLabel(node)} ${node.san}`;
  const beyondIndex = node.ply > INDEX_PLIES;

  useEffect(() => {
    if (!isDesktop) return;
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const path = dbPath ?? (await activeDbPath());
        const r = await backend.dbExplore(path, hash);
        if (!cancelled) {
          setShown({ hash, pos, label, result: r });
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, dbPath, version]);

  if (!isDesktop) return <div className="muted pad">The opening explorer uses the local database in the desktop app.</div>;

  const fresh = shown?.hash === hash;
  const data = shown?.result ?? null;
  const rows = (data?.moves ?? []).filter((m) => m.uci);
  const ended = data?.moves.find((m) => !m.uci);

  return (
    <div className="explorer">
      <div className="explorer-head">
        <span className="muted small">
          {dbPath ? dbName(dbPath) : "Database"} · {data ? `${data.total.toLocaleString()} game${data.total === 1 ? "" : "s"} reached ${shown!.label}` : "…"}
          {data ? ` · ${data.ms} ms` : ""}
        </span>
        <span className="spacer" />
        {!!data?.total && (
          <button className="btn small" onClick={() => showGamesWithPosition(shown!.pos, shown!.label)}>
            <Icon name="database" size={13} /> Show these games
          </button>
        )}
      </div>
      {error && <div className="err small">{error}</div>}
      {beyondIndex && <div className="muted small">Only the first {INDEX_PLIES / 2} moves of each game are indexed, so later positions are not found.</div>}
      {fresh && data && !data.total && !beyondIndex && (
        <div className="muted small explorer-empty">
          No game in this database reached this position. Import games in the Games view to build your explorer.
        </div>
      )}
      {rows.length > 0 && (
        <table className={"table compact explorer-table" + (fresh ? "" : " stale")} aria-busy={loading || !fresh}>
          <thead>
            <tr>
              <th>Move</th>
              <th className="num">Games</th>
              <th className="num">Share</th>
              <th>White wins / draws / Black wins</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const mv = shown!.pos.parseUci(m.uci!);
              const san = mv ? shown!.pos.san(mv) : m.uci!;
              const decided = m.white + m.draws + m.black;
              const small = m.games < SMALL_SAMPLE;
              return (
                <tr key={m.uci} className="explorer-row" onClick={() => fresh && mv && playMove(mv)} title={mv && fresh ? `Play ${san}` : undefined}>
                  <td className="mono">
                    <b>{san}</b>
                  </td>
                  <td className="num">{m.games.toLocaleString()}</td>
                  <td className="num">{pct(m.games, data!.total).toFixed(1)}%</td>
                  <td>
                    {decided ? (
                      <div className={"wdl-bar" + (small ? " small-sample" : "")} title={`${m.white} White wins, ${m.draws} draws, ${m.black} Black wins${small ? " (small sample)" : ""}`}>
                        <span className="w" style={{ width: `${pct(m.white, decided)}%` }}>
                          {pct(m.white, decided) >= 12 ? `${pct(m.white, decided).toFixed(0)}%` : ""}
                        </span>
                        <span className="d" style={{ width: `${pct(m.draws, decided)}%` }}>
                          {pct(m.draws, decided) >= 12 ? `${pct(m.draws, decided).toFixed(0)}%` : ""}
                        </span>
                        <span className="b" style={{ width: `${pct(m.black, decided)}%` }}>
                          {pct(m.black, decided) >= 12 ? `${pct(m.black, decided).toFixed(0)}%` : ""}
                        </span>
                      </div>
                    ) : (
                      <span className="muted small">no finished games</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {ended && <div className="muted small">{ended.games.toLocaleString()} game{ended.games === 1 ? "" : "s"} ended in this position.</div>}
      {rows.some((m) => m.games < SMALL_SAMPLE) && (
        <div className="muted small">Faded bars: fewer than {SMALL_SAMPLE} games, too few to read much into the result split.</div>
      )}
    </div>
  );
}
