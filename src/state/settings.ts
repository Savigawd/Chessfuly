import { create } from "zustand";

export const BADGE_SHAPES = ["hexagon", "circle", "square", "rounded", "diamond", "shield"] as const;
export type BadgeShape = (typeof BADGE_SHAPES)[number];
export type ThemeMode = "dark" | "light" | "system";
export type Accent = "violet" | "blue" | "teal" | "amber";
export type AnalysisPreset = "quick" | "deep" | "maximum";
export type CoordinatesMode = "inside" | "outside" | "off";
export type LegalMoveStyle = "dots" | "rings" | "squares";
export type EvalBarStyle = "classic" | "slim";
export type SoundPack = "classic" | "deep" | "felt" | "marble" | "gentle" | "calm" | "arcade" | "minimal";

export interface CustomEngine {
  id: string;
  name: string;
  author: string;
  path: string;
  /** UCI options as reported when the engine was added. */
  uciOptions: { name: string; kind: string; default?: string | null; min?: number | null; max?: number | null; vars: string[] }[];
  /** Values the user changed (option name -> value). */
  options: Record<string, string>;
}

export interface Settings {
  theme: ThemeMode;
  accent: Accent;
  /** Interface motion (panel transitions, hover effects). Off honours "reduce motion". */
  uiMotion: boolean;
  /** Outline of the move-classification badges. */
  badgeShape: BadgeShape;
  /** Side panel shows icons only. */
  sidebarCollapsed: boolean;
  /** Board */
  boardTheme: string;
  /** Colours used by the "custom" board theme. */
  customLight: string;
  customDark: string;
  pieceSet: string;
  /** Camera angle (see BOARD_VIEWS); "flat" is the classic top-down board. */
  boardView: string;
  coordinates: CoordinatesMode;
  animationMs: number;
  showLegalMoves: boolean;
  legalMoveStyle: LegalMoveStyle;
  showLastMove: boolean;
  lastMoveColor: string;
  /** Arrows */
  showEngineArrows: boolean;
  arrowCount: number;
  arrowBestColor: string;
  arrowAltColors: string[];
  /** Multiplier for arrow thickness (1 = default). */
  arrowWidth: number;
  arrowOpacity: number;
  /** Evaluation bar */
  showEvalBar: boolean;
  evalBarStyle: EvalBarStyle;
  evalBarNumbers: boolean;
  /** Review */
  showClassifications: boolean;
  /** Sound */
  sounds: boolean;
  soundVolume: number;
  soundPack: SoundPack;
  /** Analysis */
  preset: AnalysisPreset;
  multiPv: number;
  /** "Maximum" preset resources (0 = auto). */
  maxThreads: number;
  maxHashMb: number;
  syzygyPath: string;
  /** Engines added by the user (UCI). */
  customEngines: CustomEngine[];
  /** Engine used for interactive analysis: "stockfish" or a custom engine id. */
  analysisEngine: string;
  /** Layout */
  rightPanelWidth: number;
  sidebarExpanded: boolean;
  /** Keyboard shortcuts: action -> key combo. */
  hotkeys: Record<string, string>;
}

export const DEFAULT_HOTKEYS: Record<string, string> = {
  back: "ArrowLeft",
  forward: "ArrowRight",
  start: "Home",
  end: "End",
  variationUp: "ArrowUp",
  variationDown: "ArrowDown",
  toggleAnalysis: "Space",
  flip: "F",
  newGame: "Ctrl+N",
  openFile: "Ctrl+O",
  save: "Ctrl+S",
  copyFen: "Ctrl+Shift+F",
  copyPgn: "Ctrl+Shift+C",
  paste: "Ctrl+V",
  undo: "Ctrl+Z",
  redo: "Ctrl+Y",
  deleteMove: "Delete",
  zen: "Z",
  fullscreen: "F11",
  closeTab: "Ctrl+W",
  nextTab: "Ctrl+Tab",
};

export const HOTKEY_LABELS: Record<string, string> = {
  back: "Previous move",
  forward: "Next move",
  start: "Go to start",
  end: "Go to end",
  variationUp: "Previous variation",
  variationDown: "Next variation",
  toggleAnalysis: "Start / stop analysis",
  flip: "Flip board",
  newGame: "New game",
  openFile: "Open PGN file",
  save: "Save game to database",
  copyFen: "Copy FEN",
  copyPgn: "Copy PGN",
  paste: "Paste PGN / FEN",
  undo: "Undo",
  redo: "Redo",
  deleteMove: "Delete from current move",
  zen: "Focus mode",
  fullscreen: "Fullscreen",
  closeTab: "Close tab",
  nextTab: "Next tab",
};

