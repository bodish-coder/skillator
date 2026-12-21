## Phase 4 — Verify (ask at run time)

**Reconcile on every merge commit, in both directions, before the next merge.** Tests
prove the merge *works*; this proves it is *complete*. It is per hunk — a `--name-only`
diff lists a path base or another branch also moved either way, absolving a hunk that
vanished inside it. And it is per merge — checked at the end of a `consolidate` run, a
later branch legitimately editing what an earlier one added reads as a loss.
[references/reconcile.sh](references/reconcile.sh) enumerates every path with
`--raw -M` (renames under both paths, deletions, submodules compared by commit) and
checks each; nothing is sampled:

```
. <this skill>/references/reconcile.sh      # defines: reconcile FROM TO
PRE=$(git rev-parse HEAD^1)                 # integration branch before this source
# 1. the source arrived — every hunk it changed:
reconcile "$(git merge-base "$PRE" <source>)" <source>
# 2. the destination is undisturbed — every hunk it gained since <source> first forked:
reconcile "$(git merge-base "$PRE" "$(git rev-list --first-parent <source> --not "$PRE" | tail -n 1)")" "$PRE"
```

Direction 2 follows the source's first parents to its *original* fork point: after a
`mergeprep-oracle` prep, `merge-base <base> <source>` is the base tip, the diff is
empty, and a base hunk the prep reverted passes unchecked. Because direction 2 also
covers every earlier source, a later merge that drops one is caught at that merge.

Log each `FAIL` line and the count line. A `FAIL` is legitimate **only** when a
merge-log row names that path *and that hunk* — direction 1: resolved toward the
destination, or `take: renumbered` (the logged ticket-ID map); direction 2: `take:
source`; either: `take: regenerated` lockfile, or `take: both` (a union keeps both
sides, so neither side's patch reverse-applies verbatim — confirm by eye that both
sides' lines are in the file, and say so in the row); and always, this run's own
merge log (`docs/merges/merge-*.md` gains rows on every merge, so direction 2 FAILs
it by construction — skip it, never "fix" it) — or a
prep-document row shows it deliberately dropped or resolved toward the branch.
Anything else is a change that silently vanished: **Fable diagnoses** what dropped it,
**Opus re-applies** it and re-runs the reconcile, before going further. `git status`, a name-only diff and a green suite all report success here.

Then detect the project's build/test command. **Ask whether to run verification**
(default **yes** if a test command is detected — a conflict-free merge is not a
correct one). If yes, run it (Sonnet agent or main session). A **failure is
Opus's**, not the runner's: a broken test after a merge is a real defect in the
merged code, and Opus fixes it. Escalate back to Fable only when the fix means
re-deciding a semantic resolution rather than repairing one — re-run, and update
the log.
Gate "done" on green.
