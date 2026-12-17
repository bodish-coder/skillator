import { test, expect } from 'claude-code/testing'
import { buildModel, lineKey, offsetFor, toggleGroup, packRows, chromeRows, windowOf, headText, rowText, rowPerson, chipsShown, UNI, ASCII, personalGroups, groupKey, closeChoices, closeLabel, closeArgs, benchTesters, liveTesters, STATE_WORD, canApply, applyOf } from '../hooks/lib/ticketsmodel'
import { missingTags, missingNotice, noticeWidth } from '../hooks/lib/ticketsmodel'
import type { View } from '../hooks/lib/ticketsmodel'
import type { Box } from '../types'
import { bandLines, countsOf, statusText, NARROW_COLUMNS } from '../hooks/lib/bandlines'
import { argvFor } from '../hooks/lib/calls'
import { parseTeam } from '../hooks/lib/team'
import { healthLines } from '../hooks/lib/healthlines'
import { runLines, waves } from '../hooks/lib/runlines'
import { assignRefusal, insightMatch, isOpen, parseBoard } from '../hooks/lib/board'
import { ticketsOf } from '../hooks/lib/team'
import { BOARD, TAGS_BOARD } from './fixtures'

const board = parseBoard(BOARD, 'T', 0, 0)
const ALL: Box[] = ['~', '%', '!', '?', ' ', '>', 'x', '-']
const view = (over: Partial<View> = {}): View => ({ board, team: [], me: null, filter: { app: null, who: null, mine: false, showDone: false },
  filterOpen: false, selected: null, expanded: null, open: [], cols: 80, ascii: false, rows: null, ...over })

test('F111 packRows: whole items and gaps', () => {
  expect(packRows([7, 9, 6, 10, 8, 5], 40, 1)).toBe(2)
  expect(packRows([7, 9, 6, 10, 8, 5], 120, 1)).toBe(1)
  expect(packRows([7, 9, 6, 10, 8, 5], 20, 1)).toBe(3)
  expect(packRows([50], 40, 1)).toBe(1)
  expect(packRows([], 40, 1)).toBe(0)
})
test('F111 windowOf: list yields rows and keeps selection visible', () => {
  const board = parseBoard(Array.from({ length: 30 }, (_, i) => `- [ ] F${i + 1} — t${i + 1}`).join('\n'), '/r/T', 1, 1)
  const v = view({ board, selected: 'F1', open: [' '], rows: 14 })
  const m = buildModel(v)
  expect(windowOf(m, null)).toEqual({ start: 0, end: 31, above: 0, below: 0 })
  expect(windowOf(m, 6)).toEqual({ start: 0, end: 5, above: 0, below: 26 })
  const w = windowOf(buildModel({ ...v, selected: 'F20' }), 6)
  expect(w.start).toBeGreaterThan(0)
  expect(w.end - w.start).toBe(4)
  expect(w.above + w.below + 4).toBe(31)
  expect(w.start <= 20 && 20 < w.end).toBe(true)
  expect(windowOf(buildModel({ ...v, selected: 'F30' }), 6)).toEqual({ start: 26, end: 31, above: 26, below: 0 })
})
test('F111 headText and rowText: Rails, Mono and owner threshold', () => {
  const g = { box: '~' as const, title: 'IN PROGRESS', tickets: [], open: true }
  expect(headText(g, UNI, false)).toBe('IN PROGRESS  0')
  expect(headText({ ...g, open: false, title: 'PENDING' }, UNI, false)).toBe('PENDING  0  ▸')
  expect(headText(g, ASCII, true)).toBe('IN PROGRESS (0)')
  expect(headText({ ...g, open: false, title: 'PENDING' }, ASCII, true)).toBe('PENDING (0) +')
  const t = parseBoard('- [~] F101 — Marathon on hosts with no Workflow tool [owner: @sher]', '/r/T', 1, 1).tickets[0]!
  expect(rowText(t, 40, UNI, false, false)).toEqual({ text: ' F101  Marathon on hosts with no Work…', owner: null, runText: null })
  expect(rowText(t, 44, UNI, false, false).owner).toBe('@sher')   // F286: the person from 44 columns
  expect(rowText(t, 60, UNI, false, false).owner).toBe('@sher')
  expect(rowText(t, 60, UNI, false, false).text.length).toBe(58)
  expect(rowText(t, 40, ASCII, true, false).text).toMatch(/^  wip  F101 /)
  expect([...rowText(t, 40, ASCII, true, false).text].every(c => c.charCodeAt(0) < 128)).toBe(true)
})
test('F111 chromeRows at 40 and 120 columns', () => {
  const v = view({ board: null, cols: 40, rows: 14 })
  const m = buildModel(v)
  expect(chromeRows(v, m, UNI).tabs).toBe(3)   // F277: Peers, appended last, wraps whole to a third bar row at 40 (B14)
  expect(chromeRows(v, m, UNI).keys).toBe(3)
  expect(chromeRows({ ...v, cols: 120 }, m, UNI).total).toBe(6)
})

