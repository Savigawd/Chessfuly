/**
 * PGN tokenizer and movetext parser.
 *
 * Produces an unvalidated move tree (SAN strings); `Game.fromParsed` replays it
 * against the rules core. Handles nested variations, brace and semicolon
 * comments, NAGs (both `$n` and `!?`-style suffixes), escape lines and
 * multi-game input. Parsing is incremental: `PgnParser.feed` may be called with
 * arbitrary chunks of a file.
 */

export interface ParsedNode {
  san: string;
  nags: number[];
  comments: string[];
  /** Comments placed before this move (start of a variation). */
  preComments: string[];
  /** children[0] continues the line; the rest are variations. */
  children: ParsedNode[];
}

export interface ParsedGame {
  headers: [string, string][];
  /** Comments before the first move. */
  rootComments: string[];
  root: ParsedNode[]; // first moves: [0] mainline, rest variations
  result: string;
}

export const NAG_SYMBOLS: Record<string, number> = {
  "!": 1,
  "?": 2,
  "!!": 3,
  "??": 4,
  "!?": 5,
  "?!": 6,
  "□": 7,
  "=": 10,
  "∞": 13,
  "⩲": 14,
  "⩱": 15,
  "±": 16,
  "∓": 17,
  "+-": 18,
  "-+": 19,
};

export const NAG_GLYPHS: Record<number, string> = {
  1: "!",
  2: "?",
  3: "!!",
  4: "??",
  5: "!?",
  6: "?!",
  7: "□",
  10: "=",
  13: "∞",
  14: "⩲",
  15: "⩱",
  16: "±",
  17: "∓",
  18: "+−",
  19: "−+",
  22: "⨀",
  32: "⟳",
  36: "↑",
  40: "→",
  132: "⇆",
  138: "⨁",
  146: "N",
};

type Token =
  | { t: "header"; key: string; value: string }
  | { t: "comment"; text: string }
  | { t: "open" }
  | { t: "close" }
  | { t: "nag"; n: number }
  | { t: "result"; text: string }
  | { t: "san"; text: string };

const RESULT_RE = /^(1-0|0-1|1\/2-1\/2|½-½|\*)$/;

interface Frame {
  /** Siblings list where the next move is appended. */
  list: ParsedNode[];
  /** Last node played in this line (for NAGs/comments). */
  last: ParsedNode | null;
  /** Parent list of `last` (where variations of `last` are siblings). */
  lastList: ParsedNode[] | null;
  pendingPre: string[];
}

export class PgnParser {
  private buf = "";
  private games: ParsedGame[] = [];
  private cur: ParsedGame | null = null;
  private stack: Frame[] = [];
  private inMoves = false;
  private lineStart = true;

  constructor(private onGame?: (g: ParsedGame) => void) {}

  /** Feed a chunk of PGN text. Complete games are emitted via onGame / collected. */
  feed(chunk: string) {
    this.buf += chunk;
    this.tokenize(false);
  }

  /** Flush remaining input and return all collected games (if no onGame callback). */
  finish(): ParsedGame[] {
    this.tokenize(true);
    this.endGame();
    return this.games;
  }

  private newGame() {
    this.cur = { headers: [], rootComments: [], root: [], result: "*" };
    this.stack = [{ list: this.cur.root, last: null, lastList: null, pendingPre: [] }];
    this.inMoves = false;
  }

  private endGame() {
    if (!this.cur) return;
    const g = this.cur;
    this.cur = null;
    this.stack = [];
    this.inMoves = false;
    if (!g.headers.length && !g.root.length) return;
    const res = g.headers.find(([k]) => k === "Result");
    if (g.result === "*" && res) g.result = res[1];
    if (this.onGame) this.onGame(g);
    else this.games.push(g);
  }

