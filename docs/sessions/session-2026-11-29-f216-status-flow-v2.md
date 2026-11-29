grade: architectural · critical yes (changes the TICKETS.md status format that every board reader and the gauntlet depend on) · design deep=fable · build build=opus · verify deep=fable, held · ceremony full · ui none · mode per-task (asked) · usage 5h 5%

# F216 - Status flow v2: the `[c]` coded box, and ticket-meta refusing every move the flow does not draw

```
PLATFORM:     Claude Code (Windows 11, Git Bash + Windows PowerShell 5.1)
GRADE:        architectural · critical yes (changes the TICKETS.md status format that every board reader and the gauntlet depend on) · design deep=fable · build build=opus · verify deep=fable, held · ceremony full · ui none · mode per-task (asked) · usage 5h 5%
DESIGN_MODEL: claude-fable-5-2
BUILD_MODEL:  opus (one fresh implementer per task, tasks 1-5 serial - one agent at a time)
```

## GOAL

One status flow, drawn once in `docs/status-flow.json`, enforced by `ticket-meta` in both ports from one table: a new box `[c]` coded between in progress and verified, every landing `[~] -> [c]`, verify-shifu ruling on `[c]`, and every move the flow does not draw refused with a message naming the allowed boxes - with every board reader showing `[c]`.

## What was found (facts the design stands on)

- `docs/status-flow.json` holds **nodes only** (13 nodes, no `edges` key; 1022 bytes, untracked). The editor's `DEFAULT.edges` (`docs/status-flow-editor.html:145-175`, 25 edges) are the drawn flow. Task 1 writes those edges into the JSON. See open question Q1.
- The board today: 76 rows `[%]`, 71 `[v]`, 7 `[~]`, 3 `[ ]`, 1 `[>]`, 232 `[x]`, 5 `[-]`, no `[?]`, no `[!]`. F212 and F213 sit at `[%]` with the landing note.
- Status moves today, `ticket-meta.sh` (ps1 mirrors each): `decide` from any box (`:917`); `decided` `[?] -> [ ]` only (`:923`); `testing` from any box (`:931`); `tested` from `[%] [v] [^]` (`:945`); `live` from `[%] [v] [^]` (`:981`); `done` from any box but `[-]` (`:1003`); `verify` from `[%] [v]`, FAIL and OWNER -> `[%]` (`:1026`, guard `:420`); `block` / `defer` from any box but `[x] [-]` (`:1039`, `:1048`); `status` `[ ] [!] [>]` among themselves (`:1057`, guard `:412`); `unblock` `[!] -> [ ]` (`:1075`); `start` `[ ] -> [~]` (`:1083`); `assign` any box -> `[ ]` (`:741`, the reopen).
- A second board writer exists: `relay-morpheus.sh board <ID> <mark>` (`plugin/skills/relay-morpheus/hooks/relay-morpheus.sh:877-883`, ps1 `:1740`) flips any box to any of `' ' ~ x ! ? % > -` with no flow check. `chain.md:152-155` lands a passed stage with it (`[x]`). See Q3.
- There is no `ticket-meta cancel`; cancelling is a tickets-zordon hand edit.

## REQUIREMENTS

- R1. A new box `[c]` named `coded` exists; ticket-meta writes it with `coded <ID>`, only from `[~]`.
- R2. Every landing (gauntlet, pending-sentinel / chain, build-jarvis, normal work) moves `[~] -> [c]` with `ticket-meta coded <ID>`.
- R3. `verify <ID> pass|fail|owner <evidence>` works on `[c]` only: PASS -> `[v]`.
- R4. `verify` FAIL -> `[~]`, always, no cap.
- R5. `verify` OWNER -> `[%]`.
- R6. `testing <ID> <test>` moves `[v] -> [%]` (and on `[%]` replaces the note); refused from every other box.
- R7. `live <ID> @tester` moves `[%] -> [^]` and `[v] -> [^]` (on `[^]` it changes the tester).
- R8. `tested <ID> pass --no-live system-test|not-possible` moves `[%] -> [x]`; `tested <ID> pass` moves `[^] -> [x]`.
- R9. `tested <ID> fail` moves `[%] -> [~]` and `[^] -> [~]`.
- R10. `decide <ID> @who` works from `[ ]` or `[~]` (on `[?]` it changes the decider); refused elsewhere.
- R11. `decided <ID>` returns the ticket to the box it came from; the origin is recorded on the line.
- R12. `unblock <ID>` -> `[ ]`.
- R13. ticket-meta refuses every move the flow does not draw (verified -> done, done from `[ ]` or `[~]`, verified -> in progress, block / defer / decide / testing from other boxes); each refusal names the allowed boxes.
- R14. `docs/status-flow.json` is the source of truth: a test fails when its edges and ticket-meta's allowed moves differ.
- R15. The sh and ps1 ports allow exactly the same moves (one table, printed by both, compared by the test); selftests cover every arrow in both ports.
- R16. Every board reader learns `[c]`: ticket-meta sh/ps1 (`pick`, `reconcile`), pending sh/ps1, check-tickets, next-id, the board page, queue-jarvis, sync / reconcile, verify-shifu `select`, holo, Teams status posts, the ops board pane and TUI including the F215 insights, the Legend line.
- R17. No ticket already sitting in a box becomes unmovable; migration is stated.
- R18. F213's landing mark becomes `[c]`: the gauntlet's landing call and its closing verify-shifu pass use `coded` and select `[c]`.

## APPROACHES

- A. **Per-command lists, as today.** Each command keeps its own `NEED_MARKS`; a hand-kept `flow` printout beside them. Smallest diff; the printout and the enforcement can drift, so the R14 test would prove the printout, not the behaviour.
- B. **One embedded table per port, enforced and printed from the same rows.** `FLOW_TABLE` (rows `key|from|to`) sits in each script; `edit_line` / `Edit-Line` refuse a keyed move whose box is not a `from` of that key; `ticket-meta flow` prints the rows. A node test compares sh output, ps1 output and the JSON edges. No new runtime file.
- C. **One shared data file** (`status-flow.tsv` beside the scripts) read by both ports at run time. One copy, but every status command then depends on a sibling file being installed and readable, and a missing file stops the board.

## CHOSEN

**B** - the table that is printed is the table that is enforced, so the R14 test checks behaviour by construction; port drift is caught by one byte compare; nothing new has to be installed. Cost against C: the 35 rows exist twice (sh, ps1), kept equal by the test.

## DESIGN

### 1. The transition table - the single contract

`ticket-meta flow` prints exactly these 35 rows, tab-separated `key<TAB>[from]<TAB>[to]`, in this order, in both ports. A row with `from = to` means the box stays and the line changes (a note, a tester, a decider).

| key | from | to | what |
|---|---|---|---|
| `start` | `[ ]` | `[~]` | work begins |
| `coded` | `[~]` | `[c]` | landing (new command) |
| `verify pass` | `[c]` | `[v]` | verify-shifu PASS |
| `verify fail` | `[c]` | `[~]` | verify-shifu FAIL, no cap |
| `verify owner` | `[c]` | `[%]` | only a human check is left |
| `testing` | `[v]` | `[%]` | dev-team testing |
| `testing` | `[%]` | `[%]` | replace the `(testing: ..)` note |
| `live` | `[v]` | `[^]` | to a live tester |
| `live` | `[%]` | `[^]` | to a live tester |
| `live` | `[^]` | `[^]` | change the live tester |
| `tested pass --no-live` | `[%]` | `[x]` | dev-team close with the reason |
| `tested pass` | `[^]` | `[x]` | the live tester's pass |
| `tested fail` | `[%]` | `[~]` | |
| `tested fail` | `[^]` | `[~]` | |
| `done --no-live` | `[%]` | `[x]` | same edge as `tested pass --no-live`, plus tag and Done note |
| `done` | `[^]` | `[x]` | same edge as `tested pass`, plus tag and Done note |
| `done` | `[x]` | `[x]` | add or replace the Done note on a closed ticket |
| `decide` | `[ ]` | `[?]` | |
| `decide` | `[~]` | `[?]` | writes `[decide-from: ~]` |
| `decide` | `[?]` | `[?]` | change the decider |
| `decided` | `[?]` | `[ ]` | no `[decide-from: ~]` on the line |
| `decided` | `[?]` | `[~]` | `[decide-from: ~]` on the line |
| `block` | `[ ]` | `[!]` | |
| `block` | `[~]` | `[!]` | |
| `block` | `[!]` | `[!]` | replace the `(blocked: ..)` note |
| `defer` | `[ ]` | `[>]` | |
| `defer` | `[>]` | `[>]` | replace the `(deferred: ..)` note |
| `unblock` | `[!]` | `[ ]` | |
| `status pending` | `[!]` | `[ ]` | the ops board's guarded unblock |
| `status pending` | `[>]` | `[ ]` | un-defer |
| `status blocked` | `[ ]` | `[!]` | |
| `status blocked` | `[!]` | `[!]` | replace the reason |
| `status deferred` | `[ ]` | `[>]` | |
| `status deferred` | `[>]` | `[>]` | replace the reason |
| `hand cancel` | `[ ]` | `[-]` | no ticket-meta command: the tickets-zordon hand edit, listed so the table equals the drawing |

The 22 distinct box moves in it (`from != to`) are exactly the drawn flow with its two step nodes (`+`, `P?`) folded away: `[ ]->[~]`, `[~]->[c]`, `[c]->[v]`, `[c]->[~]`, `[c]->[%]`, `[v]->[%]`, `[v]->[^]`, `[%]->[^]`, `[%]->[x]`, `[^]->[x]`, `[%]->[~]`, `[^]->[~]`, `[ ]->[?]`, `[~]->[?]`, `[?]->[ ]`, `[?]->[~]`, `[ ]->[!]`, `[~]->[!]`, `[ ]->[>]`, `[!]->[ ]`, `[>]->[ ]`, `[ ]->[-]`.

Not in the table, unchanged by F216: `assign` (ownership; it still sets the box to `[ ]` - the only way a closed `[x]` / `[-]` ticket reopens; Q2), `claim`, `tag`, `src`, `assign-app`, `assign-tester`, `assign-session`, `handoff`, `takeover`, `stamp` (none moves a box).

Moves that existed and are now refused: `done` from `[ ] [~] [c] [v] [!] [?] [>]` (and plain `done` from `[%]`); `tested pass --no-live` and `tested fail` from `[v]`; `verify` on `[%]` and `[v]`; `testing` from `[ ] [~] [c] [^] [!] [?] [>] [x] [-]`; `decide` from `[c] [v] [%] [^] [!] [>] [x] [-]`; `block` from `[c] [v] [%] [^] [?] [>]`; `defer` from `[~] [c] [v] [%] [^] [!] [?]`; `status blocked` on `[>]`, `status deferred` on `[!]`.

### 2. Refusal message

One format for every flow refusal, both ports (after the `ticket-meta: ` prefix both ports already write):

```
<ID> is [<box>] <box name> - <key> is allowed from: [<b>] <name>, [<b>] <name>
```

The list is that key's `from` boxes in table order. Examples:

```
F319 is [v] verified - done is allowed from: [^] live testing, [x] done
F301 is [~] in progress - testing is allowed from: [v] verified, [%] testing
F308 is [%] testing - verify pass is allowed from: [c] coded
F315 is [!] blocked - status deferred is allowed from: [ ] pending, [>] deferred
```

Two existing hints stay, checked before the flow guard, now for `[%]` only (they name the way forward for a drawn move that lacks its reason): plain `tested <ID> pass` on `[%]` and plain `done <ID>` on `[%]` keep
`<ID> is [%] - a close without a live test says why: <tested <ID> pass | done <ID>> --no-live system-test|not-possible (or send it to live testing: live <ID> @handle)`.

Replaced by the one format: `is [x], not [y] - nothing to change` (decided / unblock / start; it stays for handoff / takeover), `verify requires [%] or [v]`, the `NEED_WHY` texts of tested / live / done, `--no-live explains a close from ..`, `(closed) - reopen it first (assign), then block|defer|done` (it stays for `claim`), `status only changes Pending, Blocked or Deferred`.

### 3. The origin record for `decide`