test('F111 weighted raw lines fit the window; chips never start without their row', () => {
  const board = parseBoard(Array.from({ length: 12 }, (_, i) => `- [ ] F${i + 1} — ${'long title '.repeat(6)} [owner: @sher]`).join('\n'), '/r/T', 1, 1)
  for (const selected of ['F1', 'F3', 'F8', 'F12']) {
    const m = buildModel(view({ board, selected, expanded: 'F3', open: [' '], cols: 40 }))
    const list = m.lines.slice(4, -3).flatMap(l => Array.from({ length: l.rows }, () => ({ key: l.key, rows: 1 })))   // F280: notice row
    const w = windowOf(m, 6)
    const drawn = list.slice(w.start, w.end)
    expect(drawn.some(l => l.key === 'row:' + selected)).toBe(true)
    expect(drawn[0]!.key).toMatch(/^(row|head):/)
    expect(drawn.reduce((n, l) => n + l.rows, 0) + (w.above ? 1 : 0) + (w.below ? 1 : 0)).toBeLessThanOrEqual(6)
    expect(w.above + w.below + drawn.reduce((n, l) => n + l.rows, 0)).toBe(list.reduce((n, l) => n + l.rows, 0))
  }
})

test('A161: physical-row windows include every slice of oversized raw text', () => {
  const board = parseBoard('- [ ] F1 — ' + 'long detail '.repeat(50), '/r/T', 1, 1)
  const m = buildModel(view({ board, selected: 'F1', expanded: 'F1', open: [' '], cols: 40, rows: 14 }))
  const list = m.lines.slice(4, -3).flatMap(l => Array.from({ length: l.rows }, () => l.key))   // F280: notice row
  expect(list.filter(k => k === 'raw:F1').length).toBeGreaterThan(6)
  const seen = new Set<number>()
  for (let offset = 0; offset < list.length; offset++) {
    const w = windowOf(m, 6, offset)
    expect(w.end - w.start + Number(w.above > 0) + Number(w.below > 0)).toBeLessThanOrEqual(6)
    for (let row = w.start; row < w.end; row++) seen.add(row)
  }
  expect(seen.size).toBe(list.length)
  expect(windowOf(m, null).end).toBe(list.length)
})
// B36: the model counts a personal row's raw line for its own key and for the bare id
// (the ops TUI expands by bare id); the pane draws by the same rule.
test('B36 personal row raw line for its own key and for the bare id', () => {
  const board = parseBoard('- [~] F3 — cart drawer [owner: @vidul]', '/r/T', 1, 1)
  const keys = (expanded: string) => buildModel(view({ board, me: '@vidul', expanded, open: ['~', 'unfold:assigned'] })).lines.map(l => l.key)
  expect(keys('F3')).toContain('raw:F3')
  expect(keys('F3')).toContain('raw:assigned:F3')
  expect(keys('assigned:F3')).toContain('raw:assigned:F3')
  expect(keys('assigned:F3')).not.toContain('raw:F3')
})
test('F111 unread count participates in tab wrapping', () => {
  const v = view({ cols: 60, ascii: true, unread: 3 })
  expect(chromeRows(v, buildModel(v), ASCII).tabs).toBe(3)   // F306b: a 13th tab (Orchestrator) wraps to a third row at 60 cols ASCII
})
test('tickets model lives in lib', () => {
  const m = buildModel(view({ open: ALL }))
  expect(m.rows.map(t => t.id)).toEqual(['B2', 'B3', 'F3', 'B2b', 'F1', 'F2', 'A1', 'A2'])
  expect(offsetFor(m, 'A2', 0, 5)).not.toBeNull()
})

