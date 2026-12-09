# Plan — dev testing, bench testing, live testing

Design: `docs/plans/dev-bench-live-design.md`. Spec: `specs/dev-bench-live/spec.md`. SATISFIES: R1–R24.

Classification: architectural. The board file format gains a box, and every reader of a ticket mark depends on it. This plan does not build it. F262 does.

Do not edit `docs/status-flow.json` or `docs/status-flow-editor.html` except inside Task 1, in the same change as `FLOW_TABLE`. `plugin/skills/tickets-zordon/scripts/flow.test.mjs` fails when the drawing and `ticket-meta flow` differ.

CONSTRAINTS:
- The dev-testing mark is `%`. The visible name is `dev testing`. No existing `[%]` row changes mark.
- The bench mark is `b`. The visible name is `bench testing`. The tag is `[bench-tester: @handle]`. The team role is `bench-tester`. The command is `ticket-meta bench <ID> @handle`.
- The live mark stays `^`. The visible name stays `live testing`. `live` starts from `[b]` or changes the tester on `[^]`. It refuses `[%]`.
- A `--no-live` close from `[%]` or `[b]` writes ` (no live test: planned for system test)` or ` (no live test: not possible)`. A plain pass closes only from `[^]`.
- A `--no-live` close from `[%]` drops `[bench-tester:]` and `[live-tester:]`. A `--no-live` close from `[b]` keeps `[bench-tester:]` and drops `[live-tester:]`. `live` from `[b]` keeps `[bench-tester:]`.
- `tested fail` from `[%]`, `[b]` or `[^]` goes to `[~]` and keeps the tester tag of the stage it left.
- Bench paint is `#5fd7af`. Dev testing stays `#00afd7`. Live testing stays `#5f87ff`.
- The bench node in both drawing files is `{"id":"bench","kind":"status","box":"[b]","name":"bench testing","x":520,"y":600}`. The testing node's name is `dev testing`. Its id, box, x and y stay.
- sh and ps1 print the same flow table and the same command results.
- verify-shifu still rules only on `[c]` and still lands pass and owner in `[%]`.
- A documentation ticket is refused for bench assignment, as it is for tester and live.
- The letter `b` is added beside `c` in a box character class, never beside `-`. The comment that says `- [b]` means any box. It is not the bench mark.

### Task 1: ticket-meta and the drawing

SATISFIES: R1, R2, R3, R6, R7, R8, R9, R10, R11, R12, R13, R23.

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.sh` (`FLOW_TABLE` at the block that starts `start| |~`, `box_name`, the `live` command, a new `bench` command copied from `live` with the substitutions below, the tag order list that contains `tester live-tester`, header comments for `tested`, `live` and `done`)
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.ps1` (the same table, names, commands and selftest strings)
- Modify: `docs/status-flow.json` (node name, new node, replace the `testing → live` edge)
- Modify: `docs/status-flow-editor.html` (the `DEFAULT` object, the same nodes and edges)
- Modify: `plugin/skills/tickets-zordon/scripts/flow.test.mjs` (node count 12 becomes 13; row count 48 becomes 54; `rows[47]` becomes `rows[53]`)
- Test: the selftests inside both ticket-meta scripts, and `flow.test.mjs`

**Interfaces:**
- Consumes: nothing earlier
- Produces: `ticket-meta bench <ID> @handle`, `ticket-meta live` from `[b]` only, `ticket-meta flow` rows below, box names `dev testing` and `bench testing`

In both ports, replace the flow row `live|%|^` with:

```
bench|%|b
bench|b|b
live|b|^
```

Leave `live|^|^`. Add `tested pass --no-live|b|x`, `tested fail|b|~`, `done --no-live|b|x` and `assign|b|b`. The table is 54 rows. The last row stays `hand cancel| |`.

`box_name` for `%` returns `dev testing`. For `b` it returns `bench testing`.

The `bench` command is the `live` command with these substitutions: flow key `bench`, mark `b`, tag `bench-tester`, role `bench-tester`, start box `%`, same-tag change on `b`. The refusal for any other box is `<ID> is [<mark>] <name> - bench is allowed from: [%] dev testing, [b] bench testing`.

`live` no longer has a row from `%`. Its refusal names `[b] bench testing, [^] live testing`.

