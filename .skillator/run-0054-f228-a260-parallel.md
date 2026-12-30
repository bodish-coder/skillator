# RUN-0054 — F228 and A260 in parallel

Started 2026-12-03. Owner: "f228 and a260 do parallel with agents".

## Stages
| # | stage | state | owner | heartbeat | landed |
|---|-------|-------|-------|-----------|--------|
| 1 | F228 implementer (worktree) — verify-shifu generic, configurable sequence. Files: plugin/commands/verify-shifu.md (+ generated host-commands), plugin/skills/tickets-zordon/scripts/shifu.mjs (+ test), grayskull-power arming reference for the first-run question. | x | - | - | done, see the log |
| 2 | A260 implementer (worktree) — the four F230 follow-ups. Files: plugin/skills/teams-uhura/scripts/graph.mjs, team.mjs (+ graph.test.mjs). | x | - | - | done, see the log |
| 3 | Review each diff (/code-review, 3-pass cap), merge into main, board: coded. | x | - | - | done, see the log |

## Rulings
- Ruling: parallel, not serial - owner asked for it (overrides the one-agent default); file-disjoint, so safe.
- Ruling: each implementer works in its own worktree and commits there; main merges after review. No push in this run
  without asking.
- Ruling: TICKETS.md on main carries 10 local dummy tickets (DMY1-10, F231 colour check); implementers do not edit
  TICKETS.md - the board moves happen on main.

## F237 (2026-12-03)
Dispatched: one worktree implementer, off main a292482+.
Ruling: no t key on the Testers grid - t is the Dashboard team key; testers assigned via the existing Tickets assign dialog (F135).

## F238 + re-verify 26 FAIL-in-Testing (2026-12-03)
Owner: log and build F238 now; re-verify the 26 Testing rows whose latest verdict is FAIL; hold the push.
Dispatched: F238 worktree implementer; 3 read-only verifier batches.

## Fix the 16 re-verify FAILs + verify coded (2026-12-03)
Owner: complete the 16 with agents; an agent runs verify-shifu.
Dispatched: W1 easy batch (A188 F146 F148 F150 F93 A193 A255 F172 F206), W2 Explorer (F151-F156), W3 A182, V verifier (A261 F236 F237 F238). Worktrees file-disjoint; board writes stay on main.
Ruling: implementers do not run ticket-meta in worktrees (TICKETS.md merge conflicts); claims and progress done on main by the dispatcher.

## P2 pending: B50 B51 B52 + verify 16 coded (2026-12-03)
Owner: "solve all p2 from pending" (supersedes "dont work on it yet" for B50/B51).
Merged: easy batch 5d05521, Explorer 5864b77 (ops 450/0, pane 590/0).
Dispatched: Q (B50+B51, quota/status), T (B52, ticket-meta + board.ts parse), V verifier for A182 A188 F146 F148 F150 A193 F93 A255 F172 F206 F151-F156.
Ruling: F239 (P3, same file as B50/B51) stays parked.

## B53 + F239 (2026-12-03)
Owner: "solve b53 f 239". Merged B50+B51 b1725eb (status 31/0, a216 73/0).
Dispatched: B53 (ops-board hooks worker signal), F239 (grok profiles in status.ts). B52 agent resumed in parallel (board.ts/rules.ts/ticket-meta).

