---
description: "Plan and run a marathon in one go over the open tickets, or the IDs given - sequential by default (one ticket per phase, one agent at a time) or parallel (file-disjoint tickets side by side in a phase, a count caps them) - or run a plan /gauntlet-plan saved (a RUN id): each stage written to the run file before its dispatch, one phase per Workflow call, landing and the end batch as in a marathon (relay-morpheus)"
argument-hint: "[sequential|parallel] [N|max] [ticket ids, e.g. parallel 2 F12 F14] | [RUN id, e.g. RUN-0019]"
---

Load `skillator:relay-morpheus` (run file, chain, marathon, landing), `skillator:tickets-zordon`
(the board) <!-- host-section:workflow-skill -->and `workflow-authoring` (the Workflow script API)<!-- /host-section:workflow-skill --> and run a Workflow marathon as
relay-morpheus `references/marathon.md`, "A saved Workflow marathon", <!-- host-section:run-reference -->says.<!-- /host-section:run-reference --> Arguments: `$ARGUMENTS`

**Arguments** - an optional mode/count followed by tickets, or a RUN id. An optional mode first - `sequential` or
`parallel` - then an optional agent count, then optional ticket IDs (`parallel F12 F14`, `parallel 2`,
`2 F12`, `F12`): the command plans the marathon as `/gauntlet-plan` does, shows the plan, and runs it, in
one go. No mode and no count = `sequential`. The count is a whole number of at least 1 or `max`; a bare
count still works, `sequential` takes none (`sequential 2`: say so and stop) and `parallel 1` runs as `1`.
No IDs = every open ticket on TICKETS.md (`[ ]`, `[~]`, `[!]` re-checked). A RUN id alone (`RUN-0019`)
runs the plan `/gauntlet-plan` saved for it, as saved; a mode or count beside a RUN id → say the saved plan fixes its shape (Legacy recovery below applies only to pre-F112 plans) and stop. Nothing typed = the one open
run with a `.workflow.js` beside it and an unlanded stage (two or more → list them and stop; none → plan every open ticket,
`sequential`, and run). A first word that is neither a mode, a count, a ticket ID nor a RUN id (`0`,
`two`) → say it is not an option and stop.

**Legacy recovery (A162)** - read PLAN as data before any execution. A missing
`mode` property (including quoted JSON keys) is legacy: stop before dispatch and
print `/gauntlet-plan <mode> <IDs>` with the actual remaining ticket IDs of that
run and a supported mode (default `sequential`). That separate planning-only
command regenerates the legacy script in place under marathon.md's Legacy
recovery guards; it never replaces a modern `PLAN.mode` plan. Keep the
`planned in RUN-<id>` guard for ordinary planning. A RUN id never changes mode.

| Typed | Runs | A phase holds | `RELAY_CHAIN_PARALLEL` on `chain dispatch` |
|---|---|---|---|
| nothing, `sequential`, `1` | sequential | one ticket | unset |
| `parallel`, `max`, `parallel max` | parallel | every file-disjoint ticket that fits | the number of stages in the phase |
| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |

- `sequential` (the default): one ticket per phase, in board order, each stage planned `--after` the one
  before - one agent at a time (the implementer, then its verifier).
- `parallel`: file-disjoint tickets side by side in one phase, each stage in its own worktree, merged on
  landing; a count caps a phase. Tickets whose files overlap never share a phase, whatever the mode.

1. **Plan** (no RUN id given): marathon.md Plan with the mode - `ticket-meta pick [IDs]` (F80; a ticket
   already a stage of an open run with a `.workflow.js` is skipped as `planned in RUN-<id>`; every picked
   ticket in one such run and no mode or count typed → run that run instead and say so; nothing left → say so and
   stop; every picked ticket in one such run but a mode or count typed → say the saved plan fixes its shape and stop), `init`, `chain plan` (it claims the tickets; a refused claim is said), the script beside the run
   file with `PLAN.mode`. Show the stages, the phases, the agent count and the script's path, then run -
   no pause: typing this command is the opt-in to run <!-- host-section:execution -->the script with the Workflow tool.<!-- /host-section:execution -->
   Before dispatch (marathon.md Run): a legacy script takes the Legacy recovery (A162) refusal above;
   print the concrete planning command and stop before any dispatch. Phase by phase: `chain decide`.