A `--no-live` close sets the drop for `live-tester` as it does now. From `%` it also drops `bench-tester`. From `b` it does not drop `bench-tester`.

- [ ] Step 1: in each selftest, add a fixture member `@ben: ben@x.com` with `role: bench-tester`, and these cases. Expect exit 0 and the box and tag named in the comment, unless the line says refuse.
  - `bench F90 @ben` on `[%]` writes `[b]` and `[bench-tester: @ben]`, and drops a `(no live test: ..)` note.
  - `bench F90 @ben` again prints no change.
  - `bench F90 @asha` on `[b]` replaces the bench tester when `@asha` has the role.
  - `bench F90 @neo` refuses: not a bench tester. The line is unchanged.
  - `bench F91 @ben` on `[ ]` refuses, and the message contains `bench is allowed from: [%] dev testing, [b] bench testing`.
  - `live F90 @asha` on `[%]` refuses, and the message contains `live is allowed from: [b] bench testing, [^] live testing`.
  - `live F90 @asha` on `[b]` writes `[^]`, `[live-tester: @asha]`, and keeps `[bench-tester:]`.
  - `tested F90 pass --no-live system-test` on `[b]` writes `[x]`, keeps `[bench-tester:]`, and contains `(no live test: planned for system test)`.
  - `tested F90 pass --no-live not-possible` on `[%]` writes `[x]`, contains `(no live test: not possible)`, and contains neither bench-tester nor live-tester.
  - `done F90 --no-live system-test evidence` on `[b]` writes the same note and keeps `[bench-tester:]`.
  - `tested F90 pass` on `[b]` refuses.
  - `tested F90 fail` on `[b]` writes `[~]` and keeps `[bench-tester:]`.
  - `verify F90 pass evidence` on `[b]` refuses.
  - `pick F90` on `[b]` prints `skip F90 bench`.
- [ ] Step 2: replace every existing selftest string `[%] testing` with `[%] dev testing`, and `live is allowed from: [%] testing, [^] live testing` with `live is allowed from: [b] bench testing, [^] live testing`.
- [ ] Step 3: run `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` and confirm it fails on the missing `bench` command or the old live-from-`%` row.
- [ ] Step 4: implement the table, names, `bench`, the `live` start box, the close drops, and the drawing files as the design states. `flow.test.mjs`: `flow.nodes.length` is 13, the flow has 54 rows, the last row assertion reads `rows[53]`.
- [ ] Step 5: run `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest`, `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest`, and `node --test plugin/skills/tickets-zordon/scripts/flow.test.mjs`. All three pass.

### Task 2: every other reader of a box mark

