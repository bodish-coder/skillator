---
description: "Work the open tickets, or the IDs given, to the end with subagents: a relay-morpheus run, one fresh implementer per ticket (sequential by default, or parallel and file-disjoint), each diff reviewed and landed, the run merged, the push asked (relay-morpheus)"
argument-hint: "[sequential|parallel] [N|max] [p1..p5] [owner] [ticket ids, e.g. parallel 2 p1 sher F12 F14]"
---
Load `{{SKILLS}}/relay-morpheus/SKILL.md` (run file, chain, worktrees), `{{SKILLS}}/tickets-zordon/SKILL.md` (the board) and `{{SKILLS}}/tasks-sentinels/SKILL.md` (one fresh implementer per task) and work the tickets to the end with subagents. Arguments: `$ARGUMENTS`

**Arguments.** An optional mode first - `sequential` or `parallel` - then an optional agent count,
then optional priority words, owner words and ticket IDs in any order (`parallel F12 F14`, `parallel 2`, `2 F12`, `F12`, `p1 sher`). No mode and no count =
`sequential`. The count is a whole number of at least 1 or `max`; a bare count still works, and
`sequential` takes none (`sequential 2`: say so and stop) and `parallel 1` runs as `1`. No IDs = every open ticket on TICKETS.md (`[ ]`, `[~]`, `[!]` re-checked).
A word that is neither a mode, a count, a priority word, a ticket ID nor an owner word on the team (`0`, `two`) → say it is not an
option and stop.

