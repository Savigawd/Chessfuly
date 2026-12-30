/**
 * Custom UCI engines: add any UCI executable, pick which engine powers
 * interactive analysis, and edit the engine's own UCI options.
 *
 * Adding an engine starts it once to read its name, author and options
 * (`uci` → `uciok`), so a file that is not a UCI engine is rejected up front.
 */
import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { backend } from "../backend";
import { MANAGED_OPTIONS, stopAnalysis, useEngine } from "../engine/analysis";
import type { BenchResult, UciOption } from "../engine/types";
import { formatNodes } from "../engine/types";
import { useSettings, type CustomEngine } from "../state/settings";
import { Icon } from "./Icon";

export async function probeEngine(path: string) {
  const probeId = `probe:${Date.now()}`;
  try {
    return await backend.engineStart(probeId, path);
  } finally {
    backend.engineQuit(probeId).catch(() => {});
  }
}

export function EngineChoice({ id, label }: { id: string; label: string }) {
  const current = useSettings((s) => s.analysisEngine);
  const set = useSettings((s) => s.set);
  const active = current === id;
  return (
    <button
      className={"btn small" + (active ? " primary" : "")}
      aria-pressed={active}
      onClick={() => {
        if (active) return;
        // Stop the running search before switching; the next Analyze starts the chosen engine.
        const wasAnalyzing = useEngine.getState().analyzing;
        if (wasAnalyzing) stopAnalysis();
        set({ analysisEngine: id });
      }}
    >
      {active ? `Used for ${label}` : `Use for ${label}`}
    </button>
  );
}

export function CustomEngines() {
  const engines = useSettings((s) => s.customEngines);
  const set = useSettings((s) => s.set);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const add = async () => {
    setErr(null);
    const picked = await open({
      multiple: false,
      directory: false,
      title: "Choose a UCI engine",
      filters: [{ name: "Engine executable", extensions: ["exe"] }, { name: "All files", extensions: ["*"] }],
    });
    if (!picked || Array.isArray(picked)) return;
    const path = picked;
    if (engines.some((e) => e.path.toLowerCase() === path.toLowerCase())) {
      setErr("That engine is already in the list.");
      return;
    }
    setBusy(true);
    try {
      const meta = await probeEngine(path);
      const id = `custom:${Math.random().toString(36).slice(2, 10)}`;
      const entry: CustomEngine = { id, name: meta.name, author: meta.author, path, uciOptions: meta.options, options: {} };
      set({ customEngines: [...useSettings.getState().customEngines, entry] });
      backend.log("info", `added engine ${meta.name} (${meta.options.length} options) from ${path}`);
      setOpenId(id);
    } catch (e) {
      setErr(`Could not start this file as a UCI engine: ${e}`);
    } finally {
      setBusy(false);
    }
  };

  const update = (id: string, patch: Partial<CustomEngine>) =>
    set({ customEngines: useSettings.getState().customEngines.map((e) => (e.id === id ? { ...e, ...patch } : e)) });

  const remove = (id: string) => {
    const s = useSettings.getState();
    if (s.analysisEngine === id) {
      stopAnalysis();
      set({ analysisEngine: "stockfish" });
    }
    backend.engineQuit(id).catch(() => {});
    set({ customEngines: s.customEngines.filter((e) => e.id !== id) });
  };

  return (
    <section className="card-section">
      <div className="section-head">
        <h2>Other UCI engines</h2>
        <button className="btn" disabled={busy} onClick={add}>
          <Icon name="plus" size={15} /> {busy ? "Checking engine…" : "Add engine…"}
        </button>
      </div>
      <p className="muted small">
        Add any engine that speaks the UCI protocol, for example a newer Stockfish build or Lc0. Chessfuly runs it as a separate process at low
        priority and sets Threads, Hash and MultiPV itself; you can change the engine's other options here.
      </p>
      {err && <div className="err small">{err}</div>}
      {engines.length === 0 && <div className="muted small">No other engines yet.</div>}
      {engines.map((e) => (
        <EngineRow key={e.id} engine={e} open={openId === e.id} onToggle={() => setOpenId(openId === e.id ? null : e.id)} onUpdate={(p) => update(e.id, p)} onRemove={() => remove(e.id)} />
      ))}
    </section>
  );
}

