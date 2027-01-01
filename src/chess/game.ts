/**
 * Game model: headers plus a tree of moves with variations, comments, NAGs,
 * drawn shapes, clocks and stored evaluations. Converts to and from PGN.
 */
import { Move, Position, STARTING_FEN, isFenError } from "./core";
import {
  NAG_GLYPHS,
  ParsedGame,
  ParsedNode,
  Shape,
  parseComment,
  parsePgn,
  serializeCommentData,
} from "./pgn";

export interface StoredEval {
  cp?: number;
  mate?: number;
  depth?: number;
}

export interface GameNode {
  id: number;
  parent: GameNode | null;
  /** children[0] is the main continuation. */
  children: GameNode[];
  move: Move | null;
  san: string;
  uci: string;
  pos: Position;
  ply: number;
  comment: string;
  preComment: string;
  nags: number[];
  shapes: Shape[];
  clock?: number;
  /** Time spent on the move in seconds, when the PGN records it ([%emt]). */
  emt?: number;
  eval?: StoredEval;
}

let nextId = 1;

function makeNode(parent: GameNode | null, move: Move | null, san: string, uci: string, pos: Position, ply: number): GameNode {
  return {
    id: nextId++,
    parent,
    children: [],
    move,
    san,
    uci,
    pos,
    ply,
    comment: "",
    preComment: "",
    nags: [],
    shapes: [],
  };
}

export const SEVEN_TAG_ROSTER = ["Event", "Site", "Date", "Round", "White", "Black", "Result"];

export type Outcome = { result: "1-0" | "0-1" | "1/2-1/2"; reason: string } | null;

export class Game {
  headers: [string, string][] = [];
  root: GameNode;
  /** Errors encountered while importing (e.g. illegal move in PGN). */
  importErrors: string[] = [];

