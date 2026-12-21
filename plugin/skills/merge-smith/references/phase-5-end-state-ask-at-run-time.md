## Phase 5 — End state (ask at run time)

Relay a summary: what merged, conflicts resolved (trivial vs escalated counts),
**reconcile result — both directions: every source hunk present, every destination
hunk present, each exception named in the log**,
verification result, integration branch name, merge-log path. Then **ask**:
- **Hand off locally** — leave the integration branch + log; the user pushes/PRs.
- **Swap-in (local only)** — rename the base aside and promote the merge into its
  name, so the working branch name keeps meaning what it meant:
  ```
  git branch -m <base> <base>_old_before_<source>   # e.g. dev -> dev_old_before_ksk_aewag2
  git branch -m <integration> <base>                # merged result becomes dev
  git branch --unset-upstream <base>_old_before_<source>
  git branch -u origin/<base> <base>
  ```
  Those last two lines are not optional: `git branch -m` carries `branch.<name>.*`
  config with the rename, so without them the **archive** tracks `origin/<base>` (and
  under `push.default=upstream` a habitual `git push` from it pushes the pre-merge state
  over origin's base) while the promoted branch tracks nothing. Note also that the
  promoted `<base>` has now diverged from `origin/<base>` — the next `pull` will merge
  origin's base back into the merged result, which is expected but worth saying out loud.
  Name the archived base `<base>_old_before_<source>`, not a bare `<base>_old`:
  months later the only question anyone asks of that branch is *"old before what?"*
  Strip any `-merge-ready`/`-prep` suffix from `<source>` first (older preps made such
  branches; current `mergeprep-oracle` preps in place, so usually there is nothing to strip).
  If the name is
  already taken, append `_2`, `_3` — never overwrite an existing archive.
  End state: sources unchanged (`f1` is still `f1`), `dev` = merged result,
  `dev_old_before_ksk_aewag2` = previous base. Only after verification is green, and
  only if `<base>` isn't checked out in **another worktree** (renaming the branch you
  are on is fine — HEAD follows it; a second worktree silently ends up on the archive):
  run the `git worktree list --porcelain` check in git-procedure.md §Phase 5 and stop
  on any output.
  **Local refs only.** Never rename on the remote: that means deleting and
  re-pushing a branch, which breaks open PRs, branch protection, CI, and every
  other clone. To publish afterwards, push the renamed branch under a *new* remote
  name and PR it, or merge `<base>_old_before_<source>..<base>` normally — both need
  the explicit yes below.
- The integration branch is never deleted by this skill: after a hand-off it is the
  user's to delete once the PR merges; a swap-in makes it `<base>`; a failed run keeps
  it as the audit trail (between-merges.md §The integration branch afterwards).
- **Push + open a draft PR** — only on an explicit yes: push the integration branch
  and open a **draft** PR via `gh` (never merge it; never touch base; never
  force-push).

Pushing, opening a PR, or merging a PR are never done without that explicit approval.

---
