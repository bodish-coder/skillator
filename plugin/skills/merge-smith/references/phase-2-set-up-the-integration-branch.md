## Phase 2 — Set up the integration branch

Create a throwaway branch from the base — `integration/<YYYY-MM-DD>-<slug>`, with
`-2`, `-3` when a re-run already used the name (git-procedure.md §Phase 2; never reuse
an existing one) — and open a **merge log** file (`docs/merges/merge-<date>-<slug>.md`,
committed on the integration branch after every step, never only in a scratchpad):
record base, the cut commit, branches, order, and (as you go) every conflict + how it
was resolved.
The log makes the whole run auditable and revertible (drop the branch = zero harm).
Register the order with `relay-morpheus` — one stage per source — so a dead session
resumes at the right step (between-merges.md §Progress on disk).
