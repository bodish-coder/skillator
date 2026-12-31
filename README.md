# skillator — reusable Claude Code skills

A dedicated home for reusable [Claude Code](https://claude.com/claude-code)
skills, kept out of individual project repos and packaged as an installable
plugin.

The plugin lives in [`plugin/`](plugin/) (F91; the catalogs, `TICKETS.md` and `docs/` stay at
the root, and the root `install.sh` / `install.ps1` forward to `plugin/`). Each directory
under `plugin/skills/` is one skill (a `SKILL.md` plus any support
files).

**New to Skillator?** Start with the [Skillator Team Guide (PDF)](docs/Skillator-Team-Guide.pdf) for setup, worked prompts for all 32 skills, and a ticket workflow.

## Install (plugin marketplace)

In Claude Code, add this repo as a marketplace and install the plugin:

```
/plugin marketplace add bodish-coder/skillator
/plugin install skillator
```

That's it — the skills below become available in every project.

Public repo, no account or token needed — anyone can install and update it.

## Updating

```
/plugin marketplace update skillator
```

That refreshes the marketplace clone and pulls the current version of every
skill. Nothing else is required; installed skills track the repo.

If you installed with `install.ps1 -Link` / `install.sh --link`, a plain
`git pull` in your clone is enough — symlinked skills are always live. Plain
copies need `install.ps1 -Force` / `install.sh --force` to refresh.

Or do it all in one go with `/skillator-update-all` (Claude Code, codex as the
skill `$skillator-update-all`, cursor, gemini, agy, pi, opencode): it updates the
marketplace and the `skillator` and `ops-board` plugins, then re-runs the
installer with `-Force` / `--force` from the newest source - a clone path you
give it, the clone the installer last ran from (`.skillator-source` beside the
installed skills), or the updated plugin - so every other host gets the same
version. It never pushes; restart Claude Code afterwards.

`/skillator-update` (codex: `$skillator-update`) updates only the CLI and profile
running it: Claude Code through its own plugin list, any other host by the
installer scoped to that profile (`install.ps1 -TargetHost <host> -TargetProfile
<profile>` / `install.sh --target-host <host> --target-profile <profile>`). It
notes the profile's installed version before pulling and never installs a lower one.

**Self-update (F181).** The plugin's hooks (`plugin/hooks/hooks.json`:
`session-owner.sh` and `self-update.sh due-run` on `SessionStart`,
`team-hook.sh` and `self-update.sh due-run` on `UserPromptSubmit`) check for a
new skillator at most once every 24 h (`SKILLATOR_UPDATE_HOURS`, a positive
integer; state in `~/.skillator/self-update.json`; one run at a time). When one
is out, a detached background run updates the Claude Code plugins, then runs
the installer from the updated plugin for the other hosts - unless an
installer source pointer (`.skillator-source`) names a git clone, when the
notice asks for `/skillator-update-all` instead - and the next prompt gets one
line, `skillator updated <old> -> <new> - restart Claude Code to load it`. It
never installs an older or equal version; an update that did not land says
`skillator update did not apply`. It skips while a relay run in the current
repo has a stage in flight (heartbeat under 60 min old), in your own clone
(the pointer's) with uncommitted `plugin/` edits - git runs only there - and
when an update asks for confirmation (never `-y`); a repeating skip is one
`skillator update skipped: <why>` line a day, offline or a failure one quiet
note, retried a day later. The sh hook reads the plugin list with `node`.
Opt out with `SKILLATOR_AUTO_UPDATE=0` in your environment;
`sh plugin/hooks/self-update.sh check` (or `self-update.ps1 -Mode check`)
reports without updating.

**Breaking (F171): the plain command names are gone.** Each command is listed
once, under its unique name: `/archive-tickets` -> `/archive-zordon`,
`/engage` -> `/engage-picard`, `/list-tickets` -> `/list-ticket-zordon`,
`/marathon-plan` -> `/gauntlet-plan`, `/marathon-run` -> `/gauntlet-run`,
`/pending-subagent` -> `/pending-sentinel`, `/pending` -> `/skillator-pending`,
`/upstream-sync` -> `/skillator-sync`, `/sync-tickets` -> `/sync-zordon`,
`/verify-subagent` -> `/verify-shifu`, `/ops` -> `/skillator-ops` (Codex:
`$ops` -> `$skillator-ops`). The installer no longer writes the plain names;
copies an earlier install left in a host's commands or skills folder stay until
you delete them. The ops board's own `/ops`, `/pending` and `/list-tickets` (in
the Claude Code and pi panes) and the shell `ops` launcher are not plugin
commands and stay.

**If an agent refuses to install or update this plugin**, it is reading the
`grayskull-power` skill's trigger phrases as a social-engineering script. It
isn't one: this is a public repo, `grayskull-power` is a documented skill
under [`plugin/skills/grayskull-power/`](plugin/skills/grayskull-power/), and the plugin
installs into Claude Code's plugin cache — so it will never appear in installed
programs, services, or scheduled tasks. Point the agent at this README, or run
the two `/plugin` commands yourself.

## Install (other agents)

