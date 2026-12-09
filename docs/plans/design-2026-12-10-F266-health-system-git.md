grade: bounded · critical no · design - · build cheap=gpt-5.4-mini-low · verify build=claude-opus-5-5-high · ceremony lean · ui tron · mode single (asked) · usage unobservable

# F266 — Dashboard Health: SYSTEM | GIT columns

GOAL: Under the Dashboard HEALTH heading, show SYSTEM (machine + usage) and GIT as peer columns when wide; keep today's vertical stack when narrow.

CHOSEN: Keep one HEALTH title (full width). Split the Health *body* into two half-width columns at `cols >= DASHBOARD_WIDE` (72): left SYSTEM (existing Health panel lines without retitling the outer panel to drop HEALTH), right GIT (existing `gitBadgeRows`). Below Health, Workflows | Messages stay as today. Narrow (`cols < 72`): unchanged F261 stack — Health lines then Git under them via `placeGit`.

DESIGN:
- Entry: `overviewBody` in `plugin/mods/ops-board/ops/draw.ts` (standalone) and the matching Dashboard overview path in `plugin/mods/ops-board/hooks/pane.tsx` if it composes Health+Git the same way.
- Wide Health body:
  - Row 0 unchanged: `HEALTH` title (heading style, tab link).
  - Optional hold/watchdog amber line still spans or sits above the split (Ruling: keep full-width so it is never clipped beside GIT).
  - Then pair rows: left cell = SYSTEM content (RAM|Disk, 5h|7d, and any reason line that today sits in Health `lines`); right cell = GIT core (+ extra when room).
  - Label the left column once: a dim or heading-weight `SYSTEM` only if needed for the owner's "parallel to system" reading — Ruling below.
  - GIT keeps its own `GIT` label as today (`gitBadgeRows` core[0]).
- Narrow: `placeGit` after Health as today; both count badges stay in short panes (F261 tests).
- Versions stay on the Health *tab*, not Dashboard (F220/F226) — out of scope to move.
- Hit targets: `git-open` local/incoming and `git-seen` remain clickable; hits must stay inside their column and the frame.

CONSTRAINTS:
- `DASHBOARD_WIDE === 72` stays the wide threshold.
- Do not fetch/pull/push from the Dashboard Git read (F261).
- Both Git count badges must remain in a short 40-col pane (F261).
- No line may exceed `cols` at 40/60/80/100/120 (tui-tron matrix; ops uses 40 as known split width).
- Workflows | Messages pairing below Health unchanged.
- ASCII/plain frames in tests: match `/HEALTH/`, SYSTEM body (RAM or Machine facts), `/GIT/`, both count badges when data present.

TASKS:

### Task 1 — Wide SYSTEM|GIT under HEALTH · build=cheap
Files:
- `plugin/mods/ops-board/ops/draw.ts` (`overviewBody`, `placeGit` / helpers as needed)
- `plugin/mods/ops-board/hooks/pane.tsx` (only if it duplicates the Dashboard Health+Git compose; keep parity)
- `plugin/mods/ops-board/ops/tests/tuitron-viewports.test.mts` (add F266 wide-column assertions; keep F261 short-pane)
- `plugin/mods/ops-board/tests/explorer.test.tsx` and/or `ops/tests/versions.test.mts` if they assert Health+Git vertical order

Steps:
1. RED: add a test at cols>=72 that the Dashboard body has HEALTH, then on one visual row-band SYSTEM/machine facts left and GIT right (not GIT only after the full Health block). Fail on current code.
2. Implement wide split; narrow path keeps `placeGit` stack.
3. GREEN: new test + existing F261 short-pane and Git badge width tests.
4. Run: `node --test plugin/mods/ops-board/ops/tests/tuitron-viewports.test.mts` and the pane explorer F261 tests that touch Dashboard Health Git.

VERIFICATION:
```
node --test plugin/mods/ops-board/ops/tests/tuitron-viewports.test.mts
node --test plugin/mods/ops-board/ops/tests/versions.test.mts
```
Expected: exit 0. At cols 80/100/120 a frame shows HEALTH with Git content beside machine/usage rows (same vertical band), not only stacked under. At cols 40 stack + both badges. No line > cols.

## Decisions
- Ruling: mode single (asked) - one layout change, shared files - workflow cost wasted.
- Ruling: hold/watchdog line full-width above the SYSTEM|GIT split - must not compete with GIT for half width - cost if wrong: long hold text wraps into GIT.
- Ruling: show a left column label `SYSTEM` (same weight family as `GIT`, not another HEALTH) so the two peers read as named columns - cost if wrong: slightly taller Health body.
- Ruling: design seat — ticket names the layout - cost if wrong: missing edge case in short+wide mix.
- Ruling: cheap gpt-5.4-mini-low→composer-2.5 - dispatch usage limit - cost if wrong: layout prose drift.

## UI design (tui-tron)

Width matrix: **40, 60, 80, 100, 120** (ops known split includes 40). Capture mode for verify: **rendered** via `frame`/`screen` in `tuitron-viewports.test.mts` (pane suite where applicable).

Frames that must show:
| Width | Must show |
|---|---|
| 40 | HEALTH; Git stacked under system lines; both `[local]` and `[incoming]` badges; no overflow |
| 60 | Stack or split per `DASHBOARD_WIDE` (60 < 72 → stack); no overflow |
| 80+ | HEALTH title; SYSTEM column left; GIT column right in the same band; Workflows\|Messages below as today; no overflow |

Hierarchy: HEALTH (only panel title) → optional hold → SYSTEM \| GIT → gap → Workflows \| Messages.

No new colours; reuse HEADING for HEALTH/GIT labels, existing usage/machine colours, warning for notices.

Render proof = the F266 + F261 assertions in `tuitron-viewports.test.mts` (and pane explorer tests if pane path changes).
