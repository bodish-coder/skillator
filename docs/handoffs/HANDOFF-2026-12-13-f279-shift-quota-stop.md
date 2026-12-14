# Handoff — F279 shift-cortana mid-build, weekly-quota stop (2026-12-13, updated 2026-12-14)

> **FINAL 2026-12-14: F279 is complete and coded `[c]`** - T10+T12 committed `591bbcf` (held verify PASS). All 12 tasks + SKILL.md landed: 91f1106, 583e1f0, 12c4726, 591bbcf. NOT pushed / not released yet (needs owner OK: skillator minor + ops-board minor bump). Owner live checks still owed (real shift on/off, hand over button, a real profile launch). Open owner question: change '90%' to 97% in grayskull arming.md and build-jarvis SKILL.md:145. README.md shift-cortana bullet uncommitted (file had owner edits).
>
> **Update 2026-12-14:** the owner pressed Continue (ops-board button = the owner). T1-T6 were held-verified over 3 rounds, all findings fixed test-first, and **committed as `91f1106`** (not pushed). Usage 7d=98%. Next: T11, T7, T8, T9, T10, T12, then SKILL.md, whole-diff review, coded, release. The T1/T4/T5/T6 rows below are superseded by this note.
>
> **Later, 7d=99%:** T11 (relay-morpheus `chain assign/unassign/drive`, `next --assignable`; files relay-morpheus.sh/.ps1, tests/assign.test.mjs 12/12) and T7 (orchestrator: shift-cortana/scripts/orchestrate.mjs + test 15/15, `orchestrate`/`tick` in shift.mjs, Stop-branch tick in plugin/hooks/peers-hook.sh + peers-hook.test.mjs) are BUILT, UNCOMMITTED, NOT YET HELD-VERIFIED. shift-cortana 105/105, peers 84/84. Known pre-existing: relay sh selftest stops at `F44: init --owner` (hardcoded run-0008), ps1 selftest stalls in F80Selftest - both also on HEAD. Builder flagged a possible T5 bug: shift.mjs realDeps.relay passes sh-style args to relay-morpheus.ps1 on Windows. Next: held verify of T11+T7 (deep), fix, commit; then T8, T9, T10, T12, SKILL.md.
>
> **Then:** T11+T7 held-verified, fixed (incl. the confirmed T5 Windows relay bug) and **committed `583e1f0`** (not pushed). T8 (e2e 9/9) + T9 (SKILL.md, docs 6/6) **committed `12c4726`**. Left: T10 (Peers pane one-click hand over), T12 (ops-board shift state + Shift off), whole-diff review, coded, release.

## 1. TL;DR (read this first)

- **Why this exists:** the Claude 7-day usage reached **97%** (`usage-watch.ps1 -Mode level` → `5h=36 7d=97`). The repo rule (`.skillator/grayskull.md`) is: at 97%, stop all agents and hand off. The F279 build agent was stopped mid-run.
- **Shipped and pushed:**
  - skillator **4.52.0** and ops-board **0.37.0** (`d0ae57b`): F277, F278, F280 (code), B60.
  - skillator **4.52.1** (`074c9e6`): B61.
  - origin/main is at `074c9e6`.
- **Committed, not pushed:** 2 board-only commits, `c8bc559` (the F280 tag backfill finishing) and `249e425` (B61 coded). They change only TICKETS.md, so they need no version bump. This handoff file is untracked.
- **Open:** F279 (shift-cortana, profile handover). T2 and T3 are done. T1, T4, T5 and T6 are partly or fully written by a **stopped, unreviewed** agent. T7–T12 are not started. Nothing of F279 is committed.
- **Next action:** in a new session or profile, review the stopped agent's F279 diff, then resume the build (see §7).

## 2. Mission & scope

The owner wants skillator sessions across CLIs (Claude, Codex, Antigravity, …) to talk on the peers channel (peers-uhura). They should stay on it, and hand work to another **profile** before a weekly limit bites (F279: at 96%, start a session under the next profile, connect via peers and hand over; with several sessions, one orchestrates). Smaller asks done this session:
- F277: a Peers tab and panel.
- F280: a missing-tag notice plus a backfill.
- B60: Start Run failed with "no command named /gauntlet-run".
- B61: renumbered `(was ID)` rows, reported from the AewaQ repo.

The owner ruled "all tickets start parallely" for this batch, which overrides the one-agent-at-a-time memory **for these tickets only**.

## 3. Current state