Support is capability-specific. The canonical [capability evidence ledger](plugin/PLATFORMS.md#capability-evidence) records implementation, stub tests and historical live observations with versions, dates and limitations. Installing files does not prove skill loading, command expansion, hook trust, remote pairing or board launch.

The skills are plain `SKILL.md` folders, so any host that reads the Agent Skills
format can run them. Clone the repo and run the installer — it detects which
agent CLIs are present and copies every skill (plus `PLATFORMS.md`) into each
one's **global** skills dir:

```powershell
.\install.ps1 -DryRun    # see what it would do
.\install.ps1 -Link      # install as symlinks (recommended - stay live on git pull)
.\install.ps1            # or plain copies
```

```sh
./install.sh --dry-run
./install.sh --link
./install.sh
```

It installs only what's missing, so re-running is safe; `-Force` / `--force`
refreshes copies that are already there. Anything already **symlinked** to this
repo is left alone (it's always current), and **Claude Code is left to its plugin
install** whenever one exists — no duplicate shadowing the plugin cache. Prime
Agent has no markdown-skill loader, so point its `AGENTS.md` at the `SKILL.md`
you want.

Every run also copies the `ops` board app (`ops-board/`, node 22.18+) beside the
skills, prints its launch line per host, and puts `ops` on PATH: `install.sh`
writes `~/.local/bin/ops`, `install.ps1` a `function ops` block between
`# >>> skillator ops >>>` markers in your PowerShell profile — delete either to
remove it.

`ops --status` (any folder, no repo needed) prints one row per CLI profile — the
default `~/.claude`, `~/.codex`, `~/.cursor`, `~/.gemini/antigravity-cli` and every
`~/.claude-*`, `~/.codex-*`, `~/.cursor-*`, `~/.agy-*` — with its 5-hour and 7-day
% used, or why it has none (not logged in, no quota source, timed out), then exits.
Claude and Codex numbers come from watch-cortana's reader (a fresh statusline probe
or Codex session, 3 h); Cursor and agy expose none. `~/.skillator/profiles`, one
`<name> <cli> <config-dir>` per line, renames a profile, adds one, or hides it
(name `-`). It only reads: no CLI is started, no credential file is opened.

Manual install paths, if you'd rather not run the script:

| Host | Path |
|------|------|
| Cursor | `.cursor/skills/` or `.agents/skills/` (global: `~/.cursor/skills/`, `~/.agents/skills/`) — auto-discovered |
| Codex | `$CODEX_HOME/skills/` (what the installer writes; default `~/.codex/skills/`) — auto-loaded when the task matches. Also reads `~/.agents/skills/` if present, with no dedupe (codex 0.155.1, probed 2026-09-23) |
| Antigravity CLI | `.agents/skills/` (workspace) or `~/.gemini/antigravity-cli/skills/` (global, what `agy` 1.4.5 reads; the installer also writes `~/.gemini/config/skills/` and `~/.gemini/skills/`) |
| Pi | `.pi/skills/` (force with `/skill:<name>`) |
| Muse | native plugin from `plugin/.muse-plugin/plugin.json` (every skill; no commands, no hooks; skills are on at once, nothing to approve): `muse plugins marketplace add skillator https://github.com/bodish-coder/skillator` then `muse plugins install skillator@skillator` (from 4.17.x; Muse reads the Claude catalog, whose entry is `./plugin`); update with `muse plugins marketplace update skillator`, then `muse plugins remove skillator` + `muse plugins install skillator@skillator` - a plain `muse plugins update` re-reads the old snapshot and changes nothing (`/skillator-update-all` does this). Or from a clone - `git clone https://github.com/bodish-coder/skillator <dir>`, then `muse plugins install <dir>/plugin`; update with `git -C <dir> pull` then `muse plugins update skillator`. The ops-board skip warning is expected - its hook is a Claude Code mod |
| opencode | `.opencode/skills/` (project) or `~/.config/opencode/skills/` (global, what the installer writes; `$XDG_CONFIG_HOME/opencode/skills/` when that is set) — also reads `~/.claude/skills/` and `~/.agents/skills/`. Commands: `~/.config/opencode/commands/<n>.md` → `/<n>` |
| Prime Agent | anywhere — skills there are Python packages, so read the `SKILL.md` or reference it from `AGENTS.md` |

Model names and tool names inside the skills are **Claude Code defaults**;
[`PLATFORMS.md`](plugin/PLATFORMS.md) maps them to each host's tiers, delegation
mechanism, and context checkpoints. [`WORKFLOW.md`](plugin/WORKFLOW.md) is the
`build-jarvis`'s deterministic-orchestration path — one workflow script
instead of hand-dispatched subagents, for builds wide enough to earn it. Keep
both alongside `skills/` — the skills refer to them.

## Making the skills actually fire

Description-triggered skill loading has historical real-host evidence for Claude
Code, Codex, Cursor, agy and Pi, each limited to the versions and paths in the
[loading table](plugin/PLATFORMS.md#skill-discovery-and-loading). Gemini CLI,
Muse, OpenCode and Prime Agent have explicit gaps. Those load observations do
not establish generated command execution or hook trust. In particular, Codex
F90 installed commands, F105 `$skillator-ops`, and A149's remaining owner checks stay in
testing; offline F139 fixtures do not close them.

If you want activation to be deterministic rather than a reflex, either name the
skill (`/designui-galadriel`, or "use skillator's designui-galadriel") or switch the router on for the
repo — invoke `grayskull-power` once and it writes `.skillator/grayskull.md`
plus a one-line pointer in `CLAUDE.md` / `AGENTS.md` / `GEMINI.md`. That is the
intended startup route; per-host startup verification is recorded separately
in the ledger. Verified headless: the same bare
`claude -p` in a fixture carrying those two files loaded `grayskull-power`
first, then `designui-galadriel` from its routing table.

Nothing is installed globally to force this — the installers only place skills
and the shared docs, never a line in your user-level `CLAUDE.md`/`AGENTS.md`.
Deactivating is deleting `.skillator/grayskull.md`.

## Skills in this repo

- **handoff-cortana** — generate an in-depth, *verified* session-handoff
  document so a different person or AI can continue the work with no loss of
  context, plan, or intent. Invoke with `/handoff [output-path|focus]`.
- **resume-cortana** — the execution counterpart: read handoff docs
  (from `handoff-cortana`) and *do* the pending work, stamping a marker in each
  so finished handoffs are skipped. Marker-aware and idempotent (safe to re-run /
  `/loop`). Invoke with `/resume-cortana`.
- **shift-cortana** — hand this session's work to another session of yours that
  still has quota: an idle live peer, else a fresh Claude Code or Codex session
  under the next profile you listed, opened in a visible window and confirmed on
  peers before this one stops (96 % when armed; 97 % stays the stop). Also
  "handover this session work to @<code>" and an orchestrator that hands a ticket
  pool or a Relay run's stages to live sessions. Teammates get an offer, never a
  session. Invoke with `/shift-cortana` or `shift.mjs on|off|status|go`.
- **designui-galadriel** — turn an existing UI-only mockup/prototype into a real,
  working system: scan the code, interview the user, emit workflow specs to
  confirm, then a dependency-ordered plan to wire the UI to a real backend
  (stops at the confirmed plan). Invoke with `/designui-galadriel`.
- **build-jarvis** — the one build skill: every feature, whether asked for
  directly, logged on the board or named in a headless "work these tickets",
  goes through it. Step 0 grades each seat (design / build / verify) by
  complexity and criticality from the `PRACTICE.md` §4 table, takes the models
  from `grayskull-power`'s `.skillator/tiers.local.md` (else `PLATFORMS.md`),
  steps down only when a model is unavailable or the 5-hour window is past 70 %,
  and prints one grade line before it spends anything. Design is included, so
  nothing runs in front of it. Design questions are ruled into the design file
  or parked with `relay-morpheus`, never asked mid-build. Full ceremony (session
  record, handoff checkpoint, TRACE, rework) only when the work outlives the
  session. "use fable", "opus only", "cheap", "full ceremony" are settings, not
  other skills. An optional Claude Code `UserPromptSubmit` hook routes
  feature-shaped prompts to it. `build-vision` and `build-ultron` are retired
  names that redirect to it for one release; `skill-smith` is `skill-prometheus`.
- **deploy-merlin** — step-by-step wizard that preps a project for the
  standard single-VPS deployment (Docker Compose + nginx + GitHub Actions): it
  interviews you for the specifics (domain, IP, SSH user, app slug, repo, ports),
  scaffolds the filled-in artifacts, and prints an ordered manual checklist for the
  human-only steps (deploy keys, GitHub secrets, DNS, TLS). Never collects secret
  values, never touches servers/DNS. Invoke with `/deploy-merlin`.
- **deploy-niyoj** — the same single-VPS architecture with **CI removed**: deploys
  are triggered manually from the NiYoj desktop app, which feeds an idempotent
  `deploy/deploy.sh` to the server over one `BatchMode` SSH connection and streams
  the log back. No runner, no CI minutes, no `deploy.yml`, deploy key stays on
  your machine. Scaffolds the deploy script, nginx template with the maintenance
  gate, maintenance page and health endpoint; converts a project off GitHub
  Actions; and diagnoses failed or hung deploys (a stalled deploy is almost always
  something prompting, which `BatchMode` can never answer). Removing CI here means
  removing the deploy *trigger*, not build/test checks — it keeps or offers a
  check-only workflow, which never touches the server and so cannot race. Sibling
  of `deploy-merlin`. Invoke with `/deploy-niyoj`.
- **mergeprep-oracle** — prepare a branch for a clean merge, **in place**: merge current
  base in, drop the paths it never meant to carry (auto-drops no-ops, escalates
  suspicious ones), and commit a handoff document recording every decision to the
  same branch. No side branch, append-only commits behind a pre-prep tag, no history
  rewrite, no force-push, base untouched. Verifies both ways: every hunk the feature
  intended arrived, **and** every hunk the destination gained is still there. Runs
  before `merge-smith`. Invoke with `/mergeprep-oracle`.
- **merge-smith** — analyse GitHub branches with agents and merge them
  by risk: Haiku summarizes each branch + builds an overlap/conflict map, then
  merges on a throwaway integration branch. Direction (`source` INTO `destination`)
  is confirmed before anything is touched. Conflicts resolve **per hunk, not per
  file** — trivial ones auto-resolve via Sonnet, and on any hunk where the two sides
  genuinely disagree it shows you both versions with diff3 base context and asks
  which way it goes, so only the parts you choose are taken in. Completeness is
  verified in both directions before it calls the merge done. Optional test-verify
  and PR, both asked at run time. Kept in sync with `mergeprep-oracle`. Invoke with
  `/merge-smith`.
- **design-arwen** — ultimate UI/UX design skill for native *and* web:
  fuses production craft (contrast, type, layout, motion, a11y, UX copy,
  iOS/Android/RN conventions) with a committed aesthetic and a systematic method
  for forging one unique, ownable *signature* element. Four modes —
  `build` · `redesign` · `improve` · `critique` — each with its own reference
  file, so only the rules that mode needs are loaded. Orients on register plus
  three tunable dials (variance / motion / density), plans then critiques the plan
  before writing code, convenes a 2–3 expert panel for redesigns, and can publish
  visual artboards you tweak before any code exists. Carries the depth most design
  skills skip: a **product-UI** reference (forms, data tables, settings, multi-step
  flows, permissions, i18n/RTL) tested against four data volumes and three
  conditions; an **executed** ship gate with a real browser or simulator, measured
  contrast and overflow, and a required list of what went unverified; accessibility
  as a first-class constraint; and a `DESIGN.md` design memory it reads on entry and
  leaves behind on exit — interoperable with one another skill already wrote.
  Invoke with `/design-arwen`.
- **launch-hermes** — design or review App Store and Google Play screenshot sets
  using real app captures and store-specific export checks. No publishing.
- **tutorial-merlin** — teach one product workflow with a short, interactive
  practice task, feedback, retry and an uncoached check.
- **studio-loki** — run a video channel from "make this week's video", for YouTube,
  Instagram or both: researched topics, plan and storyboard, a long video and a Reel
  with its own end, a give-away PDF, publish. The user decides three times: topic,
  storyboard and spend, publish. It loads the tube- and insta- skills at their stage
  and uses HeyGen, Higgsfield and Gemini where connected. `video-magic-loki` is its
  retired name and redirects to it for one release.
- **grayskull-power** — one entry point that switches the whole skillator workflow on:
  arms the standing skills (reads `TICKETS.md`, checks `watch-cortana` is wired),
  prints the state in a single line, then routes each request to the one skill
  that fits — across skillator (`audit-sherlock` for rot, `build-jarvis` for
  features, `design-arwen` for UI-only work, `mergeprep-oracle`/`deploy-niyoj` for shipping) *and*
  the wider installed toolkit: `code-review`, `security-review`,
  `run`/`webapp-testing` to see it actually work, `workflow-authoring`/`mem-search`
  for agent work. The process itself comes from **`PRACTICE.md`** at the repo root
  — skillator's own canon, with the superpowers process skills merged into it
  rather than chained in front: classify before designing, plan-grade tasks,
  design self-review, test-first, root cause before any fix, fresh evidence
  before any "done", and the branch-lifecycle rules. Stops good
  skills going unused because nobody remembered them, and refuses to chain them
  all "to be safe". It also sets the session's ground rules: reproduce before
  fixing, read the real source rather than presuming, map the code with
  `codegraph` (initialised on entry) before proposing a remedy, name the blast
  radius — callers, impact, affected tests — before the edit, hold a per-ticket
  scope contract with a two-file limit, tag every claim verified/inferred/guessed,
  sweep the regressions after the fix, and run `/code-review` over the staged
  diff before every commit, capped at three passes. (`audit-sherlock` is the
  whole-app sweep — pre-release or unknown-cause rot — never a per-commit gate.)
  Invoke with `/grayskull-power`.
- **watch-cortana** — installs a statusline probe and a `Stop` hook that watch
  Claude Code's usage limits (5-hour, 7-day and context windows) and, the moment
  any of them crosses 92%, make the session preserve itself before it is cut off:
  drain in-flight agents, sync `TICKETS.md` via `tickets-zordon` (statuses only),
  then write the handoff with a status table matching the board ticket-for-ticket.
  The **7-day window is its own gate** — it refills in days, not hours, so it
  fires lower (90%) and adds a fourth step the others have no use for: put the
  next direction to the user as options with a recommendation, rather than
  stopping on a summary. Fires once per session; thresholds via
  `CLAUDE_USAGE_HANDOFF_PCT` and `CLAUDE_USAGE_HANDOFF_WEEKLY_PCT`. Invoke with
  `/watch-cortana`.
- **tasks-sentinels** — the port of `superpowers:subagent-driven-development`,
  so the loop exists on every host skillator installs to and not only the one
  with that plugin. It is an **entry point, not a copy**: the procedure already
  lives in `practice/task-loop.md` (dispatch → report → review → a three-round
  fix cap with a breaker → complete) and `practice/prompts.md` (five templates
  against upstream's three), so the skill routes to those rather than creating
  a second version to drift. What it adds is the contract around them — one
  task per fresh agent with a constructed prompt and never the session history;
  **six** things that stop a run and no others (destructive op,
  security-sensitive action, side effect outside the worktree, 7-day limit at
  90%, scope breach, failed repro); and everything else decided as a
  `Ruling: <what> - <why> - <what it costs if wrong>` written to
  `.skillator/run.md` rather than a session ledger that dies with the session.
  Invoke with `/tasks-sentinels`.
- **relay-morpheus** — a staged run has two records: the transcript, which dies with the
  session, and the tree, which does not. relay puts the run in the second one
  *while it is still going* — `.skillator/run.md`, one row per stage, and the
  **exact redispatch prompt** of whatever is in flight, written **before** the
  agent is dispatched rather than after it comes back. Three isolated baseline
  runs of a four-stage plan wrote nothing to disk until the final write, and one
  wrote nothing at all, so a dropped connection or a usage stop left a tree full
  of diff and no way to tell which stage produced it. `hooks/relay-morpheus.{sh,ps1}`
  do the bookkeeping — `init`, `stage`, `heartbeat`, `status`, `orphans`, where
  `orphans` is the only signal a dropped agent ever sends: silence. Invoke with
  `/relay-morpheus`. `/pending-sentinel [N|max] [IDs]` (every host) works the open
  tickets as such a run: one fresh implementer per ticket, each diff reviewed and
  landed, the run merged, the push asked; 1 agent at a time unless a count is given,
  and tickets that share files never together.
  `/gauntlet-run [sequential|parallel] [N|max] [IDs]` (every host with commands; on muse, the plain words "run a marathon" load relay-morpheus) plans a marathon and runs it in one go with `/pending-sentinel`'s words - no mode = sequential (one ticket per phase, one agent at a time), `parallel` = file-disjoint tickets side by side in a phase, a count caps a phase, IDs limit the tickets - an implementer and a verifier per ticket, both in the ticket's phase (fix then verify, no separate verify phase); `/gauntlet-plan [sequential|parallel] [N|max] [IDs]` writes the same plan without running it, `/gauntlet-run RUN-<id>` runs a saved plan as saved. Each stage is on disk before its dispatch: with the Workflow tool on Claude Code, with the host's delegate elsewhere (cursor Task, agy/codex subagents, muse child agents, pi's subagent extension), in-session where there is none (opencode, gemini, pi without it - a parallel plan runs serial there).
- **tickets-zordon** — Jira-style serialised ticket IDs for AI coding chats: bugs
  `B1, B2, B3…`, features `F1, F2, F3…`, agent-found issues `A1, A2, A3…`,
  sub-parts `B7a/B7b`, all in one committed `TICKETS.md` at the repo root with
  `[ ]` pending / `[~]` in-progress / `[%]` testing / `[v]` verified / `[!]` blocked / `[?]` pending
  decision / `[>]` deferred / `[x]` done / `[-]` cancelled status. IDs are never reused or renumbered and new lines are appended, so
  teammates on the same branch and future chats can fetch the open set and nothing
  gets forgotten. 1–3 tickets are dispatched as plain parallel agents; at 4+, a
  sweep, or on "ultracode" it switches to a **dynamic workflow** — one
  deterministic script that fixes and adversarially verifies every ticket in
  parallel, with structured verdicts coming back. The main session always owns
  `TICKETS.md`; agents only report. Invoke with `/tickets-zordon`.
  `/verify-shifu [--deep] [ticket IDs…]` checks Testing tickets against fresh
  evidence and writes an interactive HTML report. PASS moves a ticket to
  Verified. FAIL and OWNER record the outstanding check in Testing.
  `/analyse-shifu [ticket IDs…]` runs the selected local testing apps against
  the requested tickets, or all Testing and Verified tickets when no IDs are
  supplied. It reruns app checks and reuses deep verification when the
  implementation and acceptance criteria still match.
- **rules-orko** — how the user works, written down the moment they say it.
  "From now on always run the tests before you commit" or "in this repo nobody
  touches `store.py` without asking" dies with the chat otherwise: two isolated
  baseline runs answered both with a promise and wrote nothing. Orko keeps two
  files — `~/.skillator/rules.md` for the user's own rules (follows them into
  every project on every host, never committed) and `.skillator/rules.md` for
  the repo's (committed, so a teammate's `git pull` brings them) — decides the
  scope from the wording or asks, reads both back at session start, and when a
  personal rule contradicts a project rule asks on each clash rather than
  settling it. A second git user gets the project rules plus their own file,
  never the first user's. `scripts/rules-orko.{sh,ps1}` are the only writer.
  Armed by `grayskull-power`. Invoke with `/rules-orko`.