SATISFIES: R14, R21. Starts after Task 1. Does not edit ticket-meta or the ops board.

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/pending.sh`
- Modify: `plugin/skills/tickets-zordon/scripts/pending.ps1`
- Modify: `plugin/practice/scripts/check-tickets.sh` (the F207 comment and the open-mark class that already accepts `^`)
- Modify: `plugin/skills/tickets-zordon/board/artifact.mjs` (the mark map, the count keys, the status order)
- Modify: `plugin/skills/tickets-zordon/board/test.mjs`
- Modify: `plugin/skills/queue-jarvis/scripts/queue.mjs` (`statuses` and `open`)
- Modify: `plugin/skills/relay-morpheus/hooks/relay-morpheus.sh` (the mark case and the name split)
- Modify: `plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1` (the same two lists)
- Modify: `plugin/skills/holo-r2d2/scripts/holo.mjs` (the ticket-line class near line 1080)
- Modify: `plugin/skills/teams-uhura/scripts/team.mjs` (the post that names the live tester)
- Test: `plugin/skills/teams-uhura/scripts/team.test.mjs`, `plugin/skills/tickets-zordon/board/test.mjs`, and each script's own selftest where it has one

**Interfaces:**
- Consumes: box `b`, name `bench testing`, tag `[bench-tester:]` from Task 1
- Produces: `BENCH=` beside `LIVE=` in pending `--kv`; open counts include bench; a Teams post for `bench` names the bench tester

- [ ] Step 1: add a board-page fixture row `- [b] F90 - On the rig [bench-tester: @ben]` and assert it counts as open bench, not as testing and not as live. Run `node --test plugin/skills/tickets-zordon/board/test.mjs` and confirm that assertion fails.
- [ ] Step 2: teach each reader `b`. The count word is `bench`, after `dev` and before `live`. `[%]` displays as dev testing. In `pending.sh`, `G` becomes `"~c%b^!? "` and `LB["%"]` is `dev testing`, `LB["b"]` is `bench testing`. The ps1 twin uses the same letters and labels. queue-jarvis maps `%` to `dev` and `b` to `bench`, and `open` contains both. relay-morpheus accepts mark `b` and names it `bench testing`. `holo.mjs` adds `b` beside `c` in its ticket-line class. The Teams post for a bench move includes the bench tester's handle, using the same sentence shape as the live-tester post.
- [ ] Step 3: run `node --test plugin/skills/tickets-zordon/board/test.mjs` and `node --test plugin/skills/teams-uhura/scripts/team.test.mjs`. Run pending's selftest on both ports if the script has one (`pending.sh` and `pending.ps1` with the argument the header calls its selftest). All pass.

### Task 3: ops board, both surfaces

SATISFIES: R15, R16, R17, R18, R19, R20, R24. Starts after Task 1. Does not edit the files in Task 2.

**Files:**
- Modify: `plugin/mods/ops-board/types/index.d.ts` (`Box` gains `'b'`; `Ticket` gains `benchTester`)
- Modify: `plugin/mods/ops-board/hooks/lib/board.ts` (`HEX` unchanged, `StateColor` and `STATE_COLOR` and `PAINT` gain `teal: '#5fd7af'`, `STATE_NAME`, `OPEN`, `countLine`, `GROUPS`, `STATUS_RANK`, `STATUS_VIEW`, the two classes `[ ~c%v^!?>x-]` become `[ ~cb%v^!?>x-]`, `assignRefusal` treats kind `bench` like `tester` and `live` for a documentation ticket, `tagIn` for `bench-tester`, `testerOf`, `TesterCol`, `testerCol`, `insightMatch`)
- Modify: `plugin/mods/ops-board/hooks/lib/ticketsmodel.ts` (`mineToTest`, `liveTesters`'s twin `benchTesters`, close labels and close args)
- Modify: `plugin/mods/ops-board/hooks/lib/insights.ts` (the column list, if it repeats the Testers columns)
- Modify: `plugin/mods/ops-board/hooks/lib/diagnose.ts` and `plugin/mods/ops-board/hooks/lib/rules.ts` where they list box marks
- Modify: `plugin/mods/ops-board/hooks/pane.tsx` and `plugin/mods/ops-board/hooks/assign.tsx`
- Modify: `plugin/mods/ops-board/ops/state.ts` and `plugin/mods/ops-board/ops/draw.ts`
- Test: `plugin/mods/ops-board/tests/board.test.ts`, `plugin/mods/ops-board/tests/model.test.ts`, `plugin/mods/ops-board/tests/status.test.tsx`, `plugin/mods/ops-board/tests/assign.test.tsx`, `plugin/mods/ops-board/tests/pane.test.tsx`

**Interfaces:**
- Consumes: `ticket-meta bench` and the close rules from Task 1
- Produces: `Box` includes `'b'`; `Ticket.benchTester`; close args for send-to-bench and the two bench no-live closes; Testers keys `bench`, `benchpass`, `benchfail`

`countLine` prints `dev` where it prints `testing`, and appends ` · N bench` only when N is above zero, in the same place it appends live.

`STATE_NAME['%']` is `dev testing` and `STATE_NAME['b']` is `bench testing`. `GROUPS` uses `{ box: '%', title: 'DEV TESTING' }` and inserts `{ box: 'b', title: 'BENCH TESTING' }` before live testing. `STATUS_VIEW` title for `%` is `Dev testing`, and it inserts `{ box: 'b', title: 'Bench testing' }` before live testing. `assignRefusal` refuses kind `bench` on a documentation ticket with the same sentence it uses for tester and live.

`testerOf` for `b` is `benchTester || tester`. For `x` and `-` it is `liveTester || benchTester || tester`. For `^` it stays `liveTester || tester`.

`insightMatch` for `benchpass`: `benchTester === who && box === 'x' && line includes '(no live test:' && !liveTester`. For `benchfail`: `benchTester === who && box` is not `b`, `x` or `-` && `!liveTester`.

Close labels:

- `[%]`: `Close: no bench or live test - planned for system test`, `Close: no bench or live test - not possible`, `Failed`, `Send to bench`.
- `[b]`: `Close: no live test - planned for system test`, `Close: no live test - not possible`, `Failed`, `Send to live`.
- `[^]`: the live pass and live fail labels stay.

Send to bench runs `ticket-meta bench`. Send to live still runs `ticket-meta live`. Assign's bench-tester kind lists members whose roles include `bench-tester`, and an empty list says to add `role: bench-tester` under a member. The chip label is `bench-tester`.

- [ ] Step 1: in `board.test.ts`, the empty `countLine` expectation replaces `0 testing` with `0 dev` and still omits bench when the count is zero. The `[%]` test expects `STATE_NAME['%']` `dev testing`, group title `DEV TESTING`, and `countLine` says `dev` where it said `testing`. `GROUPS.map(g => g.box).slice(0, 6)` becomes `['~', 'c', '%', 'b', '^', '!']`. Add one `[b]` ticket painted `#5fd7af`, counted open, and placed in the Bench column under its bench tester. Extend `model.test.ts` with the four new close labels and a documentation ticket refused for kind `bench`. Run those two tests and confirm the new and updated assertions fail.
- [ ] Step 2: implement the model, then the pane and the terminal board, so both surfaces share `board.ts` and `ticketsmodel.ts`.
- [ ] Step 3: run the ops board tests the way this repo runs them: `claude plugin test` on a scratch copy of `plugin/mods/ops-board` that includes `tests/board.test.ts`, `tests/model.test.ts`, `tests/status.test.tsx`, `tests/assign.test.tsx` and `tests/pane.test.tsx`, as `docs/sessions/session-2026-11-27-f207-live-testing.md` records. The new assertions pass, and the existing live-testing assertions still pass. Known unrelated pane failures stay listed and are not treated as this task's.

