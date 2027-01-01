# Third-party notices

Chessfuly is © 2026 Savigawd (https://savigawd.com). It bundles or uses the following
third-party components. Each remains under its own license.

## Stockfish 19 — GPL-3.0-or-later

- Copyright © the Stockfish developers (see `engines/stockfish/AUTHORS`).
- Distributed unmodified as the official `stockfish-windows-x86-64-universal.exe` from
  the `sf_19` release, renamed `stockfish.exe`.
- License text: `engines/stockfish/Copying.txt` (also `licenses/stockfish-GPL-3.0.txt`).
- **Corresponding source:** `engines/stockfish/stockfish-19-source.zip`, which is the
  `src/` and `scripts/` trees plus the documentation from the official release package.
  It is also published at https://github.com/official-stockfish/Stockfish/tree/sf_19.
  The evaluation network embedded in the binary, `nn-1a298aa575a0.nnue`, is named in
  `src/evaluate.h`. The source's `make net` target downloads it from the official
  Stockfish network repository.
- Stockfish runs as a separate program that Chessfuly talks to over the UCI protocol.
  You may replace `stockfish.exe` with any other build.

## Piece sets

All sets except Chessfuly's own come from the Lichess project (lichess-org/lila,
`public/piece/`), whose COPYING.md lists their authors and licenses. The SVG files are
bundled unmodified in `src/assets/pieces/<set>/`.

| Set | Author | License | License text |
| --- | --- | --- | --- |
| Classic (cburnett) | Colin M.L. Burnett | GPL-2.0-or-later | `pieces-GPL-2.0.txt` |
| Merida | Armando Hernandez Marroquin | GPL-2.0-or-later | `pieces-GPL-2.0.txt` |
| MP Chess | Maxime Chupin | GPL-3.0-or-later | `stockfish-GPL-3.0.txt` (same GPL-3.0 text) |
| Chessnut | Alexis Luengas | Apache-2.0 | `chessnut-pieces-Apache-2.0.txt` |
| Celtic, Fantasy, Spatial | Maurizio Monge | MIT | `chess-art-MIT.txt` |
| Papercut | Nikolay Anzarov | CC BY 4.0 | `pieces-CC-BY-4.0.txt` |
| Totoy | Kosal Sen | CC BY 4.0 | `pieces-CC-BY-4.0.txt` |
| Firi | James Faure | CC BY 4.0 | `pieces-CC-BY-4.0.txt` |
| Kiwen Suwi | neverRare | CC BY 4.0 | `pieces-CC-BY-4.0.txt` |
| Shapes | flugsio | CC BY-SA 4.0 | `pieces-CC-BY-SA-4.0.txt` |
| Rhos | RhosGFX | CC0 1.0 | `pieces-CC0-1.0.txt` |
| Chessfuly | Savigawd | Part of Chessfuly | — |

Corresponding source for the GPL sets is the SVG files themselves, which are their
preferred form for editing; they are also in the Chessfuly source repository
(https://github.com/Savigawd/Chessfuly) and in lichess-org/lila.

## Fonts — SIL Open Font License 1.1

Inter (The Inter Project Authors), Space Grotesk (The Space Grotesk Project Authors) and
JetBrains Mono (The JetBrains Mono Project Authors), bundled through the Fontsource
packages. License text: `fonts-OFL-1.1.txt`.

## Brand icons

The Discord and Instagram glyphs on the social links come from Simple Icons
(https://simpleicons.org, CC0 1.0). The marks themselves are trademarks of Discord Inc.
and Meta Platforms, Inc., and are used only to link to Savigawd's profiles.

## Original artwork

Chessfuly's own board themes, board textures, icons, move-classification badges and sounds
are original. Textures are generated procedurally (SVG noise filters) and the sounds are
synthesised at run time; neither uses recorded or third-party assets. The Chessfuly logo
(a line crown on a deep violet tile) is Savigawd's own design; `docs/logo.svg` is its
master and `scripts/make-icons.py` renders every icon size from it.

## Games library

The 34 games in the built-in library are historical game scores. Moves, players, events,
dates and results are facts; they come from the Lichess masters database
(https://lichess.org/masters, via its public explorer API) or from scores published on
English Wikipedia, and each game links to its source. No Wikipedia prose is reproduced:
game titles and descriptions were written for Chessfuly. See `docs/LIBRARY.md` for how the
scores were checked.

## Opening names and lines — public domain (CC0)

Opening names, ECO codes and the move sequence of every named line come from
lichess-org/chess-openings (https://github.com/lichess-org/chess-openings). As a
collection of facts the data set is in the public domain. Any remaining rights are
released under CC0 1.0. Source TSVs: `data-src/chess-openings/` in the Chessfuly source
tree. The short family descriptions in the Openings view were written for Chessfuly.

## Lichess masters database

The Openings view asks the public Lichess opening explorer
(https://explorer.lichess.ovh/masters) for master-game statistics and top games of the
position shown, and downloads a game's PGN only when you open it. Only the moves of the
position are sent. No account is used. Game data belongs to its respective sources;
Lichess provides the service free of charge.

## Libraries

The desktop shell uses Tauri (MIT/Apache-2.0), and the interface uses React (MIT) and
Zustand (MIT). Rust crates: rusqlite with bundled SQLite (MIT; SQLite is public domain),
serde (MIT/Apache-2.0), parking_lot (MIT/Apache-2.0), sysinfo (MIT) and sha1_smol (BSD-3-Clause).
Online imports use ureq (MIT/Apache-2.0) with rustls (Apache-2.0/ISC/MIT), ring (Apache-2.0 AND
ISC), rustls-webpki and untrusted (ISC), flate2 (MIT/Apache-2.0) and webpki-roots, the Mozilla
root certificate list (CDLA-Permissive-2.0).
Full license texts ship with each package's source. `npm ls` and `cargo tree` list the
exact versions used.