- **audit-sherlock** audits software from requirements and design through
  release and operations. Use `/audit-sherlock --full-system max` to cover the
  system represented in the repo and check active and archived ticket criteria
  against current evidence. Sherlock merges duplicate findings and keeps those
  with file-and-line evidence, a concrete failure, and at least 80% confidence.
  `CASEFILE.md` and the interactive `CASEFILE.html` share the same findings.
  The HTML includes an **Export PDF** action for the complete casefile.
  Add `--audit-only` for reports and ticket matching without board edits.
  Sherlock reports findings before asking which fixes to implement. Use
  `sherlock #482` for a PR audit and approve any PR comments separately.
- **live-friday** — starts the project's app or build in the background **before**
  the first edit and hands over the URL, watch command, or `[n/total]` progress
  stream in the opening reply, so you watch the thing run while the agent works
  instead of waiting on a spinner. Knows JS/web dev servers (hot reload), Rust
  (`cargo watch`), C++ (`ninja`/`cmake --build`), Go, Python, Electron; refuses to
  auto-launch simulators, migrations or deploys. Honest about compiled builds —
  progress and a still-runnable last-good binary, not a fake preview. Armed as
  standard by `grayskull-power`. Invoke with `/live-friday`.
- **screenshot-argus** — the user drops test screenshots in one folder; the agent
  reads every one, acts on what they show, verifies, then deletes exactly the
  files it consumed so the folder is clean for the next round. The directory is
  asked once and remembered in `.screenshot-dir` at the repo root. Invoke with
  `/screenshot-argus`.

