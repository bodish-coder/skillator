import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'
import { parseBoard } from '../hooks/lib/board'
import { ticketInsights } from '../hooks/lib/insights'

// B73: the board stays quick on a big repo - one poll at a time, an unchanged tick that touches no
// whole-board state, a press that answers at once and runs once, Teams read without the slow poll.

const ROOT = '/s'
const TEAM_JS = ROOT + '/skills/teams-uhura/scripts/team.mjs'
const LIVE = '/r/.git/skillator/peers/live'
const NOW = new Date(2026, 11, 26, 12, 0).getTime()
const GRAPH = JSON.stringify({ configured: true, missing: null, mode: 'delegated', tenant: 't', clientId: 'c', teamId: 'T', channelId: 'C', clientSecret: false, certPath: null, signedIn: true, inbound: 'view', outbound: 'graph' })
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })
const gate = () => { let open = () => {}; const wait = new Promise<void>(r => { open = r }); return { wait, open } }
// 1300 tickets, 3 MB: made here, never a file
const bigBoard = () => '# Tickets\n\n' + Array.from({ length: 1300 }, (_, i) =>
  `- [${i < 3 ? '~' : i % 2 ? 'x' : ' '}] F${i + 1} — ticket ${i + 1} ${'lorem ipsum dolor sit amet '.repeat(85)}[app: web]${i < 3 ? ` [working: cc-s${i}]` : ''}\n`).join('')
const BIG = bigBoard()

type World = { files: Record<string, string>; runs: string[]; toasts: string[]; submits: string[]
  stats: string[]; reads: string[]; sets: string[]; gets: string[]; board: { tickets: { id: string; workingState?: string }[] } | null
  statGate: Promise<void> | null; inFlight: number; most: number
  answer: (argv: string) => ProcessRunResult | Promise<ProcessRunResult> | undefined; submitGate: Promise<void> | null; drop: string | null
  sid: string; keys: Set<string>; gone: Set<string>     // A281: the $.state keys ever written, and those a /clear emptied
  storeFails: number; sidFails: number; store: Record<string, unknown>; last: Record<string, unknown> }                       // A291: each $.state value as last written

function world(on: On, files: Record<string, string> = {}, env: Record<string, string> = {}): [World, MockClock] {
  const w: World = { files: { '/r/TICKETS.md': BIG, [ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']: '#!/bin/sh\n', '/usr/bin/node': 'ELF', ...files },
    runs: [], toasts: [], submits: [], stats: [], reads: [], sets: [], gets: [], board: null, statGate: null, inFlight: 0, most: 0, answer: () => undefined, submitGate: null, drop: null, sid: 'sid-1', keys: new Set(), gone: new Set(), storeFails: 0, sidFails: 0, store: {}, last: {} }
  const at = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { SKILLATOR_ROOT: ROOT, HOME: '/h', PATH: '/usr/bin', ...env })
  on('store.get', ($, e) => (w.storeFails > 0 ? (w.storeFails--, { deny: 'EBUSY' }) : { value: w.store[e.key] }))
  on('store.set', ($, e) => { w.store[e.key] = e.value; return { value: undefined } })
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('session.id', () => (w.sidFails > 0 ? (w.sidFails--, { deny: 'EBUSY' }) : { value: w.sid }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('fs.stat', async ($, e) => {
    const p = at(e.path), f = w.files[p]
    w.stats.push(p)
    if (p === '/r/TICKETS.md') {
      w.most = Math.max(w.most, ++w.inFlight)
      await w.statGate
      w.inFlight--
    }
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000 + f.length, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: w.files[at(e.path)] !== undefined }))
  on('fs.read', ($, e) => {
    const f = w.files[at(e.path)]
    w.reads.push(at(e.path))
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.list', ($, e) => {
    const d = at(e.path).replace(/\/+$/, '') + '/'
    const names = Object.keys(w.files).filter(p => p.startsWith(d) && !p.slice(d.length).includes('/')).map(p => p.slice(d.length))
    return names.length ? { value: names.map(name => ({ name, kind: 'file' as const, size: w.files[d + name]!.length, mtimeMs: 1000 + w.files[d + name]!.length, isLink: false })) } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.write', ($, e) => ({ deny: 'read-only: ' + e.path }))
  on('state.set', ($, e, next) => { if (e.plugin === 'ops-board') { w.sets.push(e.key); w.keys.add(e.key); w.gone.delete(e.key); w.last[e.key] = e.value } if (e.key === 'board') w.board = e.value as World['board']; return next(e) })
  on('state.get', async ($, e, next) => {
    if (e.plugin === 'ops-board') w.gets.push(e.key)
    const r = await next(e)
    return r.value && e.plugin === 'ops-board' && w.gone.has(e.key) ? { value: { ...r.value, value: undefined } } : r
  })
  on('process.run', async ($, e) => {
    const a = e.argv.join(' ')
    w.runs.push(a)
    const said = await w.answer(a)
    if (said) return { value: said }
    if (a === 'git rev-parse --path-format=absolute --git-common-dir') return { value: ran('/r/.git\n') }
    if (a.endsWith('graph show')) return { value: ran(GRAPH) }
    if (a.includes('pull --auto')) return { value: ran('result=off\n') }
    return { value: ran('', 1, 'not in this test') }
  })
  on('prompt.submit', async ($, e) => { w.submits.push(e.text); await w.submitGate; return w.drop !== null ? { drop: w.drop } : { text: e.text } })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('ui.scroll', () => ({}))
  return [w, clock]
}
async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}
const mount = ($: Engine) => $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board',
  props: { title: 'ops board', isFocused: true, bodyColumns: 96, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} } })
