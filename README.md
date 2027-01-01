# Chessfuly

A chess analysis workstation for Windows, by [Savigawd](https://savigawd.com). It is built
with Tauri 2, Rust, React and SQLite, and bundles Stockfish 19.

Chessfuly is for analysing finished games, preparing and studying. It does not assist with
games in progress on online platforms.

**[Download for Windows](https://github.com/Savigawd/Chessfuly/releases/latest)** ·
[Project page](https://savigawd.com/chessfuly) · Windows 10 / 11, x64 · Free & open source

![Live analysis of Kasparov–Topalov, 1999, with engine arrows matched to their lines](docs/screenshots/analysis.png)

| Main menu | Openings |
| --- | --- |
| ![Chessfuly title screen with the logo and four mode tiles over a neon board floor](docs/screenshots/home.png) | ![Openings browsed by first move with the Black filter and the Najdorf Variation](docs/screenshots/openings.png) |
| **Game review** | **Games library** |
| ![Game review with accuracy, move badges and an explanation of 24…cxd4](docs/screenshots/review.png) | ![Library showing the Game of the Century at 17…Be6](docs/screenshots/library.png) |
| **Position editor** | **Appearance settings** |
| ![Position editor with live validation and FEN](docs/screenshots/editor.png) | ![Board themes, piece sets and arrow colours with a live preview](docs/screenshots/settings.png) |

## Features

- **Main menu**: a game-style title screen with Analyze, Openings, Library and My Games,
  and a side rail that collapses to icons.
- **Analysis**:
  - Stockfish 19 with up to eight lines (three with the Quick preset) and depth presets.
  - Engine arrows matched by colour to their lines.
  - An evaluation bar and graph, and win/draw/loss estimates.
  - Variations, comments, drawn arrows and circles, with undo and redo.
  - Time spent on each move, from the game's clock comments.
- **Game review**:
  - Accuracy and average centipawn loss for each side.
  - Nine move classes with badges, in six badge shapes.
  - Plain explanations, critical moments, and "retry the mistake" practice.
  - See [docs/REVIEW.md](docs/REVIEW.md).
- **Openings**: all 3,865 named lines of lichess-org/chess-openings in 141 families,
  browsed by first move and reply with a White/Black filter and folding variations, plus
  search, a practice trainer, library games and live Lichess masters statistics.
- **Library**: 443 verified games: 34 hand-picked historical games in seven collections,
  plus the top-rated master games of every opening family, with search, player and opening
  filters. See [docs/LIBRARY.md](docs/LIBRARY.md).
- **Databases** (SQLite):
  - Fast bulk PGN import and a position index.
  - Opening explorer, favourites and collections.
  - Import from Lichess and Chess.com (completed games only).
  - See [docs/DATABASE.md](docs/DATABASE.md).
- **Position editor**:
  - Left-click places the selected piece and right-click places it in the opposite colour.
  - Drag to move, and drag off the board to delete.
  - Live validation and FEN.
  - Chess960.
- **Appearance**:
  - Light, dark and system themes, and four accents.
  - 30 board themes, 13 of them textured, plus a custom theme; 14 piece sets.
  - Top-down, bird's-eye and low camera angles, with standing, shadowed pieces.
  - Shaded 3D-style arrows.
  - Coordinate, legal-move, last-move, arrow, evaluation-bar and animation settings, with a
    live preview.
- **Sound**: synthesised move, capture, check, castle and promotion sounds, in eight sets
  (Classic, Deep wood, Felt, Marble, Gentle, Calm, Arcade, Minimal), with a volume control.

## Building

Requirements: Node.js 20+, Rust (MSVC toolchain), and WebView2, which is included in
Windows 10 and 11.

```powershell
npm install
npm run fetch:stockfish           # download Stockfish 19 and verify its SHA-256 (once)
npx tauri dev                     # run in development
npx vitest run                    # front-end unit tests
cargo test --manifest-path src-tauri/Cargo.toml
npm run release                   # release executable, no installer
npm run installer                 # Windows installer (NSIS setup.exe)
```

`npm run installer` writes `Chessfuly_<version>_x64-setup.exe` to
`release/bundle/nsis/` in the Cargo target folder. It installs for the current user, with
no administrator prompt, into `%LOCALAPPDATA%\Chessfuly`, together with Stockfish and the
licence files. It adds Start menu and uninstall entries.

`npm run release` builds `chessfuly.exe` into `src-tauri/target/release/`, or into
`$CARGO_TARGET_DIR/release/` if that variable is set. It then copies Stockfish (with its
licence and source archive) to `engines/stockfish/` and the third-party licences to
`licenses/`, both next to the executable. Keep that folder together when moving the app.

## Where data is stored

Settings, open tabs and caches are kept in the app's local storage. Databases, engine
configuration and logs are kept in `%APPDATA%\com.savigawd.chessfuly`. Nothing is sent
anywhere, except when you import games from Lichess or Chess.com. Data from the earlier
Chessfull builds is copied over on first start.

## Project layout

| Path | What |
| --- | --- |
| `src/chess/` | Move generation, PGN, FEN, openings, position-editor model |
| `src/review/` | Game review: classification, accuracy, explanations |
| `src/ui/` | React components (board, arrows, inspector, library, settings, editor) |
| `src/data/library.json` | The built-in games library |
| `src/styles/app.css` | The visual system |
| `src-tauri/src/` | Rust: engine manager (UCI), SQLite database, imports, data migration |
| `tests/` | Vitest unit tests |
| `licenses/` | Third-party notices and license texts |

## Licences

Chessfuly is © 2026 Savigawd and is licensed under the GNU General Public License v3.0 or
later (see [LICENSE](LICENSE)). Stockfish is GPL-3.0-or-later and ships with its licence
and corresponding source. The Stockfish binary isn't stored in this repository:
`npm run fetch:stockfish` downloads the official `sf_19` Windows build and checks it
against a pinned SHA-256. Other components and data are listed in
[licenses/THIRD_PARTY_NOTICES.md](licenses/THIRD_PARTY_NOTICES.md).