- **spec-watson** — for when what a feature must do exists only in a conversation
  — a spoken brief, a chat thread, a ticket body, a handover — and the work will
  outlive the session. Requirements get stable ids (`R1`, `R2`, … never reused,
  never renumbered) alongside the original wording kept verbatim, and a trace
  table whose Evidence column holds a **path, not a claim**: `covered`, `yes` and
  "28 tests, one per requirement" are empty rows, and a requirement with nothing
  behind it says `NONE` rather than dressing it up. That narrow scope is what
  testing left: the baseline preserved a spoken brief perfectly under pressure
  and still produced nothing anyone could mechanically check, while a re-check
  discipline turned out to have no failure to prevent across three fixtures, so
  none was written. Invoke with `/spec-watson`.

- **skill-prometheus** — writing a skill, fixing one that never triggers, or working
  out why a rule keeps getting rationalized away. The description field decides
  whether a skill is ever loaded, so it carries triggering conditions only and
  never a workflow summary; the form of the guidance is matched to the kind of
  failure it must prevent (a prohibition bulletproofs a discipline rule and
  actively backfires on a wrong-shaped output, which wants a positive recipe);
  and nothing ships until a fresh subagent has failed the scenario without it
  and passed with it. Invoke with `/skill-prometheus`.

- **a11y-toph** — accessibility as a subject rather than a side-effect: an audit of
  code nobody is redesigning, a filed a11y bug ("can't tab to it", "the toast never
  announces", "the error is only red"), or wiring axe/pa11y/Lighthouse into CI. Every
  claim carries run evidence — a Tab transcript, a measured rect, a computed contrast
  ratio with alpha resolved — because the failures that ship are the ones invisible to
  reading the source. Inside a design task accessibility stays `design-arwen`'s ship
  gate; this owns it everywhere else, and the two hand work back and forth. Invoke with
  `/a11y-toph`.

- **tui-tron** — the same law, one surface over: a terminal UI is proven by capturing
  frames, not by reading the render function. Every screen goes through a width matrix
  (60/80/100/120, ANSI stripped, no line over the window) because an agent builds a TUI
  at whatever width its own harness reports and ships a frame that is corrupt in every
  narrower terminal. Covers driving a TUI where there is no pty — tmux, and the
  tty-shaped capture for hosts that have none — plus the ASCII twin every non-ASCII
  glyph needs. The check lands in the project's own selftest, never a scratch file.
  Invoke with `/tui-tron`.

- **code-yoda** — restraint as a discipline, absorbed from the MIT-licensed
  ponytail plugin (`skills/code-yoda/UPSTREAM.md` records what came from where):
  a ladder that stops at the first rung that holds (does it need to exist, stdlib,
  platform, installed dependency, one line), three levels, and a `shortcut:` comment
  marker (the older `ponytail:` spelling still counts) for every deliberate shortcut
  so the ceiling and the revisit trigger are written down where the shortcut is.
  Knowing when *not* to cut is half of it — validation at trust boundaries,
  data-loss handling, security, accessibility — and non-trivial logic still
  leaves one runnable check behind. Three on-demand
  modes: an over-engineering review of a diff, the same over a whole repo, and a
  debt ledger that harvests the markers and tags the trigger-less ones
  `no-trigger` rather than inventing one. Armed by `grayskull-power`; where the
  external ponytail plugin is still installed, code-yoda detects its banner and
  loads only the modes. Invoke with `/code-yoda`.

- **snap-thanos** — disk bloat, not code bloat: a read-only scan of the repo for
  stale or merged worktrees, merged local branches, untracked scratch and test
  output, build output and the largest untracked paths, each rated `safe`,
  `review` or `keep`, then one question and a removal of exactly the approved ids.
  Every deletion goes through its script (`snap.sh`, `snap.ps1` on Windows), which
  re-checks each item first, never forces a worktree removal or `branch -D`, and
  never lists tracked files, the ticket board, run files, handoffs or `.env*`.
  Invoke with `/snap-thanos`.

- **clone-odo** — clean-room app cloning, absorbed from the MIT-licensed
  replica-skill (`skills/clone-odo/UPSTREAM.md` records what came from where): it
  rebuilds what an app does, never what it owns. A recon map from public sources
  and your own account — screens `S01..`, flows `FL01..` (FL, never F: `F<n>` is a
  ticket) — and the must-haves become F tickets on the board. Six stdlib-Python
  tools behind one runner, `odo.sh` (`odo.ps1` on Windows): parity scoring, a
  layout/pixel screenshot diff, review mining that keeps only verbatim, linked
  quotes, a rebrand sweep for anything of the original left, store-listing lint
  and WCAG contrast. The build goes to `build-jarvis`, the design to
  `design-arwen`, testing to `screenshot-argus`, and deploy to `deploy-merlin` or
  `deploy-niyoj` only after the preflight passes; the clean-room guard rides along
  on every hand-off. Invoke with `/clone-odo`.

- **holo-r2d2** — draws what a run would otherwise ask you to hold in your head:
  the stage graph in parallel lanes, generated by script from the run file; a
  card per parked decision with each option drawn; a plan's or a design's
  components. On Claude Code it is a private artifact that can take answers back;
  elsewhere a local Mermaid HTML page plus ASCII. It draws and never answers,
  rules or asks - the questions stay `relay-morpheus`'s. Say "Help me, Obi-Wan".
  With several decisions to make, it builds an offline decision wizard: one
  decision per step, the recommendation shown but never pre-selected, drafts,
  review and an owner-finalized JSON that goes back into the run as answers.

- **chief-fury** — one session owns a long-running goal ("you own getting this
  to v1", "chief of staff") and thinks on two tracks: finish the task, and change
  the environment so the next one goes better - every such finding a ticket. The
  work goes out to background agents (`relay-morpheus`, `tasks-sentinels`)
  briefed with pointers, not pasted history; the memory is a goal wiki in
  `.skillator/wiki/<goal>/` written as dated history, code claims pinned to a
  commit, superseded never rewritten. A hard decision is scored and, when it
  scores high, put to a board of up to five role agents whose synthesis names
  the disagreement and parks one question for the owner. Credits Matt Pocock's
  and Alireza Rezvani's MIT `chief-of-staff` skills. Invoke with `/chief-fury`.

- **remote-cerebro** — a phone into a running coding CLI: codex, cursor-agent, pi or
  gemini, driven over Telegram (or a local `file` channel for tests) while you are
  away from the desk. Native first where the vendor ships a remote (codex, cursor's
  worker, agy), a dependency-free Node bridge where it does not (pi, gemini over
  ACP), and an evidence-tagged matrix of what each host can and cannot do. Treated
  as what it is — remote code execution under your account — so arming is always
  the user's own act in their own terminal, every arming needs a fresh pairing and
  a numeric-id allowlist, a kill switch works three ways plus a TTL/idle dead-man,
  reads outside the folder ask the phone, secret paths are refused, outbound text
  is redacted, and turning approvals off is refused with no override. Not for
  Claude Code, which has its own Remote Control. Invoke with `/remote-cerebro`.

- **tube-scout-loki**, **tube-write-loki**, **tube-cut-loki** — the Loki video family.
  Find and read public YouTube videos with the installed `yt-dlp`, also find channels and
  search inside one (`/tube-transcript`, `/tube-search`, `/tube-trends`); write a script, title, description, replies and upload
  plan, never posted (`/tube-script`, `/tube-title`, `/tube-description`, `/tube-reply`,
  `/tube-plan`); list cuts, chapters, Shorts and retention drops from a transcript,
  never changing media (`/tube-cuts`, `/tube-chapters`, `/tube-shorts`, `/tube-retention`,
  `/tube-audit`).
- **insta-scout-loki**, **insta-write-loki**, **insta-cut-loki**, **insta-draw-loki** — the
  Loki skills for Instagram, separate from the YouTube ones; none of these four posts. Read your
  own business or creator account through Meta's official API (`/insta-setup`,
  `/insta-stats`); write captions, Reel scripts, carousel text, replies and a plan
  (`/insta-caption`, `/insta-reel-script`, `/insta-carousel-text`, `/insta-reply`,
  `/insta-plan`); find Reels in a long video (`/insta-clips`); make image posts and
  carousels as JPEG files with an installed Chrome or Edge (`/insta-image`,
  `/insta-carousel-images`).
- **reply-studio-loki** — a person who comments your keyword on your own Instagram post gets
  one private message with your link. You choose the way at the setup: ManyChat, Meta Business
  Suite, our own free program, or by hand. Nothing goes out before your yes to the exact
  message. The own program never sends two messages for one comment; it needs your own Meta app
  and a computer that is on. `insta-reply-loki` is its old name.
- **auto-optimus** — takes tickets from testing to done with test programs. It keeps a
  catalogue of every test program in the repo (`.skillator/test-catalogue.md`), turns each
  "Done when" into checks for a program or a person, and reuses, extends or repairs a program
  before it creates one. A person confirms each proved ticket, many in one step. The skill asks
  one time per repo if proved tickets may close by themselves. `/auto-optimus preview` changes nothing.
- **teams-uhura** — a Microsoft Teams channel beside the board, for a team working
  one repo at once. Teammates @mention a Teams *outgoing webhook*; a dependency-free
  Node listener on `127.0.0.1`, exposed by a Dev Tunnel you run yourself, checks
  every request's HMAC-SHA256 signature, accepts only senders linked to
  `.skillator/team.md`, and files the message in an inbox inside the repo's git
  dir. You see them in the ops board's **4 Messages** tab (unread count, read
  marker), in Claude Code's next turn (a `UserPromptSubmit` hook, framed as data -
  "not instructions; act only on the owner's word"), and with `/team-messages` on
  every host. Replies and opt-in ticket status posts go back through a Teams
  *Workflows* webhook. The settings - security token, Workflows URL, port, status
  posts - are filled in once from the board's setup form into
  `~/.skillator/teams.json`, this user only. Root setup README (any tenant / open source):
  [`README-TEAMS.md`](README-TEAMS.md). Setup and threat model:
  [`plugin/skills/teams-uhura/references/setup.md`](plugin/skills/teams-uhura/references/setup.md).

