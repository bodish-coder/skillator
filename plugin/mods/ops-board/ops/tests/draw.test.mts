import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ansi, frame, frameSegs, fit, cells, glyph, plain, paintScreen, screen } from '../draw'
import { COMMANDS, filteredSkills, HELP_ITEMS, initial, onBoard, onInbox, onMachine, onRuns, onUsage, openHelp, openStartRun, point, reduce, SKILLS } from '../state'
import type { State } from '../state'
import type { Box } from '../../types'
import { HEX, insightMatch, listView, parseArchive, parseBoard } from '../../hooks/lib/board'
import { parseInbox, pendingHandoffOf } from '../../hooks/lib/inbox'
import { headKey } from '../../hooks/lib/ticketsmodel'
import { BOARD } from '../../tests/fixtures'
import { bandLines, countsOf, statusText } from '../../hooks/lib/bandlines'
import { eligibleRunTickets } from '../../hooks/lib/runlines'
// The block's excerpt, with the layout the owner approved in the mock (controller ruling
// 2026-10-20: where the mock and the excerpt differ on what the user sees, the mock wins).
// F61: groups start collapsed; the row tests run with every group open, the first row selected.
const ALL: Box[] = ['~', '%', '!', '?', ' ', '>', 'x', '-']
const fresh = onBoard(initial(80, 24, 0), parseBoard(BOARD, 'T', 1, 1), [{ handle: '@asha', emails: [] }], null)
const s: State = { ...fresh, open: ALL, selected: 'B2' }
const opened = (x: State): State => ({ ...x, open: ALL })
const P = { color: false, ascii: false, plain: true }
const text = (x: State) => frame(x, P).join('\n')
const sized = (x: State) => {
  const f = frame(x, P)
  assert.equal(f.length, x.rows)
  for (const l of f) { assert.ok(cells(l) <= x.cols, `${cells(l)} > ${x.cols}: ${l}`); assert.doesNotMatch(l, /\x1b/) }
  return f
}
// F232: a state's raw hex as the 24-bit SGR draw.ts writes
// F232: a HEX colour's SGR - the xterm-256 cube index (every HEX value is an exact cube colour)
const rgb = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => [0, 95, 135, 175, 215, 255].indexOf(parseInt(h.slice(i, i + 2), 16))); return `38;5;${16 + 36 * r! + 6 * g! + b!}` }
const RED_HELD ='DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=1\nMEM_FREE=500000000\nHOLD=2026-10-20T03:29Z mem 0.5 GB\n'

