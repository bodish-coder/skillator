import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBoard, visible } from '../../hooks/lib/board'
import { buildModel } from '../../hooks/lib/ticketsmodel'
import { insightCols, insightFilter, insightLabel, insightLinks, insightPriority, insightText, insightWidth, ticketInsights } from '../../hooks/lib/insights'
import { INSIGHT_BOARD } from '../../tests/fixtures'
import { cells, screen } from '../draw'
import { initial, onBoard, point, reduce, viewOf } from '../state'
import type { State } from '../state'

const board = parseBoard(INSIGHT_BOARD, 'T', 1, 1)
const rowsOf = (id: string, b = board) => ticketInsights(b)!.sections.find(s => s.id === id)!.rows.map(r => [r.label, r.count])

test('F215 model: totals and the four breakdowns of the fixture board', () => {
  const m = ticketInsights(board)!
  assert.deepEqual(m.totals.map(r => [r.key, r.label, r.count]), [['open', 'Open', 10], ['deferred', 'Deferred', 1], ['closed', 'Closed', 3], ['total', 'Total', 14]])
  assert.equal(m.totals[0]!.count + m.totals[1]!.count + m.totals[2]!.count, m.totals[3]!.count, 'open + deferred + closed = total')
  assert.deepEqual(m.sections.map(s => [s.id, s.title, s.more]),
    [['status', 'Status', 0], ['priority', 'Priority (open)', 0], ['owner', 'Owner (open)', 0], ['app', 'App (open)', 0]])
  assert.deepEqual(rowsOf('status'), [['In progress', 2], ['Coded', 1], ['Testing', 1], ['Live testing', 1], ['Verified', 1], ['Blocked', 1],
    ['Decide', 1], ['Pending', 2], ['Deferred', 1], ['Done', 2], ['Cancelled', 1]])
  assert.deepEqual(rowsOf('priority'), [['P1', 2], ['P2', 2], ['P3', 2], ['P4', 0], ['P5', 1], ['Unranked', 3]])
  assert.deepEqual(rowsOf('owner'), [['@asha', 3], ['@vidul', 3], ['Unowned', 4]])
  assert.deepEqual(rowsOf('app'), [['api', 5], ['ui', 2], ['web', 2], ['No app', 2]])
})

// F216: a [c] coded row is open and has its own status row, after In progress.
test('F216 model: a [c] row is a status row box:c labelled Coded, counted in open', () => {
  const m = ticketInsights(parseBoard('- [~] F1 — a\n- [c] F2 — b\n', 'T', 1, 1))!
  const status = m.sections.find(s => s.id === 'status')!.rows
  assert.deepEqual(status.map(r => [r.key, r.label, r.count]), [['box:~', 'In progress', 1], ['box:c', 'Coded', 1]])
  assert.equal(m.totals.find(r => r.key === 'open')!.count, 2)
})

