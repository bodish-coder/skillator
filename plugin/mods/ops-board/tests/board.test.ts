import { test, expect } from 'claude-code/testing'
import { parseBoard, listView, countLine, visible, HEX, STATE_COLOR, STATE_NAME, GROUPS, isOpen, paint, priorityFilterOptions, verdictOf } from '../hooks/lib/board'
import { parseTeam, meOf } from '../hooks/lib/team'
import { BOARD, BY_TYPE, BY_STATUS } from './fixtures'

const NOFILTER = { app: null, who: null, mine: false, showDone: true }

test('by type matches tickets-zordon', () => {
  expect(listView(parseBoard(BOARD, 'T', 0, 0), '')).toBe(BY_TYPE)
})
test('by status matches tickets-zordon', () => {
  expect(listView(parseBoard(BOARD, 'T', 0, 0), 'status')).toBe(BY_STATUS)
})
test('empty board prints the count summary', () => {
  expect(countLine([])).toBe('0 open (0 pending · 0 in-progress · 0 dev · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 0 total')
})
// F62: [%] testing - built, waiting on a test result. Open; its own group and status
// heading between In progress and Blocked; drawn in the suggestion colour.
test('[%] testing parses, is open, groups and lists between in progress and blocked', () => {
  const b = parseBoard('- [!] B1 — stuck\n- [%] F7 — built thing (testing: owner live check)\n- [~] F8 — working\n- [ ] F9 — later\n', 'T', 0, 0)
  const t = b.tickets.find(x => x.id === 'F7')!
  expect([t.box, t.title]).toEqual(['%', 'built thing'])
  expect(isOpen(t)).toBe(true)
  expect(STATE_NAME['%']).toBe('dev testing')
  expect(STATE_COLOR['%']).toBe('cyan')
  expect(paint('%')).toBe(HEX.cyan)
  expect(GROUPS.map(g => g.box).slice(0, 6)).toEqual(['~', 'c', '%', 'b', '^', '!'])
  expect(GROUPS.find(g => g.box === '%')!.title).toBe('DEV TESTING')
  expect(countLine(b.tickets)).toBe('4 open (1 pending · 1 in-progress · 1 dev · 1 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 4 total')
  expect(listView(b, 'status').split('\n').filter(l => l && !l.startsWith(' ')).slice(0, 4)).toEqual(['In progress', 'Dev testing', 'Blocked', 'Pending'])
  expect(listView(b, '')).toContain('[%] F7 — built thing (testing: owner live check)')
})
test('F262 [b] bench testing parses, is open, paints teal, groups between dev and live', () => {
  const b = parseBoard('- [%] F7 — built\n- [b] F90 — On the rig [bench-tester: @Ben]\n- [^] F8 — live\n', 'T', 0, 0)
  const t = b.tickets.find(x => x.id === 'F90')!
  expect([t.box, t.title, t.benchTester]).toEqual(['b', 'On the rig', '@ben'])
  expect(isOpen(t)).toBe(true)
  expect(STATE_NAME.b).toBe('bench testing')
  expect(paint('b')).toBe('#5fd7af')
  expect(GROUPS.find(g => g.box === 'b')!.title).toBe('BENCH TESTING')
  expect(countLine(b.tickets)).toContain('1 bench')
  expect(listView(b, 'status').split('\n').filter(l => l && !l.startsWith(' ')).slice(0, 3)).toEqual(['Dev testing', 'Bench testing', 'Live testing'])
})
// F207: [^] live testing - promoted from testing to a live tester. Open; its own group right after
// Testing; the testing colour; the count line names it only when there is one. F218: a legacy [v] is testing.
test('F207 [^] live testing parses, is open, groups after testing, carries its live tester', () => {
  const b = parseBoard('- [%] F7 — built [tester: @vidul]\n- [^] F8 — in live test [owner: @sher] [live-tester: @Asha] (testing: unit run)\n- [v] F9 — checked [verified: PASS 2026-11-30]\n', 'T', 0, 0)
  const t = b.tickets.find(x => x.id === 'F8')!
  expect([t.box, t.title, t.liveTester, t.tester]).toEqual(['^', 'in live test', '@asha', null])
  expect(b.tickets.find(x => x.id === 'F7')!.liveTester).toBe(null)
  expect(isOpen(t)).toBe(true)
  expect(STATE_NAME['^']).toBe('live testing')
  expect(STATE_COLOR['^']).toBe('blue')   // F231: live testing apart from testing (cyan)
  expect(paint('^')).toBe(HEX.blue)
  expect([paint('~'), paint('c'), paint('%')]).toEqual([HEX.yellow, HEX.violet, HEX.cyan])   // F231: in progress, coded, testing (F232: raw hex)
  expect(GROUPS.map(g => g.box).slice(0, 7)).toEqual(['~', 'c', '%', 'b', '^', '!', '?'])
  expect(b.tickets.find(x => x.id === 'F9')).toMatchObject({ box: '%', title: 'checked', verified: 'PASS 2026-11-30' })
  expect(GROUPS.find(g => g.box === '^')!.title).toBe('LIVE TESTING')
  expect(countLine(b.tickets)).toBe('3 open (0 pending · 0 in-progress · 2 dev · 1 live · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 3 total')
  expect(countLine([])).toBe('0 open (0 pending · 0 in-progress · 0 dev · 0 blocked · 0 decide) · 0 deferred · 0 closed (0 done · 0 cancelled) · 0 total')
  expect(listView(b, 'status').split('\n').filter(l => l && !l.startsWith(' ')).slice(0, 2)).toEqual(['Dev testing', 'Live testing'])
  expect(visible(b, { ...NOFILTER, who: '@asha' }, null).map(x => x.id)).toEqual(['F8'])
})
// F216: [c] coded - landed, waiting on verify. Open; its own group right after In progress; the
// count line names it only when there is one; a [decide-from: ~] tag stays off the title.
test('F216 [c] coded parses, is open, groups after in progress, counted when present', () => {
  const b = parseBoard('- [c] F1 - coded [decide-from: ~]\n', 'T', 0, 0)
  expect(b.tickets.length).toBe(1)
  const t = b.tickets[0]!
  expect([t.box, t.title]).toEqual(['c', 'coded'])
  expect(isOpen(t)).toBe(true)
  expect(STATE_NAME.c).toBe('coded')
  expect(GROUPS.map(g => g.box).slice(0, 6)).toEqual(['~', 'c', '%', 'b', '^', '!'])
  expect(countLine(b.tickets)).toContain('1 coded')
  expect(countLine([])).not.toContain('coded')
  expect(priorityFilterOptions(b).find(f => f.key === 'status')!.values.slice(1, 3)).toEqual(['in-progress', 'coded'])
})
test('tags parsed, title kept', () => {
  const t = parseBoard('- [?] F3 — Pick the chart library [app: web, api] [decide: @asha] (@cc-a4f1c9)\n', 'T', 0, 0).tickets[0]!
  expect([t.box, t.title, t.apps, t.decide, t.session]).toEqual(['?', 'Pick the chart library', ['web', 'api'], '@asha', '@cc-a4f1c9'])
})
// F109: the (@sid:owner:mode) tag is the session too - off the title and the list line
test('F109: the new session tag shape parsed, left off the title', () => {
  const b = parseBoard('- [~] F9 — Wip [owner: @asha] (@cc-k7q2:asha:run)\n', 'T', 0, 0)
  const t = b.tickets[0]!
  expect([t.title, t.session, t.owner]).toEqual(['Wip', '@cc-k7q2:asha:run', '@asha'])
  expect(listView(b, 'F9')).toContain('F9 — Wip [owner: @asha]')
  expect(listView(b, 'F9')).not.toContain('k7q2')
})
// review: a dashless (@handle) at the end is the title's own text, not a session tag
test('F109: a dashless (@asha) tail is not a session', () => {
  const b = parseBoard('- [ ] F8 — Ask (@asha)\n', 'T', 0, 0)
  expect(b.tickets[0]!.session).toBe(null)
  expect(listView(b, 'F8')).toContain('F8 — Ask (@asha)')
})
test('parent, section, and non-tickets', () => {
  const b = parseBoard('## Bugs\n- [~] B2 — x\n  - [ ] B2b — y\n- [ ] no dash here\n', 'T', 1, 2)
  expect(b.tickets.map(t => [t.id, t.parent, t.indent, t.section])).toEqual([['B2', null, 0, 'Bugs'], ['B2b', 'B2', 2, 'Bugs']])
  expect([b.path, b.mtimeMs, b.size, b.error]).toEqual(['T', 1, 2, null])
})
test('app filter; F1 never matches F12', () => {
  const b = parseBoard('- [ ] F1 — a [app: api]\n- [ ] F12 — b [app: web]\n- [ ] F2 — c [app: api, web]\n', 'T', 0, 0)
  expect(visible(b, { ...NOFILTER, app: 'api' }, null).map(t => t.id)).toEqual(['F1', 'F2'])
  expect(listView(b, 'F1')).toContain('F1 — a')
  expect(listView(b, 'F1')).not.toContain('F12')
})
test('visible: showDone, who, mine', () => {
  const b = parseBoard('- [ ] F1 — a [owner: @asha]\n- [x] F2 — b\n- [?] F3 — c [decide: @asha]\n- [ ] F4 — d [owner: @vidul]\n', 'T', 0, 0)
  expect(visible(b, { ...NOFILTER, showDone: false }, null).map(t => t.id)).toEqual(['F1', 'F3', 'F4'])
  expect(visible(b, { ...NOFILTER, who: '@asha' }, null).map(t => t.id)).toEqual(['F1', 'F3'])
  expect(visible(b, { ...NOFILTER, mine: true }, '@vidul').map(t => t.id)).toEqual(['F4'])
})
test('@person = owner or by in list view, not decide-only', () => {
  const b = parseBoard('- [ ] F1 — a [owner: @asha]\n- [?] F3 — c [decide: @asha]\n- [ ] F4 — d [by: @vidul, @asha]\n', 'T', 0, 0)
  const out = listView(b, '@asha')
  expect(out).toContain('F1 — a')
  expect(out).toContain('F4 — d')
  expect(out).not.toContain('F3')
})
test('team parse and me', () => {
  const team = parseTeam('# Team\n- @vidul: Vidul@ikran.in, x@y\n- @asha: a@b\n')
  expect(team).toEqual([{ handle: '@vidul', emails: ['vidul@ikran.in', 'x@y'] }, { handle: '@asha', emails: ['a@b'] }])
  expect(meOf(team, 'vidul@ikran.in')).toBe('@vidul')
  expect(meOf(team, 'nobody@x')).toBe(null)
})
test('closed shown only with all; big boards cap pending at 20', () => {
  expect(listView(parseBoard(BOARD, 'T', 0, 0), 'all')).toContain('[x] B1 — Login redirect loop')
  expect(listView(parseBoard(BOARD, 'T', 0, 0), 'all')).toContain('[-] B6')
  const many = Array.from({ length: 44 }, (_, i) => `- [ ] A${i + 1} — item ${i + 1}\n`).join('')
  const out = listView(parseBoard(many, 'T', 0, 0), '')
  expect(out).toContain('… 24 more pending in Agent-found — `list tickets A` for all of them')
  expect(listView(parseBoard(many, 'T', 0, 0), 'A').split('\n').filter(l => l.includes('item')).length).toBe(44)
})
test('state colours', () => {
  expect(STATE_COLOR['~']).toBe('amber')
  expect(STATE_COLOR['x']).toBe('green')
  // F168: pending is orange, decide is pink
  expect(paint(' ')).toBe(HEX.orange)
  expect(paint('?')).toBe(HEX.pink)
})