| Item | Status | Evidence |
|---|---|---|
| F277 Peers tab, Dashboard PEERS panel, Force resume moved into the quick row | DONE (verified, released) | `ff821cf`; board `[c]` |
| F278 peers keepalive, `inbox --if-due 60`, re-join after compact, hold display | DONE (verified, released) | `decf935`; held verify (Fable) passed twice; peers 68/68 at commit; board `[c]` |
| F280 missing-tag notice and `backfill-tags.mjs` | DONE (verified, released) | `3697eec`; board `[c]` |
| F280 backfill applied to the board | DONE | `fdf0942`, `0a10e59`, `c8bc559`. A dry run afterwards shows only rows with no evidence left (app 17, owner 4, tester 17); these need the owner. |
| B60 Start Run runs `skillator:<runner>` | DONE (verified, released) | `d7a2c98`; board `[c]` |
| B61 ticket-meta matches `<ID> (was <old>) -` | DONE (verified, released 4.52.1) | `0de57fd`; sh selftest ok; reproduced before the fix in a scratch repo; board `[c]` |
| F279 design | DONE (owner-approved) | `docs/sessions/session-2026-12-13-f279-shift-handover.md` (untracked). Its "## Owner answers" section overrides the body. |
| F279 T2 sequence and T3 arm/quota | IN-PROGRESS (built, green, uncommitted) | `plugin/skills/shift-cortana/scripts/{sequence,arm,quota}.mjs`; tests re-run now: 9/9, 10/10, 10/10 |
| F279 T1 profile_dir in the peers live record | IN-PROGRESS (stopped agent, **unreviewed**) | `git diff plugin/skills/peers-uhura/scripts/peers.mjs` (+21) and `peers.test.mjs` (+30); `plugin/mods/ops-board/ops/tests/peers.test.mts` (+3). peers.test.mjs is 71/71 now. |
| F279 T4 launcher | IN-PROGRESS (stopped agent, **unreviewed**) | `scripts/launch.mjs` and test, `fixtures/fake-session.mjs`; 15/15 |
| F279 T5 handover state machine | IN-PROGRESS (stopped agent, **unreviewed**) | `scripts/shift.mjs` and test; 27/27 |
| F279 T6 watch-cortana trigger (SHIFT NOW at 96% when armed) | IN-PROGRESS (stopped agent, **unreviewed**) | `usage-watch.sh` (+41) and `.ps1` (+42); `watch-cortana/tests/shift-trigger.test.mjs` 13/13. Its sh/ps1 selftests have **not** been run. |
| F279 T11, T7, T8, T9, T10 (one-click hand over in the Peers pane), T12 (ops-board shift state and Shift off button) | NOT STARTED | — |
| shift-cortana `SKILL.md` | NOT STARTED | `plugin/skills/shift-cortana/` holds only `scripts/` |

