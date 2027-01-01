/**
 * Move classification badges: Chessfuly's own shapes (hexagon by default, or another outline
 * chosen in Settings) with a
 * distinct symbol and colour per class, plus the explanation used in tooltips.
 */
import { THRESHOLDS, type MoveClass } from "../review/classify";
import { useSettings, type BadgeShape } from "../state/settings";

export const CLASS_META: Record<MoveClass, { label: string; color: string; ink: string; tip: string }> = {
  exceptional: {
    label: "Exceptional",
    color: "#1fbfe0",
    ink: "#04202a",
    tip: "A hard-to-find only move. Every alternative is clearly worse, and it involves a sacrifice or a quiet move that is easy to miss.",
  },
  best: { label: "Best", color: "#2fb36e", ink: "#04210f", tip: "The engine's top choice, or as good as it." },
  excellent: {
    label: "Excellent",
    color: "#78c447",
    ink: "#142306",
    tip: `Very close to the best move: gives away at most ${THRESHOLDS.excellent}% winning chance.`,
  },
  good: {
    label: "Good",
    color: "#8fa79a",
    ink: "#131c17",
    tip: `A sound move that gives away a little: ${THRESHOLDS.excellent}–${THRESHOLDS.good}% winning chance.`,
  },
  book: { label: "Book", color: "#b88c5e", ink: "#26180a", tip: "A known opening move, found in the opening database." },
  forced: { label: "Forced", color: "#8a91a8", ink: "#15171f", tip: "The only legal move." },
  inaccuracy: {
    label: "Inaccuracy",
    color: "#f1c232",
    ink: "#2a2003",
    tip: `A better move was available: gives away ${THRESHOLDS.good}–${THRESHOLDS.inaccuracy}% winning chance.`,
  },
  mistake: {
    label: "Mistake",
    color: "#f08a2c",
    ink: "#2a1403",
    tip: `A clear error: gives away ${THRESHOLDS.inaccuracy}–${THRESHOLDS.mistake}% winning chance.`,
  },
  blunder: {
    label: "Blunder",
    color: "#e5484d",
    ink: "#2b0608",
    tip: `A serious error: gives away more than ${THRESHOLDS.mistake}% winning chance, often material or the game.`,
  },
};

