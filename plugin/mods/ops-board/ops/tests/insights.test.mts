import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEX, parseBoard, visible } from '../../hooks/lib/board'
import { buildModel } from '../../hooks/lib/ticketsmodel'
import { insightCols, insightFilter, insightGridCell, insightGridLabel, insightGridLayout, insightLabel, insightLinks, insightPriority, insightText, insightWidth, ticketInsights } from '../../hooks/lib/insights'
import { INSIGHT_BOARD } from '../../tests/fixtures'
import { cells, screen } from '../draw'
import { initial, onBoard, point, reduce, viewOf } from '../state'
import type { State } from '../state'

const board = parseBoard(INSIGHT_BOARD, 'T', 1, 1)
// the counted rows; F223's notes (group headings, sum lines) are checked on their own
const rowsOf = (id: string, b = board) => ticketInsights(b)!.sections.find(s => s.id === id)!.rows.filter(r => !r.note).map(r => [r.label, r.count])
const notesOf = (id: string, b = board) => ticketInsights(b)!.sections.find(s => s.id === id)!.rows.filter(r => r.note).map(r => [r.label, r.count])

test('F215 model: totals and the four breakdowns of the fixture board', () => {
  const m = ticketInsights(board)!
  assert.deepEqual(m.totals.map(r => [r.key, r.label, r.count]), [['open', 'Open', 10], ['deferred', 'Deferred', 1], ['closed', 'Closed', 3], ['total', 'Total', 14]])
  assert.equal(m.totals[0]!.count + m.totals[1]!.count + m.totals[2]!.count, m.totals[3]!.count, 'open + deferred + closed = total')
  assert.deepEqual(m.sections.map(s => [s.id, s.title, s.more]),
    [['status', 'Status', 0], ['priority', 'Priority (open)', 0], ['owner', 'Owner (open)', 0], ['app', 'App (open)', 0]])
  // F224: open states in the order work moves - pending first, blocked and decide last
  assert.deepEqual(rowsOf('status'), [['Pending', 2], ['In progress', 2], ['Coded', 1], ['Testing', 2], ['Live testing', 1], ['Blocked', 1],
    ['Decide', 1], ['Deferred', 1], ['Done', 2], ['Cancelled', 1]])
  assert.deepEqual(rowsOf('priority'), [['P1', 2], ['P2', 2], ['P3', 2], ['P4', 0], ['P5', 1], ['Unranked', 3]])
  assert.deepEqual(rowsOf('owner'), [['@asha', 3], ['@vidul', 3], ['Unowned', 4]])
  assert.deepEqual(rowsOf('app'), [['api', 5], ['ui', 2], ['web', 2], ['No app', 2]])
})

// F216: a [c] coded row is open and has its own status row, after In progress.
test('F216 model: a [c] row is a status row box:c labelled Coded, counted in open', () => {
  const m = ticketInsights(parseBoard('- [~] F1 — a\n- [c] F2 — b\n', 'T', 1, 1))!
  const status = m.sections.find(s => s.id === 'status')!.rows.filter(r => r.count && !r.note)
  assert.deepEqual(status.map(r => [r.key, r.label, r.count]), [['box:~', 'In progress', 1], ['box:c', 'Coded', 1]])
  assert.equal(m.totals.find(r => r.key === 'open')!.count, 2)
})

test('F215 model: every link row counts exactly the tickets its Tickets filter shows', () => {
  const links = insightLinks(ticketInsights(board)!)
  assert.deepEqual(links.map(r => r.key), ['open', 'deferred', 'closed', 'total',
    'box: ', 'box:~', 'box:c', 'box:%', 'box:^', 'box:!', 'box:?', 'box:>', 'box:x', 'box:-',
    'priority:P1', 'priority:P2', 'priority:P3', 'priority:P5', 'priority:',
    'owner:@asha', 'owner:@vidul', 'owner:', 'app:api', 'app:ui', 'app:web', 'app:',
    'op:@asha/P1', 'op:@asha/P2', 'op:@asha/P3', 'op:@vidul/P2', 'op:@vidul/P3', 'op:@vidul/', 'op:/P1', 'op:/P5', 'op:/'])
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
  // F223: every state and priority row is listed, zero or not; the owner and app columns keep only their sum
  assert.deepEqual(empty.sections.map(s => s.rows.filter(r => !r.note).length), [10, 6, 0, 0])
  assert.deepEqual(empty.grid.lines, [])
  assert.deepEqual(insightLinks(empty), [])
})