// F61: every group a header with its count; every group starts collapsed; only the rows of
// open groups are drawn; the cursor walks headers and the rows of open groups.
test('F61: groups start collapsed - headers only, every count kept, the first header selected', () => {
  const m = buildModel(view())
  expect(m.groups.map(g => [g.box, g.tickets.length, g.open])).toEqual([['~', 1, false], ['!', 1, false], ['?', 1, false], [' ', 4, false], ['>', 1, false]])
  expect(m.rows).toEqual([])
  expect(m.items).toEqual(['head:~', 'head:!', 'head:?', 'head: ', 'head:>'])
  expect(m.selected).toBe('head:~')
  expect(m.ticket).toBeNull()
  expect(m.lines.filter(l => l.key.startsWith('row:'))).toEqual([])
  expect(m.count.text).toBe('7 open ●1 ●1 ●1 ●4 ●1 · 9 done hidden')     // the count line is not the view's
})
test('F61: an open group draws its rows; items run header, its rows, next header', () => {
  const m = buildModel(view({ open: [' '] }))
  expect(m.rows.map(t => t.id)).toEqual(['B2b', 'F1', 'F2', 'A1'])
  expect(m.items).toEqual(['head:~', 'head:!', 'head:?', 'head: ', 'B2b', 'F1', 'F2', 'A1', 'head:>'])
  expect(m.groups.find(g => g.box === ' ')!.open).toBe(true)
  expect(m.lines.map(l => l.key).filter(k => /^(head|row):/.test(k)))
    .toEqual(['head:~', 'head:!', 'head:?', 'head: ', 'row:B2b', 'row:F1', 'row:F2', 'row:A1', 'head:>'])
})
test('F61: a selected ticket in a collapsed group shows as its header; opening the group lands back on it', () => {
  const closed = buildModel(view({ selected: 'F1' }))
  expect(closed.selected).toBe('head: ')
  expect(closed.ticket).toBeNull()
  const open = buildModel(view({ selected: 'F1', open: [' '] }))
  expect(open.selected).toBe('F1')
  expect(open.ticket).toBe('F1')
  expect(buildModel(view({ selected: 'head:!' })).selected).toBe('head:!')
  // a header gone (done hidden) or a ticket gone: the first item
  expect(buildModel(view({ selected: 'head:x' })).selected).toBe('head:~')
  expect(buildModel(view({ selected: 'Z9' })).selected).toBe('head:~')
})
test('F61: toggleGroup adds and removes one box; a filtered view keeps its groups with filtered counts', () => {
  expect(toggleGroup([], ' ')).toEqual([' '])
  expect(toggleGroup([' ', '~'], ' ')).toEqual(['~'])
  const f = buildModel(view({ filter: { app: null, who: '@asha', mine: false, showDone: false } }))
  expect(f.groups.map(g => [g.box, g.tickets.length])).toEqual([['?', 1]])
  expect(f.items).toEqual(['head:?'])
})
test('F61: offsetFor keeps a header in view too', () => {
  const m = buildModel(view({ open: ALL }))
  expect(offsetFor(m, 'head:>', 0, 5)).not.toBeNull()
  expect(offsetFor(m, 'head:~', 0, 6)).toBeNull()   // F280: notice row - head:~ sits one row lower
  expect(lineKey('head:~')).toBe('head:~')
  expect(lineKey('F1')).toBe('row:F1')
})
test('band, health, runs line builders live in lib', () => {
  expect(NARROW_COLUMNS).toBe(110)
  expect(countsOf(board)).toEqual({ open: 7, progress: 1, coded: 0, testing: 0, live: 0, blocked: 1, decision: 1 })
  const band = bandLines({ watch: { level: 'green', reasons: [] }, machine: null, usage: null, relay: null, counts: countsOf(board), narrow: true, cols: 80, now: 0 })
  expect(band).toHaveLength(2)
  expect(healthLines({ usage: null, machine: null, relay: null, now: 0 }).map(l => l.key)).toContain('h:machine')
  expect(waves([{ n: 1, code: 'a', ticket: 'F1', title: 'x', after: '-', files: '-', state: '' }])).toEqual([[1]])
  expect(runLines({ id: 'RUN-0001', title: 't', done: 0, total: 1, owner: null, stages: [], planned: false, decisions: [],
    mode: null, driver: null, flights: [], phases: null }, board)[0]!.key).toBe('run:RUN-0001')
  expect(isOpen(board.tickets[0]!)).toBe(true)
  expect(ticketsOf({ handle: '@asha', emails: [] }, board, null)).toBe('1 decide')
})