All test counts above were run while writing this handoff. They passed, but "green" is **not** a review: the stopped agent's report never came back, and it was cut off mid-edit (its last note was about fixing a `String.replace` `$'` pattern).

## 4. Decisions & rationale (do not re-litigate)

- **F279 owner answers.** These are recorded in the design file:
  - Q1: a window.
  - Q2: auto.
  - Q3: main.
  - Q4: yes, runs too.
  - Q5: plain but visible, with a toast and band line, a handoff log, 7-day expiry, and a **Shift off** button.
  - Q6: statement.
  - Q7: move on.

  The build order is **T1–T6, T11, T7, T8, T9, T10, T12**.
- **Arming:** a file at `<git common dir>/skillator/shift-cortana/on` that is under 7 days old by mtime, unless `SKILLATOR_SHIFT=off`. The shift fires at 96% (`CLAUDE_USAGE_SHIFT_PCT`), once per session, before the 97% stop. The stop is unchanged for an unarmed repo.
- **F278 rulings:**
  - A new code under the same host pid *un-keeps* the old code but does not end it (leases are kept).
  - `inbox` prints first and writes after, on a best-effort basis, so sandboxes can still read.
  - The keepalive is spawned outside the bus lock.
- **B61:** ticket-meta allows **one** optional `(was <ID>)`, which matches the ops board's `board.ts:117`. It does not allow arbitrary parenthesised notes, as the AewaQ report proposed; the narrower rule keeps the two parsers in agreement.
- **B61 issue:** no GitHub issue was filed. The fix shipped in 4.52.1, so AewaQ's A1715 can close as "fixed upstream in 4.52.1".
- **B60:** the shared `startRunCmd` (`hooks/lib/runlines.ts`) stays bare (`/gauntlet-run`), because the ops app shows it as paste text. Only the pane's `startRunGo` prefixes `skillator:`.
- **Releases:** minor for features (4.52.0) and patch for fixes (4.52.1). Five manifests are bumped together; `check-muse-manifest.sh` must print `ok`.

## 5. Constraints, gotchas & "do not re-fix" traps

- **Quota:** the 7-day window is at 97%. Do no work on this profile until the window resets. Resume under another profile or after the reset. claude-mem saving is paused for the same reason.
- **Memory:** this machine has about 2 GB free. Run test files one at a time. The first backfill was killed for low memory.
- **Board lock:** `TICKETS.md.lock` holds `<pid> sh <uname>`, and ticket-meta never breaks it (it waits 30 s, then refuses). A process that is killed mid-write leaves a stale lock. Check that the pid is gone (`ps -W`) before you remove it. This happened twice this session.
- **ticket-meta selftest:** the sh run takes about 40 min, so run it in the background. It works inside `mktemp` repos, so it is safe for the live board.
- **ops-board tests:**
  - pane: `claude plugin test` has no filter. Baseline failures are F237 and F243 (671 pass / 2 fail).
  - ops: run `node --import ./loader.mjs --test tests/<f>.test.mts` from `plugin/mods/ops-board/ops/`. Baseline is 18 failures; one live pty test is flaky.
- **Push:** push as `bodish-coder`:
  1. `gh auth switch -u bodish-coder && gh auth setup-git`
  2. `git push`
  3. `gh auth switch -u IkranActual`

  Bump the version first if the push includes code.
- **Agent rules:** never start a real session or CLI under a real profile in F279 tests; use the `fixtures/fake-session.mjs` fakes only. Never publish to claude.ai Artifacts, because pages stay local.
- **Unrelated dirty files:** leave them alone; they come from other sessions:
  - `README.md`
  - `docs/plans/mock-workflows-runs-collapse.html`
  - `plugin/skills/teams-uhura/*`
  - `README-TEAMS.md`
  - `.skillator/*` scratch files
  - `plugin/mods/ops-board/node_modules/`

## 6. Key files & where to look

- **Design:** `docs/sessions/session-2026-12-13-f279-shift-handover.md`. Holo pages, regenerated with holo-r2d2:
  - `.skillator/holo/session-2026-12-13-f279-shift-handover.html`
  - `.skillator/holo/F279-shift.wizard.html`
- **F279 code:**
  - `plugin/skills/shift-cortana/scripts/`
  - `plugin/skills/peers-uhura/scripts/peers.mjs` (T1)
  - `plugin/skills/watch-cortana/hooks/usage-watch.{sh,ps1}` and `tests/shift-trigger.test.mjs` (T6)
- **Peers:**
  - `plugin/skills/peers-uhura/scripts/peers.mjs`: supersede is at about line 651, ensureKeepalive at about 615, inbox at about 868.
  - `keepalive.{sh,ps1}`
- **Board tools:**
  - `plugin/skills/tickets-zordon/scripts/ticket-meta.{sh,ps1}`: row matchers at sh 581/1381 and ps1 525/1423.
  - `backfill-tags.mjs`
  - `plugin/practice/scripts/{next-id,check-tickets}.sh`

## 7. How to resume (first 5 minutes)

1. Run `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/usage-watch.ps1 -Mode level`. Continue only if 7d is well under 90%, or you're on another profile.
2. Run `git status --short` and `git log --oneline origin/main..HEAD`. You should see the two board commits, which are safe to push without a bump.
3. **Review the stopped agent's F279 work** with a fresh reviewer on the build or deep tier, against the design's T1, T4, T5 and T6 blocks:
   - `git diff -- plugin/skills/peers-uhura plugin/skills/watch-cortana plugin/mods/ops-board/ops/tests/peers.test.mts`
   - plus the untracked `plugin/skills/shift-cortana/scripts/{launch,shift}.mjs` and `plugin/skills/watch-cortana/tests/shift-trigger.test.mjs`

   Check that `shift.mjs` is complete, given the cut-off `$'` replace fix. Run the `usage-watch.sh selftest` and its ps1 equivalent. T5 and T6 are critical (auth and concurrency), so they need a **held deep verify**.
4. Commit T1–T6 as one F279 partial commit, then run `ticket-meta progress F279 "T1-T6 landed - T11,T7-T10,T12 left"`.
5. Continue the build in the order T11, T7, T8, T9, T10, T12. Then write the shift-cortana `SKILL.md`, review the whole diff, mark F279 coded, and release (minor bump for skillator and ops-board).

## 8. Open questions & risks

- **F279 completeness:** UNKNOWN whether T4, T5 and T6 are complete against their task blocks. The tests pass, but the agent was stopped before it reported back.
- **Rows still missing tags:** 17 app, 4 owner and 17 tester rows have no evidence, so backfill-tags won't guess them. The owner must fill them (the Tickets tab notice lists them).
- **Live checks still owed by the owner:**
  - F276 and F277 on the board.
  - F278 for Codex idle, after `/compact`, the watchdog hold, and a sandboxed CLI.
  - B60, using Start Run from the Workflows tab after `/skillator-update` to 4.52.1.
- **AewaQ (@megha, RUN-0062):** needs `/skillator-update` to 4.52.1 before rows A1716–A1722 can be edited.

## 9. Provenance

Written 2026-12-13 by the Claude Code session that built F277, F278, F280, B60 and B61. HEAD is `249e425`, and origin/main is `074c9e6`. These test counts were re-run while writing:
- shift-cortana: sequence 9, arm 10, quota 10, launch 15, shift 27
- shift-trigger: 13
- peers: 71

All of them passed with 0 failures. Nothing else in §3 was re-run now: those rows cite the evidence from their commits.
