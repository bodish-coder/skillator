import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEX, parseArchive, parseBoard, visible } from '../../hooks/lib/board'
import { makeEngine } from '../engine'
import type { Host } from '../engine'
import { buildModel } from '../../hooks/lib/ticketsmodel'
import { dayText, failNote, hueOf, insightCols, insightFilter, insightGridCell, insightGridLabel, insightGridLayout, insightLabel, insightLinks, insightPriority, insightText, insightWidth, isoDay, nextTesterView, recentlyClosed, recentNote, sinceNote, TESTER_VIEW, ticketInsights } from '../../hooks/lib/insights'
import type { TesterView } from '../../hooks/lib/insights'
import { INSIGHT_BOARD, TAGS_BOARD } from '../../tests/fixtures'
import { cells, screen } from '../draw'
import { initial, onBoard, point, reduce, testerViewOf, viewOf } from '../state'
import type { State } from '../state'

const board = parseBoard(INSIGHT_BOARD, 'T', 1, 1)
const NOW = 0   // the clock dash() starts at (F234: the Last 7d column dates from it)
// the counted rows; F223's notes (group headings, sum lines) are checked on their own
const rowsOf = (id: string, b = board) => ticketInsights(b, NOW)!.sections.find(s => s.id === id)!.rows.filter(r => !r.note).map(r => [r.label, r.count])
const notesOf = (id: string, b = board) => ticketInsights(b, NOW)!.sections.find(s => s.id === id)!.rows.filter(r => r.note).map(r => [r.label, r.count])

test('F215 model: totals and the breakdowns of the fixture board (F235: Status and App)', () => {
  const m = ticketInsights(board, NOW)!
  assert.deepEqual(m.totals.map(r => [r.key, r.label, r.count]), [['open', 'Open', 10], ['deferred', 'Deferred', 1], ['closed', 'Closed', 3], ['total', 'Total', 14]])
  assert.equal(m.totals[0]!.count + m.totals[1]!.count + m.totals[2]!.count, m.totals[3]!.count, 'open + deferred + closed = total')
  assert.deepEqual(m.sections.map(s => [s.id, s.title, s.more]),
    [['status', 'Status', 0], ['app', 'App (open)', 0]])
  // F224: open states in the order work moves - pending first, blocked and decide last
  assert.deepEqual(rowsOf('status'), [['Pending', 2], ['In progress', 2], ['Coded', 1], ['Dev testing', 2], ['Bench testing', 0], ['Live testing', 1], ['Blocked', 1],
    ['Decide', 1], ['Deferred', 1], ['Done', 2], ['Cancelled', 1]])
  assert.deepEqual(rowsOf('app'), [['api', 5], ['ui', 2], ['web', 2], ['No app', 2]])
})

// F216: a [c] coded row is open and has its own status row, after In progress.
test('F216 model: a [c] row is a status row box:c labelled Coded, counted in open', () => {
  const m = ticketInsights(parseBoard('- [~] F1 — a\n- [c] F2 — b\n', 'T', 1, 1), NOW)!
  const status = m.sections.find(s => s.id === 'status')!.rows.filter(r => r.count && !r.note)
  assert.deepEqual(status.map(r => [r.key, r.label, r.count]), [['box:~', 'In progress', 1], ['box:c', 'Coded', 1]])
  assert.equal(m.totals.find(r => r.key === 'open')!.count, 2)
})

test('F215 model: every link row counts exactly the tickets its Tickets filter shows', () => {
  const links = insightLinks(ticketInsights(board, NOW)!)
  assert.deepEqual(links.map(r => r.key), ['open', 'deferred', 'closed', 'total',
    'box: ', 'box:~', 'box:c', 'box:%', 'box:^', 'box:!', 'box:?', 'box:>', 'box:x', 'box:-',
    'app:api', 'app:ui', 'app:web', 'app:',
    'op:@asha/P1', 'op:@asha/P2', 'op:@asha/P3', 'op:@vidul/P2', 'op:@vidul/P3', 'op:@vidul/', 'op:/P1', 'op:/P5', 'op:/',
    'ts:@asha/assigned', 'ts:@asha/live', 'ts:@asha/', 'ts:/assigned', 'ts:/coded', 'ts:/owner', 'ts:/'])   // F237: the Testers cells (F241: Assigned first; F242: P1+P2 before it)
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
  assert.equal(ticketInsights(null, NOW), null)
  assert.equal(ticketInsights({ ...board, error: 'EACCES' }, NOW), null)
  const empty = ticketInsights(parseBoard('# Tickets\n', 'T', 1, 1), NOW)!
  assert.deepEqual(empty.totals.map(r => r.count), [0, 0, 0, 0])
  // F223: every state row is listed, zero or not; the app column keeps only its sum
  assert.deepEqual(empty.sections.map(s => s.rows.filter(r => !r.note).length), [11, 0])
  assert.deepEqual(empty.grid.lines, [])
  assert.deepEqual(insightLinks(empty), [])
})

test('B47: every app is listed, most tickets first; F235: no Owner section - the grid lists every owner', () => {
  const text = Array.from({ length: 8 }, (_, i) => `- [ ] F${i + 1} — t [app: app${i}] [owner: @o${i}]`).join('\n')
    + '\n- [ ] F9 — t [app: app7] [owner: @o7]\n'
  const many = parseBoard(text, 'T', 1, 1)
  const m = ticketInsights(many, NOW)!
  assert.deepEqual(m.sections.map(s => s.id), ['status', 'app'])
  const app = m.sections[1]!.rows.filter(r => !r.note)
  assert.deepEqual(app.map(r => r.label), ['app7', 'app0', 'app1', 'app2', 'app3', 'app4', 'app5', 'app6'])
  assert.equal(m.sections[1]!.more, 0)
  assert.deepEqual(m.grid.lines.map(l => [l.owner.label, l.total.count]),
    [['@o7', 2], ['@o0', 1], ['@o1', 1], ['@o2', 1], ['@o3', 1], ['@o4', 1], ['@o5', 1], ['@o6', 1]])
})

test('F215 model: labels, the column rule and the row text', () => {
  assert.deepEqual(['open', 'deferred', 'closed', 'total', 'box: ', 'box:^', 'priority:P2', 'priority:', 'owner:@sher', 'owner:', 'app:ops-board', 'app:'].map(insightLabel),
    ['Open', 'Deferred', 'Closed', 'Total', 'Pending', 'Live testing', 'P2', 'Unranked', '@sher', 'Unowned', 'ops-board', 'No app'])
  assert.deepEqual([30, 36, 40, 60, 79, 80, 100, 120].map(insightCols), [1, 2, 2, 2, 2, 2, 2, 2])   // F235: two sections
  assert.deepEqual([30, 40, 60, 80, 100, 120].map(insightWidth), [30, 19, 29, 39, 49, 59])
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
  assert.deepEqual(['P1', 'P2', 'P3', 'P4', 'P5', ''].map(p => visible(prose, insightFilter('priority:' + p), null).length), [0, 1, 1, 1, 1, 1])
  // F235: the Priority section is gone; the grid's Unowned line holds the same counts
  assert.deepEqual(ticketInsights(prose, NOW)!.grid.lines.at(-1)!.cells.map(c => c.count), [0, 1, 1, 1, 1, 1])
  assert.deepEqual(visible(prose, insightFilter('priority:P3'), null).map(t => t.id), ['F1'])
  assert.deepEqual(visible(prose, insightFilter('priority:P2'), null).map(t => t.id), ['F2'])
  assert.deepEqual(visible(prose, insightFilter('priority:'), null).map(t => t.id), ['F5'])
})

