# Spec — dev, bench and live testing

## Source

Owner, in this chat, 2026-12-09. The brief was typed. Nothing else records it.

> live testing can be divided into alpha testing (hardware/hitl test) and betatestign ( live flight test or live hardware test )
> some tickets close post alpha testing
> suggest names

> we can rig bench any other testing

> call it bench testing and live testing

> there will be three stages present testing , bench testign and live testing ( call testign someting better these ar with developers)

> ok update the plan the desing do cument also and log ticket to compelte this in all relavent system skills

## Product outcomes

- **Audience & Problem:** Developers, bench testers and live testers share one board. The board has one testing stage and one live-testing stage, so a rig, a bench or any other hardware test has nowhere to sit between the developers and a live flight or live hardware run.
- **Desired outcome:** A ticket shows dev testing, bench testing or live testing, and a ticket can close after bench testing without a live run.
- **Metric source:** UNKNOWN
- **Baseline:** UNKNOWN
- **Target:** UNKNOWN
- **Measurement window:** UNKNOWN
- **Evaluation date:** UNKNOWN

## Requirements

- R1  The open box `[%]` is named dev testing. The mark stays `%`. A row that is `[%]` today stays `[%]`.
- R2  `[b]` is a new open box named bench testing.
- R3  `[^]` stays live testing, and live testing means a live flight or the real hardware running live.
- R4  Bench testing means a rig test, a bench test, or any other hardware test.
- R5  Dev testing is the stage the developers run.
- R6  `ticket-meta bench <ID> @handle` moves `[%]` to `[b]`, writes `[bench-tester: @handle]`, and accepts only a team member with `role: bench-tester`. The same command on `[b]` changes the bench tester.
- R7  `ticket-meta live <ID> @handle` moves `[b]` to `[^]` and writes `[live-tester: @handle]`. It refuses `[%]`. On `[^]` it changes the live tester. The move keeps `[bench-tester:]`.
- R8  `tested <ID> pass --no-live system-test` and `done <ID> --no-live system-test` close `[%]` or `[b]` to `[x]` and write ` (no live test: planned for system test)`.
- R9  `tested <ID> pass --no-live not-possible` and `done <ID> --no-live not-possible` close `[%]` or `[b]` to `[x]` and write ` (no live test: not possible)`.
- R10 `tested <ID> pass` and `done <ID>` with no `--no-live` close only from `[^]`.
- R11 `tested <ID> fail` from `[%]`, `[b]` or `[^]` moves the ticket to `[~]`. A fail from `[b]` keeps `[bench-tester:]`. A fail from `[^]` keeps `[live-tester:]`.
- R12 The sh and ps1 ports of ticket-meta print the same result for R6 through R11, and both selftests cover those paths.
- R13 `docs/status-flow.json` and the DEFAULT in `docs/status-flow-editor.html` draw the same nodes and edges ticket-meta allows, including the dev-testing name, the bench node, and the bench arrows.
- R14 pending (sh and ps1), check-tickets, the board page, queue-jarvis and relay-morpheus `board` count `[b]` as open. The word is `bench`, placed after dev testing and before live testing. `pick` answers `skip <ID> bench` for a `[b]` ticket.
- R15 The ops board pane and the terminal board show a Bench testing group, paint `[b]` as `#5fd7af`, and include the caller's `[bench-tester:]` rows in Mine to test.
- R16 Close, on both surfaces, offers from `[%]` a dev close for each no-live reason, a fail, and send to bench; from `[b]` a bench close for each no-live reason, a fail, and send to live; from `[^]` a live pass and a live fail.
- R17 Assign, on both surfaces, offers a bench tester and runs `ticket-meta bench`.
- R18 The Testers grid has a Bench column for tickets in `[b]`, counted under `[bench-tester:]`.
- R19 The Testers grid has Bench pass: box `[x]`, `[bench-tester:]` is that tester, the line contains `(no live test:`, and `[live-tester:]` is absent.
- R20 The Testers grid has Bench fail: `[bench-tester:]` is set, the box is not `[b]`, `[x]` or `[-]`, and `[live-tester:]` is absent.
- R21 The Teams status post names the bench tester when a ticket enters bench testing.
- R22 `plugin/skills/tickets-zordon/SKILL.md` and the legend line of `TICKETS.md` name dev testing, bench testing, live testing, the `[b]` mark, the `[bench-tester:]` tag and the `bench` command.
- R23 verify-shifu still rules only on `[c]`. A pass or an owner verdict still lands in `[%]`. verify does not rule on `[b]` or `[^]`.
- R24 A documentation ticket is refused for bench assignment, the same way it is refused for tester and live assignment.