// Review fix: ticket-meta and pending take an em dash, an en dash or a plain `-` after the id.
test('plain - and en dash after the id count and show like the em dash', () => {
  const b = parseBoard('- [ ] F9 - quick fix\n- [~] F10 – en dash one\n- [!]  B1— tight [owner: @asha]\n- [ ] not-a-ticket - x\n', 'T', 0, 0)
  expect(b.tickets.map(t => [t.id, t.box, t.title])).toEqual([['F9', ' ', 'quick fix'], ['F10', '~', 'en dash one'], ['B1', '!', 'tight']])
  expect(b.tickets[2]!.owner).toBe('@asha')
  const out = listView(b, '')
  expect(out).toContain('[ ] F9 — quick fix')
  expect(out).toContain('[~] F10 — en dash one')
  expect(out).toContain('[!] B1 — tight [owner: @asha]')
  expect(countLine(b.tickets)).toStartWith('3 open')
})

// Review round 2: the dash after the id is the one stripped, not a hyphen in the words.
test('list view: a dash glued to the id keeps the hyphenated words after it', () => {
  const b = parseBoard('- [ ] F3—re-run the GREEN\n- [ ] F4 – semi-final pass\n', 'T', 0, 0)
  const out = listView(b, '')
  expect(out).toContain('[ ] F3 — re-run the GREEN')
  expect(out).toContain('[ ] F4 — semi-final pass')
})

