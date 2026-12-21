## Workflow mode — working the board in one call

Dynamic workflows let you write a script that orchestrates many agents
deterministically: real control flow, structured results, a resumable run. Same
board as plain dispatch, scripted.

**Ask the mode once before a sweep.** When this cycle has 4+ open tickets to
work, or the tickets are a sweep, settle how they run before the first `[~]`
flip or dispatch:

| Mode | What runs | Fits |
|---|---|---|
| **single** | One dispatched agent works the cycle's tickets in order — never the main session | Tightly coupled tickets, tickets sharing files |
| **per-task** | Plain dispatch: one agent per ticket, all in one message (above); same-file tickets stay one item | Independent tickets — the usual pick when nothing else fits |
| **workflow** | The script in "The shape" below; no `Workflow` tool → the host's parallel delegate, never claimed as a `Workflow` call | 4+ independent tickets or a sweep — costs the most tokens |

A sweep reached through relay-morpheus also offers **marathon** (its
`references/marathon.md`): the staged form of workflow that keeps going across
sessions.

Ask once: all three modes, your recommendation first (`AskUserQuestion`; no
such tool → a numbered list). Then **end your turn** — no `[~]` flip, no
dispatch, until the user answers. No question when the user already named a
mode ("ultracode", "use a workflow", "fan out agents", "one agent per ticket",
"single agent") — use it. No question when the mode was already answered this
turn (by the user, or by relay-morpheus's `references/marathon.md` entry) —
don't re-ask. No question when the run is headless, chained or inside a relay —
take your recommendation, capped at per-task unless the user named workflow,
and log `Ruling: mode <m> - <why> - <cost if wrong>`. Unasked, the most you
pick is per-task.

**`F` tickets in the sweep still go to ONE build-jarvis pass**, handed the
sweep's answer as a named mode, so the user is asked once.

**Recommend workflow when any of these hold:**

- **4+ open tickets** to work in this cycle (real fan-out).
- The tickets are a sweep — the same change across N files, an audit, a codemod.
- You want each fix **adversarially verified** before flipping it to `[x]`.
- The user asked: **"ultracode"**, "use a workflow", "fan out
  agents", "orchestrate this with subagents".

**Stay with plain dispatch when:** 1-3 tickets (no question — per-task, as
today), tickets needing your judgement between them, or a host with no
`Workflow` tool. Off `claude-code`, workflow mode
is a *pattern* — emulate it with the host's parallel delegate mechanism and don't
claim a `Workflow` call happened. See `WORKFLOW.md` beside the installed skills
for the host table.

**Never start a workflow the user didn't opt into.** A workflow can spawn dozens
of agents; if the board is big and they didn't ask, say what it would cost first.

**Several workflows in a row, each starting the next with a usage hold** —
"work every open ticket in staged workflows, keep going" — is `relay-morpheus` →
`references/chain.md`; the board rules on this page do not change there.

### The shape

Scout inline first — read `TICKETS.md`, pick the tickets for this cycle, group
same-file tickets into one item, **and tier each one** — then pass that list as
`args` and let the script fan out. `pipeline()` is the default: ticket B is being
verified while ticket C is still being fixed.

#### Tier every ticket during the scout

A flat `model:` across the fan-out is the expensive mistake this section exists
to prevent: it pays deep-tier price for one-line fixes, or hands a contract
change to a cheap model that burns 3× the turns and fails anyway. **The scout
assigns a tier per ticket per seat** — you have already read the ticket, so
grading it costs nothing extra — and the script reads that off the item.

Grade the *fix* seat from the ticket's own text, using `PRACTICE.md` §4 and
`practice/task-loop.md` — the same table, applied per ticket:

| The ticket reads like | fix | verify |
|---|---|---|
| One file, mechanical, the change is named in the ticket | cheap | build |
| 1-2 files, complete spec, nothing to decide | cheap | build |
| Several files, integration or a shared contract | build | build |
| Cause unknown, design judgement, or "sweep every X" | deep | deep |
| Concurrency, auth, money, or a contract others depend on | build | **deep** |
| Re-run + grade a result against a written contract | — | **deep** |

Two rules that override the table:

- **build is the floor for any verify seat**, and for any fix seat whose ticket
  is prose rather than a named change. Turn count beats token price — a cheap
  model on under-specified work costs more, not less.
- **A `[!]`/`[>]` ticket is not tiered, it is not dispatched.** Tiering a ticket
  nobody can work is the cheapest agent of all to skip.

**`F` tickets in a workflow:** run ONE `skillator:build-jarvis` pass for all of
them first (grade + design, one task block per ticket) and take its grade line
as each item's tiers. The item's fix prompt is that ticket's task block plus the
design file path: the item agent is the build seat only — it does not load
build-jarvis, regrade, or verify its own work. The verify seat is unchanged.

Say the tiering out loud before the call — one line per ticket, `id fix/verify` —
so the user can overrule a grade before it costs anything. Slugs below are Claude
Code's; on another host substitute that host's column from `PLATFORMS.md`
§ Role tiers, and record the substitution.

```js
export const meta = {
  name: 'work-tickets',
  description: 'Fix and verify each open ticket, one agent per ticket',
  phases: [{ title: 'Fix' }, { title: 'Verify' }],
}
const VERDICT = { type: 'object', properties: {
  id: {type: 'string'}, passed: {type: 'boolean'}, why: {type: 'string'} },
  required: ['id', 'passed', 'why'] }

// Tier -> slug for this host. One place to change when the host changes.
const M = { cheap: 'sonnet', build: 'opus', deep: 'opus' }

// Never a literal model: the scout put a tier on every item, and an item
// missing one is a scouting bug, not a reason to guess a default.
const tier = (t, seat) => M[t[seat]] || (() => { throw Error(`${t.id}: no ${seat} tier`) })()

const results = await pipeline(
  args,          // [{id: 'B3', title: '…', fix: 'cheap', verify: 'build'}, …]
  t => agent(`Fix ticket ${t.id}: ${t.title}. Report what you changed and how ` +
             `you verified it. Note any unrelated problems you hit.`,
             { label: `fix:${t.id}`, phase: 'Fix', model: tier(t, 'fix') }),
  (fix, t) => agent(`Ticket ${t.id} — "${t.title}". An agent reports: ${fix}
` +
                    `Verify against the repo. Default to passed=false if unproven.`,
             { label: `verify:${t.id}`, phase: 'Verify', schema: VERDICT,
               model: tier(t, 'verify') })
)
return results.filter(Boolean)
```

### Rules that don't bend

- **The workflow never edits `TICKETS.md`.** Agents report; the main session
  flips statuses after the call returns. Concurrent writes to the board is
  exactly how tickets get lost.
- **Flip to `[~]` before the call, to `[x]`/`[!]` after** — from the returned
  verdicts, not from optimism. `passed: false` → the ticket stays open, and its
  `why` goes on the line or becomes a new `A` ticket.
- **Same-file tickets are one item**, not two — group them when you build `args`,
  or give them `isolation: 'worktree'` if they must run apart.
- **Anything an agent finds along the way goes through the gate**, same as
  anywhere else. Ask for findings in the fix prompt, then log the ones that name
  a change — not one row per report. Fan-out is where boards inflate: N agents
  reporting the same neighbourhood produce N rows for one defect unless someone
  reads them together.
- **A `null` result means the agent died or was skipped.** `.filter(Boolean)`,
  then leave that ticket `[~]` and say so — never silently drop it to done.
- **Say what you dropped.** Capping the cycle at N tickets is fine; reporting it
  as "worked the board" when 12 were open is not.