/** Distinct from the green best-move arrow and from each other, readable on light and dark boards. */
export const DEFAULT_ALT_ARROWS = ["#4a8dff", "#f0a020", "#b072ff", "#ef5a9a"];

export const DEFAULTS: Settings = {
  theme: "dark",
  accent: "violet",
  uiMotion: true,
  sidebarCollapsed: false,
  badgeShape: "hexagon",
  boardTheme: "nocturne",
  customLight: "#d9dce6",
  customDark: "#6e7891",
  pieceSet: "chessfuly",
  boardView: "flat",
  coordinates: "inside",
  animationMs: 170,
  showLegalMoves: true,
  legalMoveStyle: "dots",
  showLastMove: true,
  lastMoveColor: "#f5d76e",
  showEngineArrows: true,
  arrowCount: 3,
  arrowBestColor: "#2fb36e",
  arrowAltColors: DEFAULT_ALT_ARROWS,
  arrowWidth: 1,
  arrowOpacity: 0.85,
  showEvalBar: true,
  evalBarStyle: "classic",
  evalBarNumbers: true,
  showClassifications: true,
  sounds: true,
  soundVolume: 0.6,
  soundPack: "classic",
  preset: "deep",
  multiPv: 3,
  maxThreads: 0,
  maxHashMb: 0,
  syzygyPath: "",
  customEngines: [],
  analysisEngine: "stockfish",
  rightPanelWidth: 420,
  sidebarExpanded: false,
  hotkeys: DEFAULT_HOTKEYS,
};

const KEY = "chessfuly.settings.v1";

/** Read stored settings, upgrading fields from older versions. */
export function upgradeSettings(parsed: Record<string, unknown>): Settings {
  const s = { ...DEFAULTS, ...parsed, hotkeys: { ...DEFAULT_HOTKEYS, ...((parsed.hotkeys as Record<string, string>) ?? {}) } } as Settings & Record<string, unknown>;
  // v0.1 stored a boolean instead of a coordinates mode.
  if (typeof parsed.showCoordinates === "boolean" && parsed.coordinates === undefined) s.coordinates = parsed.showCoordinates ? "inside" : "off";
  if (s.pieceSet === "chessfull") s.pieceSet = "chessfuly";
  if (s.boardTheme === "graphite") s.boardTheme = "nocturne";
  // 0.3.0 had seven angles; keep the closest of the three that remain.
  if (["tilted", "player", "corner-left", "corner-right", "isometric"].includes(s.boardView)) s.boardView = "bird";
  if (!["flat", "bird", "low"].includes(s.boardView)) s.boardView = "flat";
  if (!BADGE_SHAPES.includes(s.badgeShape)) s.badgeShape = "hexagon";
  // 0.3.0 sets: "soft" became Felt; the others move to the new Classic default.
  if ((s.soundPack as string) === "soft") s.soundPack = "felt";
  if (!["classic", "deep", "felt", "marble", "gentle", "calm", "arcade", "minimal"].includes(s.soundPack)) s.soundPack = "classic";
  if (!["dark", "light", "system"].includes(s.theme)) s.theme = "dark";
  if (!["violet", "blue", "teal", "amber"].includes(s.accent)) s.accent = "violet";
  if (!Array.isArray(s.arrowAltColors) || s.arrowAltColors.length < 4) s.arrowAltColors = DEFAULT_ALT_ARROWS;
  s.arrowWidth = Math.min(1.8, Math.max(0.5, Number(s.arrowWidth) || 1));
  s.arrowOpacity = Math.min(1, Math.max(0.2, Number(s.arrowOpacity) || 0.85));
  s.soundVolume = Math.min(1, Math.max(0, Number(s.soundVolume)));
  s.arrowCount = Math.min(5, Math.max(1, Math.round(Number(s.arrowCount) || 3)));
  for (const k of ["showCoordinates", "bottomPanelHeight", "bottomPanelOpen"]) delete s[k];
  return s;
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    return upgradeSettings(JSON.parse(raw));
  } catch {
    return DEFAULTS;
  }
}

interface SettingsStore extends Settings {
  set: (patch: Partial<Settings>) => void;
  reset: () => void;
  resetKeys: (keys: (keyof Settings)[]) => void;
}

export const useSettings = create<SettingsStore>((set) => ({
  ...load(),
  set: (patch) => set(patch),
  reset: () => set({ ...DEFAULTS }),
  resetKeys: (keys) => set(Object.fromEntries(keys.map((k) => [k, DEFAULTS[k]])) as Partial<Settings>),
}));

let saveTimer: number | undefined;
useSettings.subscribe((s) => {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const { set: _s, reset: _r, resetKeys: _k, ...data } = s;
    localStorage.setItem(KEY, JSON.stringify(data));
  }, 200);
});

export function getSettings(): Settings {
  return useSettings.getState();
}