test('F215 model: every link row counts exactly the tickets its Tickets filter shows', () => {
  const links = insightLinks(ticketInsights(board)!)
  assert.deepEqual(links.map(r => r.key), ['open', 'deferred', 'closed', 'total',
    'box:~', 'box:c', 'box:%', 'box:^', 'box:v', 'box:!', 'box:?', 'box: ', 'box:>', 'box:x', 'box:-',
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
  assert.deepEqual(empty.totals.map(r => r.count), [0, 0, 0, 0])
  assert.deepEqual(empty.sections.map(s => s.rows.length), [0, 6, 0, 0])
  assert.deepEqual(insightLinks(empty), [])
})

test('F215 model: owners past the cap are counted as more; B47: every app is listed, most tickets first', () => {
  const text = Array.from({ length: 8 }, (_, i) => `- [ ] F${i + 1} — t [app: app${i}] [owner: @o${i}]`).join('\n')
    + '\n- [ ] F9 — t [app: app7] [owner: @o7]\n'
  const many = parseBoard(text, 'T', 1, 1)
  const [, , owner, app] = ticketInsights(many)!.sections
  assert.deepEqual(owner!.rows.map(r => [r.label, r.count]), [['@o7', 2], ['@o0', 1], ['@o1', 1], ['@o2', 1], ['@o3', 1]])
  assert.equal(owner!.more, 3)
  assert.deepEqual(app!.rows.map(r => r.label), ['app7', 'app0', 'app1', 'app2', 'app3', 'app4', 'app5', 'app6'])
  assert.equal(app!.more, 0)
  assert.equal(ticketInsights(many, 2)!.sections[3]!.rows.length, 8)
  assert.deepEqual(ticketInsights(many, 2)!.sections[2]!.rows.map(r => r.label), ['@o7', '@o0'])
  assert.equal(ticketInsights(many, 2)!.sections[2]!.more, 6)
})

test('F215 model: labels, the column rule and the row text', () => {
  assert.deepEqual(['open', 'deferred', 'closed', 'total', 'box: ', 'box:^', 'priority:P2', 'priority:', 'owner:@sher', 'owner:', 'app:ops-board', 'app:'].map(insightLabel),
    ['Open', 'Deferred', 'Closed', 'Total', 'Pending', 'Live testing', 'P2', 'Unranked', '@sher', 'Unowned', 'ops-board', 'No app'])
  assert.deepEqual([30, 36, 40, 60, 79, 80, 100, 120].map(insightCols), [1, 2, 2, 2, 2, 4, 4, 4])
  assert.deepEqual([30, 40, 60, 80, 100, 120].map(insightWidth), [30, 19, 29, 18, 23, 28])
  assert.equal(insightText({ key: 'box:~', label: 'In progress', count: 2 }, 18), 'In progress      2')
  assert.equal(insightText({ key: 'owner:@averylonghandle', label: '@averylonghandle', count: 12 }, 12, '..'), '@averyl.. 12')
  // review: measured in cells, so a double-width label still puts the count at the right edge
  assert.equal(insightText({ key: 'app:日本', label: '日本', count: 3 }, 10), '日本     3')
  assert.equal(insightText({ key: 'app:日本語アプリ', label: '日本語アプリ', count: 3 }, 10, '..'), '日本語.. 3')
})

// Orchestrator ruling: the real board writes priority as body prose ("P1; user report"), so the insight
// counts read the [priority: Pn] tag, else the first Pn; / Pn, / Pn. word in the line (F212's rule).
test('F215 model: priority is the tag, else a Pn; Pn, or Pn. word in the body; neither is Unranked', () => {
  const prose = parseBoard(`# Tickets

- [ ] F1 — P1; user report, the cart drawer [priority: P3]
- [ ] F2 — P2; later adaptation
- [ ] F3 — P4, a follow-up
- [ ] F4 — P5. small polish
- [ ] F5 — no level at all, nor P2 alone, nor xP1; glued [depends-on: P1, F3]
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

const P = { color: false, ascii: false, plain: true }
const key = (name: string) => ({ name })
const dash = (cols: number, rows: number, extra: Partial<State> = {}): State =>
  ({ ...onBoard(initial(cols, rows, 0), board, [], null), tab: 'dashboard', ...extra })
const insightHits = (sc: ReturnType<typeof screen>) => sc.hits.flatMap(h => (h.action.kind === 'insight' ? [h.action.key] : []))
const LINKS = insightLinks(ticketInsights(board)!).map(r => r.key)
const DRAWN = [/Open 10 · Deferred 1/, /Closed 3/, /Total 14/, /Status/, /Priority \(open\)/, /Owner \(open\)/, /App \(open\)/,
  /In progress +2/, /Coded +1/, /Testing +1/, /Live testing +1/, /Verified +1/, /Blocked +1/, /Decide +1/, /Pending +2/, /Deferred +1/, /Done +2/, /Cancelled +1/,
  /P1 +2/, /P2 +2/, /P3 +2/, /P4 +0/, /P5 +1/, /Unranked +3/, /@asha +3/, /@vidul +3/, /Unowned +4/, /api +5/, /ui +2/, /web +2/, /No app +2/]

test('F215 TUI: i opens the insights view; the four breakdowns draw and link at 40, 60, 80, 100 and 120 columns', () => {
  for (const cols of [40, 60, 80, 100, 120]) {
    const opened = reduce(dash(cols, 40), key('i'))
    assert.deepEqual(opened.effects, [])
    assert.equal(opened.state.dashInsights, true)
    const sc = screen(opened.state, P)
    assert.equal(sc.lines.length, 40)
    const text = sc.lines.join('\n')
    for (const re of DRAWN) assert.match(text, re, `${re} at ${cols} columns`)
    sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}: "${l}"`))
    assert.deepEqual([...new Set(insightHits(sc))].sort(), [...LINKS].sort(), `links at ${cols} columns`)
    assert.ok(!insightHits(sc).includes('priority:P4'), 'a zero row is not a link')
    for (const l of screen(opened.state, { ...P, ascii: true }).lines) {
      assert.doesNotMatch(l, /[^\x20-\x7e]/, `ascii at ${cols} columns`)
      assert.ok(cells(l) <= cols, `ascii overflow at ${cols}: "${l}"`)
    }
    assert.equal(reduce(opened.state, key('i')).state.dashInsights, false)
    assert.equal(reduce(opened.state, key('escape')).state.dashInsights, false)
    assert.deepEqual(reduce(opened.state, key('n')).effects.map(e => (e.kind === 'copy' ? e.text : e.kind)), ['next'])
  }
})

