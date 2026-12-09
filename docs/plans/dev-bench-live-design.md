# Design — dev testing, bench testing, live testing

Spec: `specs/dev-bench-live/spec.md`. Plan: `docs/plans/dev-bench-live.md`. The same status-flow page, with these three stages: [dev-bench-live-flow.html](dev-bench-live-flow.html).

The drawing in `docs/status-flow.json` and `docs/status-flow-editor.html` changes in the same task as ticket-meta. Until that task, those two files still show testing and live testing only, because `flow.test.mjs` requires the drawing and the allowed moves to be the same set.

## The three stages

| Stage | Mark | Who | What the test is |
|---|---|---|---|
| Dev testing | `[%]` | Developers | The stage that is called testing today. The mark does not change. |
| Bench testing | `[b]` | `[bench-tester: @handle]`, a team member with `role: bench-tester` | A rig test, a bench test, or any other hardware test. |
| Live testing | `[^]` | `[live-tester: @handle]`, a team member with `role: live-tester` | A live flight, or the real hardware running live. |

```
verify pass / owner
  [c] coded -----------------> [%] dev testing
                                 |  bench @handle
                                 +-----------------> [b] bench testing
                                 |                     |  live @handle
                                 |                     +-----------------> [^] live testing
                                 |                     |                     |  tested pass / done
                                 |                     |                     +-----------------> [x]
                                 |                     |  tested pass --no-live
                                 |                     +-----------------> [x]
                                 |  tested pass --no-live
                                 +-----------------> [x]
```

`tested fail` from `[%]`, `[b]` or `[^]` returns the ticket to `[~]` in progress.

A ticket that never needs hardware closes from dev testing. A ticket that finishes on the rig or the bench closes from bench testing. Both closes use the reasons that exist today: `--no-live system-test` writes ` (no live test: planned for system test)`, and `--no-live not-possible` writes ` (no live test: not possible)`. A live pass needs no reason.

`live` does not start from `[%]`. The path to a live flight or live hardware goes through bench testing. A ticket that should skip bench closes from dev testing instead.

## Commands

`ticket-meta bench <ID> @handle`

- From `[%]`: box becomes `[b]`, tag `[bench-tester: @handle]`.
- From `[b]`: the tag changes. The same handle is no change.
- Any other box is refused. The refusal names the allowed boxes: `[%] dev testing, [b] bench testing`.
- The handle is a `.skillator/team.md` member with an indented `role: bench-tester`. Several roles stay comma-separated. No team file, or a handle without that role, is refused and nothing is written.
- A `(no live test: ..)` note is dropped. The ticket is going to bench, so it is not a no-live close.

`ticket-meta live <ID> @handle`

- From `[b]`: box becomes `[^]`, tag `[live-tester: @handle]`, `[bench-tester:]` stays.
- From `[^]`: the live tester changes.
- From `[%]`: refused. The refusal names `[b] bench testing, [^] live testing`.
- The role check for `live-tester` is unchanged.

Close:

- `tested <ID> pass --no-live system-test|not-possible` and `done <ID> --no-live system-test|not-possible` from `[%]` or `[b]`.
- From `[%]`, the close drops a leftover `[bench-tester:]` and `[live-tester:]`.
- From `[b]`, the close keeps `[bench-tester:]` and drops `[live-tester:]`.
- `tested <ID> pass` and `done <ID>` with no flag close only from `[^]`.
- `tested <ID> fail` from `[%]`, `[b]` or `[^]` goes to `[~]`. The fail keeps the tester tag of the stage it left.

`pick` prints `skip <ID> bench` for `[b]` and `skip <ID> live` for `[^]`.

verify-shifu is unchanged: it rules on `[c]`, pass and owner land in `[%]`, and it does not rule on `[b]` or `[^]`.

## The drawing

Node `testing` keeps id `testing`, box `[%]`, x `982`, y `710`. Its name becomes `dev testing`.

Add this node. `flow.test.mjs` compares nodes including x and y, so both files use these numbers:

```json
{"id":"bench","kind":"status","box":"[b]","name":"bench testing","x":520,"y":600}
```