  constructor(startFen: string = STARTING_FEN, chess960 = false) {
    const p = Position.fromFen(startFen, { chess960 });
    if (isFenError(p)) throw new Error(p.error);
    const ply = (p.fullmove - 1) * 2 + (p.turn === "b" ? 1 : 0);
    this.root = makeNode(null, null, "", "", p, ply);
    const today = new Date();
    const date = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, "0")}.${String(today.getDate()).padStart(2, "0")}`;
    this.headers = [
      ["Event", "Analysis"],
      ["Site", "Chessfuly"],
      ["Date", date],
      ["Round", "-"],
      ["White", "?"],
      ["Black", "?"],
      ["Result", "*"],
    ];
    if (startFen !== STARTING_FEN || chess960) {
      this.setHeader("SetUp", "1");
      this.setHeader("FEN", p.fen());
    }
    if (chess960) this.setHeader("Variant", "Chess960");
  }

  get chess960(): boolean {
    return this.root.pos.chess960;
  }

  header(key: string): string | undefined {
    return this.headers.find(([k]) => k === key)?.[1];
  }

  setHeader(key: string, value: string) {
    const i = this.headers.findIndex(([k]) => k === key);
    if (i >= 0) this.headers[i] = [key, value];
    else this.headers.push([key, value]);
  }

  removeHeader(key: string) {
    this.headers = this.headers.filter(([k]) => k !== key);
  }

  /** Play a move from `node`, reusing an existing child if it matches. */
  addMove(node: GameNode, move: Move): GameNode {
    const uci = node.pos.toUci(move);
    const existing = node.children.find((c) => c.uci === uci);
    if (existing) return existing;
    const san = node.pos.san(move);
    const child = makeNode(node, move, san, uci, node.pos.play(move), node.ply + 1);
    node.children.push(child);
    return child;
  }

  /** Play a sequence of UCI moves (engine PV) as a variation from `node`. Returns last node. */
  addUciLine(node: GameNode, ucis: string[]): GameNode {
    let cur = node;
    for (const u of ucis) {
      const m = cur.pos.parseUci(u);
      if (!m) break;
      cur = this.addMove(cur, m);
    }
    return cur;
  }

  mainline(from: GameNode = this.root): GameNode[] {
    const out: GameNode[] = [];
    let n = from.children[0];
    while (n) {
      out.push(n);
      n = n.children[0];
    }
    return out;
  }

  /** Last node of the mainline. */
  mainlineEnd(): GameNode {
    let n = this.root;
    while (n.children[0]) n = n.children[0];
    return n;
  }

  path(node: GameNode): GameNode[] {
    const out: GameNode[] = [];
    let n: GameNode | null = node;
    while (n) {
      out.push(n);
      n = n.parent;
    }
    return out.reverse();
  }

  find(id: number): GameNode | null {
    const stack = [this.root];
    while (stack.length) {
      const n = stack.pop()!;
      if (n.id === id) return n;
      stack.push(...n.children);
    }
    return null;
  }

  isMainline(node: GameNode): boolean {
    let n = node;
    while (n.parent) {
      if (n.parent.children[0] !== n) return false;
      n = n.parent;
    }
    return true;
  }

  /** Move this node's line one step up in its parent's variation order. */
  promote(node: GameNode) {
    // Find the nearest ancestor (including self) that is not the first child, and swap it up.
    let n: GameNode | null = node;
    while (n && n.parent && n.parent.children[0] === n) n = n.parent;
    if (!n || !n.parent) return;
    const sib = n.parent.children;
    const i = sib.indexOf(n);
    sib.splice(i, 1);
    sib.splice(i - 1, 0, n);
  }

  /** Make this node's line the main line all the way up. */
  makeMainline(node: GameNode) {
    let n: GameNode | null = node;
    while (n && n.parent) {
      const sib = n.parent.children;
      const i = sib.indexOf(n);
      if (i > 0) {
        sib.splice(i, 1);
        sib.unshift(n);
      }
      n = n.parent;
    }
  }

  /** Remove node and everything after it. Returns the parent. */
  deleteNode(node: GameNode): GameNode | null {
    const parent = node.parent;
    if (!parent) return null;
    parent.children = parent.children.filter((c) => c !== node);
    return parent;
  }

  /** Remove all variations, keeping the main line. */
  stripVariations() {
    let n: GameNode | undefined = this.root;
    while (n) {
      n.children = n.children.slice(0, 1);
      n = n.children[0];
    }
  }

  /** Repetition count of node's position along its path. */
  repetitions(node: GameNode): number {
    const key = node.pos.key();
    let count = 0;
    let n: GameNode | null = node;
    while (n) {
      if (n.pos.key() === key) count++;
      // Positions before an irreversible move can't repeat.
      if (n.pos.halfmove === 0 && n !== node) break;
      n = n.parent;
    }
    return count;
  }

  outcome(node: GameNode): Outcome {
    const p = node.pos;
    if (p.isCheckmate()) return { result: p.turn === "w" ? "0-1" : "1-0", reason: "Checkmate" };
    if (p.isStalemate()) return { result: "1/2-1/2", reason: "Stalemate" };
    if (p.isInsufficientMaterial()) return { result: "1/2-1/2", reason: "Insufficient material" };
    if (this.repetitions(node) >= 3) return { result: "1/2-1/2", reason: "Threefold repetition" };
    if (p.halfmove >= 100) return { result: "1/2-1/2", reason: "Fifty-move rule" };
    return null;
  }

  // -------------------------------------------------------------------------
  // PGN import

  static fromParsed(pg: ParsedGame): Game {
    const fenHeader = pg.headers.find(([k]) => k === "FEN")?.[1];
    const variant = pg.headers.find(([k]) => k === "Variant")?.[1]?.toLowerCase() ?? "";
    const chess960 = variant.includes("960") || variant.includes("fischer");
    let game: Game;
    try {
      game = new Game(fenHeader ?? STARTING_FEN, chess960);
    } catch (e) {
      game = new Game();
      game.importErrors.push(`Invalid FEN header: ${(e as Error).message}`);
    }
    game.headers = pg.headers.map(([k, v]) => [k, v] as [string, string]);
    if (!game.header("Result")) game.setHeader("Result", pg.result);
    if (pg.rootComments.length) applyComment(game.root, pg.rootComments);

    // Explicit stack (no recursion) so very long games and deep variation trees are safe.
    // All siblings are attached to their parent in order before descending, preserving variation order.
    const stack: [GameNode, ParsedNode[]][] = [[game.root, pg.root]];
    while (stack.length) {
      const [parent, list] = stack.pop()!;
      for (const node of list) {
        if (node.san === "--") {
          game.importErrors.push("Null moves are not supported; line truncated");
          continue;
        }
        const mv = parent.pos.parseSan(node.san);
        if (!mv) {
          game.importErrors.push(`Illegal or ambiguous move "${node.san}" after ${describe(parent)}`);
          continue;
        }
        const child = game.addMove(parent, mv);
        child.nags = [...new Set([...child.nags, ...node.nags])];
        if (node.comments.length) applyComment(child, node.comments);
        if (node.preComments.length) child.preComment = node.preComments.join(" ");
        if (node.children.length) stack.push([child, node.children]);
      }
    }
    return game;
  }

  static fromPgn(text: string): Game[] {
    return parsePgn(text).map(Game.fromParsed);
  }

  // -------------------------------------------------------------------------
  // PGN export

  toPgn(opts: { comments?: boolean; variations?: boolean; evals?: boolean; clocks?: boolean } = {}): string {
    const o = { comments: true, variations: true, evals: true, clocks: true, ...opts };
    const lines: string[] = [];
    const ordered = [
      ...SEVEN_TAG_ROSTER.map((k) => [k, this.header(k) ?? (k === "Result" ? "*" : "?")] as [string, string]),
      ...this.headers.filter(([k]) => !SEVEN_TAG_ROSTER.includes(k)),
    ];
    for (const [k, v] of ordered) lines.push(`[${k} "${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`);
    lines.push("");

    const tokens: string[] = [];
    const commentOf = (n: GameNode, pre = false): string => {
      if (!o.comments) return "";
      if (pre) return n.preComment ? `{ ${n.preComment} }` : "";
      const s = serializeCommentData({
        text: n.comment,
        shapes: n.shapes,
        clock: o.clocks ? n.clock : undefined,
        emt: o.clocks ? n.emt : undefined,
        evalCp: o.evals ? n.eval?.cp : undefined,
        evalMate: o.evals ? n.eval?.mate : undefined,
        evalDepth: o.evals ? n.eval?.depth : undefined,
      });
      return s ? `{ ${s.replace(/}/g, ")")} }` : "";
    };
    const rootC = commentOf(this.root);
    if (rootC) tokens.push(rootC);

    const writeLine = (start: GameNode, forceNumber: boolean) => {
      let n: GameNode | undefined = start;
      let needNumber = forceNumber;
      while (n) {
        const pre = commentOf(n, true);
        if (pre) {
          tokens.push(pre);
          needNumber = true;
        }
        const moveNo = Math.floor((n.ply - 1) / 2) + 1;
        const white = n.ply % 2 === 1;
        if (white) tokens.push(`${moveNo}.`);
        else if (needNumber) tokens.push(`${moveNo}...`);
        tokens.push(n.san);
        for (const nag of n.nags) tokens.push(`$${nag}`);
        const c = commentOf(n);
        needNumber = false;
        if (c) {
          tokens.push(c);
          needNumber = true;
        }
        const parent: GameNode = n.parent!;
        // Variations are alternatives to n, written after n.
        if (o.variations && parent.children[0] === n && parent.children.length > 1) {
          for (const alt of parent.children.slice(1)) {
            tokens.push("(");
            writeLine(alt, true);
            tokens.push(")");
          }
          needNumber = true;
        }
        n = n.children[0];
      }
    };
    if (this.root.children[0]) writeLine(this.root.children[0], true);
    tokens.push(this.header("Result") ?? "*");

    // Join with wrapping at 80 columns; no space after "(" or before ")".
    let line = "";
    const out: string[] = [];
    let prev = "";
    for (const t of tokens) {
      const sep = line === "" || prev === "(" || t === ")" ? "" : " ";
      if (line.length + sep.length + t.length > 80 && line) {
        out.push(line);
        line = t;
      } else line += sep + t;
      prev = t;
    }
    if (line) out.push(line);
    return lines.join("\n") + "\n" + out.join("\n") + "\n";
  }
}

function applyComment(node: GameNode, comments: string[]) {
  const texts: string[] = [];
  for (const c of comments) {
    const d = parseComment(c);
    if (d.text) texts.push(d.text);
    node.shapes.push(...d.shapes);
    if (d.clock !== undefined) node.clock = d.clock;
    if (d.emt !== undefined) node.emt = d.emt;
    if (d.evalCp !== undefined || d.evalMate !== undefined) node.eval = { cp: d.evalCp, mate: d.evalMate, depth: d.evalDepth };
  }
  node.comment = [node.comment, ...texts].filter(Boolean).join(" ");
}

function describe(n: GameNode): string {
  if (!n.parent) return "the start position";
  const no = Math.floor((n.ply - 1) / 2) + 1;
  return `${no}${n.ply % 2 === 1 ? "." : "..."} ${n.san}`;
}

export function moveNumberLabel(n: GameNode): string {
  const no = Math.floor((n.ply - 1) / 2) + 1;
  return n.ply % 2 === 1 ? `${no}.` : `${no}…`;
}

export function nagGlyph(nag: number): string {
  return NAG_GLYPHS[nag] ?? `$${nag}`;
}