A tag, `[decide-from: ~]`, placed right after `[decide: @who]` (tag order: `.. depends-on decide decide-from owner ..`).

- `decide` on `[~]` writes `[decide-from: ~]`; on `[ ]` it removes a stale one; on `[?]` it leaves it.
- `decided` reads it: present -> `[~]`, absent -> `[ ]`; it removes both `[decide:]` and `[decide-from:]`. Returning to `[~]` keeps the trailing `(@session)` tag and `[working: ..]` as they are.
- Absent means `[ ]`, so every `[?]` row written before F216 returns to `[ ]` exactly as today - no migration.
- Readers that strip tags out of a title learn the key (seven lists, section 5).

### 4. Command changes (`ticket-meta.sh`; `.ps1` the same)

| command | change |
|---|---|
| `flow` (new) | prints the table; needs no git repo and no board |
| `coded <ID>` (new) | `[~] -> [c]`; no note; the line is stamped as `testing` stamps it (so `SKILLATOR_MODE=workflow` shows on a gauntlet landing); `[~] -> [c]` is the working session's own next step, like `[~] -> [%]` was - no "was in progress under" line; Teams post verb `coded` |
| `verify` | key `verify pass|fail|owner`; PASS `v`, FAIL `~`, OWNER `%`; the dated `(verified PASS|FAIL|OWNER <date>: ..)` note as today |
| `testing` | key `testing` |
| `tested` | key `tested pass --no-live` / `tested pass` / `tested fail`; the plain-pass hint only on `[%]` |
| `live` | key `live` |
| `done` | key `done --no-live` / `done`; the plain-done hint only on `[%]` |
| `decide` / `decided` | keys `decide` / `decided`; section 3 |
| `block` / `defer` / `unblock` / `start` | keys of the same name |
| `status` | key `status pending|blocked|deferred`; the snapshot (`expected-row`) and owner checks stay first |
| `pick` | an id given that sits at `[c]` prints `skip <ID> coded` (beside `skip <ID> verified`, `skip <ID> live`) |
| `reconcile` | never proposes `[%]`: a `[~]` row whose code landed -> `[c]`; a `[ ]` row whose code landed -> `[~]`; a `[!]` row only ever -> `[ ]`. Rows read stay `[ ] [~] [!]` |

### 5. Every reader's change

`[c]` is an **open** box everywhere, named `coded`, ordered right after in progress (in progress, coded, testing, live testing, verified, ..).

| reader | file:line | change |
|---|---|---|
| ticket-meta pick | `plugin/skills/tickets-zordon/scripts/ticket-meta.sh:908-909`, ps1 `Do-Pick` `:885` | `skip <ID> coded` |
| ticket-meta reconcile | sh `:1213`, `:1225-1226`, ps1 `Do-Reconcile` `:1170` | section 4 |
| pending | `plugin/skills/tickets-zordon/scripts/pending.sh:147, 166, 175, 490-491`; `pending.ps1:132, 163, 180, 183, 185, 577, 638-639` | `c` in the open set, the counts (`CODED=<n>` in `--kv`, right before `TESTING=`), the `coded` group after in progress, `decide-from` in the tag list |
| check-tickets | `plugin/practice/scripts/check-tickets.sh:293, 297` | `[ ~!?%v^c]`; `decide-from` in the tag list |
| next-id / archive / renumber / intake | `plugin/practice/scripts/next-id.sh:48`, `next-id.ps1:41`, `archive-tickets.sh:50,69,84,118`, `renumber-tickets.sh:53,55,81`, `plugin/skills/tickets-zordon/scripts/intake.mjs:8` | none: they match `\[.\]`; archive closes only `x` / `-`. One selftest pin each for next-id and archive (a `[c]` row counts as an id; it is not archived) |
| board page | `plugin/skills/tickets-zordon/board/artifact.mjs:22, 34, 37, 94`; `index.html:267-268, 516, 527, 553, 569, 631`; `refresh.mjs:42` | `c` in the regexes, the state list (`coded`, bucket open), the sort order, the default filter set, its own row / chip class; `decide-from` in the tag lists |
| queue-jarvis | `plugin/skills/queue-jarvis/scripts/queue.mjs:7, 11, 12` | `c: 'coded'`; `c` in the row regex; `decide-from` in the metadata list |
| verify-shifu select | `plugin/skills/tickets-zordon/scripts/shifu.mjs:13, 40, 49-51, 225` | `c: 'Coded'`; `select verify`: eligible = Coded only (no ids: every Coded row); `select analyse`: Coded, Testing, Verified |
| holo | `plugin/skills/holo-r2d2/scripts/holo.mjs:1080, 1085` | `c` in the regex, `c: 'Coded'` |
| Teams post | `plugin/skills/teams-uhura/scripts/team.mjs:429, 436` | verb `coded: 'coded'`; `verify fail` reads `verify failed`, unchanged |
| ops board model | `plugin/mods/ops-board/types/index.d.ts:1`; `hooks/lib/board.ts:15, 24, 76, 79, 85, 109, 216, 222, 224`; `bandlines.ts:34, 116`; `dashboard.ts:37`; `diagnose.ts:16`; `rules.ts:47`; `team.ts:98`; `ticketsmodel.ts:70, 104, 306-311, 337`; `calls.ts:9, 58-61` | `Box` gains `'c'`; colour, name, groups, rank, open set, counts; reconcile apply `[c]` via `meta-coded`, `[%]` no longer applied; Close is offered on `[%]` and `[^]` only (not `[v]`) |
| ops pane | `hooks/status.tsx:21, 75` (comments), `hooks/pane.tsx` count line through `board.ts:216` | follows the model |
| ops TUI | `ops/draw.ts:197-198, 213-214, 446, 499, 1275` | count line, name, the session tag shown on `[c]` rows, the bar glyph |
| F215 insights | `hooks/lib/insights.ts:17` (`GROUPS`-driven) | follows `GROUPS`; one test |
| Legend | `TICKETS.md:3`; `plugin/skills/tickets-zordon/SKILL.md:28` | ``[c]` coded` after in-progress (TICKETS.md by the controller, section 6) |
| landing docs | `plugin/skills/relay-morpheus/references/marathon.md:566-595, 643-649`; `chain.md:27, 152-155`; `plugin/commands/gauntlet-run.md:56-61`; `pending-sentinel.md:30, 50`; `verify-shifu.md:10, 16`; `sync-zordon.md:12`; `plugin/skills/relay-morpheus/templates/marathon-workflow.js:9, 22, 32, 149, 163`; `plugin/skills/tickets-zordon/SKILL.md:141-147, 240, 366-394, 432, 508-512, 525, 543-550, 564-611, 811, 968`; `plugin/PLATFORMS.md:401-403`; `plugin/skills/build-jarvis/SKILL.md:123`; `plugin/skills/grayskull-power/SKILL.md:96` | landing is `ticket-meta coded <ID>`; verify works on `[c]` |

### 6. Migration (R17)

No data migration. Every box has a drawn exit: `[ ]` start / decide / block / defer; `[~]` coded / decide / block; `[c]` verify; `[v]` testing / live; `[%]` live / tested; `[^]` tested; `[!]` unblock; `[?]` decided; `[>]` status pending; `[x]` / `[-]` assign (reopen, unchanged).

- The 76 `[%]` rows stay `[%]`: they leave by `live`, `tested pass --no-live`, `tested fail`. verify-shifu no longer selects them (Q4).
- The 71 `[v]` rows stay `[v]`: they leave by `testing` or `live`; they no longer close directly.
- A `[?]` row with no `[decide-from:]` returns to `[ ]`.
- One hand step, by the controller with tickets-zordon when F216 lands (not an implementer): the Legend line `TICKETS.md:3`, and the rows that are `[%]` only because a landing put them there - `grep -n '^- \[%\].*(testing: gauntlet landed, verify-shifu next)' TICKETS.md` (F212, F213 today) - go to `[c]` with that note removed, one `board:` commit.

## CONSTRAINTS

- The new box is the lowercase letter `c`: `[c]`, name `coded`, an open box, ordered right after `[~]`.
- Box names, exact: `[ ]` pending, `[~]` in progress, `[c]` coded, `[v]` verified, `[%]` testing, `[^]` live testing, `[!]` blocked, `[?]` decide, `[>]` deferred, `[x]` done, `[-]` cancelled.
- New commands: `ticket-meta coded <ID>` (usage text `usage: coded <ID>`), `ticket-meta flow` (no arguments, no git repo needed).
- `ticket-meta flow` prints exactly the 35 rows of DESIGN section 1, in that order, each `key<TAB>[from]<TAB>[to]`, LF or CRLF line ends, nothing else. Keys, exact: `start`, `coded`, `verify pass`, `verify fail`, `verify owner`, `testing`, `live`, `tested pass --no-live`, `tested pass`, `tested fail`, `done --no-live`, `done`, `decide`, `decided`, `block`, `defer`, `unblock`, `status pending`, `status blocked`, `status deferred`, `hand cancel`.
- Refusal format, exact: `<ID> is [<box>] <box name> - <key> is allowed from: [<b>] <name>, [<b>] <name>` - the key's from boxes in table order, joined by `, `.
- The enforcement reads the same rows `flow` prints. No command keeps a second list of allowed boxes.
- `verify`: PASS -> `[v]`, FAIL -> `[~]`, OWNER -> `[%]`, from `[c]` only. The note stays `(verified PASS|FAIL|OWNER <YYYY-MM-DD>: <evidence>)`.
- The origin tag is exactly `[decide-from: ~]`, written only when `decide` starts from `[~]`; no tag means `[ ]`. Tag order: `app src priority severity release depends-on decide decide-from owner session tester live-tester by working work-history`.
- A refused command changes no byte of TICKETS.md and makes no commit.
- sh and ps1 print the same bytes for the same command (line ends aside); every selftest case exists in both.
- Landing call, exact: `ticket-meta coded <ID>` with `SKILLATOR_MODE=workflow TEAMS_STATUS_POSTS=off` for that one call in a gauntlet; plain `ticket-meta coded <ID>` elsewhere.
- `docs/status-flow.json` keeps its 13 nodes and positions byte for byte; only `edges` is added.
- Never edit `TICKETS.md` in a task; never push; `plugin/host-commands/*` is only ever written by `generate-commands.mjs --write`.

## TASKS

Order: 1 -> 2 -> 3 -> 4 -> 5, one implementer at a time. Task 2 needs Task 1's table and selftest cases. Tasks 3 and 4 are file-disjoint from 1-2 and from each other but read Task 1's outputs (`reconcile` proposing `[c]`, the `coded` verb). Task 5 documents what 1-4 built.

### Task 1: ticket-meta.sh - the table, the guard, `flow`, `coded`, the flow file and its test   (build=opus)