test('F215 TUI: in a short terminal the cursor walks every link and its row stays in view', () => {
  for (const cols of [40, 60, 80]) {
    let s = reduce(dash(cols, 18), key('i')).state
    for (let i = 1; i < LINKS.length; i++) {
      s = reduce(s, key('down')).state
      assert.equal(s.insightSel, LINKS[i])
      const sc = screen(s, P)
      assert.equal(sc.lines.length, 18)
      assert.ok(insightHits(sc).includes(LINKS[i]!), `${LINKS[i]} is drawn at ${cols}x18`)
      sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}x18: "${l}"`))
    }
    assert.equal(reduce(s, key('down')).state.insightSel, 'app:')   // the last row: down stays
    assert.equal(reduce(reduce(s, key('up')).state, key('k')).state.insightSel, 'app:ui')
  }
})

test('F215 TUI: enter or a click on a row opens Tickets filtered to it; e clears the filter', () => {
  const step = reduce(dash(80, 30, { dashInsights: true, insightSel: 'owner:@asha' }), key('return'))
  assert.deepEqual(step.effects, [])
  assert.equal(step.state.tab, 'tickets')
  assert.deepEqual(step.state.filter, { app: null, who: null, mine: false, showDone: false, only: 'owner:@asha' })
  assert.deepEqual(buildModel(viewOf(step.state)).rows.map(t => t.id), ['F1', 'F2', 'B1'])
  const sc = screen(step.state, P)
  assert.match(sc.lines.join('\n'), /only: @asha/)
  assert.ok(sc.hits.some(h => h.action.kind === 'key' && h.action.key.name === 'e'), 'clear is clickable')
  const cleared = reduce(step.state, key('e')).state
  assert.equal(cleared.filter.only, null)
  assert.equal(cleared.tab, 'tickets')
  assert.doesNotMatch(screen(cleared, P).lines.join('\n'), /only: /)

  const closed = point(dash(80, 30), { kind: 'insight', key: 'closed' }).state
  assert.equal(closed.tab, 'tickets')
  assert.equal(closed.filter.showDone, true)
  assert.deepEqual(buildModel(viewOf(closed)).rows.map(t => t.id), ['B4', 'F7', 'B5'])
  const total = point(dash(80, 30), { kind: 'insight', key: 'total' }).state
  assert.equal(total.filter.only, null)
  assert.equal(buildModel(viewOf(total)).rows.length, 14)
  // a pointer target from another tab's frame does nothing
  const onTickets: State = { ...dash(80, 30), tab: 'tickets' }
  assert.equal(point(onTickets, { kind: 'insight', key: 'closed' }).state, onTickets)
})

test('F215 TUI: with rows to spare the overview shows the insights under the panels; without, i is on the keys row', () => {
  const roomy = screen(dash(120, 40), P)
  const text = roomy.lines.join('\n')
  assert.match(text, /10 open \/ 1 blocked \/ 1 to decide/)
  for (const re of DRAWN) assert.match(text, re, `${re} under the panels`)
  assert.deepEqual([...new Set(insightHits(roomy))].sort(), [...LINKS].sort())
  roomy.lines.forEach(l => assert.ok(cells(l) <= 120, `overflow: "${l}"`))
  const tight = screen(dash(40, 18), P)
  assert.match(tight.lines.join('\n'), /10 open/)
  assert.doesNotMatch(tight.lines.join('\n'), /Priority \(open\)/)
  for (const sc of [roomy, tight]) assert.ok(sc.hits.some(h => h.action.kind === 'key' && h.action.key.name === 'i'), 'i is clickable')
})

test('F215 TUI: an empty board and an unread board say so and offer no link', () => {
  const empty = screen({ ...dash(60, 30, { dashInsights: true }), board: parseBoard('# Tickets\n', 'T', 1, 1) }, P)
  assert.match(empty.lines.join('\n'), /Open 0 · Deferred 0 · Closed 0 · Total 0/)
  assert.match(empty.lines.join('\n'), /No tickets on the board/)
  assert.deepEqual(insightHits(empty), [])
  const unread = screen({ ...initial(60, 30, 0), tab: 'dashboard', dashInsights: true }, P)
  assert.deepEqual(insightHits(unread), [])
  const down = reduce({ ...initial(60, 30, 0), tab: 'dashboard', dashInsights: true }, key('down'))
  assert.equal(down.state.insightSel ?? null, null)
})

// --- review fixes ---

test('F215 TUI: under a Closed or Deferred insight the count line counts the tickets shown', () => {
  const closed = point(dash(80, 30), { kind: 'insight', key: 'closed' }).state
  assert.match(screen(closed, P).lines.join('\n'), /^3 match$/m)
  const deferred = point(dash(80, 30), { kind: 'insight', key: 'deferred' }).state
  assert.deepEqual(buildModel(viewOf(deferred)).rows.map(t => t.id), ['A1'])
  assert.match(screen(deferred, P).lines.join('\n'), /^1 match$/m)
  const asha = point(dash(80, 30), { kind: 'insight', key: 'owner:@asha' }).state
  assert.match(screen(asha, P).lines.join('\n'), /3 open match · 7 hidden by filter/)
})

test('F215 TUI: x hiding done drops an insight filter that only closed tickets match; others stay', () => {
  for (const k of ['closed', 'box:x', 'box:-']) {
    const s = point(dash(80, 30), { kind: 'insight', key: k }).state
    const hid = reduce(s, key('x')).state
    assert.equal(hid.filter.showDone, false)
    assert.equal(hid.filter.only, null, k)
  }
  const asha = reduce(point(dash(80, 30), { kind: 'insight', key: 'owner:@asha' }).state, key('x')).state
  assert.equal(asha.filter.showDone, true)
  assert.equal(asha.filter.only, 'owner:@asha')
})

test('F215 TUI: esc out of the insights view clears a toast too', () => {
  const s = reduce(dash(80, 30, { dashInsights: true, toast: 'hello' } as Partial<State>), key('escape')).state
  assert.equal(s.dashInsights, false)
  assert.equal(s.toast, null)
})

test('F215 TUI: a long only label is cut so the filter hints stay on the row', () => {
  const s: State = { ...dash(80, 30), tab: 'tickets', filter: { app: null, who: null, mine: false, showDone: false, only: 'app:' + 'a-very-long-application-name-'.repeat(3) } }
  const line = screen(s, P).lines.find(l => l.includes('only: '))!
  assert.ok(line, 'the filter row shows only:')
  assert.match(line, /\[x show done\]/)
  assert.match(line, /\[e all\]/)
  assert.ok(cells(line) <= 80)
})
