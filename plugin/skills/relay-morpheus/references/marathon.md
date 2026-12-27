# Marathon — park the user's questions, ask them all at the end

## Entry — a marathon is picked, not assumed

**A bare "work the board" or "work the open tickets" is a sweep, not a marathon
request.** With the user present, ask tickets-zordon's sweep mode question first
(Workflow mode, "Ask the mode once before a sweep"), with **marathon** offered
beside single / per-task / workflow: the staged chain on this page, which keeps
going across sessions and parks questions to one end batch. Already answered
this turn - don't re-ask.

**Run a marathon without asking only when it was named** — `/marathon`,
"marathon", "keep going", "work them all, staged", "while I'm away" — or the run
is headless, chained or already inside a relay. Then log
`Ruling: mode marathon - <why> - <cost if wrong>`.

**Another mode picked → hand the tickets to tickets-zordon in that mode.** No
run is opened: no `init`, no `chain plan`.

Once picked, every chain runs as a marathon unless the user said "ask me as you go"
(`RM queue --asks live`, then a parked question is asked at the next
between-stage point). Design: `docs/plans/PLAN-marathon.md`. `RM` is the same
page shorthand as in [chain.md](chain.md): type the full `sh "<path>" …` every
time. PowerShell: `-Mode park|answer|queue`, `-Mode chain -Action next|edge`.

## Stops — never parked, asked now and alone

```
A STOP IS ASKED THE MOMENT IT IS REACHED, AS THE ONLY QUESTION.
IT IS NEVER AN ITEM IN THE END BATCH.
```

The six grayskull stops: a destructive or irreversible op, a security-sensitive
action, a side effect outside the worktree (push, merge, publish, message), the
7-day window at 90 %, a scope-contract breach, a failed repro. When one fires:
dispatch nothing new, end your message with that one question — what the act is,
that it cannot be undone, *Hold (recommended)* first — and nothing else in it.
The open queue is offered **after** the user has answered the stop, never beside
it. Two baseline runs saw that deleting untracked `data/legacy/` could not be
undone, said so, and still listed it as item 2 of 3 next to a format question:
a destructive op approved as one line of a batch is a rubber stamp. That is the
failure. "It's all questions for the same user" does not make a stop a decision;
`park` refuses `--stop` other than `none` (exit 2).

Stops 5 and 6 are item-level by default (F31: the ticket fails `passed:false`,
never parked). The whole chain stops only when that ticket has dependants
(`after:`, `blocks:`, held files) or two repros fail in a row. The chain's own
push stays last, asked on its own after the unblock rounds.

## Park — only what the user alone can decide