const P = { color: false, ascii: false, plain: true }
const key = (name: string) => ({ name })
const dash = (cols: number, rows: number, extra: Partial<State> = {}): State =>
  ({ ...onBoard(initial(cols, rows, 0), board, [], null), tab: 'dashboard', testerView: 'total', ...extra })
const insightHits = (sc: ReturnType<typeof screen>) => sc.hits.flatMap(h => (h.action.kind === 'insight' ? [h.action.key] : []))
const LINKS = insightLinks(ticketInsights(board, NOW)!).map(r => r.key)
const DRAWN = [/Open 10 · Deferred 1/, /Closed 3/, /Total 14/, /Status/, /App \(open\)/,
  /In progress +2/, /Coded +1/, /Dev testing +2/, /Bench testing +0/, /Live testing +1/, /Blocked +1/, /Decide +1/, /Pending +2/, /Deferred +1/, /Done +2/, /Cancelled +1/,
  /api +5/, /ui +2/, /web +2/, /No app +2/]
const GONE = [/Priority \(open\)/, /Owner \(open\)/]   // F235

test('F215 TUI: i opens the insights view; the four breakdowns draw and link at 40, 60, 80, 100 and 120 columns', () => {
  for (const cols of [40, 60, 80, 100, 120]) {
    // F232: the TICKETS heading takes a line; F246: the Testers view line another, so the whole view at 40 columns needs 42 rows
    const opened = reduce(dash(cols, 42), key('i'))
    assert.deepEqual(opened.effects, [])
    assert.equal(opened.state.dashInsights, true)
    const sc = screen(opened.state, P)
    assert.equal(sc.lines.length, 42)
    const text = sc.lines.join('\n')
    for (const re of DRAWN) assert.match(text, re, `${re} at ${cols} columns`)
    for (const re of GONE) assert.doesNotMatch(text, re, `${re} at ${cols} columns`)
    sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}: "${l}"`))
    const hits = [...new Set(insightHits(sc))].sort()
    const want = text.includes('needs a wider terminal') ? LINKS.filter(k => !/^(ts|tcl):/.test(k)) : [...LINKS]
    assert.deepEqual(hits, [...want].sort(), `links at ${cols} columns`)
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
    // Twelve tester columns do not fit in 40, so that width walks the links it can draw.
    const links = cols < 60 ? LINKS.filter(k => !/^(ts|tcl):/.test(k)) : LINKS
    let s = reduce(dash(cols, 18), key('i')).state
    for (let i = 1; i < links.length; i++) {
      s = reduce(s, key('down')).state
      assert.equal(s.insightSel, links[i])
      const sc = screen(s, P)
      assert.equal(sc.lines.length, 18)
      assert.ok(insightHits(sc).includes(links[i]!), `${links[i]} is drawn at ${cols}x18`)
      sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}x18: "${l}"`))
    }
    if (cols >= 60) {
      assert.equal(reduce(s, key('down')).state.insightSel, 'ts:/')   // the last row (F237: a Testers cell): down stays
      assert.equal(reduce(reduce(s, key('up')).state, key('k')).state.insightSel, 'ts:/coded')
    }
  }
})