SATISFIES: R1, R3-R15 (sh half), R16 (pick, reconcile), R17

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.sh` (header usage `:5-45`, option defaults `:87-89`, `edit_line` guards `:408-437` and the awk `:554-567`, `cmd_pick` `:908-909`, `cmd_decide` .. `cmd_start` `:917-1090`, `cmd_reconcile` `:1213-1226`, the selftest, the dispatcher `:2423-2458`)
- Modify: `docs/status-flow.json` (add `edges`)
- Create: `plugin/skills/tickets-zordon/scripts/flow.test.mjs`

**Interfaces:**
- Produces: `ticket-meta.sh flow` (35 rows, CONSTRAINTS); `ticket-meta.sh coded <ID>`; the refusal format; `[decide-from: ~]`; `reconcile` lines `<ID> [~] -> [c]  <why>`; `pick` line `skip <ID> coded`.
- Consumes: nothing from other tasks.

- [ ] Step 1: write the failing tests.

  (a) `plugin/skills/tickets-zordon/scripts/flow.test.mjs`:

  ```js
  // F216: the drawn flow (docs/status-flow.json) and ticket-meta's allowed moves are the same set,
  // and the sh and ps1 ports print the same table.
  import { test } from 'node:test';
  import assert from 'node:assert/strict';
  import { spawnSync } from 'node:child_process';
  import { readFileSync } from 'node:fs';
  import { dirname, join } from 'node:path';
  import { fileURLToPath } from 'node:url';

  const here = dirname(fileURLToPath(import.meta.url));
  const repo = join(here, '..', '..', '..', '..');
  const flow = JSON.parse(readFileSync(join(repo, 'docs', 'status-flow.json'), 'utf8'));

  const rowsOf = out => out.replace(/\r/g, '').split('\n').filter(Boolean);
  const sh = () => {
    const r = spawnSync('sh', [join(here, 'ticket-meta.sh'), 'flow'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return rowsOf(r.stdout);
  };
  const ps = () => {
    const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'ticket-meta.ps1'), 'flow'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return rowsOf(r.stdout);
  };
  const moves = rows => new Set(rows.map(l => l.split('\t')).filter(c => c[1] !== c[2]).map(c => `${c[1]} -> ${c[2]}`));

  // The drawing's status-to-status moves; a step node (kind "step") is walked through, a self-loop dropped.
  function drawn(f) {
    const box = new Map(f.nodes.filter(n => n.kind === 'status').map(n => [n.id, n.box]));
    const reach = (id, seen = new Set()) => {
      if (box.has(id)) return [box.get(id)];
      if (seen.has(id)) return [];
      seen.add(id);
      return f.edges.filter(e => e.from === id).flatMap(e => reach(e.to, seen));
    };
    const set = new Set();
    for (const e of f.edges) {
      if (!box.has(e.from)) continue;
      for (const to of reach(e.to)) if (to !== box.get(e.from)) set.add(`${box.get(e.from)} -> ${to}`);
    }
    return set;
  }

  test('F216: status-flow.json carries the drawn edges', () => {
    assert.ok(Array.isArray(flow.edges) && flow.edges.length > 0, 'docs/status-flow.json has no edges');
    assert.equal(flow.nodes.length, 13);
  });

  test('F216: ticket-meta.sh flow prints 35 rows, key TAB [from] TAB [to]', () => {
    const rows = sh();
    assert.equal(rows.length, 35);
    for (const l of rows) assert.match(l, /^[a-z]+( [a-z]+)?( --no-live)?\t\[.\]\t\[.\]$/);
    assert.equal(rows[0], 'start\t[ ]\t[~]');
    assert.equal(rows[1], 'coded\t[~]\t[c]');
    assert.equal(rows[34], 'hand cancel\t[ ]\t[-]');
  });

  test('F216: every move ticket-meta allows is drawn, and every drawn move is allowed', () => {
    assert.deepEqual([...moves(sh())].sort(), [...drawn(flow)].sort());
  });

  test('F216: ticket-meta.ps1 flow prints the same table', { skip: process.platform !== 'win32' }, () => {
    assert.deepEqual(ps(), sh());
  });
  ```

  (b) In `ticket-meta.sh` `selftest`, a new block right after the F207 block (after the line `grep -Eq 'Asha Rao|role: lead' .skillator/team.md && ..`), before `# --- F64`:

  ```sh
  # --- F216: status flow v2 - [c] coded, verify on [c], decided returns where it came from,
  # and every move the flow does not draw refused, naming the allowed boxes
  W="$T/f216"
  mkdir -p "$W/.skillator" && cd "$W" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\n- @asha: asha@x.com\n  role: live-tester\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [ ] F300 %s Fresh\n' "$D"
    printf -- '- [~] F301 %s Working (@cc-aaaaaa)\n' "$D"
    printf -- '- [c] F302 %s Landed pass\n' "$D"
    printf -- '- [c] F303 %s Landed fail\n' "$D"
    printf -- '- [c] F304 %s Landed owner\n' "$D"
    printf -- '- [v] F305 %s Verified to testing (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [v] F306 %s Verified to live (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [%%] F307 %s Testing to live (testing: unit run)\n' "$D"
    printf -- '- [%%] F308 %s Testing closes (testing: unit run)\n' "$D"
    printf -- '- [%%] F309 %s Testing fails (testing: unit run)\n' "$D"
    printf -- '- [^] F310 %s Live passes [live-tester: @asha]\n' "$D"
    printf -- '- [^] F311 %s Live fails [live-tester: @asha]\n' "$D"
    printf -- '- [ ] F312 %s Decide from pending\n' "$D"
    printf -- '- [~] F313 %s Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)\n' "$D"
    printf -- '- [?] F314 %s Legacy decide [decide: @asha]\n' "$D"
    printf -- '- [!] F315 %s Blocked (blocked: F300)\n' "$D"
    printf -- '- [>] F316 %s Deferred (deferred: q4)\n' "$D"
    printf -- '- [x] F317 %s Closed\n' "$D"
    printf -- '- [-] F318 %s Dropped\n' "$D"
    printf -- '- [v] F319 %s Verified stays (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [~] F320 %s Block from progress (@cc-cccccc)\n' "$D"
    printf -- '- [ ] F321 %s Block and defer from pending\n' "$D"
    printf -- '- [c] F322 %s Coded stays\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  cp TICKETS.md "$T/f216a.md"
  # refused: $1 = the message it must print, the rest = the command; the board keeps every byte
  no216() {
    want=$1; shift
    sh "$self" "$@" > "$T/out" 2>&1 && { echo "FAIL: F216: not refused: $*"; fail=1; }
    grep -qF -- "$want" "$T/out" || { echo "FAIL: F216: refusal of [$*]: expected [$want] got [$(cat "$T/out")]"; fail=1; }
  }
  no216 'F319 is [v] verified - done --no-live is allowed from: [%] testing' done F319 --no-live system-test
  no216 'F319 is [v] verified - done is allowed from: [^] live testing, [x] done' done F319 shipped
  no216 'F319 is [v] verified - tested pass --no-live is allowed from: [%] testing' tested F319 pass --no-live system-test
  no216 'F319 is [v] verified - tested fail is allowed from: [%] testing, [^] live testing' tested F319 fail
  no216 'F300 is [ ] pending - done is allowed from: [^] live testing, [x] done' done F300
  no216 'F301 is [~] in progress - done is allowed from: [^] live testing, [x] done' done F301 looks fine
  no216 'F301 is [~] in progress - testing is allowed from: [v] verified, [%] testing' testing F301 unit run
  no216 'F322 is [c] coded - testing is allowed from: [v] verified, [%] testing' testing F322 unit run
  no216 'F308 is [%] testing - verify pass is allowed from: [c] coded' verify F308 pass unit tests green
  no216 'F319 is [v] verified - verify fail is allowed from: [c] coded' verify F319 fail export test red
  no216 'F301 is [~] in progress - verify owner is allowed from: [c] coded' verify F301 owner visual check
  no216 'F300 is [ ] pending - coded is allowed from: [~] in progress' coded F300
  no216 'F322 is [c] coded - coded is allowed from: [~] in progress' coded F322
  no216 'F317 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F317 waits on F300
  no216 'F322 is [c] coded - block is allowed from: [ ] pending, [~] in progress, [!] blocked' block F322 waits on F300
  no216 'F301 is [~] in progress - defer is allowed from: [ ] pending, [>] deferred' defer F301 q4
  no216 'F322 is [c] coded - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F322 @asha
  no216 'F316 is [>] deferred - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F316 @asha
  no216 'F317 is [x] done - decide is allowed from: [ ] pending, [~] in progress, [?] decide' decide F317 @asha
  no216 'F301 is [~] in progress - start is allowed from: [ ] pending' start F301
  no216 'F300 is [ ] pending - unblock is allowed from: [!] blocked' unblock F300
  no216 'F300 is [ ] pending - decided is allowed from: [?] decide' decided F300
  no216 'F322 is [c] coded - live is allowed from: [v] verified, [%] testing, [^] live testing' live F322 @asha
  no216 'F315 is [!] blocked - status deferred is allowed from: [ ] pending, [>] deferred' status F315 deferred "[!] F315 $D Blocked (blocked: F300)" later
  no216 'tested F308 pass --no-live system-test|not-possible' tested F308 pass
  no216 'done F308 --no-live system-test|not-possible' done F308
  cmp -s TICKETS.md "$T/f216a.md" || { echo "FAIL: F216: a refused move changed the board"; diff "$T/f216a.md" TICKETS.md; fail=1; }
  V=$(date -u +%Y-%m-%d)
  case "$(run start F300)" in "- [~] F300 $D Fresh"*) ;; *) echo "FAIL: F216: start: $(run start F300)"; fail=1 ;; esac
  eq "F216: coded" "$(run coded F301)" "- [c] F301 $D Working (@cc-aaaaaa)"
  eq "F216: verify pass" "$(run verify F302 pass unit tests green)" "- [v] F302 $D Landed pass (verified PASS $V: unit tests green)"
  eq "F216: verify fail" "$(run verify F303 fail export test red)" "- [~] F303 $D Landed fail (verified FAIL $V: export test red)"
  eq "F216: verify owner" "$(run verify F304 owner visual check)" "- [%] F304 $D Landed owner (verified OWNER $V: visual check)"
  eq "F216: a failed verify lands again" "$(run coded F303)" "- [c] F303 $D Landed fail (verified FAIL $V: export test red)"
  eq "F216: testing from [v]" "$(run testing F305 dev team run)" "- [%] F305 $D Verified to testing (verified PASS 2026-01-01: ok) (testing: dev team run)"
  eq "F216: live from [v]" "$(run live F306 @asha)" "- [^] F306 $D Verified to live [live-tester: @asha] (verified PASS 2026-01-01: ok)"
  eq "F216: live from [%]" "$(run live F307 @asha)" "- [^] F307 $D Testing to live [live-tester: @asha] (testing: unit run)"
  eq "F216: close from [%]" "$(run tested F308 pass --no-live system-test)" "- [x] F308 $D Testing closes (testing: unit run) (no live test: planned for system test)"
  eq "F216: fail from [%]" "$(run tested F309 fail)" "- [~] F309 $D Testing fails (testing: unit run)"
  eq "F216: live pass" "$(run tested F310 pass)" "- [x] F310 $D Live passes [live-tester: @asha]"
  eq "F216: live fail" "$(run tested F311 fail)" "- [~] F311 $D Live fails [live-tester: @asha]"
  eq "F216: decide from [ ]" "$(run decide F312 @asha)" "- [?] F312 $D Decide from pending [decide: @asha]"
  eq "F216: decided back to [ ]" "$(run decided F312)" "- [ ] F312 $D Decide from pending"
  eq "F216: decide from [~] records the origin" "$(sh "$self" decide F313 @asha 2>/dev/null | head -n 1 | tr -d '\r')" "- [?] F313 $D Decide from progress [decide: @asha] [decide-from: ~] [working: cc-bbbbbb] (@cc-bbbbbb)"
  eq "F216: decided back to [~]" "$(run decided F313)" "- [~] F313 $D Decide from progress [working: cc-bbbbbb] (@cc-bbbbbb)"
  eq "F216: a [?] row with no origin returns to [ ]" "$(run decided F314)" "- [ ] F314 $D Legacy decide"
  eq "F216: unblock" "$(run unblock F315)" "- [ ] F315 $D Blocked"
  eq "F216: un-defer" "$(run status F316 pending "[>] F316 $D Deferred (deferred: q4)")" "- [ ] F316 $D Deferred"
  eq "F216: block from [~]" "$(sh "$self" block F320 waits on F300 2>/dev/null | head -n 1 | tr -d '\r')" "- [!] F320 $D Block from progress (blocked: waits on F300) (@cc-cccccc)"
  eq "F216: block from [ ]" "$(run block F321 waits on F300)" "- [!] F321 $D Block and defer from pending (blocked: waits on F300)"
  eq "F216: unblock again" "$(run unblock F321)" "- [ ] F321 $D Block and defer from pending"
  eq "F216: defer from [ ]" "$(run defer F321 q4)" "- [>] F321 $D Block and defer from pending (deferred: q4)"
  eq "F216: done adds evidence to a closed ticket" "$(run done F317 abc1234)" "- [x] F317 $D Closed **Done $V: abc1234**"
  case "$(run pick F322)" in *"skip F322 coded") ;; *) echo "FAIL: F216: pick did not skip a [c] ticket: $(run pick F322)"; fail=1 ;; esac
  eq "F216: flow rows" "$(sh "$self" flow | tr -d '\r' | wc -l | tr -d ' ')" "35"
  eq "F216: flow first rows" "$(sh "$self" flow | tr -d '\r' | sed -n '1,2p' | tr '\t\n' '| ' | sed 's/ $//')" "start|[ ]|[~] coded|[~]|[c]"
  ```

  If `un-defer` prints a second line in this fixture (the guarded status path adds none today), keep the first line only, as `block from [~]` does.

- [ ] Step 2: run them, confirm they fail.
  `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` -> `FAIL: F216: ..` lines (first: `not refused: done F319 --no-live system-test`), no `ok`.
  `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs` -> test 1 fails `docs/status-flow.json has no edges`; tests 2-3 fail (`unknown subcommand: flow`).

- [ ] Step 3: implement.

  (a) `docs/status-flow.json`: keep `nodes` byte for byte, add `"edges":[..]` with the 25 objects of `DEFAULT.edges` in `docs/status-flow-editor.html:147-174`, same `from`, `to`, `label`, `who`, `by`; `exists` is `true` on the 20 work / testing / side-box edges and stays `false` on the 5 prioritisation edges (F217).

  (b) Option defaults, after `:89`:

  ```sh
  FLOW_KEY='' SET_DECIDE_FROM='' DROP_DECIDE_FROM=''
  ```

  (c) The table and its three readers, above `edit_line`:

  ```sh
  # F216: the status flow - key|from|to, one row per allowed move (from = to: the box stays, the
  # line changes). `flow` prints it; edit_line refuses a FLOW_KEY move whose box is not a from of
  # that key. docs/status-flow.json is the drawing; flow.test.mjs holds the two equal.
  FLOW_TABLE='start| |~
  coded|~|c
  verify pass|c|v
  verify fail|c|~
  verify owner|c|%
  testing|v|%
  testing|%|%
  live|v|^
  live|%|^
  live|^|^
  tested pass --no-live|%|x
  tested pass|^|x
  tested fail|%|~
  tested fail|^|~
  done --no-live|%|x
  done|^|x
  done|x|x
  decide| |?
  decide|~|?
  decide|?|?
  decided|?| 
  decided|?|~
  block| |!
  block|~|!
  block|!|!
  defer| |>
  defer|>|>
  unblock|!| 
  status pending|!| 
  status pending|>| 
  status blocked| |!
  status blocked|!|!
  status deferred| |>
  status deferred|>|>
  hand cancel| |-'
  ```

  The rows start at column 0 inside the quotes (shown indented here only by the list); four rows end in a space (`decided|?| `, `unblock|!| `, the two `status pending` rows) - keep it.

  ```sh
  cmd_flow() { printf '%s\n' "$FLOW_TABLE" | awk -F'|' '{ printf "%s\t[%s]\t[%s]\n", $1, $2, $3 }'; }
  # the from boxes of key $1, as one string of box characters
  flow_from() { printf '%s\n' "$FLOW_TABLE" | K=$1 awk -F'|' '$1 == ENVIRON["K"] { printf "%s", $2 }'; }
  box_name() {
    case $1 in ' ') echo pending ;; '~') echo 'in progress' ;; c) echo coded ;; v) echo verified ;; '%') echo testing ;;
      '^') echo 'live testing' ;; '!') echo blocked ;; '?') echo decide ;; '>') echo deferred ;; x) echo done ;; -) echo cancelled ;; *) echo unknown ;; esac
  }
  # "[b] name, [b] name" - the from boxes of key $1, table order
  flow_allowed() {
    printf '%s\n' "$FLOW_TABLE" | K=$1 awk -F'|' '
      BEGIN { n = split(" pending;~in progress;ccoded;vverified;%testing;^live testing;!blocked;?decide;>deferred;xdone;-cancelled", P, ";")
              for (i = 1; i <= n; i++) N[substr(P[i], 1, 1)] = substr(P[i], 2) }
      $1 == ENVIRON["K"] { s = s (s == "" ? "" : ", ") "[" $2 "] " N[$2] }
      END { print s }'
  }
  ```

  (d) `edit_line` guards. Delete the `case "$mk:$SET_MARK" in .. status only changes ..` line (`:412`), the `VERIFY_NOTE` box check (`:420-422`), the `NOLIVE_NOTE` on `[^]` refusal (`:427-429`). Change the `NOLIVE_NEEDED` hint (`:431-433`) to `[%]` only and put the flow guard right after it:

  ```sh
  # NOLIVE_NEEDED is the command that closes, as the refusal names it (tested <ID> pass, done <ID>)
  if [ -n "${NOLIVE_NEEDED:-}" ] && [ "$mk" = '%' ]; then
    die "$ID is [$mk] - a close without a live test says why: $NOLIVE_NEEDED --no-live system-test|not-possible (or send it to live testing: live $ID @handle)"
  fi
  # F216: a status command moves a ticket only along a row of FLOW_TABLE.
  if [ -n "${FLOW_KEY:-}" ]; then
    case $(flow_from "$FLOW_KEY") in *"$mk"*) ;;
      *) die "$ID is [$mk] $(box_name "$mk") - $FLOW_KEY is allowed from: $(flow_allowed "$FLOW_KEY")" ;;
    esac
    # decide records where it came from; decided goes back there
    case $FLOW_KEY in
      decide) case $mk in '~') SET_DECIDE_FROM='~' ;; ' ') DROP_DECIDE_FROM=1 ;; esac ;;
      decided)
        if printf '%s\n' "$cur" | grep -Eq '\[decide-from:[ \t]*~[ \t]*\]'; then SET_MARK='~'; else SET_MARK=' '; fi
        DROP_DECIDE_FROM=1 ;;
    esac
    export SET_MARK SET_DECIDE_FROM DROP_DECIDE_FROM
  fi
  ```

  The `NEED_MARKS` and `REFUSE_MARKS` blocks stay in `edit_line` for `claim` (`REFUSE_MARKS='x-'`); no status command sets them any more. In the "moved out of `[~]`" test (`:498`) add `[c]`:

  ```sh
  if [ "$mk" = '~' ] && [ -n "${SET_MARK:-}" ] && [ "$SET_MARK" != '~' ] && [ "$SET_MARK" != '%' ] && [ "$SET_MARK" != 'c' ]; then
  ```

  In the awk: `ORD` (`:554`) becomes
  `"app src priority severity release depends-on decide decide-from owner session tester live-tester by working work-history"`, and after the `DROP_DECIDE` line (`:567`):

  ```awk
  if (ENVIRON["DROP_DECIDE_FROM"] != "" && find(line, "decide-from")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
  if (ENVIRON["SET_DECIDE_FROM"] != "") line = settag(line, "decide-from", ENVIRON["SET_DECIDE_FROM"])
  ```

  (e) The commands. Each keeps its argument checks; only the `edit_line` call changes:

  ```sh
  # cmd_decide
  SET_MARK='?' SET_APP='' SET_DECIDE=$HANDLE SET_OWNER='' SET_BY='' SAME_KEY=decide SAME_VAL=$HANDLE NEED_MARK='' FLOW_KEY=decide edit_line
  # cmd_decided - the box is set in edit_line from [decide-from:]
  SET_MARK=' ' SET_APP='' SET_DECIDE='' DROP_DECIDE=1 SET_OWNER='' SET_BY='' SAME_KEY='' NEED_MARK='' FLOW_KEY=decided KEEP_SESSION=1 edit_line
  # cmd_testing
  SET_MARK='%' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=testing NOTE_VAL=$t SAME_KEY='' NEED_MARK='' FLOW_KEY=testing edit_line
  # cmd_tested - before the call:
  fk='tested fail'; [ "$mk" = x ] && fk='tested pass'; [ -n "$nl" ] && fk='tested pass --no-live'
  SET_MARK=$mk SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' NOLIVE_NOTE=$nl NOLIVE_NEEDED=$need DROP_LIVE_TESTER=${nl:+1} DROP_VPASS=$dv FLOW_KEY=$fk edit_line
  # cmd_live
  SET_MARK='^' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' SET_LIVE_TESTER=$HANDLE DROP_NOLIVE=1 NOTE_VAL='' SAME_KEY=live-tester SAME_VAL=$HANDLE NEED_MARK='' FLOW_KEY=live edit_line
  # cmd_done - before the call:
  fk=done; [ -n "$nl" ] && fk='done --no-live'
  SET_MARK='x' SET_APP=$a FILL_APP=1 SET_DECIDE='' SET_OWNER='' SET_BY=$b NOTE_VAL='' DONE_NOTE=$dn SAME_KEY='' NEED_MARK='' NOLIVE_NOTE=$nl NOLIVE_NEEDED=$need DROP_LIVE_TESTER=${nl:+1} FLOW_KEY=$fk edit_line
  # cmd_verify
  case $vd in PASS) target=v ;; FAIL) target='~' ;; OWNER) target='%' ;; *) die "usage: verify <ID> pass|fail|owner <evidence> - not '$1'" ;; esac
  fk="verify $(printf '%s' "$vd" | tr '[:upper:]' '[:lower:]')"
  SET_MARK=$target SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' VERIFY_NOTE="$vd $(date -u +%Y-%m-%d): $NOTE" SAME_KEY='' FLOW_KEY=$fk edit_line
  # cmd_block
  SET_MARK='!' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=blocked NOTE_VAL=$NOTE SAME_KEY='' NEED_MARK='' FLOW_KEY=block edit_line
  # cmd_defer
  SET_MARK='>' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_KEY=deferred NOTE_VAL=$NOTE SAME_KEY='' NEED_MARK='' FLOW_KEY=defer edit_line
  # cmd_status - FLOW_KEY="status $target" added to its edit_line call; nothing else changes
  # cmd_unblock
  SET_MARK=' ' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' DROP_BLOCKED=1 SAME_KEY='' NEED_MARK='' FLOW_KEY=unblock edit_line
  # cmd_start
  SET_MARK='~' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' CLAIM_FREE=$cf WORKING="$STAG" KEEP_SESSION=1 FLOW_KEY=start edit_line
  ```

  New, after `cmd_start`:

  ```sh
  # F216: the work has landed: [~] -> [c] coded, waiting on verify-shifu. Only from [~].
  cmd_coded() {
    [ $# -eq 1 ] || die "usage: coded <ID>"
    norm_id "$1"
    SET_MARK='c' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' FLOW_KEY=coded edit_line
  }
  ```

  Dispatcher: beside the `selftest` line (before `need_git`) `[ "$c" = flow ] && { cmd_flow; exit 0; }`; in the `case`, `coded) cmd_coded "$@" && teams_post coded "$@" ;;`; `flow`, `coded` added to the usage line (`:2423`) and the header (`:5-45`: `coded <ID>  F216: [~] -> [c] coded`, `flow  F216: the allowed moves, key TAB [from] TAB [to]`, and the changed lines for decide, decided, testing, tested, live, verify, done, block, defer).

  (f) `cmd_pick` (`:908`), before the `verified` line:

  ```awk
  if (mk[L[i]] == "c") { print "skip " L[i] " coded"; continue }
  ```

  (g) `cmd_reconcile`, the three `"%"` proposals (`:1213`, `:1225`, `:1226`):

  ```awk
  if (ev != "" && o != "" && open == "" && k != "!") { say(id, k, k == "~" ? "c" : "~", "code landed in " ev "; " o); continue }
  ...
  } else if (st[id] == "x") say(id, k, "c", stage(id) " landed " sland[id] " - verify-shifu next")     # inside k == "~"
  } else if (st[id] == "x") say(id, k, "~", stage(id) " landed " sland[id] " - start it, then coded")    # k == " "
  ```

  and the comment above `cmd_reconcile` (`:1111-1124`) reworded to say `[c]`, never `[%]`.

  (h) Existing selftest cases written for the old flow. Run the selftest; each `FAIL:` line is either an old-flow expectation - rewrite that assertion to the DESIGN table (a move now refused becomes a refusal assert in the same place; a fixture row is re-seeded in a box the move is drawn from) - or a regression, which is fixed in the code. No assertion is deleted without its new-flow replacement. Known ones: F45 `decide from [x]` (F20) and `decide from [>]` (F21) become refusals, F20 is seeded `- [?] F20 .. [decide: @asha] (@cc-1)` so `assign from [?]` keeps its expected line; F62 `testing` from `[ ]` / `[~]`; F207 `tested F209 pass --no-live` and `tested F210 fail` from `[v]`, `done F212 --no-live` from `[v]`, `done F204` from `[ ]`, the `--no-live` on `[^]` message; F64 `done` / `block` / `defer` sources and their `(closed) - reopen it first` greps; F72 `verify` fixture rows become `[c]`, FAIL expects `[~]`; F81 / F116 messages; reconcile expectations `-> [%]`.

- [ ] Step 4: run them, confirm they pass.
  `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` -> last line `ok`, no `FAIL`.
  `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs` -> tests 1-3 pass; test 4 fails (`unknown subcommand: flow` from the ps1) until Task 2 - expected, say so in the report.

- [ ] Step 5: commit.
  `git add plugin/skills/tickets-zordon/scripts/ticket-meta.sh plugin/skills/tickets-zordon/scripts/flow.test.mjs docs/status-flow.json && git commit -m "F216: ticket-meta.sh - the flow table, coded, verify on [c], decided returns to its origin, undrawn moves refused"`

### Task 2: ticket-meta.ps1 - the same table, guard, commands and selftest   (build=opus)

SATISFIES: R1, R3-R13, R15 (ps1 half), R16 (pick, reconcile)

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.ps1` (`Edit-Line` `:435-520` and its tag writes, `Do-Pick` `:885`, `Do-Decide` .. `Do-Start` `:959-1128`, `Do-Reconcile` `:1170`, `Invoke-Cmd` `:1594`, the `selftest` line `:2614`, `Invoke-Selftest` `:1674`)

**Interfaces:**
- Consumes: Task 1's table rows, keys, refusal format, `[decide-from: ~]`, the F216 selftest fixture and expected lines.
- Produces: `ticket-meta.ps1 flow` and `coded`, byte-equal to the sh port.

- [ ] Step 1: write the failing test. In `Invoke-Selftest`, after the F207 block, the F216 block: the same fixture (`Init-Repo "$T/f216"`, team file `"- @vidul: vidul@ikran.in`n- @asha: asha@x.com`n  role: live-tester`n"`, the 23 rows F300-F322 of Task 1 written with `W` and `$dash`), then every case of Task 1 Step 1 (b) in the helpers this selftest has:

  ```powershell
  function No216([string]$want, [string]$c) {
    $e = ErrOf $c @args
    if ($e -eq '') { Write-Output "FAIL: F216: not refused: $c $args"; $script:fail = 1 }
    elseif (-not $e.Contains($want)) { Write-Output "FAIL: F216: refusal of [$c $args]: expected [$want] got [$e]"; $script:fail = 1 }
  }
  $b216 = [System.IO.File]::ReadAllText("$T/f216/TICKETS.md")
  No216 'F319 is [v] verified - done --no-live is allowed from: [%] testing' done F319 --no-live system-test
  No216 'F319 is [v] verified - done is allowed from: [^] live testing, [x] done' done F319 shipped
  # .. the other 24 refusals of Task 1, same message, same arguments, one No216 line each ..
  if ([System.IO.File]::ReadAllText("$T/f216/TICKETS.md") -cne $b216) { Write-Output 'FAIL: F216: a refused move changed the board'; $script:fail = 1 }
  $V = [DateTime]::UtcNow.ToString('yyyy-MM-dd')
  Eq 'F216: coded' (Run coded F301) "- [c] F301 $dash Working (@cc-aaaaaa)"
  Eq 'F216: verify fail' (Run verify F303 fail export test red) "- [~] F303 $dash Landed fail (verified FAIL ${V}: export test red)"
  # .. every eq of Task 1, same name, same command, same expected line ..
  Eq 'F216: flow rows' (@(Run flow).Count) '35'
  ```

  The 26 refusals and 26 accepted moves are the lines of Task 1 Step 1 (b), copied one for one (`eq` -> `Eq`, `no216` -> `No216`, `$D` -> `$dash`, a handle quoted `'@asha'`); for the two cases Task 1 reads with `head -n 1` (`decide F313`, `block F320`) compare `@(Run ..)[0]`. `ErrOf` passes its extra arguments through `@args` as `Refused` does.

- [ ] Step 2: run it, confirm it fails.
  `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest` -> `FAIL: F216: ..` lines, no `ok`.

- [ ] Step 3: implement.

  ```powershell
  # F216: the status flow - key|from|to. `flow` prints it; Edit-Line refuses an $o.flow move whose
  # box is not a from of that key. Same rows, same order as ticket-meta.sh FLOW_TABLE.
  $script:FlowTable = @(
    'start| |~', 'coded|~|c', 'verify pass|c|v', 'verify fail|c|~', 'verify owner|c|%',
    'testing|v|%', 'testing|%|%', 'live|v|^', 'live|%|^', 'live|^|^',
    'tested pass --no-live|%|x', 'tested pass|^|x', 'tested fail|%|~', 'tested fail|^|~',
    'done --no-live|%|x', 'done|^|x', 'done|x|x',
    'decide| |?', 'decide|~|?', 'decide|?|?', 'decided|?| ', 'decided|?|~',
    'block| |!', 'block|~|!', 'block|!|!', 'defer| |>', 'defer|>|>', 'unblock|!| ',
    'status pending|!| ', 'status pending|>| ', 'status blocked| |!', 'status blocked|!|!',
    'status deferred| |>', 'status deferred|>|>', 'hand cancel| |-')
  $script:BoxName = @{ ' ' = 'pending'; '~' = 'in progress'; 'c' = 'coded'; 'v' = 'verified'; '%' = 'testing'; '^' = 'live testing'
    '!' = 'blocked'; '?' = 'decide'; '>' = 'deferred'; 'x' = 'done'; '-' = 'cancelled' }
  function Do-Flow { foreach ($r in $script:FlowTable) { $p = $r.Split('|'); "$($p[0])`t[$($p[1])]`t[$($p[2])]" } }
  function Get-FlowFrom([string]$key) { $s = ''; foreach ($r in $script:FlowTable) { $p = $r.Split('|'); if ($p[0] -ceq $key) { $s += $p[1] } }; return $s }
  function Get-FlowAllowed([string]$key) {
    $l = @(); foreach ($r in $script:FlowTable) { $p = $r.Split('|'); if ($p[0] -ceq $key) { $l += "[$($p[1])] $($script:BoxName[$p[1]])" } }
    return [string]::Join(', ', $l)
  }
  ```

  `Edit-Line`: delete the `status only changes ..` line, the `$o.verify` box check and the `$o.nolive` on `[^]` line; the `noliveneeded` hint tests `$mk -ceq '%'` only; right after it:

  ```powershell
  # F216: a status command moves a ticket only along a row of the flow table.
  if ($o.flow) {
    if (-not (Get-FlowFrom $o.flow).Contains($mk)) { Fail "$id is [$mk] $($script:BoxName[$mk]) - $($o.flow) is allowed from: $(Get-FlowAllowed $o.flow)" }
    if ($o.flow -ceq 'decide') { if ($mk -ceq '~') { $o.decidefrom = '~' } elseif ($mk -ceq ' ') { $o.dropdecidefrom = $true } }
    if ($o.flow -ceq 'decided') { if ($line -cmatch '\[decide-from:[ \t]*~[ \t]*\]') { $o.mark = '~' } else { $o.mark = ' ' }; $o.dropdecidefrom = $true }
  }
  ```

  Where `Edit-Line` applies `dropdecide` / `decide`: after them, `dropdecidefrom` removes the `[decide-from: ..]` tag with the same code `dropdecide` uses for `decide`, and `decidefrom` writes it with `Set-Tag $line 'decide-from' $o.decidefrom`; the tag order list `Set-Tag` uses gains `decide-from` right after `decide`. The "moved out of `[~]`" test that exempts `%` exempts `c` too.

  Commands - the `Edit-Line` hashtables:

  ```powershell
  # Do-Decide
  @{ mark = '?'; decide = $x[1]; samekey = 'decide'; sameval = $x[1]; flow = 'decide' }
  # Do-Decided
  @{ mark = ' '; dropdecide = $true; flow = 'decided'; keepsession = $true }
  # Do-Testing
  @{ mark = '%'; notekey = 'testing'; noteval = $t; flow = 'testing' }
  # Do-Tested
  $fk = 'tested fail'; if ($mk -ceq 'x') { $fk = 'tested pass' }; if ($nl -ne '') { $fk = 'tested pass --no-live' }
  @{ mark = $mk; nolive = $nl; noliveneeded = $need; droplivetester = ($nl -ne ''); dropvpass = ($mk -ceq '~'); cmd = 'tested'; flow = $fk }
  # Do-Live
  @{ mark = '^'; 'live-tester' = $x[1]; samekey = 'live-tester'; sameval = $x[1]; dropnolive = $true; cmd = 'live'; flow = 'live' }
  # Do-Done: its hashtable loses needany / needwhy / refuse and gains  flow = $(if ($nl -ne '') { 'done --no-live' } else { 'done' })
  # Do-Verify
  $mark = '%'; if ($v -ceq 'PASS') { $mark = 'v' } elseif ($v -ceq 'FAIL') { $mark = '~' }
  @{ mark = $mark; verify = "$v " + [DateTime]::UtcNow.ToString('yyyy-MM-dd') + ': ' + $t; cmd = 'verify'; flow = 'verify ' + $v.ToLowerInvariant() }
  # Do-Block / Do-Defer: lose refuse, gain flow = 'block' / flow = 'defer'
  # Do-Status: $o.flow = "status $target"
  # Do-Unblock
  @{ mark = ' '; unblock = $true; flow = 'unblock' }
  # Do-Start: $opt loses need, gains flow = 'start'
  function Do-Coded([string[]]$a) {
    if ($a.Count -ne 1) { Fail 'usage: coded <ID>' }
    $id = Get-NormId $a[0]
    return (Edit-Line $id @{ mark = 'c'; flow = 'coded'; cmd = 'coded' })
  }
  ```

  `Invoke-Cmd`: `'coded' { return (Do-Coded $a) }`, and `coded` wherever the commands that post to Teams are listed (`Invoke-TeamsPost`'s caller). Beside the `selftest` line (`:2614`): `if ($cmd -ceq 'flow') { Do-Flow; exit 0 }`. `Do-Pick`: `skip <ID> coded` before `verified`. `Do-Reconcile`: the three `%` proposals as Task 1 (g). Old-flow selftest cases: the same rule and the same list as Task 1 (h).

- [ ] Step 4: run it, confirm it passes.
  `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest` -> `ok`.
  `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs` -> 4 pass, 0 fail.

- [ ] Step 5: commit.
  `git add plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 && git commit -m "F216: ticket-meta.ps1 - the flow table, coded, verify on [c], decided returns to its origin, undrawn moves refused"`

### Task 3: script readers - pending, check-tickets, board page, queue, shifu, holo, Teams   (build=opus)

SATISFIES: R16 (script readers), R18 (select)

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/pending.sh`, `pending.ps1`
- Modify: `plugin/practice/scripts/check-tickets.sh`, `next-id.sh` (selftest pin only), `archive-tickets.sh` (selftest pin only)
- Modify: `plugin/skills/tickets-zordon/board/artifact.mjs`, `index.html`, `refresh.mjs`; Test: `board/test.mjs`
- Modify: `plugin/skills/queue-jarvis/scripts/queue.mjs`; Test: `queue.test.mjs`
- Modify: `plugin/skills/tickets-zordon/scripts/shifu.mjs`; Test: `shifu.test.mjs`
- Modify: `plugin/skills/holo-r2d2/scripts/holo.mjs` (its `--selftest` inside)
- Modify: `plugin/skills/teams-uhura/scripts/team.mjs`; Test: `team.test.mjs`

**Interfaces:**
- Consumes: the box `c`, the name `coded`, the tag `[decide-from: ~]`, the Teams verb `coded` (Task 1 calls `teams_post coded <ID>`).
- Produces: `shifu.mjs select verify` returning rows whose `state` is `Coded`; `pending --kv` line `CODED=<n>`.

- [ ] Step 1: write the failing tests.

  `shifu.test.mjs` (new test, the file's existing imports):

  ```js
  test('F216: select verify takes coded rows; analyse also takes testing and verified', () => {
    const board = '- [c] F1 - coded\n- [%] F2 - testing\n- [v] F3 - verified\n- [~] F4 - wip\n';
    assert.deepEqual(selectTickets(board, 'verify').tickets.map(t => [t.id, t.state]), [['F1', 'Coded']]);
    const picked = selectTickets(board, 'verify', ['F1', 'F2', 'F3']);
    assert.deepEqual(picked.tickets.map(t => t.id), ['F1']);
    assert.deepEqual(picked.unavailable, ['F2', 'F3']);
    assert.deepEqual(selectTickets(board, 'analyse').tickets.map(t => t.id), ['F1', 'F2', 'F3']);
  });
  ```

  `queue.test.mjs`, `board/test.mjs`, `team.test.mjs`: one new test each, placed after that file's `F207` test and written with the same helper calls that test uses, asserting:
  - queue: a board `- [c] F9 - coded thing [decide-from: ~]` parses with status `coded` and a title `coded thing` (no tag text in it).
  - board: `- [c] F45 — Coded thing` gives `status === "coded"`, `glyph === "[c]"`, counts as open, has the row class `s-coded` and chip class `c-coded`; `index.html`'s parser reads `[c]` (the F207 test's `tickets.map(t => t.st)` form includes `c`).
  - team: `post-status coded F12` on the line `- [c] F12 - Thing` reads `<repo>: F12 coded`.

  `artifact.mjs --selftest` and `holo.mjs --selftest`: one `ok(..)` each beside the `[^]` ones (`artifact.mjs:306-319`, `holo.mjs:1250-1252`): `- [c] F92 - landed` parses as `coded` / is named `Coded`.

  `pending.sh` / `pending.ps1` selftest fixture (`pending.sh:589`, `pending.ps1:803`): add the row `- [c] F9 $D coded thing [owner: @vidul]` and, in the expected outputs, a `coded (1)` group right after the in progress group, `CODED=1` before `TESTING=` in `--kv`, and the open count one higher - in both ports (the selftest compares them byte for byte).

  `check-tickets.sh` selftest, beside the `[^]` cases (`:107-115`):

  ```sh
  # F216: [c] (coded) likewise - it passes, is open, counts as a ticket; [decide-from:] is not title text
  printf '# Board\n\n- [c] A8 - built, landed [decide-from: ~]\n- [ ] A9 - open\n' > "$stmp/c.md"
  sh "$0" "$stmp/c.md" > "$stmp/c.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [c] line failed" >&2; cat "$stmp/c.out" >&2; exit 1; }
  printf '# Board\n\n- [c] A8 - %061d\n' 0 > "$stmp/cw.md"
  sh "$0" "$stmp/cw.md" 2>&1 | grep -q 'A8' || {
    echo "SELFTEST FAIL: a [c] line'"'"'s 61-character title drew no warning" >&2; exit 1; }
  ```

  (the two calls use the argument form the `[^]` cases at `:109-115` use - copy their invocation exactly).
  `next-id.sh` and `archive-tickets.sh` selftests: one pin each - a fixture row `- [c] F7 - coded` makes the next F id 8; a `[c]` row is never moved to the archive.

- [ ] Step 2: run them, confirm they fail.
  `node --test plugin/skills/tickets-zordon/scripts/shifu.test.mjs plugin/skills/queue-jarvis/scripts/queue.test.mjs plugin/skills/tickets-zordon/board/test.mjs plugin/skills/teams-uhura/scripts/team.test.mjs` -> the four `F216` tests fail.
  `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest`, `sh plugin/practice/scripts/check-tickets.sh --selftest`, `node plugin/skills/tickets-zordon/board/artifact.mjs --selftest`, `node plugin/skills/holo-r2d2/scripts/holo.mjs --selftest` -> each fails on its F216 case. The next-id and archive pins pass at once (they pin, no code change) - say so.

- [ ] Step 3: implement.
  - `shifu.mjs:13` add `c: 'Coded'`; `:40` class `[c%vx~!>? -]`; `:49-51`:
    ```js
    const open = mode === 'verify' ? ['Coded'] : ['Coded', 'Testing', 'Verified'];
    const eligible = boardRows(board).filter(row => open.includes(row.state));
    const tickets = requested.length ? eligible.filter(row => requested.includes(row.id)) : eligible;
    ```
    `:225` `new Set(['Coded', 'Testing', 'Verified', 'In progress'])` (a report row's states: before `Coded`; after `Verified`, `In progress` or `Testing`).
  - `queue.mjs:7` add `c: 'coded'`; `:12` class `[ ~!?%v^cx>-]`; `:11` list gains `decide-from`.
  - `artifact.mjs:22` add `"c": ["coded", "[c]"],   // F216: coded - landed, waits on verify-shifu`; `:34` class `[ x~!?%v^c>-]`; `:37` list gains `decide-from`; `:94` add `["coded", "coded"]` after `inprogress`.
  - `index.html:516` add `{ k: "c", key: "coded", label: "coded", bucket: "open" },` after the in-progress entry; `:527` `SORT = { "~": 0, "c": 1, "%": 2, "^": 3, "v": 4, "!": 5, "?": 6, ">": 7, " ": 8, "x": 9, "-": 10 }`; `:553` class `[ x~!?%v^c>\-]`; `:569` list gains `decide-from`; `:631` set gains `"c"`; `:267-268` add `li.row[data-st="c"]` to both selector lists. `refresh.mjs:42` class `[ x~!?%v^c>\-]`.
  - `holo.mjs:1080` class `[ ~c%v^!? >x-]`; `:1085` add `c: 'Coded'`.
  - `team.mjs:436` `verbs` gains `coded: 'coded'`.
  - `pending.sh:147` add `&& m != "c"`; `:166` list gains `decide-from`; `:175` `cd = c["c"] + 0`, added to the open sum and printed `CODED=` before `TESTING=`; `:490-491` `LB["c"] = "coded"`, `G = "~c%^v!? "`. `pending.ps1:132, 180, 577` arrays gain `'c'`; `:163` list gains `decide-from`; `:183` sum gains `$n['c']`; `:185` `('CODED=' + $n['c'])` before `TESTING`; `:638` `'c' = 'coded'`; `:639` order `'~', 'c', '%', '^', 'v', '!', '?', ' '`.
  - `check-tickets.sh:293` class `[ ~!?%v^c]`; `:297` list gains `decide-from`.

- [ ] Step 4: run them, confirm they pass. The commands of Step 2 -> 0 failures / `ok` / `selftest: ok`; plus `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/pending.ps1 --selftest` when `pending.sh --selftest` does not already run the ps1 itself.

- [ ] Step 5: commit.
  `git add plugin/skills/tickets-zordon/scripts/pending.sh plugin/skills/tickets-zordon/scripts/pending.ps1 plugin/practice/scripts/check-tickets.sh plugin/practice/scripts/next-id.sh plugin/practice/scripts/archive-tickets.sh plugin/skills/tickets-zordon/board plugin/skills/queue-jarvis/scripts plugin/skills/tickets-zordon/scripts/shifu.mjs plugin/skills/tickets-zordon/scripts/shifu.test.mjs plugin/skills/holo-r2d2/scripts/holo.mjs plugin/skills/teams-uhura/scripts && git commit -m "F216: board readers learn [c] coded and [decide-from:]"`

### Task 4: ops board - model, pane, TUI, insights   (build=opus)

SATISFIES: R16 (ops board)

**Files:**
- Modify: `plugin/mods/ops-board/types/index.d.ts:1, 55`
- Modify: `plugin/mods/ops-board/hooks/lib/board.ts:15, 22-24, 76, 79, 85, 109, 216, 222, 224`; `bandlines.ts:30-34, 116`; `dashboard.ts:37`; `diagnose.ts:16`; `rules.ts:47`; `team.ts:98`; `ticketsmodel.ts:70, 104, 306-311, 334-337`; `calls.ts:9, 37-38, 58`
- Modify: `plugin/mods/ops-board/hooks/status.tsx:21, 75` (comments)
- Modify: `plugin/mods/ops-board/ops/draw.ts:197-198, 213-214, 446, 499, 1275`
- Test: `plugin/mods/ops-board/tests/board.test.ts`, `model.test.ts`, `band.test.tsx`, `reconcile.test.tsx`, `status.test.tsx`; `plugin/mods/ops-board/ops/tests/insights.test.mts`, `draw.test.mts`

**Interfaces:**
- Consumes: `ticket-meta coded <ID>`; `reconcile` lines `<ID> [~] -> [c]  <why>`; Close no longer accepted on `[v]`.
- Produces: `Box` including `'c'`; call `'meta-coded'` with args `[id]`.

- [ ] Step 1: write the failing tests, each a new test after that file's F207 test, in that file's helpers:
  - `board.test.ts`: `parseBoard('- [c] F1 - coded [decide-from: ~]\n')` gives one ticket, `box === 'c'`, title `coded`; `isOpen` true; `STATE_NAME.c === 'coded'`; `GROUPS.map(g => g.box)` starts `['~', 'c', '%', '^', 'v']`; the count line (`board.ts:216`) of a board with one `[c]` row contains `1 coded`.
  - `model.test.ts`: `canApply({ id: 'F1', from: '~', to: 'c', why: 'w' })` is true and `applyOf` of it is `{ call: 'meta-coded', args: ['F1'] }`; `canApply({ id: 'F1', from: '~', to: '%', why: 'w' })` is false; `closeChoices` of a `[v]` ticket is `[]`, of a `[%]` ticket `['close-system-test', 'close-not-possible', 'fail']`, of a `[^]` ticket `['close', 'fail']`.
  - `band.test.tsx`: a board with one `[c]` row shows the coded count in the band.
  - `ops/tests/insights.test.mts`: `ticketInsights` of a board with one `[c]` row has a status row `box:c` labelled `coded` with count 1, and the open total counts it.
  - `ops/tests/draw.test.mts`: the count line contains `1 coded`; a `[c]` row draws its session tag as a `[~]` row does.
  - `status.test.tsx`, `reconcile.test.tsx`: the F207 expectations that a `[v]` ticket offers Close, and that a `[%]` proposal applies with `meta-testing`, are rewritten to the two `model.test.ts` facts above.

- [ ] Step 2: run them, confirm they fail.
  From `plugin/mods/ops-board/ops`: `node --import ./loader.mjs --test tests/insights.test.mts tests/draw.test.mts` -> the F216 tests fail.
  Pane tests: a scratch directory named `ops-board` outside the repo (under the session scratchpad) holding copies of `plugin/mods/ops-board/.claude-plugin`, `hooks`, `types`, `tsconfig.json`, `README.md`, `ops/` without `ops/tests`, and a `tests/` with `fixtures.ts`, `agentworld.ts` and `board.test.ts`, `model.test.ts`, `band.test.tsx`, `reconcile.test.tsx`, `status.test.tsx`; then `C:/Users/Ikran/.local/bin/claude.exe plugin test <scratch>/ops-board` -> the F216 tests fail (type error on `'c'` first).

- [ ] Step 3: implement.
  - `types/index.d.ts:1`: `export type Box = ' ' | '~' | 'c' | '%' | '^' | 'v' | '!' | '?' | '>' | 'x' | '-'   // F207: ^ live testing; F216: c coded`.
  - `board.ts`: `:15` add `c: 'amber'`; `:24` `OPEN = [' ', '~', 'c', '%', '^', 'v', '!', '?']` (comments `:22-23` say so); `:76` add `c: 'coded'`; `:79` add `{ box: 'c', title: 'CODED' }` after `'~'`; `:85` class `[ ~c%v^!?>x-]`; `:109` list gains `decide-from` after `decide`; `:216` after the in-progress part `${n('c') ? ` · ${n('c')} coded` : ''}`; `:222` `['~', 'c', '%', '^', 'v', '!', '?', '>', ' ']`; `:224` add `{ box: 'c', title: 'Coded' }` after `'~'`.
  - `bandlines.ts:34`: the counts object gains `coded: n('c')` (its type too); `:116` add `['c', c.coded ?? 0]` after `'~'`.
  - `dashboard.ts:37`: `${count('c') ? `${count('c')} coded / ` : ''}` before the testing count.
  - `diagnose.ts:16`: `const BUILT = ['x', 'c', '%', '^', 'v']`.
  - `rules.ts:47`: add `c: 'coded'`.
  - `ticketsmodel.ts:70` `OPEN_STATES = ['~', 'c', '%', '^', 'v', '!', '?', ' ', '>']`; `:104` add `c: 'code'`; `:306-311`:
    ```ts
    export const canApply = (p: Proposal) => p.to !== p.from && ' ~c!'.includes(p.to)
    export const applyOf = (p: Proposal): { call: Call; args: string[] } =>
      p.to === ' ' ? { call: 'meta-unblock', args: [p.id] }
        : p.to === '~' ? { call: 'meta-start', args: [p.id] }
        : p.to === 'c' ? { call: 'meta-coded', args: [p.id] }
        : { call: 'meta-block', args: [p.id, p.why] }
    ```
    `:337` `!t ? [] : t.box === '%' ? ['close-system-test', 'close-not-possible', 'fail'] : t.box === '^' ? ['close', 'fail'] : []` (comment `:334`: a `[v]` ticket goes to testing or live first).
  - `calls.ts:9` add `| 'meta-coded'`; after `:58` `'meta-coded':          { script: META, sh: a => ['coded', ...a], ps: a => ['coded', ...a] },   // F216 [id]`; `:37` comment lists it.
  - `draw.ts:197` after in progress `+ (n('c') ? ` · ${n('c')} coded` : '')`; `:213` before the testing segment `if (n('c')) segs.push(dim(' · '), { text: `${n('c')} coded`, color: paint('c') })`; `:446` add `c: 'Coded'`; `:499` `(t.box === '~' || t.box === 'c' || t.box === '%' ? t.session : null)`; `:1275` add `['c', 'o']` after `['~', '+']`.
  - The status dialog keeps offering pending / blocked / deferred on `[ ] [!] [>]` rows; a `[!] -> deferred` or `[>] -> blocked` pick now comes back as ticket-meta's refusal in the dialog's result line - no new filter.
  - `status.tsx:21, 75`, `team.ts:98`, `bandlines.ts:30`: comments name `[c]` / drop `[v]` from Close.

- [ ] Step 4: run them, confirm they pass.
  From `plugin/mods/ops-board/ops`: `node --import ./loader.mjs --test tests/insights.test.mts tests/draw.test.mts tests/state.test.mts tests/mod-tickets-assign.test.mts` -> 0 failures.
  `C:/Users/Ikran/.local/bin/claude.exe plugin test <scratch>/ops-board` (the Step 2 scratch copy, refreshed) -> every `F216` test passes; the only failures are the ones that fail on main before this task (run it once on the unchanged tree first and keep the list).

- [ ] Step 5: commit.
  `git add plugin/mods/ops-board && git commit -m "F216: ops board - [c] coded in the model, pane, TUI and insights; reconcile applies coded; Close not offered on verified"`

### Task 5: docs, the landing calls, generated host copies, the editor flags   (build=opus)

SATISFIES: R2, R16 (Legend in SKILL.md, docs), R18

**Files:**
- Modify: `plugin/skills/relay-morpheus/references/marathon.md:392, 566-595, 643-649`; `chain.md:27, 152-155`
- Modify: `plugin/commands/gauntlet-run.md:56-61`; `pending-sentinel.md:30, 50`; `verify-shifu.md:10, 16`; `sync-zordon.md:12`
- Modify: `plugin/skills/relay-morpheus/templates/marathon-workflow.js:9, 22, 32, 149, 163` (comments and the verifier prompt's words only - no logic)
- Modify: `plugin/skills/tickets-zordon/SKILL.md:28, 141-147, 240, 366-394, 432, 508-512, 525, 543-550, 564-611, 811, 968`; `plugin/PLATFORMS.md:401-403`; `plugin/skills/build-jarvis/SKILL.md:123`; `plugin/skills/grayskull-power/SKILL.md:96`
- Modify: `docs/status-flow-editor.html:147-174` (`exists: true` on the 20 built edges)
- Regenerate: `plugin/host-commands/*`

**Interfaces:**
- Consumes: `ticket-meta coded <ID>`, `ticket-meta flow`, `verify` on `[c]`, `select verify` returning `Coded` rows.
- Produces: nothing other tasks use.

- [ ] Step 1: the failing check. `node plugin/practice/scripts/generate-commands.mjs --check` passes now; after the edits to `plugin/commands/*.md` and before `--write` it must fail - that is the red. And: `git grep -n "gauntlet landed, verify-shifu next" -- plugin` lists 5+ lines now; done means 0.

- [ ] Step 2: edit. The wording, exact where it is a command:
  - Landing, everywhere (`marathon.md:643-649`, `gauntlet-run.md:56-58`, `marathon-workflow.js:22`): `ticket-meta coded <ID>` with `SKILLATOR_MODE=workflow TEAMS_STATUS_POSTS=off` for that one call (`sh <skills>/tickets-zordon/scripts/ticket-meta.sh coded <ID>`, PowerShell `<skills>/tickets-zordon/scripts/ticket-meta.ps1 coded <ID>`). "The ticket goes to Coded `[c]`, never done `[x]`: the closing verify-shifu pass selects it; PASS moves it to Verified `[v]`, FAIL back to In progress `[~]`, OWNER to Testing `[%]`; done stays a separate close (a live test or a `--no-live` reason, F207)."
  - The closing pass (`marathon.md:566-595`, `gauntlet-run.md:59-61`, `marathon-workflow.js:9, 32, 149, 163`): "whose `state` is `Coded`", "moved to Coded", `previous:"Coded"`, "PASS moves the ticket to Verified; FAIL moves it back to In progress; OWNER moves it to Testing".
  - `chain.md:152-155`: "`passed:false` -> the ticket stays `[~]`, the `why` in the run file's ruling. `passed:true` -> `ticket-meta coded <ID>` (`[c]`) only when the evidence names a check that ran." `chain.md:27`: add "`[c]` (coded, waiting on verify-shifu)" to the boxes a run does not pick. `chain.md:77` stays (`RM board` is still how a run flips `~`).
  - `pending-sentinel.md:30`: skip list gains `[c]` (coded: `/verify-shifu` next); `:50`: a landed stage's ticket is flipped with `ticket-meta coded <ID>`.
  - `verify-shifu.md:10`: "Without IDs, use every Coded row. With IDs, check the Coded rows among them and report the others as unavailable." `:16` unchanged in meaning; where it names the resulting boxes: PASS Verified, FAIL In progress, OWNER Testing.
  - `sync-zordon.md:12` and `tickets-zordon/SKILL.md:508-512, 525, 543-550`: reconcile proposes `[c]` for landed work, never `[%]`; the box table gains the row `| `[c]` coded | built and landed; verify-shifu rules on it | `; `[%]` -> `ticket-meta testing <ID> <what test>` is "from `[v]`".
  - `tickets-zordon/SKILL.md:28`: `Legend: `[ ]` pending · `[~]` in-progress · `[c]` coded · `[%]` testing · `[^]` live · `[v]` verified · `[!]` blocked · `[?]` decide · `[>]` deferred · `[x]` done · `[-]` cancelled`. `:141-147`: the example block becomes
    ```
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh coded F12                          # [~] -> [c] coded: landed, verify-shifu next
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh verify F12 pass unit tests green   # [c] -> [v]; fail -> [~]; owner -> [%]
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh testing F12 dev team run           # [v] -> [%] dev-team testing
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass --no-live system-test   # [%] -> [x], says why no live test (or: not-possible); fail -> [~]
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh live F12 @asha     # [%] or [v] -> [^] live testing, [live-tester: @asha]
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass    # the live tester's word: [^] -> [x]; fail -> [~]
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh done F12 --no-live system-test abc1234  # [%] -> [x] + tag, ` **Done <date>: ..**`; from [^]: done F12 abc1234
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh flow               # the allowed moves: key TAB [from] TAB [to]
    ```
    `:240, 366-394, 564-611`: rewritten to the DESIGN table - landing is `coded`; verify rules on `[c]`; `done` closes only from `[%]` (with `--no-live`) or `[^]`; `decide` from `[ ]` or `[~]`, `decided` returns to where it was (`[decide-from: ~]`); a refused move names the allowed boxes; `docs/status-flow.json` is the drawing and `flow.test.mjs` holds it equal to `ticket-meta flow`. `:432, 811, 968`: the open-box lists gain `[c]`.
  - `PLATFORMS.md:401-403`: `/verify-shifu` re-checks every `[c]` ticket; PASS `[v]`, FAIL `[~]`, OWNER `[%]`.
  - `build-jarvis/SKILL.md:123`: after the start sentence, "When the build has landed (reviewed, committed), mark it `ticket-meta coded <ID>` - `[c]`; `/verify-shifu` rules on it from there." `grayskull-power/SKILL.md:96`: "`[~]` on start, `[c]` when it lands, `[x]` only after testing."
  - `docs/status-flow-editor.html:147-174`: `exists: false` -> `exists: true` on every edge except the five under `// prioritisation (F217)`.

- [ ] Step 3: regenerate. `node plugin/practice/scripts/generate-commands.mjs --write`

- [ ] Step 4: confirm.
  `node plugin/practice/scripts/generate-commands.mjs --check` -> exit 0.
  `git grep -n "gauntlet landed, verify-shifu next" -- plugin` -> no lines.
  `git grep -n -E "ticket-meta(\.sh|\.ps1)? testing <ID> '" -- plugin` -> no lines.
  `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs` -> 4 pass (the editor edit did not touch the JSON).
  The command-file tests that read these docs: `node --test plugin/practice/scripts/generate-commands.test.mjs` -> 0 failures; `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/commands/gauntlet-plan.test.ps1` -> its pass line.

- [ ] Step 5: commit.
  `git add plugin/skills/relay-morpheus plugin/commands plugin/host-commands plugin/skills/tickets-zordon/SKILL.md plugin/PLATFORMS.md plugin/skills/build-jarvis/SKILL.md plugin/skills/grayskull-power/SKILL.md docs/status-flow-editor.html && git commit -m "F216: landing is ticket-meta coded; verify-shifu rules on [c]; docs and host copies"`

### Controller steps (not an implementer's; after Task 5 is reviewed and merged)

1. `TICKETS.md:3` Legend: ``[c]` coded` after in-progress - the board keeper's edit (tickets-zordon), in a `board:` commit.
2. The landing-marked rows: `grep -n '^- \[%\].*(testing: gauntlet landed, verify-shifu next)' TICKETS.md` -> each to `[c]`, that note removed, same commit. (Owner's yes first - Q4.)
3. F216's own row: `ticket-meta coded F216` - the first real use.

## VERIFICATION

Targeted only (the machine is low on memory): one command at a time, no whole-suite sweep, no `claude plugin test` on the full tests folder.

1. `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` -> last line `ok`, no line starting `FAIL`.
2. `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest` -> `ok`.
3. `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs` -> `pass 4`, `fail 0`.
4. `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh flow | wc -l` -> `35`; `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh flow | sed -n 2p` -> `coded	[~]	[c]`.
5. `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest` -> `ok`; `sh plugin/practice/scripts/check-tickets.sh --selftest` -> its pass line.
6. `node --test plugin/skills/tickets-zordon/scripts/shifu.test.mjs plugin/skills/queue-jarvis/scripts/queue.test.mjs plugin/skills/tickets-zordon/board/test.mjs plugin/skills/teams-uhura/scripts/team.test.mjs` -> `fail 0`.
7. `node plugin/skills/tickets-zordon/board/artifact.mjs --selftest` -> `selftest: ok`; `node plugin/skills/holo-r2d2/scripts/holo.mjs --selftest` -> its pass line.
8. From `plugin/mods/ops-board/ops`: `node --import ./loader.mjs --test tests/insights.test.mts tests/draw.test.mts tests/state.test.mts tests/mod-tickets-assign.test.mts` -> `fail 0`.
9. The pane scratch run of Task 4 Step 4 -> every `F216` test passes, no failure that main does not already have.
10. `node plugin/practice/scripts/generate-commands.mjs --check` -> exit 0.
11. A live round trip in a throwaway repo, both ports on one board (proves the arrows end to end and the refusal text):
    ```sh
    T=$(mktemp -d) && cd "$T" && git init -q . && git config user.email t@x.com && git config user.name t \
      && printf -- '- [ ] F1 - Thing\n' > TICKETS.md && git add -A && git commit -qm init
    M=C:/tools/Projects/skillator2/plugin/skills/tickets-zordon/scripts
    sh $M/ticket-meta.sh start F1 && sh $M/ticket-meta.sh done F1
    ```
    -> `- [~] F1 - Thing ..` then `ticket-meta: F1 is [~] in progress - done is allowed from: [^] live testing, [x] done`, exit 1.
    ```sh
    sh $M/ticket-meta.sh coded F1 && powershell -NoProfile -ExecutionPolicy Bypass -File $M/ticket-meta.ps1 verify F1 fail export test red
    ```
    -> `- [c] F1 ..` then `- [~] F1 - Thing (verified FAIL <today>: export test red) ..`.
12. On the real board, read-only: `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh reconcile` prints no `-> [%]` line; `sh plugin/skills/tickets-zordon/scripts/pending.sh --kv` prints a `CODED=` line.

## TRACE

| id | short form | code | test |
|---|---|---|---|
| R1 | `[c]`, `coded` from `[~]` | NONE (`ticket-meta.sh:cmd_coded`, `ticket-meta.ps1:Do-Coded`) | NONE (`ticket-meta.sh:selftest` `F216: coded`, `coded F300` refusal; ps1 `Invoke-Selftest` same) |
| R2 | every landing -> `[c]` | NONE (`marathon.md:643`, `gauntlet-run.md:56`, `chain.md:152`, `pending-sentinel.md:50`, `build-jarvis/SKILL.md:123`) | NONE (Task 5 Step 4: `git grep "gauntlet landed, verify-shifu next"` empty; `generate-commands.mjs --check`) |
| R3 | verify on `[c]`, PASS `[v]` | NONE (`ticket-meta.sh:cmd_verify`) | NONE (selftest `F216: verify pass`, `verify F308 pass` refusal) |
| R4 | FAIL -> `[~]`, no cap | NONE (`cmd_verify`) | NONE (selftest `F216: verify fail`, `F216: a failed verify lands again`) |
| R5 | OWNER -> `[%]` | NONE (`cmd_verify`) | NONE (selftest `F216: verify owner`) |
| R6 | testing from `[v]` | NONE (`cmd_testing`, `FLOW_TABLE`) | NONE (selftest `F216: testing from [v]`, `testing F301` / `testing F322` refusals) |
| R7 | live from `[%]`, `[v]` | NONE (`cmd_live`) | NONE (selftest `F216: live from [v]`, `F216: live from [%]`, `live F322` refusal) |
| R8 | pass closes from `[%]` with reason, from `[^]` | NONE (`cmd_tested`, `cmd_done`) | NONE (selftest `F216: close from [%]`, `F216: live pass`, `tested F319 pass --no-live` refusal) |
| R9 | fail -> `[~]` from `[%]`, `[^]` | NONE (`cmd_tested`) | NONE (selftest `F216: fail from [%]`, `F216: live fail`, `tested F319 fail` refusal) |
| R10 | decide from `[ ]`, `[~]` | NONE (`cmd_decide`) | NONE (selftest `F216: decide from [ ]`, `decide F322` / `F316` / `F317` refusals) |
| R11 | decided returns to its origin | NONE (`edit_line` `FLOW_KEY` block, `[decide-from: ~]`) | NONE (selftest `F216: decide from [~] records the origin`, `F216: decided back to [~]`, `F216: a [?] row with no origin returns to [ ]`) |
| R12 | unblock -> `[ ]` | NONE (`cmd_unblock`) | NONE (selftest `F216: unblock`, `unblock F300` refusal) |
| R13 | undrawn moves refused, boxes named | NONE (`edit_line` flow guard, `flow_allowed`; ps1 `Get-FlowAllowed`) | NONE (selftest `no216` x26 + board byte compare; ps1 `No216` x26) |
| R14 | the drawing equals the allowed moves | NONE (`docs/status-flow.json` edges, `cmd_flow`) | NONE (`flow.test.mjs` `every move ticket-meta allows is drawn, and every drawn move is allowed`) |
| R15 | both ports, every arrow | NONE (`ticket-meta.ps1:$script:FlowTable`) | NONE (`flow.test.mjs` `ticket-meta.ps1 flow prints the same table`; the two F216 selftest blocks) |
| R16 | every reader shows `[c]` | NONE (files of Tasks 3-4; DESIGN section 5) | NONE (`shifu.test.mjs` / `queue.test.mjs` / `board/test.mjs` / `team.test.mjs` `F216` tests; `pending.sh --selftest`; `check-tickets.sh --selftest`; `ops/tests/insights.test.mts`; `tests/board.test.ts`) |
| R17 | nothing unmovable | NONE (DESIGN section 6; `decided` default `[ ]`) | NONE (selftest `F216: a [?] row with no origin returns to [ ]`; `F216: close from [%]`, `F216: testing from [v]` - a legacy `[%]` / `[v]` row moves) |
| R18 | gauntlet lands `[c]`, verifies `[c]` | NONE (`marathon.md:566-595, 643`, `shifu.mjs:selectTickets`) | NONE (`shifu.test.mjs` `F216: select verify takes coded rows`) |

## Decisions

- Ruling: approach B, one embedded table per port - the enforced rows are the printed rows - if wrong, the two copies drift; `flow.test.mjs` test 4 catches it on Windows only.
- Ruling: the landing command is `ticket-meta coded <ID>`, no note - the box says it, and `coded` reads like `testing` / `tested` / `decided` - if the owner wants another word, it is one key in two tables plus the docs.
- Ruling: the decide origin is the tag `[decide-from: ~]`, absent = `[ ]` - legacy `[?]` rows need no migration and a tag is what the readers already strip - if wrong, seven tag lists carry a key nobody writes.
- Ruling: `verify` works on `[c]` only; a re-verify of a `[v]` or `[%]` row is refused - the flow draws no such arrow - cost: a wrong PASS is corrected by `testing` then `tested fail`, two moves.
- Ruling: `done` stays, on the drawn close edges only (`done --no-live` from `[%]`, `done` from `[^]`), plus `[x] -> [x]` to add the Done note - the editor draws testing -> done and live -> done and names Ops Close; `done` is that close with the tag and evidence - if the owner meant `done` to go away, three rows leave the table.
- Ruling: rows with `from = to` (note, tester, decider, reason changes) are allowed and listed - they move no box, so the flow test ignores them - if wrong, `live` could no longer change a live tester.
- Ruling: the plain-pass and plain-done hints on `[%]` keep their F207 / A255 text - they name the reason flag, which the generic line would not - cost: two refusals not in the one format.
- Ruling: `status` (the ops board's guarded command) follows the table: `[!] -> deferred` and `[>] -> blocked` are now refused; the dialog shows ticket-meta's message, no new UI filter - the flow draws neither - cost: one dead choice in the dialog for `[!]` / `[>]` rows.
- Ruling: `reconcile` stops proposing `[%]`; landed `[~]` -> `[c]`, landed `[ ]` -> `[~]` - one drawn move per proposal - cost: a `[ ]` row whose work landed takes two reconcile passes.
- Ruling: verify-shifu `select verify` takes Coded rows only - verify is refused elsewhere, so selecting other rows would only produce refusals - cost: the 76 legacy `[%]` rows are not swept (Q4).
- Ruling: `chain.md` `passed:false` leaves the ticket `[~]` instead of `[ ]` - the flow draws no `[~] -> [ ]` - cost: a failed stage's ticket shows as in progress until someone picks it up.
- Ruling: the flow test compares `docs/status-flow.json` (the export), not the editor's built-in default - the ticket names the exported flow as the truth - cost: an editor default edited later is not checked until exported.
- Ruling: `hand cancel` is a table row with no command - the drawing has pending -> cancelled by tickets-zordon and the sets must be equal - if a `ticket-meta cancel` is wanted it is a new ticket.
- Ruling: `[c]` is amber on the ops board, glyph `o` in the TUI bar - it is still the build's side of the line - cosmetic if wrong.
- Ruling: next-id, archive-tickets, renumber and intake get a pin test, no code - they match any box character.
- Ruling: no version bump here - the bump rides the push, which the owner asks.

### Owner answers (2026-11-29) - these override the design text above where they differ

- Ruling (Q1, from the owner's pasted flow earlier this session): the editor's 25 default arrows ARE the owner's drawing - the pasted JSON's edges were identical to the default, only positions changed. Task 1 writes them into docs/status-flow.json.
- Ruling (Q2, owner chose a): `assign <ID> @who` changes the owner and KEEPS the box; it reopens to `[ ]` only from `[x]` / `[-]`. So the table gains two rows `assign|x|space` and `assign|-|space` (plus the same-box rows for every other box), and the flow file gains the two reopen arrows done -> pending and cancelled -> pending by `assign` if the drawing lacks them - nothing goes around the flow. Tasks 1 and 2 implement it with selftest cases (assign on `[~]` keeps `[~]`; on `[x]` gives `[ ]`). Line 101 above is superseded.
- Ruling (Q3, owner chose a - inside F216): `relay-morpheus board <ID> <mark>` obeys the flow - new Task 6. Line 846's "RM board is still how a run flips ~" stays true only because `[ ] -> [~]` is drawn.
- Ruling (Q4, owner answered "3 but leave already verified"): after merge, controller step 2 moves every `[%]` row to `[c]` EXCEPT rows verify-shifu already ruled on (a `(verify: ..)` note, e.g. the 2026-11-29 OWNER verdicts), which stay in `[%]` for their owner check. Read as: move the landed-but-unverified ones; reported back to the owner for correction.

### Task 6: relay-morpheus board obeys the flow   (build=opus, after Task 2)

Files: plugin/skills/relay-morpheus/hooks/relay-morpheus.sh (cmd_board, ~:877-883), relay-morpheus.ps1 (~:1740), their selftests.
Interface: `RM board <ID> <mark>` reads the ticket's current box, and writes only when `ticket-meta flow` prints a row `<any key>|<from>|<to>` for that move (from = current box, to = mark); else it exits non-zero with the CONSTRAINTS refusal line (naming the boxes the flow allows from the current box) and the board is untouched. Same-box writes stay a no-op as today. No ticket-meta available (RELAY_TICKET_META points nowhere) -> refuse any mark but `~` from `[ ]`, with a note.
Test-first: selftest cases in both ports - `[ ] -> ~` allowed; `[~] -> x` refused naming `c` (and decide/block targets); `[c] -> v` refused unless via verify? -> it IS drawn (verify), so allowed; no-ticket-meta case. Run: the relay-morpheus F80/F109 selftest slices (scratchpad mk-f80.sh pattern) and `node --test plugin/skills/relay-morpheus/tests/*.test.mjs`.

## Self-review (PRACTICE §3)

1. Coverage - R1-R18 each name a task in TRACE; R2 and R18 are doc and select changes (Tasks 3, 5), R17 is section 6 plus the legacy-row selftest cases. Fixed inline: R16's Teams verb had no task - added to Task 3.
2. Placeholders - Task 2 Step 1 and the three one-test-per-file items in Tasks 3-4 give exact fixtures, commands and expected values and point at the in-file F207 test for helper spelling, because those helpers differ per file; no step lacks its expected result. The ps1 selftest lists two of the 52 cases in full and binds the rest one for one to Task 1's lines.
3. Type consistency - keys, box names and the refusal line are spelled once in CONSTRAINTS and reused: `FLOW_KEY` (sh) / `$o.flow` (ps1); `flow_from` / `Get-FlowFrom`; `flow_allowed` / `Get-FlowAllowed`; `cmd_coded` / `Do-Coded`; call `meta-coded`; state name `Coded` (shifu, holo) vs `coded` (queue, board page, ops, Teams) - each file keeps the case its other states use.
4. Contradictions - `done` on `[%]`: plain is the hint, `--no-live` is the move; stated in sections 1, 2 and the selftest. `testing` on `[%]` is a note change, not a refused "other box". Table order of `live` from boxes is `[v]`, `[%]`, `[^]` - the refusal text in the selftest uses that order.
5. Scope - one coherent change in five serial tasks; the RM board writer and `assign` are left as questions, not folded in.