const count = (xs: string[], want: string) => xs.filter(x => x.includes(want)).length
const WITH = { timeoutMs: 60_000 }

test('B73: a slow poll is never overtaken - ticks while it runs are skipped, r is not lost', WITH, async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await clock.settle()
  const g = gate()
  w.statGate = g.wait
  await clock.advance(20_000)                      // ten ticks, the first of them stuck
  expect(w.most).toBe(1)
  w.files['/r/TICKETS.md'] += '- [ ] F2000 — new\n'
  const pressed = Promise.all([ui.press({ key: 'key:refresh' }), ui.press({ key: 'key:refresh' })])
  await clock.settle()
  w.statGate = null
  g.open()
  await pressed
  await clock.settle()
  expect(w.most).toBe(1)
  expect(w.toasts.filter(t => t.startsWith('ops board: refreshed'))).toEqual(['ops board: refreshed - 1301 tickets, 0 people'])
  await ui.unmount()
})

test('B73: a slow poll of the machine runs once at a time', WITH, async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const g = gate(), before = count(w.runs, '--machine')
  w.answer = a => (a.includes('--machine') ? g.wait.then(() => ran('')) : undefined)
  await clock.advance(200_000)
  expect(count(w.runs, '--machine')).toBe(before + 1)
  g.open()
  await clock.settle()
  await clock.advance(61_000)
  expect(count(w.runs, '--machine')).toBe(before + 2)
})