Delete the edge `testing → live`. Add these edges, `exists: true` on each:

```json
{"from":"testing","to":"bench","label":"bench @tester","who":"dev","by":"ticket-meta bench / Ops board Assign","exists":true}
{"from":"bench","to":"live","label":"live @tester","who":"dev","by":"ticket-meta live / Ops board Assign","exists":true}
{"from":"bench","to":"done","label":"tested pass --no-live reason","who":"dev","by":"ticket-meta tested pass --no-live / Ops Close","exists":true}
{"from":"bench","to":"progress","label":"tested fail","who":"dev","by":"ticket-meta tested fail","exists":true}
```

`testing → done` and `testing → progress` stay. `live → done` and `live → progress` stay. The node count goes from 12 to 13.

## What each surface shows

The canonical count line, zeros included, gains `dev` in place of `testing` and gains `bench` before `live`:

```
N open (N pending · N in-progress · N coded · N dev · N bench · N live · N blocked · N decide) · N deferred · N closed (N done · N cancelled) · N total
```

Open is pending + in-progress + coded + dev + bench + live + blocked + decide.

On the ops board count line, `dev` always prints, and `bench` prints only when its count is above zero, as `live` already does.

Dev testing stays cyan `#00afd7`. Live testing stays blue `#5f87ff`. Bench testing is `#5fd7af` (xterm-256 colour 79), a new `teal` entry on `STATE_COLOR` and `PAINT`.

`STATE_NAME['%']` is `dev testing`. `STATE_NAME['b']` is `bench testing`. `GROUPS` titles are `DEV TESTING` and `BENCH TESTING`, uppercase like `LIVE TESTING`. The order is in progress, coded, dev testing, bench testing, live testing, then the rest. `STATUS_VIEW` uses the same order with the titles `Dev testing` and `Bench testing`.

The ticket-line parser in `board.ts` is the character class `[ ~c%v^!?>x-]`, in both `printedBox` and `TICKET`. Add `b` beside `c`: `[ ~cb%v^!?>x-]`. The comment above `TICKET` uses `- [b]` to mean any box. That comment is not the bench mark. `pending.sh` groups with `G = "~c%^!? "`; the bench mark goes between `%` and `^`, and `LB["%"]` becomes `dev testing`, `LB["b"]` becomes `bench testing`. `holo.mjs` parses the same line shape and needs `b` in its class.

Mine to test holds the caller's `[%]` rows (tester), `[b]` rows (bench tester) and `[^]` rows (live tester).

The ticket chip shows `bench-tester` beside `live-tester`.

Testers grid columns, beside the ones that exist:

| Column | Key | A ticket is in it when |
|---|---|---|
| Bench | `bench` | Box is `[b]`. Counted under `[bench-tester:]`. |
| Bench pass | `benchpass` | Box is `[x]`, `[bench-tester:]` is that tester, the line contains `(no live test:`, and there is no `[live-tester:]`. |
| Bench fail | `benchfail` | `[bench-tester:]` is that tester, the box is not `[b]`, `[x]` or `[-]`, and there is no `[live-tester:]`. |

`testerOf` for `[b]` is the bench tester, then the tester. For `[x]` and `[-]` it is the live tester, then the bench tester, then the tester. A live close still counts under the live tester.

The Teams post for the bench move names the bench tester, the way the live move names the live tester.

## Flow table rows

In `FLOW_TABLE` in both `ticket-meta.sh` and `ticket-meta.ps1`, replace `live|%|^` with these rows:

```
bench|%|b
bench|b|b
live|b|^
```

`live|^|^` stays. Add:

```
tested pass --no-live|b|x
tested fail|b|~
done --no-live|b|x
assign|b|b
```

That is 48 rows to 54. The last row stays `hand cancel| |`. `box_name` returns `dev testing` for `%` and `bench testing` for `b`. The tag order list inserts `bench-tester` between `tester` and `live-tester`.

A selftest that still expects `[%] testing` expects `[%] dev testing`. A selftest that still expects `live is allowed from: [%] testing, [^] live testing` expects `live is allowed from: [b] bench testing, [^] live testing`.
