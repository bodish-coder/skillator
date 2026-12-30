## Draining the board

Pending rows are not immortal, and a rising pending count is a symptom to
diagnose — not a backlog to admire. Run a drain **before any handover, release,
or mergeprep-oracle**, and whenever a single session has added more pending rows than
it closed. (Both are checkable on the spot; "has it grown since last time" is
not — no prior count is stored anywhere.) A drain **re-verifies the pending rows
against the tree, not against their own text**:

- Fix is already in the tree → `[x]`, citing where. Reading the fix is not
  verifying it: `[x]` still means what it means above — run the check. If you
  can only see the code, leave it pending and say the fix looks present.
- No change can be named for it (it was an observation) → `[-] — (not work: <why>)`.
- Same defect as another row → `[-] — (dup of <ID>)`.
- Still real → leave it, and make the line name the change.

Sweep `[>]` rows in the same pass — that is where stale rows collect, since a
deferred row is off the board until a condition arrives and nothing checks
whether it already has. For each, ask only "has the condition arrived?": yes →
`[ ]`, no → leave it, never going to → `[-]`.

A row that states its defect confidently is still wrong if a later commit fixed
it, so check the code, never the wording. Rows leave the board only through a
status flip — never by deletion; the archive below moves closed rows, it never
drops one.

Report the drain as a count: `pending 12 → 5 (3 already fixed, 3 not work, 1 dup)`.

In the same board review, list the aging tickets: `node <skills>/queue-jarvis/scripts/queue.mjs
aging` prints `AGING <ID> <Pn> <date> <days>d` for each open P3-P5 ticket whose first row date
is over 30 days old (F217). Read-only - show them to the owner; never bump one yourself.

### Archive what has stayed closed

A board that keeps every closed row grows until reading it costs more than the
work it tracks. **Archive every time this skill arms** — the first board read of
a session, before reporting the open set — and again at the end of a drain or
release. A step left to "the end of a drain" never runs; this board reached
110 KB that way.

```sh
sh "$PRACTICE/scripts/archive-tickets.sh" --dry-run   # list what would move
sh "$PRACTICE/scripts/archive-tickets.sh"             # move it
```

Moved anything → run `check-tickets.sh`, then commit `TICKETS.md` and
`TICKETS-archive.md` **together, in their own commit** (`tickets: archive N
closed`), and push them with the session's next push. One without the other is
a clone that loses tickets or reuses IDs. Moved nothing → say nothing.

`[x]` and `[-]` rows closed more than 14 days ago (`--days N`) move to
`TICKETS-archive.md` beside the board, under the same section heading. The
closing date is the commit that flipped the status, read from git — lines carry
no date. A parent stays until it and every sub-part are closed and old enough,
then they move together. The archive is committed with the board and never
edited by hand.

Sessions read only `TICKETS.md`. The allocator, `check-tickets.sh` and the
artifact board read both files, so an archived number is never reused and a
duplicate across the two still fails. For an old ID the board does not show,
`grep -n '<ID>' TICKETS-archive.md` before saying it does not exist.

### Sync what is in progress (`/sync-zordon`)

`[~]` collects rows that are really done, waiting on a test, stuck or parked,
because nothing flips them back; `[!]` and `[ ]` rows go stale the same way. On
`/sync-zordon` (or "sync tickets"), walk **every** `[!]`, `[ ]` and `[~]` row —
or only the IDs given as arguments — and propose the status it really has.
**Propose from evidence, never invent it.**

