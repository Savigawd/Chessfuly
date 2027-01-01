/**
 * Lichess masters database (public explorer API, no account needed): how often
 * masters reached a position, how those games ended, the moves they chose, and
 * the top-rated games that passed through it. Only the position's moves are sent.
 */
export interface MastersMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  averageRating: number;
}

export interface MastersGame {
  id: string;
  uci: string;
  winner: "white" | "black" | null;
  white: { name: string; rating: number };
  black: { name: string; rating: number };
  year: number;
}

export interface MastersResult {
  white: number;
  draws: number;
  black: number;
  moves: MastersMove[];
  topGames: MastersGame[];
}

const cache = new Map<string, Promise<MastersResult>>();

export function fetchMasters(ucis: string[]): Promise<MastersResult> {
  const key = ucis.join(",");
  let p = cache.get(key);
  if (!p) {
    p = fetch(`https://explorer.lichess.ovh/masters?play=${encodeURIComponent(key)}&moves=8&topGames=8`)
      .then((r) => {
        if (r.status === 429) throw new Error("The masters database is busy. Try again in a minute.");
        if (!r.ok) throw new Error(`The masters database answered ${r.status}.`);
        return r.json() as Promise<MastersResult>;
      })
      .catch((e: unknown) => {
        cache.delete(key);
        throw e instanceof TypeError ? new Error("Could not reach the Lichess masters database. Check your internet connection.") : e;
      });
    cache.set(key, p);
  }
  return p;
}

/** Full PGN of a masters game. */
export async function fetchMastersPgn(id: string): Promise<string> {
  if (!/^[A-Za-z0-9]{8}$/.test(id)) throw new Error("Invalid game id");
  const r = await fetch(`https://explorer.lichess.ovh/masters/pgn/${id}`);
  if (!r.ok) throw new Error(`Could not download the game (${r.status}).`);
  return r.text();
}
