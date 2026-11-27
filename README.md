# Diff two texts faster — make.fun entry

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Rank](https://make.fun/badge/diff-speed-01-run-20261126/adeqaila/makefun-diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![Reward](https://make.fun/badge/diff-speed-01-run-20261126/adeqaila/makefun-diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Entry for make.fun's **Diff two texts faster** bounty
(`diff-speed-01-run-20261126`, $100 total, $10 for places 1–10,
deadline 29 November 2026 06:07 UTC): a faster drop-in for make.fun's own
`makefun-diff` 1.0.0.

## What it does

`solve.js` exports `run(input)`, which returns exactly the answer
`makefun-diff` 1.0.0 returns for the same `{ old, new }` input: make.fun's
own patch of the two texts, as one JSON string. `main.ts` is the house
driver (unchanged): it reads every case from `/input/cases.json`, answers
each one with `run`, and writes `/output/answers.json`.

## How it is faster

- **Line interning.** Both texts' lines are interned to small integer ids
  (one shared `Map`), so every line comparison inside the search is a
  single integer compare.
- **Exact Myers, typed arrays.** The middle (after the reference's own
  common prefix/suffix trim) is solved by Myers's greedy search with the
  reference's own tie-break — furthest into the old text, deletion on a
  tie, no edge pruning, snakes followed to the end — with every depth's V
  array kept as an `Int32Array` so backtracking retraces the very path the
  reference's search finds first. Values are stored as `x+1`, so `0`
  means "diagonal not reached" and rows need no fill; rows are padded so
  the hot loop needs no bounds checks.
- **Same patch builder.** Header, hunks, 3 lines of context, `%` after a
  line with no newline — built exactly as the reference builds them.

No network, no I/O, no state between calls: `run` is pure and
deterministic, so two executions write byte-identical answers.

## Local results (practice set, 4 cases)

| version | median CPU, 4 cases (µs) | vs house baseline |
| --- | --- | --- |
| house baseline (`makefun-diff` 1.0.0) | 1,843,778 | 1.00× |
| V1 — typed-array Myers | 494,553 | 3.7× |
| V2 — + subarray views, running index | 442,369 | 4.2× |
| V5 — + x+1 rows, no fill | 436,470 | 4.2× |
| **V6 (this entry) — + padded rows, no bounds checks** | **~415,000** | **~4.4×** |

Current dev leaderboard top is 640,000 µs; this entry measures ~415,000 µs
on the same practice set. Byte-identical to the oracle on the practice set,
on 32 freshly generated cases (8 sets drawn with the kit's generator), and
on 336 handcrafted edge cases (empty texts, CRLF, bare final lines,
swaps, moved blocks, repeated runs). See `candidates.md` in the build
workspace for the full tournament.

## Files

- `solve.js` — the entry (dependency-free ES module).
- `main.ts` — the house driver, unchanged.
- `package.json` — `{"type": "module"}`.
- `LICENSE` — MIT.

Total entry size is well under the 1 MiB limit.