test('F115 native prefix reserves three cells without moving the 56-column owner threshold', () => {
  const t = parseBoard('- [~] F1 \u2014 a long title for the selected row [owner: @owner]', 'T', 0, 0).tickets[0]!
  for (const cols of [40, 56, 60, 80, 120]) for (const ascii of [false, true]) {
    const g = ascii ? ASCII : UNI
    const row = rowText(t, cols, g, ascii, false, 3)
    expect(row.text.length + 3 + (ascii ? 0 : 2)).toBeLessThanOrEqual(cols)
    expect(row.owner).toBe(cols >= 56 ? '@owner' : null)
  }
})


test('F116 status/help native prefixes occupy the Tickets chrome budget', () => {
  for (const [cols,keys] of [[40,3],[60,2],[80,2],[120,1]]) {
    const v = view({cols}), m = buildModel(v)
    expect(chromeRows(v,m,UNI).keys).toBe(keys)
    expect(chromeRows(v,m,ASCII).keys).toBe(keys)
  }
})

test('A199: buildModel includes personalized Assigned and Decide groups, folding, and raw ticket resolution when fold state is passed', () => {
  const mOpen = buildModel(view({ me: '@asha', open: ['unfold:assigned', 'unfold:decide'] }))
  expect(mOpen.userGroups.map(g => [g.id, g.tickets.map(t => t.id), g.open])).toEqual([
    ['assigned', [], true],
    ['decide', ['F3'], true],
  ])
  expect(mOpen.items.slice(0, 4)).toEqual(['head:assigned', 'head:decide', 'decide:F3', 'head:~'])

  const mSel = buildModel(view({ me: '@asha', open: ['unfold:assigned', 'unfold:decide'], selected: 'decide:F3' }))
  expect(mSel.selected).toBe('decide:F3')
  expect(mSel.ticket).toBe('F3')

  const mFolded = buildModel(view({ me: '@asha', open: ['unfold:assigned'], selected: 'decide:F3' }))
  expect(mFolded.userGroups.find(g => g.id === 'decide')?.open).toBe(false)
  expect(mFolded.items).not.toContain('decide:F3')
  expect(mFolded.selected).toBe('head:decide')
  expect(mFolded.ticket).toBeNull()
})

test('B41: Mine to decide lists only [?] tickets; a decided line keeping its [decide:] tag drops out', () => {
  const b = parseBoard('- [?] F1 — open choice [decide: @asha]\n- [ ] F2 — decided before [decide: @asha]\n- [~] F3 — busy [decide: @asha]\n', 'T', 0, 0)
  const m = buildModel(view({ board: b, me: '@asha', open: ['unfold:decide'] }))
  expect(m.userGroups.find(g => g.id === 'decide')!.tickets.map(t => t.id)).toEqual(['F1'])
  expect(ticketsOf({ handle: '@asha', emails: [] }, b, null)).toBe('1 decide')
})

