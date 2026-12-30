## Allocating an ID


Never take "highest on my board + 1" by hand: two worktrees or sessions that do
not share a `TICKETS.md` both get the same number. Run the allocator from the
repo root; it prints the number and reserves it before you write the line:

```sh
sh "$PRACTICE/scripts/next-id.sh" A       # --peek A: look without reserving
```

`$PRACTICE` is the `practice/` beside the installed skills — resolve it exactly as
`practice/task-loop.md` resolves `taskwork.sh` (Windows: `next-id.ps1 A`,
`-Peek`). It takes 1 + the max of the local board and its archive (done and
archived tickets count — closing never frees a number), both files on every local and remote-tracking ref, and a
counter in the clone's common git dir shared by every worktree, under a lock.
Cross-machine is best-effort: it sees only refs you have fetched, so `git fetch`
first on a shared branch. Sub-parts (`B2a`, `B2b`, …) are the next unused letter
under the parent, by hand — only for genuinely separate pieces.

**Collision rule:** if two teammates ever land the same number, the later commit
renames its ticket to a fresh number and leaves ` (was B7)` on the line. Never
renumber the earlier one. In a merge, "earlier" is the receiving branch: its IDs
never move; the incoming side's do.

**The board ships with the work.** `TICKETS.md` (and `TICKETS-archive.md`) is
committed in the same commit as the change it describes and pushed with it —
never held back, never gitignored. A board that stays local is a board the next
clone allocates against blind.

**Arm the merge guard — once per clone, when this skill arms.** Git hooks and
merge drivers live in `.git/`, not in the repo, so a `git pull` does not bring
them; run this the first time you touch the board in a clone (idempotent —
re-running only refreshes it, so run it every session that arms):

```sh
sh "$PRACTICE/scripts/renumber-tickets.sh" --install
```

It copies the script into the clone's common git dir and wires a `tickets` merge
driver for `TICKETS.md` and `TICKETS-archive.md` (two branches that both appended
merge as the union, not a conflict; two edits of one ticket stay a conflict) plus
`post-merge` and `pre-commit` hooks. From then on a plain `git pull` or `git merge`
that makes a merge and brings in an ID the receiving branch already has ends
correct with no manual step: the incoming ticket takes the next free number (archive included) with
` (was F2)`, its sub-parts move with it, references are rewritten only in files
the incoming side changed, and the change lands **in the merge commit**, its
`map:` lines appended to the message and to `.git/skillator/renumber.log`. If
`core.hooksPath` points outside the clone it installs the driver only and says so
— never write into a shared hooks dir. One pull does need a step: a fast-forward onto
a merge that a clone without the guard made and pushed. That merge is published, so
the hook does not rewrite it: it prints a `WARNING` with the duplicate IDs and the
command that repairs them (`renumber-tickets.sh --merged <merge>`, then a commit).
Run it, then push. `git pull --rebase` and cherry-pick are
not covered; `merge-smith` runs the same script itself. On a diverged branch a
bare `git pull` stops before merging unless `pull.rebase` is set, so pull with
`--no-rebase` (or `git config pull.rebase false`) for the guard to run.

A teammate who never runs a skill has no driver and no hooks: their pull either
conflicts on the board or merges both `F2` lines silently. `check-tickets.sh`
below is what catches it, and `renumber-tickets.sh` (inside the merge, before its
commit) is the fix.

**Detect it at merge time.** Git merges the append-only board by keeping both
sides of an `A43` conflict — the obvious resolution and the wrong one. **After
any merge, rebase, or cherry-pick that touched `TICKETS.md`, and before
committing one:** `sh "$PRACTICE/scripts/check-tickets.sh" TICKETS.md` — name
the board to check another; bare, it checks the current git repo's top-level `TICKETS.md` (`./TICKETS.md` outside git). It fails on
duplicate IDs and committed conflict markers and prints the offending lines. A
clean board is a precondition for allocating, not a nicety.