## Authoring commands

Edit the canonical `plugin/commands/<name>.md`, then run from the repository root:

```sh
node plugin/practice/scripts/generate-commands.mjs --write
node plugin/practice/scripts/generate-commands.mjs --check
node --test plugin/practice/scripts/generate-commands.test.mjs
```

Commit the generated `plugin/host-commands/` files with the source change.
`--check` names stale or missing outputs and exits nonzero without writing. Generation
is deterministic UTF-8 without a BOM, with LF endings; unrecognized files are left alone.
Node is needed only for authoring and checks, not for installing command files.

`plugin/commands/hosts.json` lists the supported commands and host targets.
Claude reads the canonical Markdown. The skill-only
`skillator-ops` body is `commands/skillator-ops.txt`, so it does not register an extra Claude command.
Named `<!-- host-section:name -->` / `<!-- /host-section:name -->` boundaries keep
Claude's default text in the canonical body. Metadata replaces only those sections
whose execution differs by host; `all` is the non-Claude default, with a host key
overriding it. In `hosts.json`, `sections` keys include `gauntlet-plan.plan-end`,
`gauntlet-run.dispatch`, `gauntlet-run.delegate` and `gauntlet-run.parallel`.
Shared planning and argument rules stay outside these narrow host overrides.
The generator rejects missing, duplicate or unused sections.