test('B73: an unchanged tick on a 3 MB board writes no state and never reads the board or a dead peer', WITH, async ($, on) => {
  const peer = (i: number) => JSON.stringify({ v: 1, code: 'cc-p' + i, sid: 's' + i, host: 'claude', owner: '-', branch: 'main', worktree: 'C:/w', ticket: null, files: [], state: 'live',
    last_seen: new Date(NOW - (i ? 86_400_000 : 1000)).toISOString() })
  expect(BIG.length).toBeGreaterThan(2_900_000)
  const [w, clock] = world(on, {
    ...Object.fromEntries(Array.from({ length: 95 }, (_, i) => [`${LIVE}/cc-p${i}.json`, peer(i)])),
    '/r/.skillator/sessions/cc-s0.live': 'session: a\n', '/r/.skillator/sessions/cc-s0.owner': '@asha\nsession: a\n' })
  await start($, clock)
  await clock.advance(2000)
  w.sets.length = w.gets.length = w.reads.length = w.stats.length = 0
  await clock.advance(2000)
  expect(w.stats).toContain('/r/TICKETS.md')       // the tick ran
  expect(w.sets).toEqual([])
  expect(w.gets).not.toContain('board')
  expect(w.reads.filter(p => p === '/r/TICKETS.md' || p.startsWith(LIVE))).toEqual([])
  // what moved is still seen: the worker's end, and the board itself
  w.files['/r/.skillator/sessions/cc-s0.live'] = 'ended: a\n'
  await clock.advance(2000)
  expect(w.sets).toEqual(['board'])
  w.files['/r/TICKETS.md'] += '- [ ] F2000 — new\n'
  await clock.advance(2000)
  expect(w.reads).toContain('/r/TICKETS.md')
})

test('B73: the Dashboard draws from the board as last counted - no draw reads it again until it changes', WITH, async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await clock.advance(2000)
  const boardReads = () => w.gets.filter(k => k === 'board' || k === 'archive')
  const openCount = async () => (await ui.find({ key: 'insight:open' }))?.text
  w.gets.length = 0
  await ui.press({ key: 'tab:dashboard' })
  await clock.settle()
  expect(await openCount()).toBe('Open 651')
  expect(boardReads()).toEqual([])
  expect(w.gets).toContain('boardAt')              // the draw asked if the board moved
  w.gets.length = 0
  await ui.press({ key: 'insight:testers:view' })  // a state change draws it again, and so do the ticks
  await clock.advance(10_000)
  expect(w.gets).toContain('boardAt')
  expect(boardReads()).toEqual([])
  w.files['/r/TICKETS.md'] += '- [ ] F2000 — new\n'
  await clock.advance(2000)
  await clock.settle()
  expect(await openCount()).toBe('Open 652')       // a changed board is seen
  await ui.unmount()
})

test('B73: a Testers cell and the priorities read each ticket line once, not once per cell', () => {
  let lines = 0
  const board = parseBoard(BIG.replaceAll('- [ ]', '- [%]').replaceAll('[app: web]', '[app: web] [owner: @asha] [tester: @asha]'), '/r/TICKETS.md', 1, 1)
  for (const t of board.tickets) { const line = t.line; Object.defineProperty(t, 'line', { get: () => { lines++; return line } }) }
  expect(ticketInsights(board, NOW, 'p12')?.totals[0]!.count).toBe(651)
  expect(lines).toBeLessThan(5 * board.tickets.length)
})

test('B73: a live peer that goes silent still drops off with no file change', WITH, async ($, on) => {
  const [w, clock] = world(on, { [LIVE + '/cc-p1.json']: JSON.stringify({ v: 1, code: 'cc-p1', sid: 's1', host: 'claude', owner: '-', branch: 'main', worktree: 'C:/w', ticket: null, files: [], state: 'live', last_seen: new Date(NOW).toISOString() }) })
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:peers' })
  await clock.settle()
  expect((await ui.find({ key: 'peers:live:cc-p1' }))?.text).toContain('seen 0s')
  await clock.advance(30_000)
  expect((await ui.find({ key: 'peers:live:cc-p1' }))?.text).toContain('seen 30s')   // the shown age counts on by itself
  w.sets.length = 0
  await clock.advance(600_000)
  expect(w.sets).toContain('peers')
  expect(await ui.find({ key: 'peers:live:cc-p1' })).toBeUndefined()
  await ui.unmount()
})

