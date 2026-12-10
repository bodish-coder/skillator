grade: bounded · critical no · design - · build build=composer-2.5 · verify build=composer-2.5 · ceremony lean · ui tron · mode single (ruled) · usage unobservable

# F270 — Dashboard: refresh git + force resume

GOAL: Dashboard Health surfaces clickable **Refresh git** and **Force resume** (F87 mute+release); pane and standalone stay in parity; Health tab force resume unchanged.

CHOSEN: Reuse `pollGitActivity` / `forceResume`. Pane: buttons on Dashboard git column + hold row. Standalone: pointer actions on the same labels. Add `{ kind: 'force-resume' }` PointerAction wired to existing `forceResume`.

DESIGN:
- Pane `hooks/pane.tsx` Dashboard `gitHealth`: add `Button key="git:refresh"` → `pollGitActivity($)` labeled `Refresh git`.
- Pane Dashboard hold lines: when a fullWidth/hold line is Watchdog hold (or always show an actions row under HEALTH title), add `Button key="dash:force"` → call the same forceResume path as Health (`register` press or inline). Prefer `key:force` reuse only on Health tab; Dashboard uses `dash:force` + register handler calling `forceResume($)`.
- Standalone `ops/state.ts`: `PointerAction` gains `{ kind: 'force-resume' }`; `point` → `forceResume(s)`.
- Standalone `ops/draw.ts` `gitBadgeRows`: add `[Refresh git]` with `action: { kind: 'git-refresh' }`. On hold full-width rows from Health panel text "Watchdog hold", append Force resume action — cleaner: after HEALTH title in overview / in `gitBadgeRows` extra, or mutate hold line in `healthSystemGitSplit` / when drawing hold text. Simplest: add a Dashboard actions row under HEALTH title in both surfaces: Force resume + (git already has Refresh).
- Dashboard hotkeys (standalone): on dashboard tab, `F`/`f` → `forceResume`; optional `g` for git refresh if free — Ruling: only pointer + existing explorer refresh path for git on dashboard; hotkey F for force on dashboard when not in insights/recent.
- Health tab buttons unchanged (`key:force`).

CONSTRAINTS:
- No new hold semantics; F87 mute-then-release only.
- No fetch/pull/push from Dashboard git refresh (pollGitActivity local read / existing poll behavior).
- Viewport tests must not overflow at 40/60/80.
- Twin pane + standalone.

## Decisions
- Ruling: mode single (ruled) - user said continue build without re-picking; cost if wrong: slower parallel, safer parity.
- Ruling: Dashboard always shows Force resume button (same as Health tab always shows it), not only when held - discoverability; cost if wrong: extra click target when idle.
- Ruling: Refresh git label exact `Refresh git`; Force resume label exact `Force resume`.

TASKS:

### Task 1 — Implement + tests (build=build)
Files:
- Modify: `plugin/mods/ops-board/hooks/pane.tsx`
- Modify: `plugin/mods/ops-board/hooks/register.tsx` (dash:force press → forceResume)
- Modify: `plugin/mods/ops-board/ops/state.ts` (PointerAction + point + dashboard F hotkey)
- Modify: `plugin/mods/ops-board/ops/draw.ts` (Refresh git + Force resume actions on Dashboard Health/Git)
- Modify/Create tests under `plugin/mods/ops-board/tests/` (pane dashboard buttons; standalone point/draw; band/force still pass)

Steps:
1. RED: failing tests that Dashboard pane has `git:refresh` and `dash:force` (or force on dashboard); standalone frame/point has git-refresh and force-resume.
2. Implement wiring.
3. GREEN: targeted tests + health force still works.

VERIFICATION:
```
cd plugin/mods/ops-board && npx vitest run tests/pane.test.tsx tests/band.test.tsx tests/health.test.tsx tests/tuitron-viewports.test.mts --reporter=dot
```
Plus any new F270 test file. Expect exit 0.
