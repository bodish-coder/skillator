grade: bounded · critical no · design - · build build=composer-2.5 · verify build=composer-2.5 · ceremony lean · ui tron · mode single (ruled) · usage unobservable

# F271 — Tickets group: both options + combined

GOAL: Tickets grouping shows by state and by priority as peer choices; add both (nested) mode; g cycles state → priority → both.

CHOSEN: Replace boolean `byPriority` with a three-way `groupMode: 'state' | 'priority' | 'both'`. UI: two (or three) peer buttons always visible; hotkey `g` cycles. `both` = outer P1…P5/Unranked, each open priority expands into state subgroups (or tickets nested under state headers inside the priority). Mock: `docs/plans/mock-dashboard-group-by-state-priority.html` option B.

DESIGN:
- `View.byPriority?: boolean` → keep for compat OR replace with `groupMode`. Prefer `groupMode` on View; map atom from boolean false→state, true→priority, add `'both'`.
- Atom: change `ticketsByPriority` boolean to `ticketsGroupMode` string, or store `'state'|'priority'|'both'` in one atom. Migration: old true → priority, false → state.
- `buildModel`: when `groupMode === 'both'`, build priority outer groups; within each open priority (and unranked), emit state subgroup headers + tickets. Deferred/done/cancelled still as today under priority mode (state groups for > x -).
- Pane: replace single flip button with peer buttons:
  - `key:group-state` label `by state` (primary when active)
  - `key:group-priority` label `by priority`
  - `key:group-both` label `both`
  - hotkey `g` on one of them or a cycle helper cycles modes
- `viewIsDefault`: groupMode === 'state' (and other filters default)
- Keys chrome: `g by state|priority|both` reflecting next or current — show current cycle target as next mode.

CONSTRAINTS:
- Labels exact: `by state`, `by priority`, `both`
- Cycle order: state → priority → both → state
- Nesting in both: outer priority (P1…P5, Unranked), then state titles for open boxes under that priority; deferred/done/cancelled keep existing priority-mode placement
- Pane only (standalone ops has no byPriority today — leave unless easy parity)
- Update pane + model tests; no F237/F243 Testers work

## Decisions
- Ruling: mode single (ruled) - user said file and build; one coupled tickets surface - cost if wrong: slower parallel.
- Ruling: groupMode three-way not boolean+flag - clearer atom, one cycle - cost if wrong: more test churn.
- Ruling: both nests priority→state not state→priority - matches mock B and priority-first ranking already in model - cost if wrong: reverse if owner prefers.

TASKS:

### Task 1 — Implement + tests (build=build)
Files:
- Modify: `plugin/mods/ops-board/hooks/lib/ticketsmodel.ts`
- Modify: `plugin/mods/ops-board/hooks/pane.tsx`
- Modify: `plugin/mods/ops-board/tests/model.test.ts`
- Modify: `plugin/mods/ops-board/tests/pane.test.tsx`
- Create optional: keep mock at `docs/plans/mock-dashboard-group-by-state-priority.html`

Steps:
1. RED: tests for three peer buttons, g cycle, both nesting shape.
2. Implement groupMode + both nesting + UI.
3. GREEN: model + pane tests; claude plugin test for pane/model.

VERIFICATION:
```
cd plugin/mods/ops-board && claude plugin test .
```
Expect F271-named tests pass; model.test groupMode both asserts nested keys.