test('B73: a press says it is working at once, and a second press while it runs is ignored', WITH, async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:health' })
  await clock.settle()
  const g = gate()
  w.answer = a => (a.includes('--machine') ? g.wait.then(() => ran('')) : undefined)
  const before = count(w.runs, '--machine')
  const pressed = [ui.press({ key: 'key:resume' }), ui.press({ key: 'key:resume' })]
  await clock.settle()
  expect(w.toasts).toContain('Reading the machine facts…')
  expect(count(w.runs, '--machine')).toBe(before + 1)
  expect(count(w.toasts, 'still working')).toBe(1)   // the ignored press says why
  g.open()
  await Promise.all(pressed)
  await clock.settle()
  expect(count(w.toasts, 'not released')).toBe(1)
  await ui.press({ key: 'key:resume' })            // done: the next press runs again
  await clock.settle()
  expect(count(w.toasts, 'not released')).toBe(2)
  // a prompt: sent once
  await ui.press({ key: 'tab:tickets' })
  await clock.settle()
  const p = gate()
  w.submitGate = p.wait
  await ui.press({ key: 'key:questions' })
  await ui.press({ key: 'key:questions' })
  await clock.settle()
  expect(w.submits).toHaveLength(1)
  expect(count(w.toasts, 'Sending: ')).toBe(1)
  p.open()
  await clock.settle()
  expect(count(w.toasts, '✓ Sent to session: ')).toBe(1)
  await ui.unmount()
})

test('B73: Teams is read as the board opens, though the slow poll hangs', WITH, async ($, on) => {
  const [w, clock] = world(on, { [TEAM_JS]: '' })
  w.answer = a => (a.includes('--machine') ? new Promise<ProcessRunResult>(() => {}) : undefined)
  await start($, clock)
  expect(count(w.runs, 'graph show')).toBe(1)
  expect(count(w.runs, 'pull --auto')).toBe(1)
})

test('B73: a failed graph show is said once and asked again each minute until it answers', WITH, async ($, on) => {
  const [w, clock] = world(on)
  w.answer = a => (a.endsWith('graph show') ? ran('', 1, 'team: node timed out') : undefined)
  await start($, clock)
  await clock.advance(61_000)
  await clock.advance(60_000)
  expect(count(w.runs, 'graph show')).toBe(3)
  expect(w.toasts.filter(t => t.includes('node timed out'))).toEqual(['✗ Teams: settings not read: node timed out - asked again each minute'])
  expect(count(w.runs, 'pull --auto')).toBe(0)
  w.answer = () => undefined
  await clock.advance(60_000)
  expect(count(w.runs, 'graph show')).toBe(4)
  expect(count(w.runs, 'pull --auto')).toBe(1)     // the pull the opening missed
  await clock.advance(120_000)
  expect(count(w.runs, 'graph show')).toBe(4)
  expect(count(w.runs, 'pull --auto')).toBe(1)     // inbound view: never on the timer
})

test('B73: Resume in the CLI pressed twice while the host holds the prompt is sent once', WITH, async ($, on) => {
  const [w, clock] = world(on, { [ROOT + '/skills/relay-morpheus/scripts/relay-morpheus.sh']: '#!/bin/sh\n' })
  w.answer = a => (/relay-morpheus\.sh.* list/.test(a) ? ran('RUN-0007 1/3 building\n') : undefined)
  const commands: string[] = [], p = gate()
  w.submitGate = p.wait
  on('command.run', { command: 'skillator:relay-morpheus' }, async ($, e) => { commands.push(e.args ?? ''); await p.wait; return { text: '' } })
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:health' })
  await clock.settle()
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  expect(w.submits.length + commands.length).toBe(1)
  p.open()
  await clock.settle()
  expect(count(w.toasts, '✓ Resume sent to CLI')).toBe(1)
  await ui.unmount()
})

