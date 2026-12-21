## Phase 3 — Merge by risk

Merge each branch onto the integration branch in order, **one source per merge
commit**: `git -c rerere.enabled=false merge --no-ff --no-commit <source>` — never
squash, octopus or fast-forward (Phase 4 needs `HEAD^1` = the branch before this
source), and no rerere replaying a resolution nobody decided this run. Its relay stage
goes `~` before the merge. Between the merge and its commit: **renumber the source's
colliding ticket IDs** (`renumber-tickets.sh`; destination IDs never move) and run the
**hazard check** — duplicate migration numbers, `check-tickets.sh`, a build — because
those break with no conflict at all (between-merges.md). Then commit, run Phase 4's
reconcile, mark the stage `x`, and commit the log before merging the next.

On a conflict, **classify each conflicted hunk, then route**. The classifier is Opus, reading the diff3 view
below (base visible); it logs a `class:` + `why:` row per hunk **before any
cheap-tier resolve** — a cheap model labelling its own work trivial is how a logic
conflict skips Fable. One file can hold a trivial and a semantic hunk: two routes.
The main session may fill the classifier or trivial-resolver seat itself when it
runs on that tier or above, logging `who: main session (<model>)`; the deep-tier
seats (propose, second review) are always separate agents — their value is that
they are not you.

- **Trivial / mechanical → auto-resolve (`model: "sonnet"`):** lockfiles
  (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `go.sum` →
  regenerate per git-procedure.md §Lockfiles, offline fallback included), import
  ordering, formatting/whitespace-only, append-only files (changelogs),
  both-sides-added non-overlapping code, generated files.
- **Semantic / logic → escalate (`model: "fable"` proposes, user approves,
  the main session applies):** the
  same function/body edited both sides, signature/API changes, one side deleted
  what the other modified, config/schema/migration conflicts, any overlapping logic.
  The agent explains **both sides + a proposed resolution + why**; the user
  approves or adjusts before it's applied.
- **Unsure → treat as semantic.** Escalation is the safe default.

**Second review.** A **separate Fable agent** reviews the proposal for every semantic
hunk of an **unattended** run (nobody else checks an `assumed:`), and for **any hunk
in migrations, schema, auth or payments** on every run. Disagreement → the hunk takes
`destination`, its row is marked `flagged:`, the report lists it. Hunks of one file
run **in sequence**, different files **in parallel** (conflict-routing.md).

**Resolve per hunk, not per file.** A conflicted file is rarely wholly one side's;
`--ours`/`--theirs` on a whole file is the single most common way a real change
disappears with exit 0. Open the conflict with all three versions visible and decide
each hunk on its own:

```
git checkout --conflict=diff3 -- <path>   # shows base|ours|theirs, not just two sides
git checkout --ours   -- <path>   # ONLY legitimate for lockfiles and generated files
```

`diff3` markers matter: two-way markers show you what the sides *say* and hide what
they *started from*, so "both changed this line" and "one side changed it, the other
inherited it" look identical. With the base section visible, most hunks resolve
themselves.

For each conflicted hunk, decide and log one of:

| Take | When |
|---|---|
| `source` | The hunk is the feature. The destination's version is the old world. |
| `destination` | Base moved ahead here and the source is stale — its version predates base's change. |
| `both` | Non-overlapping additions in the same region: keep both, order deliberately. |
| `rewrite` | Neither side is right once combined — Fable proposes, user approves, the main session applies, and the log carries the proposed text. |

**Ask the direction on any hunk where the two sides genuinely disagree about
behaviour** — do not resolve it from the merge's overall direction. Merging a feature
into base does *not* mean the feature wins every hunk: a hunk where base fixed a bug
the source still carries must go to `destination`, or the merge reintroduces the bug.
Present both versions, say which way you'd go and why, and let the user pick.

Where every conflicted hunk of a file goes one way, let git write it rather than
editing markers — `git merge-file` over the index stages (1 = merge base, 2 =
destination, 3 = source) sends only the *conflicting* hunks to that side and keeps both
sides' clean hunks. `git diff | git apply --3way` cannot do this: a conflicted path
`does not exist in index`. Commands: git-procedure.md §Taking a side.

Record each resolution in the merge log — **one row per hunk**, not per file
(file · hunk/lines · class: trivial/semantic · why · take:
source/destination/both/rewrite · who classified / who decided · `assumed:`/`flagged:`). Phase 4's reconcile checks hunks; a log written at file granularity
cannot explain the failures it will find. If a merge goes sideways, `git merge --abort`, note it, and re-plan that step —
never leave the tree half-merged.
