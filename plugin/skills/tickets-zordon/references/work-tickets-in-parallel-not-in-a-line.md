## Work tickets in parallel, not in a line

**An `F` ticket is built by `skillator:build-jarvis`, never here.** Before any
edit for one — logged a minute ago, picked from the board, or named in a
headless "work these tickets" — invoke build-jarvis with its id and title. Its
grade line is that ticket's tiering, its phases are the dispatch. **Several
`F` tickets are ONE build-jarvis pass**, one task block per ticket — never one
build-jarvis per ticket. "One agent per ticket" below means, for an `F`, that
ticket's build seat is one dispatched agent inside that pass: it gets the pass's
grade and its own task block, and implements only that (no regrade, no verify of
its own, never build-jarvis loaded as an orchestrator). "It is only a few lines"
is the grade's call (a `—` design seat, a cheap build), not a reason to skip it.
`B` and `A` tickets stay on this page's dispatch below.

Flipping a ticket to `[~]` means **dispatch an agent for it**, one agent per
ticket, all in a single message so they run concurrently (for `F` tickets,
build-jarvis's Phase 2 does that dispatch). Never work a queue of tickets
serially in the main session — that is the linear development this skill exists
to break.

- Give each agent its ticket ID, the one-line title, and the repo context it
  needs; tell it to report back what it changed and whether it verified (an F
  build seat: which of its task's tests it ran - the verify seat is not its).
- **Name a model for every dispatch — never let it inherit the session's, and
  grade the tier per ticket, not once for the batch.** Same table as workflow
  mode's scout (below); a mechanical fix and the agent judging it warrant
  different tiers, and so do two tickets in the same message.
- Only the main session edits `TICKETS.md` — agents report, you flip statuses.
  Two agents writing the same file is how you lose tickets.
- Tickets touching the same files are the one exception: run those sequentially,
  or hand the whole cluster to one agent, and say so.
- Sub-parts (`B2a`, `B2b`) are the unit to parallelise when a ticket is big.