/** Symbol drawn inside the badge (24×24 viewBox, centred at 12,12). */
function Symbol({ cls, ink }: { cls: MoveClass; ink: string }) {
  const s = { fill: "none", stroke: ink, strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (cls) {
    case "exceptional":
      return (
        <g fill={ink}>
          <rect x="7.4" y="6" width="3" height="8.6" rx="1.5" />
          <rect x="13.6" y="6" width="3" height="8.6" rx="1.5" />
          <circle cx="8.9" cy="17.6" r="1.6" />
          <circle cx="15.1" cy="17.6" r="1.6" />
        </g>
      );
    case "best":
      return <path d="M12 5.4l2 4.3 4.6.5-3.4 3.2.9 4.6L12 15.7 7.9 18l.9-4.6-3.4-3.2 4.6-.5z" fill={ink} />;
    case "excellent":
      return (
        <g>
          <path d="M6.6 12.4l3.2 3.2 7.6-7.6" {...s} />
          <path d="M6.6 16.8h10.8" {...s} strokeWidth={1.6} opacity={0.7} />
        </g>
      );
    case "good":
      return <path d="M7 12.6l3.3 3.3L17 9.2" {...s} />;
    case "book":
      return (
        <g {...s} strokeWidth={1.9}>
          <path d="M12 8.2c-1.6-1.2-3.6-1.6-5.6-1.4v9.6c2-.2 4 .2 5.6 1.4 1.6-1.2 3.6-1.6 5.6-1.4V6.8c-2-.2-4 .2-5.6 1.4z" />
          <path d="M12 8.2v9.4" />
        </g>
      );
    case "forced":
      return (
        <g {...s}>
          <path d="M6.5 12h10" />
          <path d="M13 8.2l3.8 3.8-3.8 3.8" />
        </g>
      );
    case "inaccuracy":
      return (
        <g fill={ink}>
          <path d="M6.2 9.4c0-2 1.5-3.4 3.4-3.4s3.4 1.3 3.4 3.1c0 1.5-.9 2.2-1.8 2.8-.7.5-1 .8-1 1.6v.4H8.1v-.6c0-1.4.6-2 1.5-2.6.7-.5 1.1-.8 1.1-1.5 0-.7-.5-1.2-1.1-1.2-.7 0-1.2.5-1.2 1.4z" />
          <circle cx="9.2" cy="17.3" r="1.5" />
          <rect x="15" y="6" width="2.8" height="8.4" rx="1.4" />
          <circle cx="16.4" cy="17.3" r="1.5" />
        </g>
      );
    case "mistake":
      return (
        <g fill={ink}>
          <path d="M8.4 9.6c0-2.2 1.6-3.7 3.7-3.7s3.7 1.4 3.7 3.4c0 1.6-1 2.4-2 3.1-.8.5-1.1.9-1.1 1.7v.5h-2.4v-.7c0-1.5.6-2.2 1.6-2.9.8-.5 1.2-.9 1.2-1.6 0-.8-.5-1.3-1.2-1.3-.8 0-1.3.6-1.3 1.5z" />
          <circle cx="11.8" cy="17.6" r="1.6" />
        </g>
      );
    case "blunder":
      return (
        <g fill={ink}>
          <path d="M5.4 9.3c0-1.9 1.4-3.3 3.3-3.3S12 7.3 12 9c0 1.4-.9 2.1-1.7 2.7-.7.5-1 .8-1 1.5v.4H7.2V13c0-1.3.6-1.9 1.4-2.5.7-.5 1.1-.8 1.1-1.4 0-.7-.5-1.1-1.1-1.1-.7 0-1.1.5-1.1 1.3z" />
          <circle cx="8.3" cy="17.2" r="1.45" />
          <path d="M12.4 9.3c0-1.9 1.4-3.3 3.3-3.3S19 7.3 19 9c0 1.4-.9 2.1-1.7 2.7-.7.5-1 .8-1 1.5v.4h-2.1V13c0-1.3.6-1.9 1.4-2.5.7-.5 1.1-.8 1.1-1.4 0-.7-.5-1.1-1.1-1.1-.7 0-1.1.5-1.1 1.3z" />
          <circle cx="15.3" cy="17.2" r="1.45" />
        </g>
      );
  }
}

const HEX = "M12 1.6c.7 0 1.3.2 1.9.5l6.2 3.6c1.2.7 1.9 1.9 1.9 3.3v6c0 1.4-.7 2.6-1.9 3.3l-6.2 3.6c-1.2.7-2.6.7-3.8 0l-6.2-3.6C2.7 17.6 2 16.4 2 15V9c0-1.4.7-2.6 1.9-3.3l6.2-3.6c.6-.3 1.2-.5 1.9-.5z";

/** Badge outlines; the ones with less room inside shrink the symbol a little. */
const SHAPES: Record<BadgeShape, { el: React.ReactNode; inset: number }> = {
  hexagon: { el: <path d={HEX} />, inset: 1 },
  circle: { el: <circle cx="12" cy="12" r="10.7" />, inset: 1 },
  square: { el: <rect x="1.6" y="1.6" width="20.8" height="20.8" rx="1.6" />, inset: 1 },
  rounded: { el: <rect x="1.6" y="1.6" width="20.8" height="20.8" rx="6.2" />, inset: 1 },
  diamond: { el: <path d="M12 .9c.5 0 1 .2 1.4.6l9.1 9.1c.8.8.8 2 0 2.8l-9.1 9.1c-.8.8-2 .8-2.8 0l-9.1-9.1c-.8-.8-.8-2 0-2.8l9.1-9.1c.4-.4.9-.6 1.4-.6z" />, inset: 0.8 },
  shield: { el: <path d="M12 1.4c.3 0 .6.1.9.2l7.3 2.7c.8.3 1.3 1 1.3 1.9v5.2c0 5.2-3.6 9.5-9 11.2-.3.1-.7.1-1 0-5.4-1.7-9-6-9-11.2V6.2c0-.9.5-1.6 1.3-1.9l7.3-2.7c.3-.1.6-.2.9-.2z" />, inset: 0.84 },
};

export function ClassIcon({ cls, size = 18, title, shape }: { cls: MoveClass; size?: number; title?: string | false; shape?: BadgeShape }) {
  const m = CLASS_META[cls];
  const chosen = useSettings((s) => s.badgeShape);
  const sh = SHAPES[shape ?? chosen] ?? SHAPES.hexagon;
  return (
    <svg className={"class-icon c-" + cls} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={m.label}>
      {title !== false && <title>{title ?? `${m.label}: ${m.tip}`}</title>}
      <g fill={m.color}>{sh.el}</g>
      {/* Light from above: a soft sheen on the top half and a darker rim. */}
      <g fill="url(#cf-badge-sheen)" stroke="rgba(0,0,0,0.22)" strokeWidth="0.8">
        {sh.el}
      </g>
      <g transform={sh.inset === 1 ? undefined : `translate(12 12) scale(${sh.inset}) translate(-12 -12)`}>
        <Symbol cls={cls} ink={m.ink} />
      </g>
    </svg>
  );
}

/** Shared gradients for badges and arrows; rendered once at the root of the app. */
export function SvgDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <linearGradient id="cf-badge-sheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#000" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id="cf-arrow-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.45" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
        {/* Arrows live in an 8-unit board viewBox, so the shadow is in board units. */}
        <filter id="cf-arrow-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0.03" dy="0.06" stdDeviation="0.05" floodColor="#000" floodOpacity="0.45" />
        </filter>
      </defs>
    </svg>
  );
}
