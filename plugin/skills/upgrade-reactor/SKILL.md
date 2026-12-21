---
name: upgrade-reactor
description: >-
  Researched dependency upgrades — survey outdated packages, read each major's
  changelog, migrate code, one git commit per major, widen peer ranges where
  needed, verify checks, then open a PR. Use when bumping deps with taze or
  npm/pnpm/yarn outdated, chore/upgrade-deps work, or audit-sherlock flagged
  stale packages. NOT for supply-chain CVE response alone (audit-sherlock),
  performance tuning (tune-reactor), or vendoring third-party skills.
---

# upgrade-reactor — researched dependency upgrades

Landscape Top 10 #10 (`upgrade-scotty` in the plan; this skill is `upgrade-reactor`).
Acts on stale-deps findings: **research before bump**, **one commit per major
migration**, **widen peer ranges** when a bump satisfies peers consumers still
need.

**Bar:** after the PR, this project's consumers see no breaking change unless
the user approved a user-facing major.

## When to use

| Situation | Load |
|---|---|
| Full upgrade pass (majors + minors) | Pipeline below + [references/procedure.md](references/procedure.md) |
| Dry-run commit plan from a survey stub | `scripts/upgrade-plan.mjs` on a JSON fixture |
| MIT sources and re-express notes | [UPSTREAM.md](UPSTREAM.md) |
| Landscape rationale | `docs/plans/skill-landscape-2026-12-17.md` Top 10 #10 |

## Pipeline (run in order)

### 1. Prepare

Start from a clean tree on the updated default branch. Create a branch (e.g.
`chore/upgrade-deps`). Detect the package manager from the lockfile and
`packageManager`. Note root `package.json` check scripts (`lint`, `typecheck`,
`test`, `build`) and what CI runs.

### 2. Ignore list

Read `pnpm-workspace.yaml` (`updateConfig.ignoreDependencies`, `update.ignoreDeps`),
`taze.config.*`, and `.tazerc` `exclude`. Ignored names stay pinned, including
catalog entries.

### 3. Survey

Run `npx taze@latest major -r --json` (drop `-r` for a single package). Confirm
ignored names are absent. Split into **non-major** bumps and **major** bumps.
Treat `0.x` minor bumps (`0.3` → `0.4`) as major.

### 4. Research each major (changelog per major)

For every major bump, read the changelog from current → target: releases,
`CHANGELOG.md`, official migration guide. List each breaking change; search the
repo for affected APIs, options, and config. Mark each item **affects us**
(with paths) or **does not affect us** (with reason). Record notes under
`docs/upgrades/<branch>/majors/<pkg>.md` when the repo uses upgrade docs.

### 5. User-facing majors

A major is **user-facing** when consumers would notice: it sits in
`dependencies` / `peerDependencies` of a published package and types or
behavior pass through the public API; it raises `engines`; it drops CJS or a
platform; or migrating it changes this project's public API. **Ask** before
those. `devDependencies` and internal tooling are not user-facing — upgrade
without asking.

### 6. Write versions and install

`npx taze@latest major -r -w -x <skipped...>`, then install. taze leaves
`peerDependencies` alone by default — see peer widening in procedure.

### 7. Migrate

Apply code changes for every **affects us** item from step 4. Prefer the
official migration guide over guesses.

### 8. Peer-range widening

When a bumped dependency satisfies peers only after widening ranges in this
package (or workspace packages), widen `peerDependencies` to include the new
major without dropping the old range consumers still need (e.g. `^18.0.0 ||
^19.0.0`). Re-run install and checks.

### 9. Dedupe and verify

Dedupe per package manager, reinstall, then run every check from step 1. Fix
root causes; do not skip tests or loosen types to pass. Revert a single
dependency if its new version has an unfixable regression; document why.

### 10. Commits and PR

**One commit per major** that needed migration or dedicated bump, plus one
batch for non-majors:

| Shape | Message example |
|---|---|
| Non-major batch | `chore(deps): update dependencies` |
| Each major | `chore(deps): update vite to v8` |

Each major commit holds that version bump **and** its code migration together.
Open the PR with evidence (major table, skipped list, check output). Use
`skillator:mergeprep-oracle` / PR body conventions when available.

## Dry-run (fixture)

Plan commit order without touching the lockfile:

```text
node plugin/skills/upgrade-reactor/scripts/upgrade-plan.mjs plugin/skills/upgrade-reactor/tests/fixtures/sample-survey.json
node plugin/skills/upgrade-reactor/scripts/upgrade-plan.mjs --selftest
```

Windows:

```text
powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/upgrade-reactor/scripts/upgrade-plan.ps1 --selftest
```

## Related

- `skillator:audit-sherlock` — finds stale deps; upgrade-reactor fixes them
- `skillator:tune-reactor` — metric keep/revert loop (not dependency bumps)
- `UPSTREAM.md` — antfu-upgrade-deps (MIT, re-expressed)