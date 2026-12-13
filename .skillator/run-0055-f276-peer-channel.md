# RUN-0055 - F276 peer channel
plan: docs/sessions/session-2026-12-13-f276-peer-channel.md
started: 2026-12-12T18:57Z   updated: 2026-12-12T22:13Z
owner: @sher

## Stages
| # | stage | state | owner | heartbeat | landed |
|---|-------|-------|-------|-----------|--------|
| 385 | T1 core peers.mjs | x | @cc-69vd | 2026-12-12T19:31Z | 0d118fc |
| 386 | T2 sh/ps1 launchers | x | @cc-69vd | 2026-12-12T19:38Z | 50bb641 |
| 387 | T3 ticket-meta posts | x | @cc-69vd | 2026-12-12T20:26Z | 7e30066 |
| 388 | T4 P1 Claude hooks + skill | x | @cc-69vd | 2026-12-12T20:57Z | 75abf60 |
| 389 | T5 P2 Codex | x | @cc-69vd | 2026-12-12T21:18Z | fe1fcdf |
| 390 | T6 P3 Antigravity | x | @cc-69vd | 2026-12-12T21:32Z | 79738d5 |
| 391 | T7 P4 other hosts | x | @cc-69vd | 2026-12-12T21:49Z | 958145d |
| 392 | T8 ops-board pane Peers | x | @cc-69vd | 2026-12-12T22:13Z | 8fb38b1 |
| 393 | T9 ops-board terminal Peers | x | @cc-69vd | 2026-12-12T22:13Z | 8fb38b1 |
| 394 | T1b security follow-up (CTRL, owner, trust) | x | @cc-69vd | 2026-12-12T19:42Z | a1a253c |
| 395 | T2b launchers: no unfiltered git | x | @cc-69vd | 2026-12-12T19:48Z | ac977f8 |
| 396 | T2c launchers: outermost .git boundary | x | @cc-69vd | 2026-12-12T20:36Z | b9ffde7 |

## In flight

## Rulings

