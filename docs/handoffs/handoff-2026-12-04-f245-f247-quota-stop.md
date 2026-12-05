# Handoff 2026-12-04: F245 / F247 stopped at 7-day 98%

Session cc-yf20, driver @sher. Stopped by usage-watch: 7-day usage at 98% (rule: stop at 97% and hand off). Run log: `.skillator/run-0054-f228-a260-parallel.md`.

## Board status (matches TICKETS.md)

| Ticket | Box | State |
|---|---|---|
| F248 Tickets reset view (`v`) | `[c]` | Merged into main as 65aa44d. Verified PASS by Opus; review clean; pane 603/603 on main. |
| B57, F243, F244, F246 | `[%]` | verify-shifu PASS. Waiting for the owner's test. |
| B56 | `[%]` | verify-shifu OWNER. Its Done criterion is "tsc green", but tsc can't run here: `.claude-plugin/types` is not generated. |
| F245 Teams Connect | `[~]` | Worktree `.claude/worktrees/agent-adf7ffa2ca000f5aa`. Round 3 is partly done (below). |
| F247 priority hook | `[~]` | Worktree `.claude/worktrees/agent-a9a3c86b1c06c9320`. Verify failed; the fix round is partly done (below). |
| B50-B55, F221, F223, F224, F238, F240, … | `[%]` | Need the owner's live checks. No agent can close them. |

Nothing is pushed. Local main is ahead of origin. When pushed, the next release is 4.45.0 / ops-board 0.32.0 (bump the manifests, push as bodish-coder, then run the profile updates).

## In-flight work, and the prompt to resume it

### F245
Branch `worktree-agent-adf7ffa2ca000f5aa`:
- **Verified PASS at 324c065** (Fable, held, round 3).
- **The medium code review then found 9 issues.** Fixes 3-8 and the teams-uhura half are done in 87a7c28 (teams tests 116/116).
- **79df13a holds red WIP tests only**, for the board half.

Resume prompt (opus, same worktree):
> Finish F245 round 3 (board half) in worktree agent-adf7ffa2ca000f5aa. The red tests are in ops/tests/messages.test.mts and teams-connect.test.mts (commit 79df13a). (1) Fix 9, hooks/lib/teamsconnect.ts autoPullToast: treat `wait` like fresh/off, no toast, keep the last reason; `why = p.why || p.result || 'no answer'`. (2) Fix 1, terminal ops/state.ts: export `autoPull(s, timer)`, which sets pullBusy and returns the effect, or null when busy; autoPullEffect's callback clears pullBusy; use it in toTab and in the ops/engine.ts start + 60 s timer; `p` while busy toasts 'still pulling'. (3) Fix 1, pane hooks/messagestab.tsx autoPull: set pullBusy in a try/finally around runCall, plus a pane test in tests/messages.test.tsx. (4) Fix 2: on a `code==='mode'` answer whose why starts with `mode:` (terminal teamsThen first probe; pane startConnect), save delegated mode with DEFAULT_CLIENT_ID (hooks/lib/graphsetup), toast that the app secret is no longer saved, then open the sign-in (team-graph-signin-open); a failed save ends at the failed step. (5) Fix 3 toast, terminal saveGraph: append `' - ' + m[1]` from `/; (replies now [^)]*)\)/`. Then run teams-uhura tests, the ops+pi suites, `claude plugin test plugin/mods/ops-board` and validate (3 pre-existing errors). Commit; no push or merge.

Then: a held Fable re-verify of round 3 (diff 324c065..HEAD). Fix 4's invisible marker (U+2063/U+2064) is not yet confirmed on a live tenant. Then merge into main (it will conflict with F248 in pane.tsx/state.ts/draw.ts; resolve), run the suites, and `ticket-meta coded F245`. The owner must do the live Connect with a Microsoft account.

### F247
Branch `worktree-agent-a9a3c86b1c06c9320`:
- **Built** in fb0cddb, 439d556 and 830e244.
- **Verify failed.** The full selftests ok, queue 40/40, scenario ok, injection safe. The failures are listed in the prompt below.
- **5e02af8 is an untested WIP** of the fixes, cut off mid fix 4.

Resume prompt (sonnet, same worktree):
> Finish the F247 verify fixes in worktree agent-a9a3c86b1c06c9320 (5e02af8 is a partial, untested WIP; check each fix). (1) priority-hook.sh version key: `v=${p%/skills/queue-jarvis/*}; v=${v##*/}`, sort -V on it; selftest with a fake HOME holding 4.9.0 and 4.10.0 picks 4.10.0. (2) Call `node "$q" --current-worktree auto log $ids`; selftest that a commit in a linked worktree is ranked and the main checkout's TICKETS.md is untouched. (3) Path-only commit: when GIT_INDEX_FILE is set and differs from `git rev-parse --git-path index`, also `GIT_INDEX_FILE=<real index> git add -- TICKETS.md`; selftest that status is clean afterwards. (4) A pre-commit whose last line starts with `exec` is treated like `exit` (block after the shebang), in sh and ps1, with a selftest. (5) ps1 chmod +x a created pre-commit when not on Windows. Run both full selftests in the background without a timeout (10-25 min each), queue.test, and the design's VERIFICATION scenario. Commit; no push or merge.

Design: `C:\Users\Ikran\AppData\Local\Temp\claude\s\196029131585\scratchpad\design-2026-12-04-f247-priority-hook.md` (the scratchpad may be cleared). Then an Opus re-verify, `/code-review`, merge, and `ticket-meta coded F247`.

## Owner decisions pending
- **F248:** in the pane, `v` is Decided on a decidable selected row, so reset view works only by click there. Keep it, or move Decided to another key?
- **B56:** run tsc where the plugin types exist, then close B56 or reopen it.

## Owner direction (2026-12-05)
When usage refills: finish F245 first, then F247; merge both, bump to 4.45.0 and push (ask before the push).
