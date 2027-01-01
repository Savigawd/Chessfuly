# Games library

The Library workspace ships 443 games: 34 hand-picked, historically significant games in
seven collections, and 409 master games in an eighth collection, **Master Games by
Opening**. All are searchable by player, event, opening and text.

## Sources

Every game records the URL its score came from (shown as **Source** in the game panel and
written to the `Source` PGN tag when it is opened):

- **Lichess masters database**: 18 games, fetched from the official explorer API
  (`https://explorer.lichess.ovh/masters/pgn/{id}`), with requests spaced 1.2 s apart.
- **English Wikipedia**: 16 games, taken from the published score in the game's or
  match's article (raw wikitext, `action=raw`).

## How the scores were checked

The data file `src/data/library.json` was produced by a build script (not shipped in the
app) that:

1. Parsed each score with python-chess and replayed every move from the starting position.
   Older notation in some articles (`0-0`, `Nd3` written without `x`, pawn captures such as
   `cd5`) was resolved only when exactly one legal move matched.
2. Confirmed that the final move matched the expected last move from the source, that the
   result agreed with the source, and that a game ending in checkmate was scored for the
   side that delivered it.
3. Cross-checked one game against both sources: Anand–Topalov, World Championship 2010,
   game 4, is move-for-move identical on Wikipedia and in the Lichess masters database.

All 34 games passed. At run time, `tests/library.test.ts` replays every game with
Chessfuly's own move generator, checks results against checkmates, round-trips each game
through the PGN parser and checks that every collection and featured player is covered.

## Descriptions

Titles and descriptions were written for Chessfuly. They only state facts given by the
sources: for example, that Hans Kmoch named Byrne–Fischer the "Game of the Century", or
that Carlsen–Nepomniachtchi 2021, game 6, lasted 136 moves. Every move a description
names was checked against the verified score.

## Known caveats

- **The Immortal Game (1851)** is given in its usually published form. Kieseritzky is
  reported to have resigned before the final mating moves; the description says so.
- **Openings** are identified by Chessfuly's position matcher (lichess-org/chess-openings
  data, transpositions included). Where a source states a different ECO code because the
  game transposed late (Byrne–Fischer 1956, D92 Grünfeld), the library shows the
  source's code and writes it to the PGN `ECO` and `Opening` tags.
- Nine of the older games (1852–1960) have no exact date in their sources; their dates are
  shown as year only.

## Games by Opening

The 409 games of this collection were chosen mechanically, not by hand:

1. For each of the 149 opening families in lichess-org/chess-openings, the family's main
   line was played into the Lichess masters explorer
   (`https://explorer.lichess.ovh/masters`), which lists the top-rated games reaching that
   position.
2. Up to four games per family were kept, with both players rated 2450 or more, that were
   played over the board. Online events (site `INT`, chess.com, Lichess, chess24), blitz,
   bullet, armageddon and similar events were left out. Rapid events played over the board
   were kept.
3. Each score was downloaded from the official PGN endpoint
   (`https://explorer.lichess.ovh/masters/pgn/{id}`, requests spaced 1.2 s apart), replayed
   with python-chess and checked: every move legal, a result of 1-0, 0-1 or ½-½, and a
   checkmate scored for the side that delivered it. Games shorter than 20 plies were
   dropped.
4. The masters database sometimes abbreviates first names ("Carlsen, M."). A name was
   expanded only when exactly one fuller spelling of the same player appears in the data
   (four players). Other abbreviations are kept as the source gives them.

Titles and descriptions for these games are generated from the PGN headers and the
replayed moves only: players, opening family and ECO code, event, site, year, result and
number of moves, and whether the game ended in checkmate or stalemate. They make no claim
about the quality of the game.