// A180: historical alias parses, counts open/testing, preserves alias and text
test('A180: historical ticket alias visible to readers, counts and round-trips correctly', () => {
  const raw = '- [%] F107 (was F97) — clone-odo: a clean-room app-cloning skill [owner: @sher] (@cc-xhvvy2)\n'
  const b = parseBoard(raw, 'T', 0, 0)
  expect(b.tickets.length).toBe(1)
  const t = b.tickets[0]!
  expect(t.id).toBe('F107')
  expect(t.box).toBe('%')
  expect(t.owner).toBe('@sher')
  expect(t.session).toBe('@cc-xhvvy2')
  expect(t.title).toBe('(was F97) clone-odo: a clean-room app-cloning skill')
  expect(countLine(b.tickets)).toStartWith('1 open (0 pending · 0 in-progress · 1 dev')
  const out = listView(b, '')
  expect(out).toContain('[%] F107 (was F97) — clone-odo: a clean-room app-cloning skill [owner: @sher]')
  expect(out).not.toContain('F107 — F107')
  expect(`[${t.box}] ${t.line}`).toBe('[%] F107 (was F97) — clone-odo: a clean-room app-cloning skill [owner: @sher] (@cc-xhvvy2)')
})
// F178: [session: <code>] names the session a ticket is for - a tag, off the title
test('F178: the [session:] tag parsed beside [owner:], left off the title', () => {
  const t = parseBoard('- [ ] F9 — Wip [owner: @asha] [session: CC-1ir0] (@cc-k7q2:asha:run)\n', 'T', 0, 0).tickets[0]!
  expect([t.title, t.owner, t.assignedSession, t.session]).toEqual(['Wip', '@asha', 'cc-1ir0', '@cc-k7q2:asha:run'])
  expect(parseBoard('- [ ] F8 — Ask\n', 'T', 0, 0).tickets[0]!.assignedSession).toBe(null)
})
// B52: example tags in a ticket's own words - backticked, or bare mid-text - are text, not tags. Tags
// count only in the line's tag area: the trailing run of tags, notes and handles after the description.
test('B52: example tags in the description are text; only the tag area counts', () => {
  const b = parseBoard([
    '- [%] F901 — Tester grid. The ticket\'s `[live-tester: @x]` else its `[tester: @y]`; `[owner: @asha]` too. [app: ops-board] [priority: P3] @ikran [owner: @sher] [verified: PASS 2026-12-03] (verified PASS 2026-12-03: ok) (@cc-x4f1:sher:direct)',
    '- [^] F902 — Rows: the ticket\'s [live-tester: @x] when live, its [owner: @user] and [verified: FAIL 2026-01-01] otherwise, said here. [app: web] (@cc-k7q2:asha:run)',
    '- [ ] F903 — Plain [app: web] [owner: @asha] [by: @asha, @vidul] **Done 2026-12-01: x**',
  ].join('\n') + '\n', 'T', 0, 0)
  const [a, c, d] = b.tickets
  expect([a!.owner, a!.tester, a!.liveTester, a!.verified, a!.apps, a!.priority]).toEqual(['@sher', null, null, 'PASS 2026-12-03', ['ops-board'], 'P3'])
  expect(a!.title).toBe('Tester grid. The ticket\'s `[live-tester: @x]` else its `[tester: @y]`; `[owner: @asha]` too.')
  expect([c!.owner, c!.liveTester, c!.verified, c!.apps]).toEqual([null, null, null, ['web']])
  expect(c!.title).toBe('Rows: the ticket\'s [live-tester: @x] when live, its [owner: @user] and [verified: FAIL 2026-01-01] otherwise, said here.')
  expect(verdictOf(c!)).toBe('owner')
  expect([d!.owner, d!.by, d!.apps]).toEqual(['@asha', ['@asha', '@vidul'], ['web']])
  expect(visible(b, { ...NOFILTER, who: '@x' }, null)).toEqual([])
  expect(visible(b, { ...NOFILTER, who: '@user' }, null)).toEqual([])
  expect(visible(b, { ...NOFILTER, who: '@asha' }, null).map(t => t.id)).toEqual(['F903'])
  expect(priorityFilterOptions(b, true).find(f => f.key === 'owner')!.values).toEqual(['@asha', '@sher'])
})
