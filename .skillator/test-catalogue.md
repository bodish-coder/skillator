# Test catalogue

Every test program in this repo, how to run it and what it said last. The `auto-optimus` skill keeps it;
`node plugin/skills/auto-optimus/scripts/auto-optimus.mjs check` proves that no test file is missing.

Run each command in `sh` (Git Bash on Windows) from the repo root. All results are from Windows 11 x64 unless a row
says otherwise. "Not run" is not a pass. Recorded answers of past skill runs, in `plugin/practice/baselines`, are evidence and not programs.

## Whole repo and CI

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `.github/workflows/ci.yml` | `gh run list --workflow ci.yml --limit 1` | The CI job on Ubuntu and Windows: skill size, layout, hidden content, `ci-node-test.mjs` and the short validator | no: GitHub starts it on a push to main or a pull request | pass 2026-12-28: run 52344175965, Ubuntu and Windows, commit 2116d7e5 | F289 F290 |
| `plugin/practice/scripts/ci-node-test.mjs` | `node plugin/practice/scripts/ci-node-test.mjs` | The short list of node tests that CI runs | yes | pass 2026-12-27: 142 tests | - |
| `plugin/practice/scripts/validate.mjs` | `SKILLATOR_CI=1 node plugin/practice/scripts/validate.mjs` | The short validator set of CI: routing, manifests, board, validator self-test, generated commands | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/validate.mjs` | `node plugin/practice/scripts/validate.mjs` | The full validator: all offline checks, both installer self-tests and the ops board tests | no: too heavy for a quick pass | not run: it takes about 1 hour | - |
| `plugin/practice/scripts/validate.test.mjs` | `node --test plugin/practice/scripts/validate.test.mjs` | The validator itself: outcomes, time limits, longer limits on Windows, output limit, child cleanup | yes | pass 2026-12-27: 10 tests | B71 |
| `plugin/install.sh` | `sh plugin/install.sh --selftest` | The shell installer in a temporary home | no: too heavy for a quick pass | pass 2026-12-27: 377 seconds | F57 F102 |
| `plugin/install.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/install.ps1 -SelfTest` | The PowerShell installer in a temporary home | no: too heavy for a quick pass | pass 2026-12-27: 415 seconds | F57 F102 |
| `plugin/tests/target-profile.test.mjs` | `node --test plugin/tests/target-profile.test.mjs` | Installer: one selected host profile gets the correct files, in both ports | yes | pass 2026-12-27: 53 tests | - |
| `plugin/tests/update-source.test.mjs` | `node --test plugin/tests/update-source.test.mjs` | Installer and updaters: source choice, guards, self-test time limit | yes | pass 2026-12-27: 21 tests, 2 skipped | - |
| `plugin/tests/ownership-parity.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/tests/ownership-parity.ps1` | Installer: both ports agree on which files they own | yes | pass 2026-12-27 | - |
| `plugin/hooks/self-update.sh` | `sh plugin/hooks/self-update.sh selftest` | Plugin self-update hook with a stub claude (shell port) | yes | pass 2026-12-27 | - |
| `plugin/hooks/self-update.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/hooks/self-update.ps1 selftest` | Plugin self-update hook with a stub claude (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/commands/gauntlet-plan.test.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/commands/gauntlet-plan.test.ps1` | The gauntlet-plan command text on all hosts | yes | pass 2026-12-31 | - |

