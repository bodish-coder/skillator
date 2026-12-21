---
name: tickets-zordon
description: >-
  Use when the user reports a bug or asks for a feature, says "log this",
  "what's pending", "ticket", "B3", "F12", "A4", "next ticket number", "mark
  it done", "block it", "defer it", "cancel it", "list tickets", "list tickets
  status", "sync tickets", "assign F12 to @asha", "D ticket", a project-related
  research or documentation question, "ultracode", "use a workflow",
  mentions TICKETS.md, or when starting work needing the open set. Also
  at session end, to sync statuses. NOT an issue tracker or Jira/GitHub sync;
  NOT for harvesting `ponytail:` markers (`code-yoda`).
---

# tickets-zordon — serialised tickets, worked as a workflow

One file, `TICKETS.md`, at the repo root. It is the source of truth. Bugs are
`B<n>`, features are `F<n>`, agent-found issues are `A<n>`, documentation and
research are `D<n>`, and sub-parts are the
parent ID plus a letter (`B7a`).
Numbers are **never reused** and **never renumbered** — an ID means one thing
forever, in commits, branch names, and chat.
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| The file | [references/the-file.md](references/the-file.md) |
| Who touched it | [references/who-touched-it.md](references/who-touched-it.md) |
| Apps and people | [references/apps-and-people.md](references/apps-and-people.md) |
| Allocating an ID | [references/allocating-an-id.md](references/allocating-an-id.md) |
| When to log | [references/when-to-log.md](references/when-to-log.md) |
| Documentation workflow | [references/documentation-workflow.md](references/documentation-workflow.md) |
| Working a ticket | [references/working-a-ticket.md](references/working-a-ticket.md) |
| Draining the board | [references/draining-the-board.md](references/draining-the-board.md) |
| Work tickets in parallel, not in a line | [references/work-tickets-in-parallel-not-in-a-line.md](references/work-tickets-in-parallel-not-in-a-line.md) |
| Workflow mode — working the board in one call | [references/workflow-mode-working-the-board-in-one-call.md](references/workflow-mode-working-the-board-in-one-call.md) |
| Fetching state | [references/fetching-state.md](references/fetching-state.md) |
| The artifact board | [references/the-artifact-board.md](references/the-artifact-board.md) |
| Showing the board | [references/showing-the-board.md](references/showing-the-board.md) |
| Rules | [references/rules.md](references/rules.md) |
| Review intake drafts | [references/review-intake-drafts.md](references/review-intake-drafts.md) |
| Guarded individual status (F116) | [references/guarded-individual-status-f116.md](references/guarded-individual-status-f116.md) |
