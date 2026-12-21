## Rules

- **One file, repo root, committed.** It travels with the branch; that is how
  teammates and future chats see it.
- **Append, never rewrite.** New tickets go at the end of their section; edits
  touch only the one line being changed. Keeps merge conflicts to single lines.
- **IDs are permanent.** No reuse, no renumbering, no deleting done tickets —
  delete a ticket only if it was logged in error (say so to the user). The one
  move is a merge collision, done by `renumber-tickets.sh`, ` (was X)` kept.
- **Committed and pushed with the work.** The board travels in the same commit
  as the change, never left behind locally.
- **Every edit is signed.** Create or flip a row, stamp your session tag on it,
  replacing the old one. An unsigned flip on a shared board is unattributable.
- **Status reflects reality.** `[x]` means verified, not "should work". `[-]`
  means deliberately closed without doing it — never use it to hide a ticket
  that is still real, and `[!]` is not a parking space: it names what it waits on.
- **The board must drain.** A ticket is a named change, never a finding — see
  the gate. If pending only ever grows, the bookkeeping has become the work:
  stop logging and run the drain.
