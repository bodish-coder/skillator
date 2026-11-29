import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBoard, visible } from '../../hooks/lib/board'
import { buildModel } from '../../hooks/lib/ticketsmodel'
import { insightCols, insightFilter, insightLabel, insightLinks, insightPriority, insightText, insightWidth, ticketInsights } from '../../hooks/lib/insights'
import { INSIGHT_BOARD } from '../../tests/fixtures'

const board = parseBoard(INSIGHT_BOARD, 'T', 1, 1)
const rowsOf = (id: string, b = board) => ticketInsights(b)!.sections.find(s => s.id === id)!.rows.map(r => [r.label, r.count])

test('F215 model: totals and the four breakdowns of the fixture board', () => {
  const m = ticketInsights(board)!
  assert.deepEqual(m.totals.map(r => [r.key, r.label, r.count]), [['open', 'Open', 9], ['closed', 'Closed', 3], ['total', 'Total', 13]])
  assert.deepEqual(m.sections.map(s => [s.id, s.title, s.more]),
    [['status', 'Status', 0], ['priority', 'Priority (open)', 0], ['owner', 'Owner (open)', 0], ['app', 'App (open)', 0]])
  assert.deepEqual(rowsOf('status'), [['In progress', 2], ['Testing', 1], ['Live testing', 1], ['Verified', 1], ['Blocked', 1],
    ['Decide', 1], ['Pending', 2], ['Deferred', 1], ['Done', 2], ['Cancelled', 1]])
  assert.deepEqual(rowsOf('priority'), [['P1', 2], ['P2', 2], ['P3', 1], ['P4', 0], ['P5', 1], ['Unranked', 3]])
  assert.deepEqual(rowsOf('owner'), [['@asha', 3], ['@vidul', 2], ['Unowned', 4]])
  assert.deepEqual(rowsOf('app'), [['api', 4], ['ui', 2], ['web', 2], ['No app', 2]])
})

test('F215 model: every link row counts exactly the tickets its Tickets filter shows', () => {
  const links = insightLinks(ticketInsights(board)!)
  assert.deepEqual(links.map(r => r.key), ['open', 'closed', 'total',
    'box:~', 'box:%', 'box:^', 'box:v', 'box:!', 'box:?', 'box: ', 'box:>', 'box:x', 'box:-',
    'priority:P1', 'priority:P2', 'priority:P3', 'priority:P5', 'priority:',
    'owner:@asha', 'owner:@vidul', 'owner:', 'app:api', 'app:ui', 'app:web', 'app:'])
  for (const r of links) {
    assert.equal(visible(board, insightFilter(r.key), null).length, r.count, r.key)
    const m = buildModel({ board, team: [], me: null, filter: insightFilter(r.key), filterOpen: false, selected: null, expanded: null, open: [], cols: 80 })
    assert.equal(m.groups.reduce((n, g) => n + g.tickets.length, 0), r.count, r.key + ' in the Tickets groups')
  }
  assert.deepEqual(insightFilter('owner:@asha'), { app: null, who: null, mine: false, showDone: false, only: 'owner:@asha' })
  assert.deepEqual(insightFilter('closed'), { app: null, who: null, mine: false, showDone: true, only: 'closed' })
  assert.deepEqual(insightFilter('total'), { app: null, who: null, mine: false, showDone: true, only: null })
  assert.equal(buildModel({ board, team: [], me: null, filter: insightFilter('owner:'), filterOpen: false, selected: null, expanded: null, open: [], cols: 80 }).filterActive, true)
})

test('F215 model: no board and a board error give null; an empty board gives zero totals and no links', () => {
  assert.equal(ticketInsights(null), null)
  assert.equal(ticketInsights({ ...board, error: 'EACCES' }), null)
  const empty = ticketInsights(parseBoard('# Tickets\n', 'T', 1, 1))!
  assert.deepEqual(empty.totals.map(r => r.count), [0, 0, 0])
  assert.deepEqual(empty.sections.map(s => s.rows.length), [0, 6, 0, 0])
  assert.deepEqual(insightLinks(empty), [])
})