// F178: a third personal section, 'This session (<code>)', only when the board knows its session code
test('F178: the This session section lists open tickets tagged [session: <code>], only with a session code', () => {
  const b = parseBoard('- [ ] F1 — mine [session: cc-1ir0]\n- [ ] F2 — other [session: cc-zzzz]\n- [x] F3 — done [session: cc-1ir0]\n', 'T', 0, 0)
  const m = buildModel(view({ board: b, me: '@vidul', session: 'cc-1ir0', open: ['unfold:assigned', 'unfold:decide', 'unfold:session'] }))
  const g = m.userGroups.find(x => x.id === 'session')!
  expect([g.title, g.tickets.map(t => t.id), g.open]).toEqual(['This session (cc-1ir0)', ['F1'], true])
  expect(m.items.slice(0, 4)).toEqual(['head:assigned', 'head:decide', 'head:session', 'session:F1'])
  const sel = buildModel(view({ board: b, me: '@vidul', session: 'cc-1ir0', open: ['unfold:assigned', 'unfold:decide', 'unfold:session'], selected: 'session:F1' }))
  expect(sel.ticket).toBe('F1')
  // no session code: no section; no me, but a session code: the session section alone
  expect(buildModel(view({ board: b, me: '@vidul', open: ['unfold:assigned', 'unfold:decide'] })).userGroups.map(x => x.id)).toEqual(['assigned', 'decide'])
  expect(buildModel(view({ board: b, session: 'cc-1ir0', open: ['unfold:session'] })).items.slice(0, 2)).toEqual(['head:session', 'session:F1'])
})

// F180: with no open choice made, every personal section is collapsed
test('F180: personal sections start collapsed until opened', () => {
  const m = buildModel(view({ me: '@vidul', session: 'cc-1ir0' }))
  expect(m.userGroups.map(g => g.open)).toEqual([false, false, false])
})

// F201 review: the P1-first sort moves a family as one, so a sub-ticket stays right under its parent
test('F201 priority sort keeps a sub-ticket under its parent; the family ranks by its best member', () => {
  const board = parseBoard(['- [ ] F10 — epic', '  - [ ] F11 — part [priority: P1]', '- [ ] F12 — other [priority: P2]', '- [ ] F13 — plain'].join('\n'), '/r/T', 1, 1)
  const m = buildModel(view({ board, open: [' '] }))
  expect(m.groups.find(g => g.box === ' ')!.tickets.map(t => t.id)).toEqual(['F10', 'F11', 'F12', 'F13'])
})

// F207
test('F207 Mine to test: my [%] tester rows and my [^] live-tester rows; not drawn when empty', () => {
  const b = parseBoard('- [%] F1 — a [tester: @asha]\n- [^] F2 — b [tester: @vidul] [live-tester: @asha]\n- [^] F3 — c [live-tester: @vidul]\n- [~] F4 — d [tester: @asha] [live-tester: @asha]\n', 'T', 0, 0)
  const groups = personalGroups(b.tickets, '@asha')
  expect(groups.map(g => g.id)).toEqual(['assigned', 'decide', 'test'])
  expect(groups[2]!.title).toBe('Mine to test')
  expect(groups[2]!.tickets.map(t => t.id)).toEqual(['F1', 'F2'])
  expect(personalGroups(b.tickets, '@sher').map(g => g.id)).toEqual(['assigned', 'decide'])
  const m = buildModel(view({ board: b, me: '@asha', open: ['unfold:test'] }))
  expect(m.items.slice(0, 5)).toEqual(['head:assigned', 'head:decide', 'head:test', 'test:F1', 'test:F2'])
  expect(buildModel(view({ board: b, me: '@asha', open: ['unfold:test'], selected: 'test:F2' })).ticket).toBe('F2')
})
test('F271 both mode: open priority groups nest state subkeys', () => {
  const b = parseBoard('- [~] F1 — a [priority: P1]\n- [ ] F2 — b [priority: P1]\n- [^] F3 — c [priority: P2]\n', 'T', 0, 0)
  const m = buildModel(view({ board: b, groupMode: 'both', open: ['P1'] }))
  expect(m.groups.map(g => groupKey(g))).toEqual(['P1', 'P1:~', 'P1: ', 'P2'])
  expect(m.items).toContain('head:P1:~')
  expect(m.rows.map(t => t.id).sort()).toEqual(['F1', 'F2'])
})