Ruling: mode per-task serial - owner chose; one-agent-at-a-time rule - cost if wrong: slower wall clock
Ruling: tiers defaults (tiers.local.md is for host grok) design=fable build=opus verify=fable - cost if wrong: none, claude-code slugs
Ruling: T1 caches the host-anchor lookup per ancestor pid - Windows CIM query ~1s per call - cost if wrong: stale code after pid reuse, bounded by startTime in key
Ruling: anchor cache reverted after T1 measured 1.05s vs 1.9s and no hit for one-shell-per-command hosts (Codex) - yoda - cost if wrong: ~1s per non-Claude call on Windows
Ruling: T5 checks whether Codex/agy expose a session env var (e.g. a thread id) to add as an anchor rung before the process walk - guessed, verify at build - cost if wrong: 2-7s CIM walk per Codex peers call on busy Windows
Ruling: lease release also needs the holder worktree reflog to move after the lease time (T1 ruling 1) - whole-second commit times - cost if wrong: rare early release on checkout+same-second commit
Ruling: T1 review round - lock stale-break race fixed (token + rename-compare, empty lock stale at 60s); 3 security findings sent back (peer worktree must resolve to this repo, branch charset-restricted, files line quoted+capped+scanned) - cost if wrong: peer text/paths escape the data frame
Ruling: T1 fix round 3 - ownWorktree must match git worktree registry (main top + <common>/worktrees/*/gitdir), never walk peer-writable dirs - re-review found embedded-gitdir and .git-file UNC bypasses - cost if wrong: peer-triggered fsmonitor exec / NTLM leak; tier stays opus
Ruling: known limit - with --separate-git-dir or a common dir not named .git, linked-worktree sessions miss the main checkout in the lease allowlist (same as teams-uhura mainRoot) - rare layout - cost if wrong: a main-checkout lease not warned to linked worktrees
Ruling: lock budget 50->250 tries (1s->5s) - one bus busy under 40-process load on this machine - cost if wrong: a send waits up to 5s, under hook timeout 10s
Ruling: T1b (after T2, before T3) - post-commit security review on 0d118fc: widen CTRL to \p{Cc}\p{Cf}\p{Co}\p{Cn} incl. tag chars (u flag) in text/paths/NAMES; frame owner shown only when it matches <main>/.skillator/sessions/<code>.owner else (unverified); trust may be lowered anytime but raising to trusted needs an interactive TTY confirmation - cost if wrong: ASCII-smuggled injection, owner spoofing, self-escalated trust
Ruling: T2 found Git Bash->sh breaks the Windows parent chain above the launcher (exec is fine); non-Claude hosts whose shell is Git Bash get no anchor via peers.sh - folded into T5: host session env var rung, else MSYS-orphan handling in rung 4, else SKILLATOR_SESSION guidance - cost if wrong: Codex on Windows/Git Bash has no peer identity
Ruling: T2b (after T1b) - post-commit security review on 50bb641: launchers run unfiltered `git` from PATH before the A151 node filter; derive repo top by walking up to .git (no git process) in peers.sh and peers.ps1 - also fixes C:/ vs /c/ mismatch in the sh inside-repo check - cost if wrong: repo-planted git executes
Ruling: T2c (after T3) - post-commit security review on ac977f8: a planted nested .git narrows the A151 excluded tree; launchers use the OUTERMOST .git ancestor as the repo boundary (sh+ps1), selftest plants a nested .git - peers.mjs mainRoot unaffected (locates the peers dir, runs no binary) - cost if wrong: repo-planted node runs from a subdir
Ruling: T3 full selftests run by orchestrator after the agent run was OOM-killed: ticket-meta.sh selftest ok, ticket-meta.ps1 selftest ok (B42 included) - no before/after needed with no failures - cost if wrong: none
Ruling: peers.test.mjs concurrency 40->16 processes - one OOM-ish failure at 1.7GB free while another agent ran; 16 still proves whole records under the lock - cost if wrong: a rarer interleaving untested
Ruling: T2c boundary = outermost .git strictly below HOME when cwd is under HOME (a dotfiles repo at ~ would exclude nvm node; writing ~/.git already owns the account) - cost if wrong: none beyond account compromise
Ruling: T4 review round - (1) cap codes at 32, branch at 100, NAMES-scan header/who/lease fields so the SKILL honest-limit claim holds; (2) A151 lookup in peers-hook.sh + peers.sh skips PATH entries with . or .. segments and folds case once on MSYS/Darwin (absorbs A271) - symlinked PATH entries a residual - cost if wrong: injection via labels / repo-planted node
Ruling: T5 - Codex code from CODEX_THREAD_ID (verified present in Codex shell env; per-thread stability inferred), before the anchor walk - fixes Git Bash orphan for Codex; peers in a skill-hosts-only install list until T7; ANTIGRAVITY_CONVERSATION_ID found for T6 (verified in binary + vendor docs, not runtime); 15 pre-existing stale generated commands regenerated in 32a1767; grayskull SKILL.md 909 words (budget 800, was 828) - cost if wrong: Codex falls back to the walk
Ruling: T6 - agy code from ANTIGRAVITY_CONVERSATION_ID (inferred: in agy.exe env-entry string table + its JS sidecar reads it; not runtime-verified) after the Codex rung; installer selftests pin all three Antigravity dests + PEERS_RULE in each installed grayskull copy; GEMINI.md chain checked statically - live agy /peers check owed at verify - cost if wrong: agy falls back to the anchor walk
Ruling: T7 - peers in the normal install lists for all hosts (skill-host list removed); OPENCODE_SESSION_ID rung (verified in opencode 2.4.5 shell-tool env + its own tool text; live presence inferred); no rung for Gemini (GEMINI_SESSION_ID reaches hooks only, verified), Pi (none, verified), Cursor (not installed, unprobed); install.ps1 selftest run by orchestrator after the agent run was OOM-killed: ok - cost if wrong: hosts fall back to the anchor walk
Ruling: T8+T9 one build agent (shared hooks/lib/peers.ts), UI spec = DESIGN §10 under tui-tron render rules, no separate tui-tron design pass - 7-day usage 85% of 96% with 3 steps left; render proof = pane frame tests + terminal-app width captures - cost if wrong: a less-polished Peers block, fixable later
Ruling: T8+T9 - pre-existing failures proven against a HEAD git-archive copy: mod suite 2 fail (F237, F243 testers grid) same at HEAD; ops npm test 14 fail vs 15 at HEAD, same names; tsc 9 errors same at HEAD - none in new files; pane red run not recorded (memory) - cost if wrong: pane tests never seen failing
Ruling: final verify (fable, held) VERDICT OWNER - 13/14 VERIFICATION pass, ticket-meta.ps1 selftest memory-killed (ok at T3, unchanged since); A272 logged for the untested anchor walk; owner owes live checks 1-6
Ruling: A273-A275 push security fixes - git/ps/powershell by absolute path only (A151 rule, UNC PATH entries skipped, SystemRoot must be drive-absolute); trusted needs an owner record in ~/.skillator/peers-trust.json keyed by main path, else coord, board always shows coord unconfirmed; .git gitdir/commondir UNC refused raw and resolved, HEAD required, peers off on a UNC cwd; no git found keeps a lease warning - cost if wrong: peers off on network-share repos, a spurious lease warning without git
