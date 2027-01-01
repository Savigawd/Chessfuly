# Changelog

## 0.4.0: New look, sounds and camera (2027-01-01)

### Main menu and layout

- New title screen: a glowing Chessfuly wordmark and logo over a moving neon board floor
  and a starfield. Replaces the turning showcase board.
- The side rail now shows names next to icons and can be collapsed to icons only (button
  at the bottom). It also carries a "by Savigawd" link to savigawd.com.
- The desktop, Start menu and taskbar icons now match the in-app logo at every size. The
  small icon sizes are stored as bitmaps that every part of Windows can read, and the
  installer refreshes the Windows icon cache.

### Openings

- Browse by first move: 1.e4, 1.d4, 1.c4, 1.Nf3 or Other. Each family is then grouped by
  Black's reply (1…e5, 1…c5, 1…e6 and so on).
- A **White / Black** filter under the first move shows only the openings White chooses
  or only Black's defences, with a count for each.
- The line now plays on a large board in the middle of the screen, with arrow-key
  stepping. Variations and master games sit in a panel on the right.
- Variation groups fold and unfold (chevron, or click an open group again), with
  **Collapse all** / **Expand all** at the top, so long families need no scrolling.
- The library games for a position show the eight most relevant first, with "Show all".

### Library

- **409 more games**: a new **Games by Opening** collection with the top-rated
  over-the-board games of every opening family in the Lichess masters database (both
  players rated 2450 or more; no online, blitz or bullet events). Every score was
  downloaded from the official explorer, replayed move by move and checked against its
  result. Descriptions state only the opening, event, year, result and length.

### Board

- Camera angles are now **Top down**, **Bird's eye** and **Low angle**, redrawn with a
  board edge, frame and piece shadows. Old angle choices move to the closest new one.
- Standing pieces in the 3D views take clicks only on their own body, so pieces behind
  them stay easy to pick up. Move badges float above the pieces instead of hiding
  behind them.
- Arrows are shaded, with a rim and a soft shadow, so they stand off the board.
- Classification badges come in six shapes: hexagon, circle, square, rounded, diamond
  and shield (Settings → Game review).
- The opening name bar above the move list always keeps its place, so the list no longer
  jumps when an opening is recognised.

### Move classifications

- **Exceptional** is now rare, as it should be. It needs a real sacrifice in Stockfish's own
  line (the moved piece is taken) or a quiet only move in a balanced position, searched to
  at least depth 12, and it is not given when the alternatives also win or the side is
  already completely winning. Measured on Kasparov–Topalov 1999 (Standard review): 10
  exceptional moves before, 3 after.
- Fixed: **Clear** in the Review tab did nothing for a review restored after restarting
  the app.

### Sound

- Eight new sound sets, all synthesised by Chessfuly: **Classic** (a short, bright wooden
  tock, the new default), **Deep wood**, **Felt**, **Marble**, **Gentle** and **Calm** (soft,
  low and quiet, with a rounded attack and lower chimes), **Arcade** and **Minimal**.

## 0.3.0: Main menu, Openings and 3D boards (2027-01-01)

### Main menu

- Chessfuly now opens on a full-screen main menu: the Chessfuly wordmark, the new logo,
  a slowly turning 3D board showing the Opera Game's final position (Morphy, Paris 1858),
  and four game-style tiles: **Analyze**, **Openings**, **Library** and **My Games**.
  Press 1–4 or use the arrow keys and Enter. Engines and Settings sit top-right.
- The logo at the top of the side rail returns to the menu, and the rail gains an
  Openings entry.
- Discord and Instagram buttons (bottom-left of the menu and the rail) open Savigawd's
  profiles in the browser.

### Openings

- New **Openings** workspace with all 3,865 named lines of lichess-org/chess-openings,
  grouped into 141 families (Sicilian Defense, Ruy Lopez…) and their variations and
  sub-variations, for White and for Black.
- Search by name, variation or ECO code (a search jumps to the best match), filter by
  side, and browse a "Popular" list or the full A–Z list.
- Each family has a short description of its ideas; each line can be stepped through on
  a board oriented to the side that plays it.
- **Practice mode:** play your side's moves from memory; wrong moves are rejected, the
  opponent's moves play themselves, and Hint marks the piece to move.
- **Famous games:** games from the built-in library that pass through the position, plus
  the Lichess masters database: how often masters reached it, the results, the moves
  they chose and the top games, which open in analysis with one click.
- In analysis, a bar above the moves names the current opening, and **Study** opens that
  line in the Openings view.

### Boards and pieces

- **Camera angles:** besides the top-down board there are six new views: Tilted,
  Player's eye, Low angle, Left corner, Right corner and Isometric (Settings → Board).
  Pieces stand upright on tilted boards, and clicking and dragging still land on the
  right square.
