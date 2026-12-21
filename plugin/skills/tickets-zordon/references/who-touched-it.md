## Who touched it

Several agent sessions edit one board, so every line says which one last moved
it, for whom, and how (F109): ` (@cc-k7q2:asha:direct)` - `(@<sid>:<owner>:<mode>)`.

- `<sid>` is `<agent>-<code>`, the code 4 characters from your session id -
  `ticket-meta session` prints it. Lowest available rung wins:
  1. **Session id** — Claude Code's (`CLAUDE_CODE_SESSION_ID`) → `cc-<code>`.
     Stable for the session, free, no state to keep.
  2. No session id in your harness → `SKILLATOR_SESSION=@<agent>-<4 chars>` for
     the session, or the branch: ` (branch: fix/upload)`.
  3. Both the same across your sessions → ask the user once for a name
     (`@cc-ui`, `@codex-api`) and use it for the rest of the session.
- `<owner>` is `whoami` without `@`, or `-` with no team / me unknown.
- `<mode>` is how the work ran: `direct` (you, at the prompt), `agent` (a
  subagent - say `SKILLATOR_MODE=agent` on its ticket-meta calls), `run`
  (relay-morpheus flipped it), `workflow` (a marathon / Workflow script's run).

Agent prefix: `cc` Claude Code, `cx` Codex, `ag` Antigravity, `pi` Pi, `cu` Cursor.

ticket-meta stamps it on every write when it knows your session; a line you
create or flip by hand gets the same tag — replace the previous one, don't
accumulate them; the line says who moved it last, not its whole history. Old
`(@cc-a4f1c9)` tags stay valid: the session alone. Leave a human `@owner` alone.

Two sessions want the same `[ ]` ticket: the one whose tag is already on a `[~]`
row owns it. If a row you are working flips under you, stop and tell the user —
that is two sessions on one ticket, not a merge to resolve.