test('B73: a Decided press that rewrites the board keeps the worker states of the other tickets', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [~] F1 — one [working: cc-s0]\n- [?] F2 — two [decide: @asha]\n',
    '/r/.skillator/sessions/cc-s0.live': 'session: a\n', '/r/.skillator/sessions/cc-s0.owner': '@asha\nsession: a\n' })
  w.answer = a => {
    if (!a.includes(' decided F2')) return undefined
    w.files['/r/TICKETS.md'] = w.files['/r/TICKETS.md']!.replace('[?]', '[ ]')   // the same length: the stat does not move
    return ran('- [ ] F2 — two [decide: @asha]\n')
  }
  await start($, clock)
  const stateOf = () => w.board?.tickets.find(t => t.id === 'F1')?.workingState
  const was = stateOf()
  expect(was).toBeTruthy()
  const ui = await mount($)
  await ui.press({ key: 'tab:tickets' })
  await clock.settle()
  for (const x of (await ui.findAll({ type: 'Button' })).filter(x => x.key?.startsWith('head:') && x.text.endsWith(' ▸'))) await ui.press({ key: x.key! })
  await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'row:F2', origin: { kind: 'person' } })
  await clock.settle()
  await ui.press({ key: 'decided:F2' })
  await clock.settle()
  await clock.advance(4000)
  expect(count(w.runs, ' decided F2')).toBe(1)
  expect(stateOf()).toBe(was)
  await ui.unmount()
})

// A281: /clear empties $.state and gives a new session id; no file moves.
test('A281: after /clear the archive, the team and the yoda level are read again, once', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n- [x] F2 — two\n', '/r/TICKETS-archive.md': '# Archive\n\n- [x] F3 — three\n- [x] F4 — four\n',
    '/r/.skillator/team.md': '# Team\n\n- @asha: a@example.com\n', '/r/.skillator/grayskull.md': 'code-yoda: full\n' })
  await start($, clock)
  await clock.advance(4000)
  const archiveReads = () => w.reads.filter(p => p === '/r/TICKETS-archive.md').length
  expect(archiveReads()).toBe(1)
  const held = ['board', 'archive', 'team', 'yoda']
  w.sets.length = 0
  w.gone = new Set(w.keys)
  w.sid = 'sid-2'
  await clock.advance(4000)
  expect(w.sets.filter(k => held.includes(k)).sort()).toEqual([...held].sort())
  expect(archiveReads()).toBe(2)
  const ui = await mount($)
  await ui.press({ key: 'tab:dashboard' })
  await clock.settle()
  expect((await ui.find({ key: 'insight:closed' }))?.text ?? '').toContain('3')
  await clock.advance(2000)
  w.gets.length = w.sets.length = 0
  await clock.advance(4000)                        // unchanged ticks: the B73 rule holds after it too
  expect(w.gets.filter(k => k === 'board' || k === 'archive')).toEqual([])
  expect(w.sets.filter(k => held.includes(k))).toEqual([])
  expect(archiveReads()).toBe(2)
  await ui.unmount()
})

// A291: every value that only a module variable kept from being written again. Each must come back by itself.
const DISK_RED = 'DRIVE=C:\nDISK_FREE=500000000\nDISK_TOTAL=1000000000000\nMEM_FREE=9000000000\nLOCK=TICKETS.md.lock|12|pid 9120\nHOLD=-\n'
const CLEARED = ['messages', 'msgRead', 'orch', 'graphCfg', 'decision', 'notes', 'ascii'] as const
function clear(w: World) { w.gone = new Set(w.keys); w.last = {}; w.sid = 'sid-2' }
const kept = (w: World) => ({ ...Object.fromEntries(CLEARED.map(k => [k, w.last[k]])), decision: (w.last.usage as { decision?: string } | undefined)?.decision })

