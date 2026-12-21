# F291 implement report — RUN-0057 stage 411

## Goal

Absorb obra/superpowers v7.0.2–v7.1.0 subagent-driven-development deltas into
`practice/` and `tasks-sentinels`, plus an UPSTREAM watch. No superpowers skill
install.

## Landed

| Delta | Where |
|---|---|
| Pre-flight conflict table | `practice/references/preflight.md`; `task-loop.md` setup §7 |
| Branch guard | `practice/references/branch-guard.md`; `task-loop.md` setup §8 |
| Cannot-verify resolution | `practice/references/cannot-verify.md`; `task-loop.md` §3 |
| Per-plan workspace marker | `taskwork.sh` / `taskwork.ps1` → `.taskwork/plan-path` |
| Full commit messages in review | `git log --format=medium` in review package |
| Review range guards | merge-base + non-empty range in taskwork review |
| Worktree local-commit check | `PRACTICE.md` §8 (after native worktree) |
| UPSTREAM watch | `practice/UPSTREAM.md` (manifest for `upstream-check`) |
| tasks-sentinels pointers | `SKILL.md` table rows |

## Source

- Spec: `docs/plans/skill-landscape-2026-12-17.md` Top 10 #4
- Upstream read at commit `522986dabe61efd8bee711a6ffe30df679cf6195` (v7.1.0 tree)

## Verification

- `sh plugin/practice/scripts/selftest.sh` → `ok` (taskwork.sh/ps1 parity on brief + review)
- `node --test plugin/practice/scripts/taskwork-review.test.mjs` → 14/14 pass (after allowing `plan-path` on injected-git-failure cases)

## Out of scope

- Full `sdd-workspace` script port (skillator already scopes `.taskwork/` per design directory)
- `.github/workflows` / F289 CI files untouched