- **10 new piece sets** from the Lichess project: Classic (cburnett), Merida, MP Chess,
  Celtic, Papercut, Totoy, Firi, Kiwen Suwi, Rhos and Shapes, all crisp SVG. The
  Chessfuly set gets gradient shading.
- **18 new board themes:** Royal, Dusk, Glacier, Lagoon, Sage, Citrus, Coral, Rosewood,
  Carbon, Void and Mono, plus textured Ebony, Cherry, Olivewood, Onyx, Jade, Sandstone and
  Felt.

### Analysis

- **Move classifications fixed:** adding a single move to a reviewed game marked the whole
  review as stale and hid every badge. Reviewed moves now keep their labels, new moves
  are classified live once the engine has searched them to depth 14 or more, book moves
  are labelled straight away, and the move list shows every class, not just four.
- **Time per move:** the move list shows how long each move took, from `[%emt]` or from
  the `[%clk]` clock comments together with the TimeControl header. Games without clock
  data show no times; nothing is estimated.
- **Engine lines no longer jump:** the engine panel keeps a fixed slot for every line,
  and each line stays on one row, so the panel no longer grows and shrinks as you play.
- At the default 420px panel width, the Lines control no longer overflows the engine
  panel header.

### Look

- New logo: a line crown on a deep violet tile, rendered at every icon size.
- New fonts: Inter for text, Space Grotesk for headings and JetBrains Mono for moves and
  numbers, all bundled so they work offline.

## 0.2.0: Chessfuly (2026-12-30)

The app is now **Chessfuly**. This release brings a new interface, a games library, a
rebuilt position editor and new engine arrows, sounds, move badges and appearance settings.

### Rebrand

- Renamed Chessfull to **Chessfuly** throughout: window title, app metadata and executable
  name, app identifier (`com.savigawd.chessfuly`), in-app text and docs. The only places
  the old name remains are the code paths that migrate old data.
- New logo from Savigawd's "Neon Chess King Emblem". The artwork's fake transparency
  checkerboard was removed and the emblem cut out onto true transparency; every Windows
  icon size, the favicon, the splash screen and the in-app logo were regenerated from it.
- **Data carries over automatically:** on first start, settings and tabs saved under the
  old name are copied (`chessfull.*` → `chessfuly.*` in local storage), and the old AppData
  folders (databases, engine settings, logs) are copied to the new location. Databases
  ending in `.chessfull.db` still open.

### Interface redesign

- A new layout replaces the toolbar and bottom panel:
  - **Rail**: a labelled rail on the left (Analyze, Library, Games, Engines; Settings at
    the bottom).
  - **Analyze workspace**: the board column, plus an **inspector** on the right holding
    the engine, the evaluation graph, and tabs for Moves, Review, Explorer, Game and Notes.
    The chosen tab is remembered.
  - **Transport row** below the board: position tools on the left, move navigation with
    the current move in the centre, view tools on the right.
- New visual system, "night studio", taken from the logo:
  - ink-navy surfaces with violet-tinted hairlines and tight radii;
  - violet for interaction, and the emblem's electric blue only for live engine state (a
    line across the engine panel, the engine name, the eval-bar midline);
  - no decorative gradients.
- Light, dark and **system** themes; violet, blue, teal or amber accent; an option to turn
  off interface motion.
- Settings rebuilt as three columns: section navigation, the settings, and a **live
  preview board** you can play moves on. Every change shows immediately and is saved.

### Games library (new)

- 34 landmark games, 1851–2021, featuring Carlsen, Kasparov, Fischer, Tal, Karpov,
  Capablanca, Anand, Nakamura, Polgár and Morphy, among others.
- Seven collections: World Championship, Legendary Attacks, Brilliant Sacrifices, Endgame
  Masterclasses, Positional Masterpieces, Historic Games, Modern Grandmaster Games.
- Search, player chips, opening filter (opening detected from the moves) and sort.
- A game panel with a scrubbable board, sourced description, event, site, date, opening,
  length and a link to the source. **Open in analysis** opens the game in a new tab.
- Every score comes from the Lichess masters database or Wikipedia and was replayed and
  checked; see `docs/LIBRARY.md`. Nothing was invented.

### Position editor (rebuilt)

- Left-click places the selected piece; **right-click places the same piece in the
  opposite colour**. Clicking a square that already holds that piece removes it.
- Drag pieces to move them, drag them off the board to delete them, and drag from the
  palette to place them.