  private handle(tok: Token) {
    if (tok.t === "header") {
      if (this.cur && this.inMoves) this.endGame();
      if (!this.cur) this.newGame();
      this.cur!.headers.push([tok.key, tok.value]);
      return;
    }
    if (!this.cur) this.newGame();
    const g = this.cur!;
    const top = this.stack[this.stack.length - 1];
    switch (tok.t) {
      case "comment": {
        if (top.last) top.last.comments.push(tok.text);
        else if (this.stack.length === 1) g.rootComments.push(tok.text);
        else top.pendingPre.push(tok.text);
        break;
      }
      case "nag":
        if (top.last) top.last.nags.push(tok.n);
        break;
      case "open": {
        this.inMoves = true;
        // Variation is an alternative to `top.last`.
        if (!top.last || !top.lastList) {
          // Malformed: variation before any move. Treat as alternative first move.
          this.stack.push({ list: top.list, last: null, lastList: null, pendingPre: [] });
        } else {
          this.stack.push({ list: top.lastList, last: null, lastList: null, pendingPre: [] });
        }
        break;
      }
      case "close":
        if (this.stack.length > 1) this.stack.pop();
        break;
      case "result":
        if (this.stack.length === 1) {
          g.result = tok.text === "½-½" ? "1/2-1/2" : tok.text;
          this.endGame();
        }
        break;
      case "san": {
        this.inMoves = true;
        const node: ParsedNode = { san: tok.text, nags: [], comments: [], preComments: top.pendingPre, children: [] };
        top.pendingPre = [];
        top.list.push(node);
        top.lastList = top.list;
        top.last = node;
        top.list = node.children;
        break;
      }
    }
  }

