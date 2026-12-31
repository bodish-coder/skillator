# ops-board

The skillator ops board: the `TICKETS.md` board, workflows, health, messages, explorer
and build tabs (in the Claude Code pane, Workflows also lists the session's agents;
`build` is the Build tab's word, `run` an alias). One data layer, drawn four ways.
Needs node 22.18 or newer.

Open **Dashboard** for ticket counts, machine and quota health, workflow activity,
and unread messages. In the standalone board, press `1` or launch with
`ops --tab dashboard`. In Claude Code, use `/ops dashboard`.
In the Claude Code pane its quick row sends `next` (n), `continue` (c), `resume` (u)
or `status` (s) to the session as if typed. `ask` (a) asks the session to put every open
question to you there, as multiple choice. The row above the prompt has the same buttons,
without the keys.

In Claude Code, **Health** shows this session's model and strength (`low`, `med`,
`high`, `xhigh`, `max`) in two dropdowns. A change runs `/model` or `/effort` when the
session is idle, and Claude Code can ask you to confirm it. Claude Code also saves it as
your default for new sessions (`max`: this session only).

In standalone Ops Board, press `j` on Dashboard to open **Sessions**. Press `n`
to launch Codex, select it with Enter, and press `m` to write a prompt. The
session view shows delivery and Codex output. Dashboard quick actions go to the
selected session. Choose **Clipboard** to restore copying. Press `x` on a
session to stop it. Sessions close when the board exits.

Use an installed and signed-in Codex CLI on `PATH`. On Windows, Ops Board also
recognizes the official npm launcher. Set `SKILLATOR_CODEX_BIN` to an absolute
local executable or JavaScript launcher path to select another installation. The
child uses the signed-in Codex profile from `CODEX_HOME` (or the user's default
profile). It inherits only OS essentials, `CODEX_HOME`, and explicit Codex
API-key variables (`OPENAI_API_KEY` and `CODEX_API_KEY`), not the board's other
secrets. An API key remains visible to that Codex process. Ops Board communicates with it over local standard input and output and
declines approval and structured-input requests. Use the interactive Codex CLI
for tasks that need them.

Workflows Commits shows a team handle beside each matching commit author. It matches
Git's mailmap-aware author email against `.skillator/team.md` and shows the
Git author name when there's no match.

The Claude Code Tickets pane uses layout B: whole tabs, counts and action labels
wrap, while the list yields rows and reports rows hidden above or below. Status
rails colour each group and the selected row is a full-width bar. `/ops ascii`
switches to Mono ASCII and saves that preference; `SKILLATOR_ASCII=1` (also `true`
or `yes`, case-insensitive) forces ASCII at session start. Ticket titles remain
the author's text, including any Unicode they contain. Other tabs and the
standalone terminal app keep their own layouts.

## Launch it, per host