2. Before spec or build, follow marathon.md's **Before build: triage** for every pending ticket stage. Record its verdict, scope and risk, park NEEDS-INFO for the end batch, and skip builds for REJECT. Every eligible ACCEPT stage is `chain dispatch`ed (sequential: no RELAY_CHAIN_PARALLEL; parallel: `RELAY_CHAIN_PARALLEL=<stages in the phase>`; `parallel N`: `RELAY_CHAIN_PARALLEL=<N>`) (row `~`, prompt on disk<!-- host-section:dispatch -->) before the Workflow call that runs it<!-- /host-section:dispatch -->; a ticket's implementer and reviewers run under its phase<!-- host-section:delegate --><!-- /host-section:delegate -->; each reviewer returns one `REVIEW: <json>` result.<!-- host-section:parallel --><!-- /host-section:parallel -->
   With grayskull-power on (`.skillator/grayskull.md` present) every stage prompt opens with this line, and without it does not: `Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.`
   A stage whose ticket someone else owns is refused there (F80, `IDLE <n> owned <ID> <owner>`): leave it
   out of the phase and list it as skipped with its owner; dispatch claims the rest.
   A saved plan with a non-empty `PLAN.owners` (F212: `/gauntlet-plan` was given owner words): pass `SKILLATOR_PICK_OWNERS=<those handles, comma separated>` on every `chain next`, `chain plan` and `chain dispatch`, per call - sh: `SKILLATOR_PICK_OWNERS=@h sh relay-morpheus.sh chain next`; PowerShell, set, run and remove in one command line: `$env:SKILLATOR_PICK_OWNERS='@h'; <the chain call>; Remove-Item Env:SKILLATOR_PICK_OWNERS` - never for the session (it would leak into later runs, or be lost to a fresh shell); it is cleared when the run ends - and list those owners' tickets as `<ID> - @handle's, named in the arguments`; they run here and keep their owner.
3. Measure each model call as described in marathon.md, including triage, reviewers and every builder resume. After each build, run marathon.md's **After build: deterministic checks**. After a recorded pass or skip, follow **After checks: route reviewers**. Resume the same builder for `CHANGES` and rerun the checks before another review.
4. Land each phase as marathon.md says; park the owner's questions for one end batch; the six stops are
   asked the moment they are reached. Never push unasked: headless or no answer, end with
   `push: waiting for the owner`. A landed ticket goes to Coded `[c]` (ticket-meta edits the main checkout's board from any worktree):
   `ticket-meta coded <ID>` with `SKILLATOR_MODE=workflow TEAMS_STATUS_POSTS=off` for that one call (the stamp says workflow as `RM board` did, and landing posts nothing to Teams; PowerShell: set both, run, remove both in one command line) (`sh <skills>/tickets-zordon/scripts/ticket-meta.sh` / PowerShell
   `<skills>/tickets-zordon/scripts/ticket-meta.ps1`), never done `[x]`: the closing pass below selects it; PASS and OWNER move it to Testing `[%]` with a `[verified:]` tag, FAIL back to In progress `[~]`; done stays a separate close (a live test or a `--no-live` reason, F207).
5. After the last phase and the final stage's landing, before the push question: marathon.md's
   **After the last phase: verify-shifu** (F213), once - one fresh verifier per ticket this run built
   and moved to Coded (read and run tests only), each verdict recorded with `ticket-meta verify`, the
   `shifu.mjs report` HTML written. The end report carries
   `verify-shifu: <n> verified - <p> PASS, <f> FAIL, <o> OWNER - report: <path>`. It never gates the push question.
