## Rules

- **Base branch is sacred.** Only ever a merge *source*; never checked out for
  modification, never pushed to, never force-pushed. Phase 0's fast-forward to
  `origin/<base>` adds nothing of ours; the one exception is the
  approved local **swap-in** rename in Phase 5 — which preserves the old base as
  `<base>_old_before_<source>` and still touches nothing on the remote.
- **Completeness is verified in both directions, not assumed.** Before calling a merge
  done: every hunk each source intended is present, **and** every hunk the destination
  gained since the merge base is present. Each exception is named — path and hunk — in
  the merge log or the branch's prep document. Unexplained difference = lost change.
- **Direction is asked, not inferred.** `<source> INTO <destination>` is confirmed
  before the first merge (nobody to ask → Phase 0's branch), and the overall
  direction never decides an individual hunk.
- **Conflicts resolve per hunk.** Whole-file `--ours`/`--theirs` is for lockfiles and
  generated files only; anywhere else it is a change discarded with exit 0.
- **Everything on the integration branch**, everything in the merge log — the run is
  auditable and 100% revertible by deleting the branch. Progress is on disk *before*
  each merge (relay stage `~`), so a dead session resumes rather than restarts.
- **Route conflicts by class, not by vibe.** Opus classifies each hunk first;
  trivial→Sonnet, semantic→Fable proposes (+ second Fable review when unattended or
  sensitive) + approval + the main session applies, analysis→Sonnet, broken
  verification→Opus, unexplained reconcile `FAIL`→Fable diagnoses, Opus re-applies.
  Unsure = semantic.
- **Agents read and route; git merges.** Don't hand-edit conflict markers when a
  clean `git` resolution (regenerate lockfile, `--theirs`/`--ours` on a lockfile) is right.
- **Two run-time gates: verification and push/PR.** Both ask; push/PR needs an
  explicit yes. Never claim a push/PR/merge that wasn't approved.
- If `gh` is unavailable, do the whole merge with pure git and tell the user PR
  context/opening isn't available.
- A subagent that dies, returns null or times out is retried once, then stops the
  run rather than merging blind (conflict-routing.md §Null and timeout).
- **Kept in sync with `mergeprep-oracle`** — same source/destination vocabulary, same
  `git diff --binary -M ... | git apply --reverse --check` reconcile in both
  directions (one loop, `references/reconcile.sh`, sourced by both), same per-hunk
  granularity, same treatment of a non-zero exit as evidence. A change to any of
  those in either skill belongs in both.