test('A291: after /clear the messages, the orchestrator, the hold decision, the notes and ASCII come back, and the pull goes on', WITH, async ($, on) => {
  const INBOX = '/r/.git/skillator/team-inbox.jsonl', ORCH = '/r/.git/skillator/shift-cortana/orchestrate.json'
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n',
    [ROOT + '/skills/tickets-zordon/scripts/pending.sh']: '#!/bin/sh\n', [ROOT + '/skills/relay-morpheus/hooks/relay-morpheus.sh']: '#!/bin/sh\n', [TEAM_JS]: '',
    '/h/.claude/CLAUDE.md.skillator-hidden': '# mine\n',
    [INBOX]: '{"id":"m1","ts":"2026-12-26T10:00:00Z","from":"@asha","text":"hello"}\n{"id":"m2","ts":"2026-12-26T11:00:00Z","from":"@asha","text":"still there?"}\n',
    '/r/.git/skillator/team-inbox.read': 'm1\n', [ORCH]: '{"lead":"cc-a"}' }, { SKILLATOR_ASCII: '1' })
  w.answer = a => (a.includes('--machine') ? ran(DISK_RED) : a.includes('watchdog hold') ? ran('', 1, 'boom') : a.includes('chain decide') ? ran('HOLD 5h\n')
    : a.endsWith('graph show') ? ran(GRAPH.replace('"view"', '"poll"')) : undefined)
  await start($, clock)
  await clock.advance(4000)
  const before = kept(w)
  expect(before.messages).toHaveLength(2)
  expect(before.msgRead).toBe('m1')
  expect(before.orch).toMatchObject({ lead: 'cc-a' })
  expect(before.decision).toBe('HOLD 5h')
  expect((before.notes as string[]).map(n => n.slice(0, 22)).sort()).toEqual(['■ watchdog hold not set'.slice(0, 22), '▲ 1 stale lock, not deleted:'.slice(0, 22), '▲ ~/.claude/CLAUDE.md is hidden'.slice(0, 22)].sort())
  expect(before.ascii).toBe(true)
  await clock.advance(121_000)
  const pulls = count(w.runs, 'pull --auto')
  expect(pulls).toBeGreaterThan(1)
  clear(w)
  await clock.advance(121_000)                     // the machine, the usage and the pull have a minute timer
  expect(kept(w)).toEqual(before)
  expect(count(w.runs, 'pull --auto')).toBeGreaterThan(pulls)
  w.reads.length = w.sets.length = 0
  await clock.advance(4000)                        // unchanged ticks read and write none of them
  expect(w.reads.filter(p => p === INBOX || p === ORCH)).toEqual([])
  expect(w.sets.filter(k => (CLEARED as readonly string[]).includes(k))).toEqual([])
})
test('A291: after /clear the note that no scripts are found comes back', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n' })
  delete w.files[ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']
  await start($, clock)
  await clock.advance(4000)
  const before = w.last.notes
  expect(before).toEqual([expect.stringContaining('no disk, memory or lock facts')])
  clear(w)
  await clock.advance(61_000)
  expect(w.last.notes).toEqual(before)
})

test('A291: a failed read of the ASCII choice is tried again, and after /clear it is not read', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n' })
  w.store.ascii = true
  w.storeFails = 2                                 // the session start and the first poll
  await start($, clock)
  await clock.advance(8000)
  expect(w.storeFails).toBe(0)
  expect(w.last.ascii).toBe(true)
  clear(w)
  w.storeFails = 1
  await clock.advance(4000)
  expect(w.storeFails).toBe(1)
  expect(w.last.ascii).toBe(true)
})

test('A291: /ops ascii holds over a /clear, and a press just after it turns the choice in use', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n' }, { SKILLATOR_ASCII: '1' })
  await start($, clock)
  await clock.advance(4000)
  const press = () => $.command.run({ command: 'ops', args: 'ascii', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  await press()                                    // off, though SKILLATOR_ASCII starts it on
  expect(w.last.ascii).toBe(false)
  clear(w)
  await clock.advance(4000)
  expect(w.last.ascii).toBe(false)
  await press()
  clear(w)
  await press()                                    // before the poll saw the /clear: on -> off
  await clock.advance(4000)
  expect(w.last.ascii).toBe(false)
  expect(w.store.ascii).toBe(false)
})

test('A291: one failed read of the session id is not a /clear', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n', '/r/.git/skillator/team-inbox.jsonl': '{"id":"m1","ts":"2026-12-26T10:00:00Z","from":"@asha","text":"hello"}\n' })
  await start($, clock)
  await clock.advance(4000)
  w.sets.length = w.reads.length = 0
  w.sidFails = 1
  await clock.advance(8000)
  expect(w.sidFails).toBe(0)
  expect(w.last.sessionId).toBe('sid-1')
  expect(w.sets.filter(k => ['messages', 'ascii', 'archive', 'sessionId'].includes(k))).toEqual([])
  expect(w.reads.filter(p => p.endsWith('team-inbox.jsonl'))).toEqual([])
})

