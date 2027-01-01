/**
 * Piece sets. "Chessfuly" is an original set drawn for this application; the
 * others are bundled under permissive licences (see THIRD_PARTY_NOTICES.md).
 */
import type { Color, Role } from "../chess/core";

export interface PieceSet {
  id: string;
  name: string;
  author: string;
  license: string;
  url: (color: Color, role: Role) => string;
}

// --- Original Chessfuly set ---------------------------------------------------

const SHAPES: Record<Role, (detail: string) => string> = {
  p: () => `
    <circle cx="50" cy="30" r="13"/>
    <path d="M38 45 H62 L59 52 H41 Z"/>
    <path d="M42 52 H58 C59 63 63 70 70 76 H30 C37 70 41 63 42 52 Z"/>
    <rect x="23" y="76" width="54" height="11" rx="5.5"/>`,
  r: (d) => `
    <path d="M27 15 H37 V22 H44 V15 H56 V22 H63 V15 H73 V32 L66 38 V65 L71 75 H29 L34 65 V38 L27 32 Z"/>
    <rect x="21" y="76" width="58" height="11" rx="5.5"/>
    <path d="M36 38 H64" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`,
  b: (d) => `
    <circle cx="50" cy="13" r="6"/>
    <path d="M50 20 C37 30 31 41 31 51 C31 60 38 66 50 66 C62 66 69 60 69 51 C69 41 63 30 50 20 Z"/>
    <path d="M57 33 L46 46" fill="none" stroke="${d}" stroke-width="3.5" stroke-linecap="round"/>
    <rect x="35" y="66" width="30" height="7" rx="3.5"/>
    <path d="M30 73 H70 L74 80 H26 Z"/>
    <rect x="21" y="80" width="58" height="9" rx="4.5"/>`,
  n: (d) => `
    <path d="M27 79 C26 66 33 58 43 52 C38 51 33 53 28 57 C22 61 15 57 16 50 C17 43 27 32 34 25 L32 13 L41 19 C55 14 71 22 75 41 C78 56 75 69 73 79 Z"/>
    <circle cx="38" cy="33" r="2.8" fill="${d}" stroke="none"/>
    <path d="M51 22 C62 27 67 38 67 52" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>
    <rect x="21" y="78" width="58" height="10" rx="5"/>`,
  q: (d) => `
    <circle cx="16" cy="27" r="5.5"/><circle cx="32" cy="18" r="5.5"/><circle cx="50" cy="13" r="5.5"/>
    <circle cx="68" cy="18" r="5.5"/><circle cx="84" cy="27" r="5.5"/>
    <path d="M17 31 L29 64 H71 L83 31 L67 50 L67 23 L57 47 L50 19 L43 47 L33 23 L33 50 Z"/>
    <rect x="28" y="64" width="44" height="8" rx="4"/>
    <path d="M26 72 H74 L77 80 H23 Z"/>
    <rect x="19" y="80" width="62" height="9" rx="4.5"/>
    <path d="M32 68 H68" fill="none" stroke="${d}" stroke-width="2.5" stroke-linecap="round"/>`,
  k: (d) => `
    <path d="M46 4 H54 V11 H61 V19 H54 V27 H46 V19 H39 V11 H46 Z"/>
    <path d="M22 45 C22 35 32 30 41 32 C45 33 48 36 50 39 C52 36 55 33 59 32 C68 30 78 35 78 45 C78 54 72 59 67 65 H33 C28 59 22 54 22 45 Z"/>
    <path d="M50 40 V62" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>
    <rect x="30" y="64" width="40" height="8" rx="4"/>
    <path d="M26 72 H74 L77 80 H23 Z"/>
    <rect x="19" y="80" width="62" height="9" rx="4.5"/>`,
};

function chessfulySvg(color: Color, role: Role): string {
  // Soft top-to-bottom shading gives the flat shapes some volume without a busy look.
  const [top, bottom] = color === "w" ? ["#ffffff", "#d4d7e6"] : ["#4b4e61", "#1c1d26"];
  const stroke = color === "w" ? "#191a21" : "#08080b";
  const detail = color === "w" ? "#191a21" : "#c9ccdb";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><g fill="url(#g)" stroke="${stroke}" stroke-width="3.2" stroke-linejoin="round">${SHAPES[role](detail)}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const chessfulyCache = new Map<string, string>();

// --- Bundled third-party sets ---------------------------------------------------

const files = import.meta.glob("../assets/pieces/*/*.svg", { query: "?url", import: "default", eager: true }) as Record<string, string>;

function fromFiles(dir: string) {
  return (color: Color, role: Role) => files[`../assets/pieces/${dir}/${color}${role.toUpperCase()}.svg`];
}

export const PIECE_SETS: PieceSet[] = [
  {
    id: "chessfuly",
    name: "Chessfuly",
    author: "Savigawd",
    license: "Original",
    url: (c, r) => {
      const k = c + r;
      if (!chessfulyCache.has(k)) chessfulyCache.set(k, chessfulySvg(c, r));
      return chessfulyCache.get(k)!;
    },
  },
  { id: "cburnett", name: "Classic", author: "Colin M.L. Burnett", license: "GPL-2.0-or-later", url: fromFiles("cburnett") },
  { id: "merida", name: "Merida", author: "Armando Hernandez Marroquin", license: "GPL-2.0-or-later", url: fromFiles("merida") },
  { id: "mpchess", name: "MP Chess", author: "Maxime Chupin", license: "GPL-3.0-or-later", url: fromFiles("mpchess") },
  { id: "chessnut", name: "Chessnut", author: "Alexis Luengas", license: "Apache-2.0", url: fromFiles("chessnut") },
  { id: "celtic", name: "Celtic", author: "Maurizio Monge", license: "MIT", url: fromFiles("celtic") },
  { id: "spatial", name: "Spatial", author: "Maurizio Monge", license: "MIT", url: fromFiles("spatial") },
  { id: "fantasy", name: "Fantasy", author: "Maurizio Monge", license: "MIT", url: fromFiles("fantasy") },
  { id: "papercut", name: "Papercut", author: "Nikolay Anzarov", license: "CC BY 4.0", url: fromFiles("papercut") },
  { id: "totoy", name: "Totoy", author: "Kosal Sen", license: "CC BY 4.0", url: fromFiles("totoy") },
  { id: "firi", name: "Firi", author: "James Faure", license: "CC BY 4.0", url: fromFiles("firi") },
  { id: "kiwen-suwi", name: "Kiwen Suwi", author: "neverRare", license: "CC BY 4.0", url: fromFiles("kiwen-suwi") },
  { id: "rhosgfx", name: "Rhos", author: "RhosGFX", license: "CC0-1.0", url: fromFiles("rhosgfx") },
  { id: "shapes", name: "Shapes", author: "flugsio", license: "CC BY-SA 4.0", url: fromFiles("shapes") },
];

export function pieceSet(id: string): PieceSet {
  return PIECE_SETS.find((p) => p.id === id) ?? PIECE_SETS[0];
}