## Practice scripts

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/practice/scripts/bump-version.mjs` | `node plugin/practice/scripts/bump-version.mjs check skillator` | The manifests of one product have one version. Use `ops-board` for the other product | yes | pass 2026-12-27: both products | - |
| `plugin/practice/scripts/bump-version.test.mjs` | `node --test plugin/practice/scripts/bump-version.test.mjs` | Version bump in all manifests | yes | pass 2026-12-27: 3 tests | - |
| `plugin/practice/scripts/check-skill-ci.test.mjs` | `node --test plugin/practice/scripts/check-skill-ci.test.mjs` | The size, layout and hidden-content checks, each form of hidden text, that their commands exit 1 on a violation, and that the CI job runs them | yes | pass 2026-12-31: 17 tests | A293 F289 |
| `plugin/practice/scripts/claude-profiles.test.mjs` | `node --test plugin/practice/scripts/claude-profiles.test.mjs` | Plugin update over several Claude profiles | yes | pass 2026-12-27: 7 tests | - |
| `plugin/practice/scripts/generate-commands.mjs` | `node plugin/practice/scripts/generate-commands.mjs --check` | The committed command files of the hosts are current | yes | pass 2026-12-27: 226 commands | - |
| `plugin/practice/scripts/generate-commands.test.mjs` | `node --test plugin/practice/scripts/generate-commands.test.mjs` | Command files for the hosts, and that the committed files are current | yes | pass 2026-12-27: 19 tests | - |
| `plugin/practice/scripts/installed-links.test.mjs` | `node --test plugin/practice/scripts/installed-links.test.mjs` | Each link of an installed skill leads to a file, after an install by each installer into a temporary home | yes | pass 2026-12-27: 2 tests, about 40 seconds; 2 to 4 minutes on a busy computer | A293 A290 |
| `plugin/practice/scripts/muse-installer.test.mjs` | `node --test plugin/practice/scripts/muse-installer.test.mjs` | The Muse install through both installers, in temporary homes | yes | pass 2026-12-27: 47 tests | - |
| `plugin/practice/scripts/prose-lint.test.mjs` | `node --test plugin/practice/scripts/prose-lint.test.mjs` | The prose linter in both ports | yes | pass 2026-12-27: 8 tests | - |
| `plugin/practice/scripts/ste100.test.mjs` | `node --test plugin/practice/scripts/ste100.test.mjs` | The CLI style rule is in the current and in new projects | yes | pass 2026-12-27: 2 tests | - |
| `plugin/practice/scripts/taskwork-review.test.mjs` | `node --test plugin/practice/scripts/taskwork-review.test.mjs` | Review packets of taskwork in both ports | yes | pass 2026-12-27: 14 tests | - |
| `plugin/practice/scripts/codex-isolation.test.mjs` | `node --test plugin/practice/scripts/codex-isolation.test.mjs` | The Codex install in an isolated home, with fake executables | yes | pass 2026-12-27: 9 tests | - |
| `plugin/practice/scripts/codex-isolation.mjs` | `node plugin/practice/scripts/codex-isolation.mjs --offline` | The Codex install and usage hooks, offline | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/codex-native-probe.mjs` | `node plugin/practice/scripts/codex-isolation.mjs --live --codex <absolute path> --report <file>` | One session with the real Codex app server | no: it starts the real Codex and can need an account | not run: it can need an account | - |
| `plugin/practice/scripts/reliability-parity.test.mjs` `plugin/practice/scripts/fixtures/**` | `node --test plugin/practice/scripts/reliability-parity.test.mjs` | The parity runner itself: normal forms, blocked and failed children | yes | pass 2026-12-27: 11 tests | - |
| `plugin/practice/scripts/reliability-parity.mjs` | `node plugin/practice/scripts/reliability-parity.mjs` | Shell and PowerShell ports give the same bytes on the same fixtures | yes | pass 2026-12-27: 11 parts in 8 minutes | B71 |
| `plugin/practice/scripts/check-skill-layout.mjs` | `node plugin/practice/scripts/check-skill-layout.mjs` | No developer files at the root of a skill | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-skill-layout.sh` | `sh plugin/practice/scripts/check-skill-layout.sh` | No developer files at the root of a skill (shell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-skill-layout.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/check-skill-layout.ps1` | No developer files at the root of a skill (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-hidden-content.mjs` | `node plugin/practice/scripts/check-hidden-content.mjs` | No hidden text in skills | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-hidden-content.sh` | `sh plugin/practice/scripts/check-hidden-content.sh` | No hidden text in skills (shell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-hidden-content.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/check-hidden-content.ps1` | No hidden text in skills (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-skill-size.mjs` | `node plugin/practice/scripts/check-skill-size.mjs --grandfather-file plugin/practice/baselines/skill-size-grandfather.json` | Each SKILL.md is under its size limit | yes | pass 2026-12-30 | F290 |
| `plugin/practice/scripts/check-skill-size.sh` | `sh plugin/practice/scripts/check-skill-size.sh --grandfather-file plugin/practice/baselines/skill-size-grandfather.json` | The same (shell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-skill-size.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/check-skill-size.ps1 --grandfather-file plugin/practice/baselines/skill-size-grandfather.json` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-grayskull-sync.sh` | `sh plugin/practice/scripts/check-grayskull-sync.sh` | `.skillator/grayskull.md` agrees with its template | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-routing.sh` | `sh plugin/practice/scripts/check-routing.sh` | Each trigger phrase has one row in the routing table | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-muse-manifest.sh` | `sh plugin/practice/scripts/check-muse-manifest.sh --selftest` | The Muse manifest check finds stale copies | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-muse-manifest.sh` | `sh plugin/practice/scripts/check-muse-manifest.sh` | The Muse manifest lists all skills and commands | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-tickets.sh` | `sh plugin/practice/scripts/check-tickets.sh --selftest` | The board check finds bad rows | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/check-tickets.sh` | `sh plugin/practice/scripts/check-tickets.sh TICKETS.md` | The board of this repo is well formed | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/context-audit.sh` | `sh plugin/practice/scripts/context-audit.sh --selftest` | The context budget check | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/context-audit.sh` | `sh plugin/practice/scripts/context-audit.sh` | The words that this repo loads on each turn stay in budget | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/archive-tickets.sh` | `sh plugin/practice/scripts/archive-tickets.sh --selftest` | The archive move of old closed tickets | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/renumber-tickets.sh` | `sh plugin/practice/scripts/renumber-tickets.sh --selftest` | New IDs for tickets that collide in a merge | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/rename-skill.py` | `python plugin/practice/scripts/rename-skill.py --selftest` | A skill rename through all files | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/selftest.sh` | `sh plugin/practice/scripts/selftest.sh` | taskwork briefs and reports | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/board-fresh.sh` | `sh plugin/practice/scripts/board-fresh.sh --selftest` | The stale-board guard (shell port) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/board-fresh.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/board-fresh.ps1 -Selftest` | The stale-board guard (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/next-id.sh` | `sh plugin/practice/scripts/next-id.sh --selftest` | The allocator of ticket and run IDs (shell port) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/next-id.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/next-id.ps1 -Selftest` | The allocator of ticket and run IDs (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/upstream-check.sh` | `sh plugin/practice/scripts/upstream-check.sh --selftest` | The check for new upstream commits, with a stub fetch (shell port) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/upstream-check.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/upstream-check.ps1 -Selftest` | The check for new upstream commits, with a stub fetch (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/clone-odo/upstream-check.sh` `plugin/skills/code-yoda/upstream-check.sh` | `sh plugin/skills/clone-odo/upstream-check.sh` | New upstream commits for one skill | no: it calls GitHub | not run: it needs the network | - |
| `plugin/skills/clone-odo/upstream-check.ps1` `plugin/skills/code-yoda/upstream-check.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/clone-odo/upstream-check.ps1` | The same (PowerShell port) | no: it calls GitHub | not run: it needs the network | - |
| `plugin/practice/scripts/codex-trust-hooks.mjs` | `node plugin/practice/scripts/codex-trust-hooks.mjs --selftest` | Trust for our Codex hooks, with a fake app server | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/codex-trust-hooks.sh` | `sh plugin/practice/scripts/codex-trust-hooks.sh --selftest` | The same (shell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/codex-trust-hooks.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/codex-trust-hooks.ps1 -SelfTest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/baseline-harness.sh` `plugin/practice/baselines/fixture-tickets-monorepo.sh` `plugin/practice/baselines/transcripts/a117-fixture.sh` | `sh plugin/practice/scripts/baseline-harness.sh selftest` | The harness and fixtures for skill runs without and with a skill | yes | pass 2026-12-27 | - |
| `plugin/practice/scripts/probe-commands.sh` | `sh plugin/practice/scripts/probe-commands.sh` | Lists which hosts have our command files. It has no pass or fail: exit 0 always | yes | pass 2026-12-27: it ran, and it has no pass or fail of its own | - |
| `plugin/practice/tests/archive-tickets-a205.test.mjs` | `node --test plugin/practice/tests/archive-tickets-a205.test.mjs` | The archive keeps parent and child tickets together | yes | pass 2026-12-27: 4 tests | - |
| `plugin/practice/tests/board-writers-a307.test.mjs` | `node --test plugin/practice/tests/board-writers-a307.test.mjs` | The archive, renumber, title and publish tools hold the board lock and lose no change of another program | yes | pass 2026-12-31: 24 tests in two lanes at the same time (see the head of the file), 8 minutes | A307 |
| `plugin/practice/tests/gemini-pending.test.mjs` | `node --test plugin/practice/tests/gemini-pending.test.mjs` | The Gemini form of skillator-pending | yes | pass 2026-12-27: 1 tests | - |

## Ops board

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/mods/ops-board/ops/package.json` `plugin/mods/ops-board/ops/tests/**` `plugin/mods/ops-board/pi/tests/**` `plugin/mods/ops-board/antigravity/tests/**` | `npm --prefix plugin/mods/ops-board/ops test` | The standalone board, and the Pi and Antigravity hosts: state, drawing, keys, mouse, sessions, messages | yes | pass 2026-12-31: not in one run; at commit c271b5d6 765 of 777 passed on a busy computer in a copy without git. The 12 others passed when their files ran alone; `quota-profile` and `reset` needed longer time limits. After the B75 repair only the changed files, `draw` and `state` ran: all passed. The full suite did not run on that commit | B32 B44 B50 B51 B62 B75 F57 F93 F102 F115 F174 F227 F237 F239 F245 F250 |
| `plugin/mods/ops-board/tests/**` `plugin/mods/ops-board/hooks/lib/orch.test.ts` | `claude plugin test plugin/mods/ops-board` | The board pane in Claude Code, on mounted frames | yes | pass 2026-12-31: 873 tests at commit c271b5d6, in a copy with a limit of 120 seconds. After the B75 repair only `alphabet`, `explorer` and `runs` ran: all passed. The full suite did not run on that commit. At the 5-second limit tests can go past it on a busy computer | A276 B62 B72 B75 F93 F102 F115 F174 F227 F237 F245 F250 F273 |

## Browsers

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `browse-tars/browse-tars.test.mjs` | `node browse-tars/browse-tars.mjs test` | The browse-tars browser: identity, guards, redirects, start and stop, then the five benchmark checks in 20 sessions | yes | pass 2026-12-27: 26 tests and the five checks in 20 of 20 sessions. It needs the built program | A287 |
| `browse-tars/source/**` | `cargo test --manifest-path browse-tars/source/Cargo.toml` | The Rust tests of the browser source and its vendored crates | no: too heavy for a quick pass | not run: it needs a full Rust build | - |
| `plugin/mods/browser-qa/benchmark/*` | `npm --prefix plugin/mods/browser-qa/benchmark run benchmark -- --engine chromium --sessions 4` | Five page checks and timings in Chromium. Add `--engine obscura --obscura <path>` for Obscura | yes | pass 2026-12-27 | - |
| `plugin/mods/browser-qa/benchmark/memory.test.mjs` | `node --test plugin/mods/browser-qa/benchmark/memory.test.mjs` | The memory samples never run a `powershell.exe` from the current folder. Windows only | yes | pass 2026-12-27: 1 test | A287 |
| `plugin/mods/browser-qa/runtime/package.json` `plugin/mods/browser-qa/runtime/runtime.test.mjs` | `npm --prefix plugin/mods/browser-qa/runtime test` | The browser runtime: references, limits, sandbox, no inherited secrets, no other origin or port, no kept download | yes | pass 2026-12-27: 10 tests | F255 |
| `plugin/mods/browser-qa/worker/job.test.mjs` | `node --test plugin/mods/browser-qa/worker/job.test.mjs` | The browser worker: job checks, origin limits, and the files that its image copies | yes | pass 2026-12-27: 5 tests | - |
| `plugin/mods/browser-qa/remote/remote.test.mjs` | `node --test plugin/mods/browser-qa/remote/remote.test.mjs` | The remote browser service: tokens, expiry, clean-up with real browsers, the limit to one origin, CDP clients and who is refused (the real Puppeteer only with `PUPPETEER_CORE`) | yes | pass 2026-12-31: 15 tests | F256 F304 |
| `plugin/mods/browser-qa/remote/cleanup.test.mjs` | `node --test plugin/mods/browser-qa/remote/cleanup.test.mjs` | The remote browser service leaves no browser and no folder when a client, a worker or the service ends early | yes | pass 2026-12-31: 14 tests | F256 |
| `plugin/mods/browser-qa/runtime/multicast.test.mjs` | `node --test plugin/mods/browser-qa/runtime/multicast.test.mjs` | A page with a limit sends no multicast DNS | yes | not run: it works on Linux only | - |

## Tickets, runs and sessions

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/skills/tickets-zordon/scripts/ticket-meta.sh` | `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` | Each board command on a fixture repo (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/tickets-zordon/scripts/ticket-meta.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/ticket-meta.ps1 selftest` | Each board command on a fixture repo (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/tickets-zordon/scripts/pending.sh` | `sh plugin/skills/tickets-zordon/scripts/pending.sh --selftest` | The pending report on a fixture repo (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/tickets-zordon/scripts/pending.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tickets-zordon/scripts/pending.ps1 --selftest` | The pending report on a fixture repo (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/tickets-zordon/scripts/*.test.mjs` | `node --test "plugin/skills/tickets-zordon/scripts/*.test.mjs"` | Shifu, the verify sequence with its page and its texts, the status flow, and the tag and title backfill | yes | pass 2026-12-31: 34 tests | F228 F265 |
| `plugin/skills/tickets-zordon/tests/**` | `node --test "plugin/skills/tickets-zordon/tests/*.test.mjs"` | Ticket intake from files, app tags, the path map of apps, and titles | yes | pass 2026-12-27: 12 tests | F198 |
| `plugin/skills/tickets-zordon/board/test.mjs` | `node --test plugin/skills/tickets-zordon/board/test.mjs` | The script of the web board: groups, filters, links | yes | pass 2026-12-27: 11 tests | - |
| `plugin/skills/tickets-zordon/board/artifact.mjs` | `node plugin/skills/tickets-zordon/board/artifact.mjs --selftest` | The board as one HTML page | yes | pass 2026-12-27 | - |
| `plugin/skills/queue-jarvis/scripts/queue.test.mjs` | `node --test plugin/skills/queue-jarvis/scripts/queue.test.mjs` | The queue: order, rules, gaps, assignments, and each selector alone | yes | pass 2026-12-27: 53 tests | F200 |
| `plugin/skills/relay-morpheus/hooks/relay-morpheus.sh` | `sh plugin/skills/relay-morpheus/hooks/relay-morpheus.sh selftest` | The run file and each relay command (shell port) | yes | pass 2026-12-27 | B71 |
| `plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1 selftest` | The run file and each relay command (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/relay-morpheus/tests/*` | `node --test "plugin/skills/relay-morpheus/tests/*.test.mjs"` | Relay dispatch, leases, gates, reviews, plans and follow-up runs | yes | pass 2026-12-31: 47 tests | A184 B62 F213 |
| `plugin/skills/peers-uhura/scripts/peers.sh` | `sh plugin/skills/peers-uhura/scripts/peers.sh selftest` | The peer bus tests, then the shell launcher | yes | pass 2026-12-27 | F276 |
| `plugin/skills/peers-uhura/scripts/peers.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/peers-uhura/scripts/peers.ps1 selftest` | The peer bus tests, then the PowerShell launcher | yes | pass 2026-12-27 | F276 |
| `plugin/skills/peers-uhura/scripts/*.test.mjs` | `node --test "plugin/skills/peers-uhura/scripts/*.test.mjs"` | The peer bus: leases, messages, trust, hooks and the full scenario for each host | yes | pass 2026-12-27: 95 tests, about 4 minutes | F276 |
| `plugin/skills/shift-cortana/scripts/*.test.mjs` `plugin/skills/shift-cortana/scripts/fixtures/*` | `node --test "plugin/skills/shift-cortana/scripts/*.test.mjs"` | Session shift: arm, quota, order, launch and an end-to-end shift between fake sessions | yes | pass 2026-12-27: 134 tests | - |
| `plugin/skills/wake-cortana/scripts/wake.test.mjs` | `node --test plugin/skills/wake-cortana/scripts/wake.test.mjs` | The timed wake: it starts only below both limits | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/watch-cortana/hooks/selftest.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/selftest.ps1` | The usage watch in both ports, in a temporary home | yes | pass 2026-12-27 | - |
| `plugin/skills/watch-cortana/hooks/agy-quota-selftest.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/agy-quota-selftest.ps1` | Antigravity quota windows | yes | pass 2026-12-27 | - |
| `plugin/skills/watch-cortana/hooks/quota-source-selftest.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/quota-source-selftest.ps1` | The usage watch reads the correct quota source | yes | pass 2026-12-27 | B71 |
| `plugin/skills/watch-cortana/tests/**` | `node --test "plugin/skills/watch-cortana/tests/*.test.mjs"` | Quota refresh and the shift trigger in both ports | yes | pass 2026-12-27 | B51 |
| `plugin/skills/handoff-cortana/tests/**` | `node --test "plugin/skills/handoff-cortana/tests/*.test.mjs"` | A sample handoff answers the questions of a new reader | yes | pass 2026-12-27: 1 tests | - |

## Teams and remote control

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/skills/teams-uhura/scripts/*.test.mjs` | `node --test "plugin/skills/teams-uhura/scripts/*.test.mjs"` | The Teams listener, signatures, inbox and Graph sign-in, on local stubs | yes | pass 2026-12-31: 138 tests. The sign-out test of `graph.test.mjs` is not stable: it accepts one order of two waiting writers, and 3 of 25 runs had the other one | A260 B64 F245 F250 |
| `plugin/skills/teams-uhura/scripts/team.mjs` | `node plugin/skills/teams-uhura/scripts/team.mjs selftest` | The Teams listener, end to end on this computer | yes | pass 2026-12-27: 132 tests | - |
| `plugin/skills/teams-uhura/scripts/setup.sh` | `sh plugin/skills/teams-uhura/scripts/setup.sh --selftest` | The Teams setup with each command stubbed (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/teams-uhura/scripts/setup.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/teams-uhura/scripts/setup.ps1 --selftest` | The Teams setup with each command stubbed (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/teams-uhura/scripts/tests/setup-args.test.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/teams-uhura/scripts/tests/setup-args.test.ps1` | The setup refuses unknown options | yes | pass 2026-12-27 | - |
| `plugin/skills/teams-uhura/scripts/tests/setup-hosting.test.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/teams-uhura/scripts/tests/setup-hosting.test.ps1` | The setup reuses only the correct tunnel and port | yes | pass 2026-12-27 | - |
| `plugin/skills/remote-cerebro/hooks/cerebro-selftest.mjs` `plugin/skills/remote-cerebro/hooks/cerebro-bridge.mjs` `plugin/skills/remote-cerebro/hooks/stubs/**` | `node plugin/skills/remote-cerebro/hooks/cerebro-bridge.mjs selftest` | Remote control of the CLIs, on the stub CLIs and stub tunnels in `stubs/` | yes | pass 2026-12-27 | - |
| `plugin/skills/remote-cerebro/tests/approval.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/approval.test.mjs` | An approval that hides a part of a command says so in its first line | yes | pass 2026-12-31: 5 tests | - |
| `plugin/skills/remote-cerebro/tests/approval-fields.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/approval-fields.test.mjs` | An approval shows each field of the request or names what it hides, and a question with more answers is not answered with the first one | yes | pass 2026-12-31: 33 tests | A312 |
| `plugin/skills/remote-cerebro/tests/last-line.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/last-line.test.mjs` | The last output of a host that ends: a cut last line gives a notice and never the text of a secret | yes | pass 2026-12-31: 13 tests | - |
| `plugin/skills/remote-cerebro/tests/lock.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/lock.test.mjs` | The lock of an arming when the program cannot find out in time who holds it | yes | pass 2026-12-31: 5 tests | A306 |
| `plugin/skills/remote-cerebro/tests/split-secrets.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/split-secrets.test.mjs` | A secret that is split over events or chunks, and the last reply on the attach socket | yes | pass 2026-12-31: 15 tests | - |
| `plugin/skills/remote-cerebro/tests/yaml-xml-secrets.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/yaml-xml-secrets.test.mjs` | Secrets in YAML, XML and other key forms are hidden | yes | pass 2026-12-31: 311 tests | - |
| `plugin/skills/remote-cerebro/tests/utf8-streaming.test.mjs` | `node --test plugin/skills/remote-cerebro/tests/utf8-streaming.test.mjs` | Split UTF-8 characters in the stream, also through the real bridge, attach socket and pi extension, and data after the exit of the child | yes | pass 2026-12-27: 12 tests | - |

## Skills: code, review and build

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/skills/audit-sherlock/scripts/ci-supply-chain-grep.mjs` `plugin/skills/audit-sherlock/scripts/fixtures/**` | `node plugin/skills/audit-sherlock/scripts/ci-supply-chain-grep.mjs --selftest` | Dangerous patterns in CI files, on a bad fixture | yes | pass 2026-12-27 | - |
| `plugin/skills/audit-sherlock/scripts/listener-bind-guard.mjs` | `node plugin/skills/audit-sherlock/scripts/listener-bind-guard.mjs --selftest` | A listener does not bind to the network without a token of 32 bytes | yes | pass 2026-12-31 | F304 |
| `plugin/skills/audit-sherlock/scripts/render-casefile.test.mjs` | `node --test plugin/skills/audit-sherlock/scripts/render-casefile.test.mjs` | The audit report in both formats | yes | pass 2026-12-27: 4 tests | - |
| `plugin/skills/build-jarvis/hooks/feature-route.sh` | `sh plugin/skills/build-jarvis/hooks/feature-route.sh selftest` | The route hook for features (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/build-jarvis/hooks/feature-route.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/build-jarvis/hooks/feature-route.ps1 selftest` | The route hook for features (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/build-jarvis/hooks/grade-gate.sh` | `sh plugin/skills/build-jarvis/hooks/grade-gate.sh selftest` | The grade gate hook (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/build-jarvis/hooks/grade-gate.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/build-jarvis/hooks/grade-gate.ps1 selftest` | The grade gate hook (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/build-jarvis/scripts/mcp-eval.mjs` | `node plugin/skills/build-jarvis/scripts/mcp-eval.mjs selftest` | Ten questions for an MCP server, on a stub transcript | yes | pass 2026-12-27 | - |
| `plugin/skills/code-vader/scripts/code-vader.sh` | `sh plugin/skills/code-vader/scripts/code-vader.sh --selftest` | The diff collector and report form (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/code-vader/scripts/code-vader.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/code-vader/scripts/code-vader.ps1 --selftest` | The diff collector and report form (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/code-vader/tests/selftest-exit.test.mjs` | `node --test plugin/skills/code-vader/tests/selftest-exit.test.mjs` | The selftest above exits nonzero when one of its checks fails, seen from outside | yes | pass 2026-12-27: 2 tests | A191 |
| `plugin/skills/grayskull-power/scripts/codegraph-check.sh` | `sh plugin/skills/grayskull-power/scripts/codegraph-check.sh selftest` | The codegraph coverage check (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/grayskull-power/scripts/codegraph-check.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/grayskull-power/scripts/codegraph-check.ps1 selftest` | The codegraph coverage check (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/grayskull-power/tests/upstream-watch-paths.test.mjs` | `node --test plugin/skills/grayskull-power/tests/upstream-watch-paths.test.mjs` | The upstream watcher paths in the arming text | yes | pass 2026-12-27: 4 tests | - |
| `plugin/skills/live-friday/scripts/run-entries.sh` | `sh plugin/skills/live-friday/scripts/run-entries.sh selftest` | The writer of `.skillator/run.json` (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/live-friday/scripts/run-entries.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/live-friday/scripts/run-entries.ps1 selftest` | The writer of `.skillator/run.json` (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/live-friday/scripts/with-server.mjs` | `node plugin/skills/live-friday/scripts/with-server.mjs selftest` | Start servers, wait for ports, run a command, stop the servers | yes | pass 2026-12-27 | - |
| `plugin/skills/merge-smith/references/reconcile-selftest.sh` | `sh plugin/skills/merge-smith/references/reconcile-selftest.sh` | The merge check for lost changes | yes | pass 2026-12-27 | - |
| `plugin/skills/port-prometheus/scripts/port-plan.mjs` | `node plugin/skills/port-prometheus/scripts/port-plan.mjs --selftest` | The port plan | yes | pass 2026-12-27 | - |
| `plugin/skills/port-prometheus/scripts/port-plan.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/port-prometheus/scripts/port-plan.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/port-prometheus/tests/**` | `node --test "plugin/skills/port-prometheus/tests/*.test.mjs"` | The port plan and its licence gate | yes | pass 2026-12-27: 6 tests | - |
| `plugin/skills/rules-orko/scripts/rules-orko.sh` | `sh plugin/skills/rules-orko/scripts/rules-orko.sh --selftest` | The two rule files (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/rules-orko/scripts/rules-orko.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/rules-orko/scripts/rules-orko.ps1 --selftest` | The two rule files (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/skill-prometheus/scripts/reference-index.mjs` | `node plugin/skills/skill-prometheus/scripts/reference-index.mjs selftest` | The index of reference files | yes | pass 2026-12-27 | - |
| `plugin/skills/skill-prometheus/scripts/trigger-eval.mjs` | `node plugin/skills/skill-prometheus/scripts/trigger-eval.mjs selftest` | The trigger evaluation runner | yes | pass 2026-12-27: 6 tests | - |
| `plugin/skills/*/evals/*.json` | `node plugin/skills/skill-prometheus/scripts/trigger-eval.mjs plugin/skills/skill-prometheus` | The trigger cases of one skill, with a stub in place of the model. Name another folder for another skill | yes | pass 2026-12-27: all 54 skill folders, one run each | - |
| `plugin/skills/skill-prometheus/scripts/trigger-eval.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/skill-prometheus/scripts/trigger-eval.ps1 selftest` | The same runner (PowerShell launcher) | yes | pass 2026-12-27: 6 tests | - |
| `plugin/skills/skill-prometheus/tests/**` | `node --test "plugin/skills/skill-prometheus/tests/*.test.mjs"` | The trigger evaluation and the connector rules | yes | pass 2026-12-30: 20 tests | F288 |
| `plugin/skills/skillator-sync/scripts/skillator-sync.sh` | `sh plugin/skills/skillator-sync/scripts/skillator-sync.sh --selftest` | The sweep of all upstream lists, with a stub fetch (shell port) | yes | pass 2026-12-27 | B71 |
| `plugin/skills/skillator-sync/scripts/skillator-sync.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/skillator-sync/scripts/skillator-sync.ps1 -Selftest` | The sweep of all upstream lists, with a stub fetch (PowerShell port) | yes | pass 2026-12-27 | B71 |
| `plugin/skills/snap-thanos/scripts/snap.sh` | `sh plugin/skills/snap-thanos/scripts/snap.sh selftest` | The disk clean-up: ratings and guards on a fixture repo (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/snap-thanos/scripts/snap.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/snap-thanos/scripts/snap.ps1 selftest` | The disk clean-up: ratings and guards on a fixture repo (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/spec-watson/tests/**` | `node --test "plugin/skills/spec-watson/tests/*.test.mjs"` | A sample spec answers the questions of a new reader | yes | pass 2026-12-27: 12 tests | - |
| `plugin/skills/auto-optimus/tests/auto-optimus.test.mjs` | `node --test plugin/skills/auto-optimus/tests/auto-optimus.test.mjs` | This catalogue check, the closing setting and its command, and the ready list with each doubt that stops a close, and the logs of the three runs and how they are made | yes | pass 2026-12-31: 46 tests | - |
| `plugin/skills/tune-reactor/scripts/regression-verdict.mjs` | `node plugin/skills/tune-reactor/scripts/regression-verdict.mjs --selftest` | The verdict on a before and after measure | yes | pass 2026-12-27 | - |
| `plugin/skills/tune-reactor/scripts/regression-verdict.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tune-reactor/scripts/regression-verdict.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/tune-reactor/tests/**` | `node --test "plugin/skills/tune-reactor/tests/*.test.mjs"` | The verdict on a before and after measure, on its fixture | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/upgrade-reactor/scripts/upgrade-plan.mjs` | `node plugin/skills/upgrade-reactor/scripts/upgrade-plan.mjs --selftest` | The commit plan for an upgrade | yes | pass 2026-12-27 | - |
| `plugin/skills/upgrade-reactor/scripts/upgrade-plan.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/upgrade-reactor/scripts/upgrade-plan.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/upgrade-reactor/tests/**` | `node --test "plugin/skills/upgrade-reactor/tests/*.test.mjs"` | The commit plan for an upgrade, on its fixture | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/deploy-merlin/tests/*` | `node --test "plugin/skills/deploy-merlin/tests/*.test.mjs"` | The incident and runbook rules | yes | pass 2026-12-27: 14 tests | - |
| `plugin/skills/deploy-niyoj/tests/*` `plugin/skills/deploy-niyoj/references/deploy-templates.test.mjs` | `node --test "plugin/skills/deploy-niyoj/tests/*.test.mjs" plugin/skills/deploy-niyoj/references/deploy-templates.test.mjs` | The deploy templates: backup gate, nginx gate, the `envsubst` line in a real shell, no false "Live" | yes | pass 2026-12-27: 19 tests, nginx not installed | A187 |

## Skills: design, writing and media

| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `plugin/skills/a11y-toph/tests/contrast-check.test.mjs` | `node --test plugin/skills/a11y-toph/tests/contrast-check.test.mjs` | Contrast of text over layered colours | yes | pass 2026-12-27: 4 tests | - |
| `plugin/skills/canvas-arwen/scripts/render-loop-selftest.mjs` | `node plugin/skills/canvas-arwen/scripts/render-loop-selftest.mjs --selftest` | Canvas layout checks | yes | pass 2026-12-27 | - |
| `plugin/skills/canvas-arwen/scripts/render-loop-selftest.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/canvas-arwen/scripts/render-loop-selftest.ps1` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/canvas-arwen/tests/*` | `node --test "plugin/skills/canvas-arwen/tests/*.test.mjs"` | The render steps and layout rules | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/clone-odo/scripts/odo.sh` | `sh plugin/skills/clone-odo/scripts/odo.sh selftest` | The entry point of the Python tools (shell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/clone-odo/scripts/odo.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/clone-odo/scripts/odo.ps1 selftest` | The entry point of the Python tools (PowerShell port) | yes | pass 2026-12-27 | - |
| `plugin/skills/clone-odo/scripts/tests/*.py` | `python -m unittest discover -s plugin/skills/clone-odo/scripts/tests` | Parity, image difference, contrast, reviews and name sweep | yes | pass 2026-12-27 | - |
| `plugin/skills/clone-odo/scripts/tests/example-route.test.mjs` `plugin/skills/clone-odo/tests/*` `plugin/skills/clone-odo/templates/e2e.example.spec.ts` | `node --test plugin/skills/clone-odo/scripts/tests/example-route.test.mjs "plugin/skills/clone-odo/tests/*.test.mjs"` | The example end-to-end template, and the review rules | yes | pass 2026-12-27: 10 tests | - |
| `plugin/skills/design-arwen/scripts/gamut-safe-contrast.mjs` | `node plugin/skills/design-arwen/scripts/gamut-safe-contrast.mjs selftest` | Contrast of OKLCH colours that a screen can show | yes | pass 2026-12-27 | - |
| `plugin/skills/design-arwen/scripts/gamut-safe-contrast.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/design-arwen/scripts/gamut-safe-contrast.ps1 selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/design-arwen/tests/*` | `node --test "plugin/skills/design-arwen/tests/*.test.mjs"` | Contrast, the critique and design handoff rules, the rules taken from impeccable, and the obscura row | yes | pass 2026-12-30: 40 tests | A267 F304 |
| `plugin/skills/holo-r2d2/scripts/holo.mjs` | `node plugin/skills/holo-r2d2/scripts/holo.mjs --selftest` | The run page | yes | pass 2026-12-27 | - |
| `plugin/skills/holo-r2d2/scripts/architecture-selftest.mjs` | `node plugin/skills/holo-r2d2/scripts/architecture-selftest.mjs --selftest` | The architecture diagram checks | yes | pass 2026-12-27 | - |
| `plugin/skills/holo-r2d2/scripts/*.test.mjs` `plugin/skills/holo-r2d2/scripts/tests/*` `plugin/skills/holo-r2d2/scripts/fixtures/**` | `node --test "plugin/skills/holo-r2d2/scripts/*.test.mjs" "plugin/skills/holo-r2d2/scripts/tests/*.test.mjs"` | Pages in each format and theme, the decision wizard and saved answers | yes | pass 2026-12-27: 105 tests | - |
| `plugin/skills/reel-arwen/scripts/gate-selftest.mjs` | `node plugin/skills/reel-arwen/scripts/gate-selftest.mjs --selftest` | The render gate for videos: the gate table, the preview, the stop rules | yes | pass 2026-12-27 | F301 |
| `plugin/skills/reel-arwen/scripts/gate-selftest.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/reel-arwen/scripts/gate-selftest.ps1` | The same (PowerShell launcher) | yes | pass 2026-12-27 | F301 |
| `plugin/skills/copy-hermes/scripts/sb7-one-liner-score.mjs` | `node plugin/skills/copy-hermes/scripts/sb7-one-liner-score.mjs --selftest` | The score of a one-line pitch | yes | pass 2026-12-27 | - |
| `plugin/skills/copy-hermes/scripts/sb7-one-liner-score.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/copy-hermes/scripts/sb7-one-liner-score.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/copy-hermes/tests/**` | `node --test "plugin/skills/copy-hermes/tests/*.test.mjs"` | The score of a one-line pitch, on its fixture | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/discover-palantir/scripts/mom-test-score.mjs` | `node plugin/skills/discover-palantir/scripts/mom-test-score.mjs --selftest` | The score of interview questions | yes | pass 2026-12-27 | - |
| `plugin/skills/discover-palantir/scripts/mom-test-score.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/discover-palantir/scripts/mom-test-score.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/discover-palantir/tests/**` | `node --test "plugin/skills/discover-palantir/tests/*.test.mjs"` | The score of interview questions, on its fixture | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/research-palantir/scripts/claim-support-check.mjs` | `node plugin/skills/research-palantir/scripts/claim-support-check.mjs --selftest` | Each claim has a source that supports it | yes | pass 2026-12-27 | - |
| `plugin/skills/research-palantir/scripts/claim-support-check.ps1` | `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/research-palantir/scripts/claim-support-check.ps1 --selftest` | The same (PowerShell launcher) | yes | pass 2026-12-27 | - |
| `plugin/skills/research-palantir/tests/**` | `node --test "plugin/skills/research-palantir/tests/*.test.mjs"` | Each claim has a source that supports it, on its fixture; and the transcript reader | yes | pass 2026-12-27: 15 tests | - |
| `plugin/skills/launch-hermes/scripts/check-ai-crawlers.test.mjs` | `node --test plugin/skills/launch-hermes/scripts/check-ai-crawlers.test.mjs` | The check of `llms.txt` and `robots.txt` | yes | pass 2026-12-27: 2 tests | - |
| `plugin/skills/launch-hermes/tests/*` | `node --test plugin/skills/launch-hermes/tests/skill.test.mjs` | The rules of launch-hermes for captures, targets and publishing, each in its own step, and the places that list the skill | yes | pass 2026-12-31: 4 tests | F209 |
| `plugin/skills/studio-loki/tests/*` | `node --test plugin/skills/studio-loki/tests/skill.test.mjs` | The promises of studio-loki, each in its own stage, its pointer from the old name, and the places that list it | yes | pass 2026-12-31: 11 tests | F330 |
| `plugin/skills/tube-scout-loki/tests/**` | `node --test "plugin/skills/tube-scout-loki/tests/*.test.mjs"` | YouTube search and trends, on saved pages | yes | pass 2026-12-31: 17 tests | - |
| `plugin/skills/tube-write-loki/tests/**` | `node --test "plugin/skills/tube-write-loki/tests/*.test.mjs"` | The title check | yes | pass 2026-12-27: 12 tests | - |
| `plugin/skills/tube-cut-loki/tests/**` | `node --test "plugin/skills/tube-cut-loki/tests/*.test.mjs"` | Cuts, chapters and Shorts from a transcript | yes | pass 2026-12-27: 27 tests | - |
| `plugin/skills/insta-scout-loki/tests/**` | `node --test "plugin/skills/insta-scout-loki/tests/*.test.mjs"` | Instagram numbers with both Meta logins, on a stub API | yes | pass 2026-12-31: 22 tests | A316 |
| `plugin/skills/insta-write-loki/tests/**` | `node --test "plugin/skills/insta-write-loki/tests/*.test.mjs"` | The caption check | yes | pass 2026-12-27: 13 tests | - |
| `plugin/skills/insta-cut-loki/tests/**` | `node --test "plugin/skills/insta-cut-loki/tests/*.test.mjs"` | Reels from a transcript | yes | pass 2026-12-27: 15 tests | - |
| `plugin/skills/insta-draw-loki/tests/**` | `node --test "plugin/skills/insta-draw-loki/tests/*.test.mjs"` | Image posts and slides, drawn in an installed browser with no network | yes | pass 2026-12-27: one earlier run on a busy computer failed, because a temporary browser profile was left | - |
| `plugin/skills/reply-studio-loki/tests/**` | `node --test "plugin/skills/reply-studio-loki/tests/*.test.mjs"` | One private message for each comment with the keyword, also after a crash; nothing before the yes. With both Meta logins, on a stub | yes | pass 2026-12-31: 49 tests | F331 |

## Files that only look like tests

| Not a test program | Reason |
|---|---|
| `plugin/skills/auto-optimus/scripts/auto-optimus.mjs` | It searches for the word self-test. Its tests are in the row above |
| `.skillator/*.workflow.js` | A saved relay workflow whose prompts name self-tests |
| `plugin/practice/scripts/prose-lint.*` | A linter for one file that you name. `prose-lint.test.mjs` tests it |
| `plugin/skills/clone-odo/scripts/parity.py` | A tool of the skill. `test_parity.py` tests it |
| `plugin/skills/insta-write-loki/scripts/caption-check.*` `plugin/skills/tube-write-loki/scripts/title-check.*` `plugin/skills/launch-hermes/scripts/check-ai-crawlers.*` | Tools that check the text or site of a user. The tests of each skill are in the catalogue |
| `plugin/mods/ops-board/hooks/lib/team.ts` `plugin/skills/remote-cerebro/hooks/cerebro-core.mjs` `plugin/skills/remote-cerebro/hooks/pi-cerebro.ts` `plugin/skills/remote-cerebro/hooks/cerebro.sh` `plugin/skills/remote-cerebro/hooks/cerebro.ps1` `plugin/skills/watch-cortana/hooks/usage-watch.sh` | Product code. A comment names the self-test that covers it |