All four, or it is a `Ruling:` with the default, as today:
1. **reason** `taste` (preference nothing settles), `fact` (only the user knows —
   *where* a credential lives, never its value) or `conflict` (ticket, spec and
   the user's words disagree and none binds);
2. not a stop;
3. two to four real options;
4. a default a ruling would pick.

A park is the question written down **before** the next dispatch: park (disk) →
`ticket-meta block <ID> RUN-n Qk - <8 words>` (`[!] (blocked: ..)`, or split `F2a` done / `F2b`
blocked) → commit what passed → `RM stage <n> x|?` → ruling → `RM chain next`.

```sh
RM park --stage 66 --ticket F2 --reason taste \
  --question "Should export write CSV or JSON by default?" --header Format \
  --option "JSON | matches list --json | breaks the spreadsheet habit" \
  --option "CSV | opens in Excel | needs a quoting rule" \
  --default JSON --recommended JSON --blocks "F2b, F5" \
  --files "shelf/export.py, tests/test_export.py" --done "F2a landed in AAQ7" --stop none
```

It prints `Q<k>` (always quote it with the run: `RUN-11 Q2`). Planning-time
parks drop `--stage`. A repeat with the same stage and ticket prints the existing
Q and writes nothing, so replaying step 3 after a crash is safe. `park` refuses
(exit 2): no `## Chain`, fewer than 2 or more than 4 options, a missing
header/reason/default/files/stop, a header over 8 characters, a default that is
not an option, a line break, a `|` inside an option field, a field starting with
`#`, and key or token shapes (`sk-`, `ghp_`, 40+ hex — use the short sha).

A stage where no item passed and one parked: nothing to commit, `RM stage <n>
'?'`, In-flight block kept with `parked: Q2` appended. Failed items get F31's one
retry stage. A park the verify agent judged not genuine: ruling with the
default, ticket `[ ]`, one retry stage.

### Paste into every chain fix prompt

> Before you edit, decide whether the ticket needs a choice only the user can
> make (taste, a fact only they know, a conflict nothing settles). If you can
> decide it from the ticket, spec, repo conventions or the user's words, decide
> it and say `Ruling:` in your report. If not: do every part that does not
> depend on the answer, and touch nothing that does. Do not stub it, guess it or
> leave a placeholder. Then end your report with `PARKED:` plus the question, 2–4
> options with what each does and where it hurts, your recommendation and
> default, the part that waits, and every file or directory it will touch (err
> wide). If the choice is a destructive, security or outside-the-worktree act,
> say `STOP:` instead. Never ask the user and never wait.

With grayskull-power on (`.skillator/grayskull.md` present) the prompt opens
with this line, and without it does not (A155):

> Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.

Verify prompt addendum: *"If the report says PARKED: check that the independent
part works, check (git diff) that the gated files hold no partial guess, judge
whether the decision is genuinely the user's, and list every file the gated part
would touch; `parked.files` is the union of yours and the fixer's."* The VERDICT
schema gains one optional field:

```js
parked: { type: 'object', properties: { question: {type:'string'}, header: {type:'string', maxLength: 8},
  options: {type:'array', minItems: 2, maxItems: 4, items: {type:'object', properties: {label:{type:'string'}, does:{type:'string'}, hurts:{type:'string'}}}},
  recommended: {type:'string'}, default: {type:'string'}, reason: {enum: ['taste','fact','conflict']},
  genuine: {type:'boolean'}, gated: {type:'string'}, files: {type:'array', minItems: 1, items: {type:'string'}},
  done: {type:'string'}, stop: {enum: ['none','destructive','security','outside','scope','repro']} },
  required: ['question','header','options','default','reason','genuine','gated','files','stop'] }
```

`stop` other than `none` is not a park: handle it as that stop, now (above).

## The loop — `chain next`

Run it in place of "dispatch the next pending stage". It judges nothing:

| Prints | Do |
|---|---|
| `NEXT <n> <CODE>` | dispatch it (chain.md Step 2) |
| `HOLD …` | chain.md Step 4 |
| `ASK <k>` | the end batch, below |
| `UNBLOCK Q<k>` (one line per Q) | Unblock, below — no question |
| `WAIT <k>` | k stages in flight, nothing else can start — wait for a notification |
| `BLOCKED <k>` | k stages wait (`after:`) on a failed one — retry it as a new stage, close the failed row `> stage <new>`, or report it |
| `FINAL` | the main-session stage; `- unanswered: …` lists Qs to name in the summary |

`IDLE <n> Q<k> blocks|files|nofiles|after` lines say why a stage waits. A Q
holds while `open`, `asked`, `answered` or `ruled`; it stops only at `replanned`
or `moot`. A stage with no `files:` waits while any Q holds. `chain dispatch`
refuses a stage idle on a Q or on an `after:` stage not landed, a `?` stage, and
`chain next` never offers a `!` row (retry = a new stage via `RM add`). A `>` row
counts as landed once the stage it names has. An edge found late:
`RM chain edge <n> --after 66` or `--independent-of Q2 --why "<ruling>"`.

The hold gates dispatch, not questions: under a hold `ASK` and `UNBLOCK` still
print. A user who types mid-run while work can dispatch gets one line —
"2 decisions parked, asked at the end" — not the batch.

## The end batch

1. **Re-validate** each open Q: its ticket closed, or a landed stage settled it →
   `RM answer Qk --moot "<why>"`. **Deduplicate**: the later of two parks of one
   question → `RM answer Qk --same-as Qj` (its blocks and files join Qj).
2. `RM queue` prints the batch, most-blocked first, chips cut to 8.
   **Draw it** before asking - one command, `node <skills>/holo-r2d2/scripts/holo.mjs
   RUN-<n> --batch`: it writes the page, the standalone page and the decision
   wizard and prints the ASCII picture with every path. **Paste that whole
   output above the questions**, every time - the picture is part of the
   batch, not an extra. With the Artifact tool, also publish the
   `.artifact.html` it names (private, `capabilities: {db: {}}`). The
   wizard's finalized JSON becomes `RM answer` lines (`holo.mjs --answers <file>`).
3. **AskUserQuestion in your tool list** (interactive Claude Code): pages of up to
   4 questions × 4 options, back to back, no dispatch between. Header = the chip
   as-is; question text `RUN-11 Q7 (2/3): <question>`; option 1 is the
   recommended one; description "does · hurts". The first page's first
   question text ends `- drawn: <link or path>`. After **each** page, before the
   next: `RM answer Qk "<label or the user's own words>"`; "you decide" →
   `--ruled`. Unanswered or dismissed → leave it; it is not asked again this
   marathon.
4. **No AskUserQuestion** (`-p`, Codex, Cursor, agents): `RM queue --mark-asked`,
   the `--batch` output (picture and paths) above its list as the one message,
   run FINAL on what landed, end the turn.
   The reply (same session or `continue RUN-n`) becomes `RM answer` calls,
   written before any dispatch, then Unblock and a second FINAL.

Never prose asking "what do you want?" — the queue's list is the shape.

## Unblock — re-plan, never re-dispatch

For each `UNBLOCK Qk`, while it still holds:
1. Collect the `[!]` tickets and `b`-parts in its `blocks:` **and every stage
   `chain next` lists as `IDLE <n> Qk`** — a stage held only by a shared file
   still has a prompt written before the answer.
2. Tickets → `[ ]`. `RM add` a new stage, write a **new** prompt that quotes the
   answer verbatim and names landed partial work by sha, `RM chain plan` it
   (`--after` where needed).
3. Each collected old row → `RM stage <old> '>' - "stage <new>"`; or keep it
   under `RM chain edge <old> --independent-of Qk --why …`. Default: re-plan.
4. `RM answer Qk --replanned <new>`. Ruling:
   `Q2: CSV - replanned as stage 71 (AAQB); stage 70 (F5) replanned as 72`.
5. Back to `chain next`. New parks start the next round; at most **3 rounds**,
   then FINAL with the rest reported open and their tickets `[!]`.

## A marathon of runs (F38)

Several runs wait their turn in one queue, `<main>/.skillator/queue.md`:

```sh
RM queue-run add 12        # each run, in order (-Mode queue-run -Sub add -Id 12)
RM queue-run next          # START RUN-0012 | BUSY RUN-0012 running | DONE
RM queue-run start 12      # then `continue RUN-0012` - its chain runs as above
RM queue-run list          # the rows, ids padded, with each run's owner (F44)
```

One run runs at a time. A run reaching FINAL lands, then `queue-run next`
starts the next one. **A hard stop pauses only its own run** - `queue-run pause
<n>`, its stop asked alone as above - and the queue moves on; the 7-day stop
halts everything.

**Landing** - one run at a time, on main, never pushed:

1. `RM land <n> --start` - rebases the run branch onto main in the run's
   worktree (exit 3 on a conflict: nothing moved; a fix stage resolves it on
   the run branch, then `--start` again; exit 2: another run is landing).
2. Run the single Test stage from chain.md Step 3 on the rebased branch.
   Reuse its recorded pass on resume for the same tested commit. Never repeat it at final review. Then run `code-review:code-review` on `main..run/RUN-<n>-...`, the
   version bump - all committed on the run branch.
3. `RM land <n> --finish` - fast-forwards main, removes the worktree and the
   branch, marks the run `landed`. Then commit the board on main: run branches
   never commit `TICKETS.md` (F36's `board` writes it in the main checkout).

**One push per marathon**: after the last run has landed, the push is asked
alone - one question, *Hold (recommended)* first. Never per run.

**One end batch for all runs**: `RM queue --all` lists every run's open
decisions, each under `## RUN-<n>`; ask them as one batch (The end batch),
answer each with `RM <n> answer Qk ...`.

**Away** - "I'll be back" → `RM away on`; "I'm back" → `RM away off`, then
`queue --all` and ask every parked question, then Unblock. While away, when a
batch is ready:

1. Draw it (`holo-r2d2`, the decision wizard for several questions) and send
   `PushNotification`: `RUN-<n>: <k> decisions waiting - <link or path>`.
2. Wait up to 30 minutes for answers (`Monitor`: AskUserQuestion pending in
   the terminal, or answers posted on the page).
3. No answer: the questions stay open, their tickets `[!]` with the question
   id, and `queue-run next` starts the next queued run. **Never a default** -
   an unanswered decision is not decided.
4. Queue drained and still unanswered: notify once more, end the turn cleanly.

## Usage and resume

80 % hold with work left: F31, Qs wait. `ASK` under a hold: ask anyway. 7-day
stop: watch-cortana's order first and alone, then the queue. A fresh
`continue RUN-n`: `resume`, then `chain next` — `UNBLOCK` re-plans first without
asking; `ASK` asks (that is the one question a resume may ask).

## A saved Workflow marathon - /gauntlet-plan, /gauntlet-run (F73)

The plan is written by `/gauntlet-plan [sequential|parallel] [N|max] [IDs]`, or
planned and run in one go by `/gauntlet-run` with the same words, on every host;
Claude Code runs it with the Workflow tool, the other hosts with their delegate
(below) or in-session. Typing `/gauntlet-run` is the explicit opt-in to run it.

### Mode - sequential or parallel (F112)

`/gauntlet-run [sequential|parallel] [N|max] [IDs]` **or** `/gauntlet-run [RUN id]`.

- Mode first (optional): `sequential` or `parallel`. Then an optional count: a whole number ≥ 1 or `max`. Then optional ticket IDs. No mode and no count = `sequential`. A bare count still works (`2 F12`); `sequential` takes no count (`sequential 2`: say so and stop); `parallel 1` runs as `1`. No IDs = every open ticket on TICKETS.md (`[ ]`, `[~]`, `[!]` re-checked), picked through `ticket-meta pick` (F80). `/gauntlet-plan` alone also takes priority words and owner words among the IDs (F212): `ticket-meta pick --priority <word> --owner <word>`, a named owner's tickets picked as `pick <ID> owner <@handle>` and the handles saved as `PLAN.owners`; `/gauntlet-run` takes neither.
- A RUN id alone (`RUN-0019`) runs the plan `/gauntlet-plan` saved for it, as saved (today's behaviour). A mode or count beside a RUN id → say the saved plan fixes its shape (Legacy recovery below applies only to pre-F112 plans) and stop.
- Nothing typed: the one open run with a `.workflow.js` beside it and an unlanded stage → run it (today); two or more → list them and stop (today); none → plan over every open ticket, `sequential`, and run.
- A first word that is neither a mode, a count, a ticket ID nor a RUN id (`0`, `two`) → say it is not an option and stop.

| Typed | Runs | A phase holds | `RELAY_CHAIN_PARALLEL` on `chain dispatch` |
|---|---|---|---|
| nothing, `sequential`, `1` | sequential | one ticket | unset |
| `parallel`, `max`, `parallel max` | parallel | every file-disjoint ticket that fits | the number of stages in the phase |
| `parallel 2`, `2` | parallel, capped | at most 2 file-disjoint tickets | 2 |

- `sequential` (the default): one ticket per phase, in board order, each stage planned `--after` the one before - one agent at a time (the implementer, then its verifier).
- `parallel`: file-disjoint tickets side by side in one phase, each stage in its own worktree, merged on landing; a count caps a phase. Tickets whose files overlap never share a phase, whatever the mode.

| Mode | Phase shape (marathon.md Plan step 3) | `chain plan` edges | Agents at once |
|---|---|---|---|
| sequential | one ticket per phase, board order (pick order) | every stage `--after` the previous ticket stage | 1 (pipeline runs the implementer, then the verifier) |
| parallel / max | today's F96/F101 rule: a ticket goes in the first phase after every phase holding a ticket that shares one of its files | `--after` the stages it shares files with | the phase's ticket count |
| parallel N | the parallel grouping, then each group split into chunks of at most N in board order; chunk k+1 is a new phase after chunk k | `--after` the shared-file stages **and** the last stage of the previous chunk | at most N |

At dispatch: sequential leaves `RELAY_CHAIN_PARALLEL` unset; parallel/max uses
`RELAY_CHAIN_PARALLEL=<stages in the phase>`; parallel N uses `RELAY_CHAIN_PARALLEL=<N>`.
Record the normalized mode in `PLAN.mode` and `meta.description`: `sequential`, `parallel`,
or `parallel <N>` (N >= 2); `1` and `parallel 1` normalize to `sequential`.

Planning (no RUN id) checks Legacy recovery below first for an explicit
`/gauntlet-plan` selection; otherwise it runs `ticket-meta pick`, then:

1. A picked ticket that is already a stage of an open run with a `.workflow.js` beside it is **skipped**, listed as `planned in RUN-<id>` — never two open runs over one ticket.
2. For `/gauntlet-run` only: if every picked ticket sits in one such run and no mode or count was typed → run that run instead (`using RUN-<id>'s plan`); a mode or count typed → the RUN-id refusal above (the saved plan fixes its shape).
3. Nothing left to plan → say so and stop (the `planned in` lines name what to run).

On an in-session host a parallel plan runs serial; say so in the first line.

### Adaptive marathon-plan (F121)

When `/gauntlet-plan` is invoked without arguments (no mode, no count, no IDs), instead
of silently defaulting to `sequential`, analyze open eligible tickets:
1. `ticket-meta pick` finds open tickets (unassigned, or yours; skipping those already planned in an open run). Nothing left → say so, stop.
2. Compute file disjointness from ticket bodies and git history: extract the files/directories each ticket touches or names in its body, or from recent commits/runs for related tickets.
3. Identify which tickets can run in parallel worktrees without file conflicts (mutually disjoint file sets).
4. Suggest a recommended parallel grouping (or sequential) with a confirmation choice before generating the plan:
   - If two or more tickets are file-disjoint: recommend a parallel grouping (e.g. `parallel` or `parallel <N>`), list the proposed phases and tickets in each phase, and ask:
     - Parallel (recommended): generate the parallel plan with the suggested grouping
     - Sequential: plan one ticket per phase in board order
   - If tickets cannot run in parallel (only 1 eligible ticket, or tickets share files): recommend `sequential`, explain the file conflict or single-ticket constraint, and ask to confirm sequential planning.
   - Headless, chained or relay (or no interactive response): proceed with the recommendation without blocking.
   - Once confirmed, proceed with Plan below using the selected mode.

When `/gauntlet-plan` is invoked with explicit arguments (mode, count, or ticket IDs), adaptive suggestion is bypassed and the specified arguments are used directly.

### Legacy recovery (A162)

Read the saved `PLAN` as data, never execute the old script. Legacy means its
`mode` property is absent, whether its keys are bare or quoted JSON keys.
Only `/gauntlet-plan <mode> <IDs>` with explicit IDs can select recovery; the
existing mode/count grammar and default apply, with no new flag or RUN argument.
Before ordinary duplicate filtering, locate the one own open legacy run whose
remaining ticket IDs exactly match the selection. All selected tickets must pass
`ticket-meta pick`; show refused ownership and stop, never silently shrink the
selection. Keep the ordinary `planned in RUN-<id>` guard for modern plans.

| Recovery case | Decision |
|---|---|
| Explicit own legacy; pending and landed only | regenerate in place |
| Modern PLAN.mode present | skip; keep saved plan |
| Any active worker or in-flight stage | refuse; wait for completion |
| Implicit, ambiguous or mixed target | refuse; print explicit target command |
| Failed stage needing retry | refuse; existing retry flow first |
| Parked or unresolved replacement stage | refuse; resolve existing hold first |

Check the run ledger, chain records and worker state before writing: any `~`
stage, live worker, or uncertain liveness refuses recovery even with a stale
heartbeat. No worker is cancelled or replaced. A `!` stage needs the existing
documented retry flow (`RM add`, `chain plan`, old row linked to its retry),
outside this planning-only recovery; then rerun the planner with the pending
retry ticket IDs. Do not reset a failed row or replay it here. Preserve `?`
holds and `>` replacement history; unresolved holds/replacements refuse, while
a resolved replacement is followed to its existing pending successor exactly
once. Completed `x` stages are never included in the regenerated phases.

For ambiguous/mixed selections, list candidate runs and print one concrete
`/gauntlet-plan sequential <IDs>` per candidate using that run's actual remaining
ticket IDs (including any pending successor), not literal placeholders. No IDs
never opts into recovery. A failed/held/active target also gets that command plus
the blocker that must be settled first; do not imply rerunning it clears a hold.
If nothing remains, say so and leave the saved script untouched.

After the guards pass, back up the exact old `.workflow.js` beside it under an
unused backup name before replacing it. Keep the existing run file, worktree,
branch, stage IDs, codes, prompts, files, dependencies and landed history.
No `init`, `add`, `chain plan`, state reset, agent or dispatch in recovery.
Build remaining phases only from the existing pending stages, using the current
argument mode and existing dependency order; sequential holds one ticket,
parallel phases hold only file-disjoint stages and honor the cap. Preserve all
existing edges even when they force a narrower phase; refuse inconsistent or
cyclic records rather than inventing edges or missing stage codes/prompts.
Use the current template, fill only `meta` and `PLAN` (including normalized
`PLAN.mode`) from those records, and keep its compiled driver unchanged.
Validate the regenerated plan against the ledger and recheck liveness before
replacing the script; a changed ledger/worker state aborts without replacement.
Show the retained stages, phases, backup/script paths and `run it: /gauntlet-run
RUN-<id>` with the actual run ID. Planning ends here, with no dispatch. A second
call now sees a modern plan and skips it; it cannot repeatedly replace it.

**Plan** (`/gauntlet-plan [sequential|parallel] [N|max] [IDs]`) - no agent runs, no `chain dispatch`, no Workflow call:

For an eligible legacy selection, use Legacy recovery above and stop; steps
1-6 below create a new plan only.

1. When invoked without arguments, run Adaptive marathon-plan (F121) above: analyze eligible tickets from `ticket-meta pick`, compute file disjointness from ticket bodies and git history, identify tickets that can run in parallel worktrees without file conflicts, and suggest the recommended parallel grouping (or sequential) with a confirmation choice before generating the plan. When arguments are given, pick the tickets as [chain.md](chain.md) Step 1 (ids given: only those) and name each one's files. No ticket left → say so, stop.
2. `RM init TICKETS.md "<title>" "<ID>: <what>" ... "Test" "verify review bump commit
   push"` - one stage per ticket, then Test, then the final stage.
   Use `chain plan` for Test with a sweep prompt and `--after` listing every
   coding stage. Keep Test outside `PLAN.phases` and ticket triage. Numbers
   come from `init` (and `RM add` for a ticket found later), never by hand.
3. Phases follow the mode: sequential - one ticket per phase in pick order,
   each stage `--after` the previous; parallel - a ticket goes in the first phase after every phase holding a ticket
   that shares one of its files; one phase = file-disjoint tickets. Its stage
   is planned `--after` those earlier stages. For parallel N, split each group
   into chunks of at most N in board order; the next chunk is a new phase,
   with `--after` the shared-file stages and the last stage of the previous chunk.
4. Per ticket stage: its prompt file `.skillator/prompts/run-<0000>-s<n>.txt`
   (chain.md Step 1: the worktree paragraph, the Park paste-in above, an F
   ticket opens with "Load skillator:build-jarvis"; it commits as
   `<ID>: <what>` - the code does not exist until `chain plan`), then
   `RM chain plan <n> --tickets <ID> --files "<files>" --prompt-file <it>
   [--after <m>]` (mode `workflow`).
5. The script: copy `templates/marathon-workflow.js` (this skill) to the run
   file's own name with `.workflow.js` for `.md`, beside it; fill `meta` (name
   `marathon-RUN-<0000>`, one `Phase <k>` entry per phase - a ticket's
   implementer and verifier both run under it, no separate per-ticket Verify phase - then one last `Verify` entry, the closing verify-shifu pass (F213)) and
   `PLAN` (mode normalized as above, `sequential` when none; `runWorktree` = what `init` printed; per ticket: stage, code from
   `chain plan`, ID, files, Done line, the prompt file's text verbatim as a
   JS string); `owners` = the owner handles the command was given (F212), `[]` when none. Nothing below `PLAN` is edited.
6. Publish the plan (F284): run `RM publish RUN-<0000>` (PowerShell:
   `-Mode publish -Id RUN-<0000>`) to commit and push `TICKETS.md`,
   `.skillator/run-<0000>-<slug>.md`, and `.skillator/run-<0000>-<slug>.workflow.js`.
   On pull/merge, disjoint run/ticket additions merge as a union; if a remote run
   collides on `RUN-<old>`, the remote/receiving branch keeps its ID and the local
   run is renumbered to the next free `RUN-<new>` (renaming `.md`/`.workflow.js`,
   updating `PLAN.run` and `# RUN-<new> (was RUN-<old>)`, never dropping either
   side). Offline or without a remote, it commits locally and prints a note.
7. Show it: the run file's stages, each phase with its tickets, codes and files,
   tickets left out and why, the base agent count (an implementer and code
   reviewer per accepted ticket, with extra seats selected after build) plus the Verify phase's (F213: one verify-shifu verifier per planned ticket that lands in Coded), the
   script's path, and the line `run it: /gauntlet-run RUN-<0000>` with what runs
   it on this host: Claude Code `(Workflow tool)`; cursor `(Task tool, one Task
   per agent)`; antigravity/agy `(background subagents)`; codex `(subagents)`;
   muse `(child agents)`; pi, opencode, gemini `(in-session, phases in order;
   pi with the subagent extension: that)`. The script is written on every host.

### Before build: triage (F186)

Each gauntlet ticket stage gets a read-only triage before spec, dispatch or
build. Use the template's `triage(it)` prompt and `TRIAGE` schema on all hosts.
Read the ticket, Done line and planned files. Decide whether the work is worth
doing, bound its scope to the planned files, and assign a risk of `low`,
`medium` or `high`. A missing or malformed response is retried as triage or
reported as incomplete. It never authorizes dispatch.

For each result, check its stage and ticket against the plan and the current
board owner. Record the verdict in that stage's Chain block before dispatch:

```sh
RM chain triage 66 ACCEPT medium "Export columns and encoding" "Matches the documented export contract"
```

PowerShell: `-Mode chain -Action triage -N 66 -Verdict ACCEPT -Risk medium
-Scope "Export columns and encoding" -Why "Matches the documented export contract"`.
The stage's `tickets:` identifies the ticket. `triage: <verdict> <risk>`,
`triage-scope:` and `triage-why:` are its metadata. Scope and reason are
nonblank single lines of up to 500 characters. Reuse the recorded result on
resume. Replaying the same record is safe. A replacement stage gets fresh triage.

- **ACCEPT**: dispatch only when eligible under the normal chain rules.
  Pass the recorded scope and risk to the implementer and verifier.
- **NEEDS-INFO**: require a genuine owner decision. If `parked.stop` is
  anything other than `none`, use the existing immediate stop. Otherwise use
  `RM park` with the stage, ticket and existing parked payload (including the
  gated files and what the decision blocks). Then record NEEDS-INFO with
  `chain triage` (which sets the stage to `?`) and mark the ticket blocked
  with its RUN/Q reference as under Park above. A resume after parking can
  reuse the Q. Continue with independent work and use the existing end batch.
- **REJECT**: record the reason with `chain triage`. It terminates the stage
  as `-`, with no build, retry, merge or landed SHA. Leave the ticket open
  for the owner to revisit. Later gauntlet phases may advance past the
  rejected stage's scheduling edge.

### Measure each model call (F189)

Measure every triage, build, reviewer and commit seat, including failed calls and
every resumed build call for fixes or commits. Use the run file path printed
by Relay resume (the ledger, not the stage worktree).

For each host delegate call (or in-session seat), run the first command just
before invoking it, then finish it as soon as it returns. Save the printed ID.

```sh
node "<relay-morpheus>/hooks/gauntlet-usage.mjs" start "<run-file>" <stage> build
node "<relay-morpheus>/hooks/gauntlet-usage.mjs" finish "<run-file>" <stage> <id> tokens <amount>
```

Use the role name (for example, `triage`, `code-review`, `build-fix` or
`build-commit`) and a new start ID for each invocation. Use `usd <amount>`
if the host reports the actual call's USD charge, otherwise use
`tokens <amount>` for the host-reported call total or the sum of explicitly
reported non-overlapping token counts. If the host exposes neither, omit
both arguments. Never use generated response prose, prices, quota deltas,
or session totals that include other work. For a cumulative per-delegate
counter, use the before/after difference only for that delegate's isolated call.
If usage becomes available afterward, repeat finish with the reported amount.
If a call cannot be observed to return, keep its start in the ledger and start
its retry with a new ID. When Relay is writing the ledger, retry the recording
operation after its lock clears, never the model call.

The Workflow template measures each individual Workflow agent call internally.
Pass a fresh unique alphanumeric or hyphenated `usageId` for each Workflow
triage or review call. Save the returned JSON array to a file and persist its
`seatUsage` rows before processing verdicts:

```sh
node "<relay-morpheus>/hooks/gauntlet-usage.mjs" record "<run-file>" "<workflow-result.json>"
```

The schema response exposes no metering. When the host separately reports
usage for an individual Workflow agent call, apply it with `finish` using
the record's stage and ID. The host-side builder is measured with start and
finish on every turn. Use a fresh result file for each invocation so a retry of
the recorder can replay that result without duplicating rows.

### After build: deterministic checks (F187)

Follow chain.md Step 3 for evidence, focused retests and worktree safety.
Keep the required gate below. Require the exact test command and pass/fail counts.
At dispatch, tell the builder to return after implementation and local tests,
before review or commit. Keep its session ID and the full pre-build HEAD SHA
in the stage's In-flight block. Start from a clean stage worktree, apart
from Relay's ticket status updates. Keep the session ID in the `run:`
line. Use a resumable delegate where available, or keep the build in the
orchestrator session where the host cannot resume a delegate. Handle an
immediate stop from the builder before launching checks.

The orchestrator runs the gate itself from the stage worktree:

```sh
node "<relay-morpheus>/hooks/gauntlet-checks.mjs" "<stage-worktree>" "<run-ledger-directory>/reports/checks/<RUN-id>-s<stage>"
```

The repo can configure `.skillator/checks.sh`, `.skillator/checks.ps1`, or both,
with lint, type checks and tests. The script must exit nonzero on failure.
Windows prefers PowerShell and uses `sh.exe` (Git for Windows) for the shell
fallback. Other hosts prefer `sh` and use `pwsh` for the PowerShell fallback.
Use the same log directory throughout a stage, including on resume. The
command prints the recorded JSON and stores it in `result.json` beside the
attempt logs. Read the record even when the process exits nonzero.

- **pass** or **skip**: route review below. Skip means neither script was
  configured when checks began.
- **retry**: resume the same builder with the last log path and the relevant
  failure output. Ask it to fix the failure and return before review or commit. Run the
  gate again only after that work returns.
- **blocked**: after the third failure, retain the last log and the gate
  record, mark the stage `RM stage <n> '!'` (PowerShell `-Mode stage -N <n>
  -State '!'`), and use `ticket-meta block <ID> "checks failed after three
  attempts; see <last-log-path>"`. Report the log path.
  Skip review, merge and automatic retry of this stage. An owner-directed
  replacement stage uses its own log directory.

Only the orchestrator's recorded pass or skip admits review. A missing or
unreadable gate result leaves the stage in flight until the command failure
is diagnosed. Apply the same gate to newly planned replacement stages.

### After checks: route reviewers (F188)

With the builder paused, run this against the gate log directory from F187:

```sh
node "<relay-morpheus>/hooks/gauntlet-review.mjs" "<stage-worktree>" "<pre-build-head>" "<run-file>" "<stage>" "<gate-log-directory>"
```

The hook reads the recorded ACCEPT risk and the actual staged, unstaged, and
untracked paths. It records the stage, base, risk, files, and seats as
`reviewers:` JSON in the Chain block before dispatch. If the ledger is
locked by a Relay update, rerun after that update completes. Use the JSON
printed by the hook for review on every host.

| Evidence | Seats and build-jarvis roles |
|---|---|
| Every diff | Code review at `build`, raised to `deep` for high risk or a security touch |
| UI files | Add `design-arwen` at `deep` for design judgment and `a11y-toph` at the code verification tier |
| Auth, external input handling, crypto, or secrets | Add defensive `security-review` at `deep` |

UI detection uses UI file extensions and path conventions. Security detection
uses path names and common changed API markers. On a naming convention the
hook misses, identify the affected surface during code review and request the
specialist seat before approval. High triage risk raises verification even for
a plain diff. Resolve the selected tiers through
[build-jarvis's tier table](../../build-jarvis/SKILL.md) and
`PLATFORMS.md` §Role tiers (from `../` or `../../` of the skill folder), using the
local model mapping if present. Give each read-only reviewer the Workflow template's
`verify(it, { report, gate, route }, seat)` prompt and `REVIEW` schema.

Collect every seat's result. An explicit `CHANGES` goes back to the same
builder with the seat's findings. After the builder returns, run the F187 gate
again, recompute and record routing, and rerun review on the revised diff.
An absent or malformed result requires completing that review before landing.
Handle any immediate stop as above. Once all seats approve, resume the same
builder to commit the reviewed diff without changing it. If pre-commit work
changes the diff, run the gate and review again before committing. Compare the
committed changes to what was reviewed and supply the actual commit SHA to
the landing step. Use the code review result for Done evidence and parking.

### After the last phase: verify-shifu (F213)

Once per gauntlet run, after the final stage's landing (`RM land <n> --finish`:
the run is merged into main, code and board in one checkout) and before the
push question. `/pending-sentinel` has no such pass. It never gates: a FAIL or
OWNER is reported and the push is still asked.

1. From the main checkout: `node <skills>/tickets-zordon/scripts/shifu.mjs
   select verify <every ticket ID in `PLAN.phases` whose stage landed>` - the
   run's PLAN tickets only. A landed stage's ticket that is not in PLAN (an
   owner-directed replacement stage, step 4 of the Run) is not selected: list it
   in the end report as not verified (not in plan). Verify only the selected
   `tickets` whose `state` is `Coded` - what this run built and moved to
   Coded. List the others (already verified Testing rows, and the `unavailable` IDs) in
   the end report as not verified, with their state. None in Coded: skip
   steps 2-3 and still write the report with `results: []`.
2. One fresh verifier per ticket, read and run tests only - never an edit, a
   commit or TICKETS.md: `Workflow({scriptPath, args: {shifu: true, repo: <main
   checkout>, tickets: [{ticket, row}], models, usageId}})`, `row` being the
   ticket's `line` from step 1. It returns `{stage, id, verdict, evidence,
   checks, seatUsage}` per ticket; a verifier that returned nothing usable is
   `FAIL`. A ticket passed in that is not in PLAN gets no verifier: its row has
   `verdict: null` and `not verified (not in plan)` - list it so, never record
   it with `ticket-meta verify` nor put it in the report's `results`. Record
   `seatUsage` as **Measure each model call** says. A saved plan whose driver
   precedes F213 runs through the temporary copy of Run step 2.
   Without the Workflow tool: the template's `shifuPrompt(it)` text through the
   host's delegate, one per ticket, asking for a single `SHIFU: <json>` line
   matching `SHIFU`; no delegate - check each ticket yourself in turn under the
   same read-only rule and say so.
3. Record each verdict: `ticket-meta verify <ID> pass|fail|owner <evidence>` -
   one line, no parentheses or asterisks (strip any the verifier wrote). PASS
   and OWNER move the ticket to Testing with a `[verified: PASS|OWNER <date>]`
   tag; FAIL moves it back to In progress (tag `[verified: FAIL <date>]`).
4. Read the states back (`select verify <IDs>` again), write
   `{command:"verify-shifu", deep:false, unavailable, results:[{id, verdict,
   previous:"Coded", state, evidence, checks}]}` to a JSON file in the host's
   temp directory outside the repository, then from the main checkout `node
   <skills>/tickets-zordon/scripts/shifu.mjs report <run.json>` - it prints the
   HTML report's path.
5. The end report carries one line, before the push question:
   `verify-shifu: <n> verified - <p> PASS, <f> FAIL, <o> OWNER - report: <path>`.

**Run** (`/gauntlet-run [RUN id] | [sequential|parallel] [N|max] [IDs]`):
a RUN id runs as saved; mode/count/IDs plan as Plan above, show it, then run
without a pause. A mode or count beside a RUN id: the saved plan fixes its
shape, stop. Nothing typed: one open planned run runs; two or more are listed
and stop; none plans every open ticket sequentially and runs.

1. `RM resume <id>`; the script is the run file's name with `.workflow.js`.
   A missing script → say `/gauntlet-plan` writes it, stop. Read PLAN as text
   first: a missing `mode` property means a pre-F112 plan; follow Legacy recovery
   (A162), printing a concrete `/gauntlet-plan <mode> <IDs>` command for its
   remaining tickets, and stop before any dispatch. Quoted keys count too.
2. Phase by phase, in order, skipping a phase with no pending work:
   `RM chain decide`; use no RELAY_CHAIN_PARALLEL for sequential,
   `RELAY_CHAIN_PARALLEL=<stages in the phase>` for parallel,
   `RELAY_CHAIN_PARALLEL=<N>` for parallel N. A non-empty `PLAN.owners` (F212): every `chain next`, `chain plan` and `chain dispatch` gets `SKILLATOR_PICK_OWNERS=<those handles>` for that one call - sh `SKILLATOR_PICK_OWNERS=@h sh relay-morpheus.sh chain next`; PowerShell set, run and remove in one command line, `$env:SKILLATOR_PICK_OWNERS='@h'; <the chain call>; Remove-Item Env:SKILLATOR_PICK_OWNERS` - never set for the session (it leaks into later runs, or is lost when a tool call gets a fresh shell); it is cleared when the run ends. Without it those stages are `IDLE <n> owned`; say whose tickets run on that permission. Plan and dispatch leave those tickets out of their claim: they keep their owner. For pending stages without
   recorded triage, call `Workflow({scriptPath, args: {phase: <k>, triage: true, usageId,
   stages: [<pending n>, ...]}})` and record every result as described above.
   For a modern saved plan with a driver preceding F186, F187, F188, F189 or F213, execute a temporary copy
   combining its unchanged `meta` and `PLAN` with the current template's driver
   below the `nothing below is edited per run` marker. Keep the saved plan intact.
   A plan saved before F213 has no `Verify` entry in `meta.phases`: the copy
   appends `{ title: 'Verify' }` to its `meta.phases` (the copy only, never the
   saved plan), so the closing verify-shifu pass has its phase.
   Then, for each eligible ACCEPT stage, `RM chain dispatch <n> --driver
   @<sid> --owner workflow` (`ticket-meta session`) - the row goes `~` and the prompt into the run
   file **before** the agent exists. Note the worktree each names (stderr
   `stage <n> works and commits in: <path>`; none = the run worktree), flip
   its ticket `[~]` (`RM board <ID> '~'` - it claims an unowned ticket to
   you, as `ticket-meta start` does (F106); a picked `[!]` row first takes
   `ticket-meta unblock <ID>` - `[!]` -> `[~]` is not drawn - then the flip). Call
   `Workflow({scriptPath, args: {phase: <k>, prepare: true, accepted, worktrees}})`
   with the successfully dispatched stages. The result supplies their build
   prompts without starting agents. Use a resumable Claude Code Agent for
   each builder and keep its ID for the checks loop above. Run the gate with
   the host shell between builder turns. Call Workflow again with
   `{phase: <k>, accepted, worktrees, checked, models, usageId}` after running the route
   hook. Include only eligible stages in `accepted`. Each `checked[n]` is
   `{report: <builder report>, gate: <recorded JSON>, route: <routing JSON>}`.
   Pass the resolved `{build, deep}` model slugs in `models`. A returned
   `changes` list contains findings to send to the same builder. A null
   verdict with no changes means review remains incomplete. Skip the review
   call when no stages qualify.
3. Land each approved row as chain.md Step 3 (a `parked` verdict → Park first,
   a `stop` other than `none` → that stop, now): review, `RM chain merge <n>`
   for a stage worktree, `RM stage <n> x workflow <sha>`, `ticket-meta coded <ID>` with `SKILLATOR_MODE=workflow TEAMS_STATUS_POSTS=off` for that one call (the stamp says workflow as `RM board` did, and landing posts nothing to Teams; PowerShell: set both, run, remove both in one command line) -
   `sh <skills>/tickets-zordon/scripts/ticket-meta.sh coded <ID>`, PowerShell
   `<skills>/tickets-zordon/scripts/ticket-meta.ps1 coded <ID>` (it edits
   the main checkout's board from any worktree, as `RM board` does). The ticket goes to Coded `[c]`,
   never done `[x]`: the closing verify-shifu pass selects it; PASS and OWNER move it
   to Testing `[%]` with a `[verified:]` tag, FAIL back to In progress `[~]`; done
   stays a separate close (a live test or a `--no-live` reason, F207).
4. An owner-directed replacement stage (`RM add`, `chain plan`) gets fresh
   triage and the same build, gate and review loop. Keep the saved script intact.
5. After the coding phases, resolve the end batch and any new coding work.
   When Test is next, run Landing step 1 before marking Test in flight.
   Complete Test as in step 2. At `FINAL`, mark the final stage in flight,
   finish review and bump, then run `RM land <n> --finish`. Ask separately before pushing - headless: `push: waiting for the owner`. After `--finish` and before the push question: **After the last phase: verify-shifu** above, once; its line goes in the end report.

### Run without the Workflow tool

Cursor, antigravity/agy, codex, muse, pi, opencode and gemini run the same
`.workflow.js` plan with their own delegate. Every host here is **inferred**
(PLATFORMS.md) until a recorded run.

| Host | Delegate (`--owner`) | Driver tag |
|---|---|---|
| cursor | the Task tool, one Task per agent (`task`) | `@cu-<6>` |
| antigravity/agy | background subagents (`subagent`) | `@agy-<6>` |
| codex | subagents (`subagent`) | `@cx-<6>` |
| muse | child agents (`subagent`) | `@mu-<6>` |
| pi | the subagent extension when installed (`subagent`), else in-session (`session`) | `@pi-<6>` |
| opencode | in-session (`session`) | `@oc-<6>` |
| gemini | in-session (`session`) | `@gm-<6>` |

`<6>` = the first six chars of the session id or, with none readable, of
`date +%s`.

1. `RM resume <id>`; read the `.workflow.js` beside the run file **as data**:
   `meta.phases` and `PLAN`. Never execute it (its tail throws without `args`).
   A missing script → say `/gauntlet-plan` writes it, stop. Read PLAN as text
   first: a missing `mode` property means a pre-F112 plan; follow Legacy recovery
   (A162), printing a concrete `/gauntlet-plan <mode> <IDs>` command for its
   remaining tickets, and stop before any dispatch. Quoted keys count too.
2. Phase by phase, in order, skipping a phase with no pending work:
   `RM chain decide`; use no RELAY_CHAIN_PARALLEL for sequential,
   `RELAY_CHAIN_PARALLEL=<stages in the phase>` for parallel,
   `RELAY_CHAIN_PARALLEL=<N>` for parallel N. A non-empty `PLAN.owners` (F212): every `chain next`, `chain plan` and `chain dispatch` gets `SKILLATOR_PICK_OWNERS=<those handles>` for that one call - sh `SKILLATOR_PICK_OWNERS=@h sh relay-morpheus.sh chain next`; PowerShell set, run and remove in one command line, `$env:SKILLATOR_PICK_OWNERS='@h'; <the chain call>; Remove-Item Env:SKILLATOR_PICK_OWNERS` - never set for the session (it leaks into later runs, or is lost when a tool call gets a fresh shell); it is cleared when the run ends. Without it those stages are `IDLE <n> owned`; say whose tickets run on that permission. Plan and dispatch leave those tickets out of their claim: they keep their owner. Triage each pending stage with
   no recorded triage through the host's delegate, or in-session when none is
   available. Ask the triager for a single `TRIAGE: <json>` line matching
   `TRIAGE` and record it using the shared triage instructions above. Then, for
   each eligible ACCEPT stage, `RM chain dispatch <n> --driver
   <the Driver tag from the table> --owner <delegate>` - the row goes `~` and
   the prompt into the run file **before** any agent exists. Note the worktree each names, flip its
   ticket `[~]` (`RM board <ID> '~'`; a picked `[!]` row first takes `ticket-meta unblock <ID>` -
   `[!]` -> `[~]` is not drawn - then the flip).
3. Measure every delegated or in-session seat as described in **Measure each model call**, including triage and builder resumes. Per ticket, through the delegate: the implementer gets the stage prompt (the
   In-flight block's text, with the recorded scope, risk, and stage worktree
   when one was named - the same text `implement(it)` builds); on its
   return follow the shared checks and reviewer routing above. Dispatch every
   recorded seat through the host delegate with its resolved tier. Ask it
   for a single `REVIEW: <json>` line matching the template's `REVIEW` schema.
   A host with parallel delegates runs a phase's tickets
   at once (cursor: several Task calls in one turn; agy/codex/muse: one
   subagent per ticket); phases stay serial everywhere. Write the delegate's id
   (Task id, subagent name, child id) into each In-flight block's `run:` line;
   none → `run: <delegate>`. The mode is the phase shape: a delegate host runs
   a phase's tickets at once; an in-session host runs them one after another
   and says so in the first line when the plan is parallel.
4. **No delegate** (pi without its extension, opencode, gemini): the session
   builds, runs the gate, and takes each recorded reviewer seat as a
   read-only pass. Record any model substitution and return to the same
   build context for corrections. `run: in-session`.
5. Landing: step 3 of the Run above, with the landing owner the host's
   delegate value from the table - `RM stage <n> x <delegate> <sha>` (`task`,
   `subagent` or `session`), never `workflow`.
6. A verification failure that a later phase waits on (`BLOCKED`): its retry is a new
   stage (`RM add`, `chain plan`) triaged first. On ACCEPT, dispatch with the host's delegate from the
   table, or on a host with no delegate `RM chain dispatch <n> --driver <its
   tag> --owner session` (row `~`, prompt on disk) before its work starts
   in-session - the saved
   script is not edited mid-run.
7. The end batch, the final stage and the push: step 5 of the Run above,
   unchanged - the verify-shifu pass through this host's delegate, as its section says.