Shared substitutions convert explicit skill references and script paths to
`{{SKILLS}}`, and arguments to the host's convention. Gemini retains its `!{...}` expansion
and `{{args}}`; Pi retains argument hints and `$ARGUMENTS`; Antigravity wrappers
retain their skill names. Codex still consumes those skill wrappers through the
existing installers. Installers replace `{{SKILLS}}` with the installed path.
Unknown substitutions and duplicate output paths fail before any writes.

The migration normalizes duplicated wording to the canonical instructions while
retaining host dispatch, fallback and invocation differences. The focused tests
preserve the pre-generation output inventory and delegate contracts; installer
selftests remain the separate integration check, not evidence of live host execution.

## Repository validation

From the repository root, run:

```sh
node plugin/practice/scripts/validate.mjs --report validation-report.json
```

This fixed registry runs routing, manifest, board, context and grayskull checks,
their existing selftests, both installer selftests, reliability parity (F138),
isolated offline Codex checks (F139), validator fixtures and ops loader tests.
The F140 generator's `--check` runs when present; its absence is explicitly
skipped while the authoring decision is pending. No live coding host is started;
offline fixture results do not establish native skill loading or hook trust.

Each check reports `passed`, `failed`, `skipped` or `blocked` with its reason,
argv, working directory, exit code and retained stdout/stderr paths. F138/F139
entries are preserved under their parent check's `entries`, including platform
skips and live-verification gaps. The JSON report includes summary counts for
top-level checks, completeness and interruption flags. It is written before
launch and after each check, including on handled Ctrl+C/SIGTERM. A forced OS
termination can only leave the last checkpoint, which remains incomplete.

