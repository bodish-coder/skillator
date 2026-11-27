grade: architectural · critical yes (a file format: TICKETS.md box marks and tags that every board reader parses) · design deep=fable · build build=opus · verify deep=fable, held · ceremony full · ui none (ops board pane and TUI frame tests are the render proof) · mode single (asked) · usage 5h 1%

# F207 - Live testing stage: the `[^]` box, the `[live-tester:]` tag, the no-live-test reason

```
PLATFORM:     Claude Code (Windows 11, Git Bash + Windows PowerShell 5.1)
GRADE:        architectural · critical yes (a file format: TICKETS.md box marks and tags that every board reader parses) · design deep=fable · build build=opus · verify deep=fable, held · ceremony full · ui none (ops board pane and TUI frame tests are the render proof) · mode single (asked) · usage 5h 1%
DESIGN_MODEL: claude-fable-5-2
BUILD_MODEL:  opus (one agent, tasks 1-9 in order)
RUN:          RUN-0046, stage 348 (design); worktree .skillator/worktrees/RUN-0046-f207-live-testing-stage
```

## Request (owner, verbatim, 2026-11-27)

- "tickets need another status live testing where the tester changes from team to live testing tedam member so some itests are closed by developer team in testing and some go to live tests"
- "another tag can be live tester in the tickets"
- "when live test is not done the reasong can b planned for sysatem test or no livetest possible"

## What it is, in one paragraph

A ticket in testing `[%]` has two exits. The dev-team tester either closes it
(`tested <ID> pass` -> `[x]`, optionally saying why no live test happened) or
promotes it to a new open box `[^]` live testing, naming a team member in a new
tag `[live-tester: @handle]`. The live tester then rules with the same
`tested <ID> pass|fail` (`[x]` / `[~]`). Every reader of TICKETS.md learns the
new box as open, word `live`, placed right after testing.

```
            testing <ID> <test>            live <ID> @h                tested <ID> pass
  [ ]/[~] ------------------------> [%] ------------------> [^] ---------------------------> [x]
                                     |                       |  tested <ID> fail
                                     |                       +---------------------------> [~]
                                     |  tested <ID> pass [--no-live system-test|not-possible]
                                     +-----------------------------------------------------> [x]
                                     |  tested <ID> fail -> [~]      verify pass -> [v] (unchanged)
```

## REQUIREMENTS

- R1  A new box mark `[^]` = live testing. It is an open state.
- R2  A new tag `[live-tester: @handle]`; the handle must be a `.skillator/team.md` member when written by ticket-meta.
- R3  `ticket-meta live <ID> @handle` moves `[%]` -> `[^]` and writes the tag; on a `[^]` line it changes the live tester; any other box is refused.
- R4  `ticket-meta tested <ID> pass|fail` works from `[^]` as it does from `[%]`: pass -> `[x]`, fail -> `[~]`.
- R5  `tested <ID> pass` from `[%]` with no flag stays allowed and byte-identical to today.
- R6  `tested <ID> pass --no-live system-test|not-possible` (from `[%]` only) closes and writes ` (no live test: planned for system test)` or ` (no live test: not possible)`.
- R7  sh and ps1 ticket-meta give the same output for every F207 path; both selftests carry the same cases.
- R8  The Teams status post covers `live` (mentions the live tester via F205) and says the no-live reason / the live tester on a `tested` post.
- R9  pending (sh + ps1) counts `[^]` as open: `LIVE=` in `--kv`, a `live testing` group in the report, `live @h` in the row tag.
- R10 check-tickets, the board page (artifact.mjs, index.html, refresh.mjs), queue-jarvis and holo-r2d2 read `[^]` as open "live"; archive-tickets and verify-shifu leave it alone.
- R11 sync / reconcile never propose a change for a `[^]` row, and a reopened line's `(no live test: ..)` note is not read as "a live check is owed".
- R12 Ops board model (pane + TUI share it): a `LIVE TESTING` group after `TESTING`, `[^]` in every open list and count, `liveTester` on the ticket, the tag as a chip, a `Mine to test` section holding my `[%]` tester rows and my `[^]` live-tester rows.
- R13 Ops board pane: the status dialog offers Close for a `[%]` / `[^]` ticket - for `[%]`: tested by the team / no live test, planned for system test / no live test, not possible / failed; for `[^]`: live test passed / failed. The assign dialog (pane and TUI) offers `live tester`, which runs `ticket-meta live`.
- R14 The skill docs (tickets-zordon SKILL.md legend, flows, count line, greps) describe the new box, tag, command and note.
- R15 Out of scope stays untouched: `[v]` and `[%]` semantics, team.md syntax, relay-morpheus `board` marks.

## APPROACHES

- A. A new box `[^]` + a tag + one new subcommand (`live`), `tested` widened to two start boxes. Every reader gets one more mark. Cost: ~30 enumerations to touch. Gain: the stage is visible everywhere a status is (counts, groups, filters), and old readers that do not know `[^]` simply skip the row rather than misread it.
- B. No new box: keep `[%]` and add only `[live-tester: @h]`; "live" is `[%]` with that tag. Cost: no reader changes. Loss: counts, groups and `Mine to test` cannot tell the two stages apart without every reader parsing a tag - the same amount of work as A, with a worse file format; and the owner asked for "another status".
- C. Reuse `[v]` verified as the live stage. Loss: `[v]` already means "verify-shifu passed, the owner closes" and is explicitly out of scope.

CHOSEN: A - the new `[^]` box with `[live-tester:]`, `ticket-meta live`, and `tested` accepting `[%]` or `[^]` with an optional `--no-live` reason; every reader counts `[^]` open as `live`, right after testing.

## Decisions

- Ruling: the mark is `[^]` - no ticket line in TICKETS.md or the archive uses it (`grep -c '^ *- \[\^\]' TICKETS.md` = 0), no reader accepts it today (each class is closed: an unknown mark makes the row invisible, never misread), and it is not a Markdown footnote (`[^]` has no label) - cost if wrong: a rename across ~30 enumerations, mechanical.
- Ruling: `^` is never written first in a bracket class and never bare in an ERE - `[ ~%v^!?]`, `\^`, `"^"` only - because `[^...]` negates and a bare `^` anchors (awk, grep -E, JS, .NET all agree) - cost if wrong: a reader silently matches every mark, or none.
- Ruling: the counts-line word is `live`, placed immediately after `testing` (`· T testing · L live · V verified ·`), and the mark order in every list is `~ % ^ v ! ?` - live is the next step after testing, and verified is a side branch that already sits after testing - cost if wrong: a reorder of strings and their tests.
- Ruling: the canonical count line (tickets-zordon SKILL.md, artifact.mjs, index.html) always prints `· N live`, zeros included, as it does every other state; the ops board lines (board.ts countLine, draw.ts, dashboard.ts) print it only when N > 0, as they already do for verified - the first is a fixed-shape contract, the second conserves columns and keeps ~30 frame fixtures byte-identical - cost if wrong: one of the two families flips its conditional.
- Ruling: `live` requires a `.skillator/team.md` member (reuses `id_and_handle`: no team file or an unknown handle is refused with the existing messages, nothing written) - the tag is how Mine to test and the Teams mention find a person; a free-text handle finds nobody - cost if wrong: a repo with no team file cannot use live testing until it runs `team add`.
- Ruling: `live` starts only from `[%]` (promote) or `[^]` (change the live tester; the same handle is "no change") - the ticket says "from `[%]`", and a not-yet-tested ticket has nothing to live-test - cost if wrong: a `[v]` ticket needs `verify <ID> owner ..` first (Parked P1).
- Ruling: `tested` from `[%]` without `--no-live` stays allowed and unchanged - the owner said some tests are closed by the dev team; the reason is opt-in on the CLI and one press on the ops board - cost if wrong: closes without a recorded reason (Parked P2 covers making it required).
- Ruling: `--no-live` is the 3rd and 4th argument, exactly `--no-live system-test` or `--no-live not-possible`, only with `pass`, only from `[%]`; anything else is a usage refusal. Parsed positionally in both ports (no getopt). Verified on this machine: `powershell -File x.ps1 tested F1 pass --no-live system-test` delivers `--no-live` in `$args` as a string, and a simple function's `$args` keeps it too - cost if wrong: none found; a host that mangles it would fail the T2 selftest loudly.
- Ruling: the note is ` (no live test: planned for system test)` / ` (no live test: not possible)`, placed like every note (before a trailing session tag, else at line end), replacing an earlier `(no live test: ..)`; `live` drops it (a ticket going to live test no longer has "no live test") - one managed note, same rule as `(testing: ..)` - cost if wrong: a stale note on a line.
- Ruling: `--no-live` also drops a `[live-tester:]` tag left from an earlier round - the close says no live test happened, so the line must not name a live tester - cost if wrong: the earlier live tester's name is lost from the line (it stays in git history).
- Ruling: a failed live test (`tested <ID> fail` from `[^]`) goes to `[~]` and keeps `[live-tester:]` - it records who found the failure and is the default for the next promotion - cost if wrong: a stale tag on an in-progress line; Mine to test ignores it because the box is not `[^]`.
- Ruling: nobody is authorised or refused by `[live-tester:]` - anyone may run `tested` on a `[^]` ticket, as with `[tester:]` (F135: open to all) - a team convention, not security - cost if wrong: someone other than the live tester closes; the board commit names them.
- Ruling: `verify` keeps refusing anything but `[%]` / `[v]`, so verify-shifu never rules on a `[^]` ticket; shifu.mjs is not changed (its row regex already skips unknown marks; a pin test says so) - a live test is a person's, not an agent's - cost if wrong: none.
- Ruling: `pick` with explicit IDs answers `skip <ID> live` for a `[^]` ticket (as `skip <ID> verified` for `[v]`); with no IDs it already lists only `[ ] [~] [!]` - a run must not start building a ticket that waits on a live test - cost if wrong: one more skip word for callers to print.
- Ruling: reconcile needs no rule change - it only walks `[ ] [~] [!]` rows, so `[^]` is never demoted (a pin test), and a ticket blocked on a `[^]` one stays blocked because only `[x]` unblocks. The one fix: `owed()` ignores `(no live test: ..)`, else the words "live test" inside that note read as "an owner live check is owed" on a reopened line - cost if wrong: a wrong `[%]` proposal, which the user must accept before it applies.
- Ruling: relay-morpheus `board <ID> <mark>` does not learn `^` (it does not know `v` either) - promotion needs a handle, which only `ticket-meta live` takes - cost if wrong: a run cannot promote; none does today.
- Ruling: pending adds `LIVE=<n>` right after `TESTING=` in `--kv`, counts it in `OPEN=`, groups it as `live testing` between testing and verified, and a `[^]` row's tag gains `live @h` (as a `[?]` row gains `decide @h`). `TEST=` stays `[%]`-only. Consumers parse `--kv` by key (facts.ts skips unknown keys) - cost if wrong: a positional consumer nobody has found breaks.
- Ruling: queue-jarvis status word is `live`, an open status, no special priority (the `verified -> P5` shortcut stays verified-only) - cost if wrong: a rule author writes `status=live` and gets what they asked for.
- Ruling: ops board colour for `[^]` is `cyan` (the testing colour) - there is no unused theme colour, the group title and `STATE_WORD` `live` tell them apart, and the board page already shares one colour between `[%]` and `[v]` - cost if wrong: one table entry.
- Ruling: `Mine to test` is a new personal section (id `test`, after Mine to decide), drawn only when it has tickets - the ticket names it, it does not exist today, and drawing an empty one would change every pane and TUI frame fixture - cost if wrong: it differs from `Assigned (0)`, which shows when empty; one filter to remove.
- Ruling: Close lives in the pane's existing status dialog (`s`): a `[%]` / `[^]` ticket there shows the close choices instead of "Use the existing worker, verification .. workflow". No reason field, no parentheses to validate: each choice is one fixed `ticket-meta tested` argv, guarded by the dialog's snapshot check - the dialog already owns "change this ticket's state" and its claim / generation / refresh machinery - cost if wrong: a second dialog later.
- Ruling: promotion from the board is the assign dialog's new kind `live tester` (pane hotkey `l`, TUI key `l`), which runs `ticket-meta live <ID> @h` - it needs exactly the people list that dialog already has - cost if wrong: one radio to move.
- Ruling: the TUI gets the group, counts, chip, Mine to test and the `live tester` assign kind, but no Close - the TUI has no status dialog at all today (it cannot set Pending / Blocked / Deferred either), so Close there is a new dialog, not an extension (Parked P3) - cost if wrong: a TUI user closes with the CLI command, which the row's raw line shows.
- Ruling: `Ticket.liveTester` and `Counts.live` are optional in the type (`?:`), and arithmetic reads `c.live ?? 0` - existing tests build these objects by hand without the field; an undefined would turn the band's pending count into NaN - cost if wrong: none.
- Ruling: TICKETS.md itself (its Legend line) is not edited by the build - the board is the controller's; the controller adds `` `[^]` live `` to the Legend after landing (see VERIFICATION, last step) - cost if wrong: a legend one state short for a few minutes.
- Ruling: the commit for this design carries the trailer the session's attribution names (Claude Fable 5.2), not the Opus line in the dispatch - the trailer states which model wrote the file - cost if wrong: a one-line amend.

## Parked (owner's call; the build proceeds on the default)

- P1 May a verified `[v]` ticket go straight to live testing? Default: no - `live` takes `[%]` only; a `[v]` ticket is sent back with `verify <ID> owner <why>` first. Blocks nothing.
- P2 Should a dev-team close from `[%]` be required to say why there was no live test? Default: no - plain `tested <ID> pass` stays valid (owner: "some tests are closed by developer team in testing"); the ops board makes the reason one press. Blocks nothing.
- P3 Does the standalone TUI need its own Close? Default: not in F207 - pane only; log a follow-up ticket if wanted. Blocks nothing.
- P4 Is the live-testing team a separate list from team.md? Default: no - any team.md member can be a live tester (the ticket says "no new team.md syntax"). Blocks nothing.

## Owner answers (2026-11-27) - these OVERRIDE the Parked defaults, R15, the Rulings and the TASKS where they conflict

