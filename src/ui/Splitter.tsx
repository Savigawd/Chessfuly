import { useRef } from "react";

/** Drag handle; reports the pointer delta since drag start. */
export function Splitter({ dir, onDrag, onDoubleClick, label }: { dir: "col" | "row"; onDrag: (delta: number, start: boolean) => void; onDoubleClick?: () => void; label: string }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className={"splitter " + dir}
      role="separator"
      aria-orientation={dir === "col" ? "vertical" : "horizontal"}
      aria-label={label}
      tabIndex={0}
      onDoubleClick={onDoubleClick}
      onPointerDown={(e) => {
        start.current = dir === "col" ? e.clientX : e.clientY;
        (e.target as Element).setPointerCapture(e.pointerId);
        onDrag(0, true);
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        onDrag((dir === "col" ? e.clientX : e.clientY) - start.current, false);
      }}
      onPointerUp={() => (start.current = null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10;
        if ((dir === "col" && e.key === "ArrowLeft") || (dir === "row" && e.key === "ArrowUp")) {
          onDrag(0, true);
          onDrag(-step, false);
        } else if ((dir === "col" && e.key === "ArrowRight") || (dir === "row" && e.key === "ArrowDown")) {
          onDrag(0, true);
          onDrag(step, false);
        }
      }}
    />
  );
}