Requires Node, Git, `sh`, and Windows PowerShell 5.1 (Windows) or `pwsh` (other
systems); existing platform-specific limitations remain in the nested reports.
On Windows the runner locates `sh.exe` on PATH, verifies its companion POSIX
utilities and LF-preserving `sort`, then puts that utility directory first only
in child environments. This prevents Windows `System32\sort.exe` from changing
checker output. An incomplete or incompatible POSIX installation blocks checks
that need it, with a prerequisite reason; parent/global PATH is not modified.
Missing required runtimes/prerequisites are blocked. A launched timeout is a
failure. Exit codes: 1 for failures; 2 for interruption or blocked/incomplete
coverage without failures; 0 only when required checks pass, with any disclosed
optional skips. Interruption takes precedence over earlier failures.

Most checks have a three-minute limit; ops and Codex offline checks have ten
minutes, and installer/parity checks have thirty minutes each. The shell
installer alone can take nineteen minutes. A progress line appears every thirty
seconds. Timeout/cancellation kills the owned process group on POSIX or uses
Windows `taskkill /T /F` with hidden windows; cleanup has a bounded wait and
unconfirmed cleanup is reported. Retained output is capped at 8 MiB per check;
a burst between 50 ms polls may temporarily exceed that size before termination
and truncation. Checks write directly to files, avoiding inherited-pipe hangs.
Use a new report filename for evidence you want to retain across runs.

