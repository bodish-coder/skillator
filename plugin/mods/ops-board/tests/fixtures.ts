// SKILL.md "Showing the board" example, as a TICKETS.md plus its two printed views.
export const BOARD = `# Tickets

## Bugs

- [~] B2 — CSV export drops the last row
  - [ ] B2b — add regression test
- [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)
- [x] B1 — Login redirect loop
- [x] B4 — Typo on the pricing page
- [x] B5 — Footer overlaps on mobile
- [-] B6 — Old report layout

## Features

- [ ] F1 — Dark mode
- [ ] F2 — Bulk delete in the table view
- [?] F3 — Pick the chart library [decide: @asha]
- [x] F4 — Export button
- [x] F5 — Search box
- [x] F6 — Saved filters

## Agent-found

- [ ] A1 — Unhandled promise rejection in the upload worker
- [>] A2 — \`parseDate\` returns Invalid Date on empty string (deferred: after the parser rewrite)
- [x] A3 — Dead import in utils
- [x] A4 — Flaky timer test
`

const COUNT = '7 open (4 pending · 1 in-progress · 0 dev · 1 blocked · 1 decide) · 1 deferred · 9 closed (8 done · 1 cancelled) · 17 total'

export const BY_TYPE = `Bugs
  [~] B2 — CSV export drops the last row
    [ ] B2b — add regression test
  [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)

Features
  [ ] F1 — Dark mode
  [ ] F2 — Bulk delete in the table view
  [?] F3 — Pick the chart library [decide: @asha]

Agent-found
  [ ] A1 — Unhandled promise rejection in the upload worker
  [>] A2 — \`parseDate\` returns Invalid Date on empty string (deferred: after the parser rewrite)

${COUNT}`

export const BY_STATUS = `In progress
  [~] B2 — CSV export drops the last row

Blocked
  [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)

Decide
  [?] F3 — Pick the chart library [decide: @asha]

Deferred
  [>] A2 — \`parseDate\` returns Invalid Date on empty string (deferred: after the parser rewrite)

Pending
  [ ] B2b — add regression test (B2)
  [ ] F1 — Dark mode
  [ ] F2 — Bulk delete in the table view
  [ ] A1 — Unhandled promise rejection in the upload worker

${COUNT}`

// F215: one ticket in every box, with apps, owners and priorities. 14 tickets: 10 open, 1 deferred, 3 closed.
export const INSIGHT_BOARD = `# Tickets

- [~] F1 — cart drawer [app: web] [priority: P1] [owner: @asha]
- [~] F2 — orders page [app: api] [priority: P2] [owner: @asha]
- [c] F8 — import queue [app: api] [priority: P3] [owner: @vidul]
- [%] F3 — export csv [app: api] [priority: P2] [owner: @vidul]
- [^] F4 — live search [app: web, api] [owner: @vidul] [live-tester: @asha]
- [%] B1 — focus ring [app: ui] [priority: P3] [owner: @asha]
- [!] B2 — upload 500s [app: api] [priority: P1]
- [?] F5 — pick chart lib [decide: @asha]
- [ ] F6 — dark mode [app: ui] [priority: P5]
- [ ] B3 — typo
- [>] A1 — parser rewrite [app: api] [owner: @vidul]
- [x] B4 — login loop [app: web] [owner: @asha] [priority: P1]
- [x] F7 — saved filters
- [-] B5 — old report
`

// F280: open tickets missing app / owner / tester / priority tags - app 2 (F2, F3), owner 3 (F2, F3, F6),
// tester 3 (F2, F3, F6), priority 1 (F3); F4 done and F5 deferred are out of every count.
export const TAGS_BOARD = `# Tickets

## Features

- [ ] F1 — Tickets tab draws a row [app: ops-board] [priority: P2] [owner: @asha] [tester: @asha]
- [~] F2 — ticket-meta flag [priority: P3]
- [ ] F3 — Something vague
- [ ] F6 — Dashboard panel [app: ops-board] [priority: P1]
- [x] F4 — Done one
- [>] F5 — Deferred one
`
