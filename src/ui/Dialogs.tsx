import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

type DialogSpec =
  | { kind: "prompt"; title: string; value: string; multiline?: boolean; placeholder?: string; resolve: (v: string | null) => void }
  | { kind: "confirm"; title: string; body: string; confirm: string; danger?: boolean; resolve: (v: boolean) => void };

const useDialogs = create<{ stack: DialogSpec[] }>(() => ({ stack: [] }));

function push(d: DialogSpec) {
  useDialogs.setState((s) => ({ stack: [...s.stack, d] }));
}
function pop() {
  useDialogs.setState((s) => ({ stack: s.stack.slice(0, -1) }));
}

export function promptText(title: string, value = "", opts: { multiline?: boolean; placeholder?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => push({ kind: "prompt", title, value, ...opts, resolve }));
}

export function confirmDialog(title: string, body: string, confirm = "OK", danger = false): Promise<boolean> {
  return new Promise((resolve) => push({ kind: "confirm", title, body, confirm, danger, resolve }));
}

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PromptDialog({ d }: { d: Extract<DialogSpec, { kind: "prompt" }> }) {
  const [v, setV] = useState(d.value);
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = (val: string | null) => {
    pop();
    d.resolve(val);
  };
  return (
    <Modal title={d.title} onClose={() => done(null)}>
      <div className="modal-body">
        {d.multiline ? (
          <textarea ref={ref} className="input" rows={5} value={v} placeholder={d.placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.ctrlKey && done(v)} />
        ) : (
          <input ref={ref} className="input" value={v} placeholder={d.placeholder} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && done(v)} />
        )}
      </div>
      <div className="modal-foot">
        <button className="btn ghost" onClick={() => done(null)}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => done(v)}>
          Save
        </button>
      </div>
    </Modal>
  );
}

function ConfirmDialog({ d }: { d: Extract<DialogSpec, { kind: "confirm" }> }) {
  const done = (val: boolean) => {
    pop();
    d.resolve(val);
  };
  return (
    <Modal title={d.title} onClose={() => done(false)}>
      <div className="modal-body">
        <p className="muted">{d.body}</p>
      </div>
      <div className="modal-foot">
        <button className="btn ghost" onClick={() => done(false)}>
          Cancel
        </button>
        <button className={"btn " + (d.danger ? "danger" : "primary")} autoFocus onClick={() => done(true)}>
          {d.confirm}
        </button>
      </div>
    </Modal>
  );
}

export function DialogHost() {
  const stack = useDialogs((s) => s.stack);
  const top = stack[stack.length - 1];
  if (!top) return null;
  return top.kind === "prompt" ? <PromptDialog key={stack.length} d={top} /> : <ConfirmDialog key={stack.length} d={top} />;
}
