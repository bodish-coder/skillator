## Showing the board

Two views. **By type is the default** — `list tickets`, "what's pending", "show
the board", "what's open". **By status** when the user says so — `list tickets
status`, "status wise", "group by status", "what's in progress".

Either way: checkbox lines, the same shape the file uses. Never a prose summary,
never a markdown table, never a numbered list. A line's `[app: ..]`, `[owner: ..]`
and `[by: ..]` tags show as they appear on it; a repo with none shows none.

Filters narrow either view and print it the same way; the count line then counts
what the filter kept:

- `list tickets app:web` — tickets whose `[app: ..]` names `web`.
- `list tickets @asha` — tickets where `@asha` is the `owner` or in `by`.
- `list tickets status app:web` — filters combine with the status view.

**What's pending beyond the board** - "what's pending everywhere", "what's still
running", "anything unpushed": run `scripts/pending.sh` (Windows:
`pending.ps1`, same output) and paste what it prints. One report, plain ASCII
within 80 columns: the repo and its branch against the upstream; open tickets
grouped by status with ID, title and owner/session tag (pending capped at 10),
deferred as IDs; open relay runs marked `live` or `stale` (no `updated:` or
heartbeat stamp in the last 24 h) and the run queue; this repo's live
sessions; disk, memory, stale locks and any watchdog hold with its release
command; open tickets whose line says a GREEN is `owed`; and NEXT - the
`(testing: ...)` checks the owner owes and what the live runs are on.
`--kv` prints the same facts as `KEY=value` lines for tools (the ops-board mod);
`--machine` only the machine facts. It reads; it never edits the board.

**The board as a terminal app** - "open the board", "ops", a host with no
board pane: `ops` (on PATH after `install.sh`: `~/.local/bin/ops`; after
`install.ps1`: a `function ops` in the PowerShell profile) runs the same views
beside any CLI, from the repo or with the repo as its first argument. An agent
starts it with `ops --open`: a new tab of the current Windows Terminal window
(`wt -w 0 new-tab`), never a bare console window; no `wt` → it runs in place.
Without the shim: `sh <skills>/ops-board/ops/ops.sh <repo> --open` (Windows:
`powershell -NoProfile -ExecutionPolicy Bypass -File
<skills>\ops-board\ops\ops.ps1 -Repo <repo> -Open`), where `<skills>` is the
dir holding this skill - install copies `ops-board/` beside it; in this repo it
is `mods/ops-board/ops/`. It needs node 22.18 or newer; `ops --help` and
`mods/ops-board/README.md` give the launch lines per host. Its assign, decide and team writes go through `ticket-meta`,
like every other board write.

### By type (default)

Group `D` rows under **Documentation**. Use the same status and title format as
other rows. Include closed documentation when the user asks for completed work.

```
Bugs
  [~] B2 — CSV export drops the last row
    [ ] B2b — add regression test
  [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)

Features
  [ ] F1 — Dark mode
  [ ] F2 — Bulk delete in the table view
  [?] F3 — Pick the chart library [decide: @asha]

Agent-found
  [ ] A1 — Unhandled promise rejection in the upload worker
  [>] A2 — `parseDate` returns Invalid Date on empty string (deferred: after the parser rewrite)

7 open (4 pending · 1 in-progress · 0 coded · 0 dev · 0 bench · 0 live · 1 blocked · 1 decide) · 1 deferred · 9 closed (8 done · 1 cancelled) · 17 total
```

### By status (`list tickets status`)

Same lines, regrouped. Sections in this order — **in-progress first**, because
that is what someone asking for a status view wants to see — In progress,
Coded, Dev testing, Bench testing, Live testing, Blocked, Decide, Deferred, Pending (this board has nothing
under test, so no Dev testing section):

```
In progress
  [~] B2 — CSV export drops the last row

Blocked
  [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)

Decide
  [?] F3 — Pick the chart library [decide: @asha]

Deferred
  [>] A2 — `parseDate` returns Invalid Date on empty string (deferred: after the parser rewrite)

Pending
  [ ] B2b — add regression test (B2)
  [ ] F1 — Dark mode
  [ ] F2 — Bulk delete in the table view
  [ ] A1 — Unhandled promise rejection in the upload worker

