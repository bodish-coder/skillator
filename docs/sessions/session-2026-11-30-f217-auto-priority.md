# F217 - automatic prioritisation of pending tickets (design note)

## Goal
Priority and severity rules (`.skillator/priority-rules.md`, F203) run on their own at three
moments - a ticket is logged, a run picks, a ticket returns to pending - without silently
overwriting a priority someone set by hand.

## Shape (controller rulings R1-R4)
- **Severity rules, same file** (R1): `- severity <critical|high|medium|low>: <conditions>`,
  F203's grammar plus `words=a,b` (any word in the row text). Written with the existing
  `rules add` (`rules add severity critical app=payments type=bug`); no second file, no new
  command. `rules list` shows them as `S<n>  severity ...` after the numbered priority rules,
  so the `N rule(s).` count and the ops board parser (`^\d+  P[1-5]:`) are unchanged; they are
  edited or removed by hand. `rules preview|apply` ignore them.
- **One entry point** (R2): `queue.mjs auto log|pick|pending [IDs]`, under the board lock,
  no preview token (the owner ruled these automatic). Scope: the IDs given, else (pick) every
  `[ ] [~] [!]` ticket. Steps: (1) severity from severity rules where none is written;
  (2) priority rules; at `log`, critical severity -> P1 (marker `critical`); (3) a
  `[depends-on:]` blocker is raised to the highest priority of the open tickets it blocks
  (marker `depends-on`), repeated until nothing moves. A priority with no `[priority-rule:]`
  marker is hand-set: a different target prints `ASK <ID> <from> -> <to> rule <N>` and is not
  written. Unranked or rule-set tickets take the target (and a stale marker is retagged).
  Output, stable: `SEVERITY <ID> <level>`, `PRIORITY <ID> <from|unranked> -> <to> rule <N>`,
  `ASK ...`, then at pick `ORDER <ID> <Pn|unranked>` (priority, then board order - what
  `list` and F212's pick already use) and `UNRANKED <ID>`.
- **Aging** (R4): `queue.mjs aging` - open P3-P5 tickets whose first `YYYY-MM-DD` is over 30
  days old: `AGING <ID> <Pn> <date> <days>d`. Read-only.
- **Wiring** (R3): ticket-meta `unblock` and `status <ID> pending` (sh + ps1) run
  `node ../../queue-jarvis/scripts/queue.mjs auto pending <ID>` after the move (same
  discovery as the Teams post: sibling skill dir + `find_ticket_node`/`Find-TicketNode`),
  print its lines after the row, commit a board it changed (`board: auto priority <ID>`), and
  skip quietly when node or queue.mjs is absent; a failing helper is one stderr line, exit 0.
  Fail moves (`tested fail`, `verify fail`) never call it, so a fail keeps its priority.
- Docs: queue-jarvis SKILL.md (severity rules, auto, aging); tickets-zordon SKILL.md (log ->
  `auto log`, how severity rules are added, aging in board review, unblock/un-defer note);
  `/gauntlet-plan` and `/pending-sentinel` run `auto pick` first and carry ASK/UNRANKED to the
  end batch; host copies regenerated.

## Blast radius (git grep)
- `queue.mjs` callers: ops-board pane/TUI (`rules list|add|edit|remove|preview|apply`,
  `auto-preview|auto-apply`, `list`) - output of those unchanged except `rules list` gaining
  `S<n>` lines the board's regex ignores. The A253 hand-set warning now reads marker presence
  (as the SKILL already says) so `critical` / `depends-on` markers count as rule-set.
- ticket-meta `unblock` / `status pending`: existing selftests stay byte-equal (no rules file
  -> auto prints nothing). Callers parsing the first line (pane) still get the row first.
- No ops-board UI change, no new dependency, no second parser.

## Left out
`rules edit|remove` for severity lines (hand edit is documented); severity -> priority beyond
critical at log (a `P1: severity=critical` rule already covers other moments).
