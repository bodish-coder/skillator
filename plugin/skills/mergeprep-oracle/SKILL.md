---
name: mergeprep-oracle
description: >-
  Use when the user wants to "prep a branch for merge", "clean up a branch
  before merging", "make sure only the real changes get merged", "strip
  stale/old parts", or is about to run merge-smith and wants the branch
  normalized first. Everything happens ON THE BRANCH ITSELF — never a side
  branch, never a history rewrite, never a force-push, never the base. NOT for
  the actual merge (use merge-smith) or for non-git tasks.
---

# mergeprep-oracle — the branch carries only its real changes, and says so

**The aim, in one sentence:** a developer has finished a feature; that feature —
and nothing else — arrives in the destination branch, and the destination branch
is not disturbed on the way in. Two failure modes, equally bad: the branch drags
in old or unrelated content (this skill's job), and the merge quietly reverts
work the destination did while the branch was away (verified in Phase 3, and
again by `merge-smith`).

**Vocabulary, shared with `merge-smith`:** `<branch>` is the **source** (the
feature), `<base>` is the **destination** (main/develop). The two skills use the
same words, the same `apply --reverse --check` reconcile, and the same rule that
a non-zero exit is evidence, not an obstacle.

The problem this fixes: a branch that's behind base, or carries stale file
versions, whitespace churn, reverted-to-zero edits, or files it never meant to
touch — so merging it drags in "old or untouched parts". This skill brings the
branch **onto the current base**, removes what it didn't mean to change, and
commits a **prep document** to the branch so the next person (or `merge-smith`)
inherits every decision.

**Safety rails:** the branch is only ever **appended to** — no rebase, no history
rewrite, no force-push, base untouched. A `<branch>-preprep-<date>` tag is cut before
anything changes; `git reset --hard <tag>` undoes the entire run.

## Phase 0 — Orient

Establish and confirm: the **branch** to prep and its **base** (main/develop).

```
git status --porcelain             # any output: stop - never auto-stash
# fast-forward the LOCAL base ref: merge-smith's references/git-procedure.md §Phase 0,
# step 2 (`git fetch origin <base>:<base>` exits 128 when <base> is checked out)
git checkout <branch>
git tag <branch>-preprep-<date>    # the undo button; cut it before touching anything
```

A plain fetch updates `origin/<base>` only — **the local `<base>` ref does not
move**, which is why the step above fast-forwards it. Working off a stale local `<base>` silently defeats this entire skill: the
result carries old content while every later check reports "clean". Only `<base>` not
being an ancestor of `origin/<base>` is divergence — stop and ask which is the real base.
Note how far behind the branch is (`git rev-list --left-right --count <base>...<branch>`).

If the branch is already pushed, say so now: this prep adds commits that will need a
(normal, non-force) push, and anyone else on the branch will pull them.

## Phase 1 — Inventory the branch's true changes

Compute the branch's diff against the **merge base**, per file:
`git diff --stat <base>...<branch>` and the full diff. Classify every changed path
(a cheap-tier analysis agent — Sonnet on Claude Code, matching `merge-smith`'s
Phase 1; the equivalent row in the
`PLATFORMS.md` (beside the installed skills or at the repo root) elsewhere, or just the main session where no delegation
exists — can summarize the branch's *intent* from its commits/PR body and flag
off-purpose files, cheap and it's the whole judgment):

- **INTENDED** — substantive changes that match the branch's apparent purpose. Keep.
- **NO-OP** — whitespace/formatting-only, files touched but byte-identical to base,
  hunks reverted to base within the branch, EOL churn. **Auto-drop** (report them).
- **SUSPICIOUS / maybe-unintended** — substantive but off-purpose: unrelated files,
  debug/commented-out leftovers, committed secrets (`.env`), large generated/vendored
  blobs, lockfile churn with no matching dependency change. **Escalate to the user**
  (include or exclude, one line each) before deciding.

Present the inventory (INTENDED / NO-OP / SUSPICIOUS) and get the suspicious calls.

**No user to make them?** A subagent, a batch run, or a "just go ahead" brief is
not a reviewer's call. Then **keep every SUSPICIOUS path**, recorded as
`decision: keep (assumed — nobody to decide)` owned by `auto`: excluding a path
unattended deletes work on a guess, while keeping it leaves it visible to
`merge-smith` and to review. The exception is a committed secret (`.env`, a key) —
exclude it and say so, since nobody intends that one. Auto-drop NO-OPs as usual,
prep the branch, write the document, and don't push it.

**Two different intents are in play and must never be blended:**
- **Developer intent** — what the branch's commits/PR say it set out to do. It is the
  default, and it owns *content*.
- **Reviewer intent** — the calls made during this prep (drop this file, strip that
  debug block, exclude the committed `.env`). It owns *inclusion*, not content.

Draft the **prep document** — `docs/merges/prep-<branch>-<date>.md`, in the repo, since
it gets committed to the branch — and record every path as one row, before changing
anything:

```
| path        | class      | decision                   | decided by | why                   |
|-------------|------------|----------------------------|------------|-----------------------|
| src/auth.ts | INTENDED   | keep                       | developer  | matches branch intent |
| .env        | SUSPICIOUS | exclude                    | reviewer   | committed secret      |
| src/api.ts  | SUSPICIOUS | keep, debug block stripped | reviewer   | leftover console.log  |
| README.md   | NO-OP      | drop                       | auto       | whitespace only       |
```

`decided by: developer` means kept as written, no judgment applied. `reviewer` means a
call this prep made that the developer never saw. Auto-dropped NO-OPs are logged too —
silent drops are how "but I *did* change that file" happens at review.

The document also carries: base and pre-prep tag, the merge conflicts resolved in
Phase 2 and how, the Phase-3 verification result, and what a reader should revert if
they disagree. It is the handoff — `merge-smith` and the next human both read it.

## Phase 2 — Prep the branch in place

Up to four appended commits, in this order, on `<branch>` itself. Any of them may be
empty and is then simply skipped.

```
git checkout <branch>

# 1. onto current base — a merge, not a rebase: no history rewrite, no force-push
git merge <base>
#   Conflicts here are real: base and the branch collide. Resolve them as merges, log
#   each one in the prep doc, and never `git checkout --ours`/`--theirs` a whole file
#   to make the conflict go away — that is how base's newer work disappears with exit 0.

# 2. remove what the branch never meant to carry (NO-OPs + reviewer exclusions).
#    EVERY dropped path goes through ONE pipe — modified, added, deleted, renamed, binary:
git diff --binary -M <base>...<pre-prep tag> -- <path> | git apply --reverse
#   renames: pass BOTH pathspecs -- <old> <new>, or the rename degrades to a bare
#   add or delete and one side's content is lost.
#   CHECK THE EXIT CODE EVERY TIME. Non-zero means the branch's change to that path is
#   no longer present verbatim (the step-1 merge moved it) — escalate; never route
#   around it with `git rm` or `git checkout <base> -- <path>`, both of which also
#   destroy whatever base did to that file, exit 0, and leave no trace.
git commit -m "mergeprep-oracle: drop unintended and no-op paths"

# 3. reviewer content edits (stripped debug blocks, etc.), ONLY if any
git commit -m "mergeprep-oracle: reviewer decisions"

# 4. the handoff document
git add docs/merges/prep-<branch>-<date>.md
git commit -m "mergeprep-oracle: handoff document for <branch>"
```

**Why each piece is its own commit, and all of them sit on top of untouched developer
history.** `git log` still shows exactly what the developer wrote. Everything this prep
decided sits above it, named, and each piece is independently `git revert`-able. If the
developer disagrees with an exclusion, they revert one commit; they don't have to argue
it out or unpick a squash. That is the deconfliction, and it is why this runs in place
rather than on a side branch: the decisions live in the branch's own history, where the
person who owns the code will actually see them.

**Apply the diff, not the file — for every path class, with no shortcuts.**
`git checkout <base> -- <path>` copies base's *whole file*, discarding anything the
branch legitimately changed in it. `git rm <path>` is the same bug wearing a different
hat: if base fixed that file, `git rm` deletes the fix, exits 0, and leaves no trace in
any diff or log. The `apply --reverse` pipe refuses (exit 1) and surfaces the collision,
which is the point. `--binary` matters too — without it `git diff` emits
`Binary files … differ`, an unappliable stub.

Three-dot (`<base>...<pre-prep tag>`) against the **pre-prep tag** is deliberate: it is
merge-base→branch-as-it-was, exactly what the branch did before this prep started.
Two-dot, or three-dot against the post-merge tip, would smuggle in reversals of base's
own progress.

**Never `git add -A` in this phase.** A conflicted merge or apply leaves unmerged index
entries (which make `git commit` refuse — a useful accident); `git add -A` stages the
conflict markers and commits them. Check exit codes per path, and `git diff --check`
before each commit.

Because the branch now sits on current base, untouched files carry base's latest version
(no old parts), and dropped no-op/unintended paths no longer appear in its diff.

## Phase 3 — Verify the diff is exactly the intended set

`git diff --stat <base> <branch>` — confirm it equals the INTENDED (+approved) set and
nothing else, plus the prep document itself.

**If `TICKETS.md` is in the diff, check it before anything else:**

```
sh practice/scripts/check-tickets.sh
```

The board is append-only so git can merge it, which means both branches append at the
same point, conflict there, and get resolved by keeping both sides — the obvious move
and the wrong one, because two branches may have allocated the same ID. A duplicate
`A43` is not a merge artefact you can live with: an ID is permanent and referenced from
commits and chat, so one meaning two things is unrecoverable by convention alone. The
check fails on duplicates and on committed conflict markers. Fix per `tickets-zordon`'s
collision rule — the **later** line takes a fresh number and keeps ` (was A43)`; the
earlier one is never renumbered — then re-run it.

Then **reconcile against the pre-prep tag.** A name-only tip-vs-tip diff is *not*
enough: it works at path granularity, so on any file base also moved it lists the path
either way, and the doc row "base moved ahead" truthfully explains the file while
absolving a hunk that vanished inside it. Check per hunk instead — if the intended
change is present, removing it succeeds:

```
git checkout <branch>        # clean tree: a dirty or untracked file corrupts apply --check
. <merge-smith skill>/references/reconcile.sh    # the loop merge-smith uses: reconcile FROM TO
MB=$(git merge-base <base> <pre-prep tag>)
reconcile "$MB" <pre-prep tag>     # every path the branch changed, nothing sampled
# for each DROPPED path — must print nothing:
git diff --stat <base> <branch> -- <dropped paths>
```

`reconcile` enumerates with `--raw -M` (renames under both paths, deletions,
submodules compared by commit) and prints `FAIL <status> <path>` where a hunk is
missing or altered — legitimate only if a prep-doc row names
*that path and that hunk* (a dropped path, an exclusion, or a merge conflict resolved
the other way);
anything else is a change that vanished. Stop and find it. Comparing the branch to its
own intended list is circular; this is the only check that can actually fail.

**Then reconcile the other way — the destination must be undisturbed.** The check
above proves the feature survived; it says nothing about what the step-1 merge did
to base's own work. Same pipe, other side:

```
reconcile "$MB" <base>             # every path BASE changed since the merge base
```

No `FAIL` means every hunk the destination gained while the branch was away is still
present verbatim. A `FAIL` is legitimate **only** where a prep-doc row names that
path and that hunk as a merge conflict resolved toward the branch — a deliberate,
recorded overwrite. Anything else is the branch reverting the destination's work,
which is the failure this skill exists to prevent and which no test suite, no
`git status`, and no name-only diff will ever show you.

Record the verification result in the prep document (amend commit 4, or add a fifth).
Then **ask** whether to run the project's build/tests on the prepped branch (default yes
if a test command exists) — since it now sits on current base, this is where you'd catch
integration breakage early.

## Phase 4 — Hand off

Relay: the branch name (unchanged), the pre-prep tag, the kept-vs-dropped counts, the
verified diff, and the **path of the committed prep document**. If a reviewer-decisions
commit exists, say so explicitly and list what it changed — the developer hasn't seen
those edits and gets the last word on their own code; if they object, they revert that
commit. Then **ask at run time**: hand off locally (the user / `merge-smith` targets the
branch), or — only on an explicit yes — push it (normal push, never force). `merge-smith`
can now integrate a branch that carries only its real changes and documents why.

### Evidence-based PR body (when opening or updating the PR)

Re-expressed from antfu-create-pr (MIT, pattern only). If the user wants a PR opened or the
description refreshed, draft markdown that a reviewer can verify without the transcript:

1. **Summary** — one paragraph: what changed and why (ticket ID if any).
2. **Evidence** — commands run and outcomes (`npm test`, `verify-shifu`, screenshots).
3. **Before / after** — attach or link before-and-after screenshots for UI-visible work;
   for CLI-only work, paste short before/after log excerpts or file snippets.
4. **Scope** — link the prep document path; list dropped paths from the prep table.
5. **Risk** — merge-smith direction line (`merging <source> INTO <destination>`) and any
   `malicious-pr-gate` or reconcile notes.

Use `gh pr create` / `gh pr edit --body-file` when `gh` is available; otherwise hand the
markdown to the user. Do not claim checks you did not run.

## Rules

- **In place, append-only.** No side branch, no rebase, no history rewrite, no
  force-push, base untouched. The pre-prep tag makes the whole run reversible with
  `git reset --hard <tag>`.
- **The prep document is the deliverable and it is committed to the branch.** A decision
  that lives only in a chat transcript is a decision nobody downstream has.
- **Merge base in, don't rebase onto it.** This is what guarantees "no old/untouched
  parts" while leaving the developer's commits byte-identical.
- **Route the judgment:** NO-OP → auto-drop (reported), SUSPICIOUS → user decides,
  INTENDED → keep. Unsure = suspicious (escalate), never silently include.
- **Developer intent owns content; reviewer intent owns inclusion.** A reviewer may
  exclude a path freely, but changing what the code *says* is an edit — it goes in the
  separate reviewer commit, named in the handoff, never folded in with anything else.
- **Every path gets a logged decision and an owner** (developer / reviewer / auto).
  A change nobody is recorded as having decided is a change nobody can defend at review.
- **One pipe for every dropped path class.** Modified, added, deleted, renamed, binary —
  all go through `git diff --binary -M <base>...<pre-prep tag> -- <path> | git apply
  --reverse`. Whole-file `checkout` and `git rm` both destroy base's newer edits with
  exit 0 and no trace.
- **A non-zero `git apply` is data, not an obstacle.** It means base and the branch
  genuinely collide on that path. Escalate it; never reach for a command that succeeds.
- **The destination is not disturbed.** Every hunk base gained since the merge base
  must still be present in the prepped branch. The only exception is a conflict the
  prep document names, path *and* hunk, as resolved toward the branch. "The feature
  arrived" is half the goal; "and nothing of base left" is the other half.
- **Reconcile per hunk, not per path,** via `git apply --reverse --check` against the
  pre-prep tag. Name-only diffs cannot see a hunk lost inside a file base also touched —
  which is where losses actually hide.
- **"Current base" is the local ref, and `git fetch` does not move it.** Fast-forward
  `<base>` explicitly or the whole skill quietly operates on stale content.
- Pairs with `merge-smith`: prep first, then merge the clean branch. The two are kept
  in sync deliberately — same source/destination vocabulary, same `git diff --binary
  -M ... | git apply --reverse --check` reconcile run in both directions (one loop,
  merge-smith's `references/reconcile.sh`, sourced by both), same
  per-hunk granularity, same treatment of a non-zero exit as evidence. A change to
  one of those in either skill belongs in both.