These are implemented launch routes. See the canonical [board support evidence](../../PLATFORMS.md#board-rendering-and-launching)
for levels, versions, dates and source/test links. Mounted Claude pane tests use
host fixtures, while historical Pi and standalone Windows checks used real
scripted ConPTY sessions. Neither proves physical keyboard/mouse delivery or
current-version behavior. Codex `$ops` remains F105's owner-live check; installing
its skill and testing the standalone renderer do not verify a Codex launch.

| Host | How |
|---|---|
| Claude Code | The plugin: its pane, the band above the prompt, and `/ops`. |
| pi | `/ops` (the installer's extension); `/ops --once` for one frame. |
| Antigravity IDE | Command palette: `skillator: Ops board`. |
| Codex | `$ops` (a skill the installer writes; `/ops` in agy too); or the terminal app, below. |
| Cursor, Gemini CLI, opencode, any shell | The terminal app, below. |

The terminal app, after `install.sh` / `install.ps1` put `ops` on PATH (a
`~/.local/bin/ops` shim, or `function ops` in the PowerShell profile):

```
ops [repo-dir] --open          # a new tab of the current Windows Terminal window
ops [repo-dir]                 # here, in this terminal
ops [repo-dir] --once          # one frame to stdout, then exit
ops --help
```

Without the shim, from the installed copy (`<skills>` is the host's skills dir; in this
repo it is `mods/ops-board/ops/`):

```
sh <skills>/ops-board/ops/ops.sh <repo> --open
powershell -NoProfile -ExecutionPolicy Bypass -File <skills>\ops-board\ops\ops.ps1 -Repo <repo> -Open
```

An agent starts the board with `--open` (`-Open`), never as a bare process: that spawns
a separate console window. `--open` uses `wt -w 0 new-tab` when Windows Terminal's
`wt` is on PATH (on Git Bash too), else runs the board in place, as without the flag.
macOS and Linux terminals get no new tab: run `ops` in a tab of your own.

## Colour, highlights, font

- The selected row, the focused field and the active tab are bold, bright white on
  blue, with the `›` marker at the selected row.
- `NO_COLOR` (any value) or `--no-color` drops the colours only; bold, inverse and the
  `›` marker stay. `--ascii` swaps the glyphs a raster console font lacks.
- A terminal app cannot pick its font; the terminal does. On Windows the installer
  writes a Windows Terminal profile, `skillator ops`, as a fragment:
  `%LOCALAPPDATA%\Microsoft\Windows Terminal\Fragments\skillator\ops.json` (source:
  `ops/wt-fragment.json`). Font: Cascadia Mono, size 11 unless `install.ps1 -OpsFontSize <n>`
  or `ops --font-size <n>` set another - an update keeps the size you set. Cascadia Mono
  ships with Windows Terminal and draws every glyph the board uses. Ctrl+minus /
  Ctrl+plus / Ctrl+scroll zooms any Windows Terminal or herdr tab live; the in-session
  pane draws in the host terminal's font, which the pane cannot change. A dark scheme of the same name keeps the highlight
  blue readable. `--open` opens its tab in that profile once installed (Windows Terminal
  reads fragments when it starts). Remove it by deleting that `skillator` folder.

## Alphabet actions in the plugin pane

Page and form buttons show their alphabet shortcut (for example `a: Accept all`,
`p: Apply picked`, `n: None`). `o` acts on one current row. Team uses the selected
member (press a member to select them); elsewhere, moving focus to another eligible
row moves the shortcut. Where no row is selected, the first eligible row is current
(Messages starts with the newest). Workflows uses `e` and `d` for
one current run, `i` for the details of the stage under the focus and `x` for the run list
(where it is no native Select; `u` and `n` turn its pages). In Docs `m` marks the ticket under the focus complete. Its git buttons are `k` refresh, `f` fetch, `q` commit, `l` pull,
`h` push, `m` merge, `v` revert (on a selected commit), `b` switch and `t` auto-fetch
(`y` enables it, `t` cancels); in a git conflict `j` hands off and `z` opens the abort
confirm, as push and merge do: nothing is dropped before `y`. The Dashboard has `f` Force
resume, `k` Refresh git, `g` Git, `l` local, `i` incoming and `m` Mark seen beside its
quick words. Health has `d` for Update. Tabs, view switches, list rows and the choices of a
field have no letter: focus them and press Enter. The terminal board keeps its own git
letters, printed on its buttons; they act while the cursor is in Commits. Existing Tickets and page keys, Tab, Enter and Esc stay available.

Connect Teams (F245): sign in, pick the team and channel, modes, link, first pull - teams-uhura references/setup.md 0a.
On Messages, `f` shows only the messages that mention you and `t` turns every-minute pulls on or off (Graph inbound).

Forms with text fields say `Tab to actions; letters there`: their shortcuts are
absent while typing and become available on a current non-text form control.
Returning to an Input disables them. Filters keep native Select arrows/Enter.
Confirmations still require their own action; a branch choice never runs Git.

### Individual status and decision help

Tickets adds `s: status` and `h: help` for the visible selected ticket, or an ID
field when a header is selected. Status offers Pending, Blocked and Deferred;
`p`/`b`/`d` choose only, Apply writes once, and `c`/Esc cancels. Letters arm only
on action focus; Ticket/Reason input keeps typed letters. Wait reasons require a
keyboard surface, one nonempty line and no parentheses. Other states use their
existing worker, verification, decision or reopen workflows.

Each Apply passes the displayed row snapshot to the locked writer, which checks
freshness and owner/lead permissions while preserving existing session claims.
Refusal leaves the form usable. After a stale row or timeout, inspect the board
and reopen/reselect before retrying. Help generates read-only holo evidence and
keeps its actual local HTML path in the form; it never applies a status or answer.
Mounted tests cover event chains and widths, not physical keyboard/mouse delivery;
owner-live B15/B17 remain unresolved.
