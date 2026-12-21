## Phase 0 — Orient & confirm

**External or fork PR?** Run [malicious-pr-gate.md](malicious-pr-gate.md) before checkout:
workflow, lifecycle-script, and lockfile-only risk. Log `held` or `clear`, then continue.

Establish, then confirm back before touching anything:
- **Branches** in scope and the **base/target** (main, develop, a release branch).
- **Mode:** `consolidate` (many → one integration branch) · `into-base` (one
  feature → base) · `reconcile` (branches that edited the same code differently —
  conflicts are the main event, prefer best-version selection over union).
  Detect from the request; if ambiguous, ask once.
- **Direction — always stated, never inferred.** Write it back as one line and get a
  yes before anything else: `merging <source> INTO <destination>`. Branch names lie
  (`develop` merged into a feature is a legitimate and completely different
  operation), and the two directions produce different trees, different conflict
  winners, and different blast radii. If the user's phrasing is reversible at all
  ("merge dev and my branch"), ask — this is the one question that is never worth
  guessing.
- **Pre-flight — run [references/git-procedure.md](references/git-procedure.md)
  §Phase 0 and stop on any `STOP:` line.** It requires a clean tree (empty
  `git status --porcelain`; never auto-stash — a dirty tree aborts `git merge` and
  corrupts every reconcile), and fast-forwards local `<base>` to `origin/<base>`:
  **`fetch --all` moves `origin/<base>`, not the local ref** the integration branch is
  cut from. When `<base>` is checked out, `git fetch origin <base>:<base>` refuses with
  exit 128 — that is not divergence; the procedure uses `git merge --ff-only` there.
  Only `<base>` not being an ancestor of `origin/<base>` is divergence: stop and ask.
  It also lists `.gitattributes` merge drivers (`union`/`ours` duplicate or drop lines
  silently) and LFS paths — log each.
- Confirm the branches exist and their base. Note anything already merged (skip it) or
  wildly stale.
- **Resuming?** A `MERGE_HEAD`, or an open `merge` run in `relay-morpheus.sh list`,
  means a session died mid-run: [references/between-merges.md](references/between-merges.md)
  §Resume comes first, before the clean-tree check.

Never start merging on an unconfirmed branch list or base.

**No user to confirm?** A subagent, a batch run, or a "just go ahead" brief — that
is not the direction and it is not push approval.

1. **Direction first.** If the request does not say which branch goes INTO which
   ("merge X and Y", "merge the A work and the B work"), stop before the first
   merge — no `git merge` even on a throwaway branch — and report the two
   directions that exist (`X INTO Y` / `Y INTO X`) and what each would change.
   One side already being on `main` is not a direction. The
   direction is never an `assumed:` call: both answers look sensible, they give
   different trees, and "go ahead" answers neither.
2. **Direction stated → continue locally** rather than blocking. Everything happens
   on a throwaway integration branch, so mark every other unanswered call
   `assumed:` in the merge log — semantic conflicts applied as proposed,
   verification run, Phase 5 ending at **hand off locally** — and list those
   assumptions in the report.
3. **Push, PR and swap-in need a real yes** — deleting an integration branch costs
   nothing, an unapproved push costs everyone.

> If a branch is stale or carries unrelated/no-op churn, run **`mergeprep-oracle`**
> on it first — it preps the branch **in place** (onto current base, unintended paths
> dropped) and commits a prep document to it, so this merge integrates nothing old or
> untouched. Read that document (`docs/merges/prep-<branch>-*.md`) before merging: it
> names every path deliberately dropped and every reviewer edit.