function EngineRow({
  engine,
  open,
  onToggle,
  onUpdate,
  onRemove,
}: {
  engine: CustomEngine;
  open: boolean;
  onToggle: () => void;
  onUpdate: (p: Partial<CustomEngine>) => void;
  onRemove: () => void;
}) {
  const status = useEngine((s) => (s.engineId === engine.id ? s.status : null));
  const [bench, setBench] = useState<BenchResult | null>(null);
  const [benchErr, setBenchErr] = useState<string | null>(null);
  const [benching, setBenching] = useState(false);
  const [checking, setChecking] = useState(false);
  const editable = engine.uciOptions.filter((o) => o.kind !== "button" && !MANAGED_OPTIONS.has(o.name));
  const changed = Object.keys(engine.options).length;

  const runBench = async () => {
    setBenching(true);
    setBenchErr(null);
    try {
      setBench(await backend.engineBench(1, 64, 13, engine.path));
    } catch (e) {
      setBenchErr(`This engine does not support Stockfish's bench command (${e}).`);
    } finally {
      setBenching(false);
    }
  };

  const recheck = async () => {
    setChecking(true);
    try {
      const meta = await probeEngine(engine.path);
      const names = new Set(meta.options.map((o) => o.name));
      const options = Object.fromEntries(Object.entries(engine.options).filter(([k]) => names.has(k)));
      onUpdate({ name: meta.name, author: meta.author, uciOptions: meta.options, options });
    } catch (e) {
      setBenchErr(`Engine failed to start: ${e}`);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="engine-row column">
      <div className="engine-row-main">
        <div className="engine-badge">
          <Icon name="engine" size={22} />
        </div>
        <div className="engine-meta">
          <div className="engine-title">
            {engine.name} <span className="tag">UCI</span>
            {status === "ready" && <span className="tag ok">running</span>}
            {status === "starting" && <span className="tag">starting</span>}
            {status === "error" && <span className="tag err">error</span>}
          </div>
          <div className="muted small mono">{engine.path}</div>
          <div className="muted small">
            {engine.author || "Unknown author"} · {engine.uciOptions.length} UCI options{changed > 0 ? ` · ${changed} changed` : ""}
          </div>
        </div>
        <div className="engine-actions">
          <EngineChoice id={engine.id} label="analysis" />
          <button className="btn small" onClick={onToggle} aria-expanded={open}>
            Options
          </button>
          <button className="btn small ghost" onClick={onRemove} title="Remove from Chessfuly (the file is not deleted)">
            Remove
          </button>
        </div>
      </div>
      {open && (
        <div className="engine-options">
          <div className="btn-row">
            <button className="btn small" disabled={benching} onClick={runBench}>
              {benching ? "Running bench…" : "Run bench (1 thread)"}
            </button>
            <button className="btn small" disabled={checking} onClick={recheck}>
              {checking ? "Checking…" : "Re-read options"}
            </button>
            {changed > 0 && (
              <button className="btn small ghost" onClick={() => onUpdate({ options: {} })}>
                Reset all to defaults
              </button>
            )}
          </div>
          {bench && (
            <div className="small">
              Measured: <b>{formatNodes(bench.nps)}</b> nodes/s ({bench.nps.toLocaleString()}) · {bench.nodes.toLocaleString()} nodes in{" "}
              {(bench.timeMs / 1000).toFixed(2)} s
            </div>
          )}
          {benchErr && <div className="err small">{benchErr}</div>}
          {editable.length === 0 ? (
            <div className="muted small">This engine reports no options besides the ones Chessfuly manages.</div>
          ) : (
            <div className="option-grid">
              {editable.map((o) => (
                <OptionField
                  key={o.name}
                  option={o}
                  value={engine.options[o.name]}
                  onChange={(v) => {
                    const next = { ...engine.options };
                    if (v == null || v === (o.default ?? "")) delete next[o.name];
                    else next[o.name] = v;
                    onUpdate({ options: next });
                  }}
                />
              ))}
            </div>
          )}
          <p className="muted small">Changes apply from the next search. Threads, Hash, MultiPV and WDL are set by Chessfuly's analysis presets.</p>
        </div>
      )}
    </div>
  );
}

function OptionField({ option: o, value, onChange }: { option: UciOption; value: string | undefined; onChange: (v: string | null) => void }) {
  const v = value ?? o.default ?? "";
  const changed = value != null;
  const id = `opt-${o.name.replace(/\W+/g, "-")}`;
  let input: React.ReactNode;
  switch (o.kind) {
    case "check":
      input = <input id={id} type="checkbox" checked={v === "true"} onChange={(e) => onChange(e.target.checked ? "true" : "false")} />;
      break;
    case "spin":
      input = (
        <input
          id={id}
          type="number"
          className="input"
          min={o.min ?? undefined}
          max={o.max ?? undefined}
          value={v}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (!Number.isFinite(n)) return;
            const clamped = Math.min(o.max ?? n, Math.max(o.min ?? n, Math.round(n)));
            onChange(String(clamped));
          }}
        />
      );
      break;
    case "combo":
      input = (
        <select id={id} className="input" value={v} onChange={(e) => onChange(e.target.value)}>
          {o.vars.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      );
      break;
    default:
      input = <input id={id} className="input mono" value={v} spellCheck={false} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <div className={"option-field" + (changed ? " changed" : "")}>
      <label htmlFor={id}>
        {o.name}
        {o.kind === "spin" && o.min != null && (
          <span className="muted small">
            {" "}
            {o.min}–{o.max}
          </span>
        )}
      </label>
      <div className="option-input">
        {input}
        {changed && (
          <button className="btn tiny ghost" onClick={() => onChange(null)} title={`Reset to default (${o.default ?? "empty"})`}>
            Reset
          </button>
        )}
      </div>
    </div>
  );
}