- Eraser, flip, undo, starting position, clear and random Chess960.
- The browser context menu is suppressed on the board.
- Keyboard: K Q R B N P (Shift for black), X eraser, F flip, Ctrl+Z undo.
- **Validation and FEN:**
  - Live checks, with plain messages for:
    - missing or extra kings;
    - pawns on the first or last rank;
    - the side not to move being in check;
    - more than 8 pawns or 16 pieces;
    - more promoted pieces than missing pawns allow.
  - Notes for check, checkmate, stalemate and insufficient material.
  - Castling rights offered only when the king and rook are on their squares.
  - The en passant square is chosen from the legal options only.
  - The FEN round-trips both ways.
  - 14 unit tests.

### Engine arrows

- Arrows are drawn as a single outline per arrow, with heads that keep their proportions
  and scale with the board.
- Knight moves are drawn as an L.
- The best move is green by default; alternatives have distinct colours (blue, amber,
  purple, pink).
- The engine lines carry a matching colour bar, so each arrow is easy to tie to its line.
- **Overlapping arrows:** duplicates are merged, several arrows ending on one square are
  shortened so the heads don't stack, and arrows in opposite directions are offset to the
  side.
- Settings: show or hide, number of arrows (1–5), best and alternative colours, thickness,
  opacity.

### Sounds

- New move, capture, check, castle, promotion, game-end and error sounds.
- They are synthesised in the app (modal synthesis of a wooden piece on a board), not
  recorded or copied.
- Three sound sets (Wood, Felt, Crisp), a volume control and test buttons.
- Slight per-move pitch variation, so repeated moves don't sound identical.
- 11 unit tests check the sounds are finite, bounded, deterministic and percussive.

### Move classification

- Nine categories: Exceptional, Best, Excellent, Good, Book, Forced, Inaccuracy, Mistake,
  Blunder. Each has its own hexagonal badge, colour and tooltip.
- The badges appear in the move list, on the board, in the review summary and on the
  evaluation graph.
- The classifier works on win probability, not raw centipawns. It accounts for:
  - forced moves and opening theory;
  - sacrifices and only-moves (Exceptional);
  - material along the engine line;
  - forced mates;
  - **new:** slower mates (now Excellent, with an explanation);
  - **new:** missed chances to punish the opponent's error.
- Setting to hide all classifications. 3 new unit tests (19 review tests in total).

### Appearance settings

- **Board themes:** 12, half of them textured (walnut, maple, marble, slate, parchment,
  linen; textures are generated, so they stay sharp at any size), plus a custom theme
  with two colour pickers.
- **Pieces:** piece-set picker with sample pieces.
- **Coordinates:** on the squares, around the board, or off.
- **Legal-move indicators:** dots, rings or squares.
- **Last move:** highlight on or off, in any colour.
- **Animation speed.**
- **Evaluation bar:** show or hide, classic or slim, score on or off.

### Bug fixes

- **Release builds:** the production front-end build failed. Vite 8 dropped its bundled
  esbuild, but the config still asked for `minify: "esbuild"`, so release builds stopped
  at the database import worker. Development mode was unaffected because it doesn't
  minify. The build now uses Vite's built-in minifier.
- **Stockfish in release builds:** with `--no-bundle`, the release executable only found
  Stockfish through a path on the build machine. Release output now places the engine
  and licences next to the executable.
- **Settings section menu:** the highlight didn't follow scrolling. It stuck on the first
  section because the observer only reported sections whose visibility had just changed.
- **Outside coordinates:** coordinates drawn outside the board overlapped the evaluation
  bar; the board now leaves a gutter for them.
- **Black pieces in the dark theme:** they were nearly invisible in the position-editor
  palette and the piece-set picker; both now use light trays.
- **Mates:** a mate in more moves was labelled Best even when a much faster mate existed.
- **Old settings:** settings saved by earlier versions (show-coordinates flag, old theme
  and piece-set names, out-of-range sizes) are converted safely instead of being dropped.
- **Startup:** fixed a Rust borrow error (E0373) in the app's start-up code.

### Developer notes

- 104 unit tests across 7 files (`npx vitest run`), plus the Rust tests (`cargo test`).
- New: `src/library.ts`, `src/data/library.json`, `src/ui/LibraryView.tsx`,
  `src/ui/boardStyle.ts`, `src/ui/arrows.ts`, `src/chess/setup.ts`, `src/migrate.ts`,
  `src-tauri/src/migrate.rs`.
- `src/styles/app.css` was rewritten for the new layout.
- `npm run installer` builds the Windows installer, `Chessfuly_<version>_x64-setup.exe`
  (NSIS, 75.7 MB). It installs per user without an admin prompt, and the engine,
  Stockfish's source and all licences are included. Test-installed silently (10 s),
  launched, found and started the bundled engine (1.05 s), then uninstalled cleanly while
  keeping user data.
- `npm run release` builds just the executable, with the engine and licences next to it.
- The installer is not code-signed, so Windows SmartScreen will warn on first run.
