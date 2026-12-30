import { useState } from "react";
import { useActiveTab, useApp } from "../state/store";

const FIELDS: [string, string][] = [
  ["White", "White"],
  ["WhiteElo", "Elo"],
  ["Black", "Black"],
  ["BlackElo", "Elo"],
  ["Event", "Event"],
  ["Site", "Site"],
  ["Date", "Date"],
  ["Round", "Round"],
  ["ECO", "ECO"],
  ["Opening", "Opening"],
  ["TimeControl", "Time control"],
];

const RESULTS = ["*", "1-0", "0-1", "1/2-1/2"];
const HIDDEN = new Set(["SetUp", "FEN", "Result", ...FIELDS.map(([k]) => k)]);

export function GameInfo() {
  const tab = useActiveTab();
  const mutate = useApp((s) => s.mutate);
  const game = tab.game;
  const [newKey, setNewKey] = useState("");

  const commit = (key: string, value: string) => {
    const v = value.trim();
    if ((game.header(key) ?? "") === v) return;
    mutate((t) => {
      if (v) t.game.setHeader(key, v);
      else t.game.removeHeader(key);
    });
  };

  const extra = game.headers.filter(([k]) => !HIDDEN.has(k));

  return (
    <div className="game-info">
      <div className="info-grid">
        {FIELDS.map(([k, label]) => (
          <label key={k} className={"info-field" + (k.endsWith("Elo") ? " narrow" : "")}>
            <span>{label}</span>
            <input className="input" defaultValue={game.header(k) ?? ""} key={tab.id + k + tab.version} onBlur={(e) => commit(k, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          </label>
        ))}
        <label className="info-field narrow">
          <span>Result</span>
          <select className="input" value={game.header("Result") ?? "*"} onChange={(e) => commit("Result", e.target.value)}>
            {RESULTS.map((r) => (
              <option key={r} value={r}>
                {r === "1/2-1/2" ? "½-½" : r}
              </option>
            ))}
          </select>
        </label>
        {extra.map(([k, v]) => (
          <label key={k} className="info-field">
            <span>{k}</span>
            <input className="input" defaultValue={v} key={tab.id + k + tab.version} onBlur={(e) => commit(k, e.target.value)} />
          </label>
        ))}
        <div className="info-field add">
          <span>Add tag</span>
          <div className="row">
            <input className="input" placeholder="Tag name" value={newKey} onChange={(e) => setNewKey(e.target.value.replace(/[^A-Za-z0-9_]/g, ""))} />
            <button
              className="btn small"
              disabled={!newKey || !!game.header(newKey)}
              onClick={() => {
                commit(newKey, "?");
                setNewKey("");
              }}
            >
              Add
            </button>
          </div>
        </div>
      </div>
      <div className="info-meta muted small">
        {game.header("FEN") && <div>Start position: <code>{game.header("FEN")}</code></div>}
        {game.chess960 && <div>Variant: Chess960</div>}
        {game.importErrors.map((e, i) => (
          <div key={i} className="err">
            Import: {e}
          </div>
        ))}
      </div>
    </div>
  );
}
