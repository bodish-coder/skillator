---
name: relay-morpheus
description: >-
  Use when staged work may outlast the session —
  a multi-stage plan, fan-out, a sleeping laptop, a dropping link, a usage
  limit. Also on "marathon", "May the Force be with you",
  "Use the Force on F35 F36", "work the board", "keep going",
  "I'll be back", "I'm back", "ask me everything at the end", "resume the
  run". NOT for a session handoff (`handoff-cortana`), the board
  (`tickets-zordon`) or drawing a run ("Help me, Obi-Wan" — `holo-r2d2`).
---

# relay-morpheus — staged runs that outlive the session

A staged run has two records. The transcript, which dies with the session, and
the tree, which does not. Everything that matters has to be in the second one
**while the run is still going**, because there is no guarantee you reach the
end to write it down.

## Watchdog switch

Use `relay-morpheus.sh watchdog off` or `relay-morpheus.ps1 -Mode watchdog -Action off` to clear a hold and leave automatic holds disabled for this checkout. Switch back with `on`, and check with `status`. In the Claude Ops Board, use `/ops watchdog off`, `/ops watchdog on`, or `/ops watchdog status`. The setting persists across restarts and leaves quota checks enabled.

## The rule

```
WRITE THE STAGE DOWN BEFORE YOU DISPATCH IT, NOT AFTER IT COMES BACK
```

This is the one thing this skill exists for, and it is the one thing three
isolated baseline runs did not do (`practice/baselines/scenario-relay-morpheus.txt`).
All three executed a four-stage plan end to end and left no on-disk record of
progress until the very last write — one left none at all. A session ending
anywhere before that leaves a working tree full of unattributed diff and no way
to tell which stages produced it, which were finished, or what was still
running.

Reading a mid-run tree is **not** this skill's problem. The companion baseline
(`scenario-relay-morpheus-resume.txt`) shows a fresh session doing that correctly
unprompted, against pressure to trust stale checkboxes. Relay adds nothing
there and says nothing about it.

**Violating the letter of this is violating the spirit of it.** "I'll record it
when the stage returns" is the failure, not a variation on it — the stages that
need recording most are the ones that never return.

## Handing a run to another session

Every run gets a short number when it is created, and `init` prints the
sentence that resumes it:

```
hand this to any session:  continue RUN-0003
```

That sentence is the whole interface. A fresh session — another machine,
another host, a colleague — needs nothing else: **"continue RUN-0003"**. It has no
transcript, so the ledger is what it reads, and the ledger is on disk because
it was written before the work, not after.

```sh
relay-morpheus.sh list          # every run, what is open, and its resume sentence
relay-morpheus.sh resume 3      # everything a session that has never seen it needs
relay-morpheus.sh 3 status      # any command takes the id first
```

**One name, everywhere (F44).** A run is `RUN-0003`: its serial number,
zero-padded to four digits (more past 9999, never cut). That one name is the run
file (`run-0003-<slug>.md`), its `# RUN-0003` header, its branch and worktree,
its queue row and the resume sentence. `RUN-0003`, `RUN-3`, `run-3` and `3` all
resolve to the same run, because whoever types it next is working from memory
of a conversation rather than from a path - and a run named before F44
(`run-3-*.md`, `# RUN-3`) is found by every spelling too, and listed padded.
With one run open and no id given, that run is assumed; with two or more, the
script refuses rather than guessing.

**Run owners (F44).** A run can be given to a team member: `relay-morpheus.sh
[<id>] owner @asha` (`-Mode owner [-Id n] -Text @asha`) writes an `owner: @asha`
line in the run file's header, `owner -` clears it, and `init --owner @asha`
(`-RunOwner @asha`) sets it at the start. Handles come from tickets-zordon's
`.skillator/team.md` (`- @asha: asha@x.com`); a handle not in it is refused, and
with no team file any well-formed `@handle` is taken, with a note. `list`,
`resume`, `status` and `queue-run list` show the owner.

**Report a run as one table (F263).** `relay-morpheus.sh <id> report`
(`-Mode report`) prints a fixed-width table: stage, ticket, status, work done,
remaining work. Stages run one after another. A blocked stage does not stop a
later stage that does not wait on it. Its remaining work is `ask at the end`,
and those questions are asked once, after the table.

## The run file

`.skillator/run-<0000>-<slug>.md`, one per run, in the repo. Markdown because a human and any
host both have to read it with no tooling. Git-tracked by default; a repo that
objects can `.gitignore` it and lose only the shared view, not the resume.