test('F207 groups and counts: Live testing after Testing; an open state by priority; the band subtracts it from pending', () => {
  const b = parseBoard('- [^] F2 — b [priority: P1]\n- [ ] F6 — p\n- [>] F5 — later\n', 'T', 0, 0)
  expect(buildModel(view({ board: b })).groups.map(g => g.title)).toEqual(['LIVE TESTING', 'PENDING', 'DEFERRED'])
  expect(buildModel(view({ board: b, groupMode: 'priority' })).groups.map(g => groupKey(g))).toEqual(['P1', 'unranked', '>'])
  expect(buildModel(view({ board: b })).count.dots.map(d => d.box)).toEqual(['^', ' ', '>'])
  expect(countsOf(b)).toMatchObject({ open: 2, live: 1 })
  expect(statusText(countsOf(b), null, 0, null).startsWith('ops 1 pending | 0 in progress | 2 total')).toBe(true)
  expect(STATE_WORD['^']).toBe('live')
})
test('F207 close choices: [%] closes with a reason or fail; [^] passes or fails; nothing else closes here (F216: not [c])', () => {
  const b = parseBoard('- [%] F1 — a\n- [^] F2 — b [live-tester: @asha]\n- [~] F3 — c\n- [c] F4 — d\n', 'T', 0, 0)
  const [t1, t2, t3, t4] = b.tickets
  expect(closeChoices(t1!)).toEqual(['close-system-test', 'close-not-possible', 'fail', 'bench'])
  expect(closeChoices(t4!)).toEqual([])
  expect(closeChoices(t2!)).toEqual(['close', 'fail'])
  expect(closeChoices(t3!)).toEqual([])
  expect(closeChoices(null)).toEqual([])
  expect(closeLabel(t2!, 'close')).toBe('Close: live test passed')
  expect(closeLabel(t1!, 'close-system-test')).toBe('Close: no bench or live test - planned for system test')
  expect(closeLabel(t1!, 'close-not-possible')).toBe('Close: no bench or live test - not possible')
  expect(closeLabel(t1!, 'bench')).toBe('Send to bench')
  expect(closeLabel(t2!, 'fail')).toBe('Failed: back to in progress')
  expect(closeArgs('F2', 'close')).toEqual(['F2', 'pass'])
  expect(closeArgs('F1', 'close-system-test')).toEqual(['F1', 'pass', '--no-live', 'system-test'])
  expect(closeArgs('F1', 'close-not-possible')).toEqual(['F1', 'pass', '--no-live', 'not-possible'])
  expect(closeArgs('F2', 'fail')).toEqual(['F2', 'fail'])
})
// F216: reconcile's [~] -> [c] applies with ticket-meta coded; testing is no longer a reconcile target;
// F218: a legacy [v] ticket reads as [%] testing, so it closes as testing does.
test('F216 reconcile applies coded, not testing; Close: the reasons on [%] (and a legacy [v]), pass or fail on [^]', () => {
  expect(canApply({ id: 'F1', from: '~', to: 'c', why: 'w' })).toBe(true)
  expect(applyOf({ id: 'F1', from: '~', to: 'c', why: 'w' })).toEqual({ call: 'meta-coded', args: ['F1'] })
  expect(canApply({ id: 'F1', from: '~', to: '%', why: 'w' })).toBe(false)
  const [v, pct, live] = parseBoard('- [v] F1 — a\n- [%] F2 — b\n- [^] F3 — c\n', 'T', 0, 0).tickets
  expect(closeChoices(v!)).toEqual(['close-system-test', 'close-not-possible', 'fail', 'bench'])
  expect(closeChoices(pct!)).toEqual(['close-system-test', 'close-not-possible', 'fail', 'bench'])
  expect(closeChoices(live!)).toEqual(['close', 'fail'])
  expect(argvFor('meta-coded', false, '/s/skills', ['F1'], '/bin/sh')).toEqual(['/bin/sh', '/s/skills/tickets-zordon/scripts/ticket-meta.sh', 'coded', 'F1'])
  expect(STATE_WORD.c).toBe('code')
})
test('F262 close: [%] can send to bench; [b] closes with no live test or sends to live; a documentation ticket is refused for bench', () => {
  const [dev, bench, live] = parseBoard('- [%] F1 — a\n- [b] F2 — b [bench-tester: @ben]\n- [^] F3 — c\n', 'T', 0, 0).tickets
  expect(closeChoices(dev!)).toEqual(['close-system-test', 'close-not-possible', 'fail', 'bench'])
  expect(closeLabel(dev!, 'close-system-test')).toBe('Close: no bench or live test - planned for system test')
  expect(closeLabel(dev!, 'bench')).toBe('Send to bench')
  expect(closeChoices(bench!)).toEqual(['close-system-test', 'close-not-possible', 'fail', 'to-live'])
  expect(closeLabel(bench!, 'close-system-test')).toBe('Close: no live test - planned for system test')
  expect(closeLabel(bench!, 'close-not-possible')).toBe('Close: no live test - not possible')
  expect(closeLabel(bench!, 'to-live')).toBe('Send to live')
  expect(closeChoices(live!)).toEqual(['close', 'fail'])
  expect(assignRefusal(parseBoard('- [ ] D1 — a note\n', 'T', 0, 0).tickets[0]!, 'bench')).toBe('D1 is a documentation ticket and does not enter testing.')
  const team = parseTeam('- @ben: b@x.com\n  role: bench-tester\n- @neo: n@x.com\n')
  expect(benchTesters(team).map(m => m.handle)).toEqual(['@ben'])
})
test('F207 live testers: only team.md members with role: live-tester, in either line order', () => {
  const team = parseTeam('- @asha: a@x.com\n  role: lead, live-tester\n  name: Asha\n- @vidul: v@x.com\n  name: Vidul\n  role: live-tester\n- @neo: n@x.com\n  name: Neo\n')
  expect(team.map(m => [m.handle, m.name])).toEqual([['@asha', 'Asha'], ['@vidul', 'Vidul'], ['@neo', 'Neo']])
  expect(liveTesters(team).map(m => m.handle)).toEqual(['@asha', '@vidul'])
})
test('F207 calls: meta-live and meta-tested pass their arguments through, both spellings', () => {
  expect(argvFor('meta-live', false, '/s/skills', ['F2', '@asha'], '/bin/sh')).toEqual(['/bin/sh', '/s/skills/tickets-zordon/scripts/ticket-meta.sh', 'live', 'F2', '@asha'])
  expect(argvFor('meta-tested', true, '/s/skills', ['F1', 'pass', '--no-live', 'system-test'], 'ps.exe'))
    .toEqual(['ps.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '/s/skills/tickets-zordon/scripts/ticket-meta.ps1', 'tested', 'F1', 'pass', '--no-live', 'system-test'])
})

test('F280: missingTags counts open tickets per missing tag, field order, zeros dropped', () => {
  const b = parseBoard(TAGS_BOARD, '/r/TICKETS.md', 0, TAGS_BOARD.length)
  expect(missingTags(b.tickets)).toEqual([
    { field: 'app', n: 2, key: 'missing:app' }, { field: 'owner', n: 3, key: 'missing:owner' },
    { field: 'tester', n: 3, key: 'missing:tester' }, { field: 'priority', n: 1, key: 'missing:priority' }])
  for (const c of missingTags(b.tickets)) expect(b.tickets.filter(t => insightMatch(t, c.key)).length).toBe(c.n)
  const full = parseBoard('# T\n\n## F\n\n- [ ] F1 — x [app: a] [priority: P1] [owner: @a] [tester: @a]\n- [ ] D1 — doc [app: a] [priority: P1] [owner: @a]\n', '/r/TICKETS.md', 0, 1)
  expect(missingTags(full.tickets)).toEqual([])            // D1: no tester is not missing
  expect(missingNotice(missingTags(full.tickets), 80)).toBeNull()
})

test('F280: missingNotice fits 40 cols - full, then short, then drops from the right', () => {
  const c = [{ field: 'app', n: 148, key: 'missing:app' }, { field: 'owner', n: 86, key: 'missing:owner' },
    { field: 'tester', n: 242, key: 'missing:tester' }, { field: 'priority', n: 1, key: 'missing:priority' }] as const
  const w80 = missingNotice([...c], 80)!
  expect([w80.lead, ...w80.parts.map(p => p.text)]).toEqual(['', '148 no app', '86 no owner', '242 no tester', '1 no priority'])
  expect(noticeWidth(w80)).toBe(56)
  expect(missingNotice([...c], 120)).toEqual(w80)
  const w40 = missingNotice([...c], 40)!
  expect([w40.lead, ...w40.parts.map(p => p.text)]).toEqual(['no: ', '148 app', '86 own', '242 test', '1 prio'])
  expect(noticeWidth(w40)).toBe(40)
  const w34 = missingNotice([...c], 34)!
  expect(w34.parts.map(p => p.field)).toEqual(['app', 'owner', 'tester'])
  expect(noticeWidth(w34)).toBeLessThanOrEqual(34)
})

// F286: a collapsed ticket is one line - ID, short title, then the person and the run at the right
test('F286 rowPerson: the tester while testing ([%] [b] [^], bench-/live-tester first), else the owner', () => {
  const tk = (line: string) => parseBoard(line, '/r/T', 1, 1).tickets[0]!
  expect(rowPerson(tk('- [%] F1 — t [owner: @sher] [tester: @asha]'))).toBe('@asha')
  expect(rowPerson(tk('- [%] F1 — t [owner: @sher]'))).toBe('@sher')
  expect(rowPerson(tk('- [b] F1 — t [owner: @sher] [tester: @asha] [bench-tester: @ravi]'))).toBe('@ravi')
  expect(rowPerson(tk('- [b] F1 — t [owner: @sher] [tester: @asha]'))).toBe('@asha')
  expect(rowPerson(tk('- [^] F1 — t [owner: @sher] [tester: @asha] [live-tester: @lena]'))).toBe('@lena')
  expect(rowPerson(tk('- [^] F1 — t [owner: @sher] [tester: @asha]'))).toBe('@asha')
  expect(rowPerson(tk('- [~] F1 — t [owner: @sher] [tester: @asha]'))).toBe('@sher')
  expect(rowPerson(tk('- [ ] F1 — t'))).toBeNull()
  expect(rowText(tk('- [%] F1 — t [owner: @sher] [tester: @asha]'), 80, UNI, false, false).owner).toBe('@asha')
})

test('F286 no chip line under a collapsed row; expanded shows it; a decidable [?] keeps it', () => {
  const b = parseBoard('- [ ] F1 — one [owner: @sher] [app: web]\n- [?] F2 — two [decide: @sher]\n', '/r/T', 1, 1)
  const keys = (expanded: string | null) => buildModel(view({ board: b, open: [' ', '?'], expanded })).lines.map(l => l.key)
  expect(keys(null)).toContain('row:F1')
  expect(keys(null)).not.toContain('chips:F1')
  expect(keys(null)).toContain('chips:F2')
  expect(keys('F1')).toContain('chips:F1')
  const t1 = b.tickets[0]!
  expect(chipsShown(t1, false)).toBe(false)
  expect(chipsShown(t1, true)).toBe(true)
  expect(chipsShown(b.tickets[1]!, false)).toBe(true)
})

test('F286 the row fits 40, 54 and 96 columns: person before run; narrow drops the run, then the person', () => {
  const t = parseBoard('- [%] F286 — Tickets tab: one-line rows. A long description that never shows [owner: @sher] [tester: @asha]', '/r/T', 1, 1).tickets[0]!
  const run = { id: 'RUN-0056', label: 'RUN-0056 (1/3)', shortLabel: 'RUN-0056', status: 'running', color: 'success' } as unknown as Parameters<typeof rowText>[6]
  for (const cols of [40, 54, 96]) {
    const r = rowText(t, cols, UNI, false, false, 3, run)
    expect([cols, r.text.length <= cols - 2 - 3]).toEqual([cols, true])
    expect(r.text).not.toContain('\n')
    expect(r.text).not.toContain('long description')
  }
  const wide = rowText(t, 96, UNI, false, false, 3, run)
  expect(wide.text).toMatch(/@asha  RUN-0056 \(1\/3\)$/)
  const mid = rowText(t, 54, UNI, false, false, 3, run)
  expect(mid.runText).toBeNull()
  expect(mid.text).toMatch(/@asha$/)
  const narrow = rowText(t, 40, UNI, false, false, 3, run)
  expect(narrow.owner).toBeNull()
  expect(narrow.runText).toBeNull()
  // a long person at a run-width pane: the run goes first, the person stays
  const who = '@' + 'h'.repeat(39)
  const long = parseBoard(`- [~] F9 — a fairly long short title here [owner: ${who}]`, '/r/T', 1, 1).tickets[0]!
  const r = rowText(long, 60, UNI, false, false, 3, run)
  expect(r.text.length).toBeLessThanOrEqual(60 - 5)
  expect(r.text.endsWith(who)).toBe(true)
  expect(r.text).not.toContain('RUN-0056')
})