## Out of scope

- Moving an existing `[%]` or `[^]` row onto another mark.
- Rewriting `docs/sessions/session-2026-11-27-f207-live-testing.md` or `docs/sessions/session-2026-11-29-f216-status-flow-v2.md`.
- Removing the leftover `[v]` word from the legend.
- A third close reason besides `system-test` and `not-possible`.
- Changing who may run `tested`. It stays open to anyone, as it is for live testing.
- Editing `docs/status-flow.json` or the editor ahead of ticket-meta. `flow.test.mjs` requires the drawing and the allowed moves to be the same set, so they change in one task.

## Assumptions

1. **R1 — the dev-testing mark stays `%`.** Current rows need no migration. If dev testing needs its own new mark, every `[%]` row and every reader of `%` has to move.
2. **R7 — `live` refuses `[%]`.** A ticket that needs no bench closes from dev testing with `--no-live` (R8, R9). If a ticket must be able to skip bench and go straight to a live run, `live` from `[%]` stays allowed.
3. **R8, R9 — one note text from both dev testing and bench testing.** The words stay ` (no live test: planned for system test)` and ` (no live test: not possible)`. The box the ticket closed from records whether bench ran. If a dev close must say "no bench test", that is a second note, and the lines already closed keep the old one.
4. **R8, R9 — a `--no-live` close from `[%]` drops a leftover `[bench-tester:]` and `[live-tester:]`.** A `--no-live` close from `[b]` keeps `[bench-tester:]` and drops `[live-tester:]`. Bench happened on the second path. If a bench close must also drop the bench tester, the Bench pass column (R19) has nothing to count.
5. **R15 — bench is painted `#5fd7af`.** It is xterm-256 colour 79, and it is not the cyan used for dev testing or the blue used for live testing. If those two still do not read apart on the owner's terminal, the hex changes and the mark stays `[b]`.
6. **R19, R20 — a ticket that has reached live testing is not also a bench pass or a bench fail.** `live` keeps `[bench-tester:]`, and both bench columns require `[live-tester:]` to be absent. If one ticket should count in both a bench column and a live column, drop that absence check.
7. **R14 — the ops board count line prints `bench` only when the count is above zero**, the way it already prints `live`. The canonical count line in the skill and the board page always prints `bench`, including zero.

## Trace

| Id | Requirement | Satisfied by | Evidence |
|----|-------------|--------------|----------|
| R1 | `[%]` is named dev testing; the mark stays | NONE | NONE |
| R2 | `[b]` is an open box named bench testing | NONE | NONE |
| R3 | `[^]` stays live testing | NONE | NONE |
| R4 | Bench testing is rig, bench, or any other hardware test | NONE | NONE |
| R5 | Dev testing is the developers' stage | NONE | NONE |
| R6 | `bench` promotes `[%]` and writes `[bench-tester:]` | NONE | NONE |
| R7 | `live` starts from `[b]` and keeps `[bench-tester:]` | NONE | NONE |
| R8 | `--no-live system-test` closes `[%]` or `[b]` | NONE | NONE |
| R9 | `--no-live not-possible` closes `[%]` or `[b]` | NONE | NONE |
| R10 | A plain pass closes only from `[^]` | NONE | NONE |
| R11 | `tested fail` from `[%]`, `[b]` or `[^]` returns to `[~]` | NONE | NONE |
| R12 | sh and ps1 agree, and both selftests cover the paths | NONE | NONE |
| R13 | The drawing matches the allowed moves | NONE | NONE |
| R14 | Readers count `[b]` open as bench; pick skips it | NONE | NONE |
| R15 | Both boards show the group, the colour and Mine to test | NONE | NONE |
| R16 | Close offers the three stages' exits on both surfaces | NONE | NONE |
| R17 | Assign offers bench tester on both surfaces | NONE | NONE |
| R18 | Testers grid Bench column | NONE | NONE |
| R19 | Testers grid Bench pass | NONE | NONE |
| R20 | Testers grid Bench fail | NONE | NONE |
| R21 | Teams post names the bench tester | NONE | NONE |
| R22 | Skill doc and legend name the three stages | NONE | NONE |
| R23 | verify-shifu still lands only in `[%]` | NONE | NONE |
| R24 | A documentation ticket is refused for bench | NONE | NONE |