**Priority and owner words (F212)** - after the mode and count, in any order with the ticket IDs: priority words (`p1`..`p5`, any case; `p1 p2`, `p1-p2` take each, a range is inclusive; exactly that priority - a ticket's `[priority: Pn]` tag (any case), else the first `. Pn;`, `. Pn,` or `. Pn.` on its line, as tickets-zordon reads it; a ticket with none matches no priority word) and owner words (`sher` or `@sher`, a `.skillator/team.md` handle). A word is read as a priority word, then a ticket ID, then an owner word - so a handle that looks like a priority word or a ticket ID (`p1`, `f12`) is written with its `@` (`@p1`, `@f12`). They become `ticket-meta pick [--priority <word>]... [--owner <word>]... [IDs]` - one flag per word; `ticket-meta` checks the handle, and its refusal is the not an option stop. An owner word is the permission: that owner's tickets come back as `pick <ID> owner <@handle>` and run here though someone else starts the command - say each one in the report as `<ID> - @handle's, named in the arguments`; its ticket is left out of the claim and keeps its owner, and owners not named are still skipped (F80). Nothing picked → say what matched nothing (`no open P1 ticket of @sher`) and stop. With owners named, write `Ruling: owners named in the arguments: <@h,...> - their tickets run in this run - if wrong, another person's ticket was built here` in the run file and pass `SKILLATOR_PICK_OWNERS=<@h,...>` on every `chain plan`, `chain next` and `chain dispatch` of this run, per call - sh: `SKILLATOR_PICK_OWNERS=<@h,...> sh relay-morpheus.sh chain next`; PowerShell, set, run and remove in one command line: `$env:SKILLATOR_PICK_OWNERS='<@h,...>'; <the chain call>; Remove-Item Env:SKILLATOR_PICK_OWNERS`. Never set it for the session: it would leak into later runs, or be lost when a tool call gets a fresh shell; it is cleared when the run ends. Without it the chain holds those stages as `IDLE <n> owned`. A handle in it not on the team is skipped with a warning (`ticket-meta pick`), never fatal.

| Typed | Runs | `RELAY_CHAIN_PARALLEL` |
|---|---|---|
| nothing, `sequential`, `1` | sequential | unset - `chain next`, one stage at a time |
| `parallel`, `max`, `parallel max` | parallel | the number of ticket stages (no fixed cap) |
| `parallel 2`, `2` | parallel, capped | 2 |

- `sequential` (the default): one agent at a time - the one-agent-at-a-time rule.
- `parallel`: file-disjoint stages at once, each in its own stage worktree off the run branch,
  merged back on landing, still held by the watchdog; a count caps it.
- Tickets whose files overlap never run together, whatever the mode.

1. **Pick.** First rank (F217): `node <skills>/queue-jarvis/scripts/queue.mjs auto pick [IDs]` applies the repo's severity and priority rules and the `[depends-on:]` raise, then prints the pick order as `ORDER <ID> <Pn|unranked>` lines (priority, then board order; unranked last) - run the picked tickets in that order. Each `ASK <ID> <from> -> <to> rule <N>` (a hand-set priority the rules would change: keep it or take the rule) and each `UNRANKED <ID>` (which priority?) goes in the end batch; a `KEPT <ID> <Pn> critical, hand-set` line (a critical ticket set below P1 by hand, already asked) is listed there too, as a reminder; meanwhile they run as ordered. No Node: skip it and say so. Then `ticket-meta pick [--priority <word>]... [--owner <word>]... [IDs]` (tickets-zordon, F80, F212): only its `pick` lines run - unassigned
   tickets, yours, and a named owner's (`pick <ID> owner <@handle>`); each `skip <ID> <owner>` is listed as skipped with its owner, never run.
   Then skip `[c]` (coded: `/verify-shifu` next), `[%]` (owner checks), `[>]` deferred, `[x]` and `[-]`; say which were skipped
   and why. Nothing left → say so and stop.
2. **Plan** (relay-morpheus, its chain reference): `init` one run over TICKETS.md - one stage per
   ticket, then one Test stage with `--after` listing every coding stage, then the main session's final verify-review-bump-commit-push stage. `chain plan` each
   ticket stage with `--files` (what the ticket names or will touch) and its exact prompt file
   before the first dispatch; a ticket sharing files with an earlier one gets `--after` it. `chain
   plan` and `chain dispatch` claim each ticket for you (`ticket-meta claim`); a refused claim is
   said in the report. Every
   prompt says: work and commit in the run worktree (or the stage worktree dispatch names), never
   the main checkout, never push, never edit TICKETS.md by hand - its first step is the claim (F238)
   `ticket-meta start <ID>` (another session's row: `ticket-meta takeover <ID> --from <code>`, it was
   handed over), and after each commit `ticket-meta progress <ID> <commit - what is left>`; those
   two are its only board writes. Run tests covering the change and report the exact command and pass/fail counts.
   With grayskull-power on (`.skillator/grayskull.md` present) every prompt opens with this line, and without it does not: `Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.`
3. **Dispatch** - one fresh implementer per ticket (tasks-sentinels): the host's subagent tool (none: run each stored prompt yourself, one at a time, in a fresh context, and say so), given only that
   stage's stored prompt, no session history. `chain decide`, then `chain dispatch <n>` before
   each agent: it writes the row and the exact prompt into the run file first. Sequential: `chain
   next`, one stage at a time. Parallel: `RELAY_CHAIN_PARALLEL` from the table above on `chain
   next --all`, one dispatch and one agent per `NEXT` line; refill the
   free slots after each landing. With owners named, every `chain next`, `chain plan` and `chain dispatch` carries `SKILLATOR_PICK_OWNERS` on that one call (F212 above) - never left set after the run.
4. **Land** each coding stage after its tests stop. Never merge or remove a worktree during tests.
   Read the diff and check the reported command and counts. Do not repeat tests. Run only affected
   tests for missing or unclear evidence, unexplained failures, code conflicts or untested behaviour
   needed by a later stage. Keep required CLAUDE.md/AGENTS.md guards. Run a code review of the staged diff (`/code-review` where the host has it);
   fix findings through a new implementer. A stage in its own worktree: `chain merge <n>` first
   (exit 3 = conflict: the stage is `!`, a retry stage is planned on the merged branch). Then
   `stage <n> x <sha>` and flip its ticket with `ticket-meta coded <ID>` (tickets-zordon; it edits
   the main checkout's board from any worktree). A failed stage: `!`, its In-flight block kept with the failure.
   A ticket filed for a finding while landing: run queue-jarvis `auto log <ID>` right after logging it (F221).
5. **Test** once on the merged run branch before any build, final verification, bump or push.
   Run the full regression suite. Fix failures and rerun only affected tests. A skipped or failing
   sweep blocks the push.
6. **Finish**: merge the run branch into main from the main checkout, remove the run worktree and
   branch, bump the version where the repo's rule says so, then ask before the push - never push
   unasked. Headless or no answer: stop there and say `push: waiting for the owner`.

Park the owner's questions for one end batch; the six stops are asked the moment they are reached.