  private tokenize(final: boolean) {
    const s = this.buf;
    let i = 0;
    const n = s.length;
    // Leave potentially incomplete tokens in the buffer unless final.
    while (i < n) {
      const c = s[i];
      if (c === "\n") {
        this.lineStart = true;
        i++;
        continue;
      }
      if (c === " " || c === "\t" || c === "\r" || c === "\uFEFF") {
        i++;
        continue;
      }
      const atLineStart = this.lineStart;
      this.lineStart = false;
      if (c === "%" && atLineStart) {
        const e = s.indexOf("\n", i);
        if (e === -1 && !final) break;
        i = e === -1 ? n : e;
        continue;
      }
      if (c === "[") {
        const e = findHeaderEnd(s, i);
        if (e === -1) {
          if (!final) break;
          i = n;
          continue;
        }
        const m = /^\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]$/s.exec(s.slice(i, e + 1));
        if (m) this.handle({ t: "header", key: m[1], value: m[2].replace(/\\(["\\])/g, "$1") });
        i = e + 1;
        continue;
      }
      if (c === "{") {
        const e = s.indexOf("}", i);
        if (e === -1) {
          if (!final) break;
          this.handle({ t: "comment", text: s.slice(i + 1).trim() });
          i = n;
          continue;
        }
        this.handle({ t: "comment", text: s.slice(i + 1, e).replace(/\s+/g, " ").trim() });
        i = e + 1;
        continue;
      }
      if (c === ";") {
        const e = s.indexOf("\n", i);
        if (e === -1 && !final) break;
        this.handle({ t: "comment", text: s.slice(i + 1, e === -1 ? n : e).trim() });
        i = e === -1 ? n : e;
        continue;
      }
      if (c === "(") {
        this.handle({ t: "open" });
        i++;
        continue;
      }
      if (c === ")") {
        this.handle({ t: "close" });
        i++;
        continue;
      }
      // Generic token until whitespace or delimiter.
      let j = i;
      while (j < n && !" \t\r\n(){}[];".includes(s[j])) j++;
      if (j === n && !final) break;
      const word = s.slice(i, j);
      i = j;
      this.word(word);
    }
    this.buf = s.slice(i);
  }

  private word(w: string) {
    if (!w) return;
    if (w[0] === "$") {
      const v = parseInt(w.slice(1), 10);
      if (!isNaN(v)) this.handle({ t: "nag", n: v });
      return;
    }
    if (RESULT_RE.test(w)) {
      this.handle({ t: "result", text: w });
      return;
    }
    if (NAG_SYMBOLS[w] !== undefined) {
      this.handle({ t: "nag", n: NAG_SYMBOLS[w] });
      return;
    }
    // Strip move numbers: "12.", "12...", "12.e4"
    const m = /^(\d+)\.*(.*)$/.exec(w);
    if (m) {
      if (!m[2]) return;
      w = m[2].replace(/^\.+/, "");
      if (!w) return;
    }
    // Trailing annotation glyphs: "e4!?", "Nf3+?"
    const ann = /^(.*?)(!!|\?\?|!\?|\?!|!|\?)$/.exec(w);
    if (ann && ann[1]) {
      this.handle({ t: "san", text: ann[1] });
      this.handle({ t: "nag", n: NAG_SYMBOLS[ann[2]] });
      return;
    }
    if (w === "--" || w === "Z0") {
      this.handle({ t: "san", text: "--" });
      return;
    }
    this.handle({ t: "san", text: w });
  }
}

function findHeaderEnd(s: string, start: number): number {
  let inStr = false;
  for (let i = start + 1; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "]") return i;
    else if (c === "\n" && !inStr) return -1;
  }
  return -1;
}

export function parsePgn(text: string): ParsedGame[] {
  const p = new PgnParser();
  p.feed(text);
  return p.finish();
}

// ---------------------------------------------------------------------------
// Comment commands: [%cal ...], [%csl ...], [%clk ...], [%eval ...]

export type Brush = "green" | "red" | "blue" | "yellow";
export interface Shape {
  orig: string;
  dest?: string;
  brush: Brush;
}

const BRUSH_CODES: Record<string, Brush> = { G: "green", R: "red", B: "blue", Y: "yellow" };
const BRUSH_LETTERS: Record<Brush, string> = { green: "G", red: "R", blue: "B", yellow: "Y" };

export interface CommentData {
  text: string;
  shapes: Shape[];
  clock?: number;
  /** Elapsed move time in seconds ([%emt]). */
  emt?: number;
  evalCp?: number;
  evalMate?: number;
  evalDepth?: number;
}

export function parseComment(raw: string): CommentData {
  const out: CommentData = { text: "", shapes: [] };
  const text = raw.replace(/\[%(\w+)\s+([^\]]*)\]/g, (_, cmd: string, arg: string) => {
    arg = arg.trim();
    if (cmd === "cal" || cmd === "csl") {
      for (const part of arg.split(/[,\s]+/)) {
        const m = /^([GRBY])([a-h][1-8])([a-h][1-8])?$/.exec(part);
        if (m) out.shapes.push({ brush: BRUSH_CODES[m[1]], orig: m[2], dest: m[3] });
      }
    } else if (cmd === "clk" || cmd === "emt") {
      const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(arg) ?? /^(\d+):(\d+(?:\.\d+)?)$/.exec(arg);
      if (m) {
        const secs = m.length === 4 ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
        if (cmd === "clk") out.clock = secs;
        else out.emt = secs;
      }
    } else if (cmd === "eval") {
      const [v, d] = arg.split(",");
      if (v.startsWith("#")) out.evalMate = parseInt(v.slice(1), 10);
      else if (!isNaN(parseFloat(v))) out.evalCp = Math.round(parseFloat(v) * 100);
      if (d) out.evalDepth = parseInt(d, 10);
    }
    return "";
  });
  out.text = text.replace(/\s+/g, " ").trim();
  return out;
}

export function formatClock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const ss = Number.isInteger(s) ? String(s).padStart(2, "0") : s.toFixed(1).padStart(4, "0");
  return `${h}:${String(m).padStart(2, "0")}:${ss}`;
}

export function serializeCommentData(d: CommentData): string {
  const parts: string[] = [];
  const arrows = d.shapes.filter((s) => s.dest);
  const circles = d.shapes.filter((s) => !s.dest);
  if (circles.length) parts.push(`[%csl ${circles.map((s) => BRUSH_LETTERS[s.brush] + s.orig).join(",")}]`);
  if (arrows.length) parts.push(`[%cal ${arrows.map((s) => BRUSH_LETTERS[s.brush] + s.orig + s.dest).join(",")}]`);
  if (d.evalMate !== undefined) parts.push(`[%eval #${d.evalMate}${d.evalDepth ? "," + d.evalDepth : ""}]`);
  else if (d.evalCp !== undefined) parts.push(`[%eval ${(d.evalCp / 100).toFixed(2)}${d.evalDepth ? "," + d.evalDepth : ""}]`);
  if (d.clock !== undefined) parts.push(`[%clk ${formatClock(d.clock)}]`);
  if (d.emt !== undefined) parts.push(`[%emt ${formatClock(d.emt)}]`);
  if (d.text) parts.push(d.text);
  return parts.join(" ");
}
