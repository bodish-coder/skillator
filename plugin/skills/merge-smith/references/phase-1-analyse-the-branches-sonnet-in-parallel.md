## Phase 1 — Analyse the branches (Sonnet, in parallel)

One analysis subagent per branch (`model: "sonnet"`), each returns structured:

```
BRANCH:     <name>  (ahead <n> / behind <n> vs base)
INTENT:     <what it does — from commits, diff, and the PR body if gh has one>
TOUCHES:    <key files / areas>
RISK:       <low|med|high> + why (migrations, shared core, deletions, deps)
```

Then build two things from the results (main session, cheap):
- **Overlap matrix** — which branches touch the same files (the conflict predictor).
- **RISK cross-check** — Sonnet's rating is a claim. A branch rated below high that
  overlaps another in the matrix, or whose `git diff --name-only <base>...<branch>`
  hits migrations, schema, auth, payments or lockfiles, is bumped to **high**; log it.
- **Recommended merge order** — least-overlapping / lowest-risk first, dependencies
  respected, so early merges don't compound conflicts. In `reconcile` mode, order
  by which branch is the intended base of truth.

Present the analysis + predicted conflicts + proposed order. This *is* the "analyse
the branches" deliverable — a light confirm here is cheap; a wrong order is not.