```markdown
# RUN-0007 — notekeep v2
plan: docs/plans/PLAN-notekeep.md
started: 2026-09-22T09:14Z   updated: 2026-09-22T10:02Z
owner: @asha

## Stages
| # | stage | state | owner | heartbeat | landed |
|---|-------|-------|-------|-----------|--------|
| 41 | list --json     | x | build:sonnet | 2026-09-22T09:22Z | 3f1a2c9 |
| 42 | tags + --tag    | ~ | build:sonnet | 2026-09-22T10:02Z | - |
| 43 | export          |   | -            | -     | - |
| 44 | README          |   | -            | -     | - |

## In flight
### stage 42 — tags + --tag  (dispatched 09:51)
prompt: |
  Add a `tags` list to each note in notekeep/store.py and a `list --tag <t>`
  filter in notekeep/cli.py. Test both. Do not touch export or the README.
last seen: wrote store.py, tests not yet run.

## Rulings
- 09:38 — stage 41 emits `[]` not `null` for an empty store — the plan does not
  say, JSON consumers expect a list — costs a one-line change if wrong.
```

**States:** `` (pending) · `~` in flight · `x` landed · `!` failed · `?`
parked (chain only: every item waits on a decision) · `>` re-planned (`landed`
names the new stage).
**`landed`** is a commit sha or a path, never a claim. An empty `landed` on an
`x` row is a lie the next session will believe.
**One run, one worktree (F35).** In a git repo with a commit, `init` also
creates the run's own worktree, `<repo>/.skillator/worktrees/RUN-0007-<slug>`
(git-ignored, inside the repo so dispatched agents may work there), on
branch `run/RUN-0007-<slug>`, and writes both into the run file's header. Every
stage of the run works and commits **there** - say so in each dispatch prompt -
and each prompt on a board ticket opens with the claim (F238): `ticket-meta start <ID>`
first (another session's row: `takeover <ID> --from <code>`, it was handed over), then
`ticket-meta progress <ID> <commit - what is left>` after each commit; `board <ID> ~`
claims `[working:]` for the driver too -
never in the main checkout, whose index another run may be using. The run
file itself stays in the main checkout's `.skillator/`, whichever worktree
calls the script. `resume` names the worktree and recreates it from its branch
if it is gone. `init --here` (`-Here`) keeps the old one-checkout behaviour.
The run reaches main through its final stage: merge `run/RUN-<n>-<slug>` from
the main checkout, then `git worktree remove <worktree>` and
`git branch -d run/RUN-<n>-<slug>` - nothing removes them for you.
**Leases across runs (F36).** `chain dispatch` leases the stage's `files:` in
one registry per clone (`<git-common-dir>/skillator/leases`); a file another
run's live stage holds refuses the dispatch (`LEASED <path> RUN-m stage s`,
exit 2) and `chain next` shows the stage `IDLE ... leased`. Landing, failing
or re-planning releases; a lease silent past 20 min is taken, with a ruling.
Board edits from a run worktree go through `relay-morpheus.sh board <ID>
<mark>` (`-Mode board -Ticket -Mark`), which writes the main checkout's
`TICKETS.md` under its lock - only a move `ticket-meta flow` draws under a
box-only key (start, coded, unblock, hand cancel; F216) - block, defer and
status write or drop notes: `ticket-meta block|defer <ID> <why>` or
`ticket-meta status <ID> pending '<current row>'` ([>] -> [ ]) or
`ticket-meta status <ID> blocked|deferred '<current row>' <why>`.
A move drawn only under a key that writes notes or tags exits 1 naming that
`ticket-meta` command; an undrawn one names the boxes the flow allows.
**Only my tickets (F80).** A run takes only tickets that are unassigned or the
session person's own (tickets-zordon `ticket-meta pick`; no `team.md` = every
ticket, as before). A stage whose `tickets:` name one someone else owns is
`IDLE <n> owned <ID> <owner>` in `chain next` - listed as skipped with its
owner, never run - and its `chain dispatch` is refused (exit 2). An owner the command named (F212) is the exception: with `SKILLATOR_PICK_OWNERS=<@handle,...>` passed on that one `chain plan`, `chain next` or `chain dispatch` call (sh `SKILLATOR_PICK_OWNERS=@h sh relay-morpheus.sh chain next`; PowerShell `$env:SKILLATOR_PICK_OWNERS='@h'; <the chain call>; Remove-Item Env:SKILLATOR_PICK_OWNERS` on one command line - never set for the session, cleared when the run ends), that owner's stages start and the ticket keeps its owner: plan and dispatch leave it out of their claim; a handle not on the team is skipped with a warning. `chain plan`
and `chain dispatch` claim the stage's tickets (`ticket-meta claim`: `[owner:
<me>]`, box kept); at plan a refused claim is a `note:` on stderr, at dispatch
the claim is the gate - before the row flips, refused (exit 2) when someone
else owns or claimed a ticket first. Ownership ticket-meta cannot tell (its
`pick` fails while a `team.md` exists) counts as owned: `owned <ID> ?`. `FINAL`
names the stages skipped as someone else's.
**Parallel stages (F37).** `chain next --all` names every stage that can run
now - files disjoint from what is in flight and from each other - capped at 2
below 50 % of the 5-hour window, else 1. A stage that runs beside another works
in its own worktree off the run branch; `chain merge <n>` brings it back (exit
3 on a conflict: the stage fails). [references/chain.md](references/chain.md).
**Stages handed to other sessions (F279).** shift-cortana's orchestrator hands
stages of a run to other live sessions without ever writing the run file itself:
`chain assign <n> --to @c --by @me` writes `assigned: @c <iso>` into the stage's chain
block (pending or `!` stages only; `--by` must be the fresh driver, or takes a stale
one with a ruling), `chain unassign <n> --by @me --why <w>` clears a stale assignee
(with a ruling), and `chain drive --driver @B --from @A` passes the driver role (a
shift). `chain next` lists an assigned stage as `IDLE <n> assigned @<x>`, never
`NEXT`; `chain next --assignable` prints every stage that could start now, slot cap
aside - the orchestrator's list. Only the assignee dispatches an assigned stage, always
in its own stage worktree; it commits there and replies `stage <n> ready <sha>` to the
driver, and only the driver lands it (`chain merge <n>`, then `stage <n> x`).
[references/chain.md](references/chain.md).
**A marathon of runs (F38).** Runs wait in one queue (`queue-run add|next|
start|pause|done`), run one at a time, and land on main one at a time
(`land <n> --start`, review and bump on the run branch, `land <n> --finish`);
one end batch across runs (`queue --all`), one push per marathon, and an away
flow (`away on|off`) that notifies, waits 30 minutes and moves on - never a
default. [references/marathon.md](references/marathon.md).
**Numbers are serial across the project, not per run.** `init` takes the RUN
id and every stage number from the F21 allocator (`practice/scripts/next-id.sh`,
kinds `RUN` and `S`), which reads every run file in the tree and on every ref
and keeps a counter every worktree of the clone shares — so two worktrees never
both make RUN-4, and a new run's first stage continues after the highest stage
any run has used (RUN-0007 above starts at 41). "Stage 42" names one stage in the
whole project. Existing run files are never renumbered.
**Rulings** are appended, never rewritten — see `tasks-sentinels`, which is
where they come from and which writes into this same file.

## The loop

1. **Before dispatch** — add or update the stage row to `~`, write the In-flight
   block with the *exact prompt you are about to send*, stamp the heartbeat.
   Prompt not written down → the agent is not recoverable → do not dispatch.
2. **While it runs** — re-stamp the heartbeat whenever the agent reports. A
   stale heartbeat is the only signal you get that a network drop took it;
   `hooks/relay-morpheus.* orphans` turns that into a list.
3. **When it lands** — commit the stage's work, then set `x` and put the sha in
   `landed`; `stage <n> x` (and `>`) drops its In-flight block. In that order:
   the sha cannot be written before the commit exists.
4. **When it fails** — `!`, and leave the In-flight block where it is with the
   failure appended. A failed stage's prompt is the thing you need most.
5. **Never** delete a row. A run file only grows.

Stages that touch the same files do not run at once; independent ones do
(`PRACTICE.md` §4). Either way each gets its row before it gets its agent.

## Resuming

Open `.skillator/run.md`, then check it against the tree — the file is written
before the work, so the last `~` row is a stage that *started*, not one that
finished. `landed` shas are ground truth; anything else is a claim to verify.
Redispatch straight from the stored prompt; the rows are keyed by stage number,
so a redispatch that duplicates work overwrites rather than appends.

Then carry on. A resume does not need permission to continue — see
`grayskull-power` §3, **run to the end**.

## Chaining ticket workflows

When the stages are ticket workflows that start each other — "work every open
ticket in staged workflows, keep going" — the rule above gains a second half:

```
THE NEXT STAGE IS STARTED BY THE LAST ONE'S COMPLETION, AND BY NOTHING
ELSE UNTIL USAGE SAYS SO
```

Two isolated runs (`practice/baselines/scenario-relay-chain*.txt`) dispatched
with no plan on disk, read no usage between stages, named stages by their
content (two runs picked the same name), and started a stage at 84 % of the
5-hour window. So a chain is run **only** by the loop in
[references/chain.md](references/chain.md): every stage `chain plan`ned with
its code and exact prompt before the first dispatch; `chain decide` (on
`usage-watch level`) before every stage, the first included; `chain hold` at 80 % and a `chain wait` listener instead
of a new stage; `mode:` in the run file naming what was actually dispatched.
Read that file before the first `chain` command.
Open PR sweeps use [references/pr-sweep.md](references/pr-sweep.md) (metadata first; trusted comment bodies only).

Every chain is a **marathon**: a question only the user can answer is parked
on disk (`park`), the chain goes on with every stage that does not wait on it
(`chain next`), and the queue is asked once, at the end. The six stops are
never parked:

```
A STOP IS ASKED THE MOMENT IT IS REACHED, AS THE ONLY QUESTION -
NEVER AS ONE ITEM OF THE END BATCH
```

Two baseline runs (`scenario-marathon-stop.txt`) left an untracked directory
alone, said its deletion could not be undone, and then asked it as item 2 of 3
beside a format question. Read [references/marathon.md](references/marathon.md)
when a verdict carries `parked`, a stop fires, or `chain next` prints `ASK` or
`UNBLOCK`. `/gauntlet-plan` and `/gauntlet-run` (F73) are its last section: a
marathon saved as a Workflow script (`templates/marathon-workflow.js`), then run.

## Scripts

`hooks/relay-morpheus.sh` · `hooks/relay-morpheus.ps1` — the same commands, mirrored per
`PLATFORMS.md`: `init`, `add`, `stage`, `heartbeat`, `status`, `report`, `orphans`, and
`chain plan|dispatch|hold|release|wait|status|decide|next|edge|assign|unassign|drive` (and `chain next --assignable`), and the
marathon's `park`, `answer`, `queue`. They are
bookkeeping, not judgement; every one reads or edits `.skillator/run.md` and
nothing else. Run `selftest` on both after touching either.
`watchdog hold "<why>" | release | status` (F48, the ops-board mod on red disk/memory) holds every new `chain dispatch` and GREEN harness `run`, exit 2, until released.
`chain decide --level "<level line>"` (F49) decides on a reading the caller already has.

```sh
sh  relay-morpheus.sh  init plan.md "notekeep v2" "list --json" "tags" "export" "README"
sh  relay-morpheus.sh  add "docs pass"                    # a stage found mid-run; prints 45
sh  relay-morpheus.sh  stage 42 '~' build:sonnet          # before you dispatch
sh  relay-morpheus.sh  stage 42 x  build:sonnet 3f1a2c9   # after you commit
sh  relay-morpheus.sh  orphans 20                         # who has gone quiet
```

```powershell
relay-morpheus.ps1 -Mode init  -Plan plan.md -Title "notekeep v2" -Stages "list --json,tags,export,README"
relay-morpheus.ps1 -Mode add   -Title "docs pass"
relay-morpheus.ps1 -Mode stage -N 42 -State '~' -Owner build:sonnet
relay-morpheus.ps1 -Mode stage -N 42 -State x   -Owner build:sonnet -Landed 3f1a2c9
# In a headless or nested run on Windows, call the .sh through the Bash tool:
# the PowerShell tool refuses `& <script>.ps1` and `powershell -File` under any
# allow rule (A91, claude 2.1.280).
```

Add rows with `add`, never by hand: a hand-typed number is the per-run
restart this numbering removed. The scripts find the allocator beside the
installed skills (`<skills>/practice/scripts/`, or `<root>/practice/scripts/`
in a clone or the plugin cache; `RELAY_NEXT_ID` overrides). Without it they
fall back to the old local rule and say so on stderr — numbers then repeat
across worktrees.

Three constraints the pair has to keep, each learned the hard way:

- **Pure ASCII, and the empty cell is `-`, not an em dash.** Windows PowerShell
  5.1 reads a BOM-less script as ANSI and corrupts anything above 126.
- **The run file is LF with no BOM, written to a temp and moved.** Both mirrors
  edit the same file, so one of them flipping encoding rewrites every line in
  the diff; and a kill between truncate and write would empty the only record
  of what was in flight.
- **`-Stages` takes `"a,b,c"` and pending is spelled `pending`.** PowerShell's
  `-File` passes each argument as one literal string and drops empty ones, and
  `-File` is how every hook here invokes it.

### Seeing a run without being told about one

`list` prints every run with its resume sentence, and prints nothing when there
are none, so it is safe as a `SessionStart` hook. With one wired, a session that inherits
a half-finished run sees it in its own context before the user has to remember
to mention it — which is the difference between resuming and starting over.

```json
{ "hooks": { "SessionStart": [ { "hooks": [ {
  "type": "command",
  "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"<SKILL>/hooks/relay-morpheus.ps1\" -Mode list",
  "timeout": 5
} ] } ] } }
```

macOS/Linux: `sh <SKILL>/hooks/relay-morpheus.sh list`. Forward slashes throughout —
PowerShell accepts them and it removes all backslash-escaping from the JSON.
Other hosts have no equivalent event; there, reading `.skillator/run.md` is the
first thing `resume-cortana` does. `watch-cortana` already drains in-flight
agents at the limit — relay is what it drains *into*, so the two do not overlap.