test('F215 TUI: enter or a click on a row opens Tickets filtered to it; e clears the filter', () => {
  const step = reduce(dash(80, 30, { dashInsights: true, insightSel: 'app:ui' }), key('return'))
  assert.deepEqual(step.effects, [])
  assert.equal(step.state.tab, 'tickets')
  assert.deepEqual(step.state.filter, { app: null, who: null, mine: false, showDone: false, only: 'app:ui' })
  assert.deepEqual(buildModel(viewOf(step.state)).rows.map(t => t.id), ['B1', 'F6'])
  const sc = screen(step.state, P)
  assert.match(sc.lines.join('\n'), /only: ui/)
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
  const roomy = screen(dash(120, 54), P)   // F237: tall enough for the Testers grid too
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

test('F272 model: Status lists all eleven box states flat — no Open / Parked / Closed notes', () => {
  const one = parseBoard('- [%] F1 — a [owner: @asha] P1;\n- [>] F2 — b\n- [x] F3 — c\n', 'T', 1, 1)
  assert.deepEqual(ticketInsights(one, NOW)!.sections[0]!.rows.map(r => [r.label, r.count, !!r.note]), [
    ['Pending', 0, false], ['In progress', 0, false], ['Coded', 0, false], ['Dev testing', 1, false], ['Bench testing', 0, false], ['Live testing', 0, false],
    ['Blocked', 0, false], ['Decide', 0, false],
    ['Deferred', 1, false], ['Done', 1, false], ['Cancelled', 0, false]])
  assert.deepEqual(notesOf('status'), [])
  // F224: Blocked and Decide keep their state colours, as on the Tickets tab (F232: hex red, pink)
  const status = ticketInsights(board, NOW)!.sections[0]!.rows
  assert.deepEqual(status.filter(r => r.key === 'box:!' || r.key === 'box:?').map(r => r.color), [HEX.red, HEX.pink])
  assert.deepEqual(notesOf('app'), [['Sum', 11]], 'a ticket can carry two apps, so the app sum passes Open')
  assert.ok(insightLinks(ticketInsights(board, NOW)!).every(r => !r.note), 'a note is never a link')
})

test('F223 model: Owner priority - a cell per owner and priority, lines and columns adding up', () => {
  const g = ticketInsights(board, NOW)!.grid
  assert.equal(g.title, 'Open + closed')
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
    assert.match(text, /Open \+ closed/)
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
  const g = ticketInsights(wide, NOW)!.grid
  assert.equal(insightGridLayout(g, 40), null)
  assert.ok(insightGridLayout(g, 41))
  const s = { ...dash(40, 60, { dashInsights: true }), board: wide }
  const sc = screen(s, P)
  assert.match(sc.lines.join('\n'), /Open \+ closed\n *needs a wider terminal/)
  sc.lines.forEach(l => assert.ok(cells(l) <= 40, `overflow: "${l}"`))
  assert.ok(!insightLinks(ticketInsights(wide, NOW)!, 40).some(r => r.key.startsWith('op:')))
  let at = s
  for (let i = 0; i < 40; i++) at = reduce(at, key('down')).state
  assert.ok(!String(at.insightSel).startsWith('op:'), 'the walk ends before the grid')
  assert.ok(insightLinks(ticketInsights(wide, NOW)!, 41).some(r => r.key === 'op:@asha/P4'))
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

// --- F234: Open + closed - Closed and Last 7d per owner, the Recently closed list ---
const TODAY = new Date(2026, 11, 3, 12).getTime()   // 3 Dec 2026, local noon
const DATED = parseBoard([
  '# Tickets',
  '- [~] F1 — open one [owner: @asha] [priority: P1]',
  '- [x] F10 — done today **Done 2026-12-03: shipped** [owner: @asha]',
  '- [x] F11 — done on the window edge **Done 2026-11-27 (RUN-1)** [owner: @asha]',
  '- [-] F12 — cancelled a day before it **Done 2026-11-26** [owner: @asha]',
  '- [x] F13 — undated: Done 2026-11-30 in prose only [owner: @asha]',
  '- [x] F14 — closes only **Done 2026-10-01** [owner: @ben]',
  '- [x] F15 — nobody\'s **Done 2026-12-01**',
  '',
].join('\n'), 'T', 1, 1)

test('F234 model: Closed and Last 7d per owner - dated closes only, the 7-day edge, the earliest date', () => {
  assert.equal(DATED.tickets.find(t => t.id === 'F11')!.done, '2026-11-27')
  assert.equal(DATED.tickets.find(t => t.id === 'F13')!.done, undefined, 'a bare "Done <date>" is prose, not a stamp')
  const g = ticketInsights(DATED, TODAY)!.grid
  assert.equal(g.title, 'Open + closed')
  assert.equal(g.since, '2026-10-01')
  assert.equal(g.from, '2026-11-27', 'seven days to and with today')
  assert.equal(sinceNote(g), 'closed since 1 Oct 2026')
  assert.deepEqual(g.lines.map(l => [l.owner.label, l.total.count, l.closed.count, l.recent.count]),
    [['@asha', 1, 3, 2], ['@ben', 0, 1, 0], ['Unowned', 0, 1, 1]])
  assert.deepEqual([g.sums.closed.count, g.sums.recent.count], [5, 3])
  assert.ok(g.sums.closed.strong && g.sums.closed.note, 'the Total line is bold text, not a link')
  assert.equal(g.lines[0]!.closed.color, HEX.green)
  // each count is a link to exactly the tickets it counted, closed shown
  for (const r of g.lines.flatMap(l => [l.closed, l.recent])) {
    assert.equal(visible(DATED, insightFilter(r.key), null).length, r.count, r.key)
    assert.equal(insightFilter(r.key).showDone, true)
  }
  assert.deepEqual(['cl:@asha/', 'cl:/2026-11-27'].map(insightLabel), ['@asha closed', 'Unowned closed since 27 Nov'])
  // no dated close: no note, zeros
  const plain = ticketInsights(board, TODAY)!.grid
  assert.equal(plain.since, null)
  assert.equal(sinceNote(plain), '')
  assert.ok(plain.lines.every(l => l.closed.count === 0 && l.recent.count === 0))
})

test('F234 model: the Recently closed list, newest first, 7 or 30 days; the day helpers', () => {
  assert.deepEqual(recentlyClosed(DATED, TODAY, 7).map(t => t.id), ['F10', 'F15', 'F11'])
  assert.deepEqual(recentlyClosed(DATED, TODAY, 30).map(t => t.id), ['F10', 'F15', 'F11', 'F12'])
  assert.deepEqual(recentlyClosed(null, TODAY, 7), [])
  assert.equal(isoDay(new Date(2026, 2, 1, 12).getTime(), 1), '2026-02-28')
  assert.equal(dayText('2026-12-03'), '3 Dec')
  assert.equal(dayText('2026-12-03', true), '3 Dec 2026')
  assert.equal(recentNote(7, 3), 'last 7 days · 3')
})

test('F234 review: a reclose dates by its last stamp, a cancel by its Cancelled stamp; a future stamp is not recent', () => {
  const b = parseBoard([
    '- [x] F40 — reopened **Done 2026-10-01: x** then **Done 2026-12-02: y** [owner: @asha]',
    '- [-] B7 — dropped **Cancelled 2026-12-01: no need** [owner: @asha]',
    '- [x] F41 — typo **Done 2027-12-01** [owner: @asha]',
    '',
  ].join('\n'), 'T', 1, 1)
  assert.deepEqual(b.tickets.map(t => t.done), ['2026-12-02', '2026-12-01', '2027-12-01'])
  assert.deepEqual(recentlyClosed(b, TODAY, 7).map(t => t.id), ['F40', 'B7'])
  const l = ticketInsights(b, TODAY)!.grid.lines[0]!
  assert.deepEqual([l.closed.count, l.recent.count], [3, 2])
  assert.equal(visible(b, insightFilter(l.recent.key), null).length, 2)
})

test('F234 model: Closed and Last 7d drop first on a narrow board; Unranked and Total stay', () => {
  const g = ticketInsights(DATED, TODAY)!.grid
  const pris = (cols: number) => insightGridLayout(g, cols)?.cols.map(c => c.pri) ?? null
  assert.deepEqual(pris(120), ['P1', 'P2', 'P3', 'P4', 'P5', '', 'total', 'sep', 'closed', 'recent'])
  assert.deepEqual(pris(57), ['P1', 'P2', 'P3', '', 'total', 'sep', 'closed', 'recent'], 'all-zero P4/P5 go before the closed counts')
  assert.deepEqual(pris(56), ['P1', 'P2', 'P3', 'P4', 'P5', '', 'total'], 'then the closed counts go')
  assert.deepEqual(pris(40), ['P1', 'P2', 'P3', '', 'total'])
  assert.ok(insightLinks(ticketInsights(DATED, TODAY)!, 57).some(r => r.key === 'cl:@asha/'))
  assert.ok(!insightLinks(ticketInsights(DATED, TODAY)!, 56).some(r => r.key.startsWith('cl:')), 'an undrawn count is not walked to')
})

const dated = (cols: number, rows: number, extra: Partial<State> = {}): State =>
  ({ ...onBoard(initial(cols, rows, TODAY), DATED, [], null), tab: 'dashboard', ...extra })

test('F234 TUI: the grid draws Closed and Last 7d after a bar, links them, and fits 40 to 120 columns', () => {
  for (const cols of [40, 60, 80, 120]) {
    const sc = screen(reduce(dated(cols, 60), key('i')).state, P)
    const text = sc.lines.join('\n')
    sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}: "${l}"`))
    assert.match(text, /d recently closed/)
    if (cols >= 60) {
      assert.match(text, /Open \+ closed {2}closed since 1 Oct 2026/)
      assert.match(text, /Total │ Closed  Last 7d/)
      assert.match(text, /@asha .* 1 │      3        2/)
      assert.match(text, /@ben .* · │      1        ·/)
      assert.match(text, /Total .* 1 │      5        3/)
      assert.ok(insightHits(sc).includes('cl:@asha/') && insightHits(sc).includes('cl:/2026-11-27..2026-12-03'), `closed links at ${cols}`)
    } else assert.ok(!insightHits(sc).some(k => k.startsWith('cl:')), `no closed columns at ${cols}`)
  }
  const step = point(dated(120, 60), { kind: 'insight', key: 'cl:@asha/2026-11-27..2026-12-03' })
  assert.equal(step.state.tab, 'tickets')
  assert.deepEqual(buildModel(viewOf(step.state)).rows.map(t => t.id).sort(), ['F10', 'F11'])
})

test('F234 TUI: d opens Recently closed, w switches 7/30 days, enter opens the ticket, d goes back', () => {
  const s0 = dated(100, 60)
  assert.equal(reduce(s0, key('r')).state.recent ?? null, null, 'r still reloads the board')
  const s = reduce(s0, key('d')).state
  assert.deepEqual(s.recent, { days: 7, sel: 0 })
  let text = screen(s, P).lines.join('\n')
  assert.match(text, /Recently closed {2}last 7 days · 3 .*\[d back\]/)
  assert.match(text, /3 Dec {3}F10 {2}done today .* @asha/)
  assert.match(text, /1 Dec {3}F15 {2}nobody's/)
  assert.ok(!/F12/.test(text), 'the 8th day back is out of the 7-day window')
  assert.ok(screen(s, P).hits.some(h => h.action.kind === 'recent' && h.action.id === 'F11'), 'a row is a link')
  const wide = reduce(s, key('w')).state
  assert.equal(wide.recent!.days, 30)
  text = screen(wide, P).lines.join('\n')
  assert.match(text, /last 30 days · 4/)
  assert.match(text, /26 Nov {2}F12/)
  assert.equal(reduce(wide, key('w')).state.recent!.days, 7)
  const opened = reduce(reduce(s, key('down')).state, key('return')).state
  assert.equal(opened.tab, 'tickets')
  assert.equal(opened.filter.only, 'id:F15')
  assert.equal(opened.selected, 'F15')
  assert.equal(opened.expanded, 'F15')
  assert.deepEqual(buildModel(viewOf(opened)).rows.map(t => t.id), ['F15'])
  const clicked = point(s, { kind: 'recent', id: 'F11' }).state
  assert.equal(clicked.selected, 'F11')
  assert.equal(reduce(s, key('d')).state.recent, null)
  assert.equal(reduce(s, key('escape')).state.recent, null)
  assert.match(screen(reduce(s, key('d')).state, P).lines.join('\n'), /Open \+ closed/)
})

// --- F235: the archive's closed rows count; Priority (open) and Owner (open) are gone ---
const ARCHIVE_TEXT = [
  '# Archive',
  '- [x] F2 — archived close **Done 2026-12-01** [owner: @asha]',
  '- [x] F3 — archived old **Done 2026-09-15** [owner: @cara]',
  '- [-] B9 — archived cancel',
  '- [ ] F99 — a stray open row is not counted',
  '',
].join('\n')
const WITH_ARCHIVE = { ...DATED, archive: parseArchive(ARCHIVE_TEXT) }

test('F235 model: the archive counts in Status, the totals, the grid and Recently closed; archived-only counts are no links', () => {
  assert.deepEqual(parseArchive(ARCHIVE_TEXT).map(t => [t.id, t.archived, t.line]), [['F2', true, ''], ['F3', true, ''], ['B9', true, '']])
  const m = ticketInsights(WITH_ARCHIVE, TODAY)!
  assert.deepEqual(m.totals.map(r => [r.key, r.count, r.archived ?? 0]), [['open', 1, 0], ['deferred', 0, 0], ['closed', 9, 3], ['total', 10, 3]])
  const status = Object.fromEntries(m.sections[0]!.rows.map(r => [r.label, r.count]))
  assert.deepEqual([status.Done, status.Cancelled], [7, 2])   // F272: no Closed umbrella; totals.closed still 9
  assert.equal(m.grid.since, '2026-09-15')
  assert.deepEqual(m.grid.lines.map(l => [l.owner.label, l.closed.count, l.recent.count]),
    [['@asha', 4, 3], ['@ben', 1, 0], ['@cara', 1, 0], ['Unowned', 1, 1]])
  const links = insightLinks(m).map(r => r.key)
  assert.ok(links.includes('closed') && links.includes('cl:@asha/'), 'a count with board rows stays a link')
  assert.ok(!links.includes('cl:@cara/'), '@cara closed only in the archive - text, not a link')
  assert.deepEqual(recentlyClosed(WITH_ARCHIVE, TODAY, 7).map(t => [t.id, !!t.archived]), [['F10', false], ['F15', false], ['F2', true], ['F11', false]])
  // review: an ID on both the board and the archive counts once, from the board
  const twice = { ...DATED, archive: parseArchive('- [x] F10 — copied before the board lost it **Done 2026-12-03** [owner: @asha]\n') }
  assert.deepEqual(ticketInsights(twice, TODAY)!.totals.map(r => r.count), ticketInsights(DATED, TODAY)!.totals.map(r => r.count))
  assert.equal(ticketInsights(twice, TODAY)!.grid.lines[0]!.closed.count, 3)
})

test('F235 TUI: Status and App only; an archived count is drawn but not a link; an archived close says so on enter', () => {
  const s = { ...dated(120, 60), board: WITH_ARCHIVE }
  const sc = screen(reduce(s, key('i')).state, P)
  const text = sc.lines.join('\n')
  assert.doesNotMatch(text, /Priority \(open\)|Owner \(open\)/)
  assert.match(text, /Status {2,}App \(open\)/)
  assert.match(text, /Closed 9 · Total 10/)
  assert.match(text, /@cara .* │ +1 +·/)
  assert.ok(!insightHits(sc).includes('cl:@cara/'))
  const list = reduce(s, key('d')).state
  const shown = screen(list, P)
  assert.match(shown.lines.join('\n'), /1 Dec {3}F2 {3}archived close .* archived {2}@asha/)
  assert.ok(!shown.hits.some(h => h.action.kind === 'recent' && h.action.id === 'F2'), 'an archived row is no link')
  const enter = reduce(reduce(reduce(list, key('down')).state, key('down')).state, key('return')).state
  assert.equal(enter.tab, 'dashboard')
  assert.match(enter.toast ?? '', /F2 is archived/)
})

test('F235 engine: TICKETS-archive.md beside the board is read with the same guard; missing or too big counts none', async () => {
  const run = async (archive: { size: number; text: string } | null) => {
    const reads: string[] = []
    const host: Host = {
      win: false, skillsDir: null, repoRoot: '/r', inboxDir: null,
      async run() { return { code: 127, out: '', err: '', argv: [] } },
      async stat(p) { return p === '/r/TICKETS.md' ? { mtimeMs: 1, size: 10 } : p === '/r/TICKETS-archive.md' && archive ? { mtimeMs: 1, size: archive.size } : null },
      async read(p) { reads.push(p); return p === '/r/TICKETS.md' ? '- [ ] F1 — one\n' : archive!.text },
      async gitEmail() { return null },
    }
    const engine = makeEngine({ host, state: initial(80, 24, TODAY), email: null, once: true, onChange() {}, onQuit() {} })
    await engine.readAll()
    return { board: engine.state.board!, reads }
  }
  const ok = await run({ size: 100, text: ARCHIVE_TEXT })
  assert.deepEqual(ok.board.archive!.map(t => t.id), ['F2', 'F3', 'B9'])
  assert.equal(ticketInsights(ok.board, TODAY)!.totals[2]!.count, 3)
  const none = await run(null)
  assert.deepEqual(none.board.archive ?? [], [])
  const big = await run({ size: 5 * 1024 * 1024, text: ARCHIVE_TEXT })
  assert.deepEqual(big.board.archive ?? [], [])
  assert.ok(!big.reads.includes('/r/TICKETS-archive.md'), 'over 4 MiB is not read')
})

// F237: the Testers grid - a line per tester, Coded / Pass / Owner / Fail / Live, Total, then Closed and Last 7d
const TESTERS = {
  ...parseBoard([
    '# Tickets',
    '- [c] F1 — coded one [owner: @asha] [tester: @ben]',
    '- [c] F2 — coded, nobody to test it',
    '- [%] F3 — passed, then failed [tester: @ben] [verified: PASS 2026-11-30] [verified: FAIL 2026-12-01]',
    '- [%] F4 — failed, then passed [tester: @ben] [verified: FAIL 2026-11-29] [verified: PASS 2026-12-02]',
    '- [%] F5 — an owner check [tester: @cara] [verified: OWNER 2026-12-01]',
    '- [%] F6 — no verdict yet',
    '- [%] F7 — failed, nobody on it [verified: FAIL 2026-12-01]',
    '- [^] F8 — live, the live tester counts [tester: @ben] [live-tester: @dee]',
    '- [^] F9 — live, only a tester [tester: @cara]',
    '- [%] F10 — testing, a live tester is not its tester yet [live-tester: @dee]',
    '- [~] F11 — in progress with a tester [tester: @eve]',
    '- [x] F12 — closed today **Done 2026-12-03** [tester: @ben]',
    '- [x] F13 — closed after live testing **Done 2026-10-01** [tester: @cara] [live-tester: @dee]',
    '- [x] F14 — closed, never tested **Done 2026-12-02**',
    '- [x] F15 — closed, no date [tester: @ben]',
  ].join('\n') + '\n', 'T', 1, 1),
  archive: parseArchive('- [x] F20 — archived close **Done 2026-12-01** [tester: @fay]\n'),
}
const tested = (cols: number, rows: number, extra: Partial<State> = {}): State =>
  ({ ...onBoard(initial(cols, rows, TODAY), TESTERS, [], null), tab: 'dashboard', testerView: 'total', ...extra })

test('F237 model: Testers counts by the latest verdict, live tester first, Unassigned always, the archive in Closed', () => {
  const g = ticketInsights(TESTERS, TODAY)!.testers
  assert.equal(g.title, 'Testers')
  assert.deepEqual(g.pris, ['assigned', 'coded', 'pass', 'owner', 'fail', 'bench', 'live', 'benchpass', 'benchfail', 'livepass', 'livefail'])
  // F241: @eve has only an in-progress ticket - Assigned 1, the rest zero; F13's close goes to its live tester @dee
  // F243: F13 is @dee's live pass, F10 its live fail
  assert.deepEqual(g.lines.map(l => [l.owner.label, ...l.cells.map(c => c.count), l.total.count, l.closed.count, l.recent.count]), [
    ['@ben', 3, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 3, 1, 1],
    ['@cara', 2, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0],
    ['@dee', 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1, 0],
    ['@eve', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ['@fay', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1],
    ['Unassigned', 4, 1, 0, 2, 1, 0, 0, 0, 0, 0, 0, 4, 0, 0],   // a ticket with no tester was not closed through testing
  ])
  assert.deepEqual([...g.sums.cells.map(c => c.count), g.sums.total.count, g.sums.closed.count, g.sums.recent.count], [11, 2, 1, 3, 2, 0, 2, 0, 0, 1, 1, 10, 3, 2])
  assert.ok(g.sums.cells.every(c => c.strong) && g.sums.total.strong, 'the Total line is bold')
  assert.equal(g.lines[0]!.owner.color, hueOf('@ben'), 'a tester keeps its name hue')
  assert.equal(g.lines.at(-1)!.owner.color, undefined, 'Unassigned has none')
  assert.deepEqual(g.lines[0]!.cells.map(c => c.color), [HEX.blue, HEX.yellow, HEX.green, HEX.violet, HEX.red, HEX.teal, HEX.cyan, HEX.green, HEX.red, HEX.green, HEX.red])
  assert.equal(sinceNote(g), 'verified since 1 Oct 2026', 'the Open + closed date')
  assert.equal(g.since, ticketInsights(TESTERS, TODAY)!.grid.since)
  assert.equal(failNote(g), '2 failed still in Testing')
  // every link counts what its Tickets filter shows; @fay's close is archived only - text, not a link
  const links = insightLinks(ticketInsights(TESTERS, TODAY)!).filter(r => /^(ts|tcl):/.test(r.key))
  assert.deepEqual(links.map(r => r.key), ['ts:@ben/assigned', 'ts:@ben/coded', 'ts:@ben/pass', 'ts:@ben/fail', 'ts:@ben/', 'tcl:@ben/', 'tcl:@ben/2026-11-27..2026-12-03',
    'ts:@cara/assigned', 'ts:@cara/owner', 'ts:@cara/live', 'ts:@cara/', 'ts:@dee/assigned', 'ts:@dee/live', 'ts:@dee/livepass', 'ts:@dee/livefail', 'ts:@dee/', 'tcl:@dee/', 'ts:@eve/assigned',
    'ts:/assigned', 'ts:/coded', 'ts:/owner', 'ts:/fail', 'ts:/'])
  for (const r of links) assert.equal(visible(TESTERS, insightFilter(r.key), null).length, r.count, r.key)
  assert.deepEqual(visible(TESTERS, insightFilter('ts:@ben/fail'), null).map(t => t.id), ['F3'])
  assert.deepEqual(visible(TESTERS, insightFilter('ts:/owner'), null).map(t => t.id), ['F6', 'F10'])
  assert.equal(insightFilter('tcl:@ben/').showDone, true)
  assert.equal(insightFilter('ts:@ben/').showDone, false)
  assert.equal(insightLabel('ts:@ben/fail'), '@ben failed')
  assert.equal(insightLabel('ts:/'), 'Unassigned in testing')
  assert.equal(insightLabel('tcl:@ben/2026-11-27..2026-12-03'), '@ben tested, closed since 27 Nov')
  assert.equal(visible(TESTERS, insightFilter('ts:@ben'), null).length, 0, 'a ts key with no slash matches nothing')
  // a board with no tester: Unassigned (and Total) only, no fail note
  const plain = ticketInsights(parseBoard('- [c] F1 — a\n', 'T', 1, 1), TODAY)!.testers
  assert.deepEqual(plain.lines.map(l => l.owner.label), ['Unassigned'])
  assert.equal(failNote(plain), '')
})

test('F237 TUI: the Testers grid draws below Open + closed, links its cells, and degrades on a narrow board', () => {
  const sc = screen(reduce(tested(120, 80), key('i')).state, P)
  const text = sc.lines.join('\n')
  assert.match(text, /^Open \+ closed {2}closed since 1 Oct 2026$/m)
  assert.match(text, /d recently closed\n\nView - Total {2}t: toggle view\nTesters {2}verified since 1 Oct 2026\n/, 'directly below Open + closed')
  assert.match(text, /^ +Assigned {2}Coded {2}Pass {2}Owner {2}Fail {2}Bnc {2}Live {2}BnP {2}BnF {2}Live pass {2}Live fail {2}Total │ Closed {2}Last 7d$/m)
  assert.match(text, /^@ben +3 +1 +1 +· +1 +· +· +· +· +· +· +3 │ +1 +1$/m)
  assert.match(text, /^@eve +1( +·){11} │ +· +·$/m)   // F241: an open ticket held, none in testing
  assert.match(text, /^@fay( +·){12} │ +1 +1$/m)
  assert.match(text, /^Unassigned +4 +1 +· +2 +1 +· +· +· +· +· +· +4 │ +· +·$/m)
  assert.match(text, /^Total +11 +2 +1 +3 +2 +· +2 +· +· +1 +1 +10 │ +3 +2$/m)
  assert.match(text, /^2 failed still in Testing\nassign testers from Tickets \(a, tester\)$/m)
  const hits = insightHits(sc)
  assert.ok(hits.includes('ts:@ben/fail') && hits.includes('tcl:@ben/') && hits.includes('ts:/'))
  assert.ok(!hits.includes('tcl:@fay/'), 'an archived-only count is no link')
  const open = point(tested(120, 80), { kind: 'insight', key: 'ts:@ben/fail' }).state
  assert.equal(open.tab, 'tickets')
  assert.deepEqual(buildModel(viewOf(open)).rows.map(t => t.id), ['F3'])
  for (const [cols, rows] of [[40, 18], [60, 24], [80, 30], [100, 40], [120, 80]] as const) {
    const s = reduce(tested(cols, rows), key('i')).state, frame = screen(s, P)
    assert.equal(frame.lines.length, rows, `${cols}x${rows} fills the rows given, no more`)
    frame.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols}x${rows}: "${l}"`))
    const lay = insightGridLayout(ticketInsights(TESTERS, TODAY)!.testers, cols)
    if (cols < 60) { assert.equal(lay, null, `${cols}: twelve tester columns need more width`); continue }
    assert.equal(lay!.cols.some(c => c.pri === 'closed'), cols >= 120, `${cols}: the closed columns drop first`)
    assert.equal(lay.cols.filter(c => !['sep', 'closed', 'recent'].includes(c.pri)).length, 12, `${cols}: every open column stays`)   // F243 live columns, F262 bench columns
    // the cursor walks to the last Testers cell and it is drawn
    let w = s
    for (let i = 0; i < 80; i++) w = reduce(w, key('down')).state
    assert.equal(w.insightSel, 'ts:/')
    assert.ok(insightHits(screen(w, P)).includes('ts:/'), `${cols}x${rows}: the last cell is in view`)
  }
})

// F241: Assigned, first on the Testers grid - every open ticket (isOpen) whose tester (testerOf) is the line's, whatever
// its box; Unassigned's is the open tickets with no tester. Its cell ts:<tester>/assigned opens exactly those on Tickets.
test('F241 model: Assigned counts every open ticket a tester holds, Unassigned the open ones with none; its link agrees', () => {
  const b = parseBoard([
    '- [ ] F1 — open, nobody [priority: P2]',
    '- [ ] F2 — pending with a tester [tester: @ben] [priority: P1]',
    '- [~] F3 — in progress [tester: @ben] [priority: P2]',
    '- [c] F4 — coded [tester: @ben] [priority: P3]',
    '- [%] F5 — passed [tester: @ben] [verified: PASS 2026-12-01]',
    '- [^] F6 — live, its live tester holds it [tester: @cara] [live-tester: @ben]',
    '- [x] F7 — closed with a tester **Done 2026-12-02** [tester: @ben]',
    '- [>] F8 — deferred is not open [tester: @ben]',
    '- [c] F9 — coded, nobody',
    '- [!] F10 — blocked [tester: @cara]',
  ].join('\n') + '\n', 'T', 1, 1)
  const g = ticketInsights(b, TODAY)!.testers
  assert.equal(g.pris[0], 'assigned')
  assert.deepEqual(g.lines.map(l => [l.owner.label, ...l.cells.map(c => c.count), l.total.count]), [
    ['@ben', 5, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 3],
    ['@cara', 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],   // held but none in testing - a line of its own still
    ['Unassigned', 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  ])
  for (const l of g.lines) assert.ok(l.cells[0]!.count >= l.cells.slice(1, 7).reduce((n, c) => n + c.count, 0), l.owner.label + ': Assigned holds the rest')
  assert.equal(g.sums.cells[0]!.count, 8, 'the Total line sums Assigned')
  const ids = (key: string) => visible(b, insightFilter(key), null).map(t => t.id)
  assert.deepEqual(ids('ts:@ben/assigned'), ['F2', 'F3', 'F4', 'F5', 'F6'])
  assert.deepEqual(ids('ts:@cara/assigned'), ['F10'])
  assert.deepEqual(ids('ts:/assigned'), ['F1', 'F9'])
  assert.deepEqual(ids('ts:@ben/assigned/p12'), ['F2', 'F3'])   // F243: P1+P2 is a view now
  assert.deepEqual(ids('ts:/assigned/p12'), ['F1'])
  assert.equal(insightLabel('ts:@ben/assigned/p12'), '@ben assigned, P1+P2')
  const links = insightLinks(ticketInsights(b, TODAY)!).filter(r => r.key.endsWith('/assigned'))
  assert.deepEqual(links.map(r => [r.key, r.count]), [['ts:@ben/assigned', 5], ['ts:@cara/assigned', 1], ['ts:/assigned', 2]])
  for (const r of links) assert.equal(ids(r.key).length, r.count, r.key)
  assert.equal(insightFilter('ts:@ben/assigned').showDone, false)
  assert.equal(insightLabel('ts:@ben/assigned'), '@ben assigned')
  // the heading, then its short form on a narrow board
  assert.equal(insightGridLayout(g, 120)!.cols[0]!.head, 'Assigned')
  assert.equal(insightGridLayout(g, 40), null, 'twelve tester columns do not fit in 40')
  assert.equal(insightGridLayout(g, 60)!.cols[0]!.head, 'Asg')
})

// F243: the Testers views and the two live columns
const B243 = parseBoard([
  '- [ ] F1 — pending, logged in the window. Owner 2026-12-01: go [tester: @ben] [priority: P1]',
  '- [~] F2 — in progress, no date [tester: @ben] [priority: P3]',
  '- [c] F3 — coded, an old date. Owner 2026-09-01: go [tester: @ben] [priority: P2]',
  '- [%] F4 — passed in the window [tester: @ben] [priority: P4] [verified: PASS 2026-11-20]',
  '- [^] F5 — live [tester: @ben] [live-tester: @dee] [priority: P1] [verified: PASS 2026-11-30]',
  '- [x] F6 — live pass **Done 2026-12-02** [live-tester: @dee] [priority: P2]',
  '- [x] F7 — live pass, long ago **Done 2026-08-01** [live-tester: @dee] [priority: P3]',
  '- [x] F8 — closed with no live test, the tag left by hand **Done 2026-12-02** [live-tester: @dee] [priority: P1] (no live test: not possible)',
  '- [~] F9 — live fail [tester: @ben] [live-tester: @dee] [priority: P1] [verified: PASS 2026-11-10]',
  '- [%] F10 — live fail, fixed and back in testing [live-tester: @dee] [priority: P3] [verified: PASS 2026-10-01]',
  '- [-] F11 — cancelled after a live fail **Cancelled 2026-12-01** [live-tester: @dee] [priority: P1]',
  '- [x] F12 — closed by its tester **Done 2026-11-28** [tester: @ben] [priority: P2]',
].join('\n') + '\n', 'T', 1, 1)
const W30 = '2026-11-04..2026-12-03'
// [label, Assigned, Coded, Pass, Owner, Fail, Live, Live pass, Live fail, Total, Closed, Last 7d] - lines, then the Total line
const rows243 = (view: TesterView) => {
  const g = ticketInsights(B243, TODAY, view)!.testers
  return [...g.lines, g.sums].map(l => [l.owner.label, ...l.cells.map(c => c.count), l.total.count, l.closed.count, l.recent.count])
}

test('F243 model: Live pass and Live fail by the live tester; every cell follows the view and its link agrees', () => {
  assert.deepEqual(ticketInsights(B243, TODAY)!.testers.pris, ['assigned', 'coded', 'pass', 'owner', 'fail', 'bench', 'live', 'benchpass', 'benchfail', 'livepass', 'livefail'])
  assert.deepEqual(rows243('total'), [
    ['@ben', 5, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1, 1],
    ['@dee', 1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 2, 1, 4, 3],
    ['Unassigned', 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0],
    ['Total', 7, 1, 2, 0, 0, 0, 1, 0, 0, 2, 2, 4, 5, 4],
  ])
  assert.deepEqual(rows243('p12'), [
    ['@ben', 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    ['@dee', 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 3, 3],
    ['Unassigned', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ['Total', 4, 1, 0, 0, 0, 0, 1, 0, 0, 1, 1, 2, 4, 4],
  ])
  assert.deepEqual(rows243('30d'), [
    ['@ben', 3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    ['@dee', 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1, 3, 3],
    ['Unassigned', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ['Total', 4, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 2, 4, 4],
  ])
  assert.deepEqual(ticketInsights(B243, TODAY)!.testers.lines[0]!.cells.map(c => c.color),
    [HEX.blue, HEX.yellow, HEX.green, HEX.violet, HEX.red, HEX.teal, HEX.cyan, HEX.green, HEX.red, HEX.green, HEX.red])
  const ids = (key: string) => visible(B243, insightFilter(key), null).map(t => t.id)
  // the two live columns: by the live tester; a (no live test: ..) close and a cancel are neither
  assert.deepEqual(ids('ts:@dee/livepass'), ['F6', 'F7'])
  assert.deepEqual(ids('ts:@dee/livefail'), ['F9', 'F10'])
  assert.deepEqual(ids('ts:/livefail'), [], 'Unassigned has no live column')
  assert.equal(insightFilter('ts:@dee/livepass/p12').showDone, true, 'a live pass is a closed ticket')
  assert.equal(insightFilter('ts:@ben/benchpass').showDone, true, 'a bench pass is a closed ticket')
  assert.equal(insightFilter('ts:@dee/livefail/p12').showDone, false)
  // the view sits in the key
  assert.deepEqual(ids('ts:@ben/assigned/p12'), ['F1', 'F3', 'F9'])
  assert.deepEqual(ids('ts:@ben/assigned/' + W30), ['F1', 'F4', 'F9'])
  assert.deepEqual(ids('ts:@dee/livepass/p12'), ['F6'])
  assert.deepEqual(ids('ts:@dee/livepass/' + W30), ['F6'])
  assert.deepEqual(ids('ts:@dee/livefail/' + W30), ['F9'])
  assert.deepEqual(ids('ts:@ben//p12'), ['F3'])
  assert.deepEqual(ids('tcl:@dee//p12'), ['F6', 'F8', 'F11'])
  assert.deepEqual(ids('tcl:@dee/' + W30), ['F6', 'F8', 'F11'])
  assert.deepEqual(ids('ts:@ben/assigned/nonsense'), [], 'an unknown view matches nothing')
  assert.deepEqual(ids('ts:@ben/p12'), [], 'F242\'s column key is gone')
  // every link of every view counts exactly what its Tickets filter shows
  for (const view of Object.keys(TESTER_VIEW) as TesterView[]) {
    const links = insightLinks(ticketInsights(B243, TODAY, view)!).filter(r => /^(ts|tcl):/.test(r.key))
    assert.ok(links.length > 0, view)
    for (const r of links) assert.equal(ids(r.key).length, r.count, `${view}: ${r.key}`)
  }
  assert.deepEqual(insightLinks(ticketInsights(B243, TODAY, 'p12')!).filter(r => r.key.startsWith('ts:@dee/') || r.key.startsWith('tcl:@dee/')).map(r => r.key),
    ['ts:@dee/assigned/p12', 'ts:@dee/live/p12', 'ts:@dee/livepass/p12', 'ts:@dee/livefail/p12', 'ts:@dee//p12', 'tcl:@dee//p12', 'tcl:@dee/2026-11-27..2026-12-03/p12'])
  assert.deepEqual(insightLinks(ticketInsights(B243, TODAY, '30d')!).filter(r => r.key.startsWith('ts:@ben/') || r.key.startsWith('tcl:@ben/')).map(r => r.key),
    [`ts:@ben/assigned/${W30}`, `ts:@ben/pass/${W30}`, `ts:@ben//${W30}`, `tcl:@ben/${W30}`, 'tcl:@ben/2026-11-27..2026-12-03'])
  // labels and the cycle
  assert.equal(insightLabel('ts:@dee/livepass'), '@dee live passed')
  assert.equal(insightLabel('ts:@dee/livefail/p12'), '@dee live failed, P1+P2')
  assert.equal(insightLabel('ts:@ben/assigned/' + W30), '@ben assigned, since 4 Nov')
  assert.equal(insightLabel('ts://p12'), 'Unassigned in testing, P1+P2')
  assert.equal(insightLabel('tcl:@ben/2026-11-27..2026-12-03/p12'), '@ben tested, closed since 27 Nov, P1+P2')
  assert.deepEqual(Object.entries(TESTER_VIEW), [['p12', 'P1+P2'], ['total', 'Total'], ['30d', 'Last 30 days']])
  assert.deepEqual([nextTesterView('p12'), nextTesterView('total'), nextTesterView('30d')], ['total', '30d', 'p12'])
  // nine columns in 40: 3-letter heads, Tot 3 wide, the label 4
  const g = ticketInsights(B243, TODAY, 'p12')!.testers
  assert.equal(insightGridLayout(g, 40), null, 'twelve tester columns do not fit in 40')
  assert.equal(insightGridLayout(g, 51), null)
  assert.deepEqual(insightGridLayout(g, 60)!.cols.map(c => c.head), ['Asg', 'Cod', 'Pas', 'Own', 'Fai', 'Bnc', 'Liv', 'BnP', 'BnF', 'LvP', 'LvF', 'Tot'])
  assert.deepEqual(insightGridLayout(g, 120)!.cols.map(c => c.head), ['Assigned', 'Coded', 'Pass', 'Owner', 'Fail', 'Bnc', 'Live', 'BnP', 'BnF', 'Live pass', 'Live fail', 'Total', '│', 'Closed', 'Last 7d'])
  assert.equal(insightGridLayout(g, 98)!.cols.at(-1)!.head, 'Total')
})

const s243 = (cols: number, rows: number, extra: Partial<State> = {}): State =>
  reduce({ ...onBoard(initial(cols, rows, TODAY), B243, [], null), tab: 'dashboard', ...extra }, key('i')).state
const VIEW_KEYS: Record<TesterView, string[]> = {
  p12: ['ts:@ben/assigned/p12', 'ts:@dee/livepass/p12', 'ts:@dee/livefail/p12', 'ts:@ben//p12'],
  total: ['ts:@ben/assigned', 'ts:@dee/livepass', 'ts:@dee/livefail', 'ts:@ben/'],
  '30d': [`ts:@ben/assigned/${W30}`, `ts:@dee/livepass/${W30}`, `ts:@dee/livefail/${W30}`, `ts:@ben//${W30}`],
}

test('F243 TUI: t cycles the Testers view from P1+P2; the label, the counts and the links follow it', () => {
  let s = s243(120, 80)
  assert.equal(s.testerView, undefined)
  assert.equal(testerViewOf(s), 'p12', 'P1+P2 is the view a fresh board opens on')
  const text = (x: State) => screen(x, P).lines.join('\n')
  assert.match(text(s), /^View - P1\+P2 {2}t: toggle view\nTesters {2}verified since 1 Aug 2026$/m)
  assert.match(text(s), /^ +Assigned {2}Coded {2}Pass {2}Owner {2}Fail {2}Bnc {2}Live {2}BnP {2}BnF {2}Live pass {2}Live fail {2}Total │ Closed {2}Last 7d$/m)
  assert.doesNotMatch(text(s), /P1\+P2 {2}Assigned/, 'the P1+P2 column is gone')
  assert.match(text(s), /^@ben +3 +1( +·){9} +1 │ +1 +1$/m)
  assert.match(text(s), /^@dee +1( +·){5} +1( +·){2} +1 +1 +1 │ +3 +3$/m)
  assert.match(text(s), /^Unassigned( +·){12} │ +· +·$/m)
  assert.match(text(s), /^Total +4 +1( +·){4} +1( +·){2} +1 +1 +2 │ +4 +4$/m)
  // the label is a button for the same key
  const hit = screen(s, P).hits.find(h => h.action.kind === 'key' && h.action.key.name === 't')
  assert.ok(hit, 'the view label is clickable')
  assert.equal(point(s, hit!.action).state.testerView, 'total')
  s = reduce(s, key('t')).state
  assert.equal(s.testerView, 'total')
  assert.match(text(s), /^View - Total {2}t: toggle view\nTesters {2}verified since 1 Aug 2026$/m)
  assert.match(text(s), /^@ben +5 +1 +1( +·){8} +2 │ +1 +1$/m)
  assert.match(text(s), /^@dee +1( +·){5} +1( +·){2} +2 +2 +1 │ +4 +3$/m)
  assert.match(text(s), /^Unassigned +1 +· +1( +·){8} +1 │ +· +·$/m)
  assert.match(text(s), /^Total +7 +1 +2( +·){3} +1( +·){2} +2 +2 +4 │ +5 +4$/m)
  s = reduce(s, key('t')).state
  assert.equal(s.testerView, '30d')
  assert.match(text(s), /^View - Last 30 days {2}t: toggle view\nTesters {2}verified since 1 Aug 2026$/m)
  assert.match(text(s), /^@ben +3 +· +1( +·){8} +1 │ +1 +1$/m)
  assert.match(text(s), /^@dee +1( +·){5} +1( +·){2} +1 +1 +1 │ +3 +3$/m)
  assert.match(text(s), /^Total +4 +· +1( +·){3} +1( +·){2} +1 +1 +2 │ +4 +4$/m)
  assert.equal(reduce(s, key('t')).state.testerView, 'p12', 'and round again')
  // a cell opens Tickets cut to the tickets it counted, the view included
  const open = point(s243(120, 80), { kind: 'insight', key: 'ts:@dee/livefail/p12' }).state
  assert.equal(open.tab, 'tickets')
  assert.deepEqual(buildModel(viewOf(open)).rows.map(t => t.id), ['F9'])
  const pass = point(s243(120, 80, { testerView: 'total' }), { kind: 'insight', key: 'ts:@dee/livepass' }).state
  assert.deepEqual(buildModel(viewOf(pass)).rows.map(t => t.id), ['F6', 'F7'], 'a live pass opens with closed tickets shown')
  // t is the Dashboard's only: Tickets keeps it for the team view, and the Recently closed list ignores it
  const tickets = reduce({ ...s243(120, 80), tab: 'tickets', dashInsights: false }, key('t')).state
  assert.equal(tickets.testerView, undefined)
  assert.equal(tickets.showTeam, true)
  const list = reduce({ ...s243(120, 80), dashInsights: false }, key('d')).state
  assert.equal(reduce(list, key('t')).state.testerView, undefined)
})

test('F243 TUI: every view fits every width - nine columns at 40, the cursor on drawn cells, ASCII in the fallback', () => {
  for (const view of Object.keys(TESTER_VIEW) as TesterView[]) {
    for (const cols of [40, 60, 80, 100, 120]) {
      const s = s243(cols, 80, { testerView: view }), sc = screen(s, P), text = sc.lines.join('\n')
      assert.equal(sc.lines.length, 80, `${view} ${cols}: fills its rows`)
      sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow at ${cols} cols, ${view}: "${l}"`))
      assert.match(text, new RegExp(`^View - ${TESTER_VIEW[view].replace('+', '\\+')}( {2}t: toggle view)?\nTesters( {2}verified since 1 Aug 2026)?$`, 'm'), `${view} ${cols}: the view line names the view, the title under it`)
      if (cols < 60) {
        assert.match(text, /needs a wider terminal/, `${view} ${cols}: twelve tester columns need a wider terminal`)
        continue
      }
      assert.doesNotMatch(text, /needs a wider terminal/, `${view} ${cols}: the grid is drawn`)
      const head = cols >= 120 ? /^ +Assigned {2}Coded {2}Pass {2}Owner {2}Fail {2}Bnc {2}Live {2}BnP {2}BnF {2}Live pass {2}Live fail {2}Total │ Closed {2}Last 7d$/m
        : cols >= 100 ? /^ +Assigned {2}Coded {2}Pass {2}Owner {2}Fail {2}Bnc {2}Live {2}BnP {2}BnF {2}Live pass {2}Live fail {2}Total$/m
        : /^ +Asg +Cod +Pas +Own +Fai +Bnc +Liv +BnP +BnF +LvP +LvF +Tot$/m
      assert.match(text, head, `${view} ${cols}: the heads`)
      const hits = insightHits(sc)
      for (const k of VIEW_KEYS[view]) assert.ok(hits.includes(k), `${view} ${cols}: ${k} is a link`)
      const mine = hits.filter(k => /^(ts|tcl):/.test(k))
      if (view === 'p12') assert.ok(mine.every(k => k.endsWith('/p12')), `${cols}: only P1+P2 keys`)
      if (view === 'total') assert.ok(mine.every(k => !k.endsWith('/p12') && !k.includes(W30)), `${cols}: only Total keys`)
      // the cursor walks the drawn keys only, to the last Testers cell
      let w = s
      for (let i = 0; i < 80; i++) w = reduce(w, key('down')).state
      assert.ok(insightHits(screen(w, P)).includes(w.insightSel!), `${view} ${cols}: the cursor's cell is drawn`)
      // the last line with a link: Unassigned in Total (F10), else @dee (Unassigned is all zero)
      assert.match(w.insightSel!, view === 'total' ? /^ts:\/$/ : /^(ts|tcl):@dee\//, `${view} ${cols}: where the walk ends`)
      // the ASCII fallback leaks nothing above 127
      const bad = [...screen(s, { ...P, ascii: true }).lines.join('\n')].filter(ch => ch.codePointAt(0)! > 127)
      assert.deepEqual(bad.slice(0, 5), [], `${view} ${cols}: ascii fallback`)
    }
  }
  // below the floor the grid says so and the title still names the view
  const tiny = screen(s243(39, 80), P).lines.join('\n')
  assert.match(tiny, /^View - P1\+P2 {2}t: toggle view\nTesters( {2}verified since 1 Aug 2026)?\nneeds a wider terminal$/m)
})

// F280: a Tickets tab state on a given board, built the way dash() is
const tickets = (text: string, cols: number, rows: number): State =>
  ({ ...onBoard(initial(cols, rows, 0), parseBoard(text, 'T', 1, 1), [], null), tab: 'tickets' })

test('F280 TUI: the notice line under the filter row; a count filters and toggles off', () => {
  const s = tickets(TAGS_BOARD, 80, 30)
  const sc = screen(s, P)
  assert.ok(sc.lines.some(l => l.trimEnd() === '2 no app · 3 no owner · 3 no tester · 1 no priority'), sc.lines.join('\n'))
  const hit = sc.hits.find(h => h.action.kind === 'insight' && h.action.key === 'missing:owner')
  assert.ok(hit, 'each count is a target')
  const on = point(s, hit!.action).state
  assert.equal(on.tab, 'tickets'); assert.equal(on.filter.only, 'missing:owner')
  assert.deepEqual(buildModel(viewOf(on)).rows.map(t => t.id).sort(), ['F2', 'F3', 'F6'])
  assert.equal(point(on, hit!.action).state.filter.only, null)
  const narrow = screen(tickets(TAGS_BOARD, 40, 30), P).lines
  assert.ok(narrow.some(l => l.trimEnd() === 'no: 2 app · 3 own · 3 test · 1 prio'), narrow.join('\n'))
  assert.ok(narrow.every(l => cells(l) <= 40))
  const none = screen(tickets('# T\n\n## F\n\n- [ ] F1 — x [app: a] [priority: P1] [owner: @a] [tester: @a]\n', 80, 30), P).lines
  assert.ok(!none.some(l => / no (app|owner|tester|priority)/.test(l)))
})
