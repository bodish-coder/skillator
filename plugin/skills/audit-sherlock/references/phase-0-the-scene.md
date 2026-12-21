## Phase 0 — the scene

Start with the current checkout, its revision and any relevant uncommitted changes.
Inventory user journeys and entry points, then follow one important request or
job across its interfaces to the stored result and its recovery path. Read the
applicable manifests, change history, tests, configuration, delivery and
operational material. For a full-system audit, cover the whole system represented
in the repository. Review external integrations through their local contracts,
adapters, fixtures and existing evidence. Live external systems need explicit
scope and authorization. Record inaccessible components and unrun checks.

For a named slice, include its callers, dependencies and shared contracts. For
a named PR, inspect `gh pr view`, `gh pr diff` and the affected behavior in
context. Record the boundary. A whole-system finding can predate the audit.
A PR finding must be attributable to the change.

Use the [field guide](references/field-guide.md) to build a **coverage ledger**
and a **ticket review** before dispatch. Read `TICKETS.md` and
`TICKETS-archive.md` when present, including closed rows still on the active
board. Match relevant acceptance criteria and decisions to paths, tests and
commit history. Assign a separate pass over critical journeys and components
without ticket matches. An empty board still gets the same system audit.

At `high`/`max` depth, cover every applicable dimension below. At
`low`/`medium`, take the 4–5 most consequential and identify the omitted
ones. Use the user's stated depth, otherwise their last named depth or
`high`. Divide large areas across investigators and record sampling limits.