## B56 + F243 (2026-12-04, @sher, cc-yf20)
B56 coded 950cdf6 (pane Recently closed: Esc, arrows, window). Owner: F243 Testers grid live pass/fail + t view switch.
Dispatched: F243 design agent (fable), then one single-mode build agent (opus) in a worktree, then verify (opus).
Ruling: t on the Dashboard cycles the Testers view - owner picked t; t is the team key only on Tickets, so no clash.
Ruling: Live fail = a ticket not in [^] and not closed that still carries [live-tester:] (tested fail keeps the tag) - owner picked "Live + Pass + Fail"; cost if wrong: a re-assigned live tester counts as a fail.
B57 coded 1f040ac (Tickets filter row parts are buttons).
F243 design: scratchpad design-2026-12-04-f243-testers-view.md (3 tasks: model, TUI, pane). Dispatched: one single-mode opus build agent in a worktree.
Ruling: 30-day view = any YYYY-MM-DD on the line in today-29..today (coded/tested/live write no date) - designer's call; cost if wrong: undated rows never show in that view.
F243 built: b597575 bbdaa2e 10dc24f (worktree-agent-ac69ffe90baf3bcb6). F244 coded fa554c8. Dispatched: F243 verify agent (opus, read-only).
F243 merged 526ccb0; merged main ops 508/0, pane 601/0; F243 coded.
F245 logged + widened (owner picks: offer both inbound/outbound, auto-link + offer adds). Grade critical (auth). Dispatched: F245 design agent (fable).
F245 design done; owner answered Q-1 (on-open + on-demand default, every-minute toggle), Q-2 accept, Q-3 accept + mentions colour/filter + scrolling list, Q-4 accept. Design agent resumed to amend.
F245 design amended (9 tasks). Dispatched: one single-mode opus build agent in a worktree (commit per task). Ruling: at 7d 97% stop agents and hand off - builder commits per task so a fresh builder resumes from the next task.
F247: backlog ranked b767865 (170 -> P3 default). Hook: design scratchpad design-2026-12-04-f247-priority-hook.md; queued: one sonnet build agent after F245's builder finishes (owner memory: one agent at a time).
F245 built: f478be9 c30d460 dae784b c1d4767 1b895b4 0235472 379649f e27a7dd 73f5be7 (worktree-agent-adf7ffa2ca000f5aa). Dispatched: F245 deep verify (fable, held).
- F245 verify (fable): FAIL - (1) terminal Connect Done page clips the cursor and [ Done ] (notes and add rows not windowed); (2) the pane does not pull on board open and poll mode is inert until Messages is visited (graphCfgA set only by refreshGraph); (3) Grant as admin stores the admin's token as the owner's, undocumented. Minor: c with unread views starts Connect; policy is a dead end in Connect; the pane does not copy the tunnel URL. Width sweeps cannot fail.
- Ruling: finding 3 - say it on the Grant-as-admin step and in setup.md/threat model ("if the admin is not you: graph signout, then Connect again"); no automatic token drop - silently re-prompting the owner when admin == owner costs a sign-in per Connect - cost if wrong: a non-admin owner who skips the note runs as the admin until they sign out.
- Ruling: fix round 1 on build tier (opus), same worktree, all three findings + the three minors + width sweeps that assert cursor and [ Done ] on screen - one fix agent, one file set - cost if wrong: a second round.
- Dispatched: F245 fix round 1 (opus, worktree agent-adf7ffa2ca000f5aa).
- Owner 2026-12-04: "do one more agent in parallel" - overrides one-at-a-time for this pair.
- Ruling: the parallel agent is F247 (tickets-zordon scripts + grayskull arming doc), file-disjoint from the F245 fix (ops-board, teams-uhura); F248 waits - it shares pane.tsx/state.ts/draw.ts with F245 - cost if wrong: none, F248 is only delayed.
- Dispatched: F247 build (sonnet, worktree, design-2026-12-04-f247-priority-hook.md, tasks 1+2), parallel to F245 fix round 1.
- F245 fix round 1 done: bdd394c, a165973, 05fe901 - findings 1-3 and minors 4-6 fixed with tests; teams 111/111, pane 614/614, ops 537/539 (quota-tail load timing, untouched file, passes alone), validate 3 pre-existing.
- Ruling: F247 hook drops the working-tree queue.mjs candidate (security review: repo-controlled code on commit) - SKILLATOR_QUEUE_MJS or installed copies only - cost if wrong: a skillator checkout with no installed plugin leaves new rows unranked until start.
- Dispatched: F245 re-verify of fix round 1 (fable, held, read-only).
- F245 re-verify (fable): FAIL narrow - 2,4,5,6 fixed, security unchanged; terminal Connect windowing hides non-focusable notes no key reaches: the Grant-as-admin line at 40x24 (code step), the Done summary + first consent note at 80x24 with 4 notes. Below 24 rows cursor/Done still clip (outside matrix, noted).
- Ruling: fix round 2 same agent (opus) - pin the admin line next to the step line; PgUp/PgDn and wheel scroll the Connect body so every note is reachable; sweep asserts every note line is reachable by scrolling at 40x24/80x24 - cost if wrong: round 3.
- Dispatched: F245 fix round 2 (resume of the round-1 fix agent).
- Owner 2026-12-04: "use more agents to compelte the tickets" - parallel dispatch allowed for this run.
- Ruling: F248 built now in its own worktree beside the F245 fix (shared pane.tsx/state.ts/draw.ts, different regions); merge order F245 then F248, conflicts resolved at merge - cost if wrong: a manual merge.
- Ruling: verify-shifu runs the coded set B56 B57 F243 F244 F246 now (read + board status only) - they wait on nothing - cost if wrong: none.
- Ruling: open [%] testing tickets (B50-B55, F221, F223, F224, F238, F240, ...) need owner/live checks; no agent can close them.
- Dispatched: F248 build (sonnet, worktree); verify-shifu B56 B57 F243 F244 F246 (opus).
- F245 fix round 2 done: 324c065 - admin line pinned under the step line; terminal Connect body scrolls with PgUp/PgDn; pane already scrolls (test added). pane 615/615, teams 111/111, ops 541/547 (quota-profile/quota-tail spawn timeouts, untouched files).
- Ruling: Enter after PgDn acts on the off-screen cursor row - accepted: it acts on the owner's own last pick, no step there is destructive - cost if wrong: one surprising Enter.
- Dispatched: F245 re-verify round 3 (fable, held).
- verify-shifu B56 B57 F243 F244 F246: all [%]; B57 F243 F244 F246 PASS, B56 OWNER (its Done names tsc green; tsc unusable here - .claude-plugin/types not generated). Board commits 407fa12 7ad23ad cbb80e1 1c021df 7a09634.
- F248 built: 58301ef (worktree agent-ac92601f5df9ec6f8). pane 603/603; terminal suite load failures in ps1/pty/live tests unconfirmed; validate not counted. Deviation: pane `v` is already Decided on a decidable selected row - there key:reset drops its hotkey (click still works).
- Ruling: accept the v/Decided overlap for now, surface to owner - moving Decided is the owner's call - cost if wrong: v does not reset while a decidable row is selected.
- Dispatched: F248 verify (opus).
- F247 built: fb0cddb 439d556 830e244 (worktree agent-a9a3c86b1c06c9320). queue.test 40/40; VERIFICATION scenario ok; F247 selftest sections ok in sh and ps1; full selftests killed at 1500 s with no FAIL (slow on this box, not hung).
- Dispatched: F247 verify (opus) - includes the full selftests with no timeout cap.
- F248 verify (opus): PASS - reset covers every filter/grouping atom; v on a decidable row still marks Decided; pane 603/603; validate 3 pre-existing; ops failures are load flakes (mouse-terminal passes alone 5/5).
- Dispatched: /code-review low on worktree-agent-ac92601f5df9ec6f8.
- F248 merged 65aa44d; main state+draw 146/146, pane 603/603; coded.
- F245 verify round 3 (fable): PASS at 324c065 - admin line in every frame (19170), every note reachable by PgUp/PgDn, connectWindow sound; pane 615/615, teams 111/111, ops 543/547 (quota ps1 ETIMEDOUT, untouched, pass on main alone).
- Dispatched: /code-review medium on worktree-agent-adf7ffa2ca000f5aa (critical: auth).
- F245 /code-review medium: 5 important (auto pull never sets pullBusy so p clashes; Connect dead-ends on saved app mode; outbound=graph blocks saving app mode on the backfill page; Graph-outbound status posts re-ingested as teammate messages; teamMembers $top=999 may 400) + 4 nits (auto-pull gate race, mentionsOwner counts other bots, team-posted.json unlocked write, backoff toast repeats/'wait').
- Ruling: fix all 9 in round 3 on opus (resume fix agent), then a targeted held re-verify - a sign-in feature merged with a dead-end and an inbox flood is worse than one more round - cost if wrong: time.
- Dispatched: F245 fix round 3.
- F247 verify (opus): FAIL - (1) cache glob version key strips to the marketplace dir, so sort is lexical (4.9 beats 4.10); (2) linked worktree: queue.mjs without --current-worktree rewrites the MAIN checkout's TICKETS.md. Minor: path-only commit leaves MM TICKETS.md; a hook ending in `exec` misses the block; ps1 no chmod on unix. Full selftests ok both ports; queue 40/40; scenario ok; injection safe.
- Dispatched: F247 fix round 1 (resume builder, sonnet) - all five.
- STOP 7-day 98%: F247 builder stopped; WIP saved 5e02af8 (F247), 79df13a (F245 red tests); F245 round-3 teams half 87a7c28. Handoff: docs/handoffs/handoff-2026-12-04-f245-f247-quota-stop.md
- Owner 2026-12-05: "decided to different key", "b56 run type check", then "use agent to complete any pending/inprogress work" - owner overrides the 98% stop.
- Ruling: Decided -> D in the pane (terminal already D), F249 - cost if wrong: one rebinding.
- Dispatched: F245 round-3 board half (opus, resume); F247 fixes (sonnet, resume); F249 + B56 tsc (sonnet, worktree).
- F245 round 3 done: 87a7c28 + 79df13a + b351d94 - all 9 review fixes; teams 116/116, ops 544/549 (quota flakes), pane 617/618 then messages.test 47/47 after a test fix.
- Dispatched: F245 held re-verify round 4 (fable, resume) on 324c065..b351d94.
- F245 verify round 4 (fable): FAIL narrow - 8/9 sound; fix 2 deletes a working app secret + client id on one press before sign-in succeeds; toast understates.
- Ruling: fix 2 gets a confirm row ("removes the saved app secret and client id from teams.json") before the switch, honest toast/failed text; plus docs: marker-copy residual line and stale setup.md:323 - deleting a credential is a destructive op, so it needs the owner's press - cost if wrong: one extra press.
- Dispatched: F245 fix round 4 (opus, resume).
- 2026-12-05: second network drop (ENOTFOUND/ECONNRESET) killed F245 round-4 fix, F247 checks, F249+B56 - work left in worktrees; waiting for owner resume.
- F247 fix round 1 done: 9860474 - five fixes + post-commit re-stage step (marker file, blob-checked, uninstall removes it); queue 40/40, scenario ok, F247 selftest sections ok both ports; full selftests killed for low system memory.
- Ruling: F247 re-verify (with the full selftests) waits until F245 and F249 agents finish - machine ran out of memory with three agents - cost if wrong: delay.
- Closed 2026-12-26 by @cc-46do on the owner's word ("are they remaining if not close them"): F228, A260 and F245 are [%] (verified, waiting for dev testing); F247, F249 and B56 are [x].
