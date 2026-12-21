# Malicious-PR gate (Phase 0)

Re-expressed from antfu-review (MIT, pattern only). Run **before** `git checkout` of an external PR branch or before merging a fork contribution.

## Goal

Catch workflow tampering, install-script abuse, and lockfile-only supply-chain edits while the tree is still untouched.

## Pre-checkout review

With `gh` and a PR number:

```text
gh pr view <N> --json files,author,headRefName,baseRefName,isCrossRepository
gh pr diff <N> --name-only
```

Without `gh`, read the PR file list from the hosting UI or `git fetch origin pull/<N>/head:pr-<N>` and `git diff --name-only origin/<base>...pr-<N>` **without checking out** the PR branch on your daily branch.

## Stop and escalate (Phase 0 hold)

Hold the merge until a maintainer reviews, when **any** path matches:

| Pattern | Why |
|---|---|
| `.github/workflows/**` added or modified | CI privilege and secret access |
| `**/package.json` scripts `postinstall`, `preinstall`, `prepare` changed | Lifecycle script execution on install |
| Lockfile-only PR (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `poetry.lock`, `Cargo.lock`) with no matching manifest change in the same PR | Dependency substitution |
| New binary blobs or minified bundles without a stated build repro | Opaque payload risk |
| `.gitattributes` merge-driver or LFS rule changes | Silent merge behavior (also in git-procedure §Phase 0) |

Record the hold in the merge log: `malicious-pr-gate: held — <paths>`.

## Cross-repository PRs

When `isCrossRepository` is true or the author is outside the org, apply the table even for small diffs. Trusted maintainers may still merge after explicit review; the gate is detect, not block forever.

## Clean pass

When no row matches, log `malicious-pr-gate: clear` and continue [phase-0-orient-confirm.md](phase-0-orient-confirm.md) (direction, pre-flight).