7 open (4 pending · 1 in-progress · 0 coded · 0 dev · 0 bench · 0 live · 1 blocked · 1 decide) · 1 deferred · 9 closed (8 done · 1 cancelled) · 17 total
```

A sub-part shown away from its parent carries the parent ID in trailing
parentheses — `(B2)` — since the indentation that explained it is gone. Include
`Done` and `Cancelled` sections only when closed tickets were asked for.

### Rules for both views

- **Copy the line, don't rewrite it.** ID and title exactly as they appear in
  `TICKETS.md`, so the user can grep for what they just read.
- **Never collapse a ticket to its ID.** `A295 A297 A299 A301` is not a board,
  it is a receipt — the reader has to grep every number to learn anything, which
  is the exact work the list was supposed to save. A ticket line is **ID + title,
  always**, no matter how many there are. A long title truncates at ~80 chars
  with `…`; it never disappears. If the board is too long to print, **page it —
  never abbreviate it** (below).
- **Open and deferred, by default** (`[ ]`, `[~]`, `[c]`, `[%]`, `[^]`, `[!]`, `[?]`, `[>]`) — every
  deferred ticket is listed, just counted apart. Closed tickets on request
  ("show everything", "what did we finish") — then `[x]` and `[-]` too.
- **Drop empty sections.** No "Features: none", no empty `Blocked`.
- **Blocked and deferred show their reason**; that is the whole point of
  `[!]` and `[>]`. Decide shows who decides — its `[decide: ..]` tag;
  testing shows what test — its `(testing: ..)` note.
- **Documentation follows its own completion path.** Include D tickets in the
  board counts and leave them out of implementation picks and tester lists.
- **The counts must add up, and the line must show its work.** Ten mutually
  exclusive states, two buckets and a loner:
  `open = pending + in-progress + coded + dev + bench + live + blocked + decide`
  (coded, dev, bench, live, blocked and decide are open, just waiting; a legacy `[v]` counts as dev) ·
  `closed = done + cancelled` · deferred is **neither** — it stands alone
  between them, so it never inflates the open count someone is judging the
  week by · `total = open + deferred + closed`. Each bucket prints its own
  subtotal with the breakdown in parentheses, so the arithmetic is checkable on
  sight and blocked is never mistaken for a bucket beside open.
- **Always print every count term, zeros included** (pending, in-progress, coded, dev, bench, live, blocked, decide). Never drop a term because
  it is `0`. `0 blocked` is information — it says nothing is stuck, which is
  exactly what someone scanning the board wants to know — and a fixed-shape line
  can be compared against last session's at a glance. An empty board still
  prints the full line:

  ```
  0 open (0 pending · 0 in-progress · 0 coded · 0 dev · 0 bench · 0 live · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 0 total
  ```
- **One count line after the list**, and nothing else. No commentary on the
  board's health, no suggested next ticket unless asked:

  ```
  7 open (4 pending · 1 in-progress · 0 coded · 0 dev · 0 bench · 0 live · 1 blocked · 1 decide) · 1 deferred · 9 closed (8 done · 1 cancelled) · 17 total
  ```
- Legend only if the user seems new to the board, and then one line.

### Big boards (30+ open)

Long boards are where the list is *most* needed and most often ruined. Do not
compress by dropping titles. Compress by **showing less of the board, in full**:

1. **In-progress, coded, testing, live, blocked and decide print in full, always.** However big the board,
   that is what the person asking is actually working on and stuck behind.
2. **Pending prints in full up to 20 lines per section**, oldest first. Over
   that, print 20 and add one line naming the rest and how to see it:

   ```
   … 24 more pending in Agent-found — `list tickets A` for all of them
   ```
3. **Group by ID prefix, not by the heading the line sits under.** Append-only
   files drift: a `B68` logged during a burst of agent findings ends up under
   `## Agent-found` and stays there forever. The ID is the classification; the
   heading is just where the line happened to land. Sort within a group by status
   (in-progress, coded, testing, live, blocked, decide, deferred, pending) then by number.
4. **`list tickets <prefix>`** (`list tickets A`, `list tickets B`) scopes to one
   type and prints it whole, no cap. That is the escape hatch the truncation line
   points at, so it must actually work.

The count line stays exactly the same — it already covers the whole board, which
is what makes truncating the list safe.
