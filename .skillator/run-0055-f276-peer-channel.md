# RUN-0055 - F276 peer channel
plan: docs/sessions/session-2026-12-13-f276-peer-channel.md
started: 2026-12-12T18:57Z   updated: 2026-12-12T18:58Z
owner: @sher

## Stages
| # | stage | state | owner | heartbeat | landed |
|---|-------|-------|-------|-----------|--------|
| 385 | T1 core peers.mjs | ~ | @cc-69vd | 2026-12-12T18:58Z | - |
| 386 | T2 sh/ps1 launchers |   | - | - | - |
| 387 | T3 ticket-meta posts |   | - | - | - |
| 388 | T4 P1 Claude hooks + skill |   | - | - | - |
| 389 | T5 P2 Codex |   | - | - | - |
| 390 | T6 P3 Antigravity |   | - | - | - |
| 391 | T7 P4 other hosts |   | - | - | - |
| 392 | T8 ops-board pane Peers |   | - | - | - |
| 393 | T9 ops-board terminal Peers |   | - | - | - |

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