test('F215 model: owners and apps past the cap are counted as more, most tickets first', () => {
  const text = Array.from({ length: 8 }, (_, i) => `- [ ] F${i + 1} — t [app: app${i}] [owner: @o${i}]`).join('\n')
    + '\n- [ ] F9 — t [app: app7] [owner: @o7]\n'
  const many = parseBoard(text, 'T', 1, 1)
  const [, , owner, app] = ticketInsights(many)!.sections
  assert.deepEqual(owner!.rows.map(r => [r.label, r.count]), [['@o7', 2], ['@o0', 1], ['@o1', 1], ['@o2', 1], ['@o3', 1]])
  assert.equal(owner!.more, 3)
  assert.deepEqual(app!.rows.map(r => r.label), ['app7', 'app0', 'app1', 'app2', 'app3'])
  assert.equal(app!.more, 3)
  assert.deepEqual(ticketInsights(many, 2)!.sections[2]!.rows.map(r => r.label), ['@o7', '@o0'])
  assert.equal(ticketInsights(many, 2)!.sections[2]!.more, 6)
})

test('F215 model: labels, the column rule and the row text', () => {
  assert.deepEqual(['open', 'closed', 'total', 'box: ', 'box:^', 'priority:P2', 'priority:', 'owner:@sher', 'owner:', 'app:ops-board', 'app:'].map(insightLabel),
    ['Open', 'Closed', 'Total', 'Pending', 'Live testing', 'P2', 'Unranked', '@sher', 'Unowned', 'ops-board', 'No app'])
  assert.deepEqual([30, 36, 40, 60, 79, 80, 100, 120].map(insightCols), [1, 2, 2, 2, 2, 4, 4, 4])
  assert.deepEqual([30, 40, 60, 80, 100, 120].map(insightWidth), [30, 19, 29, 18, 23, 28])
  assert.equal(insightText({ key: 'box:~', label: 'In progress', count: 2 }, 18), 'In progress      2')
  assert.equal(insightText({ key: 'owner:@averylonghandle', label: '@averylonghandle', count: 12 }, 12, '..'), '@averyl.. 12')
})

// Orchestrator ruling: the real board writes priority as body prose ("P1; user report"), so the insight
// counts read the [priority: Pn] tag, else the first Pn; / Pn, / Pn. word in the line (F212's rule).
test('F215 model: priority is the tag, else a Pn; Pn, or Pn. word in the body; neither is Unranked', () => {
  const prose = parseBoard(`# Tickets

- [ ] F1 — P1; user report, the cart drawer [priority: P3]
- [ ] F2 — P2; later adaptation
- [ ] F3 — P4, a follow-up
- [ ] F4 — P5. small polish
- [ ] F5 — no level at all, nor P2 alone, nor xP1; glued
- [x] F6 — P1; closed one
`, 'T', 1, 1)
  assert.deepEqual(prose.tickets.map(t => insightPriority(t)), ['P3', 'P2', 'P4', 'P5', null, 'P1'])
  assert.equal(prose.tickets[1]!.priority, undefined, 'Ticket.priority stays the tag only (the Priorities tab)')
  assert.deepEqual(rowsOf('priority', prose), [['P1', 0], ['P2', 1], ['P3', 1], ['P4', 1], ['P5', 1], ['Unranked', 1]])
  for (const r of insightLinks(ticketInsights(prose)!).filter(r => r.key.startsWith('priority:'))) {
    assert.equal(visible(prose, insightFilter(r.key), null).length, r.count, r.key)
  }
  assert.deepEqual(visible(prose, insightFilter('priority:P3'), null).map(t => t.id), ['F1'])
  assert.deepEqual(visible(prose, insightFilter('priority:P2'), null).map(t => t.id), ['F2'])
  assert.deepEqual(visible(prose, insightFilter('priority:'), null).map(t => t.id), ['F5'])
})
