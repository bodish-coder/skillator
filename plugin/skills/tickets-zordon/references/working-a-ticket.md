## Working a ticket

- Starting → `ticket-meta start <ID>`: `[~]`, an unowned ticket claimed to you (F106), your session tag stamped (F109; a subagent prefixes `SKILLATOR_MODE=agent`), see **Who touched it**.
   - Start records the identified session as `[working: CODE]`. The current worker can run `ticket-meta handoff <ID> <session-code>`. To take over explicitly, run `ticket-meta takeover <ID> --from <current-session-code>`. The commands check the previous worker under the board lock and keep it in the ticket history.
   - **Claim first (F238).** `ticket-meta start <ID>` is the **first step** of any session that takes a ticket for work - before reading code. On a `[~]` row it is the claim: no `[working:]` → this session's; this session's → no change; another session's → refused, naming its state (`active`, `stale`, `ended`, `unknown` - its `.skillator/sessions/<code>.live` heartbeat, as the ops board reads it) and `ticket-meta takeover <ID> --from <code>`. Stale, ended or unknown: take it over (the note says so). Active: ask that session or the user first - unless your dispatcher handed you the ticket, then take it over. `ticket-meta holder <ID>` prints `<code> <state>` (`- none`). relay-morpheus's `board <ID> ~` flip runs the same claim.
   - **Progress (F238).** `ticket-meta progress <ID> <last commit or stage - what is left>` writes one `[progress: ..]` tag on the `[~]` row (replaced each time; no `[` `]`; only its holder), after each commit or stage - so a session that takes the ticket over resumes, not restarts. The ops board draws `working: <code> (<state>[, take over])` and `partial: <progress>`.
   - **Ruling (F238): leaving In progress keeps `[working:]`** (and `[progress:]`) on the line as the last worker (A143's rule for the session tag) - the board draws it `last: <code>`, never as a live holder.
- Landed (reviewed, committed) → `ticket-meta coded <ID>`: `[~]` → `[c]` coded,
  waiting on verify-shifu (F216). Every landing goes here - a gauntlet, a chain
  stage, `/pending-sentinel`, build-jarvis - never straight to `[x]`. Coded is
  **open**.
- Verification → `ticket-meta verify <ID> pass|fail|owner <evidence>` rules on
  `[c]`: PASS → Testing `[%]`, FAIL → back to `[~]` to fix (and `coded`
  again once it lands), OWNER → Testing `[%]` for the owner's check. There is no
  verified box (F218): the verdict is the tag `[verified: PASS|FAIL|OWNER <YYYY-MM-DD>]`
  plus the note ` (verified PASS|FAIL|OWNER <YYYY-MM-DD>: <evidence>)`, each
  replacing the earlier one. A `[%]` row that already carries a `[verified:]` tag
  may be re-verified; an untagged `[%]` row is not. A legacy `[v]` row reads as
  `[%]`; `ticket-meta migrate-verified` moves every one to `[%]` with its tag.
- Every move is a row of `ticket-meta flow` (`key<TAB>[from]<TAB>[to]`), and the
  commands enforce those same rows. An undrawn move is refused, the board
  untouched, naming the boxes it is allowed from:
  `F12 is [~] in progress - done is allowed from: [^] live testing, [x] done`.
  `docs/status-flow.json` is the drawing; `flow.test.mjs` holds it equal to
  `ticket-meta flow`.
- Closed (the test ran and passed) → `[x]`,
  via `ticket-meta done <ID> [evidence]`: the box `[x]`, the `tag` a close owes,
  and, when evidence is given, ` **Done <YYYY-MM-DD>: <evidence>**` before the
  session tag (it replaces an earlier Done note). The evidence is one line with
  **no parentheses and no `*`** — ticket-meta refuses them — so write a commit,
  a test result or a quote without them: `RUN-0017 stage 110, bd408c6`, not
  `(RUN-0017, bd408c6)`; `sweep PASS 8/8`, not `**PASS** (8/8)`. It refuses a
  cancelled `[-]` ticket: `assign` reopens it to `[ ]`, and it walks the flow again from there. From testing `[%]`
  it closes only with the no-live reason, exactly as `tested pass`
  (A255): `done <ID> --no-live system-test|not-possible [evidence]` writes the same
  ` (no live test: ..)` note; without it, refused. From `[^]` (the live test's
  ruling) it asks no reason and refuses `--no-live`; on `[x]` it only adds the
  Done note. Every other box is refused.
  Not verified, not done.
- Verified, but a test has not run yet and is not yours to run now —
  an owner's live check, a GREEN on another host, a CI run → `[%]` testing,
  via `ticket-meta testing <ID> <what test>` on `[%]`, which writes
  ` (testing: <what test>)` on the line (one line, no parentheses). Testing is
  **open**: report it at session end, and never build on it as if done. It
  leaves only on the result: `ticket-meta tested <ID> pass --no-live system-test|not-possible` → `[x]`,
  `live <ID> @tester` → `[^]` (the live tester's `tested <ID> pass` closes it there),
  `tested <ID> fail` → back to `[~]` to fix; the `(testing: ..)` note stays as
  the record (a fail drops a `(verified PASS ..)` note and `[verified: PASS ..]` tag - no longer true, A255). Not for a test you can run yourself this turn — run it.
- **Three stages (F262).** Dev testing `[%]` is the stage the developers run.
  Bench testing `[b]` is a rig test, a bench test, or any other hardware test.
  Live testing `[^]` is a live flight or live hardware test. Some tickets close
  after bench and never go live.
  Dev testing closes with `tested <ID> pass --no-live system-test|not-possible`
  (` (no live test: planned for system test)` or ` (no live test: not possible)`;
  a plain pass is refused) or promotes with `ticket-meta bench <ID> @handle`
  → `[b]` and `[bench-tester: @handle]` (a member with `  role: bench-tester`).
  Bench testing closes the same way, keeping `[bench-tester:]`, or promotes with
  `ticket-meta live <ID> @handle` → `[^]` and `[live-tester: @handle]`, keeping
  the bench tester. `live` from `[%]` is refused. Live testing closes with
  `tested <ID> pass` (`[x]`) or `fail` (`[~]`), no reason. `[^]` and `[b]` are
  open; `verify` and `/verify-shifu` still land only in `[%]` and never rule on
  `[b]` or `[^]`; `pick` prints `skip <ID> bench` and `skip <ID> live`. A
  documentation ticket is refused for bench, as it is for tester and live.
- Can't proceed — waiting on someone, a credential, an upstream fix, or another
  ticket → `[!]`, with ` (blocked: <what on>)` on the line, via
  `ticket-meta block <ID> <what on>`. Blocked is still
  **open**: report it at session end, and `ticket-meta unblock <ID>` back to `[ ]` the
  moment the dependency clears. Never leave an agent spinning on a blocked
  ticket — flip it and move to the next one.
- Waiting on a person's decision (which option, whether to do it at all) →
  `[?]` decide, via `ticket-meta decide <ID> @who` so the line names
  who decides - from `[ ]` or `[~]` (on a `[?]` row it changes the decider). Decide is **open**, like blocked: report it at session
  end, never build it before the decision, and flip it back with
  `ticket-meta decided <ID>` once the answer is in - to `[~]` when it was
  decided from there (`[decide-from: ~]`), else `[ ]`.
- Postponed by choice — not now, waiting on a condition that isn't a hard
  dependency (a later milestone, a build that hasn't run, hardware not on the
  bench) → `[>]`, with ` (deferred: <until what>)` on the line, via
  `ticket-meta defer <ID> <until what>` - from `[ ]` or `[~]`. Deferred is
  **not open and not closed** — it is off the board until the condition
  arrives: not pending (nobody is picking it up next), not blocked (nobody owes
  you anything), not cancelled (it will be done). Report it at session end as
  its own line, and flip it back to `[ ]` when the condition arrives.
- Dropped — won't fix, obsolete, duplicate, or the user called it off → `[-]`,
  with a short ` — reason` on the line (`[-] B9 — Safari flicker (dup of B4)`).
  Cancelled is a closed state, not a deleted one: the line and its number stay.
- Reference the ID in commit messages: `B3: reject uploads over 5MB` — that
  subject is how `by` and `app` find the work. Closing it → `tag <ID>`
  (**Apps and people**).
- **A board edit is not done until you have read it back.** After every status
  flip, `grep -n '<ID>' TICKETS.md` and report from *that output*, never from the
  edit you believe you made. An edit whose hunk is missing from `git diff` is a
  failed flip, not a done one — silent no-ops are routine here, because
  `TICKETS.md` is UTF-8 and full of em dashes, so any tool that reads it as
  cp1252 (a bare Python `open()` on Windows) matches nothing and changes
  nothing while exiting 0. Read, write and compare it as UTF-8.
- Cycle end / session end: re-read the file and correct any status that drifted,
  then report the open set — every open box: `[ ]`, `[~]`, `[c]`, `[%]`, `[^]`, `[!]` and
  `[?]` — to the user.
- When the user explicitly requests HTML or an artifact, read back the turn's
  edits before generating it. See **The artifact board**.
