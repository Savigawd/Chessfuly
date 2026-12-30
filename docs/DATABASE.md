# Game databases

Chessfuly keeps games in local SQLite files (`*.chessfuly.db`, WAL mode). Nothing
leaves the machine. Databases created in the app live in
`%APPDATA%\com.savigawd.chessfuly\databases\`; any other `.db` file can be opened
with **Open file…**.

## Schema (version 3)

| Table | Purpose |
| --- | --- |
| `games` | One row per game: indexed metadata (players, ratings, event, site, date, round, result, ECO, opening, ply count), the space-separated UCI main line, the full PGN (comments and variations kept), a content hash for duplicate detection, `source`/`source_id` for online imports, favourite flag, collection, timestamps. |
| `collections` | Named groups of games. Deleting a collection keeps its games. |
| `positions` | The position index (below). |
| `meta` | Schema version and flags. |

### Position index

For each game, the first 60 plies of the main line (61 positions, including the
start) are stored as `(game_id, ply, hash, next, res)`:

- `hash` is a 52-bit Zobrist-style key of piece placement, side to move,
  castling rights (by rook square, so Chess960 works) and the en passant file
  **only when an en passant capture is legal**, so transpositions match and
  FEN noise does not. It is computed by the frontend with the same move
  generator as the board; the tables come from a non-linear generator
  (mulberry32) after a test found collisions with a linear one.
- `next` is the UCI move played from that position, `res` the game result
  (1 / 0 / −1, NULL if unfinished), so the explorer aggregates from the index
  alone without touching `games`.
- The covering index `idx_positions_hash(hash, next, res, game_id)` answers
  both "which games reached this position" and the explorer's
  `GROUP BY next` query.

Positions after move 30 are not indexed; the explorer says so when you are past
that point. Games saved before the index existed (schema 2 and earlier) show an
**Index N games** button under Maintenance, which reads their PGN, computes the
hashes in parallel workers and fills the index.

## Bulk import

1. Rust streams the PGN file in ~4 MB slices of complete games
   (`pgn_read_games`); files never need to fit in memory. UTF-8 with a Latin-1
   fallback.
2. A pool of `min(8, cores − 2)` web workers parses and validates every game
   (legal main line, FEN, variant) and computes its position hashes. Rejected
   games are listed with the reason and move number; the rest still import.
3. Each batch is inserted in one transaction (`db_import_batch`), skipping
   duplicates by content hash, or by `source` + `source_id` for online imports.
   In-flight work is bounded (two slices per worker, at most four pending
   inserts) so memory stays flat.
4. At the start the secondary indexes (position hash, player, date, ECO) are
   dropped, and they are rebuilt once at the end, also after a cancel or a
   failure. Opening a database recreates any that are missing, so an
   interrupted import cannot leave a database without them.

### Measured results

All runs use the same synthetic file: 100,000 random legal games, 53.2 MB, 61
indexed positions per game, generated for the test. Real game collections have
longer and more varied games, so treat these as relative numbers. Machine: the
development PC (Windows 11, 8 import workers).

| Build and schema | 100k games | Throughput |
| --- | --- | --- |
| Debug app, schema 2 (`WITHOUT ROWID` positions keyed by hash, indexes live) | 245.4 s | ~407 games/s |
| Release `bench_import`, schema 2, default 2 MB page cache | — | 372 games/s |
| Release `bench_import`, schema 2, 256 MB cache + 1 GB mmap | — | 418 games/s |
| Release `bench_import`, schema 3, hash index rebuilt after the import | 19.4 s (13.4 s inserts + 5.9 s index) | 5,167 games/s |
| Release `bench_import`, schema 3, player/date/ECO indexes also deferred | 16.7 s (10.4 s + 6.3 s) | 6,002 games/s |
| **Debug app, schema 3, full pipeline (read, parse, validate, hash, insert, index)** | **26.0 s** (index rebuild 6.0 s) | **~3,850 games/s** |

Schema 2 slowed as the database grew (669 → 372 games/s over 100k games)
because every insert landed at a random spot in the hash-ordered B-tree.
Schema 3 appends rows in game order and builds the hash index with one sort.

`bench_import` is an ignored Rust test:

```powershell
cd src-tauri; cargo test --release --lib bench_import -- --ignored --nocapture
```

### Queries (100,001 games, 5.7 million indexed positions)

| Query | Measured |
| --- | --- |
| Explorer, starting position (release `bench_import`) | 15 ms |
| Explorer, after 1.d4 d5 2.c4 (debug app) | under 1 ms |
| Games list filtered to a position (debug app, 4 hits) | 53 ms |
| Reindexing 100,001 games saved without index rows (debug app) | ~25 s |

## Online accounts (Lichess, Chess.com)

**Online account…** imports a player's **completed** games for analysis,
preparation and study through each site's official public API. No sign-in is
needed, so Chessfuly stores no credentials. Requests carry a User-Agent naming
the app and its website, as both APIs ask; nothing else about the user is sent.

| | Lichess | Chess.com |
| --- | --- | --- |
| Endpoint | `GET https://lichess.org/api/games/user/{username}` as PGN (`Accept: application/x-chess-pgn`) | `GET https://api.chess.com/pub/player/{username}/games/archives`, then each monthly archive `…/games/{YYYY}/{MM}` |
| Finished games only | `finished=true&ongoing=false` sent explicitly | monthly archives contain only finished games |
| Filters | `since`, `perfType`, `rated` (server side) | time class, rated and variant filtered locally from each game's JSON |
| Pace | one streamed request; the API throttles to about 25 games/s without a token | strictly one request at a time |
| HTTP 429 | wait 60 s, retry (3 times) | wait 60 s, retry (3 times) |

The download goes to a temporary PGN in the app's cache folder, then through
the regular import (validation, workers, index). Games are keyed by their URL
(`Site` on Lichess, `Link` on Chess.com), so importing again only adds new
games. "New since last import" asks only for games after the previous run. As
a second safeguard, a game from an online source whose result is still `*` is
rejected rather than imported. Variants other than standard chess and Chess960
are left out.

Take Take Take and other apps without a public API: export your games as PGN
from that app, if it offers that, and use **Import PGN…**. Chessfuly does not
scrape websites.

Measured against the live APIs (debug app): Lichess, 10 games of a public
account over 3 months, downloaded in 1.0 s; Chess.com, 55 games over 3 months
(12 others left out by the variant/date filters), downloaded in 0.83 s and
imported in 0.3 s.

## Export

**Export PGN…** writes the games currently listed (search, result filter,
collection, favourites and position filter all apply) to one PGN file, in list
order, with their full PGN: comments, variations, clocks and evaluations. The
file is written to a temporary name and renamed when complete.

## Maintenance

- **Remove duplicates** keeps the oldest copy of each content hash.
- **Back up…** writes a consistent copy with `VACUUM INTO` and refuses to
  overwrite an existing file.
- **Merge database…** copies another database's games and their index rows in
  one transaction, skipping games already present.
- **Show in Explorer** opens the folder containing the file.
