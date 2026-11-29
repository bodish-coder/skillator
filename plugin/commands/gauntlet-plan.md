---
description: "Plan a Workflow marathon over the open tickets, or the IDs given: a relay-morpheus run file plus a saved Workflow script (one agent per ticket, phases, serial where tickets share files, each ticket verified in its own phase), shown with its agent count; no agents run (relay-morpheus), sequential by default or parallel with an optional cap"
argument-hint: "[sequential|parallel] [N|max] [p1..p5] [owner] [ticket ids, e.g. parallel 2 p1 sher F12 F14]"
---

Load `skillator:relay-morpheus` (run file, chain, marathon), `skillator:tickets-zordon` (the board)
<!-- host-section:workflow-skill -->and `workflow-authoring` (the Workflow script API),<!-- /host-section:workflow-skill --> and write a Workflow marathon's plan as
relay-morpheus `references/marathon.md`, "A saved Workflow marathon", Plan, says. Arguments: `$ARGUMENTS` - an optional mode first (`sequential` or `parallel`), then an optional count (a whole number of at least 1 or `max`), then priority words, owner words and ticket IDs in any order (F212 below; no IDs = every open ticket on TICKETS.md; only the unassigned and yours, F80, plus a named owner's). When invoked without arguments, instead of silently defaulting to `sequential` (adaptive marathon-plan, F121): analyze open eligible tickets (`ticket-meta pick`), compute file disjointness from ticket bodies/history, identify which tickets can run in parallel worktrees without file conflicts, and suggest a recommended parallel grouping (or sequential) with a confirmation choice before generating the plan (headless, chained or relay: proceed with the recommendation). Explicit arguments - a priority or owner word counts - plan directly with the chosen mode. No mode and no count = `sequential`; `sequential` takes no count (`sequential 2`: say so and stop); `parallel 1` runs as `1`. A word that is neither a mode, a count, a priority word, a ticket ID nor an owner word on the team (`0`, `two`) - say it is not an option and stop.

**Priority and owner words (F212)** - after the mode and count, in any order with the ticket IDs: priority words (`p1`..`p5`, any case; `p1 p2`, `p1-p2` take each, a range is inclusive; exactly that priority - a ticket's `[priority: Pn]` tag, else the `Pn;` leading its body; a ticket with none matches no priority word) and owner words (`sher` or `@sher`, a `.skillator/team.md` handle). A word is read as a priority word, then a ticket ID, then an owner word. They become `ticket-meta pick [--priority <word>]... [--owner <word>]... [IDs]` - one flag per word; `ticket-meta` checks the handle, and its refusal is the not an option stop. An owner word is the permission: that owner's tickets come back as `pick <ID> owner <@handle>` and run here though someone else starts the command - say each one in the report as `<ID> - @handle's, named in the arguments`; the claim's refusal for it is expected (a note; the ticket keeps its owner), and owners not named are still skipped (F80). Nothing picked → say what matched nothing (`no open P1 ticket of @sher`) and stop. With owners named, write `Ruling: owners named in the arguments: <@h,...> - their tickets run in this run - if wrong, another person's ticket was built here` in the run file and call every `chain next` and `chain dispatch` of this run with `SKILLATOR_PICK_OWNERS=<@h,...>` in its environment (PowerShell: `$env:SKILLATOR_PICK_OWNERS = '<@h,...>'`) - without it the chain holds those stages as `IDLE <n> owned`.

**Legacy recovery (A162)** - before the duplicate-ticket guard, only an explicit
`/gauntlet-plan <mode> <IDs>` selecting all remaining ticket IDs of one own open
legacy plan (PLAN has no `mode` property) takes marathon.md's Legacy recovery
branch: back up and regenerate that script in place from existing pending stages.
Keep the run, worktree, branch, stage IDs, codes, dependencies and landed history;
no `init`, `add`, `chain plan`, dispatch or agent. Refuse active/in-flight, failed,
parked, ambiguous or mixed targets as that branch specifies. Modern `PLAN.mode`
plans keep the `planned in RUN-<id>` skip. No IDs is not recovery selection.

| Typed | Runs | A phase holds | `RELAY_CHAIN_PARALLEL` on `chain dispatch` |
|---|---|---|---|
| nothing, `sequential`, `1` | sequential | one ticket | unset |
| `parallel`, `max`, `parallel max` | parallel | every file-disjoint ticket that fits | the number of stages in the phase |
| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |

- `sequential` (the default): one ticket per phase, in board order, each stage planned `--after` the one before - one agent at a time (the implementer, then its verifier).
- `parallel`: file-disjoint tickets side by side in one phase, each stage in its own worktree, merged on landing; a count caps a phase. Tickets whose files overlap never share a phase, whatever the mode.

1. Pick first (F80): `ticket-meta pick [--priority <word>]... [--owner <word>]... [IDs]` (tickets-zordon) - only its `pick` tickets are
  planned (unassigned, yours, or a named owner's - `pick <ID> owner <@handle>`); each `skip <ID> <owner>` is shown as skipped with its owner.
  `chain plan` claims every planned ticket for you (`ticket-meta claim`); say a refused claim.
   Adaptive planning (F121): when invoked without arguments, analyze open eligible tickets, compute file disjointness from ticket bodies and history, identify tickets that can run in parallel worktrees without file conflicts, and suggest a recommended parallel grouping (or sequential) with a confirmation choice before generating the plan.
   For a new plan, the run file is relay-morpheus's (`init`, `add`, `chain plan`) - never a hand-numbered row.
2. Phases follow the mode (marathon.md, Mode): sequential - one ticket per phase in pick order, each stage `--after` the previous; parallel - file-disjoint tickets per phase, a count splitting a phase at N; `PLAN.mode` records the normalized mode (`1` and `parallel 1` become `sequential`). Outside Legacy recovery, a ticket already a stage of an open run with a `.workflow.js` is listed as `planned in RUN-<id>`, not planned again. The phases shown end with `Verify`, the closing verify-shifu pass `/gauntlet-run` makes once after the last phase (F213: each landed ticket goes to Testing `[%]`, not done `[x]`, owner ruling; one fresh verifier per ticket that lands in Testing), and the agent count of step 5 counts those verifiers.
3. The plan is its `templates/marathon-workflow.js`, saved beside the run file as `run-<0000>-<slug>.workflow.js`, with `meta` and `PLAN` filled, `PLAN.owners` holding the owner handles named (F212; `[]` when none), nothing below PLAN edited.<!-- host-section:plan-format --><!-- /host-section:plan-format -->
4. With grayskull-power on (`.skillator/grayskull.md` present) every stage prompt opens with this line, and without it does not: `Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.`
5. Plan only: <!-- host-section:workflow-call -->no Workflow call, <!-- /host-section:workflow-call -->no `chain dispatch`, no agent. End with the stages, the phases, the agent count, the plan's path and `run it: /gauntlet-run RUN-<0000>`<!-- host-section:plan-end -->.<!-- /host-section:plan-end -->
