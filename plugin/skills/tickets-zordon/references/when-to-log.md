## When to log

- User asks a project-related question and the deliverable is information → log
  a `D` ticket and complete the documentation workflow below. A request to
  implement the answer follows the normal feature or bug workflow.
- User reports a bug → log a `B` ticket before fixing.
- User asks for a feature/change of any size → log an `F` ticket before building,
  then **invoke `skillator:build-jarvis`** with that ticket. The board logs;
  build-jarvis grades, designs and builds. Never build an `F` ticket inline here.
- **Anything Claude/an agent finds itself → an `A` ticket, if it passes the gate
  below.** A stack trace in a test run, a crash while driving the app, a bug
  spotted during review: log it as pending and keep going. `A` means "nobody
  asked for this, we found it" — it is what keeps discoveries from dying with
  the chat.

A non-feature one-line edit the user asked for inline (typo, comment, rename,
formatting) needs no ticket and goes direct. A feature of any size is an `F`.

**After logging (F217):** `node <skills>/queue-jarvis/scripts/queue.mjs auto log <ID>` - it
sets the severity from the repo's severity rules (a hand-written `[severity:]` stays), a
critical one to P1, the priority rules, and raises what the new ticket `[depends-on:]` to at
least its priority. Say its `SEVERITY`/`PRIORITY` lines; ask each `ASK` line (`from -> to`,
keep or take the rule) - in a run, in the end batch. No Node: skip it and say so.
F221: write `[priority: Pn]` on the row by judgment when you can; a ticket still unranked
after the rules gets `[priority: P3] [priority-rule: default]`. Run `auto log` after every
logged ticket, Agent-found ones filed mid-run (verifiers, run agents) included.

### The gate — a ticket names a change, not a finding

A pending line is not cheap. It is a promise to whoever reads the board next,
and a board that grows faster than it drains stops being read at all — at which
point every row on it is worth nothing, including the real ones.

Before logging, say the change out loud in one sentence: **"someone should edit
X so that Y."** If you can't finish that sentence, it isn't a ticket:

| What you have | Where it goes |
|---|---|
| A change you can name, that nobody has made | Ticket. |
| Something true about the code that implies no edit | Say it in chat. Nothing to log. |
| A risk with no reproduction and no fix to try | Say it in chat, with what would settle it. Not a ticket. |
| Already fixed in the tree — you just found the fix | Nothing. |
| The same defect as an open row, seen from elsewhere | Nothing; that row already covers it. |
| Work you are about to do in this same turn | Do it. A ticket you close a minute later is noise. |

An agent's report is **input, not a row.** Reports arrive one per agent, so
converting each into a ticket inflates the board at exactly the rate you spawn
agents. Read the report, apply the gate to every item in it, and log the ones
that pass — normally fewer than were reported. Say in chat what you dropped and
why; that is the audit trail, not a row.

Two failure modes, both worse than a missing ticket: the same defect logged
three times because three agents saw it, and a row so vague nobody can tell
what "done" would mean. **If you can't write the closing condition, you can't
write the ticket.**