### Task 4: the words in the skill docs

SATISFIES: R4, R5, R22. Starts after Task 1. Markdown only.

**Files:**
- Modify: `plugin/skills/tickets-zordon/SKILL.md` (the legend in the file template, the `[live-tester:]` paragraph, the command comments for `live` / `tested` / `done`, the count-line formula, the "two exits from testing" section)
- Modify: `TICKETS.md` line 3, the legend only. Do not rewrite ticket rows.
- Modify: `plugin/skills/grayskull-power/SKILL.md` line 98
- Modify: `plugin/skills/audit-sherlock/references/field-guide.md` (the line that names `[%]` testing and `[^]` live testing)

**Interfaces:**
- Consumes: the names and commands from Task 1
- Produces: the legend text `[%]` dev testing · `[b]` bench testing · `[^]` live testing

The tickets-zordon legend and the count formula use `dev`, `bench` and `live` in that order. The "two exits" section becomes three stages: dev testing closes with `--no-live` or promotes with `bench`; bench testing closes with `--no-live` or promotes with `live`; live testing closes with `tested pass`. The skill states R4 and R5 in those words: bench testing is a rig test, a bench test, or any other hardware test; dev testing is the stage the developers run.

`grayskull-power/SKILL.md` line 98 becomes: `[~]` on start, `[c]` when it lands, `[x]` only after dev testing, or after bench testing or live testing when the ticket goes there.

The field guide names `[%]` dev testing, `[b]` bench testing and `[^]` live testing, and still says to preserve the board status.

- [ ] Step 1: edit the four files as written. Do not change a ticket row in `TICKETS.md`.
- [ ] Step 2: `git grep -n "live testing" -- plugin/skills/tickets-zordon/SKILL.md TICKETS.md plugin/skills/audit-sherlock/references/field-guide.md` and confirm the legend and the three-stage section use the names above. `git diff -U0 -- TICKETS.md` shows the legend line only, plus the F262 row if it is already on the board.

## Coverage

| Id | Task |
|----|------|
| R1 R2 R3 R6 R7 R8 R9 R10 R11 R12 R13 R23 | Task 1 |
| R14 R21 | Task 2 |
| R15 R16 R17 R18 R19 R20 R24 | Task 3 |
| R4 R5 R22 | Task 4 |

Tasks 2, 3 and 4 do not share files. They start after Task 1 and can run side by side. Task 1 is alone.