- P1 ANSWERED: yes - `live` takes `[%]` **or `[v]`** (NEED_MARK accepts both, sh and ps1; refuse every other box with the existing message shape). Tests: `[v]` -> `[^]` works in both ports.
- P2 ANSWERED: **required** - a dev-team close from `[%]` (and from `[v]`) must give `--no-live system-test|not-possible`; plain `tested <ID> pass` on `[%]`/`[v]` is refused with a usage message naming the two reasons. `tested <ID> fail` needs no reason. From `[^]` the live tester's `tested <ID> pass|fail` takes no reason (`--no-live` on `[^]` is refused). Update every caller and test that runs a plain `tested pass` on a `[%]` ticket (grep the repo: selftests, baselines harness inputs outside plugin/practice/baselines, ops board calls, docs) - the ops board Close must make the reason a required pick.
- P3 ANSWERED: default kept - no TUI Close in F207.
- P4 ANSWERED: **any team.md member who is designated a live tester.** New team.md syntax (supersedes R15's "team.md syntax untouched" and the CONSTRAINTS "Do not edit .skillator/team.md syntax" for this one line): an indented `  role: live-tester` line under a member (beside `  name:`; order of the indented lines free; several roles comma-separated, e.g. `  role: live-tester, lead` - only `live-tester` has meaning now). `ticket-meta live <ID> @h` refuses a member without that role: `note: @h is not a live tester - add "  role: live-tester" under @h in .skillator/team.md`. Every team.md parser must accept the role line without losing the member's `name:` or ending its block: ticket-meta.sh team_rows (and its ps1 twin), ops board hooks/lib/team.ts, teams-uhura team.mjs parseTeam (`role` lines keep `last`; record `roles` there too) - grep for other `name:` parsers and do the same. `ticket-meta team` listing / `team add` keep working; the ops board assign dialog's live tester kind lists only designated live testers. Tests: a member with name+role in either order keeps both; `live` to a non-live-tester member is refused; the repo's own team.md is not edited by the build (the owner designates people).

## CONSTRAINTS

- The mark is the single character `^`. Mark order in every ordered list: `~ % ^ v ! ?` then `(space) > x -` as that list already has them.
- Never put `^` first inside `[...]`, never leave it bare in a regex: write `[ ~%v^!?]`, `\^`, `\\^` (in a string that becomes a regex), or compare as a string (`m == "^"`, `-ceq '^'`, `=== '^'`).
- The tag is exactly `[live-tester: @handle]`; its place in tag order is right after `tester`: `app src priority severity release depends-on decide owner session tester live-tester by working work-history`.
- The note is exactly ` (no live test: planned for system test)` or ` (no live test: not possible)`. The flag values are exactly `system-test` and `not-possible`.
- State words: `live` (count lines, queue status, pending `LIVE=`, ops `STATE_WORD`), `live testing` (pending report group, ops `STATE_NAME`), `LIVE TESTING` / `Live testing` (ops group titles, holo, draw.ts).
- Open = `[ ] [~] [%] [^] [v] [!] [?]`. Closed stays `[x] [-]`. Deferred stays `[>]`.
- ticket-meta.sh and ticket-meta.ps1 print the same lines for the same input; every selftest case added to one is added to the other with the same expected string.
- A plain `tested <ID> pass|fail` on a `[%]` line must produce the same bytes as before this change.
- Do not edit: TICKETS.md, `.skillator/team.md` syntax, `cmd_verify` / `Do-Verify`, relay-morpheus, `plugin/practice/baselines/**`, `plugin/host-commands/**`.
- Windows PowerShell 5.1 only in ps1: no `?:`, `??`, `&&`, `||`.
- Commit after each task with `git -C <worktree> commit`; never push; one known pre-existing failure per suite is listed under VERIFICATION and is not yours to fix.

## Contract map - every place a mark set or tag list is enumerated

Paths are under `plugin/`. "edit" = this build changes it; "none" = already correct for `[^]`, listed so nobody re-checks it.

ticket-meta (skills/tickets-zordon/scripts/)
- ticket-meta.sh:15-17 header usage - edit (T1)
- ticket-meta.sh:406-411 `NEED_MARK` and the verify `'%'|v` check - edit: add `NEED_MARKS` / `NOLIVE_NOTE` checks beside them (T1); the verify check stays
- ticket-meta.sh:475 `[~] -> [%]` moved-rule - none (`live` never starts from `[~]`)
- ticket-meta.sh:532 `ORD` tag order - edit (T1)
- ticket-meta.sh:548 `SET_TESTER` - edit: `SET_LIVE_TESTER`, `DROP_LIVE_TESTER` after it (T1)
- ticket-meta.sh:551-560 note handling - edit: `DROP_NOLIVE`, `NOLIVE_NOTE` after the Done note (T1)
- ticket-meta.sh:715 `cmd_assign_tester` - none (the model for `cmd_live`)
- ticket-meta.sh:817-819 `cmd_pick` default set `/^[ ~!]$/` and `skip .. verified` - edit: `skip .. live` (T1)
- ticket-meta.sh:852-862 `cmd_tested` - edit (T1)
- ticket-meta.sh:894-905 `cmd_verify` - none (refuses `[^]` by its own check; pinned in T1)
- ticket-meta.sh:1036-1045 reconcile `owed()` - edit (T1); :1057 `k != " " && k != "~" && k != "!"` - none (the never-demote rule; pinned in T1)
- ticket-meta.sh:1228 team remove open set, :1230 tag list `(owner|decide|tester|by)` - edit (T1)
- ticket-meta.sh:2144 usage, :2156-2167 dispatch + teams_post - edit (T1)
- ticket-meta.ps1:5-6 header, :362 `$ord`, :462-463 need / verify, :551 tag loop, :872 pick skip, :952-958 `Do-Tested`, :1036-1045 `Get-Owed`, :1096 reconcile set (none), :1313 + :1315 team remove, :1463-1500 `Invoke-Cmd`, :2342 usage, :2365 teams-post list - edit (T2) except where marked none
- skills/teams-uhura/scripts/team.mjs:420-431 `statusText` - edit (T3)

pending (skills/tickets-zordon/scripts/)
- pending.sh:19 kv key doc, :146 open set, :153-154 tag, :160 tag-strip list, :173-174 counts, :488-489 `LB` / `G` - edit (T4)
- pending.ps1:132 open set, :139-146 tag, :157 tag-strip list, :173-178 counts, :570 `$tix`, :631-632 labels / order - edit (T4)

checks and other readers
- practice/scripts/check-tickets.sh:284 open class `[ ~!?%v]`, :289 tag-strip list - edit (T5); :241, :257, :285 use `\[.\]` - none
- practice/scripts/archive-tickets.sh:58, :61, :119 closed = `x` or `-` - none (a `[^]` row is never archived; pinned in T5)
- practice/scripts/next-id.sh:48, next-id.ps1:41, renumber-tickets.sh:53/55/81/83 use `\[.\]` - none
- skills/tickets-zordon/board/artifact.mjs:16-26 `STATES`, :33 `LINE`, :36 `TAG`, :54-62 `tally`, :67-72 `countLine`, :92-95 `CHIPS`, :162 + :181 CSS - edit (T5)
- skills/tickets-zordon/board/index.html:267-268 CSS, :512-522 `STATES`, :526 `SORT`, :552 row regex, :568 tag list, :600 open sum, :605-608 `tallyLine`, :630 default states, :924 default hash string - edit (T5); :431 is the embedded board snapshot - none (refresh.mjs rewrites it from TICKETS.md)
- skills/tickets-zordon/board/refresh.mjs:42 row regex - edit (T5)
- skills/queue-jarvis/scripts/queue.mjs:7 `statuses`, :8 `open`, :11 `metadata`, :12 `row` - edit (T5); :202 verified -> P5 - none
- skills/holo-r2d2/scripts/holo.mjs:1080 row regex, :1085 `names` - edit (T5)
- skills/tickets-zordon/scripts/shifu.mjs:13, :40, :164 - none (pinned in T5)
- skills/tickets-zordon/scripts/intake.mjs:8, :45, :110 `(.)` + closed `xX-` - none
- skills/relay-morpheus/hooks/relay-morpheus.sh:875, .ps1:1730 `board` marks - none (Ruling)
- skills/clone-odo/references/preflight.md:22, templates/bug-report.md:4 `[^x-]` (a negated class, already matches `^`) - none

ops board (mods/ops-board/)
- types/index.d.ts:1 `Box`, :8 `Ticket`, :53 `StatusDraft`, :55 `AssignDraft` - edit (T6, T7)
- hooks/lib/board.ts:15 `STATE_COLOR`, :24 `OPEN`, :76 `STATE_NAME`, :79 `GROUPS`, :85 `TICKET`, :109 tag cut list, :123 ticket fields, :175 who filter, :184 `countLine`, :190 `STATUS_RANK`, :192 `STATUS_VIEW` - edit (T6)
- hooks/lib/ticketsmodel.ts:9-11 sections, :33 + :220 section regex, :36-50 `personalGroups`, :62 `OPEN_STATES`, :96 `STATE_WORD`, :187 `chipsOf`, :210 `OPEN_STATES.slice(0, 6)` - edit (T6); :296 `canApply` `' ~%!'` - none (reconcile never proposes `^`)
- hooks/lib/bandlines.ts:12 `Counts`, :34 `countsOf`, :44 pending arithmetic, :116 narrow dots - edit (T6)
- hooks/lib/dashboard.ts:37 detail line - edit (T6)
- hooks/lib/rules.ts:47 `STATUS` - edit (T6)
- hooks/lib/diagnose.ts:16 `BUILT` - edit (T6)
- hooks/lib/calls.ts:6-9 `Call`, :47-62 `TABLE` - edit (T6)
- hooks/lib/team.ts:91 comment only - edit the comment (T6)
- hooks/pane.tsx:187 chip count, :197 tester chip - edit (T7)
- hooks/status.tsx:20 `eligible`, :68-94 `applyStatus`, :136 armed list, :168-178 render - edit (T7)
- hooks/assign.tsx:62 title, :117 `startHandle`, :344-362 confirm, :549 armed list, :554-555 radio key / hotkey, :589 verb, :615 radios, :635-640 change line - edit (T7)
- ops/draw.ts:204-222 count line, :450 `GROUP_WORD`, :478 chip, :490-494 `tagOf` / `tagColorOf`, :934-939 dialog kind segments, :1263-1265 `TICKET_BAR` - edit (T8)
- ops/state.ts:97 pointer action kinds, :332 `startHandle`, :343 title, :360 radio line, :366-371 change line, :377 command line, :426-430 confirm, :466-469 dialog keys - edit (T8); :2866-2868 verify-shifu help text - none
- ops/app.ts, antigravity/, pi/ - none (they import the shared model)

docs
- skills/tickets-zordon/SKILL.md:28, :121, :138-140, :195, :354-370, :405, :535-537, :777, :780, :891, :920, :937-947, :960, :966, :975, :987 - edit (T9)
- skills/relay-morpheus/references/chain.md:23 grep, :27 - edit (T9)
- skills/audit-sherlock/references/field-guide.md:52 - edit (T9)
- commands/sync-zordon.md, commands/pending-sentinel.md, host-commands/** - none (sync walks `[!] [ ] [~]` only; `pick` now answers `skip <ID> live` itself)

## TRACE

| Id | Short form | Code (path:symbol) | Test (path:test name) |
|---|---|---|---|
| R1 | `[^]` is open | NONE (plugin/skills/tickets-zordon/scripts/ticket-meta.sh:edit_line; plugin/mods/ops-board/hooks/lib/board.ts:OPEN) | NONE (ticket-meta.sh selftest "F207: live from [%]"; plugin/mods/ops-board/tests/board.test.ts:"F207 [^] live testing parses...") |
| R2 | `[live-tester:]` tag, team member | NONE (ticket-meta.sh:cmd_live) | NONE (ticket-meta.sh selftest "F207: live took an unknown handle") |
| R3 | `live` promote / reassign / refuse | NONE (ticket-meta.sh:cmd_live; ticket-meta.ps1:Do-Live) | NONE (selftest "F207: live from [%]", "live changes the live tester", "live took a [ ] ticket") |
| R4 | `tested` from `[^]` | NONE (ticket-meta.sh:cmd_tested) | NONE (selftest "F207: live tester passes", "live tester fails") |
| R5 | plain `tested` unchanged | NONE (ticket-meta.sh:cmd_tested) | plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest "tested pass, any case" (existing, must stay green) |
| R6 | `--no-live` reason | NONE (ticket-meta.sh:cmd_tested, edit_line NOLIVE_NOTE) | NONE (selftest "F207: close, planned for system test", "close, not possible") |
| R7 | sh = ps1 | NONE (ticket-meta.ps1:Do-Live, Do-Tested, Edit-Line) | NONE (ticket-meta.ps1 selftest, the same F207 names) |
| R8 | Teams post | NONE (plugin/skills/teams-uhura/scripts/team.mjs:statusText) | NONE (plugin/skills/teams-uhura/scripts/team.test.mjs:"F207 statusText...") |
| R9 | pending | NONE (pending.sh:tickets_kv; pending.ps1) | NONE (pending.sh --selftest, the F8 fixture row) |
| R10 | other readers | NONE (check-tickets.sh; artifact.mjs:STATES; index.html:STATES; queue.mjs:statuses; holo.mjs:ticketModel) | NONE (check-tickets.sh --selftest; artifact.mjs --selftest; board/test.mjs:"F207..."; queue.test.mjs:"F207..."; holo.mjs --selftest) |
| R11 | reconcile never demotes | NONE (ticket-meta.sh:cmd_reconcile owed) | NONE (selftest "F207: reconcile leaves [^] alone", "a no-live note is not an owed live check") |
| R12 | ops model | NONE (board.ts; ticketsmodel.ts:personalGroups, testTickets; bandlines.ts) | NONE (tests/board.test.ts, tests/model.test.ts "F207 ...") |
| R13 | pane Close + live assign | NONE (ticketsmodel.ts:closeChoices, closeArgs; status.tsx:applyStatus; assign.tsx:confirm) | NONE (tests/model.test.ts:"F207 close choices"; tests/status.test.tsx:"F207 Close ..."; ops/tests/state.test.mts:"F207 l picks the live tester...") |
| R14 | docs | NONE (plugin/skills/tickets-zordon/SKILL.md) | ABSENT of drift: `git grep -n '0 testing · 0 verified' -- plugin/skills/tickets-zordon/SKILL.md` prints nothing |
| R15 | out of scope untouched | ABSENT (no diff in cmd_verify / Do-Verify / relay-morpheus / host-commands) | `git diff --stat <base>.. -- plugin/skills/relay-morpheus plugin/host-commands` prints nothing; ticket-meta selftest "verify pass, any case, moves to [v]" stays green |

## TASKS

One build agent, in order. Worktree root = `W` = `C:/tools/Projects/skillator2/.skillator/worktrees/RUN-0046-f207-live-testing-stage`. All paths below are relative to `W`. Line numbers are from the tree at commit `986e174`; re-find by the quoted text if they have moved.

### Task 1: ticket-meta.sh - `live`, `tested` from `[^]`, `--no-live`

SATISFIES: R1, R2, R3, R4, R5, R6, R11

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.sh` (header :15-17; edit_line :406-411, :532, :548, :556-560; cmd_pick :819; cmd_tested :852-862; a new cmd_live after cmd_tested; owed() :1036; team_remove :1228-1230; usage :2144; dispatch :2163)
- Test: the same file's `selftest()` - a new block placed directly before the line `# --- F64: done / block / defer`

**Interfaces:**
- Consumes: `id_and_handle`, `norm_id`, `edit_line`, `settag`, `setnote`, `find` (all existing)
- Produces: `ticket-meta.sh live <ID> @handle`; `ticket-meta.sh tested <ID> pass|fail [--no-live system-test|not-possible]`; edit_line environment switches `NEED_MARKS` (a string of allowed start marks), `NEED_WHY` (the refusal sentence), `SET_LIVE_TESTER`, `DROP_LIVE_TESTER`, `DROP_NOLIVE`, `NOLIVE_NOTE`; `pick` line `skip <ID> live`. Task 2 mirrors every one of these.

- [ ] Step 1: write the failing test. Insert this block in `selftest()` immediately before `  # --- F64: done / block / defer - the boxes /sync-zordon used to hand-edit`:

```sh
  # --- F207: [^] live testing - promoted from [%] with a [live-tester:], ruled by tested; a close can say why no live test
  L="$T/f207"
  mkdir -p "$L/.skillator" "$L/src" && cd "$L" && git init -q . && git config core.autocrlf false || die "cannot init fixture"
  printf -- '- @vidul: vidul@ikran.in\n- @asha: asha@x.com\n' > .skillator/team.md
  {
    printf -- '# TICKETS\n\n'
    printf -- '- [%%] F200 %s Promote (testing: unit run) (@cc-hhhhhh)\n' "$D"
    printf -- '- [%%] F201 %s Sys (testing: unit run) (@cc-iiiiii)\n' "$D"
    printf -- '- [%%] F202 %s Nope [tester: @vidul] [live-tester: @asha] (testing: unit run)\n' "$D"
    printf -- '- [^] F203 %s Live fails [live-tester: @asha] (testing: unit run)\n' "$D"
    printf -- '- [ ] F204 %s Not built\n' "$D"
    printf -- '- [^] F205 %s In live [live-tester: @asha]\n' "$D"
    printf -- '- [%%] F206 %s Reopened (testing: unit run) (no live test: not possible)\n' "$D"
    printf -- '- [v] F207 %s Checked (verified PASS 2026-01-01: ok)\n' "$D"
    printf -- '- [ ] F208 %s Reopened later (no live test: not possible)\n' "$D"
  } > TICKETS.md
  commit vidul@ikran.in "init" README.md
  commit vidul@ikran.in "F208: work" src/a.txt
  cp TICKETS.md "$T/f207a.md"
  sh "$self" live F206 @nobody > /dev/null 2>&1 && { echo "FAIL: F207: live took an unknown handle"; fail=1; }
  sh "$self" live F204 @asha > /dev/null 2>&1 && { echo "FAIL: F207: live took a [ ] ticket"; fail=1; }
  sh "$self" live F207 @asha > /dev/null 2>&1 && { echo "FAIL: F207: live took a [v] ticket"; fail=1; }
  sh "$self" live F200 > /dev/null 2>&1 && { echo "FAIL: F207: live took no handle"; fail=1; }
  sh "$self" tested F204 pass > /dev/null 2>&1 && { echo "FAIL: F207: tested flipped a [ ] ticket"; fail=1; }
  sh "$self" tested F205 pass --no-live not-possible > /dev/null 2>&1 && { echo "FAIL: F207: --no-live accepted on a [^] ticket"; fail=1; }
  sh "$self" tested F201 fail --no-live system-test > /dev/null 2>&1 && { echo "FAIL: F207: --no-live accepted with fail"; fail=1; }
  sh "$self" tested F201 pass --no-live later > /dev/null 2>&1 && { echo "FAIL: F207: --no-live took an unknown reason"; fail=1; }
  sh "$self" tested F201 pass --nolive system-test > /dev/null 2>&1 && { echo "FAIL: F207: tested took an unknown flag"; fail=1; }
  sh "$self" tested F201 pass --no-live > /dev/null 2>&1 && { echo "FAIL: F207: --no-live took no reason"; fail=1; }
  sh "$self" verify F205 pass looks fine > /dev/null 2>&1 && { echo "FAIL: F207: verify ruled on a [^] ticket"; fail=1; }
  cmp -s TICKETS.md "$T/f207a.md" || { echo "FAIL: F207: a refused live/tested/verify changed the board"; diff "$T/f207a.md" TICKETS.md; fail=1; }
  eq "F207: live from [%]" "$(run live F200 @asha)" "- [^] F200 $D Promote [live-tester: @asha] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: live, same tester" "$(run live F200 @asha)" "- [^] F200 $D Promote [live-tester: @asha] (testing: unit run) (@cc-hhhhhh) no change: F200 already has [live-tester: @asha]"
  eq "F207: live changes the live tester" "$(run live F200 @vidul)" "- [^] F200 $D Promote [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: live tester passes" "$(run tested F200 pass)" "- [x] F200 $D Promote [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
  eq "F207: close, planned for system test" "$(run tested F201 pass --no-live system-test)" "- [x] F201 $D Sys (testing: unit run) (no live test: planned for system test) (@cc-iiiiii)"
  eq "F207: close, not possible" "$(run tested F202 PASS --no-live not-possible)" "- [x] F202 $D Nope [tester: @vidul] (testing: unit run) (no live test: not possible)"
  eq "F207: live tester fails" "$(run tested F203 fail)" "- [~] F203 $D Live fails [live-tester: @asha] (testing: unit run)"
  eq "F207: live drops a no-live note" "$(run live F206 @asha)" "- [^] F206 $D Reopened [live-tester: @asha] (testing: unit run)"
  case "$(run pick F205)" in *"skip F205 live") ;; *) echo "FAIL: F207: pick did not skip a [^] ticket: $(run pick F205)"; fail=1 ;; esac
  eq "F207: reconcile leaves [^] alone" "$(run reconcile F205 F206)" "no change: nothing to reconcile"
  case "$(run reconcile F208)" in "F208 [ ] -> [~]  1 commit names it, newest "*) ;; *) echo "FAIL: F207: a no-live note is not an owed live check: $(run reconcile F208)"; fail=1 ;; esac
  sh "$self" team remove @asha > "$T/out" 2>&1 || { echo "FAIL: F207: team remove failed: $(cat "$T/out")"; fail=1; }
  grep -q 'warning: @asha is still named on open tickets: F203, F205, F206 - reassign them' "$T/out" || { echo "FAIL: F207: team remove did not warn about live testers: $(cat "$T/out")"; fail=1; }
```

  ("F207: reconcile leaves [^] alone" is a pin: it passes before the change too, because reconcile already skips marks it does not walk. Every other line is red first.)

- [ ] Step 2: run it, confirm it fails.
  `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` (about 10 minutes; run it in the background and read the whole output).
  Expected: lines starting `FAIL: F207:` - at least `F207: live from [%]: expected [...] got []` (unknown subcommand: live), `F207: close, planned for system test`, `F207: live tester passes`, `F207: pick did not skip a [^] ticket`, `F207: a no-live note is not an owed live check`, `F207: team remove did not warn about live testers` - plus the one known pre-existing failure `pick a sub-part` (B42). No other FAIL.

- [ ] Step 3: minimal implementation.

  (a) Header, replace line 16 and add one after it:

```sh
#   ticket-meta.sh tested <ID> pass|fail [--no-live system-test|not-possible]
#                                       [%] or [^] -> [x] (pass) or [~] (fail); the note stays. F207: from [%],
#                                       --no-live adds ` (no live test: planned for system test|not possible)`
#   ticket-meta.sh live <ID> @handle    F207: [%] -> [^] live testing, [live-tester: @handle] (a team member); on [^] it changes the tester
```

  (b) edit_line: directly after the `VERIFY_NOTE` check (the `fi` closing `case "$mk" in '%'|v) ;;`), add:

```sh
  # F207: NEED_MARKS lists the boxes this change may start from (live, tested).
  if [ -n "${NEED_MARKS:-}" ]; then
    case $NEED_MARKS in *"$mk"*) ;; *) die "$ID is [$mk] - $NEED_WHY" ;; esac
  fi
  if [ -n "${NOLIVE_NOTE:-}" ] && [ "$mk" != '%' ]; then
    die "$ID is [$mk] - --no-live explains a close from testing [%]; a live test's own result is: tested $ID pass|fail"
  fi
```

  (c) edit_line awk, the `BEGIN` line: change the split string to
  `"app src priority severity release depends-on decide owner session tester live-tester by working work-history"`.

  (d) edit_line awk, directly after the `SET_TESTER` line:

```awk
        if (ENVIRON["SET_LIVE_TESTER"] != "") line = settag(line, "live-tester", ENVIRON["SET_LIVE_TESTER"])
        if (ENVIRON["DROP_LIVE_TESTER"] != "" && find(line, "live-tester")) line = substr(line, 1, RSTART - 1) substr(line, RSTART + RLENGTH)
```

  (e) edit_line awk, directly after the `DONE_NOTE` statement (the `setnote(line, " **Done " ...` line):

```awk
        # F207: one (no live test: ..) note; live drops it
        if (ENVIRON["DROP_NOLIVE"] != "") sub(/[ \t]*\(no live test:[^()]*\)/, "", line)
        if (ENVIRON["NOLIVE_NOTE"] != "")
          line = setnote(line, " (no live test: " ENVIRON["NOLIVE_NOTE"] ")", "[ \t]*\\(no live test:[^()]*\\)")
```

  (f) cmd_pick, the line `if (mk[L[i]] == "v") { print "skip " L[i] " verified"; continue }` - add after it:

```awk
      if (mk[L[i]] == "^") { print "skip " L[i] " live"; continue }
```

  (g) replace `cmd_tested` whole, and add `cmd_live` after it:

```sh
# The test's result: [%] or [^] -> [x] on pass, [~] on fail; the (testing: ..) note stays as the record.
# F207: from [%], `--no-live system-test|not-possible` says why the close skipped live testing.
cmd_tested() {
  CMD=tested
  tu="usage: tested <ID> pass|fail [--no-live system-test|not-possible]"
  [ $# -eq 2 ] || [ $# -eq 4 ] || die "$tu"
  norm_id "$1"
  # any case, as ticket-meta.ps1 takes it
  case $(printf '%s' "$2" | tr '[:upper:]' '[:lower:]') in
    pass) mk='x' ;;
    fail) mk='~' ;;
    *) die "$tu - not '$2'" ;;
  esac
  nl=''
  if [ $# -eq 4 ]; then
    [ "$3" = --no-live ] || die "$tu - not '$3'"
    [ "$mk" = x ] || die "--no-live goes with pass - a failed test has no close to explain"
    case $4 in
      system-test) nl='planned for system test' ;;
      not-possible) nl='not possible' ;;
      *) die "$tu - not '$4'" ;;
    esac
  fi
  SET_MARK=$mk SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' NOTE_VAL='' SAME_KEY='' NEED_MARK='' NEED_MARKS='%^' NEED_WHY='tested needs a ticket in testing [%] or live testing [^]' NOLIVE_NOTE=$nl DROP_LIVE_TESTER=${nl:+1} edit_line
}

# F207: the dev-team tester hands the ticket to a live tester: [%] -> [^], [live-tester: @handle]
# (a team member). On a [^] line it changes the live tester; the same one is a no-op.
cmd_live() {
  CMD=live; id_and_handle "$@"
  SET_MARK='^' SET_APP='' SET_DECIDE='' SET_OWNER='' SET_BY='' SET_LIVE_TESTER=$HANDLE DROP_NOLIVE=1 NOTE_VAL='' SAME_KEY=live-tester SAME_VAL=$HANDLE NEED_MARK='' NEED_MARKS='%^' NEED_WHY='live needs a ticket in testing [%], or in live testing [^] to change its tester' edit_line
}
```

  (h) reconcile `owed()`: change `t = tolower(s)` to

```awk
      t = tolower(s); gsub(/\(no live test:[^()]*\)/, "", t)   # F207: that note is not an owed live check
```

  (i) team_remove: change the open-set line and the tag list:

```awk
      if (mk != " " && mk != "~" && mk != "!" && mk != "?" && mk != "%" && mk != "^") next   # open: [ ] [~] [!] [?] [%] [^]
      s = $0; hit = 0
      while (match(s, /\[(owner|decide|tester|live-tester|by):[^]]*\]/)) {
        t = substr(s, RSTART, RLENGTH); s = substr(s, RSTART + RLENGTH)
        sub(/^\[[a-z-]+:/, "", t); sub(/\]$/, "", t)
```

  (the `[a-z-]+` is needed: `live-tester` has a hyphen.)

  (j) usage line 2144: insert `|live` after `|tested`. Dispatch: add after the `tested)` line:

```sh
  live) cmd_live "$@" && teams_post live "$@" ;;
```

- [ ] Step 4: run it, confirm it passes.
  `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest`
  Expected: no line containing `F207`; the only FAIL is the known `pick a sub-part` (B42); the F62 lines `tested pass, any case` and `F62 board bytes` do not appear as FAIL (R5).

- [ ] Step 5: commit.
  `git -C W add plugin/skills/tickets-zordon/scripts/ticket-meta.sh && git -C W commit -m "F207: ticket-meta.sh live, tested from [^], --no-live"`

### Task 2: ticket-meta.ps1 - the Windows twin

SATISFIES: R7 (and R1-R6, R11 on Windows)

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/ticket-meta.ps1` (header :5-6; `Set-Tag` `$ord` :362; `Edit-Line` :462-463, :551-556, after the `$o.done` line; `Do-Pick` :872; `Do-Tested` :952-958 + new `Do-Live`; `Get-Owed` :1039; `Do-TeamRemove` :1313-1315; `Invoke-Cmd`; usage :2342; teams-post list :2365)
- Test: the same file's `Invoke-Selftest` - a new block directly before `    # --- F64: done / block / defer`

**Interfaces:**
- Consumes: `Get-IdAndHandle`, `Get-NormId`, `Edit-Line`, `Set-Tag`, `Set-Note`, `Find-Tag`
- Produces: the same commands and the same output lines as Task 1. `Edit-Line` option keys: `needany` (string of allowed marks), `needwhy`, `'live-tester'`, `droplivetester`, `dropnolive`, `nolive`.

- [ ] Step 1: write the failing test. Insert before `    # --- F64: done / block / defer`:

```powershell
    # --- F207: [^] live testing - promoted from [%] with a [live-tester:], ruled by tested; a close can say why no live test
    $L = "$T/f207"
    Init-Repo $L
    W "$L/.skillator/team.md" "- @vidul: vidul@ikran.in`n- @asha: asha@x.com`n"
    W "$L/TICKETS.md" ("# TICKETS`n`n- [%] F200 $dash Promote (testing: unit run) (@cc-hhhhhh)`n- [%] F201 $dash Sys (testing: unit run) (@cc-iiiiii)`n" +
      "- [%] F202 $dash Nope [tester: @vidul] [live-tester: @asha] (testing: unit run)`n- [^] F203 $dash Live fails [live-tester: @asha] (testing: unit run)`n" +
      "- [ ] F204 $dash Not built`n- [^] F205 $dash In live [live-tester: @asha]`n- [%] F206 $dash Reopened (testing: unit run) (no live test: not possible)`n" +
      "- [v] F207 $dash Checked (verified PASS 2026-01-01: ok)`n- [ ] F208 $dash Reopened later (no live test: not possible)`n")
    Commit 'vidul@ikran.in' 'init' 'README.md'
    Commit 'vidul@ikran.in' 'F208: work' 'src/a.txt'
    $board = "$L/TICKETS.md"
    $same = { param($want) [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($board)) -ceq [Convert]::ToBase64String($Utf8.GetBytes($want)) }
    $f207a = $Utf8.GetString([System.IO.File]::ReadAllBytes($board))
    if (-not (Refused live F206 '@nobody')) { Write-Output 'FAIL: F207: live took an unknown handle'; $script:fail = 1 }
    if (-not (Refused live F204 '@asha')) { Write-Output 'FAIL: F207: live took a [ ] ticket'; $script:fail = 1 }
    if (-not (Refused live F207 '@asha')) { Write-Output 'FAIL: F207: live took a [v] ticket'; $script:fail = 1 }
    if (-not (Refused live F200)) { Write-Output 'FAIL: F207: live took no handle'; $script:fail = 1 }
    if (-not (Refused tested F204 pass)) { Write-Output 'FAIL: F207: tested flipped a [ ] ticket'; $script:fail = 1 }
    if (-not (Refused tested F205 pass '--no-live' 'not-possible')) { Write-Output 'FAIL: F207: --no-live accepted on a [^] ticket'; $script:fail = 1 }
    if (-not (Refused tested F201 fail '--no-live' 'system-test')) { Write-Output 'FAIL: F207: --no-live accepted with fail'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--no-live' 'later')) { Write-Output 'FAIL: F207: --no-live took an unknown reason'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--nolive' 'system-test')) { Write-Output 'FAIL: F207: tested took an unknown flag'; $script:fail = 1 }
    if (-not (Refused tested F201 pass '--no-live')) { Write-Output 'FAIL: F207: --no-live took no reason'; $script:fail = 1 }
    if (-not (Refused verify F205 pass 'looks fine')) { Write-Output 'FAIL: F207: verify ruled on a [^] ticket'; $script:fail = 1 }
    if (-not (& $same $f207a)) { Write-Output 'FAIL: F207: a refused live/tested/verify changed the board'; $script:fail = 1 }
    Eq 'F207: live from [%]' (Run live F200 '@asha') "- [^] F200 $dash Promote [live-tester: @asha] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: live, same tester' (Run live F200 '@asha') "- [^] F200 $dash Promote [live-tester: @asha] (testing: unit run) (@cc-hhhhhh) no change: F200 already has [live-tester: @asha]"
    Eq 'F207: live changes the live tester' (Run live F200 '@vidul') "- [^] F200 $dash Promote [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: live tester passes' (Run tested F200 pass) "- [x] F200 $dash Promote [live-tester: @vidul] (testing: unit run) (@cc-hhhhhh)"
    Eq 'F207: close, planned for system test' (Run tested F201 pass '--no-live' 'system-test') "- [x] F201 $dash Sys (testing: unit run) (no live test: planned for system test) (@cc-iiiiii)"
    Eq 'F207: close, not possible' (Run tested F202 PASS '--no-live' 'not-possible') "- [x] F202 $dash Nope [tester: @vidul] (testing: unit run) (no live test: not possible)"
    Eq 'F207: live tester fails' (Run tested F203 fail) "- [~] F203 $dash Live fails [live-tester: @asha] (testing: unit run)"
    Eq 'F207: live drops a no-live note' (Run live F206 '@asha') "- [^] F206 $dash Reopened [live-tester: @asha] (testing: unit run)"
    $p207 = [string]::Join(' ', @(Run pick F205))
    if (-not $p207.EndsWith('skip F205 live')) { Write-Output "FAIL: F207: pick did not skip a [^] ticket: [$p207]"; $script:fail = 1 }
    Eq 'F207: reconcile leaves [^] alone' (Run reconcile F205 F206) 'no change: nothing to reconcile'
    $r207 = [string]::Join(' ', @(Run reconcile F208))
    if (-not $r207.StartsWith('F208 [ ] -> [~]  1 commit names it, newest ')) { Write-Output "FAIL: F207: a no-live note is not an owed live check: [$r207]"; $script:fail = 1 }
    $t207 = [string]::Join(' ', @(Run team remove '@asha'))
    if ($t207 -notmatch 'warning: @asha is still named on open tickets: F203, F205, F206 - reassign them') { Write-Output "FAIL: F207: team remove did not warn about live testers: [$t207]"; $script:fail = 1 }
```

  (`Commit <email> <subject> <paths...>` appends the subject to each path and commits, as the sh `commit` does; the fixture needs that one commit whose subject starts `F208:`.)

- [ ] Step 2: run it, confirm it fails.
  `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest`
  Expected: `ERR live: ticket-meta: unknown subcommand: live` lines and `FAIL: F207: ...` lines (live from [%], close planned for system test, live tester passes, pick, reconcile F208, team remove); no FAIL outside F207 beyond what the suite printed before your change (run it once on the untouched file first if unsure and keep that output).

- [ ] Step 3: minimal implementation.

  (a) Header line 6: `#   ticket-meta.ps1 testing <ID> <what test> | tested <ID> pass|fail [--no-live system-test|not-possible] | live <ID> @handle | verify <ID> pass|fail|owner <evidence>`

  (b) `Set-Tag` `$ord`: insert `'live-tester'` after `'tester'`.

  (c) `Edit-Line`, directly after the `$o.verify` check at :463:

```powershell
    # F207: needany lists the boxes this change may start from (live, tested).
    if ($o.needany -and -not ([string]$o.needany).Contains($mk)) { Fail "$id is [$mk] - $($o.needwhy)" }
    if ($o.nolive -and $mk -cne '%') { Fail "$id is [$mk] - --no-live explains a close from testing [%]; a live test's own result is: tested $id pass|fail" }
```

  (d) `Edit-Line` tag loop at :551: `foreach ($k in @('app', 'src', 'decide', 'owner', 'session', 'tester', 'live-tester', 'by')) {` and, directly after the `dropdecide` line:

```powershell
    if ($o.droplivetester) { $m = Find-Tag $line 'live-tester'; if ($m.Success) { $line = $line.Remove($m.Index, $m.Length) } }
```

  (e) `Edit-Line`, directly after the `if ($o.done) { ... }` line:

```powershell
    # F207: one (no live test: ..) note; live drops it
    if ($o.dropnolive) { $line = ([regex]'[ \t]*\(no live test:[^()]*\)').Replace($line, '', 1) }
    if ($o.nolive) { $line = Set-Note $line (' (no live test: ' + $o.nolive + ')') '[ \t]*\(no live test:[^()]*\)' }
```

  (f) `Do-Pick`, after the `'v'` skip line: `if ($mk[$id] -ceq '^') { [void]$res.Add("skip $id live"); continue }`

  (g) replace `Do-Tested`, add `Do-Live` after it:

```powershell
# The test's result: [%] or [^] -> [x] on pass, [~] on fail; the (testing: ..) note stays as the record.
# F207: from [%], `--no-live system-test|not-possible` says why the close skipped live testing.
function Do-Tested([string[]]$a) {
  $tu = 'usage: tested <ID> pass|fail [--no-live system-test|not-possible]'
  if ($a.Count -ne 2 -and $a.Count -ne 4) { Fail $tu }
  $id = Get-NormId $a[0]
  $v = $a[1].ToLowerInvariant()
  if ($v -ceq 'pass') { $mk = 'x' } elseif ($v -ceq 'fail') { $mk = '~' } else { Fail "$tu - not '$($a[1])'" }
  $nl = ''
  if ($a.Count -eq 4) {
    if ($a[2] -cne '--no-live') { Fail "$tu - not '$($a[2])'" }
    if ($mk -cne 'x') { Fail '--no-live goes with pass - a failed test has no close to explain' }
    if ($a[3] -ceq 'system-test') { $nl = 'planned for system test' }
    elseif ($a[3] -ceq 'not-possible') { $nl = 'not possible' }
    else { Fail "$tu - not '$($a[3])'" }
  }
  return (Edit-Line $id @{ mark = $mk; needany = '%^'; needwhy = 'tested needs a ticket in testing [%] or live testing [^]'; nolive = $nl; droplivetester = ($nl -ne ''); cmd = 'tested' })
}

# F207: the dev-team tester hands the ticket to a live tester: [%] -> [^], [live-tester: @handle]
# (a team member). On a [^] line it changes the live tester; the same one is a no-op.
function Do-Live([string[]]$a) {
  $x = Get-IdAndHandle 'live' $a
  return (Edit-Line $x[0] @{ mark = '^'; 'live-tester' = $x[1]; samekey = 'live-tester'; sameval = $x[1]; dropnolive = $true
    needany = '%^'; needwhy = 'live needs a ticket in testing [%], or in live testing [^] to change its tester'; cmd = 'live' })
}
```

  (h) `Get-Owed`: change `$t = $s.ToLowerInvariant()` to `$t = [regex]::Replace($s.ToLowerInvariant(), '\(no live test:[^()]*\)', '')   # F207: that note is not an owed live check`

  (i) `Do-TeamRemove` :1313 `if (@(' ', '~', '!', '?', '%', '^') -cnotcontains $m.Groups[1].Value) { continue }   # open: [ ] [~] [!] [?] [%] [^]` and :1315 tag regex `'\[(owner|decide|tester|live-tester|by):([^\]]*)\]'`.

  (j) `Invoke-Cmd`: add `'live' { return (Do-Live $a) }` after the `'tested'` line. Usage :2342: insert `|live` after `|tested`. Teams list :2365: add `'live'` after `'tested'`.

- [ ] Step 4: run it, confirm it passes.
  `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest`
  Expected: no line containing `F207`; nothing that was not failing before your change.
  Then the cross-check, by eye: the eight `Eq 'F207: ...'` expected strings in this file equal the eight `eq "F207: ..."` strings in ticket-meta.sh character for character (`$dash` = `$D`).

- [ ] Step 5: commit.
  `git -C W add plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 && git -C W commit -m "F207: ticket-meta.ps1 live, tested from [^], --no-live"`

### Task 3: the Teams status post

SATISFIES: R8

**Files:**
- Modify: `plugin/skills/teams-uhura/scripts/team.mjs:420-431` (`statusText`)
- Test: `plugin/skills/teams-uhura/scripts/team.test.mjs` (add after the test `statusText: the ticket edit as one line, with the repo and the title`)

**Interfaces:**
- Consumes: `teams_post live <ID> @handle` and `teams_post tested <ID> pass --no-live <reason>` from Tasks 1-2 (argv passed through unchanged); `mentions(text, members)` (F205, existing) turns the `@handle` in the text into a Teams mention.
- Produces: `statusText(sub, args, line, repo)` strings below. No signature change.

- [ ] Step 1: write the failing test.

```js
// F207: live testing - the promotion names the live tester (F205 mentions them), a close says why no live test
test('F207 statusText: live promotion, the no-live reason, the live tester on a result', () => {
  const line = '- [^] F12 — Dark mode [live-tester: @sher] (testing: unit run)'
  assert.equal(statusText('live', ['F12', '@sher'], line, 'shop'), 'shop: F12 sent to live testing: @sher - Dark mode')
  assert.equal(statusText('tested', ['F12', 'pass', '--no-live', 'system-test'], '- [x] F12 — Dark mode (no live test: planned for system test)', 'shop'),
    'shop: F12 tested: pass (no live test: planned for system test) - Dark mode')
  assert.equal(statusText('tested', ['F12', 'pass', '--no-live', 'not-possible'], null, 'shop'), 'shop: F12 tested: pass (no live test: not possible)')
  assert.equal(statusText('tested', ['F12', 'fail'], '- [~] F12 — Dark mode [live-tester: @sher]', 'shop'), 'shop: F12 tested: fail - Dark mode (live tester @sher)')
  assert.equal(statusText('tested', ['F12', 'pass'], '- [x] F12 — Dark mode', 'shop'), 'shop: F12 tested: pass - Dark mode')
  assert.equal(statusText('tested', ['F12', 'pass'], null, 'shop'), 'shop: F12 tested: pass')
  assert.deepEqual(mentions(statusText('live', ['F12', '@sher'], line, 'shop'), TEAM_F205).entities.map(e => e.mentioned.id), ['sher@ikran.in'])
  assert.deepEqual(mentions(statusText('tested', ['F12', 'fail'], '- [~] F12 — Dark mode [live-tester: @sher]', 'shop'), TEAM_F205).entities.map(e => e.mentioned.id), ['sher@ikran.in'])
})
```

- [ ] Step 2: run it, confirm it fails.
  `node --test plugin/skills/teams-uhura/scripts/team.test.mjs`
  Expected: 1 failing test, `F207 statusText...`, first assertion: got `shop: F12 live - Dark mode (@sher)`.

- [ ] Step 3: minimal implementation - replace the body of `statusText` from `const verbs =` to the end with:

```js
  // F207: `tested <ID> pass --no-live <reason>` reads as the note it wrote; a result on a line that
  // names a live tester says who (their @handle is then a Teams mention, F205)
  const noLive = { 'system-test': 'planned for system test', 'not-possible': 'not possible' }
  const reason = sub === 'tested' && rest[1] === '--no-live' ? noLive[rest[2]] : undefined
  const tested = reason ? `${rest[0]} (no live test: ${reason})` : detail
  const liveTester = sub === 'tested' && !reason ? /\[live-tester:\s*(@[^\]\s]+)\s*\]/.exec(line ?? '')?.[1] : undefined
  const verbs = { done: 'done', testing: 'in testing', tested: `tested: ${tested}`, live: `sent to live testing: ${detail}`, block: 'blocked', defer: 'deferred', assign: `assigned to ${detail}`, verify: `${verification || 'verified'}: ${(verification ? rest.slice(1) : rest).join(' ').trim()}` }
  const verb = verbs[sub] ?? sub
  const withDetail = !['tested', 'live', 'assign', 'verify'].includes(sub) && detail
  const head = `${repo}: ${id} ${verb}`
  const tail = liveTester ? ` (live tester ${liveTester})` : ''
  if (title) return head + ` - ${title}` + (withDetail ? ` (${detail})` : '') + tail
  return head + (withDetail ? ` - ${detail}` : '') + tail
```

- [ ] Step 4: run it, confirm it passes. `node --test plugin/skills/teams-uhura/scripts/team.test.mjs` - 0 failures (the existing `statusText` test included).

- [ ] Step 5: commit. `git -C W add plugin/skills/teams-uhura/scripts && git -C W commit -m "F207: Teams status post for live testing"`

### Task 4: pending.sh and pending.ps1

SATISFIES: R9

**Files:**
- Modify: `plugin/skills/tickets-zordon/scripts/pending.sh` (:19 kv doc, :146, :153-154, :160, :173-174, :488-489; the selftest fixture `board()` at :573-587 and its expected blocks)
- Modify: `plugin/skills/tickets-zordon/scripts/pending.ps1` (:132, :139-146, :157, :173-178, :570, :631-632; its selftest fixture at :780-795 and expected blocks)
- Test: `pending.sh --selftest` (it runs every mode and compares pending.ps1 byte for byte) and `pending.ps1 --selftest`

**Interfaces:**
- Consumes: nothing from earlier tasks (it reads TICKETS.md).
- Produces: `--kv` key `LIVE=<n>` directly after `TESTING=<n>`; `OPEN=` includes it; `TICKET=^|<ID>|<tag>|<title>` where the tag ends with ` live @h` when the line has `[live-tester: @h]` (alone: `live @h`); report group `  live testing (<n>)` between `testing` and `verified`.

- [ ] Step 1: write the failing test. In the selftest fixture `board()` of pending.sh add, as the last line of the printf list (after the F7 line, so earlier rows keep their order):

```sh
    "- [^] F8 $D live checked thing [owner: @vidul] [live-tester: @asha] (testing: unit run)"
```

  and the same row in pending.ps1's fixture array (after its F7 line): `"- [^] F8 $dash live checked thing [owner: @vidul] [live-tester: @asha] (testing: unit run)"`.
  Then update the expected text in both selftests - every place the fixture's expected output is written:
  - `OPEN=` goes up by 1; a new line `LIVE=1` directly after the `TESTING=2` line;
  - a new line `TICKET=^|F8|@vidul live @asha|live checked thing` after the F7 `TICKET=` line; no new `TEST=` line;
  - in the report: `TICKETS   <n> open, 2 deferred` with n one higher; a new group after the `  testing (2)` group and its two rows: the header line `  live testing (1)` and under it the F8 row, in exactly the format the two testing rows use (id padded to 5, title, tag `@vidul live @asha` right-aligned to column 80).

- [ ] Step 2: run it, confirm it fails.
  `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest`
  Expected: the kv comparison fails - the output has no `LIVE=` line, `OPEN=` is one short and there is no `TICKET=^|F8` line (the `[^]` row is counted in `c["^"]` but dropped by the open-set test).

- [ ] Step 3: minimal implementation.

  pending.sh:
  - :19 doc line: `#   OPEN= PENDING= PROGRESS= BLOCKED= DECISION= TESTING= LIVE= VERIFIED= DEFERRED=   counts on the main checkout's TICKETS.md`, and in the `TICKET=` doc add `a [^] row's [live-tester: @z] -> live @z,` after the decide clause.
  - :146 `if (m != " " && m != "~" && m != "!" && m != "?" && m != "%" && m != "^" && m != "v" && m != ">") next`
  - after the `m == "?"` decide line (:154) add:
    `if (m == "^" && match(r, /\[live-tester:[^]]*\]/)) { v = trim(substr(r, RSTART + 13, RLENGTH - 14)); if (v != "") tag = tag (tag == "" ? "" : " ") "live " v }`
    (`[live-tester:` is 13 characters, so the value starts at RSTART + 13 and is RLENGTH - 14 long.)
  - :160 tag-strip list: `(app|src|priority|priority-rule|severity|release|depends-on|owner|decide|by|session|live-tester)`
  - :173-174:
    ```awk
      p = c[" "] + 0; g = c["~"] + 0; b = c["!"] + 0; q = c["?"] + 0; t = c["%"] + 0; l = c["^"] + 0; v = c["v"] + 0; d = c[">"] + 0
      printf "OPEN=%d\nPENDING=%d\nPROGRESS=%d\nBLOCKED=%d\nDECISION=%d\nTESTING=%d\nLIVE=%d\nVERIFIED=%d\nDEFERRED=%d\n", p + g + b + q + t + l + v, p, g, b, q, t, l, v, d
    ```
    (check that `l` is not already a variable in that awk program's END block; if it is, name it `lv`.)
  - :488-489: add `LB["^"] = "live testing";` and `G = "~%^v!? "`.
  - the report's reader of `TICKET=` lines (the awk that fills `N[m]`, `TID`, `TTI`, `TTG` and the open total `no`): find where it decides open vs deferred by the box and make sure `^` is counted open there - search that program for `">"` and `"%"`.

  pending.ps1, the same five changes:
  - :132 `@(' ', '~', '!', '?', '%', '^', 'v', '>')`
  - after the `if ($k -ceq '?') { ... }` block:
    ```powershell
      if ($k -ceq '^') {
        $x = [regex]::Match($r, '\[live-tester:[^\]]*\]')
        if ($x.Success) {
          $v = $x.Value.Substring(13, $x.Length - 14).Trim(' ')
          if ($v -ne '') { if ($tag -ne '') { $tag += ' ' }; $tag += "live $v" }
        }
      }
    ```
  - :157 tag-strip list gains `|live-tester`
  - :173-178: the `foreach ($k in @(...))` gains `'^'`; `OPEN` sum gains `+ $n['^']`; `('LIVE=' + $n['^'])` goes between the `TESTING=` and `VERIFIED=` entries
  - :570 `@('~', '%', '^', 'v', '!', '?', ' ', '>')`; :631 `'^' = 'live testing'`; :632 `@('~', '%', '^', 'v', '!', '?', ' ')`; and its open-total reader as in the sh port.

- [ ] Step 4: run it, confirm it passes.
  `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest` -> prints `ok` (this includes the sh-vs-ps1 byte comparison).
  `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/pending.ps1 --selftest` -> `ok`.

- [ ] Step 5: commit. `git -C W add plugin/skills/tickets-zordon/scripts/pending.sh plugin/skills/tickets-zordon/scripts/pending.ps1 && git -C W commit -m "F207: pending counts [^] live testing"`

### Task 5: check-tickets, the board page, queue-jarvis, holo; pins for archive and shifu

SATISFIES: R10

**Files:**
- Modify: `plugin/practice/scripts/check-tickets.sh:284,289` + its `run_selftest`
- Modify: `plugin/practice/scripts/archive-tickets.sh` selftest fixture only (:271 area, the id lists at :288 and :301, the counts at :303)
- Modify: `plugin/skills/tickets-zordon/board/artifact.mjs` (:16-26, :33, :36, :54-62, :67-72, :92-95, :162, :181, selftest)
- Modify: `plugin/skills/tickets-zordon/board/index.html` (:267-268, :512-526, :552, :568, :600, :605-608, :630, :924)
- Modify: `plugin/skills/tickets-zordon/board/refresh.mjs:42`
- Modify: `plugin/skills/queue-jarvis/scripts/queue.mjs:7,8,11,12`
- Modify: `plugin/skills/holo-r2d2/scripts/holo.mjs:1080,1085` + its selftest
- Test: `plugin/skills/tickets-zordon/board/test.mjs`, `plugin/skills/queue-jarvis/scripts/queue.test.mjs`, `plugin/skills/tickets-zordon/scripts/shifu.test.mjs` (pin only)

**Interfaces:**
- Consumes: the line format from Tasks 1-2.
- Produces: artifact.mjs status `"live"` glyph `"[^]"` count key `live`; index.html state `{ k: "^", key: "live", label: "live", bucket: "open" }`; queue status word `live`; holo state name `Live testing`.

- [ ] Step 1: write the failing tests.

  (a) check-tickets.sh `run_selftest`, after the F62 block (after the `a [v] line duplicating an ID passed` check):

```sh
  # F207: [^] (live testing) likewise - it passes, is open, counts toward duplicates, and its title is checked like any open line's.
  printf '# Board\n\n- [^] A8 - built, in live test [live-tester: @asha]\n- [ ] A9 - open\n' > "$stmp/l.md"
  sh "$0" "$stmp/l.md" >"$stmp/l.out" 2>&1 || {
    echo "SELFTEST FAIL: a board with a [^] line failed" >&2; cat "$stmp/l.out" >&2; exit 1; }
  grep -q '2 ticket IDs' "$stmp/l.out" || {
    echo "SELFTEST FAIL: [^] line not counted as a ticket" >&2; cat "$stmp/l.out" >&2; exit 1; }
  printf '# Board\n\n- [^] A8 - %061d [live-tester: @asha]\n' 0 > "$stmp/lw.md"
  sh "$0" "$stmp/lw.md" 2>&1 | grep -q 'WARN: A8 title is 61 characters' || {
    echo "SELFTEST FAIL: a [^] line's 61-character title drew no warning" >&2; exit 1; }
```

  (the first two checks are pins - the duplicate scan already uses `\[.\]`; the WARN check is the red one: it needs both the class and the tag-strip edit.)

  (b) archive-tickets.sh selftest fixture: add the row `- [^] F7 - live testing, old [live-tester: @asha]` after the `- [%] F6 - testing, old (testing: a live check)` line; add `F7` to the two "stays on the board" id lists (`for id in B2 B3 B9 F2 F2a F4 F5 F6` -> `... F6 F7`, and `for id in B2 B3 B9 F2 F2a F2b F4 F5 F6` -> `... F6 F7`); change the count check to `[ "$ka" = 10 ] && [ "$kb" = 5 ] || fail "ticket lines: want 10 + 5, got $ka + $kb"`. This is a pin (closed is `x` or `-` only): it must pass with no code change. If a later check in that selftest counts lines again, raise it by one the same way.

  (c) artifact.mjs selftest, after the F62 assertions (after `ok(thh.indexOf(">F40<") < thh.indexOf("<details"), ...)`):

```js
  // F207: [^] is "live" - promoted from testing to a live tester; open, its own row and chip.
  const lmd = `## Features
- [%] F40 — Built thing (testing: owner live check)
- [^] F44 — In live test [live-tester: @asha] (testing: unit run)
- [x] F42 — Done
`;
  const lts = parse(lmd);
  ok(lts.length === 3 && lts[1].status === "live" && lts[1].glyph === "[^]", "[^] parses as live", lts[1]);
  ok(lts[1].tags.some(([k, v]) => k === "live-tester" && v === "@asha"), "[live-tester:] is lifted off the title", lts[1]);
  const lc = tally(lts);
  ok(lc.live === 1 && lc.testing === 1 && lc.open === 2 && lc.total === 3, "[^] counts as open", lc);
  const lhh = render(lmd, "demo");
  ok(lhh.includes('data-count-line="2 open (0 pending · 0 in-progress · 1 testing · 1 live · 0 verified · 0 blocked · 0 decide) · 0 deferred · 1 closed (1 done · 0 cancelled) · 3 total"'), "count line names live", lhh.match(/data-count-line="[^"]*"/)?.[0]);
  ok(lhh.includes('<li class="s-live">') && lhh.includes('c-live'), "[^] row and chip have their own class");
```

  and update the three existing expected count lines in that selftest (:232, :271, :301) by inserting ` · 0 live` after `N testing`.

  (d) board/test.mjs, a new test at the end:

```js
test("F207: [^] live testing parses, counts as open, sits after testing", () => {
  const { parse, tally, tallyLine } = loadBoardRuntime();
  const { tickets, errs } = parse("## Features\n- [v] F43 — Checked\n- [^] F44 — In live test [live-tester: @asha]\n- [%] F40 — Built\n- [x] F42 — Done\n");
  assert.equal(errs.length, 0);
  assert.deepEqual(tickets.map(t => t.st), ["v", "^", "%", "x"]);
  const live = tickets.find(t => t.id === "F44");
  assert.equal(live.title, "In live test");
  assert.equal(live.tags.map(([k, v]) => `${k}=${v}`).join(","), "live-tester=@asha");
  const c = tally(tickets);
  assert.equal(c.live, 1);
  assert.equal(c.open, 3);
  assert.equal(tallyLine(c), "3 open (0 pending · 0 in-progress · 1 testing · 1 live · 1 verified · 0 blocked · 0 decide) · 0 deferred · 1 closed (1 done · 0 cancelled) · 4 total");
});
```

  and update any existing expected tally line in test.mjs the same way (` · 0 live` after `N testing`).

  (e) queue.test.mjs, a new test at the end:

```js
test('F207: [^] is the open status live; [live-tester:] is metadata, not title', t => {
  const { cwd, board } = fixture(t);
  writeFileSync(board, '# TICKETS\n\n- [^] B9 — Live checked [app: installer] [live-tester: @asha]\n- [x] B8 — Done\n');
  const live = run(cwd, 'list', 'status=live');
  assert.equal(live.status, 0, live.stderr);
  assert.match(live.stdout, /B9/);
  assert.doesNotMatch(live.stdout, /live-tester/);
  const all = run(cwd, 'list');
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /B9/);
  assert.doesNotMatch(all.stdout, /B8/);
});
```

  (if `list` prints a ticket's raw line somewhere, drop the `doesNotMatch(/live-tester/)` line and say so in the commit body; the two `status === 0` + `/B9/` assertions are the contract.)

  (f) holo.mjs selftest, next to the existing `ticketModel` checks (after the `duplicate ticket refused` line):

```js
  let liveModel = null; try { liveModel = ticketModel('- [^] F92 - in live test [live-tester: @asha]\n- [!] F93 - waits (blocked: F92)\n', 'F93'); } catch { liveModel = null; }
  ok(liveModel && JSON.stringify(liveModel).includes('F92: Live testing'), 'a [^] row is read and named Live testing', liveModel);
  let liveSelf = true; try { ticketModel('- [^] F92 - in live test [live-tester: @asha]\n', 'F92'); } catch { liveSelf = false; } ok(liveSelf, 'a [^] ticket has a model');
```

  (g) shifu.test.mjs, a pin at the end (no code change in shifu.mjs):

```js
test('F207: a [^] live-testing ticket is never eligible for verify or analyse', () => {
  const live = `${board}- [^] F300 — Live. [live-tester: @asha]\n`;
  assert.deepEqual(selectTickets(live, 'verify').eligible, ['F190', 'F191']);
  assert.deepEqual(selectTickets(live, 'analyse', ['F300']).unavailable, ['F300']);
  assert.deepEqual(selectTickets(live, 'verify', ['F300']).tickets, []);
});
```

- [ ] Step 2: run them, confirm they fail.
  - `sh plugin/practice/scripts/check-tickets.sh --selftest` -> `SELFTEST FAIL: a [^] line's 61-character title drew no warning`
  - `sh plugin/practice/scripts/archive-tickets.sh --selftest` -> passes (pin)
  - `node plugin/skills/tickets-zordon/board/artifact.mjs --selftest` -> `selftest FAIL: [^] parses as live` and the count-line ones
  - `node --test plugin/skills/tickets-zordon/board/test.mjs` -> `F207: ...` fails (`tickets.map(t => t.st)` lacks `^`)
  - `node --test plugin/skills/queue-jarvis/scripts/queue.test.mjs` -> `F207: ...` fails (`Unknown status: live`)
  - `node plugin/skills/holo-r2d2/scripts/holo.mjs --selftest` -> FAIL `a [^] row is read and named Live testing`
  - `node --test plugin/skills/tickets-zordon/scripts/shifu.test.mjs` -> passes (pin)

- [ ] Step 3: minimal implementation.

  check-tickets.sh :284 `/^[ \t]*- \[[ ~!?%v^]\][ \t]+[A-Z]+[0-9]+[a-z]*([ \t]|$)/ {` ; :289 tag list `(app|src|priority|priority-rule|severity|release|depends-on|owner|session|decide|by|live-tester)`.

  artifact.mjs:
  - `STATES`: add `"^": ["live", "[^]"],   // F207: live testing - with a live tester` after the `"%"` entry
  - `LINE`: class `[ x~!?%v^>-]`
  - `TAG`: `(app|src|priority|priority-rule|severity|release|depends-on|decide|owner|by|session|live-tester)`
  - `tally`: add `live: n("live"),` after `testing:`; `c.open = c.pending + c.inprogress + c.testing + c.live + c.verified + c.blocked + c.decision;`
  - `countLine`: `` `${c.testing} testing · ${c.live} live · ${c.verified} verified` ``
  - `CHIPS`: `["live", "live testing"],` after the testing entry
  - CSS :162 `.c-testing .v,.c-live .v,.c-verified .v{color:var(--teal)}` ; :181 add `.s-live .id,.s-live .g,.s-live .st,` in front of the `.s-verified` selectors

  index.html:
  - :267 add `li.row[data-st="^"] .mark, li.row[data-st="^"] .tid,` to the selector list; :268 add `li.row[data-st="^"],`
  - `STATES`: `{ k: "^", key: "live",        label: "live",        bucket: "open"   },` after the `%` entry
  - `SORT`: `{ "~": 0, "%": 1, "^": 2, "v": 3, "!": 4, "?": 5, ">": 6, " ": 7, "x": 8, "-": 9 }` and the comment above it: `in-progress, testing, live, verified, blocked, decide,`
  - :552 class `[ x~!?%v^>\-]`
  - :568 tag list gains `|live-tester`
  - :600 `const open = c.pending + c.inprogress + c.testing + c.live + c.verified + c.blocked + c.decision;`
  - `tallyLine`: `` `${c.testing} testing · ${c.live} live · ${c.verified} verified · ` `` and its comment `all eight states` -> `every state`
  - :630 `states: new Set([" ", "~", "%", "^", "v", "!", "?", ">"]),`
  - :924 `if (st !== "pending,inprogress,testing,live,verified,blocked,decision,deferred") p.set("s", st);`
  - do not touch line 431 (the embedded board snapshot).

  refresh.mjs :42 class `[ x~!?%v^>\-]`.

  queue.mjs:
  - :7 add `'^': 'live',` after `'%': 'testing',`
  - :8 `const open = new Set(['pending', 'in-progress', 'blocked', 'decide', 'testing', 'live', 'verified']);`
  - :11 metadata list gains `|live-tester` after `|tester`
  - :12 class `[ ~!?%v^x>-]`

  holo.mjs :1080 class `[ ~%v^!? >x-]` ; :1085 `names` gains `'^': 'Live testing',`.

- [ ] Step 4: run all seven commands from Step 2 again. Expected: `ok - check-tickets.sh selftest passed`; archive selftest ok; `selftest: ok` (artifact); board test.mjs, queue.test.mjs, shifu.test.mjs 0 failures; holo selftest passes.

- [ ] Step 5: commit. `git -C W add plugin/practice/scripts plugin/skills/tickets-zordon/board plugin/skills/queue-jarvis plugin/skills/holo-r2d2 plugin/skills/tickets-zordon/scripts/shifu.test.mjs && git -C W commit -m "F207: board readers count [^] live testing"`

### Task 6: ops board model - the box, the group, Mine to test, close choices, calls

SATISFIES: R12, R13 (the pure half)

**Files:**
- Modify: `plugin/mods/ops-board/types/index.d.ts:1,8,53,55`
- Modify: `plugin/mods/ops-board/hooks/lib/board.ts:15,24,76,79,85,109,123,175,184,190,192`
- Modify: `plugin/mods/ops-board/hooks/lib/ticketsmodel.ts:9-11,33,36-50,62,96,187,210,220` + new exports at the end
- Modify: `plugin/mods/ops-board/hooks/lib/bandlines.ts:12,34,44,116`, `dashboard.ts:37`, `rules.ts:47`, `diagnose.ts:16`, `calls.ts:6-9,38,59`, `team.ts:91` (comment)
- Test: `plugin/mods/ops-board/tests/board.test.ts`, `plugin/mods/ops-board/tests/model.test.ts`

**Interfaces:**
- Consumes: `ticket-meta live <ID> @h`, `ticket-meta tested <ID> pass|fail [--no-live ...]` (Tasks 1-2).
- Produces (Tasks 7 and 8 rely on these exact names):
  - `type Box = ' ' | '~' | '%' | '^' | 'v' | '!' | '?' | '>' | 'x' | '-'`
  - `Ticket.liveTester?: string | null` (lower-cased handle, like `tester`)
  - `type CloseChoice = 'close' | 'close-system-test' | 'close-not-possible' | 'fail'`
  - `StatusDraft.target: 'pending' | 'blocked' | 'deferred' | CloseChoice | null`
  - `AssignDraft.kind: 'owner' | 'decide' | 'tester' | 'live' | 'session'`
  - `Counts.live?: number`
  - `Call` gains `'meta-live'` (args `[id, @handle]`) and `'meta-tested'` (args `[id, 'pass'|'fail', ...]`)
  - from ticketsmodel.ts: `testTickets(tickets, user): Ticket[]`, `UserSection` gains `'test'`, `closeChoices(t: Ticket | null): CloseChoice[]`, `closeLabel(t: Ticket, c: CloseChoice): string`, `closeArgs(id: string, c: CloseChoice): string[]`, `CLOSE_KEYS: Record<CloseChoice, string>`

- [ ] Step 1: write the failing tests.

  tests/board.test.ts - add `visible` is already imported; add this test after the `[%] testing parses...` test:

```ts
// F207: [^] live testing - promoted from testing to a live tester. Open; its own group right after
// Testing; the testing colour; the count line names it only when there is one (as verified).
test('F207 [^] live testing parses, is open, groups after testing, carries its live tester', () => {
  const b = parseBoard('- [%] F7 — built [tester: @vidul]\n- [^] F8 — in live test [owner: @sher] [live-tester: @Asha] (testing: unit run)\n- [v] F9 — checked\n', 'T', 0, 0)
  const t = b.tickets.find(x => x.id === 'F8')!
  expect([t.box, t.title, t.liveTester, t.tester]).toEqual(['^', 'in live test', '@asha', null])
  expect(b.tickets.find(x => x.id === 'F7')!.liveTester).toBe(null)
  expect(isOpen(t)).toBe(true)
  expect(STATE_NAME['^']).toBe('live testing')
  expect(STATE_COLOR['^']).toBe('cyan')
  expect(paint('^')).toBe('suggestion')
  expect(GROUPS.map(g => g.box).slice(0, 5)).toEqual(['~', '%', '^', 'v', '!'])
  expect(GROUPS.find(g => g.box === '^')!.title).toBe('LIVE TESTING')
  expect(countLine(b.tickets)).toBe('3 open (0 pending · 0 in-progress · 1 testing · 1 live · 1 verified · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 3 total')
  expect(countLine([])).toBe('0 open (0 pending · 0 in-progress · 0 testing · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 0 total')
  expect(listView(b, 'status').split('\n').filter(l => l && !l.startsWith(' ')).slice(0, 3)).toEqual(['Testing', 'Live testing', 'Verified'])
  expect(visible(b, { ...NOFILTER, who: '@asha' }, null).map(x => x.id)).toEqual(['F8'])
})
```

  and change the existing assertion in the `[%]` test from `.slice(0, 4)).toEqual(['~', '%', 'v', '!'])` to `.slice(0, 4)).toEqual(['~', '%', '^', 'v'])`.

  tests/model.test.ts - extend the import lines to
  `import { buildModel, lineKey, offsetFor, toggleGroup, packRows, chromeRows, windowOf, headText, rowText, UNI, ASCII, personalGroups, groupKey, closeChoices, closeLabel, closeArgs, STATE_WORD } from '../hooks/lib/ticketsmodel'` and
  `import { bandLines, countsOf, statusText, NARROW_COLUMNS } from '../hooks/lib/bandlines'`, then add:

```ts
// F207
test('F207 Mine to test: my [%] tester rows and my [^] live-tester rows; not drawn when empty', () => {
  const b = parseBoard('- [%] F1 — a [tester: @asha]\n- [^] F2 — b [tester: @vidul] [live-tester: @asha]\n- [^] F3 — c [live-tester: @vidul]\n- [~] F4 — d [tester: @asha] [live-tester: @asha]\n', 'T', 0, 0)
  const groups = personalGroups(b.tickets, '@asha')
  expect(groups.map(g => g.id)).toEqual(['assigned', 'decide', 'test'])
  expect(groups[2]!.title).toBe('Mine to test')
  expect(groups[2]!.tickets.map(t => t.id)).toEqual(['F1', 'F2'])
  expect(personalGroups(b.tickets, '@sher').map(g => g.id)).toEqual(['assigned', 'decide'])
  const m = buildModel(view({ board: b, me: '@asha', open: ['unfold:test'] }))
  expect(m.items.slice(0, 5)).toEqual(['head:assigned', 'head:decide', 'head:test', 'test:F1', 'test:F2'])
  expect(buildModel(view({ board: b, me: '@asha', open: ['unfold:test'], selected: 'test:F2' })).ticket).toBe('F2')
})
test('F207 groups and counts: Live testing after Testing; an open state by priority; the band subtracts it from pending', () => {
  const b = parseBoard('- [^] F2 — b [priority: P1]\n- [ ] F6 — p\n- [>] F5 — later\n', 'T', 0, 0)
  expect(buildModel(view({ board: b })).groups.map(g => g.title)).toEqual(['LIVE TESTING', 'PENDING', 'DEFERRED'])
  expect(buildModel(view({ board: b, byPriority: true })).groups.map(g => groupKey(g))).toEqual(['P1', 'unranked', '>'])
  expect(buildModel(view({ board: b })).count.dots.map(d => d.box)).toEqual(['^', ' ', '>'])
  expect(countsOf(b)).toMatchObject({ open: 2, live: 1 })
  expect(statusText(countsOf(b), null, 0, null).startsWith('ops 1 pending | 0 in progress | 2 total')).toBe(true)
  expect(STATE_WORD['^']).toBe('live')
})
test('F207 close choices: [%] closes three ways or fails; [^] passes or fails; nothing else closes here', () => {
  const b = parseBoard('- [%] F1 — a\n- [^] F2 — b [live-tester: @asha]\n- [~] F3 — c\n', 'T', 0, 0)
  const [t1, t2, t3] = b.tickets
  expect(closeChoices(t1!)).toEqual(['close', 'close-system-test', 'close-not-possible', 'fail'])
  expect(closeChoices(t2!)).toEqual(['close', 'fail'])
  expect(closeChoices(t3!)).toEqual([])
  expect(closeChoices(null)).toEqual([])
  expect(closeLabel(t1!, 'close')).toBe('Close: tested by the team')
  expect(closeLabel(t2!, 'close')).toBe('Close: live test passed')
  expect(closeLabel(t1!, 'close-system-test')).toBe('Close: no live test - planned for system test')
  expect(closeLabel(t1!, 'close-not-possible')).toBe('Close: no live test - not possible')
  expect(closeLabel(t2!, 'fail')).toBe('Failed: back to in progress')
  expect(closeArgs('F1', 'close')).toEqual(['F1', 'pass'])
  expect(closeArgs('F1', 'close-system-test')).toEqual(['F1', 'pass', '--no-live', 'system-test'])
  expect(closeArgs('F1', 'close-not-possible')).toEqual(['F1', 'pass', '--no-live', 'not-possible'])
  expect(closeArgs('F2', 'fail')).toEqual(['F2', 'fail'])
})
```

  and update the existing assertion at model.test.ts:154 to `{ open: 7, progress: 1, testing: 0, live: 0, verified: 0, blocked: 1, decision: 1 }`.
  Add to tests/model.test.ts one more test for the call table (import `argvFor` from `'../hooks/lib/calls'`):

```ts
test('F207 calls: meta-live and meta-tested pass their arguments through, both spellings', () => {
  expect(argvFor('meta-live', false, '/s/skills', ['F2', '@asha'], '/bin/sh')).toEqual(['/bin/sh', '/s/skills/tickets-zordon/scripts/ticket-meta.sh', 'live', 'F2', '@asha'])
  expect(argvFor('meta-tested', true, '/s/skills', ['F1', 'pass', '--no-live', 'system-test'], 'ps.exe'))
    .toEqual(['ps.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '/s/skills/tickets-zordon/scripts/ticket-meta.ps1', 'tested', 'F1', 'pass', '--no-live', 'system-test'])
})
```

- [ ] Step 2: run them, confirm they fail. Build the scratch plugin copy (see "Pane test runner" under VERIFICATION) holding only `tests/board.test.ts`, `tests/model.test.ts`, `tests/fixtures.ts`, then
  `C:/Users/Ikran/.local/bin/claude.exe plugin test <scratch>/ops-board`
  Expected: the four `F207 ...` tests and the edited `[%]` test fail (`^` row not parsed: `t` is undefined; `personalGroups` has no `test` group; `closeChoices` is not exported). Type errors on the new names count as the expected failure.

- [ ] Step 3: minimal implementation.

  types/index.d.ts:
  - line 1: `export type Box = ' ' | '~' | '%' | '^' | 'v' | '!' | '?' | '>' | 'x' | '-'`
  - `Ticket`: after `tester: string | null;` add a line `liveTester?: string | null                             // F207: [live-tester: @h] - who rules a [^] ticket`
  - above `StatusDraft`: `export type CloseChoice = 'close' | 'close-system-test' | 'close-not-possible' | 'fail'   // F207: the status dialog's Close for [%] / [^]`; in `StatusDraft` the target becomes `target: 'pending' | 'blocked' | 'deferred' | CloseChoice | null`
  - `AssignDraft` kind: `'owner' | 'decide' | 'tester' | 'live' | 'session'`

  board.ts:
  - `STATE_COLOR`: add `'^': 'cyan',` after `'%': 'cyan',`
  - comment + `const OPEN: Box[] = [' ', '~', '%', '^', 'v', '!', '?']` (comment: `Open = [ ] [~] [%] [^] [v] [!] [?]`; add `// F207: [^] is live testing - with a live tester.`)
  - `STATE_NAME`: add `'^': 'live testing',` after the `'%'` entry
  - `GROUPS`: add `{ box: '^', title: 'LIVE TESTING' },` after the TESTING entry
  - `TICKET` regex class: `[ ~%v^!?>x-]`
  - :109 cut list: `(?:app|src|priority|priority-rule|severity|release|depends-on|decide|owner|session|working|work-history|tester|live-tester|by):`
  - :123 add `liveTester: tag(body, 'live-tester')?.toLowerCase() ?? null,` after the `tester:` field
  - :175 `if (who && t.owner !== who && t.decide !== who && t.tester !== who && t.liveTester !== who && !t.by.includes(who)) return false`
  - `countLine`: `` `${n('%')} testing${n('^') ? ` · ${n('^')} live` : ''}${n('v') ? ` · ${n('v')} verified` : ''} · ` ``
  - `STATUS_RANK`: `['~', '%', '^', 'v', '!', '?', '>', ' ']`; `STATUS_VIEW`: add `{ box: '^', title: 'Live testing' },` after Testing

  ticketsmodel.ts:
  - `export type UserSection = 'assigned' | 'decide' | 'test' | 'session'`; `USER_SECTIONS = ['assigned', 'decide', 'test', 'session']`; `UserGroup.color` union gains `| 'success'`
  - after `decideTickets`:
    ```ts
    // F207: what waits on my test - a [%] ticket I am the tester of, a [^] ticket I am the live tester of
    export const testTickets = (tickets: readonly Ticket[], user: string | null): Ticket[] =>
      user ? tickets.filter(t => (t.box === '%' && sameHandle(t.tester, user)) || (t.box === '^' && sameHandle(t.liveTester ?? null, user))) : []
    ```
  - `rawTicketId`: regex `/^(assigned|decide|test|session):/`; the same alternation in `buildModel`'s `userHome` test (:220)
  - `personalGroups`, inside `if (user) { ... }` after the decide push:
    ```ts
    const mine = testTickets(tickets, user)   // F207: drawn only when something waits on my test
    if (mine.length) out.push({ id: 'test', title: 'Mine to test', color: 'success', tickets: mine, open: isUserSectionOpen(open, 'test') })
    ```
  - `const OPEN_STATES: State[] = ['~', '%', '^', 'v', '!', '?', ' ', '>']`
  - :210 replace `...stateGroups.filter(g => !OPEN_STATES.slice(0, 6).includes(g.box)),` with `...stateGroups.filter(g => g.box === '>' || g.box === 'x' || g.box === '-'),` (same comment)
  - `STATE_WORD`: add `'^': 'live',` after `'%': 'test',`
  - `chipsOf`: add `|| !!t.liveTester` after `!!t.tester`
  - at the end of the file:
    ```ts
    // F207: the status dialog's Close. A [%] ticket closes on the team's own test - optionally saying why
    // no live test - or fails; a [^] ticket closes or fails on the live tester's word. Each is one
    // `ticket-meta tested` argv; nothing is typed.
    export const closeChoices = (t: Ticket | null): CloseChoice[] =>
      !t ? [] : t.box === '%' ? ['close', 'close-system-test', 'close-not-possible', 'fail'] : t.box === '^' ? ['close', 'fail'] : []
    export const closeLabel = (t: Ticket, c: CloseChoice): string =>
      c === 'close' ? (t.box === '^' ? 'Close: live test passed' : 'Close: tested by the team')
        : c === 'close-system-test' ? 'Close: no live test - planned for system test'
        : c === 'close-not-possible' ? 'Close: no live test - not possible'
        : 'Failed: back to in progress'
    export const closeArgs = (id: string, c: CloseChoice): string[] =>
      c === 'fail' ? [id, 'fail'] : c === 'close' ? [id, 'pass'] : [id, 'pass', '--no-live', c === 'close-system-test' ? 'system-test' : 'not-possible']
    export const CLOSE_KEYS: Record<CloseChoice, string> = { close: 'x', 'close-system-test': 'y', 'close-not-possible': 'n', fail: 'f' }
    ```
    and add `CloseChoice` to the type import from `'../../types'` on line 1.

  bandlines.ts:
  - `Counts`: add `live?: number` after `testing: number;`
  - `countsOf`: add `live: n('^'),` after `testing: n('%'),`; comment `Open = [ ] [~] [%] [^] [v] [!] [?]`
  - :44 `` `${c.open - c.progress - c.testing - (c.live ?? 0) - c.verified - c.blocked - c.decision} pending | ` ``
  - :116 dots list: `[['~', c.progress], ['%', c.testing], ['^', c.live ?? 0], ['v', c.verified], ['!', c.blocked], ['?', c.decision]]`

  dashboard.ts :37: `` `${count('%')} testing / ${count('^') ? `${count('^')} live / ` : ''}${count('v')} verified / ${count('>')} deferred`, ``

  rules.ts :47: add `'^': 'live',` after `'%': 'testing',`.

  diagnose.ts :16: `const BUILT = ['x', '%', '^', 'v']       // the ticket's work exists: done, testing, live testing or verified`

  calls.ts: add `| 'meta-live' | 'meta-tested'` to `Call` (line 9, after `'meta-testing'`); the args comment gains `meta-live [id, @handle]; meta-tested [id, pass|fail, (--no-live, reason)?];`; `TABLE` gains, after the `'meta-testing'` row:
  ```ts
  'meta-live':          { script: META, sh: a => ['live', ...a], ps: a => ['live', ...a] },       // F207 [id, @handle]
  'meta-tested':        { script: META, sh: a => ['tested', ...a], ps: a => ['tested', ...a] },   // F207 [id, pass|fail, --no-live?, reason?]
  ```

  team.ts :91 comment: `over the open tickets ([ ] [~] [%] [^] [v] [!] [?])`.

  TypeScript will now flag every `Record<Box, ...>` missing `'^'` that this list missed, and every exhaustive `kind` switch - fix each by adding the `'^'` / `'live'` entry beside the `'%'` / `'tester'` one. `ops/draw.ts` `GROUP_WORD` is one of them: add `'^': 'Live testing',` now so the TUI still type-checks (Task 8 does the rest of that file).

- [ ] Step 4: run it, confirm it passes. Same command as Step 2; expected: every test in board.test.ts and model.test.ts passes (known pane failures - A161 x3, F111 40-col ASCII, `/ops runs` - live in other files and are not in this scratch copy).

- [ ] Step 5: commit. `git -C W add plugin/mods/ops-board/types plugin/mods/ops-board/hooks/lib plugin/mods/ops-board/tests/board.test.ts plugin/mods/ops-board/tests/model.test.ts plugin/mods/ops-board/ops/draw.ts && git -C W commit -m "F207: ops board model - [^] live testing, Mine to test, close choices"`

### Task 7: ops board pane - the chip, Close in the status dialog, live tester in the assign dialog

SATISFIES: R13, R12 (the chip)

**Files:**
- Modify: `plugin/mods/ops-board/hooks/pane.tsx:187,197`
- Modify: `plugin/mods/ops-board/hooks/status.tsx:20,68-94,136,168-178`
- Modify: `plugin/mods/ops-board/hooks/assign.tsx:62,117,344-362,549,554-555,589,615,635-640`
- Test: `plugin/mods/ops-board/tests/status.test.tsx`, `plugin/mods/ops-board/tests/assign.test.tsx`, `plugin/mods/ops-board/tests/pane.test.tsx`

**Interfaces:**
- Consumes: `closeChoices`, `closeLabel`, `closeArgs`, `CLOSE_KEYS`, `chipsOf` (ticketsmodel.ts); `Call` `'meta-live'`, `'meta-tested'`; `StatusDraft.target` with `CloseChoice`; `AssignDraft.kind` `'live'`; `Ticket.liveTester` (all Task 6).
- Produces: pane element keys `status:close`, `status:close-system-test`, `status:close-not-possible`, `status:fail` (buttons that set the target), the existing `status:apply` (runs it), `kind:live` (the assign radio, hotkey `l`), and a `live-tester:` chip.

- [ ] Step 1: write the failing tests.

  tests/status.test.tsx - add at the end (it uses that file's `world`, `start`, `typeId`, `sh`, `ran`, `form`, `WITH`):

```tsx
// F207: Close in the status dialog - a [%] ticket closes on the team's test (optionally saying why no
// live test) or fails; a [^] ticket closes or fails on the live tester's word. One `tested` argv each.
const LIVE_BOARD = '# Tickets\n\n- [%] F91 - Built [tester: @vidul] (testing: unit run)\n- [^] F92 - In live test [live-tester: @vidul]\n- [~] F93 - Working\n'
test('F207 Close: a [%] ticket offers four choices; "planned for system test" runs tested --no-live system-test', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': LIVE_BOARD })
  w.answer = argv => {
    if (argv[2] !== 'tested') return null
    w.files['/r/TICKETS.md'] = LIVE_BOARD.replace('- [%] F91 - Built [tester: @vidul] (testing: unit run)', '- [x] F91 - Built [tester: @vidul] (testing: unit run) (no live test: planned for system test)')
    return ran('- [x] F91 - Built [tester: @vidul] (testing: unit run) (no live test: planned for system test)')
  }
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'f91')
  expect(await pane.find({ key: 'status:pending' })).toBeUndefined()
  for (const k of ['status:close', 'status:close-system-test', 'status:close-not-possible', 'status:fail']) expect(await pane.find({ key: k })).toBeDefined()
  expect(await pane.find({ key: 'status:apply' })).toBeUndefined()
  await pane.press({ key: 'status:close-system-test' })
  expect(await form($)).toMatchObject({ id: 'f91', target: 'close-system-test' })
  await pane.press({ key: 'status:apply' })
  expect(w.runs).toEqual([sh('tested', 'F91', 'pass', '--no-live', 'system-test')])
  expect(await form($)).toBeNull()
  expect(w.writes).toEqual([])
  await pane.unmount()
})
test('F207 Close: a [^] ticket offers pass or fail only; fail runs tested fail; an in-progress ticket offers none', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': LIVE_BOARD })
  w.answer = argv => (argv[2] === 'tested' ? ran('- [~] F92 - In live test [live-tester: @vidul]') : null)
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'F93')
  for (const k of ['status:close', 'status:fail', 'status:apply']) expect(await pane.find({ key: k })).toBeUndefined()
  await typeId(pane, 'F92')
  expect(await pane.find({ key: 'status:close' })).toBeDefined()
  expect(await pane.find({ key: 'status:close-system-test' })).toBeUndefined()
  expect(await pane.find({ key: 'status:close-not-possible' })).toBeUndefined()
  await pane.press({ key: 'status:fail' })
  await pane.press({ key: 'status:apply' })
  expect(w.runs).toEqual([sh('tested', 'F92', 'fail')])
  await pane.unmount()
})
```

  (the `form` value's `id` is what was typed - `f91` in the first test; if the harness normalises it, compare `target` only.)

  tests/assign.test.tsx - read the existing test that picks the `kind:tester` radio and asserts the `assign-tester` argv, copy it, and change: the board row to `- [%] F3 — cart drawer [owner: @vidul] (testing: unit run)`; the radio pressed to `kind:live`; the expected run to that file's `sh('live', 'F3', '@asha')` spelling; and add `expect((await pane.find({ key: 'kind:live' }))?.props.hotkey).toBe('l')` once the radios are armed as that test arms them. Name it `F207 assign: the live tester radio runs ticket-meta live and moves the ticket to live testing`.

  tests/pane.test.tsx - read the existing test that asserts the `tester:` chip text on a ticket row, copy it with the row `- [^] F8 — in live test [live-tester: @asha]`, and assert the chips line contains `live-tester:@asha` and that the group header `head:^` reads `LIVE TESTING  1` (collapsed: with the closed glyph, as the other headers in that test read). Name it `F207 pane: a Live testing group and the live-tester chip`.

- [ ] Step 2: run them, confirm they fail. Scratch plugin copy with `tests/status.test.tsx`, `tests/assign.test.tsx`, `tests/pane.test.tsx`, `tests/fixtures.ts` (plus any helper those three import, e.g. `tests/agentworld.ts`):
  `C:/Users/Ikran/.local/bin/claude.exe plugin test <scratch>/ops-board`
  Expected: the two `F207 Close` tests fail at `expect(await pane.find({ key: 'status:close' })).toBeDefined()`; the assign test fails (no `kind:live`); the pane test fails on the chip (the group header already draws after Task 6). Known unrelated failures in pane.test.tsx: A161 x3, F111 40-col ASCII, `/ops runs`.

- [ ] Step 3: minimal implementation.

  pane.tsx:
  - :187 add `t.liveTester` to the `groupCount` array after `t.tester`
  - after the `if (t.tester) groupsOf.push(chip('tester', t.tester))` line: `if (t.liveTester) groupsOf.push(chip('live-tester', t.liveTester))`

  status.tsx:
  - imports: `import type { CloseChoice, StatusDraft, Ticket } from '../types'` and `import { closeArgs, closeChoices, closeLabel, CLOSE_KEYS } from './lib/ticketsmodel'`
  - below `eligible`: `const isClose = (x: StatusDraft['target']): x is CloseChoice => x === 'close' || x === 'close-system-test' || x === 'close-not-possible' || x === 'fail'`
  - `applyStatus`, directly after `const t = await resolveTicket($, d.id)`:
    ```tsx
    // F207: Close - a [%] / [^] ticket's test result, one ticket-meta tested argv, the same snapshot guard
    if (isClose(d.target)) {
      if (!t || !d.expectedRow || !closeChoices(t).includes(d.target)) { await finish($, d, 'Choose a ticket in testing or live testing and a result.'); return false }
      if (d.expectedRow !== snapshot(t)) { await finish($, d, 'Board changed; reopen status and reselect the change.'); return false }
      try {
        const r = await runCall($, 'meta-tested', closeArgs(t.id, d.target))
        if (r.code !== 0) {
          await finish($, d, (r.err.trim() || r.out.trim() || `exit ${r.code}`) + '\nCheck the board before retrying; reopen to capture a new snapshot.'); return false
        }
        await update($, flightA, () => null)
        say($, r.out.trim() || `${t.id}: ${closeLabel(t, d.target)}`, { timeoutMs: 8000 })
        await update($, statusA, x => x?.generation === d.generation ? null : x)
        return true
      } catch (err) { await finish($, d, `${String(err)}\nCheck the board before retrying.`); return false }
    }
    ```
  - `renderStatus`: the `armed` key list gains `'status:close', 'status:close-system-test', 'status:close-not-possible', 'status:fail'`; then, in the status-mode return:
    - after the `eligible(t)` button row add:
      ```tsx
      {d.mode === 'status' && t && !d.busy && closeChoices(t).length > 0 && <Box flexDirection="column">
        {closeChoices(t).map(c => <Button key={'status:' + c} plain hotkey={armed ? CLOSE_KEYS[c] : undefined} onPress={() => set(x => ({ ...x, target: c, result: null }))}>{`${d.target === c ? '(*)' : '( )'} ${closeLabel(t, c)}`}</Button>)}
      </Box>}
      ```
    - the "Use the existing worker, verification, decision or reopen workflow for this state." line shows only when `!eligible(t) && closeChoices(t).length === 0`
    - the reason input and the `${...} -> ${d.target}. ...` line show only when `d.target && !isClose(d.target)` (keep their existing extra conditions); add for a close target: `{t && isClose(d.target) && <Text wrap="wrap">{`${STATE_NAME[t.box]} -> ${d.target === 'fail' ? 'in progress' : 'done'}. Runs ticket-meta tested ${closeArgs(t.id, d.target).join(' ')}`}</Text>}`
    - the Apply button condition becomes `d.mode === 'status' && d.target && (isClose(d.target) ? !!t && closeChoices(t).includes(d.target) : eligible(t) && (d.target === 'pending' || Input))`
  - `fresh()` is unchanged: a retyped ticket ID resets the target, so a `[%]` choice can never be applied to another ticket.

  assign.tsx:
  - :62 title: add `: d.kind === 'live' ? ' for live testing'` before the session case
  - :117 `startHandle`: `kind === 'owner' ? t.owner : kind === 'decide' ? t.decide : kind === 'live' ? t.liveTester ?? null : t.tester`
  - `confirm` (:344): `const call: Call = d.kind === 'decide' ? 'meta-decide' : d.kind === 'tester' ? 'meta-assign-tester' : d.kind === 'live' ? 'meta-live' : 'meta-assign'`; in the `refreshBoardTicket` patch add the case `d.kind === 'live' ? { ...tk, box: '^', liveTester: h }` before the decide case; `role` gains `d.kind === 'live' ? `live tester ${d.handle}``; `head` gains, before the tester case, `d.kind === 'live' ? `✓ ${t.id} now live testing, ${role}: ${t.title}``
  - :549 armed list gains `'kind:live'`; :554 `radioKey`: `kind === 'live' ? 'kind:live'` before the tester fallback; :555 `radioHotkey`: `kind === 'live' ? 'l'`
  - :589 `verb`: `d.kind === 'live' ? 'live'`
  - :602 `warn`: also `d.kind !== 'live'`
  - :615 radios: add `{radio('live', 'live tester')}` after `radio('tester', 'tester')`
  - change line (:635): a `live` case before the `tester` one:
    ```tsx
    : d.kind === 'live'
    ? <Box key="change" flexDirection="row" flexWrap="wrap">
        <Text dimColor>Change  </Text>
        <Text color={paint(from)}>{'● ' + STATE_NAME[from]}</Text>
        <Text>{' -> '}</Text>
        <Text color={paint('^')}>{'● ' + STATE_NAME['^']}</Text>
        <Text>{`, live tester ${d.handle ?? '(pick someone)'} (from testing only; keeps owner & tester)`}</Text>
      </Box>
    ```

- [ ] Step 4: run it, confirm it passes. Same command as Step 2: the four F207 tests pass; no failure outside the known five.

- [ ] Step 5: commit. `git -C W add plugin/mods/ops-board/hooks plugin/mods/ops-board/tests && git -C W commit -m "F207: ops pane - Close for testing tickets, live tester assign, the chip"`

### Task 8: ops board TUI - counts, chip, tag, the live tester assign kind

SATISFIES: R12 (TUI), R13 (TUI assign)

**Files:**
- Modify: `plugin/mods/ops-board/ops/draw.ts:204-222,478,490-494,934-939,1263-1265`
- Modify: `plugin/mods/ops-board/ops/state.ts:97,332,343,360,366-371,377,426-430,466-469`
- Test: `plugin/mods/ops-board/ops/tests/state.test.mts`, `plugin/mods/ops-board/ops/tests/draw.test.mts`, `plugin/mods/ops-board/ops/tests/mod-tickets-assign.test.mts`

**Interfaces:**
- Consumes: everything Task 6 produces; `Call` `'meta-live'`.
- Produces: TUI assign-dialog kind line `  ( ) implementation   ( ) decision   ( ) tester   ( ) live   a / d / t / l` (column cuts 23, 38, 51); key `l` in the dialog; pointer action `{ kind: 'dialog-kind', value: 'live' }`.

- [ ] Step 1: write the failing tests.

  ops/tests/state.test.mts - (i) change the three existing expected kind lines (:67, :109, :116) by inserting `   ( ) live` before `   a / d / t` and appending ` / l`:
  - `'  (•) implementation   ( ) decision   ( ) tester   ( ) live   a / d / t / l'`
  - `'  ( ) implementation   (•) decision   ( ) tester   ( ) live   a / d / t / l'`
  - `'  ( ) implementation   ( ) decision   (•) tester   ( ) live   a / d / t / l'`

  (ii) add, next to the tester dialog test (it uses that file's `initial`, `reduce`, `key`, `onBoard`, `dialogLines`; build the state the way the neighbouring test builds `s0`, with this board and a team of `@asha`, `@vidul`):

```ts
test('F207 l picks the live tester in the assign dialog; Enter runs meta-live', () => {
  const board = parseBoard('- [%] F7 — Built thing [owner: @vidul] (testing: unit run)\n', 'T', 0, 0)
  let s = onBoard(s0, board)
  s = { ...s, selected: 'F7', open: ['%'] }
  s = reduce(s, key('a')).state
  s = reduce(s, key('l')).state
  assert.equal(s.dialog?.kind, 'live')
  const lines = dialogLines(s)
  assert.equal(lines[0], 'Assign F7 for live testing')
  assert.equal(lines[2], '  ( ) implementation   ( ) decision   ( ) tester   (•) live   a / d / t / l')
  assert.ok(lines.includes(`  Change  [%] testing → [^] live testing, live tester ${s.dialog?.handle}`))
  assert.ok(lines.includes(`  Runs    ticket-meta live F7 ${s.dialog?.handle}`))
  const step = reduce(s, key('return'))
  const run = step.effects[0] as { kind: string; call: string; args: string[] }
  assert.deepEqual([run.kind, run.call, run.args], ['run', 'meta-live', ['F7', s.dialog!.handle!]])
})
```

  (import `parseBoard` from `'../../hooks/lib/board'` if that file does not already.)

  ops/tests/draw.test.mts - add (it uses that file's frame helper; build the state as the neighbouring count-line test does, with this board, and read the count line the way that test reads it):

```ts
test('F207 the count line names live only when there is one; a [^] row carries its live tester', () => {
  const board = parseBoard('- [%] F7 — Built thing\n- [^] F8 — In live test [owner: @sher] [live-tester: @asha]\n- [ ] F9 — Later\n', 'T', 0, 0)
  const text = frameText(board, { open: ['^'], cols: 100 })
  assert.match(text, /3 open \(1 pending · 0 in progress · 1 testing · 1 live · 0 blocked · 0 decide\)/)
  assert.match(text, /Live testing/)
  assert.match(text, /F8 .*In live test.*live @asha/)
  const plain = frameText(parseBoard('- [ ] F9 — Later\n', 'T', 0, 0), { cols: 100 })
  assert.doesNotMatch(plain, / live/)
})
```

  where `frameText(board, opts)` stands for that file's existing way of drawing the Tickets tab to text for a board (the helper the test `the count line` or its neighbour uses - reuse it; do not write a new renderer).

  ops/tests/mod-tickets-assign.test.mts - in the test at :87 add three source assertions beside the tester ones:

```ts
  assert.match(assignSrc, /radio\('live',\s*'live tester'\)/)
  assert.match(assignSrc, /'kind:live'/)
  assert.match(assignSrc, /d\.kind\s*===\s*'live'\s*\?\s*'meta-live'/)
```

  (these pass already after Task 7 - they pin the pane wiring from the TUI suite, as the tester lines do.)

- [ ] Step 2: run them, confirm they fail. From `plugin/mods/ops-board/ops`:
  `node --import ./loader.mjs --test tests/state.test.mts` -> the three edited kind-line assertions and `F207 l picks the live tester...` fail.
  `node --import ./loader.mjs --test tests/draw.test.mts` -> `F207 the count line...` fails (no `1 live`, no `live @asha`).

- [ ] Step 3: minimal implementation.

  draw.ts:
  - count line (:204-222): `head` gains `+ (n('^') ? ` · ${n('^')} live` : '')` directly after the testing part; `segs` gains, directly after the testing push: `if (n('^')) segs.push(dim(' · '), { text: `${n('^')} live`, color: paint('^') })`; comment: `Name testing, live and verified only when present to conserve columns.`
  - `GROUP_WORD` already has `'^': 'Live testing'` (Task 6)
  - `chipLine` (:478): after the tester chip, `if (t.liveTester) groups.push(chip('live-tester', t.liveTester))`
  - `tagOf` (:490): `const tagOf = (t: Ticket) => (t.box === '^' && t.liveTester ? 'live ' + t.liveTester : null) ?? (t.box === '~' || t.box === '%' ? t.session : null) ?? t.owner ?? (t.decide ? 'decide ' + t.decide : null) ?? (t.tester ? 'test ' + t.tester : null)` and its comment gains `a [^] row: its live tester.`; `tagColorOf`: add `: tag.startsWith('live ') ? 'success'` after the `test ` case
  - dialog kind segments (:934-939):
    ```ts
            { text: part.slice(0, 23), action: { kind: 'dialog-kind', value: 'owner' } },
            { text: part.slice(23, 38), action: { kind: 'dialog-kind', value: 'decide' } },
            { text: part.slice(38, 51), action: { kind: 'dialog-kind', value: 'tester' } },
            { text: part.slice(51), action: { kind: 'dialog-kind', value: 'live' } },
    ```
    (`  (•) implementation   ` is 23 cells, `( ) decision   ` 15, `( ) tester   ` 13.)
  - `TICKET_BAR` (:1263): add `['^', '^'],` after `['%', '='],`

  state.ts:
  - :97 `| { kind: 'dialog-kind'; value: 'owner' | 'decide' | 'tester' | 'live' }`
  - `startHandle` (:332): `kind === 'owner' ? t.owner : kind === 'decide' ? t.decide : kind === 'live' ? t.liveTester ?? null : t.tester`
  - `titleOf` (:343): add `: d.kind === 'live' ? ' for live testing'` before the session case
  - `dialogLines`: `const to: Box = d.kind === 'decide' ? '?' : d.kind === 'live' ? '^' : ' '`; the kind line: `` `  ${radio('owner')} implementation   ${radio('decide')} decision   ${radio('tester')} tester   ${radio('live')} live   a / d / t / l` ``; the Change block:
    ```ts
    if (tk) {
      if (d.kind === 'tester') {
        out.push(`  Change  [${from}] ${STATE_NAME[from]}, tester ${d.handle ?? '(pick someone)'}`)
      } else if (d.kind === 'live') {
        out.push(`  Change  [${from}] ${STATE_NAME[from]} → [${to}] ${STATE_NAME[to]}, live tester ${d.handle ?? '(pick someone)'}`)
      } else {
        out.push(`  Change  [${from}] ${STATE_NAME[from]} → [${to}] ${STATE_NAME[to]}, ${d.kind === 'decide' ? 'decide' : 'owner'} ${d.handle ?? '(pick someone)'}`)
      }
    }
    ```
    the in-progress warning condition becomes `tk?.box === '~' && d.kind !== 'tester' && d.kind !== 'live'`; `metaCmd`: `d.kind === 'live' ? 'live'` before the session case
  - `confirmAssign` (:426-430): `role` gains `d.kind === 'live' ? `live tester ${handle}``; `head`: `` `✓ ${id} ${d.kind === 'tester' ? 'tester assigned ' : d.kind === 'live' ? 'now live testing, ' : closed ? 'reopened as ' + state + ', ' : 'now ' + state + ', '}${role}${t ? ': ' + t.title : ''}` ``; `call`: `d.kind === 'live' ? 'meta-live'` before the `'meta-assign'` fallback
  - `dialogKey` (:469): add `case 'l': return { state: { ...s, dialog: { ...d, kind: 'live', result: null } }, effects: [] }` after the `'t'` case
  - wherever the pointer action `dialog-kind` is reduced, `value` is already passed through to `dialog.kind`; confirm it accepts `'live'` (the type widened above).

- [ ] Step 4: run it, confirm it passes. From `plugin/mods/ops-board/ops`:
  `node --import ./loader.mjs --test tests/state.test.mts tests/draw.test.mts tests/mod-tickets-assign.test.mts` -> 0 failures.
  Then the frame suites that draw the dialog or the count line, to catch a fixture this design did not list: `node --import ./loader.mjs --test tests/app.test.mts tests/tuitron-viewports.test.mts tests/b25.test.mts tests/b32.test.mts` -> 0 failures; a failure that shows the old kind line (`a / d / t` without `/ l`) is an expected fixture update - change that expected string to the new line and nothing else.

- [ ] Step 5: commit. `git -C W add plugin/mods/ops-board/ops && git -C W commit -m "F207: ops TUI - live testing counts, chip, tag, live tester assign"`

### Task 9: the skill docs

SATISFIES: R14, R15

**Files:**
- Modify: `plugin/skills/tickets-zordon/SKILL.md` (:28, :121, :138-140, :195, :354-370, :405, :535-537, :777, :780, :891, :920, :937-947, :960, :966, :975, :987)
- Modify: `plugin/skills/relay-morpheus/references/chain.md:23,27`
- Modify: `plugin/skills/audit-sherlock/references/field-guide.md:52`
- Modify: `plugin/mods/ops-board/README.md` only if it lists the ticket groups or the assign kinds (search it for `TESTING` and `tester`; add the Live testing group / the live tester kind beside them)
- Test: the grep checks in Step 4 (docs carry no test cycle - PRACTICE §4: a doc line is not behaviour)

**Interfaces:**
- Consumes: the exact command, tag, note and count-line spellings from CONSTRAINTS.
- Produces: nothing later tasks use.

- [ ] Step 1: edits in SKILL.md.
  - :28 Legend: `` Legend: `[ ]` pending · `[~]` in-progress · `[%]` testing · `[^]` live · `[v]` verified · `[!]` blocked · `[?]` decide · `[>]` deferred · `[x]` done · `[-]` cancelled ``
  - :121 area (the tag list): add a bullet in the same style as the `[tester: ..]` one: `` `[live-tester: @handle]` - who rules a ticket in live testing `[^]`; written by `ticket-meta live`, a `.skillator/team.md` member. It follows `[tester:]`. ``
  - :138-140 command examples: replace the `tested` line and add two after it:
    ```
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass    # [%] or [^] -> [x]; fail -> [~]
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh tested F12 pass --no-live system-test   # close from [%], says why no live test (or: not-possible)
    sh <skills>/tickets-zordon/scripts/ticket-meta.sh live F12 @asha     # [%] -> [^] live testing, [live-tester: @asha]
    ```
  - :195 (pick): `` `skip <ID> <owner>`, `skip <ID> verified` or `skip <ID> live` per ticket ``
  - :365-370, after the sentence ending "the `(testing: ..)` note stays as the record": add this paragraph:
    ```
    - **Two exits from testing (F207).** The dev-team tester either closes -
      `ticket-meta tested <ID> pass` - or hands the ticket to a live tester:
      `ticket-meta live <ID> @handle` → `[^]` live testing with
      `[live-tester: @handle]` (a team member; again on a `[^]` line changes the
      tester). The live tester rules with the same `tested <ID> pass|fail`
      (`[x]` / `[~]`). A close that skips live testing can say why:
      `tested <ID> pass --no-live system-test` writes
      ` (no live test: planned for system test)`, `--no-live not-possible` writes
      ` (no live test: not possible)`. `[^]` is open; `verify` and `/verify-shifu`
      never rule on it, `/sync-zordon` never moves it, `pick` skips it.
    ```
  - :405, :780, :937: every open-box list gains `` `[^]` `` after `` `[%]` `` (`` `[ ]`, `[~]`, `[%]`, `[^]`, `[v]`, `[!]` `` ...)
  - :535-537: after "Explicit IDs can be in Testing `[%]` or Verified `[v]`." add: `A ticket in live testing `[^]` is a person's check, not an agent's - it is never eligible.`
  - :777 grep: `` grep -nE '^\s*- \[[ ~%v^!?]\]' TICKETS.md ``
  - :891, :920, :960, :966 count lines: insert ` · 0 live` after `N testing` in each (e.g. `7 open (4 pending · 1 in-progress · 0 testing · 0 live · 0 verified · 1 blocked · 1 decide) · ...`)
  - :944-947: `Nine mutually` -> `Ten mutually`; the formula `open = pending + in-progress + testing + live + verified + blocked + decide` and its gloss `(testing, live, verified, blocked and decide are open, just waiting)`
  - :975 and :987: add `live` after `testing` in the two state lists (`In-progress, testing, live, verified, blocked and decide print in full` / `(in-progress, testing, live, verified, blocked, decide, deferred, pending)`)

- [ ] Step 2: chain.md :23 grep -> `` grep -nE '^\s*- \[[ ~%v^!?]\]' TICKETS.md ``; :27 add `` `[^]` (waiting on a live tester), `` after the `[%]` clause. field-guide.md :52: `` `[%]` testing, `[^]` live testing, `[v]` verified and `[x]` done all `` (keep the rest of the sentence).

- [ ] Step 3: nothing to implement.

- [ ] Step 4: check.
  - `git -C W grep -n "0 testing · 0 verified" -- plugin/skills/tickets-zordon/SKILL.md` -> no output
  - `git -C W grep -c "\[\^\]" -- plugin/skills/tickets-zordon/SKILL.md` -> at least 6
  - `git -C W grep -n "\[\[ ~%v!?\]\]" -- plugin` (the old grep class, baselines aside) -> no output outside `plugin/practice/baselines`
  - `git -C W diff --stat 986e174.. -- plugin/skills/relay-morpheus/hooks plugin/host-commands plugin/practice/baselines` -> no output (R15)

- [ ] Step 5: commit. `git -C W add plugin/skills/tickets-zordon/SKILL.md plugin/skills/relay-morpheus/references/chain.md plugin/skills/audit-sherlock/references/field-guide.md plugin/mods/ops-board/README.md && git -C W commit -m "F207: docs - the [^] live testing stage"`

## VERIFICATION

Run from `W` unless said. Read each output whole; "passes" means the stated line, not the absence of a crash.

1. `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` (about 10 min, background) -> exactly one FAIL line, the known `pick a sub-part` (B42); no line containing `F207`.
2. `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest` -> no line containing `F207`; no FAIL that the untouched file did not print (`git stash` is not needed: compare with a run from `git worktree`'s base commit `986e174` if in doubt).
3. `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest` -> `ok` (includes the sh = ps1 byte comparison); `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/pending.ps1 --selftest` -> `ok`.
4. `sh plugin/practice/scripts/check-tickets.sh --selftest` -> `ok - check-tickets.sh selftest passed`; `sh plugin/practice/scripts/archive-tickets.sh --selftest` -> its ok line.
5. `node plugin/skills/tickets-zordon/board/artifact.mjs --selftest` -> `selftest: ok`; `node plugin/skills/holo-r2d2/scripts/holo.mjs --selftest` -> its ok line, exit 0.
6. `node --test plugin/skills/tickets-zordon/board/test.mjs plugin/skills/queue-jarvis/scripts/queue.test.mjs plugin/skills/tickets-zordon/scripts/shifu.test.mjs plugin/skills/teams-uhura/scripts/team.test.mjs` -> `fail 0`.
7. TUI, from `plugin/mods/ops-board/ops`: `node --import ./loader.mjs --test tests/state.test.mts tests/draw.test.mts tests/mod-tickets-assign.test.mts tests/app.test.mts tests/tuitron-viewports.test.mts tests/b25.test.mts tests/b32.test.mts` -> `fail 0`.
8. Pane test runner. Make a scratch directory named `ops-board` outside the repo (e.g. under the session scratchpad) holding copies of `plugin/mods/ops-board/.claude-plugin`, `hooks`, `types`, `tsconfig.json`, `README.md`, `ops/` without `ops/tests`, and a `tests/` with only `fixtures.ts` (plus `agentworld.ts` if imported) and the targeted files: `board.test.ts`, `model.test.ts`, `status.test.tsx`, `assign.test.tsx`, `pane.test.tsx`, `band.test.tsx`, `reconcile.test.tsx`, `rules.test.ts`, `diagnose.test.ts`, `team.test.ts`. Then `C:/Users/Ikran/.local/bin/claude.exe plugin test <scratch>/ops-board` -> every `F207` test passes; the only failures are the known ones (A161 x3, F111 40-col ASCII, `/ops runs`).
9. A live round trip in a throwaway repo (proves the argv path the ops board uses on Windows, R6 + R7):
   ```sh
   T=$(mktemp -d) && cd "$T" && git init -q . && git config user.email t@x.com && git config user.name t && mkdir .skillator \
     && printf -- '- @asha: asha@x.com\n' > .skillator/team.md \
     && printf -- '- [%%] F1 - one (testing: unit run)\n- [%%] F2 - two (testing: unit run)\n' > TICKETS.md && git add -A && git commit -qm init
   sh W/plugin/skills/tickets-zordon/scripts/ticket-meta.sh live F1 @asha
   powershell -NoProfile -ExecutionPolicy Bypass -File W/plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 tested F2 pass --no-live system-test
   sh W/plugin/skills/tickets-zordon/scripts/ticket-meta.sh tested F1 pass
   cat TICKETS.md; sh W/plugin/skills/tickets-zordon/scripts/pending.sh --kv | grep -E '^(OPEN|TESTING|LIVE)='
   ```
   Expected, in order: `- [^] F1 - one [live-tester: @asha] (testing: unit run)`; `- [x] F2 - two (testing: unit run) (no live test: planned for system test)`; `- [x] F1 - one [live-tester: @asha] (testing: unit run)`; the board holding those two `[x]` lines; `OPEN=0`, `TESTING=0`, `LIVE=0`. (With `W` written out as the absolute worktree path.)
10. `sh plugin/practice/scripts/check-tickets.sh C:/tools/Projects/skillator2/TICKETS.md` -> `ok - ...` (the real board still passes the changed checker).
11. Scope: `git -C W diff --stat 986e174.. -- plugin/skills/relay-morpheus/hooks plugin/host-commands plugin/practice/baselines` -> empty; `git -C W diff 986e174.. -- plugin/skills/tickets-zordon/scripts/ticket-meta.sh | grep -n "cmd_verify"` -> empty.
12. After the run lands (controller, not the builder): add `` · `[^]` live `` after `` `[%]` testing `` in TICKETS.md's Legend line through tickets-zordon, then `node plugin/skills/tickets-zordon/board/refresh.mjs` if the board page snapshot is kept current.

## Self-review (PRACTICE §3, done inline)

1. Coverage - request line 1 (a live testing status; the tester changes to a live-testing team member; some close in testing, some go live): R1, R3, R4, R5 -> T1, T2, T6-T8. Line 2 (a live tester tag): R2 -> T1, T2, T6-T8. Line 3 (why no live test): R6, R13 -> T1, T2, T7. The ticket's "every board reader": R9, R10, R11, R12 -> T4, T5, T6, T8. Teams: R8 -> T3. Docs: R14 -> T9. Every R has a task.
2. Placeholders - three places name an existing test to copy rather than quote it (T7 assign and pane tests, T8 `frameText`): each states the fixture row, the element key pressed, and the exact expected argv / text, because those harnesses are ~900-line mock worlds whose helper names the builder must read anyway. T4 gives every expected kv line and the report group header, and points at the two testing rows for the row format. No TBD, no "add validation".
3. Type consistency - `liveTester`, `CloseChoice`, `closeChoices` / `closeLabel` / `closeArgs` / `CLOSE_KEYS`, `testTickets`, `'meta-live'`, `'meta-tested'`, `kind: 'live'`, section id `test`, option keys `needany` / `needwhy` / `nolive` / `dropnolive` / `droplivetester`, env `NEED_MARKS` / `NEED_WHY` / `NOLIVE_NOTE` / `DROP_NOLIVE` / `SET_LIVE_TESTER` / `DROP_LIVE_TESTER` are spelled the same in every task that uses them.
4. Ambiguity - "Close offers the two" is read as: the pane's status dialog shows the two reasons as two of four choices on a `[%]` ticket (Ruling); "Mine to test includes [^]" is read as a new section, since none exists (Ruling); `live` from `[v]` is refused (Ruling, Parked P1).
5. Scope - one coherent change (a mark, a tag, a note, their readers). Nine tasks for one agent in order; tasks 1-5 are the file-format contract and stand without the ops board, tasks 6-8 are the ops board, task 9 the docs.