test('a frame is rows × ≤cols, tab bar first, band last, no escapes without colour', () => {
  const f = sized(s)
  assert.equal(f.length, 24)
  assert.match(f[0]!, /^ 1 Dashboard   2 Tickets   3 Health   4 Messages   5 Explorer   6 Build   7 Help$/)
  // At 80 columns Workflows and Setup ride the second row.
  assert.match(sized({ ...s, repo: 'skillator2' })[0]!, /^ 1 Dashboard   2 Tickets   3 Health   4 Messages   5 Explorer   6 Build   7 Help$/)
  assert.match(f[1]!, /^ 8 Workflows   9 Setup/)
  // F277: with Peers the eleven tabs and the badge fit one row at 140 at the default gap
  assert.match(sized({ ...s, repo: 'skillator2', cols: 140 })[0]!, /^ 1 Dashboard   2 Tickets   3 Health   4 Messages   5 Explorer   6 Build   7 Help   8 Workflows   9 Setup   0 Docs   Peers +ops · skillator2$/)
  assert.match(f[23]!, /^● ops · mem \? · disk \? · 5h \? · 7d \?$/)       // one band line at 80 columns
  assert.match(sized({ ...s, me: '@sher' })[23]!, /^● ops @sher · mem \? · disk \? · 5h \? · 7d \?$/) // F162: session owner in bottom band
  assert.match(text(s), /  ▾ In progress \(1\)\n› ●   B2  CSV export drops the last row/)   // F286: a three-cell priority column
})
test('colour on: dot carries the state colour, selected row highlighted', () => {
  const f = frame(s, { color: true, ascii: false })
  assert.match(f.find(l => l.includes('B2  CSV'))!, new RegExp(`› \\x1b\\[${rgb(HEX.yellow)}m●  \\x1b\\[0m\\x1b\\[1;97;44m`))
  for (const l of f) assert.ok(cells(l.replace(/\x1b\[[0-9;]*m/g, '')) <= 80, l)
})
test('F200: ticket priority dots use the Priorities tab colors', () => {
  const board = parseBoard('- [~] B2 — Example ticket [priority: p1]', 'T', 1, 1)
  const tickets = { ...s, board }
  assert.equal(board.tickets[0]?.priority, 'P1')
  const row = frameSegs(tickets).find(line => line.some(seg => seg.text.includes('Example ticket')))
  assert.equal(row?.find(seg => seg.text === 'P1 ')?.color, HEX.red)   // F286: the priority itself, in its colour
  const legend = frameSegs({ ...tickets, tab: 'priorities' })
  assert.deepEqual(legend.flat().filter(seg => /^● P[1-5]$/.test(seg.text)).map(seg => [seg.text, seg.color]), [
    ['● P1', HEX.red], ['● P2', HEX.yellow], ['● P3', HEX.cyan], ['● P4', HEX.violet], ['● P5', 'inactive'],
  ])
})
test('F200: the Auto-assign popup keeps its scope and review controls visible', () => {
  const priority: State = { ...s, tab: 'priorities', cols: 80, rows: 24 }
  assert.match(frame(priority, P).join('\n'), /\[a Auto-assign\]/)
  const popup = reduce(priority, { name: 'a' }).state
  const scopeForm = frame(popup, P).join('\n')
  assert.match(scopeForm, /Auto-assign priorities/)
  for (const label of ['App', 'Source', 'Owner', 'Ticket ID', 'Ticket type', 'Status', 'Severity', 'Release', 'Depends on']) {
    assert.match(scopeForm, new RegExp(label + ' +-[ ]▾'))
  }
  assert.match(scopeForm, /\[p preview\]/)
  assert.doesNotMatch(scopeForm, /\[enter save\]/)
  assert.equal(screen(popup, P).hits.filter(hit => hit.action.kind === 'priority-filter').length, 9)
  const dropdown = reduce(popup, { name: 'return' }).state
  const chooser = frame(dropdown, P).join('\n')
  assert.match(chooser, /Choose App/)
  assert.match(chooser, /› -/)
  assert.match(chooser, /\[enter select\]/)
  assert.ok(screen(dropdown, P).hits.some(hit => hit.action.kind === 'priority-option' && hit.action.value === '-'))
  const lastField = reduce({ ...popup, cols: 40, rows: 12 }, { name: 'up' }).state
  assert.match(frame(lastField, P).join('\n'), /› Depends on +-/)
  const rows = Array.from({ length: 20 }, (_, index) => `B${index + 1} Unranked -> P2 Ticket ${index + 1}`)
  const ready: State = { ...priority, autoPriority: {
    filters: { app: 'ops-board' }, field: 0, message: '20 ticket(s) would change.',
    preview: { token: '8'.repeat(64), selectors: ['app=ops-board'], counts: 'P1: 0 · P2: 20 · P3: 0 · P4: 0 · P5: 0', rows, offset: 19 },
  } }
  const review = frame(ready, P).join('\n')
  assert.match(review, /Scope: app=ops-board/)
  assert.match(review, /P1: 0 · P2: 20/)
  assert.match(review, /B20 Unranked -> P2 Ticket 20/)
  assert.match(review, /\[enter save\]/)
})
test('ascii swaps the glyphs; fit cuts with an ellipsis; a long title never wraps', () => {
  assert.equal(glyph('● ▲ ■ █ ░ … ▾', true), '* ^ # = - ... v')
  assert.equal(glyph('┌─│└┘┐', true), '+-|+++')
  assert.equal(glyph('● ▾', false), '● ▾')
  assert.equal(fit('abcdef', 4), 'abc…')
  assert.equal(fit('abcd', 4), 'abcd')
  const long = onBoard(initial(80, 24, 0), parseBoard('- [ ] F1 — ' + 'x'.repeat(200) + '\n', 'T', 1, 1), [], null)
  sized(long)
  for (const x of [long, reduce(s, { name: 'a' }).state, reduce(s, { name: '3' }).state]) {
    const a = frame(x, { color: false, ascii: true, plain: true })
    assert.equal(a.length, 24)
    for (const l of a) { assert.ok(cells(l) <= 80, l); assert.doesNotMatch(l, /[^\x20-\x7e]/, l) }
  }
})
test('runs and health tabs as the mock; the assign box overlays the body', () => {
  const h = text(reduce(s, { name: '3' }).state)
  assert.match(h, /Usage +from watch-cortana usage-watch level\n  session unknown\n  Profile       none detected\n  5-hour        not observable here\n  7-day         not observable here\n  Relay         no decision without a reading\n  Credit        not available/)
  assert.match(h, /Machine\n  machine facts not read yet/)
  assert.match(text(reduce(s, { name: '8' }).state), /reading runs…/)
  assert.match(text(reduce(onRuns(s, '', {}), { name: '8' }).state), /no open runs - plan one with relay-morpheus \(plan-runs\)/)
  const d = text(reduce(s, { name: 'a' }).state)
  assert.match(d, /  ┌─ Assign B2 ─+┐\n  │  Ticket  B2 · \[~\] in progress · CSV export drops the last row +│\n  │  \(•\) implementation   \( \) decision   \( \) tester   \( \) bench   \(…│\n  │ +│/)
  assert.match(d, /  │  › @asha +│/)
  assert.match(d, /  │  Change  \[~\] in progress → \[~\] in progress, owner @asha +│/)   // Q2/O6: assign keeps the box
  assert.match(d, /  └─+┘/)
  const red = onMachine(s, 'DRIVE=C:\nDISK_FREE=1\nDISK_TOTAL=1\nMEM_FREE=1\nHOLD=-\n', 0).state
  assert.match(frame(red, P).at(-1)!, /^■ HOLD /)
})
test('the band: one line from 80 columns, the hold first, R resume at the right; two lines below 80', () => {
  const held = onUsage(onMachine(s, RED_HELD, 0).state, 'src=codex 5h=41 7d=55 ctx=- max=-\n', 0).state
  const b = frame(held, P).at(-1)!
  assert.match(b, /^■ HOLD mem 0\.5 GB at 03:29Z · mem 0\.5 GB · C: 84 GB · 5h 41% · 7d 5… +\[R resume\]$/)
  assert.ok(cells(b) <= 80)
  assert.match(frame({ ...held, cols: 120 }, P).at(-1)!, /C: 84 GB free · 5h/)
  const c = frame(held, { color: true, ascii: false }).at(-1)!
  assert.match(c, /\x1b\[31m■ HOLD/)
  assert.match(c, /mem \x1b\[31m0\.5 GB\x1b\[0m/)
  assert.match(c, /\x1b\[2;48;5;237m\[R resume\]\x1b\[0m$/)
  assert.doesNotMatch(frame({ ...s, cols: 120 }, P).at(-2)!, /ops ·/)
  const narrow = sized({ ...held, cols: 60 })
  assert.match(narrow.at(-2)!, /^■ HOLD/)
  assert.match(narrow.at(-1)!, /5h 41% · 7d 55% +\[R resume\]$/)
})
test('no Claude Code-only words in any frame', () => {
  const held = onMachine(s, RED_HELD, 0).state
  for (const x of [s, held, reduce(s, { name: '8' }).state, reduce(s, { name: '3' }).state, reduce(held, { name: '3' }).state,
    reduce(s, { name: 'a' }).state, reduce(s, { name: 't' }).state, { ...held, cols: 60 }]) {
    assert.doesNotMatch(text(x), /\/ops|\/pending|\/list-tickets|\/skillator:/)
  }
})

test('ansi: SGR per seg from the theme names, reset after each; none without colour', () => {
  const segs = [{ text: 'a', color: 'warning' }, { text: 'b' }, { text: 'c', color: 'error', bold: true, inverse: true },
    { text: 'd', dim: true }, { text: 'e', color: 'inactive' }, { text: 'f', color: 'text' }, { text: 'g', color: 'permission' },
    { text: 'h', color: 'success' }, { text: 'i', color: 'suggestion' }]
  assert.equal(ansi(segs, { color: true, ascii: false }),
    '\x1b[33ma\x1b[0mb\x1b[1;97;44mc\x1b[0m\x1b[2md\x1b[0m\x1b[2me\x1b[0mf\x1b[35mg\x1b[0m\x1b[32mh\x1b[0m\x1b[36mi\x1b[0m')
  assert.equal(ansi(segs, P), 'abcdefghi')
  assert.equal(plain(segs), 'abcdefghi')
  assert.equal(ansi([{ text: '●' }], { color: false, ascii: true, plain: true }), '*')
})
// F89: a highlight is an explicit background + bold with colour; NO_COLOR / --no-color drops
// the colours only - bold, dim and inverse stay, and so does the › marker
test('highlights: background + bold with colour; inverse and bold kept under --no-color', () => {
  const segs = [{ text: 'a', color: 'warning', bold: true }, { text: 'b', inverse: true }, { text: 'c', color: 'error', inverse: true, bold: true }, { text: 'd', dim: true }]
  assert.equal(ansi(segs, { color: false, ascii: false }), '\x1b[1ma\x1b[0m\x1b[7mb\x1b[0m\x1b[1;7mc\x1b[0m\x1b[2md\x1b[0m')
  assert.equal(ansi(segs, { color: true, ascii: false }), '\x1b[33;1ma\x1b[0m\x1b[1;97;44mb\x1b[0m\x1b[1;97;44mc\x1b[0m\x1b[2md\x1b[0m')
  const no = { color: false, ascii: false }
  const f = frame(s, no)
  assert.match(f.find(l => l.includes('B2  CSV'))!, /^› ●  \x1b\[7m B2  CSV/)                     // selected row
  assert.match(f[0]!, / \x1b\[1;7m2 Tickets\x1b\[0m/)                                        // active tab
  assert.match(frame({ ...s, selected: headKey('~') }, no).join('\n'), /› \x1b\[1;7m▾ In progress \(1\)/)  // selected header
  assert.match(frame({ ...s, filterField: 'app' }, no).join('\n'), /app: \x1b\[7mall\x1b\[0m/)   // focused field
  for (const l of f) assert.doesNotMatch(l, /\x1b\[(?:[0-9;]*;)?(?:3\d|4\d|9\d)[;m]/)          // no colour code
  const c = frame(s, { color: true, ascii: false })
  assert.match(c[0]!, / \x1b\[1;97;44m2 Tickets\x1b\[0m/)
})
test('paintScreen: home, every line cleared to its end', () => {
  assert.equal(paintScreen(['a', 'b']), '\x1b[Ha\x1b[K\r\nb\x1b[K')
})
test('frameSegs is exactly rows lines at any size; tiny terminals still draw', () => {
  const held = onMachine(s, RED_HELD, 0).state
  for (const [cols, rows] of [[80, 24], [40, 12], [20, 5], [200, 60], [80, 3], [10, 1], [3, 2]] as const) {
    assert.equal(frameSegs({ ...s, cols, rows }).length, rows)
    for (const x of [s, held]) {
      sized({ ...x, cols, rows })
      sized(reduce({ ...x, cols, rows }, { name: 'a' }).state)
      sized(reduce({ ...x, cols, rows }, { name: '8' }).state)
      sized(reduce({ ...x, cols, rows }, { name: '3' }).state)
    }
  }
})
// F81: the reconcile box in place of the Tickets view, its keys on the keys line.
test('F81 the reconcile box draws its proposals and its keys', () => {
  const x: State = { ...s, reconcile: { rows: [{ id: 'F1', from: ' ', to: '~', why: '2 commits name it' }, { id: 'F3', from: '!', to: '!', why: 'evidence unclear: x' }], picked: ['F1'], index: 1 } }
  const t = text(x)
  assert.match(t, /┌─ Reconcile tickets - 1 to change ─/)
  assert.match(t, /│ {2}\[x\] F1 {2}pending → in progress {2}2 commits name it/)
  assert.match(t, /│› {5}F3 {2}blocked stays - evidence unclear: x/)
  assert.ok(frame(x, P).includes('[↑↓ move] · [space pick] · [enter apply picked] · [a accept all] · [esc none]'))
})
test('F248: [v reset view] shows on the keys line only when the view is not the default, at 80 and 40 columns', () => {
  for (const cols of [80, 40]) {
    const clean = frame({ ...s, cols }, P)
    assert.ok(!clean.some(l => /v reset view/.test(l)), `${cols}: shown on a default view`)
    const dirty = frame({ ...s, cols, filter: { ...s.filter, app: 'web' } }, P)
    const line = dirty.find(l => /\[v reset view\]/.test(l))
    assert.ok(line, `${cols}: no [v reset view]\n${dirty.join('\n')}`)
    assert.ok(cells(line) <= cols, `${cells(line)} > ${cols}: ${line}`)
    const hit = screen({ ...s, cols, filter: { ...s.filter, app: 'web' } }, P).hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 'v')
    assert.ok(hit, `${cols}: v hint is clickable`)
  }
})
test('B58: reset stays visible and clickable while choosing an app at 40 and 80 columns', () => {
  for (const cols of [40, 80]) {
    const choosing = { ...s, cols, filterField: 'app' as const, filter: { ...s.filter, app: 'web' } }
    assert.ok(frame(choosing, P).some(line => line.includes('[v reset view]')))
    assert.ok(screen(choosing, P).hits.some(hit => hit.action.kind === 'key' && hit.action.key.name === 'v'))
  }
})
test('the keys line as the mock; D decided only on a decidable row', () => {
  const keys = (x: State) => frame({ ...x, cols: 170 }, P).find(l => l.includes('a assign'))!
  assert.equal(keys(s), '[↑↓ move] · [enter line] · [a assign] · [d decide] · [t team] · [c reconcile] · [i intake] · [u ask] · [r reload] · [p priority] · [q quit]')
  const f3: State = { ...s, selected: 'F3' }
  assert.match(keys(f3), /\[D decided\]/)
  assert.match(keys(f3), /\[q quit\]$/)
  // A144: one separator throughout - " · " stays when "D decided" joins the row.
  for (const cols of [80, 60, 40]) {
    for (const x of [{ ...s, cols }, { ...f3, cols }, reduce({ ...s, cols }, { name: '3' }).state]) {
      const f = frame(x, P)
      const line = f.find(l => /\[q quit\]/.test(l))
      assert.ok(line, `${cols}: no keys line ending q quit\n${f.join('\n')}`)
      assert.ok(cells(line) <= cols, `${cells(line)} > ${cols}: ${line}`)
      assert.doesNotMatch(line, /\S {2}\S/, line)
      assert.match(line, /\[q quit\]$/, line)
    }
  }
  assert.match(keys(f3), / · \[D decided\] · /)
  // F76: no run yet, the cursor is on the Runs header (Enter closes it); on a run, Enter shows its stages
  // F275: lowercase "k label" badges as the other tabs; on a header no run, so no e / r
  assert.match(text(reduce(s, { name: '8' }).state), /\[↑↓ move\] · \[enter close\] · \[g select run ▾\](?: · |\n)\[s start run\] · \[m mode: \|\|\/seq\]/)
  assert.match(text(reduce(onRuns(s, 'RUN-0012  board sweep  2/4 done\n', {}), { name: '8' }).state), /\[↑↓ move\] · \[enter expand\] · \[g run: RUN-0012 ▾\](?: · |\n)\[s start run\](?: · |\n)\[e engage\] · \[r rerun\]/)
  assert.match(text(reduce(s, { name: '3' }).state), /\[r refresh\] · \[R resume\](?:\n| · )\[c resume CLI\](?:\n| · )\[F force resume\](?:\n| · )\[p re-read status\](?:\n| · )\[q quit\]/)
})
test('the selection scrolls into view in a short terminal; a cut list says so', () => {
  let x: State = { ...s, rows: 13 }
  assert.match(text(x), /\n  …\n/)
  for (let i = 0; i < 9; i++) x = reduce(x, { name: 'down' }).state     // headers are stops too (F61)
  assert.equal(x.selected, 'A1')
  assert.ok(sized(x).some(l => l.startsWith('› ●   A1 ')), text(x))
})
test('filter row, tags, expanded chips and title, count line, done shown', () => {
  const f = text(s)
  assert.match(f, /^filter  app: all · who: all · mine: off +\[f filter\] · \[x show done\]$/m)
  assert.match(f, /^  ●   F3  Pick the chart library +decide @asha$/m)
  assert.match(f, /^7 open \(4 pending · 1 in progress · 1 blocked · 1 decide\) · 1 deferred$/m)
  assert.match(f, /  ▾ Decide \(1\)\n/)
  const ex = text(reduce({ ...s, selected: 'F3' }, { name: 'return' }).state)
  assert.match(ex, /      decide:@asha   \[D decided\]\n      Pick the chart library/)
  // F170: the decide: chip is the decision pink (95); other chip keys stay violet (35)
  const exCol = frame(reduce({ ...s, selected: 'F3' }, { name: 'return' }).state, { color: true, ascii: false }).join('\n')
  assert.match(exCol, /\x1b\[95mdecide:\x1b\[0m/)
  assert.ok(!/\x1b\[35mdecide:/.test(exCol))
  const done = text({ ...reduce(s, { name: 'x' }).state, rows: 40 })
  assert.match(done, /  ▾ Done \(8\)/)
  assert.match(done, /^7 open \(4 pending · 1 in progress · 1 blocked · 1 decide\) · 1 deferred$/m)
  assert.match(text({ ...reduce(s, { name: 'x' }).state, cols: 100 }), /· 1 deferred · 9 closed$/m)
  const fm = reduce(s, { name: 'f' }).state
  assert.match(text(fm), /←→ field/)
  assert.match(frame(fm, { color: true, ascii: false }).find(l => l.startsWith('\x1b[2mfilter'))!, /\x1b\[1;97;44mall\x1b\[0m/)
})
// F218: no verified status - a legacy [v] row reads as [%] testing; a [verified:] tag is a chip, not title text.
test('F218 a legacy [v] counts as testing, no verified status anywhere, the verified tag leaves the title', () => {
  const b = parseBoard('- [ ] F1 - ready\n- [%] F2 - built [verified: PASS 2026-11-30]\n- [v] F3 - legacy\n- [x] F4 - done\n', 'T', 1, 1)
  assert.deepEqual(b.tickets.map(t => [t.box, t.title, t.verified]), [[' ', 'ready', null], ['%', 'built', 'PASS 2026-11-30'], ['%', 'legacy', null], ['x', 'done', null]])
  const state = opened(onBoard(initial(80, 24, 0), b, [], null))
  const rendered = text(state)
  assert.match(rendered, /3 open \(1 pending · 0 in progress · 2 testing · 0 blocked · 0 decide\)/)
  assert.match(rendered, /Dev testing \(2\)/)
  assert.match(rendered, /●   F2  built\n/)
  assert.doesNotMatch(rendered, /verified/i)
  assert.match(text({ ...state, expanded: 'F2' }), /verified:PASS 2026-11-30/)   // the detail view's chip
  assert.doesNotMatch(rendered, /F4 +done/)
  assert.match(listView(b, 'status'), /Dev testing\n  \[%\] F2 [^\n]*\n  \[%\] F3 — legacy/)
  assert.doesNotMatch(listView(b, 'status'), /Verified|\[v\]/)
  assert.equal(statusText(countsOf(b), null, 0, null), 'ops 1 pending | 0 in progress | 3 total')
  assert.equal(statusText(countsOf(parseBoard('- [c] F1 — a', 'T', 1, 1)), null, 0, null), 'ops 0 pending | 0 in progress | 1 total')   // coded is not pending
  assert.deepEqual(eligibleRunTickets(b).map(t => t.id), ['F1'])
})

test('documentation remains visible and filterable without entering implementation or tester queues', () => {
  const board = parseBoard('- [ ] F1 — Feature\n## Documentation\n- [ ] D1 — Findings [Research](docs/research.md)\n- [x] D2 — Decision **Done 2026-12-06** [tester: @asha]\n', 'T', 1, 1)
  assert.match(listView(board, 'D'), /Documentation\n  \[ \] D1 — Findings \[Research\]\(docs\/research\.md\)/)
  assert.deepEqual(eligibleRunTickets(board).map(t => t.id), ['F1'])
  assert.equal(insightMatch(board.tickets[1]!, 'ts:/assigned'), false)
  assert.equal(insightMatch(board.tickets[2]!, 'tcl:@asha/'), false)
  let state = opened(onBoard(initial(100, 24, 0), board, [], null))
  assert.match(text(state), /F1 +Feature/)
  assert.match(text(state), /D1 +Findings/)
  for (const name of ['f', 'right', 'down', 'enter']) state = reduce(state, { name }).state
  assert.match(text(state), /docs: on/)
  assert.doesNotMatch(text(state), /F1 +Feature/)
  assert.match(text(state), /D1 +Findings/)
  for (const cols of [40, 60]) {
    const lines = sized({ ...state, cols }).join('\n')
    assert.match(lines, /docs: on/)
    assert.match(lines, /D1 +Findings/)
  }
  state = { ...state, selected: 'D1' }
  assert.match(text(state), /X mark documented/)
  const close = reduce(state, { name: 'X' })
  assert.deepEqual(close.effects.map(e => e.kind === 'run' ? [e.call, e.args] : e.kind), [['meta-done', ['D1', 'Documented in docs/research.md']]])
  const draft = openStartRun(state).state
  const run = reduce({ ...draft, startRun: { ...draft.startRun!, tickets: 'F1 D1' } }, { name: 'enter' })
  assert.match(run.state.toast ?? '', /Documentation tickets cannot be added/)
  assert.deepEqual(run.effects, [])
})

test('Docs displays active and archived documentation and opens each linked artifact', () => {
  const board = parseBoard('- [ ] F1 — An implementation\n- [ ] D1 — Research [Markdown](docs/notes.md) [HTML](docs/report.html)\n', 'T', 1, 1)
  const archive = parseArchive('- [x] D2 — Archived decision [Brief](docs/brief.md)\n')
  const start = opened(onBoard(initial(70, 24, 0), { ...board, archive }, [], null))
  assert.match(text(start), /D1 +Research/)
  const docs = reduce(start, { name: '0' }).state
  assert.equal(docs.tab, 'docs')
  assert.match(text(docs), /D1 — Research[\s\S]*Open Markdown[\s\S]*Open HTML[\s\S]*D2 — Archived decision[\s\S]*Open Brief/)
  assert.doesNotMatch(text(docs), /An implementation/)
  const markdown = reduce(reduce(docs, { name: 'down' }).state, { name: 'return' })
  assert.deepEqual(markdown.effects.map(effect => effect.kind === 'run' && [effect.call, effect.args]), [['documentation-open', ['docs/notes.md']]])
  const html = point(docs, { kind: 'row', area: 'docs', id: 'D1:1' })
  assert.deepEqual(html.effects.map(effect => effect.kind === 'run' && [effect.call, effect.args]), [['documentation-open', ['docs/report.html']]])
  assert.equal(reduce(docs, { name: '2' }).state.tab, 'tickets')
})

// F62: [%] testing - its own group between In progress and Blocked, cyan, named in the count line.
test('[%] testing: group after in progress, its own hex cyan dot (F232), counted open', () => {
  const t = opened(onBoard(initial(80, 24, 0), parseBoard('- [!] B1 — stuck\n- [%] F7 — built thing (testing: owner live check)\n- [~] F8 — working\n', 'T', 1, 1), [], null))
  const f = text(t)
  assert.match(f, /▾ In progress \(1\)\n[› ] ● +F8 +working[^\n]*\n\n?  ▾ Dev testing \(1\)\n[› ] ● +F7 +built thing[^\n]*\n\n?  ▾ Blocked \(1\)/)
  assert.match(f, /^3 open \(0 pending · 1 in progress · 1 testing · 1 blocked · 0 decide\)$/m)
  assert.match(frame(t, { color: true, ascii: false }).find(l => l.includes('built thing'))!, new RegExp(`\\x1b\\[${rgb(HEX.cyan)}m●  \\x1b\\[0m\\x1b\\[${rgb(HEX.cyan)};1m F7  \\x1b\\[0mbuilt thing`))
  assert.doesNotMatch(text(s), /testing/)          // none under test: the count line stays as it was
})
test('toast and the dialog result show; control characters never reach the terminal', () => {
  const t = sized({ ...s, toast: '✓ B2 now pending\nran: sh x' })
  assert.ok(t.some(l => l === '✓ B2 now pending'))
  assert.ok(t.some(l => l === 'ran: sh x'))
  const d = reduce(s, { name: 'a' }).state
  const refused = { ...d, dialog: { ...d.dialog!, result: 'not on the team' } }
  assert.match(frame(refused, { color: true, ascii: false }).find(l => l.includes('not on the team'))!, /\x1b\[31m  not on the team/)
  const evil = opened(onBoard(initial(80, 24, 0), parseBoard('- [ ] F1 — bad \x1b[2J\x07title\n', 'T', 1, 1), [], null))
  for (const l of frame(evil, P)) assert.doesNotMatch(l, /[\x00-\x08\x0b-\x1f\x7f]/)
})
test('no board yet; team view; runs as the mock with stages on Enter', () => {
  assert.match(text(initial(80, 24, 0)), /reading TICKETS\.md/)
  const tv = reduce({ ...s, team: [{ handle: '@asha', emails: ['a@x'], name: 'Asha Rao' }] }, { name: 't' }).state
  assert.match(text(tv), /@asha\s+Asha Rao\s+a@x/)
  const list = 'RUN-0012  board sweep  2/4 done  (stage 3 open)\nRUN-0011  older run  3/3 done\n'
  const chain12 = '## Chain\n### S1 - stage 1 - F1 one\ntickets: F1\n### S3 - stage 3 - F3 three\ntickets: F3\n'
  const r = reduce(onRuns(s, list, { 'RUN-0012': chain12 }), { name: '8' }).state
  assert.equal(r.runs.length, 2)
  const f = sized(r)
  assert.ok(f.some(l => /^› ▸ ● RUN-0012  board sweep.*2\/4 · running$/.test(l)), f.join('\n'))
  assert.ok(f.some(l => /^  ▸ ● RUN-0011  older run.*3\/3 done$/.test(l)), f.join('\n'))
  assert.match(text(reduce(r, { name: 'return' }).state), /s1 F1|s3 F3/)
})
// F76: the Runs tab draws a Runs section and a Workflows section, headers with counts
// that open and close; the Workflow tool is not observable outside the host that runs it.
test('F76: Runs and Workflows sections draw as headers; closed, their rows go', () => {
  const list = 'RUN-0012  board sweep  2/4 done  (stage 3 open)\nRUN-0011  older run  3/3 done\n'
  const r = reduce(onRuns(s, list, {}), { name: '8' }).state
  const f = sized(r)
  assert.ok(f.some(l => /^  ▾ Runs \(2\)$/.test(l)), f.join('\n'))
  assert.ok(f.some(l => /^  ▾ Workflows$/.test(l)), f.join('\n'))
  assert.ok(f.some(l => /^    not observable here - only the host that runs a workflow sees it$/.test(l)), f.join('\n'))
  const up = reduce(r, { name: 'up' }).state
  assert.ok(sized(up).some(l => /^› ▾ Runs \(2\)$/.test(l)))
  assert.match(text(up), /enter close/)
  const shut = sized(reduce(up, { name: 'return' }).state)
  assert.ok(shut.some(l => /^› ▸ Runs \(2\)$/.test(l)), shut.join('\n'))
  assert.ok(!shut.some(l => /RUN-0012/.test(l)), shut.join('\n'))
  const down2 = reduce(reduce(r, { name: 'down' }).state, { name: 'down' }).state
  assert.ok(sized(down2).some(l => /^› ▾ Workflows$/.test(l)), sized(down2).join('\n'))
  const wfShut = sized(reduce(down2, { name: 'return' }).state)
  assert.ok(wfShut.some(l => /^› ▸ Workflows$/.test(l)), wfShut.join('\n'))
  assert.ok(!wfShut.some(l => /not observable here - only the host/.test(l)), wfShut.join('\n'))
  const empty = reduce(onRuns(s, '', {}), { name: '8' }).state
  assert.match(text(empty), /▾ Runs \(0\)\n    no open runs/)
  assert.match(text(empty), /Workflows/)
  assert.match(text(empty), /Commits/)
  const shutRuns = reduce(empty, { name: 'return' }).state
  assert.doesNotMatch(text(shutRuns), /no open runs/)
  assert.match(text(shutRuns), /Workflows/)
  assert.match(text(shutRuns), /Commits/)
  assert.match(text(reduce(s, { name: '8' }).state), /▾ Runs\n    reading runs…/)
})
// F76 (owner): every run and stage row has a `●` in its status colour, the Tickets tab's
// colours - completed green ([x]), in progress amber ([~]), not started as a pending
// ticket ([ ]), failed red ([!]); the Runs header takes the colour of what is under way.
test('F76: a status dot on every run and stage row, coloured as the Tickets tab', () => {
  const list = 'RUN-0012  board sweep  1/4 done  (stage 3 open)\nRUN-0011  older run  3/3 done\nRUN-0014  planned one  0/2 done\n'
  const chain12 = ['## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | a |', '| 2 | S2 F2 | ! | b | - | |', '| 3 | S3 F3 | ~ | b | - | |', '| 4 | S4 B2 | pending | b | - | |', '',
    '## Chain', '### S1 - stage 1 - F1 one', 'tickets: F1', '### S2 - stage 2 - F2 two', 'tickets: F2',
    '### S3 - stage 3 - F3 three', 'tickets: F3', '### S4 - stage 4 - B2 four', 'tickets: B2', ''].join('\n')
  const chain14 = '## Chain\n### P1 - stage 1 - F1 one\ntickets: F1\n### P2 - stage 2 - F3 three\ntickets: F3\n'
  const r = reduce(reduce(onRuns(s, list, { 'RUN-0012': chain12, 'RUN-0014': chain14 }), { name: '8' }).state, { name: 'return' }).state
  const segs = frameSegs({ ...r, rows: 40 })
  const line = (re: RegExp) => segs.find(l => re.test(l.map(x => x.text).join('')))
  const dot = (re: RegExp) => line(re)?.find(x => x.text === '●')?.color
  assert.equal(dot(/RUN-0012  board sweep/), HEX.yellow)     // dispatched, not all landed: in progress
  assert.equal(dot(/RUN-0011  older run/), 'inactive')       // all landed; B62: git has not said merged or pushed
  assert.equal(dot(/RUN-0014  planned one/), HEX.yellow)      // F281: planned run dot is yellow (active); stage dots keep orange
  assert.equal(dot(/s1 F1/), HEX.green)
  assert.equal(dot(/s2 F2/), HEX.red)                // failed keeps its red
  assert.equal(dot(/s3 F3/), HEX.yellow)
  assert.equal(dot(/s4 B2/), HEX.orange)
  assert.equal(line(/▾ Runs \(3\)/)?.find(x => /Runs/.test(x.text))?.color, HEX.yellow)
})
// F99: a finished run sorts after the active ones and draws dim whole, its done dot kept.
test('F99: finished runs after the active ones, their rows dim', () => {
  const list = 'RUN-0011  older run  3/3 done\nRUN-0012  board sweep  2/4 done  (stage 3 open)\n'
  const r = reduce(onRuns(s, list, {}), { name: '8' }).state
  const f = sized(r)
  const i11 = f.findIndex(l => /RUN-0011  older run/.test(l)), i12 = f.findIndex(l => /RUN-0012  board sweep/.test(l))
  assert.ok(i12 >= 0 && i11 > i12, f.join('\n'))
  const segs = frameSegs({ ...r, rows: 40 })
  const line = segs.find(l => /RUN-0011  older run/.test(l.map(x => x.text).join('')))!
  assert.equal(line.find(x => x.text === '●')?.color, 'inactive')
  assert.ok(line.filter(x => x.text !== '●' && x.text.trim()).every(x => x.dim), JSON.stringify(line))
})
// T7a, as the mock's "Add person" frame and Team view (the mock wins over the block's
// excerpt: the form is boxed like the assign dialog, the Team view's selected row is
// marked at the left edge, its keys read "n add · del remove (asks first) · esc back").
const two = { ...s, team: [{ handle: '@asha', emails: ['a@x', 'asha@y'], name: 'Asha Rao' }, { handle: '@vidul', emails: ['v@x'], name: 'Vidul K' }] }
test('team view and add-person form draw in the body at 80 columns', () => {
  const tv = reduce(two, { name: 't' }).state
  const t = text(tv)
  assert.match(t, /Team  \.skillator\/team\.md · 2 people\n› @asha +Asha Rao +a@x, asha@y +\S.*\n  @vidul +Vidul K +v@x/)
  // A146: q closes the whole board from the Team view too, so its footer lists it
  assert.match(t, /\n\[n add\] · \[del remove \(asks first\)\] · \[l make lead\] · \[esc back\] · \[q quit\]\n/)
  // F80: the lead marked lead, me (you), the header says who you are
  const marked = text(reduce({ ...two, team: [{ ...two.team[0]!, lead: true as const }, two.team[1]!], me: '@vidul' }, { name: 't' }).state)
  assert.match(marked, /Team  \.skillator\/team\.md · 2 people · you: @vidul\n› @asha +Asha Rao +a@x, asha@y +lead\b.*\n  @vidul +Vidul K +v@x +\(you\)/)
  assert.match(text(reduce(tv, { name: 'down' }).state), /\n  @asha .*\n› @vidul /)
  const f = reduce(tv, { name: 'n' }).state
  const ft = text(f)
  assert.match(ft, /  ┌─ Add person ─+┐\n  │  Handle   @_ +│\n  │  Name +│\n  │  Emails +│\n  │ +│\n  │  Runs    ticket-meta team add @\? \? \? +│\n  │  \[tab next field\] · \[enter add\] · \[esc cancel\] +│\n  └─+┘/)
  assert.match(ft, /\n\[tab \/ shift-tab field\] · \[enter add\] · \[esc cancel\]\n/)
  const ask = reduce(tv, { name: 'delete' }).state
  assert.match(text(ask), /\nremove @asha from \.skillator\/team\.md\? \(y\/n\)\n/)
  assert.match(frame(ask, { color: true, ascii: false }).find(l => l.includes('(y/n)'))!, /\x1b\[33mremove @asha/)
})
test('the form: typed fields, the cursor on the active one, a long command wraps its emails, a refusal in red', () => {
  let f = reduce(reduce(two, { name: 't' }).state, { name: 'n' }).state
  for (const ch of 'ravi') f = reduce(f, { name: ch, sequence: ch }).state
  f = reduce(f, { name: 'tab' }).state
  for (const ch of 'Ravi Menon') f = reduce(f, { name: ch.toLowerCase(), sequence: ch }).state
  f = reduce(f, { name: 'tab' }).state
  for (const ch of 'ravi@ikran.in, ravi.m@gmail.com') f = reduce(f, { name: ch, sequence: ch }).state
  const t = text(f)
  assert.match(t, /│  Handle   @ravi +│\n  │  Name     Ravi Menon +│\n  │  Emails   ravi@ikran\.in, ravi\.m@gmail\.com_ +│/)
  assert.match(t, /│  Runs    ticket-meta team add @ravi "Ravi Menon" +│\n  │          ravi@ikran\.in,ravi\.m@gmail\.com +│/)
  const no = { ...f, person: { ...f.person!, result: 'ticket-meta: not an email: x' } }
  assert.match(frame(no, { color: true, ascii: false }).find(l => l.includes('not an email'))!, /\x1b\[31m  ticket-meta: not an email: x/)
  const path = 'C:/Users/someone/AppData/Local/Temp/ops-x/.skillator/team.md'
  const dup = text({ ...f, person: { ...f.person!, result: `ticket-meta: @ravi is already in ${path}` } })
  assert.match(dup, /│  ticket-meta: @ravi is already in C:\/Users\/someone\/AppData\/Local│\n  │  \/Temp\/ops-x\/\.skillator\/team\.md +│/)
  for (const [cols, rows] of [[80, 24], [40, 12], [20, 5], [120, 40]] as const) {
    sized({ ...f, cols, rows }); sized({ ...no, cols, rows })
    sized({ ...reduce(two, { name: 't' }).state, cols, rows })
    sized({ ...reduce(reduce(two, { name: 't' }).state, { name: 'delete' }).state, cols, rows })
  }
  for (const l of frame(no, { color: false, ascii: true, plain: true })) assert.doesNotMatch(l, /[^\x20-\x7e]/, l)
})
test('the assign box lists + add person; from it the form overlays the dialog; no team file offers it', () => {
  const d = reduce(two, { name: 'a' }).state
  assert.match(text(d), /  │  › @asha     Asha Rao +│\n  │    @vidul    Vidul K +│\n  │    \+ add person +│/)
  const onAdd = reduce(reduce(d, { name: 'down' }).state, { name: 'down' }).state
  assert.match(text(onAdd), /  │  › \+ add person +│/)
  assert.match(text(reduce(onAdd, { name: 'return' }).state), /┌─ Add person ─/)
  const none = text(reduce({ ...s, team: [] }, { name: 'a' }).state)
  assert.match(none, /│  no \.skillator\/team\.md yet - \+ add person creates it +│\n  │  › \+ add person +│/)
})

test('F172: health actions once (footer only), bars by relay threshold, relay 7-day stop, profile row, plain labels', () => {
  const held = onMachine(s, RED_HELD, 0).state
  const u = onUsage(held, 'src=codex 5h=14 7d=94 ctx=- max=-\n', 0)
  const decided = u.effects[0]!.kind === 'run' ? (u.effects[0]!.then({ code: 0, out: 'RELEASE 14\n', err: '', argv: [] })(u.state) as State) : u.state
  const x: State = { ...reduce(decided, { name: '3' }).state, profile: 'codex' }
  const h = text(x)
  assert.match(h, /  Profile       codex · 5h 14% · 7d 94%/)
  assert.match(h, /  Relay         stages run \(RELEASE 14\) - 7-day 94% of 97% stop \(3% to stop\)/)
  assert.doesNotMatch(h, /Actions/)
  assert.equal(h.split('[r refresh]').length - 1, 1, 'refresh key shown once')
  assert.equal(h.split('[c resume CLI]').length - 1, 1, 'resume CLI key shown once')
  assert.equal(h.split('[F force resume]').length - 1, 1, 'force resume key shown once')
  const col = frame(x, { color: true, ascii: false })
  const five = col.find(l => l.includes('5-hour'))!, seven = col.find(l => l.includes('7-day'))!
  assert.doesNotMatch(five, /\x1b\[32m|\x1b\[33m|\x1b\[31m/, 'low 5h bar is plain')
  assert.match(seven, /\x1b\[33m/, '7d 94% bar is amber, near the 97% stop')
  assert.doesNotMatch(seven, /\x1b\[32m/, '7d 94% bar is not green')
  assert.doesNotMatch(five, /\x1b\[35m/, 'row labels are plain')
  assert.doesNotMatch(col.find(l => l.includes('Usage'))!, /\x1b\[36m/, 'Usage heading is plain')
  const past = onUsage(onMachine(s, RED_HELD, 0).state, 'src=codex 5h=85 7d=97 ctx=- max=-\n', 0).state
  const pastCol = frame({ ...past, tab: 'health' }, { color: true, ascii: false })
  assert.match(pastCol.find(l => l.includes('5-hour'))!, /\x1b\[31m/, '5h at/past 80% hold is red')
  assert.match(pastCol.find(l => l.includes('7-day'))!, /\x1b\[31m/, '7d at the 97% stop is red')
})

test('F172: profile row shows the reset when known and the reason when unreadable', () => {
  const now = new Date(2026, 9, 18, 12, 15).getTime()
  const win = (pct: number, resetsAt: string | null) => ({ pct, resetsAt, source: 'host' as const, at: now })
  const base: State = { ...s, tab: 'health', now, profile: 'codex' }
  const known = text({ ...base, usage: { five: win(14, new Date(2026, 9, 18, 14, 20).toISOString()), seven: win(94, null), spendLimitPct: null, costUsd: null, decision: 'RELEASE 14' } })
  assert.match(known, /  Profile       codex · 5h 14% · 7d 94% · resets today 14:20 · in 2h 05m/)
  const unreadable = text({ ...base, usage: { five: null, seven: null, spendLimitPct: null, costUsd: null, decision: 'UNOBSERVABLE' } })
  assert.match(unreadable, /  Profile       codex · no usage reading/)
  assert.match(text({ ...base, profile: null, usage: null }), /  Profile       none detected/)
})

test('health with readings: bars, relay, machine rows with their thresholds', () => {
  const held = onMachine(s, RED_HELD, 0).state
  const u = onUsage(held, 'src=codex 5h=41 7d=55 ctx=- max=-\n', 0)
  const x = reduce(u.effects[0]!.kind === 'run' ? (u.effects[0]!.then({ code: 0, out: 'RELEASE 41\n', err: '', argv: [] })(u.state) as State) : u.state, { name: '3' }).state
  const h = text(x)
  assert.match(h, /  5-hour        ████████░+  41% \(0m old\)/)
  assert.match(h, /  Relay         stages run \(RELEASE 41\)/)
  assert.match(h, /  Memory        0\.5 GB free +amber < 2 GB · red < 1 GB/)
  assert.match(h, /  Disk C:       84 GB free +amber < 5 GB · red < 1 GB/)
  assert.match(h, /  Hold          set 03:29Z: mem 0\.5 GB/)
  assert.match(h, /  Stale locks   none/)
})
test('F87: muted - the band and the Health tab say so with the time forced and the memory then; F is in the keys', () => {
  const kv = 'DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=1\nMEM_FREE=500000000\nHOLD=-\nMUTE=2026-10-25T09:00Z mem 0.5 GB free\n'
  const x = reduce({ ...onMachine(s, kv, 0).state, cols: 160 }, { name: '3' }).state
  const h = text(x)
  assert.match(h, /watchdog muted \(forced 09:00Z\)/)
  assert.match(h, /  Muted         watchdog muted \(forced 09:00Z\), mem 0\.5 GB free then\n {16}memory red does not hold until memory reads green once/)
  assert.match(h, /F force resume/)
  assert.doesNotMatch(text(reduce(onMachine(s, RED_HELD, 0).state, { name: '3' }).state), /Muted/)
})
test('F82: the Health tab says a stale board amber and board-fresh\'s refusal red; none when not behind', () => {
  const kvb = RED_HELD + 'BOARD=refused|3|origin/main|3 behind origin/main, 1 local commit(s) not on it\n'
  const x = reduce(onMachine(s, kvb, 0).state, { name: '3' }).state
  const h = text(x)
  assert.match(h, /  Board         stale: 3 behind origin\/main\n {16}refused: 3 behind origin\/main, 1 local commit\(s\) not on it/)
  const col = frame(x, { color: true, ascii: false }).join('\n')
  assert.match(col, /\x1b\[[0-9;]*m[^\x1b]*stale: 3 behind/)
  assert.doesNotMatch(text(reduce(onMachine(s, RED_HELD, 0).state, { name: '3' }).state), /Board/)
})
// F286: the row names a person - the owner, or the tester while testing; session tags live in the expanded chip line
test('A143 follow-up (F286): a row names its owner, never a session tag; a [%] row with no tester names its owner', () => {
  const b = '# Tickets\n\n- [~] F1 — live work [owner: @vidul] (@cc-aaaaaa)\n- [ ] F2 — handed over [owner: @asha] (@cc-bbbbbb)\n'
    + '- [%] F3 — built (testing: live check) [owner: @asha] (@cc-cccccc)\n'
  const f = text(opened(onBoard(initial(80, 24, 0), parseBoard(b, 'T', 1, 1), [{ handle: '@asha', emails: [] }], null)))
  assert.match(f, /F1 +live work +@vidul/)
  assert.match(f, /F3 +built.* +@asha/)
  assert.match(f, /F2 +handed over +@asha/)
  assert.doesNotMatch(f, /@cc-/)
})

// ---- F61: collapsible status groups ----

test('F61: every group starts collapsed - one header per group with its count, the first selected, no rows', () => {
  const f = text(fresh)
  assert.match(f, /\n› ▸ In progress \(1\)\n  ▸ Blocked \(1\)\n  ▸ Decide \(1\)\n  ▸ Pending \(4\)\n  ▸ Deferred \(1\)\n/)
  assert.doesNotMatch(f, /● B2 /)
  // the count line is the board's, not the view's
  assert.match(f, /^7 open \(4 pending · 1 in progress · 1 blocked · 1 decide\) · 1 deferred$/m)
  // colour: the glyph and the words in the state's colour, the selected header highlighted (F89)
  const c = frame(fresh, { color: true, ascii: false })
  assert.match(c.find(l => l.includes('In progress'))!, /\x1b\[1;97;44m▸ In progress \(1\)/)
  assert.match(c.find(l => l.includes('Blocked'))!, new RegExp(`\\x1b\\[${rgb(HEX.red)};1m▸ Blocked \\(1\\)`))
})

test('F61: Enter opens a group under its header, ▾; the keys line says what Enter does on a header', () => {
  const keys = (x: State) => frame({ ...x, cols: 120 }, P).find(l => l.includes('a assign'))!   // F81: room for c reconcile
  assert.match(keys(fresh), /^\[↑↓ move\] · \[enter open\] · \[a assign\]/)
  const o = reduce(fresh, { name: 'return' }).state
  assert.match(text(o), /› ▾ In progress \(1\)\n  ●   B2  CSV export drops the last row[^\n]*\n  ▸ Blocked \(1\)/)
  assert.match(keys(o), /^\[↑↓ move\] · \[enter close\] · \[a assign\]/)
  assert.match(keys(reduce(o, { name: 'down' }).state), /^\[↑↓ move\] · \[enter line\] · \[a assign\]/)
})

test('F61: ascii draws the headers > and v', () => {
  const a = frame(reduce(fresh, { name: 'return' }).state, { color: false, ascii: true, plain: true }).join('\n')
  assert.match(a, /> v In progress \(1\)\n  \*   B2 /)
  assert.match(a, /\n  > Blocked \(1\)/)
  assert.equal(glyph('▸', true), '>')
})

test('F61: headers fit 80, 60 and 40 columns, a 240-ticket group too, colour and ascii', () => {
  const many = Array.from({ length: 240 }, (_, i) => `- [ ] F${i + 1} — pending ticket number ${i + 1} with a long title`).join('\n') + '\n- [?] F999 — decide\n'
  const big = onBoard(initial(80, 24, 0), parseBoard(many, 'T', 1, 1), [], null)
  for (const cols of [80, 60, 40]) {
    for (const x of [big, opened(big), fresh, s]) {
      const f = sized({ ...x, cols })
      for (const p of [{ color: true, ascii: false }, { color: false, ascii: true, plain: true }])
        for (const l of frame({ ...x, cols }, p)) assert.ok(cells(l.replace(/\x1b\[[0-9;]*m/g, '')) <= cols, l)
      if (x === big) assert.ok(f.some(l => /^  ▸ Pending \(240\)$/.test(l)), f.join('\n'))
    }
  }
})

test('F61: the selected header scrolls into view in a short terminal', () => {
  let x: State = { ...opened(fresh), rows: 13, selected: 'B2' }
  for (let i = 0; i < 10; i++) x = reduce(x, { name: 'down' }).state
  assert.equal(x.selected, 'head:>')
  assert.ok(sized(x).some(l => l.startsWith('› ▾ Deferred (1)')), text(x))
})

// F77: the assign box carries the Ticket field; the keys line follows the field in use.
test('F77: the assign box draws the Ticket line; typing an ID there, the keys say so', () => {
  const sel = reduce(s, { name: 'a' }).state                        // B2 selected
  const t = text(sel)
  assert.match(t, /┌─ Assign B2 ─+┐\n  │  Ticket  B2 · \[~\] in progress · CSV export drops the last row +│/)
  assert.match(t, /\n\[↑↓ person\] · \[a \/ d kind\] · \[tab ticket\] · \[enter confirm\] · \[esc cancel\]\n/)
  const none = reduce({ ...fresh }, { name: 'a' }).state             // a header selected: no ticket
  const n = text(none)
  assert.match(n, /┌─ Assign a ticket ─+┐\n  │  Ticket  _ · type a ticket ID, e.g. F12 +│/)
  assert.match(n, /\ntype the ID · \[tab person\] · \[enter confirm\] · \[esc cancel\]\n/)
  for (const [cols, rows] of [[80, 24], [40, 12], [20, 5]] as const) sized({ ...none, cols, rows })
})
// Review #6: the stage dot differs only by colour; with colour off (--no-color, NO_COLOR)
// or --ascii each stage keeps its state glyph (done, in flight, failed, pending).
test('F76: with colour off or --ascii a stage row keeps its state glyph', () => {
  const list = 'RUN-0012  board sweep  1/4 done  (stage 3 open)\n'
  const chain = ['## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | a |', '| 2 | S2 F2 | ! | b | - | |', '| 3 | S3 F3 | ~ | b | - | |', '| 4 | S4 B2 | pending | b | - | |', '',
    '## Chain', '### S1 - stage 1 - F1 one', 'tickets: F1', '### S2 - stage 2 - F2 two', 'tickets: F2',
    '### S3 - stage 3 - F3 three', 'tickets: F3', '### S4 - stage 4 - B2 four', 'tickets: B2', ''].join('\n')
  const r = { ...reduce(reduce(onRuns(s, list, { 'RUN-0012': chain }), { name: '8' }).state, { name: 'return' }).state, rows: 40 }
  const mono = frame(r, P).join('\n')
  assert.match(mono, /✓.*s1 F1/)
  assert.match(mono, /✗.*s2 F2/)
  assert.match(mono, /●.*s3 F3/)
  assert.match(mono, /·.*s4 B2/)
  const ascii = frame(r, { color: true, ascii: true }).map(l => l.replace(/\x1b\[[0-9;]*m/g, '')).join('\n')
  assert.match(ascii, /\+.*s1 F1/)
  assert.match(ascii, /x.*s2 F2/)
  assert.match(ascii, /\*.*s3 F3/)
  assert.match(ascii, /\..*s4 B2/)
  // colour on: the owner's dots, each in its status colour
  const col = frame(r, { color: true, ascii: false }).join('\n')
  assert.match(col, new RegExp(`\\x1b\\[${rgb(HEX.green)}m●\\x1b\\[0m s1 `, 'm'))
  assert.match(col, new RegExp(`\\x1b\\[${rgb(HEX.red)}m●\\x1b\\[0m s2 `, 'm'))
})

// F128: Ops board Tickets: collapsible Assigned and Decide sections draw
test('F128 draw: Assigned and Decide sections render with fold indicators and adapt to folding and ascii', () => {
  const b = parseBoard(
    '- [ ] F1 — Dark mode [owner: @asha]\n- [?] F3 — Pick chart [decide: @asha]\n',
    'T', 1, 1
  )
  const tm = [{ handle: '@asha', emails: [] }]
  let sUser = onBoard(initial(80, 24, 0), b, tm, '@asha')
  // F180: both start collapsed; opened here as the person would
  assert.match(frame(sUser, P).join('\n'), /▸ Assigned \(1\)\n  ▸ Mine to decide \(1\)/)
  sUser = { ...sUser, open: [...sUser.open, 'unfold:assigned', 'unfold:decide'] as any }
  let f = frame(sUser, P).join('\n')
  assert.match(f, /▾ Assigned \(1\)/)
  assert.match(f, /F1  Dark mode/)
  assert.match(f, /▾ Mine to decide \(1\)/)
  assert.match(f, /F3  Pick chart/)
  // F170: the personal section header and the [decide: @who] tag paint F168's pink (SGR 95)
  const col = frame(sUser, { color: true, ascii: false }).join('\n')
  assert.match(col, /\x1b\[95;1m▾ Mine to decide \(1\)/)
  assert.match(col, /\x1b\[95mdecide @asha\x1b\[0m/)

  // Fold assigned section
  sUser = { ...sUser, open: (sUser.open as string[]).filter(k => k !== 'unfold:assigned') as any }
  f = frame(sUser, P).join('\n')
  assert.match(f, /▸ Assigned \(1\)/)
  assert.match(f, /▸ Assigned \(1\)\n  ▾ Mine to decide \(1\)/)

  // In ASCII mode, ▾ / ▸ become v / >
  const fAscii = frame(sUser, { color: false, ascii: true, plain: true }).join('\n')
  assert.match(fAscii, /> Assigned \(1\)/)
  assert.match(fAscii, /v Mine to decide \(1\)/)
})

test('F120: responsive footer actions and wrapping across 40, 60, 80, 100, 120 columns without dropping keys', () => {
  const expectedKeys = ['↑↓ move', 'enter line', 'a assign', 'd decide', 't team', 'c reconcile', 'i intake', 'u ask', 'r reload', 'q quit']
  for (const cols of [40, 60, 80, 100, 120]) {
    const f = frame({ ...s, cols }, P)
    assert.equal(f.length, s.rows)
    for (const l of f) assert.ok(cells(l) <= cols, `${cells(l)} > ${cols}: ${l}`)
    const full = f.join('\n')
    for (const k of expectedKeys) {
      assert.ok(full.includes(k), `cols ${cols}: missing shortcut "${k}"\n${full}`)
    }

    // Decidable row adds D decided; none of the keys are dropped
    const f3: State = { ...s, selected: 'F3', cols }
    const f3Frame = frame(f3, P)
    assert.equal(f3Frame.length, f3.rows)
    for (const l of f3Frame) assert.ok(cells(l) <= cols, `${cells(l)} > ${cols}: ${l}`)
    const f3Full = f3Frame.join('\n')
    for (const k of [...expectedKeys, 'D decided']) {
      assert.ok(f3Full.includes(k), `cols ${cols} (decidable): missing shortcut "${k}"\n${f3Full}`)
    }

    // Health tab shortcuts preserved across all widths
    const h = reduce({ ...s, cols }, { name: '3' }).state
    const hFrame = frame(h, P)
    assert.equal(hFrame.length, h.rows)
    for (const l of hFrame) assert.ok(cells(l) <= cols, `${cells(l)} > ${cols}: ${l}`)
    const hFull = hFrame.join('\n')
    for (const k of ['r refresh', 'R resume', 'c resume CLI', 'F force resume', 'q quit']) {
      assert.ok(hFull.includes(k), `cols ${cols} (health): missing shortcut "${k}"\n${hFull}`)
    }
  }

  // Body layout budget intact across narrow terminals
  // F277: 14 rows - Peers takes a 3rd tab row at 40 (Ruling U1), and at 13 rows the i/p keys return and take the row back
  // F280: notice row - 15 rows, the missing-tag notice takes the list's last row at 14
  const narrow12 = frame({ ...s, cols: 40, rows: 15 }, P)
  assert.equal(narrow12.length, 15)
  for (const l of narrow12) assert.ok(cells(l) <= 40, `${cells(l)} > 40: ${l}`)
  assert.ok(narrow12.some(l => l.includes('In progress') || l.includes('B2')))
})

// F123: Uniform TUI button badge design system across ops board
test('F123: button badges [Key Label] across all tabs and click hitboxes match badge boundaries', () => {
  // 1. Tickets tab
  const scTickets = screen({ ...s, cols: 140 }, P)
  const tText = scTickets.lines.join('\n')
  assert.match(tText, /\[↑↓ move\] · \[enter line\] · \[a assign\] · \[d decide\] · \[t team\] · \[c reconcile\] · \[i intake\] · \[u ask\] · \[r reload\] · \[p priority\] · \[q quit\]/)
  assert.match(tText, /\[f filter\] · \[x show done\]/)

  // Hitbox check: find hit for 'q'
  const qHit = scTickets.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 'q')
  assert.ok(qHit, 'q hitbox found')
  assert.equal(qHit.width, cells('[q quit]'), 'hitbox width matches [q quit]')

  // 2. Workflows (runs) tab
  const scRuns = screen({ ...reduce(s, { name: '8' }).state, cols: 120 }, P)
  assert.match(scRuns.lines.join('\n'), /\[↑↓ move\] · \[enter close\] · \[g select run ▾\] · \[s start run\] · \[m mode: \|\|\/seq\] · \[q quit\]/)   // F275/F283: header, no run

  // 3. Health tab
  const scHealth = screen({ ...reduce(s, { name: '3' }).state, cols: 120 }, P)
  assert.match(scHealth.lines.join('\n'), /\[r refresh\] · \[R resume\] · \[c resume CLI\] · \[F force resume\] · \[p re-read status\] · \[q quit\]/)

  // 4. Messages tab
  const scMsgs = screen({ ...reduce(s, { name: '4' }).state, cols: 120 }, P)
  // F230: p pull makes the row wrap at 120
  assert.match(scMsgs.lines.join('\n'), /\[\u2191\u2193 move\] \u00b7 \[enter open\] \u00b7 \[f mentions\](?: \u00b7 |\n)\[m mark all read\] \u00b7 \[p pull\](?: \u00b7 |\n)\[q quit\]/)

  // 5. Explorer tab
  const scExp = screen({ ...reduce(s, { name: '5' }).state, cols: 120 }, P)
  assert.match(scExp.lines.join('\n'), /\[↑↓ move\] · \[enter open\/close\] · \[r reload\] · \[q quit\]/)

  // 6. Build (run) tab
  const scBuild = screen({ ...reduce(s, { name: '6' }).state, cols: 120 }, P)
  assert.match(scBuild.lines.join('\n'), /\[↑↓ move\] · \[enter run\] · \[n rename\] · \[r rescan\] · \[q quit\]/)
})

test('F122: Workflows tab action bar with compact action buttons and responsive width handling', () => {
  // F275: a run with a pending stage under the cursor, so every run key applies
  const pending = '## Stages\n| # | stage | state | owner | heartbeat | landed |\n|---|---|---|---|---|---|\n| 3 | S3 F48 | pending | - | - | |\n## Chain\n### S3 - stage 3 - F48 band\ntickets: F48\n'
  const rState = reduce(onRuns(s, 'RUN-0012  board sweep  2/4 done\n', { 'RUN-0012': pending }), { name: '8' }).state
  for (const cols of [120, 80, 60, 40]) {
    const sc = screen({ ...rState, cols }, P)
    const full = sc.lines.join('\n')
    assert.match(full, /\[e engage\]/, `engage present at ${cols}`)
    assert.match(full, /\[r rerun\]/, `rerun present at ${cols}`)
    assert.match(full, /\[p push pending\]/, `push pending present at ${cols}`)
    assert.match(full, /\[m mode: \|\|\/seq\]/, `mode present at ${cols}`)
    for (const l of sc.lines) {
      assert.ok(cells(l) <= cols, `Line exceeded ${cols}: ${l}`)
    }
  }

  // Hitbox assertions
  const sc = screen({ ...rState, cols: 80 }, P)
  for (const key of ['e', 'r', 'p', 'm']) {
    const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === key)
    assert.ok(hit, `Hitbox found for key ${key}`)
  }
})

// ---- F127: Help & Skills Guide Viewer Drawing Tests ----

test('F127: Help modal frame renders cleanly across 80, 60, 40 columns without breaking layout budget', () => {
  const hState = openHelp(s).state
  assert.ok(hState.help)

  for (const cols of [80, 60, 40]) {
    for (const rows of [24, 18, 12]) {
      const f = sized({ ...hState, cols, rows })
      assert.equal(f.length, rows)
      for (const l of f) {
        assert.ok(cells(l) <= cols, `Line exceeded ${cols} cells in ${cols}x${rows}: ${l}`)
      }
      const full = f.join('\n')
      assert.match(full, /┌─ Help & Skills Guide/)
      assert.match(full, /└─+┘/)
    }
  }

  // 80 columns: check content formatting
  const f80 = sized({ ...hState, cols: 80, rows: 24 })
  const t80 = f80.join('\n')
  assert.match(t80, /Filter: all \(\d+\)/)
  assert.match(t80, /a11y-toph/)
  assert.match(t80, /\[UI & Accessibility\]/)

  // Selected skill in view
  const fZordon = sized(openHelp(s, 'tickets-zordon').state)
  assert.match(fZordon.join('\n'), /tickets-zordon/)
  assert.match(fZordon.join('\n'), /\[Board & Tickets\]/)

  // Keys line in list view
  const keysLine = f80.find(l => l.includes('[enter doc]'))
  assert.ok(keysLine, 'Found keys line with enter doc')
  assert.match(keysLine!, /\[↑↓ move\] · \[enter doc\] · \[r run\] · \[\/ filter\] · \[c copy ref\] · \[esc cancel\]/)
})

test('F127: Help documentation viewer rendering, setup.ps1 instructions, and scrolling', () => {
  const hDoc = {
    ...s,
    cols: 80,
    rows: 24,
    help: {
      selected: 'teams-uhura',
      filter: '',
      filtering: false,
      expanded: true,
      scroll: 0,
    },
  }

  const f = sized(hDoc)
  const full = f.join('\n')
  assert.match(full, /┌─ Help · teams-uhura/)
  assert.match(full, /Skill: +teams-uhura +\[Collaboration & Messages\]/)
  assert.match(full, /Summary: +Microsoft Teams incoming\/outgoing webhook bridge/)
  assert.match(full, /Usage Guide:/)
  assert.match(full, /setup\.ps1/)

  // At rows: 35 and cols: 80, the powershell launch command is in view cut cleanly with ellipsis
  const fTall = sized({ ...hDoc, rows: 35 })
  assert.match(fTall.join('\n'), /powershell -NoProfile -ExecutionPolicy Bypass -File plugin\/skills\/teams-u/)

  // At cols: 120, the full powershell command fits without ellipsis
  const fWide = sized({ ...hDoc, cols: 120, rows: 35 })
  assert.match(fWide.join('\n'), /powershell -NoProfile -ExecutionPolicy Bypass -File plugin\/skills\/teams-uhura\/scripts\/setup\.ps1/)

  // With scroll > 0, shows scroll indicator
  const scrolled = sized({ ...hDoc, help: { ...hDoc.help!, scroll: 4 } })
  assert.match(scrolled.join('\n'), /▲ \(4 lines above\)/)

  // Keys line in doc view
  const kLine = f.find(l => l.includes('[enter/esc back]'))
  assert.ok(kLine, 'Found keys line with enter/esc back')
  assert.match(kLine!, /\[enter\/esc back\]/)
})

test('F127: Mouse hitboxes in Help modal for skill rows', () => {
  const hState = openHelp({ ...s, cols: 80, rows: 24 }).state
  const sc = screen(hState, P)

  // Find hitboxes for help-skill
  const skillHits = sc.hits.filter(h => h.action.kind === 'help-skill')
  assert.ok(skillHits.length > 0, 'Expected mouse hitboxes on skills in Help modal')
  assert.ok(skillHits.some(h => (h.action as any).id === hState.help!.selected))
})

test('F113: Workflows tab draws [s start run] button and hitbox', () => {
  const rState = reduce(onRuns(s, 'RUN-0012  board sweep  2/4 done\n', {}), { name: '8' }).state
  const sc = screen({ ...rState, cols: 80 }, P)
  const full = sc.lines.join('\n')
  assert.match(full, /\[s start run\]/)   // F275: the other tabs' lowercase badge

  const startHit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 's')
  assert.ok(startHit, 'Hitbox found for key s ([s start run])')
})

test('F113: Start run modal drawing and responsive layout across columns', () => {
  const rState = reduce(onRuns(s, 'RUN-0012  board sweep  2/4 done\n', {}), { name: '8' }).state
  const srState = openStartRun(rState).state
  assert.ok(srState.startRun)

  for (const cols of [80, 60, 40]) {
    for (const rows of [24, 18]) {
      const f = sized({ ...srState, cols, rows })
      assert.equal(f.length, rows)
      const full = f.join('\n')
      assert.match(full, /┌─ Start Run/)
      assert.match(full, /Runner/)
      assert.match(full, /Mode/)
      assert.match(full, /Tickets/)
      assert.match(full, /Command/)
      assert.match(full, /\[Enter confirm\] · \[Esc cancel\]/)
      assert.match(full, /\[tab \/ shift-tab field\]/)
      assert.match(full, /\[enter confirm\] · \[esc cancel\]/)
    }
  }

  // Hitbox assertions for start-run-field
  const sc = screen({ ...srState, cols: 80 }, P)
  const runnerHit = sc.hits.find(h => h.action.kind === 'start-run-field' && (h.action as any).field === 'runner')
  const modeHit = sc.hits.find(h => h.action.kind === 'start-run-field' && (h.action as any).field === 'mode')
  const ticketsHit = sc.hits.find(h => h.action.kind === 'start-run-field' && (h.action as any).field === 'tickets')
  assert.ok(runnerHit, 'Hitbox found for runner field')
  assert.ok(modeHit, 'Hitbox found for mode field')
  assert.ok(ticketsHit, 'Hitbox found for tickets field')
})

test('F130 / A178: Ops band shows the addressee of a pending handoff from serialized inbox records', () => {
  const team = [{ handle: '@asha', emails: ['asha@ikran.in'] }, { handle: '@vidul', emails: ['vidul@ikran.in'] }]
  const rec = (id: string, from: string, to: unknown, text: string, min: number) =>
    JSON.stringify({ ts: `2026-10-30T10:${String(min).padStart(2, '0')}:00.000Z`, from, ...(to !== undefined ? { to } : {}), email: 's@ikran.in', text, id })
  const jsonl = [
    rec('m1', '@asha', '@vidul', 'handoff F129: please verify', 1),
    rec('m2', '@asha', undefined, 'general channel note', 2),
  ].join('\n') + '\n'

  const parsed = parseInbox(jsonl)
  assert.equal(parsed[0]?.to, '@vidul')
  assert.equal(parsed[1]?.to, undefined)
  assert.equal(pendingHandoffOf(parsed, null, team), '@vidul')
  assert.equal(pendingHandoffOf(parsed, 'm1', team), null)
  assert.equal(pendingHandoffOf(parsed, 'm2', team), null)

  // Case-insensitive match resolves to canonical handle from team.md; unknown handle rejected when team is loaded
  const caseJsonl = rec('m3', '@asha', '@VIDUL', 'handoff case check', 3) + '\n'
  assert.equal(pendingHandoffOf(parseInbox(caseJsonl), null, team), '@vidul')
  const unknownJsonl = rec('m4', '@asha', '@ghost', 'handoff unknown user', 4) + '\n'
  assert.equal(pendingHandoffOf(parseInbox(unknownJsonl), null, team), null)

  // Malicious or malformed `to` values are dropped by parseInbox and never surface
  const badJsonl = [
    rec('b1', '@asha', '@vidul\u001b[2J', 'ansi escape in to', 5),
    rec('b2', '@asha', 'vidul', 'missing leading at-sign', 6),
    rec('b3', '@asha', '@vidul; rm -rf /', 'shell metacharacters', 7),
    rec('b4', '@asha', '', 'empty string', 8),
    rec('b5', '@asha', 123, 'non-string', 9),
  ].join('\n') + '\n'
  assert.equal(parseInbox(badJsonl).length, 0)
  assert.equal(pendingHandoffOf(parseInbox(badJsonl), null, team), null)

  // 1. statusText ends with ' → @vidul' when pending handoff is derived from parsed inbox, unchanged when read
  const counts = { open: 258, progress: 1, testing: 0, blocked: 0, decision: 0 }
  const usage = {
    five: { pct: 1, resetsAt: null, source: 'host' as const, at: 0 },
    seven: { pct: 33, resetsAt: null, source: 'host' as const, at: 0 },
    spendLimitPct: null, costUsd: null, decision: null,
  }
  const stWithHandoff = statusText(counts, usage, 0, null, pendingHandoffOf(parsed, null, team))
  assert.equal(stWithHandoff, 'ops 257 pending | 1 in progress | 258 total · 5h 1% · 7d 33% → @vidul')
  assert.ok(stWithHandoff.length <= 80)
  assert.match(stWithHandoff, /→ @vidul$/)

  const stNoHandoff = statusText(counts, usage, 0, null, pendingHandoffOf(parsed, 'm1', team))
  assert.equal(stNoHandoff, 'ops 257 pending | 1 in progress | 258 total · 5h 1% · 7d 33%')

  // 2. bandLines across 40, 80, 120 columns using derived handoff
  const baseInput = {
    watch: { level: 'green' as const, reasons: [] },
    machine: { at: 0, drive: 'C:', diskFree: 17 * 1073741824, diskTotal: 1000 * 1073741824, memFree: 3 * 1073741824, locks: [], hold: null },
    usage,
    relay: 'RUN-0012 2/4',
    counts,
    narrow: false,
    cols: 120,
    now: 0,
    me: null,
    handoff: pendingHandoffOf(parsed, null, team),
  }

  // 120 columns
  const lines120 = bandLines({ ...baseInput, cols: 120 })
  assert.match(lines120[0]!, /→ @vidul$/)
  assert.ok(cells(lines120[0]!) <= 120)

  // 80 columns: fits at 80 cols, relay drops so → @vidul fits
  const lines80 = bandLines({ ...baseInput, cols: 80 })
  assert.match(lines80[0]!, /→ @vidul$/)
  assert.ok(cells(lines80[0]!) <= 80)

  // 40 columns: cut before usage figures are cut (handoff drops)
  const lines40 = bandLines({ ...baseInput, cols: 40 })
  assert.doesNotMatch(lines40[0]!, /→ @vidul/)
  assert.match(lines40[0]!, /5h 1%/)

  // 3. Ops board TUI frame fed via real onInbox(s, jsonl, readId) without injected s.handoff
  const sWithTeam: State = { ...s, team }
  const sUnread = onInbox(sWithTeam, jsonl, null)
  const f80 = sized({ ...sUnread, cols: 80, rows: 24 })
  assert.match(f80.at(-1)!, /→ @vidul$/)

  const f120 = sized({ ...sUnread, cols: 120, rows: 24 })
  assert.match(f120.at(-1)!, /→ @vidul$/)

  // Marked read: disappears from frame
  const sRead = onInbox(sWithTeam, jsonl, 'm1')
  const fRead = sized({ ...sRead, cols: 80, rows: 24 })
  assert.doesNotMatch(fRead.at(-1)!, /→ @vidul/)

  // Unknown team member in inbox: ignored when team is loaded
  const sUnknown = onInbox(sWithTeam, unknownJsonl, null)
  assert.doesNotMatch(sized({ ...sUnknown, cols: 80, rows: 24 }).at(-1)!, /→ @ghost/)

  // Malicious inbox lines: ignored safely
  const sMalicious = onInbox(sWithTeam, badJsonl, null)
  assert.doesNotMatch(sized({ ...sMalicious, cols: 80, rows: 24 }).at(-1)!, /→/)
})

test('F135: tester badge in expanded chips and board parsing', () => {
  const board = parseBoard('- [ ] F88 — Ticket with tester [owner: @asha] [tester: @vidul]\n', 'T', 1, 1)
  assert.equal(board.tickets[0]?.tester, '@vidul')
  assert.equal(board.tickets[0]?.owner, '@asha')
  const st = opened(onBoard(initial(80, 24, 0), board, [{ handle: '@asha', emails: [] }, { handle: '@vidul', emails: [] }], null))
  const ex = text(reduce({ ...st, selected: 'F88' }, { name: 'return' }).state)
  assert.match(ex, /owner:@asha +tester:@vidul/)
})

test('Health tab renders bracketed action badges in healthBody and keysOf', () => {
  const sHealth: State = { ...s, tab: 'health', cols: 80, rows: 24 }
  const sc = screen(sHealth, P)
  const full = sc.lines.join('\n')
  assert.match(full, /\[r refresh\]/)
  assert.match(full, /\[R resume\]/)
  assert.match(full, /\[c resume CLI\]/)
  assert.match(full, /\[F force resume\]/)
})

test('Health shows both update commands on a short, narrow terminal', () => {
  const h: State = { ...s, tab: 'health', cols: 40, rows: 24 }
  const lines = sized(h)
  assert.ok(lines.includes('/skillator-update  current profile'))
  assert.ok(lines.includes('/skillator-update-all  all hosts'))
})

test('F160/A198: 7 Help tab header, SKILL.md doc content, run prompt box, and width matrix', () => {
  const hState = openHelp({ ...s, cols: 80, rows: 24 }, 'tickets-zordon').state
  assert.equal(hState.tab, 'help')

  for (const [cols, rows] of [[40, 16], [60, 20], [80, 24], [120, 30]] as const) {
    const f = sized({ ...hState, cols, rows })
    assert.equal(f.length, rows)
    for (const line of f) assert.ok(cells(line) <= cols, `line "${line}" exceeded ${cols} cols`)
  }

  // Expanded view with real SKILL.md content
  const withDoc: State = {
    ...hState,
    help: {
      ...hState.help!,
      expanded: true,
      docContent: '# Tickets Zordon\nManage the board and pending set.',
      docPath: 'plugin/skills/tickets-zordon/SKILL.md',
    },
  }
  const fDoc = sized({ ...withDoc, cols: 80, rows: 35 }).join('\n')
  assert.match(fDoc, /─── Installed SKILL\.md \(plugin\/skills\/tickets-zordon\/SKILL\.md\) ───/)
  assert.match(fDoc, /# Tickets Zordon/)

  // Inline run prompt box
  const withPrompt: State = {
    ...hState,
    help: {
      ...hState.help!,
      runPrompt: 'status',
    },
  }
  const fPrompt = sized({ ...withPrompt, cols: 80, rows: 24 }).join('\n')
  assert.match(fPrompt, /┌─ Run \/skillator:tickets-zordon/)
  assert.match(fPrompt, /Args: status_/)
  assert.match(fPrompt, /\[type args \(optional\)\] · \[enter confirm\] · \[esc cancel\]/)

  // ASCII mode uses ASCII box drawing
  const fAscii = screen({ ...withPrompt, cols: 80, rows: 24 }, { color: false, ascii: true, plain: true }).lines.join('\n')
  assert.match(fAscii, /\+- Run \/skillator:tickets-zordon/)

  // Mouse hitboxes for help-run, help-copy, and filter bar
  const sc = screen(hState, P)
  assert.ok(sc.hits.some(h => h.action.kind === 'help-run'), 'Expected help-run hitbox')
  assert.ok(sc.hits.some(h => h.action.kind === 'help-copy'), 'Expected help-copy hitbox')
  assert.ok(sc.hits.some(h => h.action.kind === 'key' && h.action.key.name === '/'), 'Expected / filter hitbox on Filter bar and footer')
})

test('F161: standalone ops board rich semantic colors across tab bar, buttons, ticket IDs, tags, count line, and modals', () => {
  const c = frame({ ...s, repo: 'skillator2', cols: 130 }, { color: true, ascii: false })
  // Tab bar: active tab inverse, inactive tabs highlight number prefix in cyan, repo badge in magenta + cyan
  assert.match(c[0]!, / \x1b\[1;97;44m2 Tickets\x1b\[0m/)
  assert.match(c[0]!, /\x1b\[36;48;5;237m8 \x1b\[0m\x1b\[48;5;237mWorkflows/)
  assert.match(c[0]!, /\x1b\[35;1mops\x1b\[0m\x1b\[2m · \x1b\[0m\x1b\[36mskillator2\x1b\[0m$/)

  // Filter bar: keys in magenta (permission), values in cyan (suggestion), buttons in cyan
  const filterLine = c.find(l => l.startsWith('\x1b[2mfilter'))!
  assert.match(filterLine, /\x1b\[35mapp: \x1b\[0m\x1b\[36;48;5;237mall\x1b\[0m/)
  assert.match(filterLine, /\x1b\[36;48;5;237m\[f filter\]\x1b\[0m/)

  // Ticket rows: unselected ticket IDs bold colored, decide tag in pink (F170), owner tag in cyan
  const f3Line = c.find(l => l.includes('Pick the chart library'))!
  assert.match(f3Line, new RegExp(`\\x1b\\[${rgb(HEX.pink)}m●  \\x1b\\[0m\\x1b\\[${rgb(HEX.pink)};1m F3  \\x1b\\[0mPick the chart library`))
  assert.match(f3Line, /\x1b\[95mdecide @asha\x1b\[0m$/)

  // Count line: open bold; F232: each state word in its dot's colour (HEX)
  const cntLine = c.find(l => l.includes('7 open'))!
  assert.match(cntLine, /\x1b\[1m7 open\x1b\[0m/)
  assert.ok(cntLine.includes(`\x1b[${rgb(HEX.yellow)}m1 in progress\x1b[0m`))
  assert.ok(cntLine.includes(`\x1b[${rgb(HEX.red)}m1 blocked\x1b[0m`))
  assert.ok(cntLine.includes(`\x1b[${rgb(HEX.pink)}m1 decide\x1b[0m`))
  assert.ok(cntLine.includes(`\x1b[${rgb(HEX.orange)}m4 pending\x1b[0m`))

  // Footer keys: cyan button badges
  const keysLine1 = c.find(l => l.includes('[a assign]'))!
  const keysLine2 = c.find(l => l.includes('[q quit]'))!
  assert.match(keysLine1, /\x1b\[36;48;5;237m\[a assign\]\x1b\[0m/)
  assert.match(keysLine2, /\x1b\[36;48;5;237m\[q quit\]\x1b\[0m/)

  // Modal box: cyan border and bold cyan title
  const d = frame(reduce(s, { name: 'a' }).state, { color: true, ascii: false }).join('\n')
  assert.match(d, /\x1b\[36m  ┌─ \x1b\[0m\x1b\[36;1mAssign B2\x1b\[0m/)
})

test('F165: Help catalog renders skills and commands with brief explanations and expanded details across 40, 60, 80, 100, 120 cols', () => {
  assert.ok(COMMANDS.length >= 18, `Expected at least 18 commands in COMMANDS catalog, got ${COMMANDS.length}`)
  assert.ok(HELP_ITEMS.length >= 49, `Expected at least 49 items in HELP_ITEMS, got ${HELP_ITEMS.length}`)

  // 1. Kind filtering
  const onlyCmds = filteredSkills('cmd')
  assert.equal(onlyCmds.length, COMMANDS.length)
  assert.ok(onlyCmds.every(c => c.kind === 'command'))

  const onlySkills = filteredSkills('skills')
  assert.equal(onlySkills.length, SKILLS.length)
  assert.ok(onlySkills.every(sk => sk.kind !== 'command'))

  // 2. Open help with command selected
  const cmdState = openHelp(s, 'archive-zordon').state
  assert.equal(cmdState.help?.selected, 'archive-zordon')

  // 3. Viewport width matrix: 40, 60, 80, 100, 120 cols
  for (const cols of [40, 60, 80, 100, 120]) {
    const f = sized({ ...cmdState, cols, rows: 24 })
    assert.equal(f.length, 24)
    for (const l of f) {
      assert.ok(cells(l) <= cols, `Line exceeded ${cols} cells: ${l}`)
    }
    const full = f.join('\n')
    // All viewports must include the selected command and an explanation
    assert.match(full, /archive-zo/)
    assert.match(full, /Archive clos/)
    if (cols >= 80) {
      assert.match(full, /\[Cmd\]/)
      assert.match(full, /\[Tickets & Board\]/)
    }
  }

  // 4. Command detail view (expanded)
  const expState: State = {
    ...cmdState,
    help: {
      ...cmdState.help!,
      expanded: true,
      docContent: 'Command markdown body for archive-tickets',
    },
  }
  const fExp = sized({ ...expState, cols: 80, rows: 35 }).join('\n')
  assert.match(fExp, /Command: \/archive-zordon/)
  assert.match(fExp, /Arguments: \[--days N\]/)
  assert.doesNotMatch(fExp, /Aliases:/)  // F166: commands have no legacy aliases
  assert.match(fExp, /Usage Guide:/)
  assert.match(fExp, /Examples & Invocations:/)
  assert.match(fExp, /─── Command Documentation/)
  assert.match(fExp, /Command markdown body for archive-tickets/)

  // 5. Command run prompt renders what Run sends: Run /skillator:<id> (A221)
  const runPromptState: State = {
    ...cmdState,
    help: {
      ...cmdState.help!,
      runPrompt: '--days 30',
    },
  }
  const fPrompt = sized({ ...runPromptState, cols: 80, rows: 24 }).join('\n')
  assert.match(fPrompt, /┌─ Run \/skillator:archive-zordon/)
  assert.match(fPrompt, /Args: --days 30_/)

  // 6. Hitboxes on command rows
  const sc = screen(cmdState, P)
  const cmdHit = sc.hits.find(h => h.action.kind === 'help-skill' && h.action.id === 'archive-zordon')
  assert.ok(cmdHit, 'Expected hitbox for archive-zordon command row')
})

test('F174 draw: Decide chooser renders (a) assign, (h) decision page, (q) MCQ decision within rows x cols', () => {
  const dState = reduce(s, { name: 'd', sequence: 'd' }).state
  assert.ok(dState.decide)
  for (const cols of [40, 60, 80, 120]) {
    const f = sized({ ...dState, cols, rows: 24 })
    const full = f.join('\n')
    assert.match(full, /Decide B2/)
    assert.match(full, /\(a\) [Aa]ssign.*decider/)
    assert.match(full, /\(h\) [Dd]ecision page/)
    assert.match(full, /\(q\) MCQ decision/)
  }
})



test('F310: Health tab frame at 80 contains session unknown on initial()', () => {
  const health = frame({ ...initial(80, 24, 0), tab: 'health' }, P).join('\n')
  assert.match(health, /session unknown/)
})

test('F310: Health tab frame with sessionId and session contains the full id', () => {
  const health = frame({
    ...initial(80, 24, 0), tab: 'health',
    sessionId: '982c2a-ab12-cd34-EF56-session-full', session: 'cu-pend21',
  }, P).join('\n')
  assert.match(health, /session 982c2a-ab12-cd34-EF56-session-full *\n +code    cu-pend21/)
})

test('F176: the Health tab shows the profile table once read, and how to read it before', () => {
  const h = { ...s, tab: 'health' as const, cols: 100 }
  assert.match(text(h), /Profiles\s+p reads every profile/)
  const t = text({ ...h, profiles: 'profile  5h used  7d used\nclaude   4%       20%\n  Fable  -        43%\n' })
  assert.match(t, /Profiles/)
  assert.match(t, /claude   4%       20%/)
  assert.match(t, / {2}Fable  -        43%/)
})

// F178: the ops app draws 'This session (<code>)' with its tickets once opened
test('F178: This session section drawn when the app knows its session code', () => {
  const b = parseBoard('- [ ] F1 — Dark mode [session: cc-1ir0]\n', 'T', 1, 1)
  assert.doesNotMatch(frame(onBoard(initial(80, 24, 0), b, [], null), P).join('\n'), /This session/)
  const x = onBoard({ ...initial(80, 24, 0), session: 'cc-1ir0' }, b, [], null)
  const opened = reduce({ ...x, selected: 'head:session' }, { name: 'return' }).state
  const both = [frame(x, P).join('\n'), frame(opened, P).join('\n')]
  assert.ok(both.some(f => /This session \(cc-1ir0\) \(1\)/.test(f)))
  assert.ok(both.some(f => /F1  Dark mode/.test(f)))
})

// F180: a fresh board draws headers only - every section and group collapsed (▸), no ticket row
test('F180: fresh ops board draws every section and status group collapsed', () => {
  const b = parseBoard('- [~] F2 — Wip [owner: @asha]\n- [ ] F1 — Dark mode [owner: @asha] [session: cc-1ir0]\n', 'T', 1, 1)
  const f = frame(onBoard({ ...initial(80, 24, 0), session: 'cc-1ir0' }, b, [{ handle: '@asha', emails: [] }], '@asha'), P).join('\n')
  assert.match(f, /▸ Assigned \(2\)/)
  assert.match(f, /▸ Mine to decide \(0\)/)
  assert.match(f, /▸ This session \(cc-1ir0\) \(1\)/)
  assert.doesNotMatch(f, /▾/)
  assert.doesNotMatch(f, /F1  Dark mode|F2  Wip/)
})

// F207: [^] live testing - its own group after Testing, named in the count line only when present;
// a [^] row's right tag is its live tester; its chips carry live-tester:.
test('F207 the count line names live only when there is one; a [^] row carries its live tester', () => {
  const board = parseBoard('- [%] F7 — Built thing\n- [^] F8 — In live test [owner: @sher] [live-tester: @asha]\n- [ ] F9 — Later\n', 'T', 0, 0)
  const t: State = { ...onBoard(initial(100, 24, 0), board, [], null), open: ['^'] }
  const f = text(t)
  assert.match(f, /3 open \(1 pending · 0 in progress · 1 testing · 1 live · 0 blocked · 0 decide\)/)
  assert.match(f, /Live testing \(1\)/)
  assert.match(f, /F8 .*In live test +@asha\s*$/m)   // F286: the live tester, plain
  const plain = text({ ...onBoard(initial(100, 24, 0), parseBoard('- [ ] F9 — Later\n', 'T', 0, 0), [], null) })
  assert.doesNotMatch(plain, / live/)
})

// F216: [c] coded - its own group after In progress, named in the count line only when present;
// a [c] row's right tag is its session, as a [~] row's is.
test('F216 the count line names coded only when there is one; F286: a [c] or [~] row names no session tag', () => {
  const board = parseBoard('- [~] F7 — Wip (@cc-aa11)\n- [c] F8 — Landed (@cc-bb22)\n- [ ] F9 — Later\n', 'T', 0, 0)
  const f = text({ ...onBoard(initial(100, 24, 0), board, [], null), open: ['~', 'c'] })
  assert.match(f, /3 open \(1 pending · 1 in progress · 1 coded · 0 blocked · 0 decide\)/)
  assert.match(f, /Coded \(1\)/)
  assert.match(f, /F7 +Wip\s*$/m)
  assert.match(f, /F8 +Landed\s*$/m)
  assert.doesNotMatch(f, /@cc-/)
  const plain = text({ ...onBoard(initial(100, 24, 0), parseBoard('- [ ] F9 — Later\n', 'T', 0, 0), [], null) })
  assert.doesNotMatch(plain, /coded/)
})

// F281: run dot lifecycle SGR colors (yellow 178, blue 69, green 71, white 231), stage dots preserved, --no-color/--ascii across widths
test('F281: standalone frame emits exact xterm-256 SGR codes for all 4 run dot lifecycles while stage dots keep stage colors', () => {
  const list = [
    'RUN-0021  planned one  0/2 done',
    'RUN-0022  running one  1/4 done  (stage 3 open)',
    'RUN-0023  complete one  2/2 done',
    'RUN-0024  merged one  2/2 done',
    'RUN-0025  pushed one  2/2 done',
    '',
  ].join('\n')
  const chain21 = '## Chain\n### P1 - stage 1 - F1 one\ntickets: F1\n### P2 - stage 2 - F2 two\ntickets: F2\n'
  const chain22 = [
    '## Stages',
    '| # | stage | state | owner | heartbeat | landed |',
    '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | a1 |',
    '| 2 | S2 F2 | ! | b | - | |',
    '| 3 | S3 F3 | ~ | b | - | |',
    '| 4 | S4 B2 | pending | b | - | |',
    '',
    '## Chain',
    '### S1 - stage 1 - F1 one', 'tickets: F1',
    '### S2 - stage 2 - F2 two', 'tickets: F2',
    '### S3 - stage 3 - F3 three', 'tickets: F3',
    '### S4 - stage 4 - B2 four', 'tickets: B2',
    '',
  ].join('\n')
  const lifecycles = {
    'RUN-0023': 'complete' as const,
    'RUN-0024': 'merged' as const,
    'RUN-0025': 'pushed' as const,
  }
  const base = reduce(onRuns(s, list, { 'RUN-0021': chain21, 'RUN-0022': chain22 }, {}, lifecycles), { name: '8' }).state
  // Select the Runs header so none of the run rows are inverse-highlighted, and open RUN-0022 to inspect stage dots
  const st: State = { ...base, rows: 40, cols: 120, runsSelected: 'head:runs', openRunIds: ['RUN-0022'] }
  const colored = frame(st, { color: true, ascii: false })
  const findLine = (re: RegExp) => colored.find(l => re.test(l.replace(/\x1b\[[0-9;]*m/g, ''))) ?? ''

  // Run dots: yellow (178), blue (69), green (71), white (231)
  assert.ok(findLine(/RUN-0021  planned one/).includes('\x1b[38;5;178m●\x1b[0m'), findLine(/RUN-0021/))
  assert.ok(findLine(/RUN-0022  running one/).includes('\x1b[38;5;178m●\x1b[0m'), findLine(/RUN-0022/))
  assert.ok(findLine(/RUN-0023  complete one/).includes('\x1b[38;5;69m●\x1b[0m'), findLine(/RUN-0023/))
  assert.ok(findLine(/RUN-0024  merged one/).includes('\x1b[38;5;71m●\x1b[0m'), findLine(/RUN-0024/))
  assert.ok(findLine(/RUN-0025  pushed one/).includes('\x1b[38;5;231m●\x1b[0m'), findLine(/RUN-0025/))

  // Opened stage dots keep their own SGR codes (71 green, 203 red, 178 yellow, 208 orange)
  assert.ok(findLine(/s1 F1/).includes('\x1b[38;5;71m●\x1b[0m'), findLine(/s1 F1/))
  assert.ok(findLine(/s2 F2/).includes('\x1b[38;5;203m●\x1b[0m'), findLine(/s2 F2/))
  assert.ok(findLine(/s3 F3/).includes('\x1b[38;5;178m●\x1b[0m'), findLine(/s3 F3/))
  assert.ok(findLine(/s4 B2/).includes('\x1b[38;5;208m●\x1b[0m'), findLine(/s4 B2/))

  // --no-color and --ascii stay clean across 60/80/100/120 cols
  for (const cols of [60, 80, 100, 120]) {
    const noColor = frame({ ...st, cols }, { color: false, ascii: false, plain: true })
    for (const l of noColor) {
      assert.doesNotMatch(l, /\x1b\[/)
      assert.ok(cells(l) <= cols, `${cols}: ${cells(l)} > ${cols}`)
    }
    const ascii = frame({ ...st, cols }, { color: false, ascii: true, plain: true })
    for (const l of ascii) {
      assert.doesNotMatch(l, /[^\x20-\x7e]/, `${cols}: non-ASCII in ${l}`)
      assert.ok(cells(l) <= cols, `${cols} ascii: ${cells(l)} > ${cols}`)
    }
    assert.ok(ascii.some(l => /\* RUN-0025/.test(l)), `${cols} ascii should map ● to *`)
  }
})

// F283: button tint SGR (48;5;237) on clickable controls only + top-pinned command bar above body
test('F283: button tint SGR 48;5;237 applies to buttons/tabs when color is on, not list rows or --no-color, and inverse wins', () => {
  const colored = frame(s, { color: true, ascii: false })
  // Action button in top command bar gets 48;5;237
  const assignLine = colored.find(l => l.includes('a assign'))!
  assert.ok(assignLine, 'assign line present')
  assert.match(assignLine, /\x1b\[[0-9;]*48;5;237[0-9;]*m\[a assign\]\x1b\[0m/)
  // Non-active tab gets 48;5;237, active tab keeps HIGHLIGHT (1;97;44)
  assert.match(colored[0]!, /\x1b\[[0-9;]*48;5;237[0-9;]*m1 \x1b\[0m\x1b\[48;5;237mDashboard\x1b\[0m/)
  assert.match(colored[0]!, /\x1b\[1;97;44m2 Tickets\x1b\[0m/)
  assert.doesNotMatch(colored[0]!, /\x1b\[[0-9;]*48;5;237[0-9;]*m2 Tickets/)
  // Non-selected list row (F3) does NOT get 48;5;237
  const rowLine = colored.find(l => l.includes('Pick the chart library'))!
  assert.ok(rowLine, 'F3 row present')
  assert.doesNotMatch(rowLine, /48;5;237/)
  // --no-color emits zero color/bg SGR codes (no 48;5;237)
  const noColor = frame(s, { color: false, ascii: false })
  for (const l of noColor) assert.doesNotMatch(l, /\x1b\[(?:[0-9;]*;)?(?:3\d|4\d|9\d)[;m]/)
  // plain mode emits no ANSI escapes
  const plainLines = frame(s, P)
  for (const l of plainLines) assert.doesNotMatch(l, /\x1b/)
})

test('F283: command bar is pinned above body with 50+ tickets across 40/60/80/120 cols and --ascii clean', () => {
  const many = Array.from({ length: 55 }, (_, i) => `- [ ] F${i + 1} — Ticket item number ${i + 1}`).join('\n') + '\n'
  const bigBoard = parseBoard(many, 'T', 1, 1)
  const base: State = { ...onBoard(initial(80, 24, 0), bigBoard, [], null), open: [' '] }
  for (const cols of [40, 60, 80, 120]) {
    const st: State = { ...base, cols, rows: 24 }
    const sc = screen(st, P)
    assert.equal(sc.lines.length, 24)
    for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cols}: ${cells(l)} > ${cols}: ${l}`)
    const assignHit = sc.hits.find(h => h.action.kind === 'key' && (h.action as { key: { name: string } }).key.name === 'a')
    assert.ok(assignHit, `${cols}: [a assign] hit present`)
    const firstRowY = sc.lines.findIndex(l => l.includes('Pending (55)') || l.includes('F1 ')) + 1
    assert.ok(firstRowY > 0, `${cols}: first ticket row present`)
    assert.ok(assignHit.y < firstRowY, `${cols}: expected [a assign] y=${assignHit.y} < firstRowY=${firstRowY}`)
    // --ascii clean
    const asciiLines = frame(st, { color: false, ascii: true, plain: true })
    for (const l of asciiLines) {
      assert.doesNotMatch(l, /[^\x20-\x7e]/, `${cols}: non-ASCII in ${l}`)
      assert.ok(cells(l) <= cols, `${cols} ascii: ${cells(l)} > ${cols}`)
    }
  }
})
