grade: architectural · critical yes (auth: it starts sessions under other profiles' credentials; concurrency: several sessions hand work to each other) · design deep=fable · build build=opus · verify deep=fable, held · ceremony full · ui none · mode per-task (asked) · usage 5h 14% · tiers: defaults

# F279 - shift-cortana: hand the work across profiles and live sessions

```
PLATFORM:     claude-code (Windows 11, Git Bash)
GRADE:        (line 1, verbatim)
DESIGN_MODEL: fable
BUILD_MODEL:  opus (every task)
```

Ticket: TICKETS.md `F279 —` (re-read 2026-12-13, incl. the owner's Peers-pane addition).
Owner words, verbatim: "can we have a skill where the user defines the sequence of profiles
plus users on teams we can ensure whenever a 7days limit is at 96% he initiates a handover to
other profiles starts the session under the profile connects to it via peers-uhura and hands
over the work and continues; also when multiple sessions are running one of them acts as
orchestrator and hands over work to others so 5 hours / 7 days limits are handled better".
Addition: "in peers pane have one click handover options where a simple message like handover
this session work to xxxxx goes".

Note on the grade line: it says `ui none`, but the owner's additions bring two UI tasks (T10,
the ops-board Peers tab hand-over Button; T12, the shift-armed toast/band line and the Shift
off button). Both are small controls in existing surfaces, same pattern as the quick row and
the watchdog line; the grade line is kept verbatim as instructed and T10/T12 carry their own
UI spec.

Revision 2 (2026-12-13): owner answers Q1-Q6 (wizard round 1) applied - visible-window
launch (Q1), Relay run as orchestrator pool with a run.md concurrency design (Q4), plain +
visible arming with a 7-day expiry and a Shift off button (Q5); Q2, Q3, Q6 as designed.
New tasks T11 (relay-morpheus stage assignment) and T12 (ops-board shift state + Shift off).

## REQUIREMENTS

Ids are stable; never renumbered.

- R1. The owner defines an ordered sequence of targets in one per-user file outside every repo: own profiles (by name, as `ops --status` discovers them) and teammates (by team.md handle).
- R2. With shift armed for a repo, a session whose 7-day usage reaches 96% (`CLAUDE_USAGE_SHIFT_PCT`) gets a `SHIFT NOW` order instead of nothing; the 97% `HANDOFF NOW` stays the hard stop and fires when shift is unarmed, already done, or failed.
- R3. The SHIFT order drains agents, syncs the board and writes the handoff doc (the existing three steps) before any handover.
- R4. The shifter picks the first target in sequence order that has headroom (5h and 7d both at most 85%, `SKILLATOR_SHIFT_MAX_PCT`), reading each profile's quota the way the ops board does; a profile whose quota cannot be read is skipped, never launched.
- R5. Before launching, the shifter prefers an idle live peer session of the same owner with headroom (no launch, no new quota spend).
- R6. Launch: a fresh, interactive Claude Code session under `CLAUDE_CONFIG_DIR=<profile dir>` or Codex session under `CODEX_HOME=<profile dir>`, in the same repo, with a fixed resume prompt, in a new visible terminal window (Windows: `wt.exe` new tab, else `start`; macOS: Terminal.app; Linux: the ruled terminal list); with no usable terminal it degrades to a headless launch and prints a note saying so. Other CLIs are not launch targets in v1. (Q1)
- R7. The launched session's peer code and owner are fixed before launch, so the shifter can find it in `peers who` and the board/owner checks hold.
- R8. The shifter waits for the target's presence in peers-uhura (timeout); presence is the only launch proof (a window gives no pid). A window that never appears is reported to the owner, never killed; its profile stays locked for the lock's lifetime and the next target is tried. A late-appearing session finds nothing on its queue and does no work. (Q1)
- R9. Before the peer handoff message, every handed ticket is put on the receiver's queue mechanically: `[owner:]` is the receiving session's owner and `[working:]` is the receiver (ticket-meta claim/handoff under the board lock).
- R10. The shifter sends one `handoff` peer message per ticket (or one note when no ticket) and waits for a `reply` from the receiver with `re` = that message id and text starting `accepted`.
- R11. Every failure branch ends in a defined fallback: wake-cortana handoff if armed, else stop and tell the owner; no branch leaves the session silently running at 96-97%.
- R12. Idempotent and race-free: one shift per session (`.shift.done`), one in-flight launch per target profile (lock), and a ticket can be handed only by its current worker (ticket-meta's EXPECTED_WORKER), so two sessions shifting at once cannot both take one ticket.
- R13. A teammate target only gets an OFFER over teams-uhura; nothing is started under a teammate's credentials and nothing is assigned to a teammate without the owner's word.
- R14. Only profiles the owner lists are used; the skill states that it does not route around any provider's terms, and `shift on` / `doctor` print that statement.
- R15. Peer text stays data: the receiver accepts on its own only a handoff of a ticket on its owner's queue (coord rule); the launched session's instruction comes from the owner-armed launch prompt, not from peer text.
- R16. At 5h >= 96% with shift armed, the session may hand its work to an idle live peer only (no launch); with none, the existing 5h HANDOFF NOW pause stands.
- R17. With orchestration on, exactly one live session (deterministic election) distributes the owner's named ticket pool to idle live sessions by most headroom; when it goes away the next one takes over without a human step.
- R18. The orchestrator reads per-profile quota (peers live record carries the session's profile dir; quota is per profile), and never moves a ticket another session is working.
- R19. Machine watchdog holds (`.skillator/watchdog.hold` without `watchdog.off`) prevent any launch.
- R20. `shift status` shows the last job's state, target, and resume line; every job keeps a log in the git dir.
- R21. Ops-board Peers tab: each live peer row except (you) has a `hand over` Button; press -> y/n confirm -> on yes the pane submits to this session exactly `handover this session work to @<code>`; cancel submits nothing. The mod writes no peer file.
- R22. That phrase routes to shift-cortana, which runs the same protocol with the target fixed to `@<code>` (no pick, no launch).
- R23. The standalone ops app (no session to type into) shows a hint line with the exact phrase to type in the session that hands over.
- R24. The orchestrator may take a Relay run as its pool (`orchestrate on --run RUN-x`): it hands out the run's startable stages to idle live sessions by headroom. relay-morpheus stays the only writer of the run file (every write through its script under its run lock); a stage is handed by a stage assignment in the run file plus a peers message; only the assignee can dispatch an assigned stage; only the run's driver lands (merges and marks `x`). (Q4)
- R25. Any session can arm (`shift on`), and arming is always visible: an ops-board toast and band line `shift armed by @<code>`, a line in the shift log, and a 7-day expiry after which the repo is unarmed until re-armed. (Q5)
- R26. A Shift off button on the ops board (pane and standalone ops app) disarms in one press by running the skill's `shift.mjs off` through the mod's fixed call table; `shift off` from any session does the same. The board never writes the arm file itself. (Q5)

## GOAL

When a session nears its 7-day (or 5-hour) limit, its work moves - with the board, the handoff doc and the peer channel as the record - to a session of the owner's own that still has quota: an idle live peer first, else a fresh session launched under the next listed profile, confirmed on peers-uhura and accepted before the old session stops; with several live sessions one of them hands out the owner's named tickets or a Relay run's stages by headroom; arming is visible on the ops board and expires after 7 days, and one press disarms it; teammates are only ever offered work.

## APPROACHES

- A1. **Extend watch-cortana + wake-cortana in place.** Add the 96% branch to usage-watch and teach wake.mjs Claude launches, profile sequences and peers. Least new surface, but wake-cortana's contract is "same profile, wait for quota, one armed run"; overloading it with pick/presence/accept/orchestration makes one 200-line script a state machine with two meanings and breaks its tests' premise. Tradeoff: fewer files, muddier ownership.
- A2. **New skill `shift-cortana` with its own scripts, hooked into watch-cortana's order and reusing peers-uhura / ticket-meta / handoff-cortana / teams-uhura / wake-cortana as they are.** usage-watch only emits a new order; a node script runs the protocol as a detached worker (no tokens while waiting), the orchestrator is a rate-limited tick in the existing peers Stop hook. Tradeoff: a new skill and ~5 small modules; every bus, board and launch rule is reused, not re-made.
- A3. **Orchestrator-first daemon.** One long-lived background process per machine watches all profiles' quota and all live sessions and moves work centrally. Best global picture, but it is a second bus and a new always-on process with machine-wide authority, it survives nothing the owner can see, and its decisions are not any session's owner's word. Tradeoff: most power, worst trust story.

## CHOSEN

A2 - a new `shift-cortana` skill: watch-cortana emits `SHIFT NOW` at 96% when the repo is armed (any session arms, always visibly, for 7 days; the ops board shows it and disarms in one press), a detached node worker runs a pick -> (live peer | launch in a new visible terminal window) -> presence (the only launch proof; a no-show is reported, never killed) -> board move -> peer handoff -> accept state machine over peers-uhura and ticket-meta, falls back to wake-cortana or a stop, and an opt-in orchestrator tick in the peers Stop hook hands the owner's named tickets - or a Relay run's stages, through new relay-morpheus stage assignments that keep relay-morpheus the only run-file writer and the run's driver the only lander - to idle sessions by headroom.

## DESIGN

### 1. Name and hook point

`shift-cortana` (`<verb>-<character>`, the cortana family: watch -> handoff -> resume -> wake -> shift). Directory `plugin/skills/shift-cortana/` with `SKILL.md` and `scripts/` (`sequence.mjs`, `arm.mjs`, `quota.mjs`, `launch.mjs`, `shift.mjs`, `orchestrate.mjs`, tests). It hooks in at exactly one place for the trigger: usage-watch's `check` and `gate` (sh and ps1) emit a `SHIFT NOW` order when armed (section 4). Two other skills/mods read or drive it through fixed entry points: relay-morpheus gains stage assignment commands the orchestrator calls (section 11b), and the ops board reads the arm file and runs `shift.mjs off` (section 12b). Triggers in the SKILL description: "shift", "hand over to another profile", "handover this session work to @<code>", "hand this session's work to @<code>", "orchestrate the sessions", "/shift-cortana".

### 2. The sequence file (per user)

`~/.skillator/shift` - plain text, never in a repo (it names profiles, which map to paths). Absent or empty = no own-profile targets (shift can still hand to live peers).

```
# shift-cortana sequence: first line first. profile <name> | team @<handle>
# Each profile line is the owner's statement that this profile is theirs to use under its provider's terms.
profile claude-work1
profile codex-work
team @asha
```

- `profile <name>`: `<name>` is a profile name as `discover(home)` yields it (mods/ops-board/ops/status.ts: `~/.claude`, `~/.claude-*`, `~/.codex*`, ..., then `~/.skillator/profiles` renames/adds/hides). Resolved to `{name, cli, dir}`. Unknown name -> `doctor` reports `unknown profile <name>` and the line is skipped. A hidden (`-`) profile cannot be listed.
- `team @<handle>`: must be on `.skillator/team.md` of the repo being shifted (checked at use, per repo); else skipped with a log line.
- Blank and `#` lines ignored; any other line is a `doctor` error and is skipped (fail soft: a bad line never stops a shift).
- Override path for tests: `SKILLATOR_SHIFT_FILE`.
- `discover` is ported to `sequence.mjs` (same KINDS table and profiles-file rule as status.ts; status.ts is TS shipped with the mod, so not importable from a skill - same reason peers.ts copies peers.mjs). A parity test feeds both the same fixture home. `ponytail:` marker on the copy naming status.ts.

### 3. Reading a profile's quota

`quota.mjs readProfile(p)` runs `usage-watch.sh level` (POSIX) / `usage-watch.ps1 -Mode level` (win32) with the ops board's `readerEnv(p)` (copied: strip session ids, set `SKILLATOR_CLI`, `SKILLATOR_PROFILE_DIR`, `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, the `.ops-status-none` decoys), timeout 20 s, and parses `src= 5h= 7d=`. Result `{five, seven, src, note}`; `five`/`seven` are numbers or `null`.

- **Unknown** (no `src`, `src=none`, both windows `-`, timeout): the profile is ineligible, logged `quota unknown: <note>`. It is never launched on a guess.
- **Stale is safe**: `level` serves a quota cache up to 3 h old; an idle profile's real usage only falls while it sits (windows reset), so a stale reading overstates use. A profile in use by a live session is read the same way, through its own cache.
- **Eligible**: `five <= MAX && seven <= MAX`, `MAX = SKILLATOR_SHIFT_MAX_PCT` (default 85). A missing 5h with a known 7d counts as 5h 0 (Codex accounts may report one window).
- **Headroom** (for ranking live peers and the orchestrator): `h = MAX - max(five, seven)`; eligible iff `h >= 0`.
- quota-policy (`WEEKLY_CAP` 90) still governs whether a refresh may spend a paid turn; shift never forces a paid read.

### 4. Trigger: thresholds and coexistence

| 7d | 5h | shift armed (repo) | order |
|---|---|---|---|
| < 96 | < 96 | any | ok line (unchanged) |
| >= 96, no `.shift.done` | any | yes | `SHIFT NOW (<src> 7-day <wk>%)` - full shift |
| < 96 | >= 96, no `.shift.done` | yes | `SHIFT NOW (<src> 5-hour <pct>%) live-only` |
| >= 97 | any | no, or `.shift.done` exists | `HANDOFF NOW` weekly (unchanged, step 4 included) |
| 96 | any | no | ok line (unchanged - the 97% rule is untouched for unarmed repos) |
| < 97 | >= 96 | no, or `.shift.done` | `HANDOFF NOW` (unchanged) |

- Shift fires at 96 so the handover (a node worker, no model tokens) completes before the 97 stop; if 7d jumps past 97 between checks and shift is armed and not done, the SHIFT order fires at 97 too - a shift worker spends no quota, and the SHIFT order already contains the three preserve steps, so the 97% rule ("stop all agents and create a handoff") is fully met.
- `.shift.done` (`$dir/$key.shift.done` beside `.done` / `.weekly.done`) makes it once per session. A failed shift leaves `.shift.done`, so the next check at >= 97 gives the normal weekly HANDOFF NOW.
- "Armed" = the file `<git common dir>/skillator/shift-cortana/on` exists, its mtime is less than 7 days old, and `SKILLATOR_SHIFT != off` (section 4b). usage-watch resolves the common dir (`git rev-parse --git-common-dir`) only when a value is already over 96, so normal checks spawn nothing new; the age test is `find <on> -mtime -7` (sh) / `LastWriteTime` (ps1) - no JSON parse in the shell.
- `CLAUDE_USAGE_SHIFT_PCT` default 96, applies to both windows; invalid -> 96.
- grayskull's standing rule (arming.md template) gains one clause: "with shift-cortana armed, 96% starts the shift (SHIFT NOW); 97% remains the stop".

SHIFT NOW order text (7d; the 5h one adds `--live-only` and "if it fails, stop as a 5-hour pause"):

> Usage has reached <wk>% of the 7-day limit and shift-cortana is armed. In order: (1) drain agents ... [verbatim step 1]; (2) sync TICKETS.md ... [verbatim step 2]; (3) invoke skillator:handoff-cortana ... [verbatim step 3]; if a Relay run is active, add a `Ruling: shift at <wk>%` line to its run file per relay-morpheus before step 4; (4) run `node <shift-cortana>/scripts/shift.mjs go --handoff <path> [--run RUN-xxxx]` with a 600000 ms tool timeout and report its last line. `shift: handed ... to @<code>` -> stop; the work continues there. `shift: failed ...` -> do what its `fallback:` line says. Do not start new work.

### 4b. Arming: plain, visible, expiring (Q5, R25, R26)

- `shift on` (any session; no real-terminal gate) writes `on` (temp+rename) as `{"v":1,"by":"@<code>","at":"<iso>","expires":"<iso at+7d>"}`, appends `<iso> armed by @<code> until <iso>` to the shift log, and prints the TERMS statement plus `shift armed by @<code> until <date> - visible on the ops board; shift off (or the board's Shift off button) disarms`. Re-arming rewrites the file (fresh mtime, fresh 7 days) and logs `re-armed`. `by` is this session's code (peers whoAmI); no code -> `by: "@unknown"` and the arm still happens (visibility rests on the board, not on the code).
- Expiry: armed iff `on` exists and mtime is under 7 days (usage-watch and `arm.mjs armed()` use the same rule; `expires` in the JSON is for display only and is never trusted over mtime). An expired `on` is left in place (the board shows `shift expired - re-arm with shift on`); `shift status` and the next `shift on`/`off` log `expired` once.
- `shift off [--by <who>]` deletes `on` (absent -> `shift: not armed`, exit 0) and logs `<iso> disarmed by <who>` (`who` = `@<code>`, or `ops-board` from the button). There is no `off` file any more: disarm is the absence of `on`. An in-flight job is not cancelled by `off` (it was started while armed); only new SHIFT orders stop.
- The shift log is `<common>/skillator/shift-cortana/log` - one line per arm/re-arm/disarm/expiry and per job start/end (`<iso> job <gen> <state> <result line>`); `shift status` prints its last 10 lines. This is "the handoff log" of the owner's answer.
- Visibility on the board: T12 (section 12b).

### 5. Data model

All machine state is in the git dir (no commit or pull carries it):

`<common>/skillator/shift-cortana/`
- `on` - repo arm, JSON `{v, by, at, expires}`; armed iff present and mtime < 7 days (section 4b). Default unarmed.
- `log` - the shift log (section 4b).
- `jobs/<gen>.json` - one job, written temp+rename:
```json
{"v":1,"gen":"<uuid>","from":"cc-o0kb","owner":"@sher","repo":"C:/tools/Projects/skillator2",
 "handoff":"C:/tools/Projects/skillator2/docs/handoffs/2026-12-13-x.md","run":"RUN-0042",
 "tickets":["F279"],"mode":"full|live-only|to","to_fixed":null,
 "state":"PICK","target":null,"attempts":[{"kind":"peer|profile|team","name":"claude-work1","code":"cc-ab12","result":"no-presence","at":"..."}],
 "msgs":{"F279":"p-..."},"launch":{"how":"window|headless","via":"wt|start|terminal-app|x-terminal-emulator|...","code":"cc-ab12","script":"jobs/<gen>.launch.cmd"},"resume":null,"fallback":null,
 "started_at":"...","updated_at":"...","deadline":"..."}
```
- `jobs/<gen>.log` - append-only, one line per transition.
- `last` - the newest `gen` (what `status` reads).
- `jobs/<gen>.launch.cmd` (win32) / `jobs/<gen>.launch.sh` (POSIX) - the per-launch wrapper the window runs (section 7); deleted when the job is final.
- `target-<sha1(profile dir key)[0..12]>.lock/` - mkdir lock, `owner.json` inside `{gen, at, code}`; stale after 20 min. A no-show window keeps it until stale (no second window into that profile meanwhile).
- `orchestrate.json` - `{"v":2,"pool":{"kind":"tickets","ids":["F12","F13"]} | {"kind":"run","run":"RUN-0042"},"assigned":{"F12":{"to":"cc-ab12","at":"..."}, "RUN-0042#66":{"to":"cc-ab12","at":"..."}},"on_by":"cc-o0kb","at":"...","quota":{...}}`. For a run pool `assigned` is a cache only; the run file's `assigned:` lines are the truth (section 11b).
- `tick.stamp` - mtime = last orchestrator tick.

peers live record (`live/<code>.json`) gains one optional key `profile_dir` (string, forward slashes, <= 300 chars, absolute, no control chars; or `null`), written by `beat` from the session env: `CLAUDE_CONFIG_DIR` (else `~/.claude`) for host claude, `CODEX_HOME` (else `~/.codex`) for codex, `SKILLATOR_PROFILE_DIR` for others, else `null`. It is a peer's word: readers use it only after it matches (key compare) a profile from `discover(home)`; otherwise the session counts as "profile unknown" and is never a target. Old records without it read as `null` (back-compatible both ways; ops-board `parsePeerLive` ignores unknown keys - T1 proves it).

### 6. The handover protocol (state machine)

`shift.mjs go --handoff <md> [--run RUN-x] [--ticket ID]... [--live-only] [--to @code] [--wait]`:
validates (handoff is a `.md` inside the repo, like wake.mjs `within`; run id `^RUN-\d{4,}$`; ticket ids by ticket-meta's rule; `--to` by CODE_RE), resolves `from` = this session's code (peers whoAmI; none -> `shift: failed no session code - fallback: stop`), collects tickets = `--ticket` ids, else every TICKETS.md row whose `[working: <from>]` matches (read-only), takes the per-repo command lock, writes `jobs/<gen>.json` state `ARMED`, spawns `shift.mjs worker <repo> <gen>` detached (stdio to the job log), then (always, `--wait` is the default for `go`) polls the job file every 2 s for up to 540 s and prints the result line. If the poll window ends first: `shift: pending <state> - see shift status` (the worker keeps going; the session stops as the order says).

Worker transitions (each written to the job file before acting; `deadline` = start + 15 min overall):

```
ARMED
 -> HOLD?        watchdog held (wake.mjs rule) -> FAILED(held)              [launch-only; live peers still allowed]
 -> PICK         candidates in order:
                   mode `to`:        [the fixed @code] only
                   else:             idle live peers (same verified owner, profile_dir resolved,
                                     headroom >= 0, live.ticket null, not from), by headroom desc, code asc
                                     then (mode full only) sequence lines in order:
                                       profile -> eligible per section 3, launchable cli (claude|codex),
                                                  not the from-session's own profile, target lock free
                                       team    -> OFFER (section 8), recorded, continue the walk
                 none left -> FAILED(no-target)
 -> LAUNCH       (profile candidates) take target lock; pre-mint identity (section 7); write the B owner
                 file (ticket-meta iam <owner> in B's env); write the launch wrapper; open the window via
                 launch.mjs (or headless when no terminal - section 7); record `launch` (no pid is kept).
                 opener error (wt/start/osascript exit != 0, or spawn error) -> attempt result
                 `launch-failed`, release lock, back to PICK (next candidate)
 -> PRESENCE     poll peers live/<B>.json every 3 s until live (state live, fresh under F278's 60 s beat)
                 - timeout 180 s (SKILLATOR_SHIFT_PRESENCE_S). Presence is the launch proof.
                 Timeout -> NOTHING is killed: result `no-presence`, one report line to the job log and to
                 the result (`window for <profile> (@B) did not appear on peers in 180 s - not killed;
                 close it if it is open`), the target lock is KEPT (stale after 20 min), back to PICK.
                 Max 2 launches per job. B appearing later finds no ticket [working: B] and no stage
                 assigned to B, so its prompt makes it say so and stop (section 7 prompt).
                 (live-peer candidates skip LAUNCH; PRESENCE = re-check it is still live and idle)
 -> BOARD        per ticket, as `from` (SKILLATOR_SESSION=@from), under ticket-meta's board lock:
                   no [owner:] and team file present -> `ticket-meta claim <ID>` (owner = me = B's owner)
                   [owner:] != B's verified owner -> ticket dropped from the handover, logged
                   `ticket-meta handoff <ID> <B>` (refused if [working:] is no longer `from`) -> dropped, logged
                 zero tickets left of >= 1 asked -> FAILED(board) (B, if launched, keeps the handoff doc via its prompt)
 -> SEND         per ticket: `peers send @B handoff --ticket <ID> --file <tmp>` (text: section 9); no ticket:
                 one `peers send @B note --file <tmp>`. Record message ids.
 -> ACCEPT       poll `peers.mjs` bus (read-only scan, not `inbox` - no read-marker side effect) for a record
                 from @B, kind `reply`, `re` = a sent id, text starting `accepted` - timeout 300 s
                 (SKILLATOR_SHIFT_ACCEPT_S). Every sent id accepted -> DONE. Timeout -> UNCONFIRMED.
 -> DONE         `shift: handed <IDs|work> to @B (<profile|live peer>)`; resume line recorded:
                 claude: `CLAUDE_CONFIG_DIR=<dir> claude --resume <uuid>`; codex: `CODEX_HOME=<dir> codex resume --last`.
                 `peers end` as @from (the stopping session leaves the channel). Release lock.
 -> UNCONFIRMED  B is live, holds [working:], never said accepted. Nothing is reverted (B may be mid-start,
                 and reverting would race it). `shift: unconfirmed @B holds <IDs> - fallback: tell the owner`.
 -> FAILED(x)    fallback chosen once: wake-cortana armed for --run and its arm matches -> run
                 `wake.mjs handoff <RUN> <handoff>` and print `fallback: wake-cortana waits for quota on this
                 profile`; else `fallback: stop and tell the owner (handoff at <path>)`. Every
                 `no-presence` report line is repeated above the result line so the owner sees it.
```

With `--run RUN-x` on a shift (the from-session drives that run), BOARD also hands the run: the shifter calls `relay-morpheus.sh RUN-x chain drive --driver @B --from @from` (T11) so B is the run's driver before the peer message; refused (another fresh driver) -> the run is left as is and logged; the tickets still move.

Idempotence and races:
- Once per session: `.shift.done` (usage-watch) plus `go` refusing a second job whose `from` matches a non-final job (`shift: a shift from @from is in flight (<gen>)`).
- Two sessions shifting at once: each walks the sequence; the target lock makes the second skip a profile already being launched into (it takes the next one; if none, the live-peer pass may then pick the first one's freshly-live B only if B is idle - B is not idle once it holds [working:], so no double load).
- Same ticket: `ticket-meta handoff` checks EXPECTED_WORKER under the board lock - only the current worker can move it; the loser drops the ticket.
- Worker crash/reboot: the job stays in its last state; `shift status` shows it; `go` treats a job not updated for 20 min as final (`stale`). The launched B (if any) is a normal session with [working:] and keeps working.
- Re-running `go` after a FAILED/stale job starts a new generation; already-moved tickets are found by their [working:] and are not moved twice.

### 7. Launch per host (`launch.mjs`)

`launchSpec(profile, {repo, prompt, env, uuid, rand, platform, which})` -> `{cli, argv, env, code, sid, identityEnv, wrapper:{path, text}, opener:{cmd, args}|null, how:'window'|'headless'}`; `launch(spec)` writes the wrapper, then runs the opener (window) or the headless command, and resolves `{how, via}` - never a pid.

Visible window (Q1). The new session is interactive (the owner can watch and answer its permission prompts):

| cli | session command (inside the wrapper) | identity | env (set by the wrapper) | v1 |
|---|---|---|---|---|
| claude | `claude --session-id <uuid> "<prompt>"` (interactive with a first prompt) | `uuid = randomUUID()`; code `cc-` + sessionCode(uuid) (peers.mjs export) - hooks and ticket-meta derive the same code from `CLAUDE_CODE_SESSION_ID` | `CLAUDE_CONFIG_DIR=<dir>`; unset `CLAUDE_CODE_SESSION_ID`, `SKILLATOR_SESSION`, `CODEX_*`, `CLAUDECODE` | yes |
| codex | `codex "<prompt>"` (executable as wake.mjs picks: `codex-<profile>` else `codex`) | `SKILLATOR_SESSION=@cx-<4 random base36>` (thread id is unknown in advance; whoAmI and ticket-meta both honour SKILLATOR_SESSION first) | `CODEX_HOME=<dir>`, `SKILLATOR_SESSION=@cx-xxxx`; unset `CLAUDE_*` session vars | yes |
| agy, cursor, pi, opencode, gemini, muse, grok | - | - | - | no: `doctor` says `launch unsupported (v1)`; PICK skips them |

- Why a wrapper: `wt.exe` hands the command line to the already-running Windows Terminal process, whose environment the new tab inherits - not the caller's - so `CLAUDE_CONFIG_DIR` passed in the spawn env would be lost. The wrapper `jobs/<gen>.launch.cmd` (win32: `@echo off`, `set "VAR=value"` lines, `set VAR=` to unset, `cd /d "<repo>"`, the session command) or `jobs/<gen>.launch.sh` (POSIX: `export`/`unset`, `cd`, `exec` the session command) carries env, cwd and command itself. Only validated values are written into it (profile dir from `discover`, repo path, uuid/code, the PROMPT text) with `"`, `%`, `^`, `&`, `|`, `<`, `>`, `!`, `$`, backtick refused rather than escaped (the session command is double-quoted in both wrappers; the fixed template contains none of them - PROMPT's interpolations are ids and paths that never contain them; a path that does -> `launch-failed: unsafe path`).
- Opener by platform (resolved once per launch; `which` injectable for tests):
  - win32: `wt.exe` on PATH -> `wt.exe -w new new-tab --title "shift @<code>" -d "<repo>" cmd /k "<wrapper>"`; else `cmd.exe /c start "shift @<code>" cmd /k "<wrapper>"`. Both return at once; exit != 0 -> `launch-failed`.
  - darwin: `osascript -e 'tell application "Terminal" to do script "sh <wrapper>"'` (Terminal.app ships with macOS); osascript exit != 0 (no GUI login, e.g. over SSH) -> headless.
  - linux: `SKILLATOR_SHIFT_TERMINAL` if set (a command prefix, e.g. `kitty --`), else the first on PATH of `x-terminal-emulator -e`, `gnome-terminal --`, `konsole -e`, `xterm -e`; with no `DISPLAY` and no `WAYLAND_DISPLAY`, or none found -> headless.
- Headless degrade: `claude -p --session-id <uuid> "<prompt>"` / `codex exec "<prompt>"`, spawned detached with the same env, stdout/stderr to `jobs/<gen>.child.log`, `windowsHide`; the result and the job log carry `note: no terminal window available (<reason>) - launched headless; watch it with shift status / peers who`. Headless is a platform fallback only, never chosen on Windows when the opener succeeded. Its pid is not kept either: the no-show rule (report, never kill) is the same for both.
- A no-show window is never killed: the shifter cannot know which process to kill (wt/start/Terminal own it) and the owner may be looking at it. Its worst case is a session that appears late, under its own profile, with nothing on its queue (prompt guard below).

- Owner file before launch: `ticket-meta iam <owner>` run with B's identity env (claude: `CLAUDE_CODE_SESSION_ID=<uuid>`, no `SKILLATOR_SESSION`; codex: `SKILLATOR_SESSION=@cx-xxxx`), so line 2 of `.skillator/sessions/<code>.owner` equals the sid peers.mjs will compute and B's owner shows verified. This is an owner-armed local process writing the owner's own identity for a session it is minting, under the same person's handle.
- Prompt (fixed template, only validated ids/paths interpolated):
  `Shift handover from @<from> (skillator:shift-cortana). First run: node <peers.mjs> beat. Run node <peers.mjs> inbox; for each handoff of a ticket that is on your owner's queue, reply: node <peers.mjs> send @<from> reply --re <id> --ticket <ID> --text accepted. If no ticket in TICKETS.md is [working: <your code>]<if run: " and relay-morpheus <RUN> chain status does not name you as driver">, say: shift: nothing was handed to me - and stop - do no other work. Otherwise <if run: "resume <RUN> from its Relay Morpheus run record" else "execute the handoff <path> with skillator:resume-cortana">. Run the usage-watch check before each non-trivial step.`
  The guard sentence is what makes a late (no-show-then-appears) window harmless: its tickets moved to the next candidate, so it stops.
- Permissions: the profile's own settings; never `--dangerously-skip-permissions` or a Codex bypass flag. In a window the owner answers prompts; in the headless degrade a denied tool is the owner's permission choice, reported by B.
- Headless watch gap (degrade path only; an interactive window has the statusline probe): `claude -p` has no statusline, so its probe never records rate limits. T6 makes `check`/`level` fall back to the profile's `quota-cache.json` when a Claude session has no fresh flag file (today `read_cache` returns early whenever `CLAUDE_CODE_SESSION_ID` is set), and the prompt tells B to run `check` before each step - the same mechanism the other hosts use.
- Watchdog: before LAUNCH, `held()` exactly as wake.mjs (`<repo>/${RELAY_DIR:-.skillator}/watchdog.hold` and no `watchdog.off`) -> no launch (live-peer handover is still allowed: it starts nothing).
- Tests: `SKILLATOR_SHIFT_LAUNCHER=<path to node script>` replaces the opener: instead of a window, `node <script> <cli> <code> <sid>` is spawned detached with the env the wrapper would set (`how: 'window'`, `via: 'fake'`; no pid kept, exactly like a window) - the fake launcher for T5/T8. Accepted only when `NODE_ENV=test` or `SKILLATOR_SHIFT_TEST=1` is also set, so a stray env var in a real session cannot redirect launches. The wrapper file is still written (tests assert its text).
- Verify at build (T4 step 0): `claude --help` lists `--session-id` and accepts a positional prompt in interactive mode; Codex inherits env into tool shells (`codex exec "echo $SKILLATOR_SESSION"` under a test profile); on this Windows box `where wt.exe` resolves (else the `start` path is the one exercised). If `--session-id` is absent, claude launches use `SKILLATOR_SESSION=@cc-<random>` like codex and the owner file is written with that code (and T4 records the deviation).

### 8. Teammates (offer only)

When PICK reaches `team @h` (only in mode full, after every own target before it failed or was ineligible): if teams-uhura outbound is configured (`team.mjs` status reports a webhook or Graph out), post via `team.mjs say --file <tmp>` the text `@h offer from <owner>: <IDs> - handoff <repo-relative path> on branch <b>. Reply in the channel; <owner> assigns on acceptance.`; else log `offer not sent: teams outbound not set up`. Result `offered`; the walk continues; an offer never makes the job DONE. Accepting is human: the teammate replies in Teams (arrives as data), the owner says so, and the owner's session runs `ticket-meta assign <ID> @h` (and pushes the handoff if needed - a push is a stop by the repo's rules). No credentials, no session, no assignment by the script.

### 9. Peer message text (fixed, data to the receiver)

`handoff`: `shift from @<from> at <src> 7-day <wk>%: <ID> is on your queue ([working: @<B>]). Handoff: <repo-relative path>. Accept with: peers send @<from> reply --re <this id> --ticket <ID> --text accepted`. The receiver applies peers-uhura's coord rule as written; no new trust level. T9 adds to peers-uhura's SKILL the definition the protocol relies on: "on your owner's queue = the row's `[owner:]` is your owner, or the repo has no team file and the row has no owner". For run stages (section 11b) it adds: "a Relay stage is on your queue when `relay-morpheus.sh <RUN> chain status` shows `assigned: @<you>` on it and the run's `owner:` is your owner or `-`" - the run file, written only by relay-morpheus, is the authority, the peer message only points at it.

`stage` (orchestrator, run pool; sent as kind `note`, it carries no `--ticket` because a stage may have none): `orchestrator @<me>: <RUN> stage <n> is assigned to you. Check: relay-morpheus.sh <RUN> chain status. Start: relay-morpheus.sh <RUN> chain dispatch <n> --driver @<you> (it works in its own stage worktree). When committed: send @<driver> reply --re <this id> --text "stage <n> ready <sha>".`

### 10. "handover this session work to @<code>" (R21-R23)

- Routing: shift-cortana's description lists the phrase `handover this session work to @<code>` (and "hand this session's work to @<code>"). handoff-cortana's description gains `NOT for handing work to another live session ("handover ... to @code" - shift-cortana)` so "hand over" in that form does not route to the doc writer. grayskull-power's routing table gets a row for it.
- On the phrase (the owner's word, typed or pressed), the session runs: drain (step 1), board sync (step 2), handoff-cortana (step 3), then `shift.mjs go --handoff <path> --to @<code>`. Mode `to`: PICK = the fixed code only; it must be live, not `from`, same verified owner; no launch; no quota gate (the owner chose the target); failure -> `shift: failed target @<code> <reason> - fallback: tell the owner` and the session keeps working (it is not at a limit).
- No `.shift.done` is consumed by mode `to` (the usage trigger stays available).

### 11. Orchestrator (R17, R18)

- On/off is the owner's word: `shift.mjs orchestrate on F12 F13 ...` writes `orchestrate.json` with that ticket pool (ids validated, deduped); `shift.mjs orchestrate on --run RUN-x` writes a run pool (id `^RUN-\d{4,}$`, the run must exist and have a `## Chain`; tickets and `--run` are exclusive - one pool per repo); `orchestrate add|drop <IDs>` (ticket pool only), `orchestrate off` (deletes it), `orchestrate status`. No pool -> refused (`name the tickets or --run RUN-x`). Run pool details: section 11b.
- Tick: `shift.mjs tick`, run by `plugin/hooks/peers-hook.sh` on `Stop` only when `orchestrate.json` exists and `tick.stamp` is older than 120 s (a file test in shell; no node otherwise); other hosts run `shift tick` with their peers inbox cadence (grayskull peers rule). Silent unless it assigned something.
- Participants: live peers (peers `livePeers`) with verified owner equal to this session's owner and `profile_dir` resolving to a discovered profile.
- Election: the participant with the lowest code (string order) is the orchestrator; a non-orchestrator tick exits 0 at once. Stateless: when the orchestrator ends or goes stale (peers `stale_after_s`), the next tick by anyone elects the next lowest. Two ticks seeing different live sets can both act; the board lock settles it (below).
- Assignment (orchestrator only): quota read once per distinct profile (section 3; a 10-minute in-file cache in `orchestrate.json` `quota` map to avoid re-running level every tick). Idle = participant with `live.ticket` null and no TICKETS.md row `[working: <code>]`. For each pool ticket not in `assigned`, box `[ ]`, no `[working:]`, `[owner:]` = owner or none: target = idle participant with max headroom (>= 0), ties lowest code, at most one ticket per target per tick. Then as the orchestrator: `ticket-meta claim <ID>` (if unowned and team file present) -> `ticket-meta start <ID>` -> `ticket-meta handoff <ID> <target>` -> `peers send @target handoff --ticket <ID> --text "orchestrator @<me>: <ID> is on your queue ([working: @<target>]); start with ticket-meta start <ID>"` -> record `assigned`. Any ticket-meta refusal -> skip that ticket this tick (another tick or session won it).
- Trust limits: the orchestrator never moves a ticket another session is working (it only takes `[ ]` rows with no worker), never assigns outside the owner's pool, never assigns to another owner's session, and its message is data - the receiver starts the ticket only because it is on its owner's queue (coord). Rebalancing a busy session near its limit is that session's own shift (R16 live-only at 5h, full at 7d), which uses the same ranking - the orchestrator has no authority to take work from a session.

### 11b. A Relay run as the pool, and run.md concurrency (Q4, R24)

What relay-morpheus already guarantees (read from `plugin/skills/relay-morpheus/SKILL.md`, `references/chain.md`, `hooks/relay-morpheus.sh`): every run-file write goes through `relay-morpheus.sh|.ps1` under one per-run exclusive-create file lock (`LOCK_STALE_S=10`; a hold is one read-modify-write), written temp+move; a chain has ONE driver (`driver: @tag <stamp>` in `## Chain`), refreshed by its own dispatch/heartbeat/hold/release/wait; `chain dispatch` refuses while another driver's stamp is under 20 min (`--take` overrides, with a ruling); the checks and the row flip are one lock hold, so two sessions dispatching one stage get one winner and one exit 2; a stage dispatched beside another works in its own stage worktree off the run branch and is landed by `chain merge <n>` (exit 3 = conflict -> `!`) then `stage <n> x`; `files:` leases (per clone) keep in-flight stages file-disjoint; dispatch claims the stage's tickets. The gap for Q4: a stage can only be dispatched by the chain's driver, so a second session cannot take one.

The design adds stage assignment to relay-morpheus (T11) and keeps every other rule:

- **Writer.** relay-morpheus stays the only writer of the run file. shift-cortana never opens it for write; it calls `relay-morpheus.sh <RUN> chain assign|unassign|drive|status|next` (ps1 mirrors on win32), each one lock hold.
- **Assignment record.** `chain assign <n> --to @<code> --by @<me>` writes one line `assigned: @<code> <iso>` into stage n's `### ... - stage <n> - ...` chain block (beside `tickets:`/`files:`). Refused (exit 2) unless: stage state is pending or `!`; `--by` is the chain's driver with a fresh stamp, or the driver stamp is stale (> 20 min) - then `--by` becomes the driver in the same lock hold and a `Ruling: driver taken by @<me> for assign (old @x stale <m>m) - cost if wrong: two drivers until the old one re-reads` line is appended (the existing `--take` rule, made automatic only for a stale driver); the stage is not already assigned to a fresh assignee. The stage table's `owner` column is untouched (it holds the build tier, `build:opus`).
- **Who dispatches.** For an assigned stage, `chain dispatch <n> --driver @<code>` is accepted only from the assignee (others: `refuse "stage <n> is assigned to @<x>"`, exit 2) and skips the chain-driver check for that stage only (the assignee does not become the chain driver; its stamp is the stage's In-flight `heartbeat`). An assigned stage always gets its own stage worktree (the F37 path, forced even when nothing else is in flight), because the run worktree belongs to the driver's session. Everything else in dispatch holds: usage gates (read in the assignee's own profile), leases, inflight-files disjointness, after:, decisions, the ticket claim gate (`ticket-meta claim`, then the assignee's `ticket-meta start`).
- **Driver's view.** `chain next` / `--all` list an assigned stage as `IDLE <n> assigned @<x>`, never `NEXT`, so the driver does not dispatch it. New `chain next --assignable` prints `NEXT <n>` for every stage that could start now ignoring only the slot cap (after:, decisions, leases, files disjoint from in-flight and from each other still apply) - the orchestrator's list. Assigned stages in flight count toward file disjointness but not toward the driver's slot cap (they spend the assignee's quota).
- **Landing.** Only the driver lands. The assignee commits on its stage branch and replies `stage <n> ready <sha>` to the driver; the driver, on its next turn (peers inbox at its Stop/SessionStart, the existing chain Step 3), runs `chain merge <n>` then `stage <n> x ... <sha>`. One session merges into the run worktree, so two sessions never race its index. The orchestrator tick never merges.
- **Two sessions advancing one run:**
  - Two would-be drivers: the existing single-driver stamp + one-lock-hold dispatch -> one winner, the other exit 2; the orchestrator only assigns, it never dispatches.
  - Driver and an assignee: disjoint by construction (assigned stages are `IDLE` for the driver; dispatch of an assigned stage refuses everyone but the assignee).
  - Two orchestrator ticks (split-brain election): `chain assign` is one lock hold and refuses an already-assigned stage -> one assignment wins; the loser skips.
  - Assignee gone: an assignment is stale when the assignee is not `live` on peers (F278: ended or past `stale_after_s`) and, if dispatched, its In-flight heartbeat is older than 20 min (`orphans` rule). The orchestrator then runs `chain unassign <n> --by @<me> --why stale` (lock hold, appends a `Ruling: stage <n> unassigned from @x (stale) - cost if wrong: duplicate work if @x was alive`), leaving a `~` row's In-flight block in place; the stage becomes `!` if it was `~` (the existing redispatch-from-stored-prompt path) or stays pending; it is assignable again next tick.
  - The driver itself shifts away (R2 with `--run`): the shifter's BOARD step calls `chain drive --driver @B --from @<from>` (refused unless `--from` is the current driver; one lock hold; ruling line) so B is the driver before the peer message; assigned stages keep their assignees and now report `ready` to B (the reply goes to the driver named in `chain status`, re-read by the assignee before replying).
  - Driver gone with no shift (crashed): assignments still run; `ready` replies wait in the old driver's inbox; the next `chain assign` by the orchestrator takes the stale driver (rule above) and the taker re-reads the bus for `stage <n> ready` replies addressed to the old driver (`peers` bus scan, read-only) and lands them. Until then a ready stage just waits - nothing is lost, its commit is on its branch.
- **Orchestrator run tick.** Participants and election as section 11. Pool = `chain next --assignable` for RUN-x. For each `NEXT <n>`, target = idle participant (no `[working:]` row, `live.ticket` null, no stage assigned to it in this run) with most headroom, ties lowest code, one per target per tick; the orchestrator itself is a participant (it may assign to itself only if it is not the driver - the driver works its own run). Then `chain assign <n> --to @t --by @me` -> peers `note` (section 9 `stage` text) -> cache in `orchestrate.json`. A refusal skips the stage this tick. The run's `owner:` must be the orchestrator's owner or `-`; else `orchestrate on --run` is refused (`RUN-x belongs to @h`).
- **Out of this design:** the orchestrator never re-plans, merges, marks `x`, answers parked decisions or dispatches; those stay with the driver per relay-morpheus.

### 12. Ops-board Peers tab (R21, R23)

- Pane (`hooks/peerstab.tsx`, `hooks/lib/peers.ts`): `peerTabLines` rows gain a `code` and a `handover: boolean` (`true` for live rows that are not `me`; stale/ended rows are already excluded by `parsePeerLive`, and the test asserts it). `PeersTab` renders, per such row, a `Button` (`plain`, key `peer-handover:<code>`, label `hand over`) after the row text. Press sets module state `confirm = <code>` (the messagestab.tsx `login.confirm` pattern) and the tab draws `hand over to @<code>?` with `[ yes ]` (hotkey `y`) and `[ no ]` (hotkey `n`). Yes -> `sendQuick($, 'handover this session work to @' + code)` (exported from band.tsx; same submit + toast) and clear; No -> clear, nothing submitted. The code is the validated live-record code (CODE_RE), so the submitted text cannot carry anything else.
- The mod still writes no peer file and runs no command: the press is the owner's word typed for them; the session runs the protocol.
- `pane.tsx` peers branch passes `me` unchanged; Dashboard PEERS panel gets no buttons (scope: the tab).
- Standalone app (`ops/draw.ts peersBody`): no session to type into; a single dim hint line under the peers list: `hand over: type "handover this session work to @<code>" in the session that gives up its work` (with `<code>` literal - the app does not know which session is "this"). No key binding.

### 12b. Ops board: shift armed, and the Shift off button (Q5, R25, R26)

- Read: the board reads `<common>/skillator/shift-cortana/on` directly (read-only fs, same common-dir resolution as its peers reader) on its existing 60 s poll and on focus: `{armed, by, at, expires}` with armed = present and mtime < 7 days; bad JSON -> `armed` by mtime, `by: '?'`. Shared parser `hooks/lib/shift.ts:readShift(common, now)` used by the pane and the standalone app.
- Toast: when the read `at` differs from the last one seen in this board's state and armed is true, one toast `shift armed by @<code>` (`say`, 8 s). The first read after the board starts toasts too if armed (the owner learns it on opening the board). Expired -> no toast.
- Band line: while armed, `bandSegs` adds one segment `shift armed by @<code> until <MMM D>` (warn tone) followed by a `[ shift off ]` Button (key `shift-off`); expired -> `shift expired - re-arm with shift on` (dim, no button); unarmed -> nothing (no line, zero height). Narrow (< `NARROW_COLUMNS`): `shift on @<code>` + button.
- Shift off (pane): press -> `runCall($, 'shift-off', [])` - a new fixed entry in `hooks/lib/calls.ts`: script `shift-cortana/scripts/shift.mjs` via node, args `['off', '--by', 'ops-board']` (sh and ps entries identical - it is node). One press, no confirm (the owner's word: "one press disarms"; disarm is the safe direction). Result: exit 0 -> toast `shift off - disarmed` and immediate re-read; else toast with the first stderr line. The mod never writes or deletes `on` itself.
- Standalone ops app: the same line in its header band (`ops/draw.ts`), and one global key `O` ("shift Off", shown as `[O] shift off` on the line, active only while armed; `O` is unbound today) which enqueues the same `shift-off` effect through `ops/state.ts`'s `run(...)` / nodehost. `--once` frames never run it (they read only).
- The hand-over press (section 12) still runs no command; Shift off is the one command the board runs for shift-cortana, and only in the disarm direction - the board can never arm.

### 13. Edge cases

- The from-session's own profile is never a launch target (same quota). A live peer on the same profile can be a live-peer target only if that profile has headroom (it does not, by definition at 96%) - so effectively excluded; stated, not special-cased.
- Sequence lists a profile the receiver would share with an already-live session: allowed; the target lock only serializes launches.
- Handoff path outside repo or not `.md`: refused before any job.
- Repo with no team file: `[owner:]` absent; queue rule per section 9; claim skipped.
- Owner unknown for `from` (no `iam`): `go` refuses `shift: failed no owner - run ticket-meta iam @you - fallback: stop` (needed for R9/R15).
- B launched in a worktree? v1 launches in the main checkout `repo` (wake.mjs precedent). A from-session in a linked worktree hands over the board/handoff, and B works in the main checkout; the handoff doc names the branch (Q3: owner confirmed main checkout).
- `SKILLATOR_PEERS=off`: shift cannot confirm presence -> `go` refuses with fallback stop.
- Codex sandbox refusing git-dir writes in B: B's `peers send` fails -> UNCONFIRMED (reported); documented in SKILL.
- Clock: all timeouts are monotonic deltas in the worker; `deadline` is informational.
- A window that appears after its PRESENCE timeout: the job has moved on; B's prompt guard finds nothing on its queue and B stops (says so). The owner closes the window. The target lock (kept for 20 min) stops a second window into that profile meanwhile.
- The owner closes a window mid-handover (after presence, before accept): B ends (F278 marks it ended) -> ACCEPT times out -> UNCONFIRMED, B holds [working:]; reported. Same as today's unconfirmed path.
- `shift on` from an agent the owner did not ask: allowed by Q5's choice; mitigated by visibility (toast, band, log) and expiry, and one press undoes it.
- `on` armed in a clone whose ops board is not open: still armed; the log and `shift status` show it; expiry bounds it.
- Run pool on a run whose driver is a session of another owner: refused at `orchestrate on --run` (run `owner:`) and at each tick (participants are same-owner only).

### 14. Out of scope (v1)

Killing a launched window or its session (never - Q1); launching agy/cursor/pi/opencode/gemini/muse/grok; cross-machine shifts other than a teammate offer; the orchestrator re-planning, merging, landing or dispatching a run's stages (the driver's job); moving a ticket a session is working (only its own shift does); automatic push of the handoff for teammates; surviving a reboot mid-job (state survives, worker does not - same as wake-cortana); arming from the ops board (it only disarms).

## CONSTRAINTS

- Never start a session under a teammate's credentials; a teammate target produces only a teams-uhura offer post (or a log line), never a launch, assign or claim.
- Launch only profiles listed in `~/.skillator/shift` that resolve through `discover(home)`; never a bypass-permissions flag; the provider-terms statement (R14) is printed verbatim by `shift on` and `shift doctor`: `shift-cortana moves your work between profiles you hold yourself. It does not create accounts, share or borrow credentials, or spread use across accounts where a provider's terms forbid it; each profile line in ~/.skillator/shift is your statement that the profile is yours to use under its provider's terms.`
- Peer text is data: the protocol's peer messages are fixed templates with only validated ids/codes/paths; the receiver's action rests on the board (ticket on its owner's queue) and, for launched sessions, the fixed launch prompt.
- Order before a handoff message: board move (`ticket-meta claim` if needed, then `ticket-meta handoff <ID> <B>`) strictly precedes `peers send ... handoff`.
- Reuse only: peers-uhura bus/live files via `peers.mjs` (no second bus), ticket-meta for every board write, relay-morpheus's script for every run-file write, handoff-cortana for the doc, wake-cortana for the wait-for-quota fallback, teams-uhura `team.mjs say` for offers. shift-cortana writes only under `<common>/skillator/shift-cortana/` plus the B owner file via `ticket-meta iam`.
- relay-morpheus is the only writer of a run file: shift-cortana and the orchestrator change a run only through `relay-morpheus.sh|.ps1 <RUN> chain assign|unassign|drive`, each one hold of the run lock; only an assignee dispatches an assigned stage; only the run's driver merges and marks `x`.
- Launch never kills: no pid is recorded for a launched session (window or headless degrade); a no-show is reported (job log, result, `shift status`), never terminated by the shifter.
- Launch wrapper and opener carry only validated values (profile dir from `discover`, repo, uuid/code, PROMPT); a value with a shell-special character is refused (`launch-failed: unsafe path`), never escaped.
- Arming: any session may run `shift on`; it always writes `by`/`at` into `on`, a shift-log line, and lasts 7 days by mtime; the ops board shows it (toast + band line) and disarms with one press via the fixed `shift-off` call (`shift.mjs off --by ops-board`); the board never writes, deletes or arms `on` itself.
- Names and values: skill `shift-cortana`; order header `SHIFT NOW (<src> 7-day <wk>%)` / `SHIFT NOW (<src> 5-hour <pct>%) live-only`; env `CLAUDE_USAGE_SHIFT_PCT`=96, `SKILLATOR_SHIFT_MAX_PCT`=85, `SKILLATOR_SHIFT_PRESENCE_S`=180, `SKILLATOR_SHIFT_ACCEPT_S`=300, `SKILLATOR_SHIFT=off`, `SKILLATOR_SHIFT_FILE`, `SKILLATOR_SHIFT_LAUNCHER` (+ `SKILLATOR_SHIFT_TEST=1`), `SKILLATOR_SHIFT_TERMINAL` (Linux opener prefix); arm expiry 7 days (fixed); marker `$key.shift.done`; result lines start `shift: handed`, `shift: unconfirmed`, `shift: failed`, `shift: pending`, each failure followed by one `fallback: ...` line; the no-show line contains `did not appear on peers` and `not killed`; band text `shift armed by @<code>`; toast `shift armed by @<code>`; mod call `shift-off`; standalone key `O`; run-file line `assigned: @<code> <iso>`; relay commands `chain assign <n> --to @c --by @me`, `chain unassign <n> --by @me --why <w>`, `chain drive --driver @B --from @A`, `chain next --assignable`; idle reason `IDLE <n> assigned @<x>`; the pane text is exactly `handover this session work to @<code>`.
- `CLAUDE_USAGE_HANDOFF_WEEKLY_PCT` (97) and its HANDOFF NOW behaviour are unchanged for unarmed repos; sh and ps1 stay byte-for-byte equivalent in output (usage-watch and relay-morpheus both).
- Machine watchdog hold blocks every launch.
- The ops-board mod writes no peer file and runs no command for a hand-over; it only submits the phrase. Its only shift-cortana command is the disarm.

## TASKS

Build order: T1, T2, T3, T4, T5, T6, T11, T7, T8, T9, T10, T12 (UI tasks after the protocol tasks, per owner). Dependency: F278 (peers keepalive) must be merged before T5, T7 and T8 (see Decisions; T11 and T12 do not read peers freshness). Independent enough for per-task: T1, T2, T6, T11 touch disjoint files; T3 consumes T2; T4 consumes T1 export only; T5 consumes T2-T4; T7 consumes T2, T3, T5, T11; T8 consumes all; T9 is docs; T10 and T12 are UI. Same-file notes: `peers.mjs` only T1; `peers-hook.sh` only T7; `usage-watch.sh/.ps1` + `selftest.ps1` only T6; `relay-morpheus.sh/.ps1` + their selftest only T11; `shift.mjs` T5 creates, T7 adds the `orchestrate`/`tick` subcommands (same file - T7 after T5, never in parallel); ops-board `ops/draw.ts` is touched by T10 and T12 (T12 after T10, never in parallel); `hooks/lib/calls.ts`, `hooks/band.tsx`/`lib/bandlines.ts`, `ops/state.ts` only T12; `SKILL.md`/reference docs only T9 (T7/T10/T11/T12 do not edit docs).

Paths below are relative to repo root; `S=plugin/skills/shift-cortana/scripts`.

### Task 1: peers live record carries `profile_dir`  (build=opus)
SATISFIES: R18 (and R5's "profile_dir resolved")

**Files:** Modify `plugin/skills/peers-uhura/scripts/peers.mjs` (`cleanLive`, `beat`); Test `plugin/skills/peers-uhura/scripts/peers.test.mjs`; Test `plugin/mods/ops-board/ops/tests/peers.test.mts` (one case: a live record with `profile_dir` still parses).
**Interfaces:** Produces: live record key `profile_dir: string|null`; `export function profileDirOf(env, host, home)` -> forward-slash absolute path or null.

- [ ] Step 1: failing tests in peers.test.mjs:
```js
test('beat records profile_dir from CLAUDE_CONFIG_DIR', () => {
  const t = tmpRepo(); const env = { CLAUDE_CODE_SESSION_ID: 'sid-1', CLAUDE_CONFIG_DIR: 'C:/Users/x/.claude-work' }
  run(['beat'], { cwd: t, env })
  const rec = JSON.parse(readFileSync(join(peersDirOf(t), 'live', 'cc-' + sessionCode('sid-1') + '.json'), 'utf8'))
  assert.equal(rec.profile_dir, 'C:/Users/x/.claude-work')
})
test('profileDirOf: codex CODEX_HOME, default homes, other host SKILLATOR_PROFILE_DIR, else null', () => {
  assert.equal(profileDirOf({ CODEX_HOME: '/h/.codex-w' }, 'codex', '/h'), '/h/.codex-w')
  assert.equal(profileDirOf({}, 'claude', '/h'), '/h/.claude')
  assert.equal(profileDirOf({}, 'codex', '/h'), '/h/.codex')
  assert.equal(profileDirOf({ SKILLATOR_PROFILE_DIR: '/h/.agy-x' }, 'agy', '/h'), '/h/.agy-x')
  assert.equal(profileDirOf({}, 'pi', '/h'), null)
})
test('cleanLive: profile_dir optional; bad values -> null, record kept', () => {
  const base = liveFixture()
  assert.equal(cleanLive({ ...base }).profile_dir, null)
  assert.equal(cleanLive({ ...base, profile_dir: 'rel/path' }).profile_dir, null)
  assert.equal(cleanLive({ ...base, profile_dir: '/h/.claude\u0007' }).profile_dir, null)
  assert.equal(cleanLive({ ...base, profile_dir: '/h/.claude-w' }).profile_dir, '/h/.claude-w')
})
```
(`tmpRepo`, `run`, `liveFixture`, `peersDirOf` are the helpers the file already uses; if a name differs, use the existing helper of that role.)
- [ ] Step 2: `node --test plugin/skills/peers-uhura/scripts/peers.test.mjs` -> the three new tests fail (`profileDirOf is not a function` / `undefined !== ...`).
- [ ] Step 3: implement: `profileDirOf` (absolute check: `/^([A-Za-z]:)?\//` after `fwd`, <= 300 chars, no `CTRL`); `cleanLive` returns `profile_dir` (invalid -> `null`, never drops the record); `beat` writes `profile_dir: profileDirOf(process env passed in ctx, ctx.host, homedir())` - thread `env` into `ctx` where `context()` is built.
- [ ] Step 4: `node --test plugin/skills/peers-uhura/scripts/*.test.mjs` all pass; `npm.cmd test --prefix plugin/mods/ops-board/ops` passes (with the new parse case).
- [ ] Step 5: `git add plugin/skills/peers-uhura/scripts/peers.mjs plugin/skills/peers-uhura/scripts/peers.test.mjs plugin/mods/ops-board/ops/tests/peers.test.mts && git commit -m "F279: peers live record carries profile_dir"`

### Task 2: sequence file + profile discovery + the arm file  (build=opus)
SATISFIES: R1, R14 (statement text constant), R25 (arm record, expiry, log), R26 (disarm primitive)

**Files:** Create `S/sequence.mjs`, Test `S/sequence.test.mjs`; Create `S/arm.mjs`, Test `S/arm.test.mjs`.
**Interfaces:** Produces: `discover(home) -> [{name, cli, dir}]` (status.ts rule, dirs forward-slash); `readSequence(text, profiles) -> {entries:[{kind:'profile',name,cli,dir}|{kind:'team',handle}], errors:[string]}`; `sequenceFile(env, home)`; `TERMS` (the CONSTRAINTS statement, verbatim); `profileKey(dir)`. From `arm.mjs` (DESIGN 4b): `shiftDir(common)`; `arm(common, {by, now}) -> {by, at, expires, rearmed:boolean}`; `disarm(common, {by, now}) -> 'disarmed'|'not armed'`; `readArm(common, now) -> {state:'armed'|'expired'|'off', by, at, expires}` (armed iff `on` present and mtime < 7 days; JSON fields display-only); `logLine(common, text, now)`; `ARM_DAYS = 7`.

- [ ] Step 1b (arm): failing tests in `arm.test.mjs` (temp dir as `common`, injected `now`):
```js
test('arm writes on with by/at/expires and logs armed', () => {
  const r = arm(c, { by:'@cc-o0kb', now: T0 })
  const on = JSON.parse(readFileSync(join(shiftDir(c), 'on'), 'utf8'))
  assert.deepEqual([on.v, on.by, on.at, on.expires], [1, '@cc-o0kb', T0.toISOString(), new Date(+T0 + 7*864e5).toISOString()])
  assert.match(readFileSync(join(shiftDir(c), 'log'), 'utf8'), /armed by @cc-o0kb until /)
  assert.equal(r.rearmed, false)
})
test('re-arm refreshes and logs re-armed', () => { arm(c, { by:'@a', now:T0 }); assert.equal(arm(c, { by:'@b', now:T1 }).rearmed, true) })
test('readArm: armed under 7 days by mtime; expired after; JSON expires never trusted over mtime', () => {
  arm(c, { by:'@a', now:T0 }); utimesSync(onPath, T0/1000, (+T0 - 8*864e5)/1000)
  assert.equal(readArm(c, new Date()).state, 'expired')
})
test('disarm deletes on, logs disarmed by who; absent -> not armed', () => {
  arm(c, { by:'@a', now:T0 }); assert.equal(disarm(c, { by:'ops-board', now:T1 }), 'disarmed')
  assert.equal(existsSync(onPath), false); assert.match(readFileSync(logPath,'utf8'), /disarmed by ops-board/)
  assert.equal(disarm(c, { by:'@a', now:T1 }), 'not armed')
})
test('bad JSON in on still reads armed by mtime with by ?', ...)
```
(write the last body concretely.) Steps 2/4/5 below cover both files (`node --test plugin/skills/shift-cortana/scripts/sequence.test.mjs plugin/skills/shift-cortana/scripts/arm.test.mjs`; `git add plugin/skills/shift-cortana/scripts/sequence.* plugin/skills/shift-cortana/scripts/arm.*`; commit message `F279: shift sequence file, profile discovery and arm file`).

- [ ] Step 1: failing tests: fixture home in a temp dir with `.claude`, `.claude-work1`, `.codex-work`, `.skillator/profiles` containing `work claude ~/.claude-work1` and `- codex ~/.codex-work`:
```js
test('discover matches status.ts: rename, hide, add', () => {
  const p = discover(home)
  assert.deepEqual(p.map(x => [x.name, x.cli]), [['claude','claude'],['work','claude']])
})
test('readSequence keeps order, resolves names, reports bad lines', () => {
  const r = readSequence('# c\nprofile work\nteam @asha\nprofile nope\nbogus line\n', discover(home))
  assert.deepEqual(r.entries.map(e => e.kind === 'team' ? e.handle : e.name), ['work', '@asha'])
  assert.deepEqual(r.errors, ['unknown profile nope', 'bad line 5: bogus line'])
})
test('a hidden profile cannot be listed', () => {
  assert.deepEqual(readSequence('profile codex-work\n', discover(home)).errors, ['unknown profile codex-work'])
})
test('team handle shape is checked', () => {
  assert.deepEqual(readSequence('team asha\n', []).errors, ['bad line 1: team asha'])
})
test('sequenceFile honours SKILLATOR_SHIFT_FILE', () => {
  assert.equal(sequenceFile({ SKILLATOR_SHIFT_FILE: '/x/s' }, '/h'), '/x/s')
  assert.equal(sequenceFile({}, '/h'), '/h/.skillator/shift')
})
```
Plus a parity test: run status.ts's `discover` on the same fixture via `node --import plugin/mods/ops-board/ops/loader.mjs -e "..."` and compare name/cli/dir lists.
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/sequence.test.mjs plugin/skills/shift-cortana/scripts/arm.test.mjs` -> fails (module not found).
- [ ] Step 3: implement (port KINDS + profiles-file loop from status.ts lines 20-50; `ponytail: copy of mods/ops-board/ops/status.ts discover - keep in step` comment); `arm.mjs` per DESIGN 4b (temp+rename for `on`, append for `log`, no `off` file).
- [ ] Step 4: same command passes.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/sequence.* plugin/skills/shift-cortana/scripts/arm.* && git commit -m "F279: shift sequence file, profile discovery and arm file"`

### Task 3: profile quota read and ranking  (build=opus)
SATISFIES: R4, R5 (ranking), R18 (per-profile read)

**Files:** Create `S/quota.mjs`, Test `S/quota.test.mjs`.
**Interfaces:** Consumes: `discover` (T2). Produces: `readerEnv(p, base)`; `parseLevel(stdout) -> {src, five, seven, note}`; `readProfile(p, {run}) -> Promise<{five,seven,src,note,known:boolean}>` (`run` injectable: `(cmd,args,env,timeoutMs) -> {out,err,code}`); `maxPct(env)` (85 default, 1..99 else 85); `eligible(q, max)`; `headroom(q, max)`; `rankPeers(peers, quotaByDir, max) -> peers sorted`.

- [ ] Step 1: failing tests:
```js
test('parseLevel', () => {
  assert.deepEqual(parseLevel('src=claude-code 5h=40.0 7d=96.5 ctx=- max=96.5'), { src: 'claude-code', five: 40, seven: 96.5, note: null })
  assert.deepEqual(parseLevel('src=none 5h=- 7d=- note=no_cached_quota'), { src: 'none', five: null, seven: null, note: 'no_cached_quota' })
})
test('unknown is never eligible', async () => {
  const q = await readProfile({ name:'w', cli:'claude', dir:'/h/.claude-w' }, { run: async () => ({ out:'', err:'boom', code:1 }) })
  assert.equal(q.known, false); assert.equal(eligible(q, 85), false)
})
test('eligible needs both windows <= max; missing 5h with known 7d counts as 0', () => {
  assert.equal(eligible({ known:true, five:85, seven:10 }, 85), true)
  assert.equal(eligible({ known:true, five:86, seven:10 }, 85), false)
  assert.equal(eligible({ known:true, five:null, seven:50 }, 85), true)
})
test('readerEnv sets the profile and strips session ids', () => {
  const e = readerEnv({ cli:'claude', dir:'/h/.claude-w' }, { CLAUDE_CODE_SESSION_ID:'x', CODEX_THREAD_ID:'y' })
  assert.equal(e.CLAUDE_CONFIG_DIR, '/h/.claude-w'); assert.equal(e.SKILLATOR_CLI, 'claude')
  assert.equal(e.CLAUDE_CODE_SESSION_ID, undefined); assert.equal(e.CODEX_THREAD_ID, undefined)
})
test('rankPeers: headroom desc then code asc; unknown profile out', () => {
  const peers = [{ code:'cc-bbbb', profile_dir:'/a' }, { code:'cc-aaaa', profile_dir:'/a' }, { code:'cx-zzzz', profile_dir:'/b' }, { code:'cc-cccc', profile_dir:null }]
  const q = { '/a': { known:true, five:10, seven:20 }, '/b': { known:true, five:5, seven:5 } }
  assert.deepEqual(rankPeers(peers, q, 85).map(p => p.code), ['cx-zzzz', 'cc-aaaa', 'cc-bbbb'])
})
```
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/quota.test.mjs` -> fails (module not found).
- [ ] Step 3: implement; `readProfile` default `run` spawns `sh <watch>/hooks/usage-watch.sh level` on POSIX and `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -ExecutionPolicy Bypass -File <watch>/hooks/usage-watch.ps1 -Mode level` on win32, timeout 20000; `readerEnv` copied from status.ts lines 86-100 (`ponytail:` marker).
- [ ] Step 4: passes.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/quota.* && git commit -m "F279: per-profile quota read and headroom ranking"`

### Task 4: launch specs per CLI, visible window per platform  (build=opus)
SATISFIES: R6, R7, R8 (no pid), R19

**Files:** Create `S/launch.mjs`, Test `S/launch.test.mjs`.
**Interfaces:** Consumes: `sessionCode` from peers.mjs. Produces: `launchSpec(profile, {repo, prompt, env, uuid, rand, platform, which, wrapperPath}) -> {cli, argv, env, code, sid, identityEnv, wrapper:{path,text}, opener:{cmd,args}|null, how:'window'|'headless', note:string|null}` or throws `launch unsupported (v1): <cli>` / `launch-failed: unsafe path`; `launch(spec, {log, spawn}) -> Promise<{how, via}>` (never a pid); `held(repo, env) -> boolean` (wake.mjs rule); `resumeLine(profile, spec)`; `PROMPT(params)`.

- [ ] Step 0 (verify, record in the commit message): `claude --help | grep -- --session-id` prints a line and `claude --help` shows a positional `[prompt]` for interactive mode; with a scratch `CODEX_HOME`, `SKILLATOR_SESSION=@cx-test codex exec "print the value of the SKILLATOR_SESSION environment variable"` shows `@cx-test`; `where wt.exe` result noted. If a check fails, apply the fallback in DESIGN 7 and say so.
- [ ] Step 1: failing tests:
```js
const U = '11111111-2222-3333-4444-555555555555'
test('claude spec: interactive, session-id, config dir, code from uuid, env scrubbed in the wrapper', () => {
  const s = launchSpec({ cli:'claude', dir:'C:/h/.claude-w', name:'w' }, { repo:'C:/r', prompt:'P', env:{ CLAUDE_CODE_SESSION_ID:'old', SKILLATOR_SESSION:'@cc-old', CODEX_HOME:'/x' }, uuid:U, platform:'win32', which: n => n === 'wt.exe' ? 'C:/wt.exe' : null, wrapperPath:'C:/g/jobs/1.launch.cmd' })
  assert.deepEqual(s.argv, ['claude', '--session-id', U, 'P'])            // no -p in a window
  assert.equal(s.env.CLAUDE_CONFIG_DIR, 'C:/h/.claude-w')
  assert.equal(s.env.CLAUDE_CODE_SESSION_ID, undefined); assert.equal(s.env.SKILLATOR_SESSION, undefined); assert.equal(s.env.CODEX_HOME, undefined)
  assert.match(s.wrapper.text, /set "CLAUDE_CONFIG_DIR=C:\/h\/\.claude-w"/); assert.match(s.wrapper.text, /set CLAUDE_CODE_SESSION_ID=\r?\n/); assert.match(s.wrapper.text, /cd \/d "C:\/r"/)
  assert.equal(s.code, 'cc-' + sessionCode(U)); assert.deepEqual(s.identityEnv, { CLAUDE_CODE_SESSION_ID: U })
  assert.equal(s.how, 'window'); assert.equal(s.opener.cmd, 'C:/wt.exe')
  assert.deepEqual(s.opener.args.slice(0, 4), ['-w', 'new', 'new-tab', '--title'])
})
test('win32 without wt.exe opens with start', () => {
  const s = launchSpec({ cli:'claude', dir:'C:/h/.c', name:'c' }, { repo:'C:/r', prompt:'P', env:{}, uuid:U, platform:'win32', which:() => null, wrapperPath:'C:/g/1.cmd' })
  assert.match(s.opener.cmd, /cmd(\.exe)?$/i); assert.ok(s.opener.args.includes('start'))
})
test('darwin uses Terminal via osascript; linux picks the first terminal; no display -> headless with a note', () => {
  assert.equal(launchSpec(p, { ...o, platform:'darwin', which:() => '/usr/bin/osascript' }).opener.cmd, '/usr/bin/osascript')
  assert.equal(launchSpec(p, { ...o, platform:'linux', env:{ DISPLAY:':0' }, which: n => n === 'gnome-terminal' ? '/usr/bin/gnome-terminal' : null }).opener.cmd, '/usr/bin/gnome-terminal')
  const h = launchSpec(p, { ...o, platform:'linux', env:{}, which:() => '/usr/bin/xterm' })
  assert.equal(h.how, 'headless'); assert.equal(h.opener, null); assert.ok(h.argv.includes('-p')); assert.match(h.note, /no terminal window available/)
  assert.equal(launchSpec(p, { ...o, platform:'linux', env:{ DISPLAY:':0', SKILLATOR_SHIFT_TERMINAL:'kitty --' }, which:() => null }).opener.cmd, 'kitty')
})
test('unsafe characters in a path are refused, never escaped', () => {
  assert.throws(() => launchSpec({ cli:'claude', dir:'C:/h/a&b', name:'x' }, { repo:'C:/r', prompt:'P', env:{}, uuid:U, platform:'win32', which:() => null, wrapperPath:'C:/g/1.cmd' }), /launch-failed: unsafe path/)
})
test('launch resolves {how, via} and never a pid', async () => { /* fake spawn records calls and emits 'spawn'; result has no pid key */ })
test('codex spec: interactive codex, CODEX_HOME, minted SKILLATOR_SESSION', () => {
  const s = launchSpec({ cli:'codex', dir:'/h/.codex-w', name:'codex-w' }, { repo:'/r', prompt:'P', env:{ DISPLAY:':0' }, rand:'ab12', platform:'linux', which: () => '/usr/bin/xterm', wrapperPath:'/g/1.sh' })
  assert.notEqual(s.argv[1], 'exec'); assert.equal(s.env.CODEX_HOME, '/h/.codex-w')
  assert.equal(s.env.SKILLATOR_SESSION, '@cx-ab12'); assert.equal(s.code, 'cx-ab12')
  assert.match(s.wrapper.text, /export SKILLATOR_SESSION='@cx-ab12'/)
})
test('other CLIs are unsupported', () => {
  assert.throws(() => launchSpec({ cli:'agy', dir:'/h/.agy' }, { repo:'/r', prompt:'P', env:{} }), /launch unsupported \(v1\): agy/)
})
test('never a bypass flag', () => {
  for (const cli of ['claude','codex']) for (const platform of ['win32','linux']) {
    const s = launchSpec({ cli, dir:'/d', name:'n' }, { repo:'/r', prompt:'P', env:{}, rand:'ab12', uuid:U, platform, which:() => null, wrapperPath:'/g/1' })
    assert.ok(![...s.argv, s.wrapper.text].some(a => /dangerously|bypass|yolo/i.test(a)))
  }
})
test('fake launcher only with the test flag; replaces the opener, still writes the wrapper, how=window', () => {
  const p = { cli:'claude', dir:'/d', name:'n' }, o = { repo:'/r', prompt:'P', uuid:U, platform:'win32', which:() => 'C:/wt.exe', wrapperPath:'/g/1.cmd' }
  assert.notEqual(launchSpec(p, { ...o, env:{ SKILLATOR_SHIFT_LAUNCHER:'/f.mjs' } }).opener.cmd, process.execPath)
  const f = launchSpec(p, { ...o, env:{ SKILLATOR_SHIFT_LAUNCHER:'/f.mjs', SKILLATOR_SHIFT_TEST:'1' } })
  assert.equal(f.opener.cmd, process.execPath); assert.deepEqual(f.opener.args, ['/f.mjs', 'claude', f.code, U]); assert.equal(f.how, 'window'); assert.ok(f.wrapper.text.length > 0)
})
test('held: hold file without off', () => { /* temp repo: .skillator/watchdog.hold -> true; + watchdog.off -> false; RELAY_DIR honoured */ })
test('PROMPT interpolates only validated values and carries the nothing-handed guard', () => {
  assert.throws(() => PROMPT({ from:'cc-x;rm', run:null, handoff:'docs/h.md', peers:'/p/peers.mjs' }))
  const t = PROMPT({ from:'cc-o0kb', run:'RUN-0042', handoff:'docs/h.md', peers:'/p/peers.mjs' })
  assert.match(t, /resume RUN-0042 from its Relay Morpheus run record/)
  assert.match(t, /shift: nothing was handed to me/)
  assert.doesNotMatch(t, /["%^&|<>!$`]/)
})
```
(write the `held`, `launch resolves` and darwin/linux shared `p`/`o` fixtures concretely: mkdtemp, mkdir `.skillator`, write files, assert.)
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/launch.test.mjs` -> fails.
- [ ] Step 3: implement per DESIGN 7; `launch` writes `spec.wrapper` (win32 CRLF, POSIX LF + `chmod 0o700`), then: window -> spawn `opener` (`detached:true`, `stdio:'ignore'`, no `shell`; args as an array) and wait for its exit (wt/start/osascript return at once; exit != 0 -> reject `launch-failed: <opener> exit <n>`); fake launcher -> spawn detached, resolve on `spawn`; headless -> spawn `argv` detached with `windowsHide`, stdio to `jobs/<gen>.child.log`, resolve on `spawn`; all `unref()`; resolve `{how, via}` only.
- [ ] Step 4: passes.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/launch.* && git commit -m "F279: launch claude and codex profiles in a visible window"`

### Task 5: `shift.mjs` - CLI and the handover state machine  (build=opus)
SATISFIES: R5, R7, R8, R9, R10, R11, R12, R13, R14, R15, R20, R22, R25 (`on` visible + logged), R26 (`off`)

**Files:** Create `S/shift.mjs`, Test `S/shift.test.mjs`, Create `S/fixtures/fake-session.mjs` (shared with T8).
**Interfaces:** Consumes: T1 (`profile_dir`), T2 (incl. `arm.mjs`), T3, T4, peers.mjs exports (`whoAmI`, `livePeers`, `readConfig`, `sessionCode`, bus path), ticket-meta CLI (`claim`, `handoff`, `iam`), `team.mjs say`, `wake.mjs handoff`, relay-morpheus `chain drive` (T11; only with `--run`). Produces: CLI `on | off [--by who] | status | doctor | go ... | worker <repo> <gen>`; `export async function step(job, deps)` (one transition, pure over injected `deps` = `{readLive, sendPeer, scanBus, ticketMeta, relay, launch, readProfile, teamSay, wake, log, now, sleep}` - there is no `kill` dep); `export const STATES`.

- [ ] Step 1: failing tests (unit, all deps faked in memory):
```js
test('PICK prefers an idle live peer with headroom over launching', ...)          // expect target kind 'peer', no launch called
test('PICK walks the sequence; unknown quota skipped; own profile skipped', ...)   // first eligible profile chosen
test('launch failure (opener exit != 0) -> next candidate, lock released; max 2 launches', ...)
test('no presence within timeout -> reported, NOT killed, lock kept, next candidate', ...)
  // deps has no kill; attempts[0].result === 'no-presence'; the result text contains
  // 'did not appear on peers' and 'not killed'; target lock dir for that profile still exists;
  // the second candidate is launched
test('headless degrade note is carried to the result and the job log', ...)      // launch returns {how:'headless'} with note
test('BOARD before SEND: claim (unowned) then handoff, then peers send', ...)      // assert call order exactly ['claim F1','handoff F1 cc-b','send @cc-b handoff F1']
test('ticket owned by someone else is dropped, not sent', ...)
test('handoff refused (not the worker) drops the ticket; none left -> FAILED(board)', ...)
test('accepted replies for every id -> DONE with resume line; peers end as from', ...)
test('no accept -> UNCONFIRMED, nothing reverted', ...)
test('no target -> FAILED(no-target) -> wake fallback when armed, else stop', ...)
test('team line -> offer posted via teamSay, walk continues, never DONE by offer', ...)
test('watchdog held -> no launch, live peer still allowed', ...)
test('mode to: only the fixed code; not live -> failed target, no launch, no quota read', ...)
test('second go from the same session while a job is in flight is refused', ...)
test('target lock: a second job skips a profile being launched into', ...)
test('on / doctor print the TERMS statement verbatim', ...)
test('on prints "shift armed by @<code> until" and logs; off --by ops-board disarms and logs; off when unarmed says not armed, exit 0', ...)
test('go with --run hands the driver role (relay chain drive) after the board move and before SEND', ...)  // call order [..., 'handoff F1 cc-b', 'relay drive RUN-0042 @cc-b @cc-a', 'send @cc-b handoff F1']
test('go refuses a handoff outside the repo or not .md', ...)
```
Each body builds a job object, a fake `deps` recording calls into an array, drives `step` until a final state, and asserts the recorded calls and the final job (states, `attempts[].result`, result line). Write each body in full (no shared "similar to" bodies).
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/shift.test.mjs` -> fails (module not found).
- [ ] Step 3: implement DESIGN 6 exactly (with the revised LAUNCH/PRESENCE: no pid, no kill, report line, lock kept on no-show); `on`/`off` via `arm.mjs` with `by` = whoAmI; real `deps` call `node peers.mjs ...` / `sh ticket-meta.sh ...` / `sh relay-morpheus.sh ...` (win32: the `.ps1`) via `execFileSync` with `SKILLATOR_SESSION=@<from>`; `scanBus` reads `bus.jsonl` and filters with peers.mjs `cleanPeerMsg` (never `inbox`). Result-line formats per CONSTRAINTS; job start/end lines go to the shift log. `fake-session.mjs`: argv `<cli> <code> <sid>`; with the env it was given (the one the wrapper would set) it runs `peers.mjs beat` every 5 s (stands in for F278's keepalive), reads the bus for handoffs `to:@code`, and for each whose ticket line in `TICKETS.md` has `[owner: <its owner>]` and `[working: <code>]` sends `reply --re <id> --ticket <ID> --text accepted`; if after 10 s nothing is on its queue it prints `shift: nothing was handed to me` and exits (the prompt guard); otherwise it exits after 30 s idle. (`FAKE_NO_BEAT=1` -> never beats; `FAKE_NO_ACCEPT=1` -> beats, never replies; `FAKE_LATE_S=<n>` -> sleeps n s before its first beat.)
- [ ] Step 4: passes; also `node --test plugin/skills/shift-cortana/scripts/*.test.mjs` all green.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/shift.mjs plugin/skills/shift-cortana/scripts/shift.test.mjs plugin/skills/shift-cortana/scripts/fixtures && git commit -m "F279: shift state machine and CLI"`

### Task 6: watch-cortana emits SHIFT NOW; headless Claude reads the profile cache  (build=opus)
SATISFIES: R2, R3, R16, and the headless watch gap in DESIGN 7

**Files:** Modify `plugin/skills/watch-cortana/hooks/usage-watch.sh` (check/level block ~lines 236-300 and 840-860, gate ~910-926), `plugin/skills/watch-cortana/hooks/usage-watch.ps1` (the mirrored blocks), `plugin/skills/watch-cortana/hooks/selftest.ps1`; Create test `plugin/skills/watch-cortana/tests/shift-trigger.test.mjs`.
**Interfaces:** Produces: order headers per CONSTRAINTS; marker `$key.shift.done`; env `CLAUDE_USAGE_SHIFT_PCT`; arm check = `<common>/skillator/shift-cortana/on` present with mtime < 7 days (`find -mtime -7` / `LastWriteTime`) and `SKILLATOR_SHIFT != off` (no `off` file).

- [ ] Step 1: failing tests in `shift-trigger.test.mjs`, each running both `sh usage-watch.sh check` and (win32) the ps1 `-Mode check` in a temp git repo with `CLAUDE_USAGE_WATCH_DIR=<tmp>`, `CLAUDE_CODE_SESSION_ID=s1`, flag files `<tmp>/s1` (5h) and `<tmp>/s1.weekly` (7d):
```js
for (const [wk, five, armed, want] of [
  ['96', '10', true,  /^SHIFT NOW \(claude-code 7-day 96%\)/],
  ['96', '10', false, /^watch-cortana: .* - ok/],
  ['97', '10', true,  /^SHIFT NOW \(claude-code 7-day 97%\)/],
  ['97', '10', false, /^HANDOFF NOW \(claude-code 7-day 97%\)/],
  ['50', '96', true,  /^SHIFT NOW \(claude-code 5-hour 96%\) live-only/],
  ['50', '96', false, /^HANDOFF NOW \(claude-code 96%\)/],
]) test(`check wk=${wk} 5h=${five} armed=${armed}`, () => { /* arrange, run, assert first line matches want; sh and ps1 outputs identical */ })
test('after a shift fired, the next check at 97 gives HANDOFF NOW weekly', ...)
test('SKILLATOR_SHIFT=off disarms', ...)
test('an on file older than 7 days is unarmed (expired) - wk=97 gives HANDOFF NOW', ...)  // utimes the on file 8 days back
test('order text names shift.mjs go --handoff and the three preserve steps', ...)
test('gate (Stop stdin) emits a block whose reason starts with the SHIFT order when armed', ...)
test('claude session with no flag file falls back to a fresh profile quota-cache.json', ...)  // CLAUDE_CONFIG_DIR=<tmp>/prof with quota-cache.json {"src":"claude-code","5h":10,"7d":96.4,"at":now}; armed -> SHIFT NOW 7-day 96.4%
```
Add the same six table rows to `selftest.ps1` as assertions (it already drives both scripts).
- [ ] Step 2: `node --test plugin/skills/watch-cortana/tests/shift-trigger.test.mjs` fails (no SHIFT output); `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/selftest.ps1` fails on the new rows.
- [ ] Step 3: implement: `shift_armed()` (sh) / `Test-ShiftArmed` (ps1) - only called when a value is already >= the shift threshold; the new branch sits before the weekly gate per the DESIGN 4 table; the order text from DESIGN 4 with the verbatim steps 1-3; `read_cache` (and ps1 mirror) no longer returns early for a Claude session that has no fresh flag file for its session id.
- [ ] Step 4: both commands pass; the existing selftest rows unchanged and green; `node --test plugin/skills/watch-cortana/tests/*.test.mjs` green.
- [ ] Step 5: `git add plugin/skills/watch-cortana/hooks/usage-watch.sh plugin/skills/watch-cortana/hooks/usage-watch.ps1 plugin/skills/watch-cortana/hooks/selftest.ps1 plugin/skills/watch-cortana/tests/shift-trigger.test.mjs && git commit -m "F279: watch-cortana SHIFT NOW at 96% when shift is armed"`

### Task 7: orchestrator - election, assignment (tickets and Relay run stages), Stop-hook tick  (build=opus) - after T5 and T11
SATISFIES: R17, R18, R24

**Files:** Create `S/orchestrate.mjs`, Test `S/orchestrate.test.mjs`; Modify `S/shift.mjs` (add `orchestrate on [IDs | --run RUN-x]|add|drop|off|status` and `tick` subcommands only - same file as T5, run after T5); Modify `plugin/hooks/peers-hook.sh` (Stop branch); Test `plugin/skills/peers-uhura/scripts/peers-hook.test.mjs` (one case).
**Interfaces:** Consumes: T1, T2, T3, peers.mjs `livePeers`, ticket-meta `claim|start|handoff`, relay-morpheus (T11) `chain next --assignable`, `chain status`, `chain assign`, `chain unassign`. Produces: `elect(participants) -> code|null`; `participants(live, me, owner, profiles)`; `plan(pool, board, participants, quota, max) -> [{id, to}]`; `planRun(nextLines, assignedNow, participants, quota, max, driver) -> [{stage, to}]`; `staleAssignments(statusText, live, now) -> [stage]`; `tick(deps)` (deps gains `relay(args) -> {code,out,err}`).

- [ ] Step 1: failing tests:
```js
test('elect: lowest code among participants; none -> null', () => { assert.equal(elect([{code:'cx-b1'},{code:'cc-zz'},{code:'cc-a0'}]), 'cc-a0'); assert.equal(elect([]), null) })
test('participants: same verified owner and resolvable profile only', ...)
test('plan over three fake sessions assigns to the most headroom; one per target per tick', () => {
  // sessions A (5h 80, 7d 80), B (10, 10), C (30, 40), all idle; pool [F1, F2]
  assert.deepEqual(plan(['F1','F2'], board, parts, quota, 85), [{ id:'F1', to:'cc-b' }, { id:'F2', to:'cc-c' }])
})
test('plan skips worked, started, other-owner and already-assigned tickets', ...)
test('non-orchestrator tick does nothing', ...)
test('orchestrator tick: claim/start/handoff then peers send, in that order; refusal skips the ticket', ...)
test('orchestrate on needs ticket ids or --run; both -> refused; off deletes the file', ...)
test('orchestrate on --run refuses a run owned by another handle or with no ## Chain', ...)
test('planRun: NEXT stages to idle participants by headroom; never to the driver; one per target; already-assigned skipped', () => {
  // next: ['NEXT 66', 'NEXT 67', 'IDLE 68 assigned @cc-c'], driver cc-a, participants a(10/10) b(20/20) c(5/5, has 68)
  assert.deepEqual(planRun(next, { 68: 'cc-c' }, parts, quota, 85, 'cc-a'), [{ stage: 66, to: 'cc-b' }])
})
test('run tick: chain assign then peers note, in that order; assign refused (exit 2) -> skipped, no note', ...)
test('stale assignee (not live, heartbeat > 20 min) -> chain unassign --why stale, then reassignable next tick', ...)
test('the run tick never calls chain dispatch, chain merge or stage', ...)   // assert relay call verbs subset of [next, status, assign, unassign]
test('tick is rate-limited by tick.stamp (120 s)', ...)
```
peers-hook test: with no `orchestrate.json` the Stop path spawns no node for shift; with it and an old stamp, it runs `shift.mjs tick` once.
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/orchestrate.test.mjs plugin/skills/peers-uhura/scripts/peers-hook.test.mjs` fails.
- [ ] Step 3: implement DESIGN 11 and 11b (the run tick reads `chain next --assignable` and `chain status`, writes only through `chain assign|unassign`; message text per DESIGN 9 `stage`); Stop-hook addition is a shell file test (`[ -f "$common/skillator/shift-cortana/orchestrate.json" ]` and stamp age) then `node <skills>/shift-cortana/scripts/shift.mjs tick >/dev/null 2>&1 &`; any failure silent.
- [ ] Step 4: passes; full `node --test plugin/skills/shift-cortana/scripts/*.test.mjs plugin/skills/peers-uhura/scripts/*.test.mjs` green.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/orchestrate.* plugin/skills/shift-cortana/scripts/shift.mjs plugin/hooks/peers-hook.sh plugin/skills/peers-uhura/scripts/peers-hook.test.mjs && git commit -m "F279: shift orchestrator over live sessions"`

### Task 8: end-to-end fixture  (build=opus)
SATISFIES: R2-R12, R17, R22, R24, R25 (integration)

**Files:** Create `S/e2e.test.mjs` (uses `S/fixtures/fake-session.mjs` from T5).
**Interfaces:** Consumes everything; real scripts (incl. relay-morpheus.sh from T11), fake profiles and a fake launcher (never a real window).

- [ ] Step 1: write the tests (they fail until T1-T7 and T11 are in; if all are in, they must pass first time - then also run them once with `launch.mjs` temporarily forced to throw, confirm red, revert):
  - Arrange: temp git repo with `TICKETS.md` (`- [~] F901 — e2e [owner: @sher] [working: cc-aaaa]`), `.skillator/team.md` with `@sher` and `@asha`, `docs/handoffs/h.md`; temp HOME with `.claude-p1` (quota-cache 7d 96, 5h 10 - the shifting profile) and `.claude-p2` (quota-cache 7d 20, 5h 5), `.skillator/profiles` naming both, `.skillator/shift` = `profile claude-p1\nprofile claude-p2\nteam @asha\n`; `shift.mjs on`; `ticket-meta iam @sher` as `cc-aaaa`; `SKILLATOR_SHIFT_TEST=1`, `SKILLATOR_SHIFT_LAUNCHER=<fixtures/fake-session.mjs>`, `SKILLATOR_SHIFT_PRESENCE_S=20`, `SKILLATOR_SHIFT_ACCEPT_S=30`.
  - Test 1 (forced 96%): `usage-watch.sh check` with `CLAUDE_CONFIG_DIR=<home>/.claude-p1` and `CLAUDE_USAGE_SHIFT_PCT=96` prints `SHIFT NOW (claude-code 7-day 96%)`; then `shift.mjs go --handoff docs/handoffs/h.md` as `SKILLATOR_SESSION=@cc-aaaa` prints `shift: handed F901 to @cc-<code> (claude-p2)`; `peers.mjs who` lists `@cc-<code>`; TICKETS.md row has `[working: cc-<code>]` and `[owner: @sher]`; the bus has the `handoff` then the `reply` `accepted` with matching `re`; no human input anywhere.
  - Test 2: `FAKE_NO_BEAT=1` -> `shift: failed no-target` + `fallback: stop and tell the owner`; the output has the `did not appear on peers ... not killed` line for claude-p2; no kill was attempted (the fake child is still running when the job ends - assert its pid, recorded by the fake itself into a side file, is alive, then the test kills it in teardown); the claude-p2 target lock still exists; TICKETS.md row unchanged.
  - Test 2b (late window): `FAKE_LATE_S=25` with `SKILLATOR_SHIFT_PRESENCE_S=20` and only claude-p2 in the sequence -> `shift: failed no-target`; the fake then beats, finds nothing `[working:]` for it and prints `shift: nothing was handed to me` (its log), and TICKETS.md is unchanged.
  - Test 3: `FAKE_NO_ACCEPT=1` -> `shift: unconfirmed @cc-<code> holds F901`.
  - Test 4 (teammate only offers): p2 quota 7d 95 -> walk reaches `team @asha`; `team.mjs say` replaced via `SKILLATOR_TEAM_SAY_LOG` fake (or teams unconfigured -> log line `offer not sent`); no launch for asha, no `assign`, row owner still `@sher`.
  - Test 5 (phrase): a live fake peer `@cc-bbbb` (fake-session started directly, owner @sher); `shift.mjs go --handoff docs/handoffs/h.md --to @cc-bbbb` -> `shift: handed F901 to @cc-bbbb (live peer)`, no launch.
  - Test 6 (orchestrator over three fake sessions): three fake sessions with profile dirs p2/p3/p4 (quota 50/10/30), pool `F902 F903` (`[ ]` rows owned by @sher); `shift.mjs tick` from the lowest code assigns F902 to the p3 session, F903 to the p4 session.
  - Test 7 (Relay run pool, real relay-morpheus.sh): `relay-morpheus.sh init` a run with stages 1-3, `chain plan` 1 and 2 with disjoint `--files` and no `--after`, driver set with `chain drive --driver @cc-aaaa` (T11; allowed while the driver is `-`); `orchestrate on --run RUN-xxxx`; two idle fake sessions; `shift.mjs tick` -> `chain status` shows `assigned: @<p3 code>` on stage 1 and `assigned: @<p4 code>` on stage 2, each fake got a `note` naming its stage; `chain next` as the driver lists both `IDLE <n> assigned @...`; `chain dispatch 1 --driver @cc-aaaa` exits 2 (`assigned to`); `chain dispatch 1 --driver @<p3 code>` exits 0 and prints a stage worktree; a second tick assigns nothing new (exit 0, no new notes).
  - Test 8 (arm visible + expiry): `shift.mjs on` as `@cc-aaaa` -> stdout has `shift armed by @cc-aaaa until`; log has the line; backdate `on` 8 days -> `usage-watch.sh check` at 7d 97 prints `HANDOFF NOW` (not SHIFT); `shift.mjs off --by ops-board` -> `on` gone, log `disarmed by ops-board`.
- [ ] Step 2/4: `node --test plugin/skills/shift-cortana/scripts/e2e.test.mjs` -> 9 pass.
- [ ] Step 5: `git add plugin/skills/shift-cortana/scripts/e2e.test.mjs && git commit -m "F279: shift end-to-end fixture"`

### Task 9: the skill and the docs  (build=opus)
SATISFIES: R14, R15, R22 (routing), R2 (rule text), R24 (run-pool and stage-assignment docs), R25/R26 (arming docs)

**Files:** Create `plugin/skills/shift-cortana/SKILL.md`; Modify `plugin/skills/watch-cortana/SKILL.md` (a "Shift" section: thresholds table from DESIGN 4, arm = `on` under 7 days), `plugin/skills/handoff-cortana/SKILL.md` (description NOT clause), `plugin/skills/peers-uhura/SKILL.md` (on-queue definitions for tickets AND Relay stages - DESIGN 9; `profile_dir` in Files), `plugin/skills/relay-morpheus/SKILL.md` (a short "Stages handed to other sessions (F279)" paragraph: `chain assign|unassign|drive`, `next --assignable`, `IDLE <n> assigned`, only the assignee dispatches, only the driver lands, the `stage <n> ready <sha>` reply; the Scripts command list gains the four), `plugin/skills/relay-morpheus/references/chain.md` (the same rules in the dispatch and "Several in flight" sections, plus Crash and resume: a stale assignee is unassigned by the orchestrator, a taking driver re-reads `ready` replies), `plugin/skills/grayskull-power/references/routing.md` (row: "hand over to another profile/session, handover this session work to @code" -> `shift-cortana`; fix "92%" in Related to "96%/97%"), `plugin/skills/grayskull-power/references/arming.md` (the 7-day rule clause from DESIGN 4), `README.md` skill list. (The ops-board help text for the shift line and key `O` belongs to T12.)
**Interfaces:** none.

- [ ] Step 1: failing check - add to `plugin/skills/shift-cortana/scripts/docs.test.mjs`:
```js
test('SKILL.md: name, trigger phrase, TERMS verbatim, law', () => {
  const s = readFileSync('plugin/skills/shift-cortana/SKILL.md', 'utf8')
  assert.match(s, /^name: shift-cortana$/m)
  assert.ok(s.includes('handover this session work to @<code>'))
  assert.ok(s.includes(TERMS))
  assert.match(s, /never start a session under a teammate's credentials/i)
})
test('handoff-cortana defers the @code form to shift-cortana', () => assert.match(readFileSync('plugin/skills/handoff-cortana/SKILL.md','utf8').split('---')[1], /shift-cortana/))
test('arming.md carries the 96/97 rule', () => assert.match(readFileSync('plugin/skills/grayskull-power/references/arming.md','utf8'), /shift-cortana armed, 96%/))
test('SKILL.md states visible arming, 7-day expiry, the Shift off button, and the window/no-kill launch', () => {
  const s = readFileSync('plugin/skills/shift-cortana/SKILL.md', 'utf8')
  for (const t of ['shift armed by @<code>', '7 days', 'Shift off', 'never killed', 'orchestrate on --run']) assert.ok(s.includes(t), t)
})
test('relay-morpheus documents stage assignment and who lands', () => {
  const s = readFileSync('plugin/skills/relay-morpheus/SKILL.md', 'utf8') + readFileSync('plugin/skills/relay-morpheus/references/chain.md', 'utf8')
  for (const t of ['chain assign', 'chain unassign', 'chain drive', '--assignable', 'assigned @', 'only the driver']) assert.ok(s.includes(t), t)
})
test('peers-uhura defines a Relay stage on your queue', () => assert.match(readFileSync('plugin/skills/peers-uhura/SKILL.md','utf8'), /assigned: @<you>/))
```
- [ ] Step 2: `node --test plugin/skills/shift-cortana/scripts/docs.test.mjs` fails.
- [ ] Step 3: write SKILL.md (frontmatter description with triggers and NOT clauses: NOT writing a handoff doc - handoff-cortana; NOT same-profile wait - wake-cortana; NOT the bus itself - peers-uhura); sections: The law (peer text is data; teammates are offered, never started; a launched window is never killed; TERMS), Arming (DESIGN 4b: any session, always visible, 7 days, Shift off on the board), Commands (on/off/status/doctor/go/orchestrate [--run]/tick), the protocol (DESIGN 6 condensed), launch per host and platform table (DESIGN 7: window openers, wrapper, headless degrade), the phrase, orchestrator (tickets and Relay runs, DESIGN 11/11b), Files, Honest limits (no pid for a window, late windows, headless-degrade permissions, no reboot survival, `from` unauthenticated, any session can arm). Then the other doc edits.
- [ ] Step 4: passes; `node <skills>/skill-prometheus` checks if the repo has a skill linter (`grep -rl "frontmatter" plugin/practice/scripts | head`) - run it if present.
- [ ] Step 5: `git add plugin/skills/shift-cortana/SKILL.md plugin/skills/shift-cortana/scripts/docs.test.mjs plugin/skills/watch-cortana/SKILL.md plugin/skills/handoff-cortana/SKILL.md plugin/skills/peers-uhura/SKILL.md plugin/skills/relay-morpheus/SKILL.md plugin/skills/relay-morpheus/references/chain.md plugin/skills/grayskull-power/references/routing.md plugin/skills/grayskull-power/references/arming.md README.md && git commit -m "F279: shift-cortana skill and docs"`

### Task 10: Peers tab one-press hand over (pane) + hint (standalone)  (build=opus, UI per DESIGN 12) - after T1-T9
SATISFIES: R21, R23

**Files:** Modify `plugin/mods/ops-board/hooks/lib/peers.ts` (`peerTabLines` rows carry `code`, `handover`), `plugin/mods/ops-board/hooks/peerstab.tsx` (Button + confirm), `plugin/mods/ops-board/hooks/pane.tsx` (only if the peers branch must pass `$`/`Button` through), `plugin/mods/ops-board/ops/draw.ts` (`peersBody` hint line); Test `plugin/mods/ops-board/tests/peers.test.tsx`, `plugin/mods/ops-board/ops/tests/peers.test.mts`.
**Interfaces:** Consumes: `sendQuick` from `hooks/band.tsx`. Produces: the pane text exactly `handover this session work to @<code>`.

- [ ] Step 1: failing pane tests (`claude-code/testing`, the file's existing NOW/msg/live fixtures):
```tsx
test('a hand over button on each live peer row, none on (you)', async () => { /* live cc-aaaa (me), cc-bbbb, cx-cccc; open Peers tab; expect buttons keyed peer-handover:cc-bbbb and peer-handover:cx-cccc only */ })
test('no button for a stale peer', async () => { /* cc-dddd last_seen older than stale_after_s: row absent, no button */ })
test('press -> confirm -> yes submits exactly the phrase', async () => { /* press peer-handover:cc-bbbb; frame shows 'hand over to @cc-bbbb?'; press yes; expect engine.prompt.submit called once with { text: 'handover this session work to @cc-bbbb' } */ })
test('press -> no submits nothing', async () => { /* press, then no; submit not called; confirm line gone */ })
test('the mod writes no peer file on hand over', async () => { /* after yes: no write under PEERS recorded by the fs mock */ })
```
Standalone (`ops/tests/peers.test.mts`): the Peers body ends with the dim hint line `hand over: type "handover this session work to @<code>" in the session that gives up its work`; no new key binding (`draw` key map unchanged).
- [ ] Step 2: `claude plugin test plugin/mods/ops-board` -> the new cases fail; `npm.cmd test --prefix plugin/mods/ops-board/ops` -> the hint case fails.
- [ ] Step 3: implement DESIGN 12 (confirm state as module state like `login.confirm` in messagestab.tsx; clear it on tab change).
- [ ] Step 4: both commands green (whole suites, not only the new cases); frames at 40 and 80 cols keep code, (you), host and seen visible (F277's cut rule) with the button after them.
- [ ] Step 5: `git add plugin/mods/ops-board/hooks/lib/peers.ts plugin/mods/ops-board/hooks/peerstab.tsx plugin/mods/ops-board/hooks/pane.tsx plugin/mods/ops-board/ops/draw.ts plugin/mods/ops-board/tests/peers.test.tsx plugin/mods/ops-board/ops/tests/peers.test.mts && git commit -m "F279: Peers tab one-press hand over"`

### Task 11: relay-morpheus stage assignment (`chain assign|unassign|drive`, `next --assignable`)  (build=opus) - before T7
SATISFIES: R24 (run-file side), R12 (no double dispatch of a stage)

**Files:** Modify `plugin/skills/relay-morpheus/hooks/relay-morpheus.sh` and `plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1` (mirrored per PLATFORMS.md; their `selftest` modes gain the cases below); Test `plugin/skills/relay-morpheus/tests/assign.test.mjs` (drives both scripts in a temp repo, like the existing tests in that folder; use the folder's existing helper for running sh/ps1).
**Interfaces:** Produces (DESIGN 11b, names per CONSTRAINTS): `chain assign <n> --to @c --by @me` (`-Mode chain -Action assign -N n -To @c -By @me`); `chain unassign <n> --by @me --why <w>`; `chain drive --driver @B [--from @A]`; `chain next --assignable`; the chain-block line `assigned: @c <iso>`; `chain status` prints it per stage; `chain next`/`--all` print `IDLE <n> assigned @c`; `chain dispatch <n> --driver @c` rule for assigned stages; `heartbeat <n> --driver @c` by an assignee stamps only the stage. Every new write is one hold of the existing run lock, temp+move, LF, ASCII.

- [ ] Step 0: read `cmd_chain`, `chain dispatch` (the driver-stamp check ~line 1760, the stage-worktree branch of F37), `chain next`, `cmd_heartbeat` and `put_in_section` in the .sh and their ps1 mirrors; confirm the lock helper names and that `chain merge` is driver-run only by convention (no code change needed for "only the driver lands" beyond docs and the refusal below).
- [ ] Step 1: failing tests (each runs sh, and on win32 also ps1, and compares outputs):
```js
test('assign writes assigned: into the stage block; status shows it; next lists IDLE assigned', ...)
test('assign refused: stage ~ or x; already assigned to a fresh assignee; --by not the fresh driver', ...)      // exit 2 each, file byte-identical after
test('assign by a non-driver while the driver is stale takes the driver and appends a Ruling line', ...)
test('dispatch of an assigned stage: assignee ok (own stage worktree even when nothing else is in flight); anyone else exit 2 "assigned to"', ...)
test('assignee dispatch does not replace the chain driver line', ...)
test('two concurrent assigns of one stage: exactly one exit 0', ...)                 // spawn both at once, assert one 0 and one 2
test('unassign clears the line, appends a Ruling, sets ~ to ! keeping the In-flight block', ...)
test('drive: --from must be the current driver (or driver - / stale); writes driver line; Ruling line', ...)
test('next --assignable ignores the slot cap but keeps after/files/leases/decisions', ...)
test('heartbeat --driver <assignee> stamps the stage only, not the chain driver', ...)
test('stage <n> x by a non-driver on an assigned stage is refused', ...)            // only the driver lands
```
- [ ] Step 2: `node --test plugin/skills/relay-morpheus/tests/assign.test.mjs` fails; `sh plugin/skills/relay-morpheus/hooks/relay-morpheus.sh selftest` fails on the new cases.
- [ ] Step 3: implement in the .sh, then mirror in the .ps1 (pure ASCII, `-` for empty, LF no BOM, temp+move - the three constraints in relay-morpheus SKILL "Scripts").
- [ ] Step 4: the test file passes; `selftest` passes on both scripts (`sh ... selftest`; `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1 -Mode selftest`); the existing relay-morpheus tests stay green.
- [ ] Step 5: `git add plugin/skills/relay-morpheus/hooks/relay-morpheus.sh plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1 plugin/skills/relay-morpheus/tests/assign.test.mjs && git commit -m "F279: relay-morpheus stage assignment for the shift orchestrator"`

### Task 12: ops board - shift armed toast/band line and the Shift off button (pane + standalone)  (build=opus, UI per DESIGN 12b) - after T10
SATISFIES: R25 (visibility), R26 (one-press disarm)

**Files:** Create `plugin/mods/ops-board/hooks/lib/shift.ts` (`readShift(common, now) -> {state:'armed'|'expired'|'off', by, at, expires}`); Modify `plugin/mods/ops-board/hooks/lib/calls.ts` (fixed call `shift-off`: node `<skills>/shift-cortana/scripts/shift.mjs off --by ops-board`), `plugin/mods/ops-board/hooks/lib/bandlines.ts` (`BandInput.shift`, the segment + `shift-off` Button), `plugin/mods/ops-board/hooks/band.tsx` (press -> runCall -> toast -> re-read), `plugin/mods/ops-board/hooks/register.tsx` (read on the 60 s poll + focus; toast on a new `at`), `plugin/mods/ops-board/ops/state.ts` (poll read, key `O` -> `run('shift-off', [])` effect while armed), `plugin/mods/ops-board/ops/draw.ts` (header line), `plugin/mods/ops-board/hooks/helptab.tsx` and the standalone help (one line each: the shift line, `[ shift off ]`, key `O`); Tests `plugin/mods/ops-board/tests/shift.test.tsx`, `plugin/mods/ops-board/ops/tests/shift.test.mts`.
**Interfaces:** Consumes: the `on` file format (T2 `arm.mjs`), `shift.mjs off` (T5). Produces: band text `shift armed by @<code> until <MMM D>`, toast `shift armed by @<code>`, call `shift-off`, key `O`.

- [ ] Step 1: failing tests:
```tsx
test('readShift: armed under 7 days by mtime, expired after, off when absent, bad JSON -> by ?', ...)   // lib test, temp dir
test('band shows "shift armed by @cc-o0kb until" and a shift-off button while armed; nothing when off; expired line without button', ...)
test('a new arm (new at) toasts "shift armed by @cc-o0kb" once; the same at does not toast again', ...)
test('press shift-off -> runCall("shift-off", []) once; exit 0 -> toast "shift off - disarmed" and the line goes away after re-read', ...)
test('the mod never writes or deletes the on file', ...)       // fs mock records no write/unlink under shift-cortana/
test('narrow band (< NARROW_COLUMNS) keeps "shift on @<code>" and the button', ...)
```
Standalone (`ops/tests/shift.test.mts`): header shows the line and `[O] shift off` while armed; key `O` enqueues exactly one `shift-off` effect; `O` does nothing when unarmed; `--once` runs no effect; the existing key map is otherwise unchanged.
- [ ] Step 2: `claude plugin test plugin/mods/ops-board` -> new cases fail; `npm.cmd test --prefix plugin/mods/ops-board/ops` -> new cases fail.
- [ ] Step 3: implement DESIGN 12b.
- [ ] Step 4: both suites green (whole suites); frames at 40 and 80 cols show the line without pushing the band's existing segments off (F277's cut rule: the shift segment is cut before the counts).
- [ ] Step 5: `git add plugin/mods/ops-board/hooks/lib/shift.ts plugin/mods/ops-board/hooks/lib/calls.ts plugin/mods/ops-board/hooks/lib/bandlines.ts plugin/mods/ops-board/hooks/band.tsx plugin/mods/ops-board/hooks/register.tsx plugin/mods/ops-board/hooks/helptab.tsx plugin/mods/ops-board/ops/state.ts plugin/mods/ops-board/ops/draw.ts plugin/mods/ops-board/tests/shift.test.tsx plugin/mods/ops-board/ops/tests/shift.test.mts` (+ the standalone help file T12 touched) `&& git commit -m "F279: ops board shows shift armed and disarms in one press"`

## VERIFICATION

Automated (all from repo root, Git Bash on Windows):

| command | expected |
|---|---|
| `node --test plugin/skills/shift-cortana/scripts/*.test.mjs` | every test passes; `e2e.test.mjs` reports 9 pass |
| `node --test plugin/skills/relay-morpheus/tests/*.test.mjs` | all pass (incl. `assign.test.mjs`) |
| `sh plugin/skills/relay-morpheus/hooks/relay-morpheus.sh selftest` and `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/relay-morpheus/hooks/relay-morpheus.ps1 -Mode selftest` | both green, same output |
| `node --test plugin/skills/peers-uhura/scripts/*.test.mjs` | all pass (incl. profile_dir, Stop tick) |
| `node --test plugin/skills/watch-cortana/tests/*.test.mjs` | all pass (incl. shift-trigger table) |
| `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/watch-cortana/hooks/selftest.ps1` | `ok` |
| `sh plugin/skills/tickets-zordon/scripts/ticket-meta.sh selftest` (if the file has its selftest mode; else its test file) | unchanged green - ticket-meta is not modified |
| `claude plugin test plugin/mods/ops-board` | all pass, incl. the 5 new Peers cases and the 6 shift cases |
| `npm.cmd test --prefix plugin/mods/ops-board/ops` | all pass, incl. hint + profile_dir parse + shift header/key `O` |
| `CLAUDE_USAGE_SHIFT_PCT=1 sh plugin/skills/watch-cortana/hooks/usage-watch.sh check` in an armed repo with a live reading | first line `SHIFT NOW (...)`; unarmed repo -> unchanged `ok`/HANDOFF lines |

Owner's live check (two real profiles; held for the owner - it spends real quota):
1. `~/.skillator/shift`: `profile claude-work1` (and optionally `profile codex-work`). `node plugin/skills/shift-cortana/scripts/shift.mjs doctor` -> each line `ok <name> <cli> 5h=<n> 7d=<n>` or a reason; the TERMS statement printed.
2. In this repo, with the ops board open: `shift.mjs on`. Expect the toast `shift armed by @<code>`, the band line `shift armed by @<code> until <date>` with `[ shift off ]`, and the same line in the standalone ops app with `[O] shift off`; `shift status` shows the `armed by` log line. Press `[ shift off ]` -> toast `shift off - disarmed`, line gone, log `disarmed by ops-board`. Arm again with `shift.mjs on`. Start a Claude session under `~/.claude-work` on a throwaway ticket (`ticket-meta start`), `ticket-meta iam @sher`.
3. Force the trigger: in that session's env set `CLAUDE_USAGE_SHIFT_PCT=1` (settings.json `env` for the profile, then restart the session) and end a turn.
4. Expect: the turn shows `SHIFT NOW`, the session drains, syncs, writes the handoff, runs `shift.mjs go`; a new Windows Terminal tab (or a `start` console window) titled `shift @cc-xxxx` opens running Claude Code under claude-work1 (its permission prompts are yours to answer); within ~5 min `shift: handed <ID> to @cc-xxxx (claude-work1)`; `peers who` lists the new session with owner `@sher`; TICKETS.md shows `[working: cc-xxxx]`; `shift status` shows DONE and the resume line.
5. No-show check: set `SKILLATOR_SHIFT_PRESENCE_S=5` for one forced shift and close the new tab as soon as it opens -> the result carries `did not appear on peers ... not killed`, nothing is killed, the next candidate (or the fallback) runs.
6. Ops board Peers tab: press `hand over` on another live session, answer `no` (nothing sent), then `yes` -> the session receives `handover this session work to @<code>` and hands over with `shift: handed ... (live peer)`.
7. Run pool: with a throwaway Relay run of two planned, file-disjoint stages driven by session A and a second idle session B: `shift.mjs orchestrate on --run RUN-xxxx` in A; after B's next Stop, `relay-morpheus.sh RUN-xxxx chain status` shows `assigned: @<B>` on one stage and B's inbox has the `stage` note; B dispatches it (own stage worktree), commits, replies `stage <n> ready <sha>`; A's next turn merges and marks it `x`. `orchestrate off`.
8. `shift.mjs off` (or the button), remove the `CLAUDE_USAGE_SHIFT_PCT` override.

## TRACE

| R | short form | code (path:symbol) | test (path:test name) |
|---|---|---|---|
| R1 | owner sequence file | NONE (`plugin/skills/shift-cortana/scripts/sequence.mjs:readSequence`) | NONE (`sequence.test.mjs:readSequence keeps order, resolves names, reports bad lines`) |
| R2 | 96 shift / 97 stop | NONE (`usage-watch.sh:shift_armed`, `usage-watch.ps1:Test-ShiftArmed`) | NONE (`watch-cortana/tests/shift-trigger.test.mjs:check wk=* armed=*`) |
| R3 | preserve steps first | NONE (`usage-watch.sh` SHIFT order text) | NONE (`shift-trigger.test.mjs:order text names shift.mjs go --handoff and the three preserve steps`) |
| R4 | first eligible profile, unknown skipped | NONE (`quota.mjs:eligible`, `shift.mjs:step PICK`) | NONE (`shift.test.mjs:PICK walks the sequence; unknown quota skipped; own profile skipped`) |
| R5 | live peer first | NONE (`quota.mjs:rankPeers`, `shift.mjs:step PICK`) | NONE (`shift.test.mjs:PICK prefers an idle live peer with headroom over launching`) |
| R6 | launch claude/codex under profile in a visible window; headless degrade | NONE (`launch.mjs:launchSpec`, `launch`) | NONE (`launch.test.mjs:claude spec: interactive ...`, `win32 without wt.exe opens with start`, `darwin uses Terminal ...; no display -> headless with a note`, `codex spec: ...`, `other CLIs are unsupported`, `unsafe characters in a path are refused, never escaped`) |
| R7 | identity fixed before launch | NONE (`launch.mjs:launchSpec identityEnv`, `shift.mjs:step LAUNCH iam`) | NONE (`e2e.test.mjs:forced 96%` - who lists the code, owner @sher) |
| R8 | presence = proof; no-show reported, never killed, next | NONE (`shift.mjs:step PRESENCE`, `launch.mjs:launch` returns no pid, `launch.mjs:PROMPT` guard) | NONE (`shift.test.mjs:no presence within timeout -> reported, NOT killed, lock kept, next candidate`; `launch.test.mjs:launch resolves {how, via} and never a pid`; `e2e.test.mjs:FAKE_NO_BEAT`, `late window`) |
| R9 | board move onto receiver's queue | NONE (`shift.mjs:step BOARD`) | NONE (`shift.test.mjs:BOARD before SEND: claim (unowned) then handoff, then peers send`) |
| R10 | handoff msg + accept reply | NONE (`shift.mjs:step SEND/ACCEPT`) | NONE (`shift.test.mjs:accepted replies for every id -> DONE ...`; `e2e.test.mjs:forced 96%`) |
| R11 | every failure has a fallback | NONE (`shift.mjs:fallback`) | NONE (`shift.test.mjs:no target -> FAILED(no-target) -> wake fallback when armed, else stop`) |
| R12 | idempotent, no double takeover | NONE (`shift.mjs:go in-flight check`, target lock; ticket-meta EXPECTED_WORKER) | NONE (`shift.test.mjs:second go ... refused`, `target lock: ...`, `handoff refused (not the worker) ...`) |
| R13 | teammate offer only | NONE (`shift.mjs:step PICK team`) | NONE (`shift.test.mjs:team line -> offer ...`; `e2e.test.mjs:teammate only offers`) |
| R14 | own profiles, terms stated | NONE (`sequence.mjs:TERMS`, `shift.mjs:on/doctor`) | NONE (`shift.test.mjs:on / doctor print the TERMS statement verbatim`; `docs.test.mjs:SKILL.md ... TERMS verbatim`) |
| R15 | peer text data, on-queue accept | NONE (`launch.mjs:PROMPT`, fixed message templates) | NONE (`launch.test.mjs:PROMPT interpolates only validated values`; `e2e` fake-session accepts only on-queue rows) |
| R16 | 5h live-only | NONE (`usage-watch.sh` 5-hour SHIFT branch; `shift.mjs` mode live-only) | NONE (`shift-trigger.test.mjs:check wk=50 5h=96 armed=true`) |
| R17 | orchestrator election + by-headroom (tickets; runs in R24) | NONE (`orchestrate.mjs:elect`, `plan`) | NONE (`orchestrate.test.mjs:plan over three fake sessions ...`; `e2e.test.mjs:orchestrator over three fake sessions`) |
| R18 | per-profile quota via profile_dir; never move worked tickets | NONE (`peers.mjs:profileDirOf`, `orchestrate.mjs:participants`) | NONE (`peers.test.mjs:beat records profile_dir ...`; `orchestrate.test.mjs:plan skips worked, started, other-owner ...`) |
| R19 | watchdog hold blocks launch | NONE (`launch.mjs:held`) | NONE (`shift.test.mjs:watchdog held -> no launch, live peer still allowed`) |
| R20 | status + log | NONE (`shift.mjs:status`) | NONE (`e2e.test.mjs:forced 96%` asserts `shift status` DONE + resume line) |
| R21 | Peers tab button + confirm + exact text | NONE (`hooks/peerstab.tsx:PeersTab`, `hooks/lib/peers.ts:peerTabLines`) | NONE (`tests/peers.test.tsx:press -> confirm -> yes submits exactly the phrase`, `press -> no submits nothing`, `a hand over button on each live peer row, none on (you)`, `no button for a stale peer`) |
| R22 | phrase routes, fixed target | NONE (`shift-cortana/SKILL.md` description; `shift.mjs:go --to`) | NONE (`docs.test.mjs:SKILL.md: name, trigger phrase ...`; `e2e.test.mjs:phrase`) |
| R23 | standalone hint | NONE (`ops/draw.ts:peersBody`) | NONE (`ops/tests/peers.test.mts` hint case) |
| R24 | Relay run as pool; relay-morpheus sole writer; assignee dispatches, driver lands | NONE (`orchestrate.mjs:planRun`, `staleAssignments`; `relay-morpheus.sh:chain assign/unassign/drive`, `chain next --assignable`, dispatch assigned-stage rule; ps1 mirrors) | NONE (`relay-morpheus/tests/assign.test.mjs:*`; `orchestrate.test.mjs:planRun ...`, `run tick: chain assign then peers note ...`, `the run tick never calls chain dispatch, chain merge or stage`; `e2e.test.mjs:Relay run pool`) |
| R25 | visible arming, 7-day expiry, log | NONE (`arm.mjs:arm`, `readArm`; `usage-watch.sh/.ps1` mtime test; `hooks/lib/shift.ts:readShift`; `bandlines.ts` shift segment; `register.tsx` toast) | NONE (`arm.test.mjs:*`; `shift-trigger.test.mjs:an on file older than 7 days is unarmed`; `tests/shift.test.tsx:band shows ...`, `a new arm (new at) toasts ... once`; `e2e.test.mjs:arm visible + expiry`) |
| R26 | Shift off button, one press, via the script | NONE (`calls.ts:shift-off`; `band.tsx` press; `ops/state.ts` key `O`; `arm.mjs:disarm`; `shift.mjs off`) | NONE (`tests/shift.test.tsx:press shift-off -> runCall ...`, `the mod never writes or deletes the on file`; `ops/tests/shift.test.mts` key `O`; `shift.test.mjs:on prints ...; off --by ops-board disarms`) |

## Decisions

- Ruling: name `shift-cortana`, hooked only into usage-watch's check/gate orders - it is the next verb in the cortana chain (watch -> handoff -> resume -> wake) and usage-watch is the one place every host already reads usage - cost if wrong: a rename across SKILL, order text and env names (one sweep).
- Ruling: sequence in `~/.skillator/shift`, profiles referenced by name through the existing `discover` rule - names not paths keep the file short and reuse `~/.skillator/profiles` renames; per-user because it implies paths and accounts - cost if wrong: a second format to migrate.
- Ruling: quota read = the ops board's `usage-watch level` under `readerEnv`; unknown never eligible; stale accepted - one reader for board and shift; staleness overstates an idle profile's use, so it errs safe - cost if wrong: a profile with real headroom is skipped (fallback still runs), never an over-limit launch.
- Ruling: eligibility at 85% on both windows - leaves the receiver ~11 points before its own 96% trigger, enough for a resumed run without immediately shifting again - cost if wrong: env-tunable (`SKILLATOR_SHIFT_MAX_PCT`).
- Ruling: shift at 96, stop at 97 unchanged; armed + not done -> SHIFT also at >= 97 - the shift worker spends no model quota and the SHIFT order contains the full 97% preserve sequence, so the repo rule is met either way; unarmed repos see no change - cost if wrong: a session at 97.x runs one extra tool call (the `go`).
- Ruling: protocol runs in a detached node worker with `go` polling up to 540 s - waits cost no tokens, survive the host tool timeout and the session being cut off; the session still gets the result line in the normal case - cost if wrong: owner reads `shift status` instead of the chat line.
- Ruling: live idle peer before launch - no new session, no new quota pool touched - cost if wrong: a peer is handed work the owner meant for a fresh profile; owner can disarm or use `--to`.
- Ruling (superseded by Q1 below): headless launch was the first-round default.
- Ruling: identity pre-minted (uuid for Claude, `SKILLATOR_SESSION` for Codex) and B's owner file written by `ticket-meta iam` before launch - the shifter must know B's code to find it, and the coord on-queue rule needs B's owner verified - cost if wrong: B shows `(unverified)` and accepts nothing on its own; the launch prompt still carries the work.
- Ruling: board move strictly before the peer message (claim if unowned, then `ticket-meta handoff`) - makes the receiver's coord rule true mechanically, and EXPECTED_WORKER under the board lock prevents double takeover - cost if wrong: a ticket moved to a B that then fails; mitigated by doing BOARD only after presence.
- Ruling: UNCONFIRMED reverts nothing - B is live and may already be working; reverting races it - cost if wrong: a ticket sits on a silent B until a takeover (`ticket-meta takeover`, stale rule).
- Ruling: teammate = Teams offer post only, assignment on the owner's word - the ticket's hard constraint; the post is the owner's standing word (the `team` line) - cost if wrong: an unwanted post.
- Ruling: orchestrator elected as lowest live code among same-owner participants, stateless, rate-limited tick in the peers Stop hook - deterministic, no lease file to go stale, recovers when the orchestrator leaves; the board lock settles a split-brain tick - cost if wrong: an orchestrator on a nearly-exhausted profile; it spends no model tokens, so only its liveness matters.
- Ruling: orchestrator ticket pool = tickets the owner names (`orchestrate on F12 F13`), only `[ ]` rows with no worker - the board has many open tickets the owner does not mean to start now, and moving a worked ticket is that session's own shift - cost if wrong: the owner has to name tickets (or uses a run pool, Q4).
- Ruling: quota is per profile, so peers' live record gains `profile_dir` (validated, used only when it matches a discovered profile) rather than each session publishing its own numbers - no new process per beat, one source of truth - cost if wrong: a forged `profile_dir` naming a real profile misstates headroom; effect bounded to which own session gets a ticket.
- Ruling: the Peers-tab press submits the phrase into this session and does nothing else; the standalone app shows a hint line - keeps F276/F277's read-only boundary; the press is the owner's word - cost if wrong: one more step in the standalone app.
- Ruling: `handover this session work to @<code>` routes to shift-cortana via its description; handoff-cortana gets a NOT clause - the two descriptions overlap on "hand over" - cost if wrong: the doc writer runs instead; the doc is step 3 of the protocol anyway, so the owner re-asks.
- Ruling: F279 depends on F278 (peers keepalive) landing first; the keepalive is not designed here - F279's presence wait (PRESENCE), idle-peer pick (PICK live peers), orchestrator participants and ACCEPT all read `live/<code>.json` freshness, and without F278 a session beats only at SessionStart and Stop (a headless-degrade `claude -p` run has one Stop; an interactive window beats per turn but not during a long turn), so a working B drops out of `peers who` after `stale_after_s` (600 s) and an idle owner session is not counted. Designed against F278: presence = live record `state: live` and fresh under the keepalive's 60 s beat (PRESENCE timeout 180 s = three missed beats) - after Q1 this is the ONLY launch proof (no pid is kept, nothing is killed); a window the owner closes shows `ended` via F278's dead-pid rule, which turns a closed-mid-handover B into UNCONFIRMED instead of waiting for staleness; a low-RAM watchdog hold blocks launches (R19) but not F278's beats, so live-peer handover still works under a hold. Build order: F278 merged before T5/T7/T8 (T1-T4, T6, T9 can start earlier). - cost if wrong (built before F278): the e2e passes (fake sessions beat themselves) but live shifts report `no-presence`/`unconfirmed` for real headless sessions.
- Ruling: grade line kept verbatim (`ui none`) though T10 and T12 are UI - instructed to copy it; T10/T12 carry their UI spec in DESIGN 12/12b - cost if wrong: verify seat should run the pane frame checks (listed in VERIFICATION).
- Ruling: Q1 owner answer - a launched session opens in a new visible terminal window (Windows `wt.exe` new tab, else `start`; macOS Terminal.app via osascript; Linux `SKILLATOR_SHIFT_TERMINAL` or the first of x-terminal-emulator/gnome-terminal/konsole/xterm; no GUI -> headless with a printed note); env/cwd/command ride in a per-job wrapper because `wt` tabs inherit the Terminal process's env, not ours; no pid is kept, presence on peers (F278 60 s beat, 180 s timeout) is the only launch proof, a no-show is reported and never killed, its profile stays locked 20 min, and the launch prompt's nothing-handed guard makes a late window stop on its own - cost if wrong: a late window sits open idle until the owner closes it; if the guard is ignored by the model, a late B could start the handoff doc's work alongside the real receiver (board EXPECTED_WORKER still prevents a double ticket move).
- Ruling: Q2 owner answer - teammate offers post to Teams automatically when the walk reaches a `team` line (as designed, section 8) - cost if wrong: an unwanted channel post; nothing is assigned.
- Ruling: Q3 owner answer - a shift from a linked worktree launches the new session in the main checkout (as designed, wake.mjs precedent) - cost if wrong: B works on main's checkout and must switch to the branch the handoff names.
- Ruling: Q4 owner answer - the orchestrator may take a Relay run as its pool (`orchestrate on --run RUN-x`); relay-morpheus stays the only run-file writer, gaining `chain assign|unassign|drive` and `next --assignable` (each one run-lock hold); an assigned stage is dispatched only by its assignee, in its own stage worktree, and landed (merge + `x`) only by the run's driver on a `stage <n> ready <sha>` reply; stale assignees are unassigned with a ruling; a stale driver is taken by the assigning orchestrator with a ruling (DESIGN 11b) - cost if wrong: a stage-handing bug can leave a stage assigned to a dead session for up to 20 min, or two sessions believing they drive one run until the stale one re-reads (the run lock keeps every single write consistent; landing stays single-session).
- Ruling: Q5 owner answer - arming is plain + visible: any session runs `shift on` (no real-terminal gate); arming writes `by`/`at`, logs a line in the shift log, shows an ops-board toast and band line `shift armed by @<code>`, and expires 7 days after the last arm (by `on`'s mtime); a one-press Shift off button on the ops board (pane band and standalone key `O`) runs `shift.mjs off --by ops-board` through the mod's fixed call table, as `shift off` does anywhere; the board never writes the arm file and cannot arm - cost if wrong: an agent can arm without the owner's word and launch windows under the owner's other profiles until the owner sees the toast/band/log and presses Shift off, bounded by 7 days.
- Ruling: Q5 detail - "a line in the handoff log" is read as shift-cortana's own log (`<common>/skillator/shift-cortana/log`, shown by `shift status`), not a file under docs/handoffs (which is committed and per-handoff) - cost if wrong: one more append to a docs file, a T2/T5 tweak.
- Ruling: Q5 detail - expiry is judged by `on`'s mtime, not its JSON `expires`, so usage-watch's sh/ps1 check stays a file-age test with no JSON parse - cost if wrong: touching the file (e.g. a copy tool) extends the arm; `shift status` shows `at`.
- Ruling: Q5 detail - Shift off takes one press with no confirm (owner: "one press disarms"); disarm is the safe direction and an in-flight job is not cancelled by it - cost if wrong: an accidental press disarms; re-arm is one command.
- Ruling: Q6 owner answer - the provider-terms statement printed by `shift on` and `doctor`, with each `profile` line as the owner's statement, is enough; no per-line marker (as designed) - cost if wrong: a stricter gate later is a `doctor` check plus a sequence-file format bump.

## Open questions

- Q7. Late window after a no-show (Q1 consequence): the job moves on and the late session stops itself via the prompt guard, leaving its window open. Should the shifter instead wait the full presence timeout a second time before trying the next candidate (fewer orphan windows, slower handover)? Recommended default: no - move on after 180 s and report; the owner closes the idle window.

## Owner answers (2026-12-13, wizard round 1, pasted in session)
- Q1: New terminal window (not headless) - the launcher opens a visible window (Windows wt/start); no pid to kill, so presence on peers is the launch proof and a window that never appears is reported to the owner, not killed. REVISE T5.
- Q2: Post the offer to Teams automatically - as designed.
- Q3: Main checkout - as designed.
- Q4: Yes - Relay runs too: `orchestrate on --run RUN-x` hands out its stages; needs a run.md concurrency design (relay-morpheus owns the run file). REVISE T9 + add the run concurrency design.
- Q5 (confirmed 2026-12-13): plain + visible - any session can arm `shift on`, but arming always shows: an ops-board toast and band line ('shift armed by @<code>'), a line in the handoff log, and a 7-day expiry (re-arm after). Plus a **shift off button** on the ops board (owner: '1 shift off button also') - one press disarms, as does `shift off` from anywhere. REVISE T2 + add the ops-board shift state/button task.
- Q6: The statement is enough - as designed.
- Q7 (owner 2026-12-13): move on - a window not on peers after 180 s is reported and the next profile is tried at once; a late window stops itself (nothing was handed to it).
- APPROVED for build (owner 2026-12-13): per-task, order T1-T6, T11, T7, T8, T9, T10, T12; F278 lands before T5, T7, T8.
