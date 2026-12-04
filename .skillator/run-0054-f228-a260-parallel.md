# RUN-0054 — F228 and A260 in parallel

Started 2026-12-03. Owner: "f228 and a260 do parallel with agents".

## Stages
1. F228 implementer (worktree) — verify-shifu generic, configurable sequence. Files: plugin/commands/verify-shifu.md
   (+ generated host-commands), plugin/skills/tickets-zordon/scripts/shifu.mjs (+ test), grayskull-power arming
   reference for the first-run question.
2. A260 implementer (worktree) — the four F230 follow-ups. Files: plugin/skills/teams-uhura/scripts/graph.mjs,
   team.mjs (+ graph.test.mjs).
3. Review each diff (/code-review, 3-pass cap), merge into main, board: coded.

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
