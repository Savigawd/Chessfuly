# How Chessfuly reviews a game

The review is deterministic: given the same engine output, it always produces the same
labels. Every threshold below is a named constant in `src/review/classify.ts`, and unit
tests in `tests/review.test.ts` cover the rules.

## 1. Engine pass

- A separate Stockfish 19 process (`stockfish:review`) searches every position of the
  main line with **two lines (MultiPV 2)**. Interactive analysis is paused so the two
  don't compete for cores. The process exits when the review ends.
- Positions are searched **from the last move backwards**, so the hash table filled by
  later positions helps the earlier ones.
- Each level is a depth target plus a node budget per position, and the search stops at
  whichever comes first:

  | Level | Depth | Node budget |
  | --- | --- | --- |
  | Fast | 14 | 1.5 M |
  | Standard | 18 | 8 M |
  | Thorough | 22 | 25 M |

  The node budget is necessary. Without it, decided positions can take minutes to reach
  the depth. For example, depth 18 with two lines needed 196 M nodes in a −15 position
  of the Opera Game. Each move records the depth actually reached.
- If interactive analysis already searched a position at least as deep, with two
  unbounded lines, that result is reused.

## 2. Winning chances

A centipawn score `cp` (side to move) becomes a win percentage:

    win% = 50 + 50 · (2 / (1 + e^(−0.00368208 · cp)) − 1)

A forced mate counts as 100% for the side delivering it and 0% for the side being mated.

The **cost of a move** is the drop in the mover's win percentage between the best line and
the line actually played. When the played move appears among the two lines of the same
search, its score from that search is used, which keeps the comparison at a single depth.
Otherwise the next position's evaluation is used, from the mover's point of view. A move
equal to the engine's first choice costs 0 by definition, because any difference is search
noise.

Working in win percentage, not centipawns, means that dropping two pawns at +9 barely
matters, while the same loss from an equal position is a real error.

## 3. Labels

Rules are applied in this order:

| Label | Rule |
| --- | --- |
| **Forced** | Only one legal move. |
| **Book** | The move belongs to the unbroken run of positions, from the start, that appear in the opening data set. |
| **Exceptional** | The engine's first choice, plus all of: the second line is at least **10%** worse (an only move); the mover keeps at least 30%; it is not a recapture on the square where a piece was just taken; it is not a reply to check with three or fewer legal moves; and it either gives up material (the mover is at least 2 points down at the first quiet point of the best line, or the moved piece is left capturable) or it is a quiet move (no capture, no check) whose second line is at least **15%** worse. |
| **Best** | The engine's first choice, or a cost of at most **0.5%**. |
| **Excellent** | Cost ≤ **2%** |
| **Good** | Cost ≤ **5%** |
| **Inaccuracy** | Cost ≤ **10%** |
| **Mistake** | Cost ≤ **20%** |
| **Blunder** | Cost > **20%** |

Two adjustments follow the table:

- **Slower mate**: a move that would be labelled *Best* but mates more than **2** moves
  (`SLOW_MATE_MARGIN`) more slowly than the engine's fastest mate becomes *Excellent*. The
  explanation reads "Still forces mate, but in X instead of Y."
- **Missed chance to punish**: if the opponent's previous move cost at least the
  *Inaccuracy* threshold and this move costs more than the *Good* threshold (and is not
  *Book* or *Forced*), the move is marked `missed`. Its explanation names the opponent's
  move that went unpunished.

Each label has its own badge, colour and tooltip (`CLASS_META` in `src/ui/ClassIcon.tsx`):
shown in the move list, on the board next to the moved piece, in the review summary and on
the evaluation graph. **Settings → Game review → Move classifications** hides them all.

### Uncertainty

- **Borderline**: the cost is within **1.5%** of a category boundary. The explanation says
  so, because a deeper search could move the label.
- **Confidence**: *high* when the reached depth is at least 18 (or a forced mate is on
  the board) and the label is not borderline; *medium* at depth 12 or more; *low*
  otherwise, or whenever the engine reported only a bound instead of an exact score.

## 4. Accuracy and centipawn loss

- **Move accuracy** = 103.1668 · e^(−0.04354 · cost) − 3.1669, clamped to 0–100 (an
  exponential fit commonly used for this purpose).
- **Side accuracy** = the average of the arithmetic mean and the harmonic mean of that side's
  move accuracies, with forced moves excluded. The harmonic mean makes a few serious
  errors count more than a plain average would.
- **Average centipawn loss (ACPL)**: the centipawn drop per move, with scores clamped to
  ±1000 and mates counted as ±1000. Forced moves are excluded.

## 5. Explanations

Explanations are built only from the engine lines and the board. Nothing is generated
from free text.

- **Mate allowed**: the opponent's best line is a forced mate. The line is shown.
- **Material lost**: the material balance along the opponent's best line, measured at the
  first quiet point (once the capture sequence ends), drops by 2 points or more. The most
  valuable piece lost is named.
- **Fork**: the opponent's best reply lands on a square from which it attacks two or more
  pieces that are worth more than it, are undefended, or are the king.
- **Insufficiently protected piece**: the opponent's best reply captures a piece of 3 or
  more points that was undefended, or attacked by something cheaper.
- **Missed mate / material**: the best line forced mate, or won 2 or more points of material.
- **Critical moments**: up to five moves with a cost of at least 10%, ranked by cost.
  Moves that turned the game (for example from 40% or more down to under 30%) get extra
  weight.

## 6. Practice ("Retry")

Inaccuracies, mistakes and blunders can be replayed from the position before the move.
Engine lines, arrows and the evaluation bar are hidden while you practise. A try counts as
found when it costs at most **5%** compared with the best line. This is checked with a
fresh search a little shallower than the review, using the same node budget. Failed tries
are removed from the game.

## 7. Opening identification

Opening names come from the public-domain lichess-org/chess-openings data set (CC0),
which is built into `src/data/openings.json` by `scripts/build-openings.ts`. Positions are
matched by placement, side to move, castling rights and a legal en passant square, so
transpositions are recognised. The data has 3,865 named positions and 4,117 further
positions that lie on named lines.

## 8. Online games

Reviews are for completed games, study and preparation. Chessfuly does not connect to live
games and has no feature for assisting with games in progress.
