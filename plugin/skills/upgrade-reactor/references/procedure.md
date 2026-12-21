# upgrade-reactor procedure (lean)

Re-expressed from antfu-upgrade-deps; full voice in `SKILL.md`.

## Survey → plan

1. `npx taze@latest major -r --json` → save JSON if you need a dry-run plan.
2. Run `upgrade-plan.mjs` on that JSON (or `tests/fixtures/sample-survey.json`)
   to get commit messages and per-major changelog stubs.
3. Execute commits in the plan order: non-major batch first, then one commit
   per major (migration + version bump together).

## Changelog research (each major)

| Step | Action |
|---|---|
| Locate | `CHANGELOG.md`, GitHub Releases, package README migration section |
| List | Every breaking change between `from` and `to` |
| Map | Ripgrep repo for symbols, config keys, CLI flags named in the changelog |
| Decide | Per item: affects us / does not affect us |
| Record | Short notes in `docs/upgrades/.../majors/<name>.md` when useful |

Treat `0.x` → `0.y` minor as major for planning and commits.

## Peer-range widening

taze does not bump `peerDependencies` by default.

| Signal | Action |
|---|---|
| Install peer warnings after a dep bump | Check which peer range blocks the new version |
| Published package | Widen to union of still-supported consumer ranges (`^18 \|\| ^19`) |
| Workspace-only | Same rule on the package that declares the peer |
| devDependency only | Usually no peer widen; upgrade the tool |

After widen: install, typecheck, test.

## Verify gate

Run the same scripts as CI (lint, typecheck, test, build). Fail closed. One
reverted package is better than a green suite with disabled rules.

## Commit rules

- Non-major bumps + lockfile churn → **one** `chore(deps): update dependencies`.
- Each major with migration → **one** `chore(deps): update <pkg> to v<major>`.
- Do not mix two majors in one commit.