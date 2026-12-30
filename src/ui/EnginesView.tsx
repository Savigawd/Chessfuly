import { useEffect, useState } from "react";
import { backend, isDesktop } from "../backend";
import { ensureEngine, presetResources, useEngine } from "../engine/analysis";
import type { BenchResult, BundledEngine, SystemInfo } from "../engine/types";
import { formatNodes } from "../engine/types";
import { Icon } from "./Icon";
import { CustomEngines, EngineChoice } from "./EngineManager";

export function EnginesView() {
  const engine = useEngine();
  const [bundled, setBundled] = useState<BundledEngine[]>([]);
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [bench, setBench] = useState<BenchResult[]>([]);
  const [benching, setBenching] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!isDesktop) return;
    backend.engineBundled().then(setBundled).catch((e) => setErr(String(e)));
    backend.systemInfo().then(setSys).catch(() => {});
    ensureEngine().catch(() => {});
  }, []);

  const runBench = async (threads: number) => {
    setBenching(`${threads}`);
    setErr(null);
    try {
      const r = await backend.engineBench(threads, 64, 13);
      setBench((b) => [r, ...b]);
      backend.log("info", `bench threads=${threads} nps=${r.nps} nodes=${r.nodes} time=${r.timeMs}ms`);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBenching(null);
    }
  };

  if (!isDesktop) {
    return (
      <div className="workspace pad">
        <h1 className="ws-title">Engines</h1>
        <p className="muted">Native engines run in the Chessfuly desktop app.</p>
      </div>
    );
  }

  const cores = sys?.logicalCores ?? 1;
  return (
    <div className="workspace pad scroll">
      <div className="ws-head">
        <h1 className="ws-title">Engines</h1>
      </div>

      <section className="card-section">
        <h2>Installed engines</h2>
        {bundled.map((b) => (
          <div key={b.id} className="engine-row">
            <div className="engine-badge">
              <Icon name="engine" size={22} />
            </div>
            <div className="engine-meta">
              <div className="engine-title">
                {b.name} <span className="tag">bundled</span> <span className="tag">{b.license}</span>
                {engine.engineId === b.id && engine.status === "ready" && <span className="tag ok">running</span>}
                {engine.engineId === b.id && engine.status === "error" && <span className="tag err">error</span>}
              </div>
              <div className="muted small mono">{b.path}</div>
              {engine.meta && engine.engineId === b.id && (
                <div className="muted small">
                  {engine.meta.author} · started in {engine.meta.startupMs} ms · {engine.meta.options.length} UCI options · NNUE embedded
                </div>
              )}
              {!b.exists && <div className="err small">Engine binary is missing from the installation.</div>}
            </div>
            <div className="engine-actions">
              <EngineChoice id={b.id} label="analysis" />
            </div>
          </div>
        ))}
        {engine.error && <div className="err small">{engine.error}</div>}
        <p className="muted small">Game review always uses the bundled Stockfish so that labels stay comparable between games.</p>
      </section>

      <CustomEngines />

      <section className="card-section">
        <h2>This computer</h2>
        {sys ? (
          <div className="kv">
            <span>Processor</span>
            <span>{sys.cpuBrand || "Unknown"}</span>
            <span>Cores</span>
            <span>
              {sys.physicalCores ?? "?"} physical · {sys.logicalCores} logical
            </span>
            <span>Memory</span>
            <span>
              {(sys.totalMemoryMb / 1024).toFixed(1)} GB total · {(sys.availableMemoryMb / 1024).toFixed(1)} GB free
            </span>
            <span>CPU features</span>
            <span>{sys.cpuFeatures.join(" · ") || "–"}</span>
            <span>Stockfish build</span>
            <span>Universal binary — selects the fastest code path for this CPU automatically</span>
          </div>
        ) : (
          <div className="muted">Detecting…</div>
        )}
      </section>

      <section className="card-section">
        <h2>Analysis presets on this computer</h2>
        <div className="preset-grid">
          {(["quick", "deep", "maximum"] as const).map((p) => {
            const r = presetResources(p, sys ?? undefined);
            return (
              <div key={p} className="preset-card">
                <div className="preset-name">{p[0].toUpperCase() + p.slice(1)}</div>
                <div className="muted small">
                  {r.threads} threads · {r.hashMb} MB hash · {r.multipv} lines · {r.limit.kind === "depth" ? `depth ${r.limit.value}` : r.limit.kind === "depthNodes" ? `depth ${r.limit.depth}` : "until stopped"}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card-section">
        <h2>Benchmark</h2>
        <p className="muted small">Runs Stockfish's built-in bench (depth 13, 64 MB hash) in a separate process and reports measured speed.</p>
        <div className="btn-row">
          {[1, Math.max(1, Math.floor(cores / 2)), cores].filter((v, i, a) => a.indexOf(v) === i).map((t) => (
            <button key={t} className="btn" disabled={!!benching} onClick={() => runBench(t)}>
              {benching === String(t) ? "Running…" : `Run with ${t} thread${t > 1 ? "s" : ""}`}
            </button>
          ))}
        </div>
        {err && <div className="err small">{err}</div>}
        {bench.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>Threads</th>
                <th>Nodes/second</th>
                <th>Nodes</th>
                <th>Engine time</th>
                <th>Wall time</th>
              </tr>
            </thead>
            <tbody>
              {bench.map((b, i) => (
                <tr key={i}>
                  <td>{b.threads}</td>
                  <td>
                    <b>{formatNodes(b.nps)}</b> ({b.nps.toLocaleString()})
                  </td>
                  <td>{b.nodes.toLocaleString()}</td>
                  <td>{(b.timeMs / 1000).toFixed(2)} s</td>
                  <td>{(b.wallMs / 1000).toFixed(2)} s</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {engine.meta && (
        <section className="card-section">
          <h2>UCI options reported by {engine.meta.name} (analysis engine)</h2>
          <table className="table compact">
            <thead>
              <tr>
                <th>Option</th>
                <th>Type</th>
                <th>Default</th>
                <th>Range</th>
              </tr>
            </thead>
            <tbody>
              {engine.meta.options.map((o) => (
                <tr key={o.name}>
                  <td>{o.name}</td>
                  <td>{o.kind}</td>
                  <td className="mono">{o.default || "—"}</td>
                  <td>{o.min != null ? `${o.min} – ${o.max}` : o.vars.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