test('A291: a Teams setup form open at a /clear does not come back by itself', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n', [TEAM_JS]: '' })
  w.answer = a => (a.endsWith('graph show') ? ran(GRAPH) : undefined)
  await start($, clock)
  await clock.advance(4000)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect(w.last.setup).toMatchObject({ rev: expect.any(Number) })
  clear(w)
  await clock.advance(121_000)
  expect(w.last.setup ?? null).toBe(null)
  // A290: an answer that comes between the /clear and the next poll does not bring it back either
  const g = gate()
  w.answer = a => (a.endsWith('graph show') ? g.wait.then(() => ran(GRAPH)) : undefined)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const pressed = ui.press({ key: 'key:setup' })
  await clock.settle()
  expect(w.last.setup).toMatchObject({ rev: expect.any(Number) })
  clear(w)
  delete w.last.setup
  g.open()
  await pressed
  await clock.settle()
  expect(w.last.setup ?? null).toBe(null)
  await ui.unmount()
})

// A276: Esc over a running turn drops the queued prompt; the engine answers { drop } (it does not throw).
test('A276: a quick prompt is said sent only once it entered, and a dropped one says so', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n' })
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:dashboard' })
  await clock.settle()
  for (const [key, label] of [['quick:continue', 'continue'], ['quick:ask', 'ask']] as const) {
    const g = gate()
    w.submitGate = g.wait
    w.drop = 'the prompt was removed from the queue'
    w.toasts.length = 0
    await ui.press({ key })
    await clock.settle()
    expect(w.toasts).toEqual([`Sending: ${label}`])   // queued: not sent yet
    g.open()
    await clock.settle()
    expect(w.toasts.at(-1)).toBe(`✗ Not sent: ${label} - the prompt was removed from the queue`)
    expect(count(w.toasts, 'Sent to session')).toBe(0)
    w.drop = null
    await ui.press({ key })                          // it can be pressed again, and enters
    await clock.settle()
    expect(w.toasts.at(-1)).toBe(`✓ Sent to session: ${label}`)
    w.submitGate = Promise.reject(new Error('host gone'))   // A290: a refused one names the prompt too
    w.submitGate.catch(() => {})
    await ui.press({ key })
    await clock.settle()
    expect(w.toasts.at(-1)).toStartWith(`✗ Not sent: ${label} - `)
    w.submitGate = null
  }
  await ui.unmount()
})

test('A276: each quick word of the Dashboard and of the band is said sent only when it entered', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n' })
  await start($, clock)
  const pane = await mount($)
  await pane.press({ key: 'tab:dashboard' })
  await clock.settle()
  const band = await $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 139, scroll: { offset: 0, bodyRows: 12 }, view: {} }, viewport: { columns: 144, rows: 40 } })
  for (const [ui, prefix] of [[pane, 'quick:'], [band, 'band-quick:']] as const) for (const word of ['next', 'continue', 'resume', 'status', 'ask']) {
    for (const drop of ['the prompt was removed from the queue', null]) {
      const g = gate()
      w.submitGate = g.wait; w.drop = drop; w.toasts.length = 0; w.submits.length = 0
      await ui.press({ key: prefix + word })
      await clock.settle()
      expect([prefix + word, count(w.toasts, 'Sent to session'), w.submits.length]).toEqual([prefix + word, 0, 1])
      g.open()
      await clock.settle()
      expect(w.toasts.at(-1)).toBe(drop ? `✗ Not sent: ${word} - ${drop}` : `✓ Sent to session: ${word}`)
    }
  }
  w.submitGate = null
  await band.unmount()
  await pane.unmount()
})