test('F215 model: owners past the cap are counted as more; B47: every app is listed, most tickets first', () => {
  const text = Array.from({ length: 8 }, (_, i) => `- [ ] F${i + 1} — t [app: app${i}] [owner: @o${i}]`).join('\n')
    + '\n- [ ] F9 — t [app: app7] [owner: @o7]\n'
  const many = parseBoard(text, 'T', 1, 1)
  const [, , owner, app] = ticketInsights(many)!.sections.map(s => ({ ...s, rows: s.rows.filter(r => !r.note) }))
  assert.deepEqual(owner!.rows.map(r => [r.label, r.count]), [['@o7', 2], ['@o0', 1], ['@o1', 1], ['@o2', 1], ['@o3', 1]])
  assert.equal(owner!.more, 3)
  assert.deepEqual(app!.rows.map(r => r.label), ['app7', 'app0', 'app1', 'app2', 'app3', 'app4', 'app5', 'app6'])
  assert.equal(app!.more, 0)
  assert.equal(ticketInsights(many, 2)!.sections[3]!.rows.filter(r => !r.note).length, 8)
  assert.deepEqual(ticketInsights(many, 2)!.sections[2]!.rows.filter(r => !r.note).map(r => r.label), ['@o7', '@o0'])
  // F223: the owner sum counts the owners past the cap too, and the grid lists every owner
  assert.deepEqual(notesOf('owner', many), [['Sum', 9]])
  assert.equal(ticketInsights(many, 2)!.grid.lines.length, 8)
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
  /In progress +2/, /Coded +1/, /Testing +2/, /Live testing +1/, /Blocked +1/, /Decide +1/, /Pending +2/, /Deferred +1/, /Done +2/, /Cancelled +1/,
  /P1 +2/, /P2 +2/, /P3 +2/, /P4 +0/, /P5 +1/, /Unranked +3/, /@asha +3/, /@vidul +3/, /Unowned +4/, /api +5/, /ui +2/, /web +2/, /No app +2/]

test('F215 TUI: i opens the insights view; the four breakdowns draw and link at 40, 60, 80, 100 and 120 columns', () => {
  for (const cols of [40, 60, 80, 100, 120]) {
    // F232: the TICKETS heading takes a line, so the whole view at 40 columns needs 41 rows
    const opened = reduce(dash(cols, 41), key('i'))
    assert.deepEqual(opened.effects, [])
    assert.equal(opened.state.dashInsights, true)
    const sc = screen(opened.state, P)
    assert.equal(sc.lines.length, 41)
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
    assert.equal(reduce(s, key('down')).state.insightSel, 'op:/')   // the last row (F223: a grid cell): down stays
    assert.equal(reduce(reduce(s, key('up')).state, key('k')).state.insightSel, 'op:/P1')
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
  assert.doesNotMatch(text, /open \/ \d+ blocked/, 'F224: no Tickets panel - Status holds its counts')
  assert.match(text, /^HEALTH\b/m, 'the Health panel title (F232: uppercase), not the tab bar')
  assert.doesNotMatch(text, /^TICKETS {2}/m, 'the insights fit, so no ticket line')
  for (const re of DRAWN) assert.match(text, re, `${re} under the panels`)
  assert.match(text, /^TICKETS\nOpen 10 · Deferred 1/m, 'F232: the TICKETS heading on a line of its own, the totals under it')
  assert.deepEqual([...new Set(insightHits(roomy))].sort(), [...LINKS].sort())
  roomy.lines.forEach(l => assert.ok(cells(l) <= 120, `overflow: "${l}"`))
  const tight = screen(dash(40, 18), P)
  // F224 review: the insights do not fit, so one ticket line keeps open, blocked and decide in view
  assert.match(tight.lines.join('\n'), /^TICKETS {2}10 open · 1 blocked · 1 decide$/m)
  assert.match(tight.lines.join('\n'), /^HEALTH\b/m)
  assert.ok(tight.hits.some(h => h.action.kind === 'tab' && h.action.tab === 'tickets' && h.y > 2), 'the ticket line opens Tickets')
  tight.lines.forEach(l => assert.ok(cells(l) <= 40, `overflow: "${l}"`))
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

// --- F223: every state, sum lines, Owner priority ---

test('F223 model: Status lists all ten states under Open / Parked / Closed; each column ends in a sum', () => {
  const one = parseBoard('- [%] F1 — a [owner: @asha] P1;\n- [>] F2 — b\n- [x] F3 — c\n', 'T', 1, 1)
  assert.deepEqual(ticketInsights(one)!.sections[0]!.rows.map(r => [r.label, r.count, !!r.note]), [
    ['Open', 1, true], ['Pending', 0, false], ['In progress', 0, false], ['Coded', 0, false], ['Testing', 1, false], ['Live testing', 0, false],
    ['Blocked', 0, false], ['Decide', 0, false],
    ['Parked', 1, true], ['Deferred', 1, false], ['Closed', 1, true], ['Done', 1, false], ['Cancelled', 0, false]])
  assert.deepEqual(notesOf('status'), [['Open', 10], ['Parked', 1], ['Closed', 3]])
  // F224: Blocked and Decide keep their state colours, as on the Tickets tab (F232: hex red, pink)
  const status = ticketInsights(board)!.sections[0]!.rows
  assert.deepEqual(status.filter(r => r.key === 'box:!' || r.key === 'box:?').map(r => r.color), [HEX.red, HEX.pink])
  assert.deepEqual(notesOf('priority'), [['Sum', 10]])
  assert.deepEqual(notesOf('owner'), [['Sum', 10]])
  assert.deepEqual(notesOf('app'), [['Sum', 11]], 'a ticket can carry two apps, so the app sum passes Open')
  assert.ok(insightLinks(ticketInsights(board)!).every(r => !r.note), 'a note is never a link')
})

test('F223 model: Owner priority - a cell per owner and priority, lines and columns adding up', () => {
  const g = ticketInsights(board)!.grid
  assert.equal(g.title, 'Owner priority (open)')
  assert.deepEqual(g.lines.map(l => [l.owner.label, ...l.cells.map(c => c.count), l.total.count]),
    [['@asha', 1, 1, 1, 0, 0, 0, 3], ['@vidul', 0, 1, 1, 0, 0, 1, 3], ['Unowned', 1, 0, 0, 0, 1, 2, 4]])
  assert.deepEqual([...g.sums.cells.map(c => c.count), g.sums.total.count], [2, 2, 2, 0, 1, 3, 10])
  g.pris.forEach((_, i) => assert.equal(g.lines.reduce((n, l) => n + l.cells[i]!.count, 0), g.sums.cells[i]!.count))
  for (const l of g.lines) assert.equal(l.cells.reduce((n, c) => n + c.count, 0), l.total.count)
  for (const c of g.lines.flatMap(l => l.cells)) assert.equal(visible(board, insightFilter(c.key), null).length, c.count, c.key)
  assert.deepEqual(['op:@asha/P1', 'op:/', 'op:@sher/P3'].map(insightLabel), ['@asha P1', 'Unowned Unranked', '@sher P3'])
})

test('F223 TUI: the Owner priority grid draws, links its cells and fits from 40 to 120 columns', () => {
  for (const cols of [40, 60, 80, 120]) {
    const sc = screen(reduce(dash(cols, 60), key('i')).state, P)
    const text = sc.lines.join('\n')
    assert.match(text, /Owner priority \(open\)/)
    assert.match(text, cols >= 60 ? /P1 +P2 +P3 +P4 +P5 +Unranked +Total/ : /P1 +P2 +P3 +P5 +Unr +Tot/, `heads at ${cols}`)
    assert.match(text, cols >= 60 ? /@asha +1 +1 +1 +· +· +· +3/ : /@asha +1 +1 +1 +· +· +3/)
    assert.match(text, cols >= 60 ? /Total +2 +2 +2 +· +1 +3 +10/ : /Total +2 +2 +2 +1 +3 +10/)
    assert.match(text, /Open +10/)
    assert.match(text, /Sum +11/)
    sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}: "${l}"`))
    assert.ok(insightHits(sc).includes('op:/P5'), `a grid cell links at ${cols}`)
    assert.ok(!insightHits(sc).some(k => k.startsWith('note:')), 'notes are not links')
  }
  const step = reduce(dash(80, 60, { dashInsights: true, insightSel: 'op:@asha/P2' }), key('return'))
  assert.equal(step.state.tab, 'tickets')
  assert.equal(buildModel(viewOf(step.state)).rows.length, 1)
})

test('F223 review: too narrow for the grid - it says so, and the cursor never walks to an undrawn cell', () => {
  // P4 and P5 both used, so no column can be dropped: the grid needs 41 cells
  const wide = parseBoard('- [ ] F1 — a P1; [owner: @asha]\n- [ ] F2 — b P4; [owner: @asha]\n- [ ] F3 — c P5;\n', 'T', 1, 1)
  const g = ticketInsights(wide)!.grid
  assert.equal(insightGridLayout(g, 40), null)
  assert.ok(insightGridLayout(g, 41))
  const s = { ...dash(40, 60, { dashInsights: true }), board: wide }
  const sc = screen(s, P)
  assert.match(sc.lines.join('\n'), /Owner priority \(open\)\n *needs a wider terminal/)
  sc.lines.forEach(l => assert.ok(cells(l) <= 40, `overflow: "${l}"`))
  assert.ok(!insightLinks(ticketInsights(wide)!, 40).some(r => r.key.startsWith('op:')))
  let at = s
  for (let i = 0; i < 40; i++) at = reduce(at, key('down')).state
  assert.ok(!String(at.insightSel).startsWith('op:'), 'the walk ends before the grid')
  assert.ok(insightLinks(ticketInsights(wide)!, 41).some(r => r.key === 'op:@asha/P4'))
})

test('F224 review: an unread or broken board says so on the Dashboard overview', () => {
  const broken = screen({ ...dash(120, 40), board: { ...board, error: 'EACCES' } }, P).lines.join('\n')
  assert.match(broken, /^TICKETS {2}Board unavailable: EACCES$/m)
  const unread = screen({ ...initial(120, 40, 0), tab: 'dashboard' }, P).lines.join('\n')
  assert.match(unread, /^TICKETS {2}Reading TICKETS\.md$/m)
})

test('F223 review: an op key with no slash matches nothing; a wide owner label pads by cells', () => {
  assert.equal(visible(board, insightFilter('op:@asha'), null).length, 0)
  assert.equal(insightLabel('op:@asha'), '@asha')
  assert.equal(insightGridLabel('日本', 6), '日本  ')
  assert.equal(insightGridLabel('@averylonghandle', 8, '..'), '@avery..')
  assert.equal(insightGridCell(0, 4, '-'), '   -')
})

test('F215 TUI: a long only label is cut so the filter hints stay on the row', () => {
  const s: State = { ...dash(80, 30), tab: 'tickets', filter: { app: null, who: null, mine: false, showDone: false, only: 'app:' + 'a-very-long-application-name-'.repeat(3) } }
  const line = screen(s, P).lines.find(l => l.includes('only: '))!
  assert.ok(line, 'the filter row shows only:')
  assert.match(line, /\[x show done\]/)
  assert.match(line, /\[e all\]/)
  assert.ok(cells(line) <= 80)
})