0. **Start from `ticket-meta reconcile [IDs]`** (F81, read-only - the ops
   board's `c` key runs the same rule). It prints `ID [now] -> [proposed]
   reason` per row with evidence, each proposal one move `ticket-meta flow`
   draws (F216): a `[!]` whose `(blocked: ..)` names tickets
   all `[x]` → `[ ]`; a run stage on it failed, or silent
   a day → `[!]`; landed → `[c]` from `[~]`, `[~]` from `[ ]` (a check still
   owed - a `(testing: ..)` note, a live check, a device - goes the same way:
   verify-shifu's OWNER verdict puts it in `[%]`); a `[ ]` with commits on main led by its ID
   (`F81:`, not `board:` ones) → `[~]`. Landed is the ticket's last run stage
   `x`, or with no stage a commit; a `[!]` still blocked on an open ticket is
   never owed. A row it keeps says "evidence unclear". It never proposes
   `[x]` or `[%]`, and skips a `[~]` row with a session tag. Its rows go in the table as
   they are; steps 1-2 add what it cannot see (`[>]`, `[?]`, a `[~]`
   the line shows done - that one is `[c]`, never `[x]`).
1. For each `[~]` row read its line and its notes (`Done = ..`, `Progress ..`,
   `Owed ..`, `blocked`, `waiting on`), then `git log --oneline -F --grep=<ID>`
   (keep only subjects naming the ID as a word — `F1` is not `F12`) and any
   practice/baselines file or run file (`.skillator/run-*.md`) the line cites.
2. Propose exactly one:

   | Proposal | Only when |
   |---|---|
   | `[c]` coded | built and landed, or the line's Done criterion is shown met by named evidence — a commit, a test result, an owner confirmation quoted on the line; cite it. verify-shifu rules on it next (a check still owed is its OWNER verdict). Never `[x]` or `[%]` from `[~]` - the flow draws neither. |
   | `[!]` blocked | it cannot proceed until something outside it lands — ` (blocked: <on what>)` |
   | `[>]` deferred | postponed by choice until a condition — ` (deferred: <until what>)`; `[~]` → `[>]` is drawn (owner ruling O2) |
   | `[?]` decision | it waits on a person's choice — name who decides |
   | stays `[~]` | still being worked: a session tag on the line (`(@cc-a4f1c9)` or `(@cc-k7q2:asha:run)`, any agent prefix, any shape — reason "worked by @cc-a4f1c9"), a commit naming it in the last 24 hours, or a run stage on it dispatched and not done |
   | stays `[~]`, "evidence unclear" | anything else. Unsure is not done. |

   A `[~]` row carrying a session tag is held by that session: it stays `[~]`
   ("worked by @cc-xxxx") and is **never** proposed for another status, whatever
   its notes or commits say — unless the user names that ID in the command's
   arguments or in the answer.

3. Show **one table** — `ID | now -> proposed | reason (the evidence, one line)`
   — then ask **once**: accept all / pick (which IDs) / none. No question tool
   on the host → print the choices as a numbered list and stop.
4. **Apply only the accepted rows, and only on the user's answer.** Headless
   (`claude -p`, a chained or relay stage), or the question comes back
   unanswered → propose only, apply nothing, and say `applied: none (headless)`.
   - `[c]` → `ticket-meta coded <ID>` (from `[~]`).
   - `[?]` → `ticket-meta decide <ID> @who`. With no `.skillator/team.md`
     (decide refuses) do **not** flip the box by hand: leave the row `[~]` and
     say in the report who decides and that `decide` needs a team file. Only if
     the user then asks for it: `ticket-meta team add @who "Name" <email>`
     (it creates the team file), then `decide`.
   - `[!]` → `ticket-meta block <ID> <on what>`.
   - `[!]` → `[ ]` → `ticket-meta unblock <ID>`; `[ ]` → `[~]` → `ticket-meta start <ID>`.
   - `[>]` → `ticket-meta defer <ID> <until what>` (from `[ ]` or `[~]`).
   - Never hand-edit a box ticket-meta has a subcommand for.
   - Stamp your session tag on every flipped row (**Who touched it**) - ticket-meta does it when it knows your session.
5. Read the board back — `grep -n '<ID>' TICKETS.md` for every applied ID —
   run `sh "$PRACTICE/scripts/check-tickets.sh"`, and report from that output: `in progress 14 -> 9
   (2 coded, 1 blocked, 1 deferred, 1 decision)`.

### Verify what is coded (`/verify-shifu`)

`[c]` says built and landed, nobody has checked it yet. On `/verify-shifu` (or "verify the coded
tickets"), re-check **every** `[c]` row or the explicit IDs given; an explicit ID
not in Coded `[c]` is reported unavailable (F216: `verify` rules on `[c]` only). A ticket in live testing `[^]` is a
person's check, not an agent's - it is never eligible. Check against evidence obtained **now**,
never against the line's own claim. The steps each verifier runs, and whether a
failed step stops the ticket, come from `node scripts/shifu.mjs sequence` - the
project's `.skillator/verify.md`, or the default (F228; format and steps in
`commands/verify-shifu.md`). Its result goes on the line as per-step evidence.

1. **One fresh agent per ticket**, no session history, its own prompt: the ID,
   the line verbatim, the repo root, the resolved sequence. A read-only agent type where the host has
   one; no subagents on the host → check each ticket yourself in turn, same
   rules. The prompt says:
   - Run the sequence's steps 0-6 that are on, in order (`record` is the main
     session's): read the line's Done criterion (`Done = ..`, the `(testing: ..)` note) and
     check every part of it: `git log --oneline -F --grep=<ID>` (subjects naming
     the ID as a word), the files and baselines it cites, the gates, and - with
     `tests` on - **run** the tests or checks it names. Evidence is what you saw this run, never a quote of the line.
   - **Read and run tests only** - never edit code, write or delete files in the
     repo, commit, or touch `TICKETS.md`. A check that would need an edit to run
     is not run: FAIL, "needs an edit to check".
   - Answer `STEPS:` with one `{step, result, evidence}` per step 0-6, then
     exactly `VERDICT: PASS|FAIL|OWNER` and `EVIDENCE: <one line>` (no
     parentheses, no `*`), and on FAIL also `WHY: <one line>` - why it failed,
     when you can tell. PASS only when every part is shown met. Anything
     failing, missing or not runnable is FAIL, the EVIDENCE line naming what failed.
     **OWNER** when any part needs the owner's own eyes - `testing: owner ..`, a
     live look, a picker or UI check, an account or credentials, a device - even
     if the rest passed.
   - **code-review step** (off in verify.md turns it off; on by default): `/code-review` on the
     ticket's commit range below; a `critical` or `high` finding fails it.
   - **code-vader step** (on in verify.md, or `/verify-shifu --deep [IDs]`; off by default): after
     the Done check, judge the ticket's code. The commits naming the ID as a
     word, `board:` commits left out, give the range `<oldest>^..<newest>`; run
     code-vader on it (`code-vader.sh collect --range <oldest>^..<newest>`,
     Windows `code-vader.ps1 collect -Range ..`) and its two lenses, charging
     the ticket only for lines its own commits wrote (`git show <sha>` each -
     the range can hold other tickets' commits), plus a design-principles lens: single
     responsibility, coupling and cohesion, naming, error handling at trust
     boundaries, tests that pin behaviour (not internals), `.sh`/`.ps1` twins in
     step. Same severities. PASS only when the Done line is met **and** no
     `critical` or `high` finding; else FAIL, EVIDENCE the top findings (at most
     three, worst first) as `<file:line> - <why>` joined by `; `, reworded
     without parentheses or `*` as ticket-meta needs, no separate WHY (each
     finding carries its own). OWNER still wins.
2. **Record each verdict** in the main session, with ticket-meta only - the
   owner's standing ruling, so no question first, headless included. PASS puts
   the ticket in Testing `[%]`, FAIL back in In progress `[~]`, OWNER in Testing `[%]`, each
   with a `[verified: PASS|FAIL|OWNER <date>]` tag. The current verdict replaces the
   earlier tag and note. It closes from testing `[%]` with `done|tested pass --no-live <reason>`,
   or from live testing `[^]` on the live tester's `tested pass`. The verdict calls:
   - The evidence opens with the per-step results, `steps pre-check PASS, done-list PASS, .. -`
     (the form `commands/verify-shifu.md` gives).
   - PASS → `ticket-meta verify <ID> pass <evidence>`:
     `[verified: PASS <date>]` and ` (verified PASS <date>: <evidence>)` on the line.
   - FAIL → `ticket-meta verify <ID> fail <what failed> - <why>` (` - <why>`
     only when the agent gave a WHY): ` (verified FAIL <date>: <what> - <why>)`.
   - OWNER → `ticket-meta verify <ID> owner <reason>` records the check the owner owes.
   - An agent that returns no verdict line is FAIL, "no verdict"; never PASS.
3. Read the board back - `grep -n '<ID>' TICKETS.md` per ticket - run
   `sh "$PRACTICE/scripts/check-tickets.sh"`, and report one table
   `ID | verdict | evidence` and the count by verdict: `1 testing (pass), 1 in progress (fail), 1 testing (owner)`.