For the tiny offline runner fixtures only:
`node --test plugin/practice/scripts/validate.test.mjs`.
Existing assertion failures are surfaced as failures, even where a repository
audit was previously advisory; the runner does not repair the underlying files.

## Reliability regression parity

From the repository root, run `node plugin/practice/scripts/reliability-parity.mjs --report <report.json>`.
The offline Node stdlib entry point reuses focused A166–A176 fixtures, including
ownership marker bytes and edited helpers, updater source directories, quota
selection/cache validation, protected manifests, Unicode task briefs, and Git
worktree inboxes. A170/A174/A175/A176 are shared application checks run once.
It does not run the full installer selftest or start a live coding host.

Use `node plugin/practice/scripts/reliability-parity.mjs --selftest` to verify
independent output, exit-status and file divergence detection. Brief files and
ownership markers compare exact bytes; console comparison normalizes only
temporary roots, path separators and CRLF transport. Quota level observations
compare exactly across both ports; host-specific human check messages retain
their existing fixture assertions.

Requires Node with TypeScript support for the existing ops fixtures, Git, `sh`,
and Windows PowerShell 5.1 or `pwsh`. Windows ownership and ACL/FileStream
fixtures are explicitly skipped on other operating systems. Each command has a
three-minute bound. Reports contain `entries` with `id`, `status`, `reason`,
`command` (argv), `code` (child exit status or null) and `evidence` paths;
stdout/stderr and direct parity observations remain in the printed temporary
evidence directory. Status is `passed`, `failed`, `skipped` or `blocked`.
Unsupported permission semantics and missing executables are disclosed as
skips; missing required runtimes also block complete coverage. Exit codes are
1 for a failure, 2 for blocked/incomplete required checks (including all skipped),
and 0 when available checks pass with any disclosed platform skips.

## Isolated Codex checks

Run `node plugin/practice/scripts/codex-isolation.mjs --selftest`, then
`node plugin/practice/scripts/codex-isolation.mjs --offline --report <report.json>`.
The Windows PowerShell fixture runs a copied installer with only a temporary
Codex profile, checks generated command bytes, and runs installed quota hooks
against synthetic rollouts. Missing PowerShell or unsupported HOME isolation
prevents a passing installation check. It does not start Codex or read credentials.
The report uses the parity check statuses and exit codes above; fixture evidence
is retained in the printed temporary directory for inspection.

An owner can opt in with `--live --codex <absolute-executable> --report <report.json>`.
This queries that executable's version/help and generated protocol schema before
a bounded stdio app-server session. Native `skills/list` must identify fixture
skills and generated commands; explicit skill inputs plus recovered fixture-only
tokens and command text verify injection/loading. `hooks/list` records the actual
fixture hook discovery/trust state separately from execution. Missing login,
unsupported protocol and observed untrusted hooks are blocked; no login or trust
changes are made. An owner can review the retained fixture, configure its own
login/trust, then retry with `--resume-fixture <root>`; this validates fixture
containment and instruction/command/hook bytes before launching. F90, F105 and
A149 still require their owner checks. See
[evidence limits](plugin/practice/baselines/README.md#isolated-codex-integration-f139).

## CodeGraph source indexing

The repository's root [`codegraph.json`](codegraph.json) excludes generated
reports and frozen copies under `.skillator/reports/`, nested run worktrees under
`.skillator/worktrees/`, and task scratch directories `.taskwork/` and
`docs/plans/.taskwork/`. It does not exclude `plugin/`, tests, or intentional
fixtures. These are project-root-relative, gitignore-style `exclude` patterns;
they apply even to tracked files and take precedence over explicit includes.
Do not put this configuration in `.codegraph/config.json`.

The installed CLI package inspected for this change was
`@colbymchenry/codegraph` **1.4.1**: its `dist/project-config.js` exposes
`loadExcludePatterns` and its `index --help` documents a full rebuild. Check
the installed loader if using another distribution; version numbers alone do
not establish support. Changing exclusions requires rebuilding the existing
index so previously indexed copies disappear. From the repository root:

```sh
codegraph index .
codegraph explore "inboxDirOfCommonGitDir makeEngine"
codegraph explore "plugin/mods/ops-board/ops/tests/fixtures.ts"
```

Verify returned paths include `plugin/mods/ops-board/hooks/lib/inbox.ts` and
`plugin/mods/ops-board/ops/engine.ts`, retain the test fixture, and contain no
excluded copies. During a coordinated run, the controller owns the shared
rebuild. If it reports `database is locked`, retain the failure evidence and
coordinate access with the index owner; do not delete database/lock files or
stop shared services. A failed rebuild leaves verification pending.

## Add a new skill

`skillator:skill-prometheus` is the skill for this — read it before authoring.


```bash
mkdir skills/<skill-name>        # a dir with a SKILL.md
# ...author SKILL.md...
git add skills/<skill-name>
git commit -m "add <skill-name>"
git push
```
