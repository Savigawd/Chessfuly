/**
 * Board themes. Flat themes are two colours; textured themes add a single
 * procedurally generated SVG texture (feTurbulence) laid over the whole board,
 * so no image assets are bundled and the texture scales with the board.
 */
import type { Settings } from "../state/settings";

export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
  /** Optional texture overlay. */
  texture?: "wood" | "marble" | "stone" | "paper" | "linen";
  group: "flat" | "textured";
}

export const BOARD_THEMES: BoardTheme[] = [
  { id: "nocturne", name: "Nocturne", light: "#dde1ea", dark: "#7b84a3", group: "flat" },
  { id: "amethyst", name: "Amethyst", light: "#e6e0f7", dark: "#8c78c8", group: "flat" },
  { id: "harbor", name: "Harbor", light: "#d9e6ef", dark: "#5f8db0", group: "flat" },
  { id: "meadow", name: "Meadow", light: "#e7ead2", dark: "#7c9a64", group: "flat" },
  { id: "ember", name: "Ember", light: "#f2e0d3", dark: "#c7795f", group: "flat" },
  { id: "midnight", name: "Midnight", light: "#5a6380", dark: "#323a52", group: "flat" },
  { id: "walnut", name: "Walnut", light: "#e6c99f", dark: "#a2714a", texture: "wood", group: "textured" },
  { id: "maple", name: "Maple", light: "#f0dcb8", dark: "#c49563", texture: "wood", group: "textured" },
  { id: "marble", name: "Marble", light: "#eceef1", dark: "#9aa1ad", texture: "marble", group: "textured" },
  { id: "slate", name: "Slate", light: "#adb5c2", dark: "#596171", texture: "stone", group: "textured" },
  { id: "parchment", name: "Parchment", light: "#f2ecdf", dark: "#bfb39b", texture: "paper", group: "textured" },
  { id: "linen", name: "Linen", light: "#e9e4da", dark: "#8f8a80", texture: "linen", group: "textured" },
];

export const CUSTOM_THEME_ID = "custom";

export function boardTheme(id: string, s?: Pick<Settings, "customLight" | "customDark">): BoardTheme {
  if (id === CUSTOM_THEME_ID && s) return { id, name: "Custom", light: s.customLight, dark: s.customDark, group: "flat" };
  return BOARD_THEMES.find((b) => b.id === id) ?? BOARD_THEMES[0];
}

const svg = (body: string) => `url("data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='800' height='800'>${body}</svg>`)}")`;

const TEXTURES: Record<NonNullable<BoardTheme["texture"]>, { image: string; blend: string; opacity: number }> = {
  // Long, stretched noise reads as wood grain.
  wood: {
    image: svg(
      `<filter id='f'><feTurbulence type='fractalNoise' baseFrequency='0.006 0.18' numOctaves='3' seed='7'/><feColorMatrix values='0 0 0 0 0.25  0 0 0 0 0.16  0 0 0 0 0.08  0 0 0 1.1 -0.35'/></filter><rect width='800' height='800' filter='url(#f)'/>`,
    ),
    blend: "multiply",
    opacity: 0.55,
  },
  marble: {
    image: svg(
      `<filter id='f'><feTurbulence type='turbulence' baseFrequency='0.012' numOctaves='4' seed='3'/><feColorMatrix values='0 0 0 0 0.2  0 0 0 0 0.22  0 0 0 0 0.26  0 0 0 -2.2 1.25'/></filter><rect width='800' height='800' filter='url(#f)'/>`,
    ),
    blend: "multiply",
    opacity: 0.45,
  },
  stone: {
    image: svg(
      `<filter id='f'><feTurbulence type='fractalNoise' baseFrequency='0.045' numOctaves='4' seed='11'/><feColorMatrix values='0 0 0 0 0.1  0 0 0 0 0.11  0 0 0 0 0.13  0 0 0 0.9 -0.2'/></filter><rect width='800' height='800' filter='url(#f)'/>`,
    ),
    blend: "multiply",
    opacity: 0.5,
  },
  paper: {
    image: svg(
      `<filter id='f'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' seed='5'/><feColorMatrix values='0 0 0 0 0.3  0 0 0 0 0.25  0 0 0 0 0.18  0 0 0 0.6 -0.12'/></filter><rect width='800' height='800' filter='url(#f)'/>`,
    ),
    blend: "multiply",
    opacity: 0.6,
  },
  linen: {
    image: svg(
      `<filter id='f'><feTurbulence type='fractalNoise' baseFrequency='0.9 0.02' numOctaves='2' seed='2'/><feColorMatrix values='0 0 0 0 0.2  0 0 0 0 0.2  0 0 0 0 0.18  0 0 0 0.7 -0.18'/></filter><rect width='800' height='800' filter='url(#f)'/><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.02 0.9' numOctaves='2' seed='9'/><feColorMatrix values='0 0 0 0 0.2  0 0 0 0 0.2  0 0 0 0 0.18  0 0 0 0.7 -0.18'/></filter><rect width='800' height='800' filter='url(#g)'/>`,
    ),
    blend: "multiply",
    opacity: 0.45,
  },
};

/** Relative luminance (0..1) of a #rrggbb colour. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0.5;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** CSS custom properties for a board (squares, texture, highlight colours). */
export function boardStyle(s: Pick<Settings, "boardTheme" | "customLight" | "customDark" | "lastMoveColor" | "animationMs">): React.CSSProperties {
  const t = boardTheme(s.boardTheme, s);
  const tex = t.texture ? TEXTURES[t.texture] : null;
  // Coordinates use the opposite square colour, so they stay legible on every theme.
  return {
    "--sq-light": t.light,
    "--sq-dark": t.dark,
    "--coord-on-light": t.dark,
    "--coord-on-dark": t.light,
    "--board-texture": tex ? tex.image : "none",
    "--texture-blend": tex ? tex.blend : "normal",
    "--texture-opacity": tex ? String(tex.opacity) : "0",
    "--hl-last": hexAlpha(s.lastMoveColor, 0.42),
    "--anim": `${s.animationMs}ms`,
  } as React.CSSProperties;
}

export function hexAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
