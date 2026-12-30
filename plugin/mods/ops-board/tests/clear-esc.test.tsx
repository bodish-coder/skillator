import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock, Mounted, Plugin } from 'claude-code/testing'

// A302: a form opens the board with closeOnEscape. A /clear takes the form with $.state and leaves the
// pane as it was opened, so the session check opens it once more without: the next Esc closes no board.

const SCRIPTS = ['tickets-zordon/scripts/ticket-meta.sh', 'live-friday/scripts/run-entries.sh', 'relay-morpheus/hooks/relay-morpheus.sh', 'queue-jarvis/scripts/queue.mjs', 'teams-uhura/scripts/team.mjs']
const BOARD = '# Tickets\n\n- [~] F3 — cart drawer [app: web] [owner: @vidul]\n- [ ] B1 — focus ring [app: ui]\n- [x] F1 — product grid [app: web]\n'
const RUN_JSON = JSON.stringify({ version: 1, entries: [{ id: 'npm:build', name: 'npm run build', kind: 'npm', target: 'build', args: [], command: 'npm build', cwd: '.', source: 'package.json', missing: false }] })
const RULES = ['Queue Jarvis | Priority rules', '1 rule(s).', '1  P1: app=web', 'Rules revision: ' + '5'.repeat(64)].join('\n')
const RUN = 'RUN-0001  a run                          0/2 done'
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult => ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

type World = {
  opens: Record<string, unknown>[]; closes: number; focuses: number
  isUp: boolean; escCloses: boolean                // the host's pane: open, and what its last open said of Esc
  sid: string; keys: Set<string>; gone: Set<string>
  slow: Promise<void> | null; slowed: number        // the next read of `setup` waits on it
}
function answer(argv: readonly string[]): ProcessRunResult {
  const a = argv.join(' ')
  if (a === 'git config user.email') return ran('vidul@ikran.in\n')
  if (/(^|\/)git(\.exe)?$/.test(argv[0] ?? '')) {
    if (a.endsWith('branch --show-current')) return ran('main\n')
    if (a.endsWith('rev-parse HEAD')) return ran('a'.repeat(40) + '\n')
    if (a.includes('status --porcelain')) return ran('')
    return ran('', 1, 'not in this test')
  }
  if (a.endsWith('ticket-meta.sh reconcile')) return ran('B1 [ ] -> [~]  commits name it\n')
  if (a.endsWith('ticket-meta.sh intake list')) return ran('[]')
  if (a.includes('queue.mjs') && a.endsWith('rules list')) return ran(RULES)
  if (a.endsWith('relay-morpheus.sh list')) return ran(RUN + '\n')
  if (a.includes('relay-morpheus.sh resume RUN-0001')) return ran('# RUN-0001 - a run\nbranch: run/RUN-0001-a\n')
  return ran('', 1, 'not in this test')
}
function world(on: On): [World, MockClock] {
  const w: World = { opens: [], closes: 0, focuses: 0, isUp: false, escCloses: false, sid: 'sid-1', keys: new Set(), gone: new Set(), slow: null, slowed: 0 }
  const files: Record<string, string> = { '/r/TICKETS.md': BOARD, '/r/.skillator/run.json': RUN_JSON, '/r/.skillator/team.md': '# Team\n\n- @vidul: vidul@ikran.in\n',
    '/bin/node': '', '/bin/npm': '', ...Object.fromEntries(SCRIPTS.map(s => ['/s/skills/' + s, '#!/bin/sh\n'])) }
  const at = (p: string) => files[p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { SKILLATOR_ROOT: '/s', PATH: '/bin' })
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: w.sid }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('state.set', ($, e, next) => { if (e.plugin === 'ops-board') { w.keys.add(e.key); w.gone.delete(e.key) } return next(e) })
  on('state.get', async ($, e, next) => {
    if (w.slow && e.key === 'setup') { const g = w.slow; w.slow = null; w.slowed++; await g }
    const r = await next(e)
    return r.value && e.plugin === 'ops-board' && w.gone.has(e.key) ? { value: { ...r.value, value: undefined } } : r
  })
  on('fs.stat', ($, e) => { const f = at(e.path); return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000, isLink: false } } : { deny: 'ENOENT ' + e.path } })
  on('fs.exists', ($, e) => ({ value: at(e.path) !== undefined }))
  on('fs.read', ($, e) => { const f = at(e.path); return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path } })
  on('fs.list', ($, e) => ({ deny: 'ENOENT ' + e.path }))
  on('fs.write', ($, e) => ({ deny: 'read-only: ' + e.path }))
  on('process.run', ($, e) => ({ value: answer(e.argv) }))
  on('ui.open', ($, e) => { w.opens.push(JSON.parse(JSON.stringify({ ...e, origin: undefined }))); w.isUp = true; w.escCloses = e.closeOnEscape === true; return { value: { isPlaced: true as const } } })
  on('ui.close', () => { w.closes++; w.isUp = false; return { value: undefined } })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.scroll', () => ({}))
  on('ui.focus', { plugin: '*' }, () => { w.focuses++; return {} })
  return [w, clock]
}
const CLOSER: Plugin = { name: 'closer', register(on) {
  on('command.run', { command: 'close' }, async $ => { await $.ui.close({ id: 'ops-board' }); return { text: '' } })
} }
const WITH = { plugins: [CLOSER], timeoutMs: 60_000 }
type Pane = Mounted<'terminal', 'Pane'>
const POLL = 4000

const close = ($: Engine) => $.command.run({ command: 'close', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
// Esc on the pane: the host closes it only as its last open asked, and hands back the keys otherwise.
const esc = async ($: Engine, w: World) => { if (w.isUp && w.escCloses) await close($) }
const clear = (w: World) => { w.gone = new Set(w.keys); w.sid += '+' }
const mount = ($: Engine): Promise<Pane> => $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board',
  props: { title: 'ops board', isFocused: true, bodyColumns: 96, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} } })
async function start($: Engine, on: On): Promise<[World, MockClock, Pane]> {
  const [w, clock] = world(on)
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
  const pane = await mount($)
  await clock.advance(POLL)
  return [w, clock, pane]
}

const FORMS: Record<string, string[]> = {
  'Run confirm': ['tab:run', 'entry:npm:build'],
  'Run rename': ['tab:run', 'entry:npm:build', 'run:rename'],
  assign: ['key:assign'],
  priority: ['head:~', 'focus row:F3', 'key:priority'],
  'add person': ['key:team', 'team:add'],
  intake: ['key:intake'],
  status: ['key:status'],
  decide: ['key:decide'],
  reconcile: ['key:reconcile'],
  engage: ['tab:runs', 'focus run:RUN-0001', 'key:engage'],
  diagnose: ['tab:runs', 'focus run:RUN-0001', 'key:diagnose'],
  'start run': ['tab:runs', 'key:start-run'],
  'git action': ['tab:runs', 'key:fetch'],
  'Teams setup': ['tab:priorities', 'key:setup'],
  'auto-priority': ['tab:priorities', 'priority:auto-open'],
  'priority rule': ['tab:priorities', 'rule:add'],
  'rules preview': ['tab:priorities', 'rule:preview'],
  'recently closed': ['tab:dashboard', 'insight:recent'],
}
for (const [name, keys] of Object.entries(FORMS)) test(`A302: ${name} open at a /clear - the next Esc leaves the board open`, WITH, async ($, on) => {
  const [w, clock, pane] = await start($, on)
  for (const key of keys) {
    if (key.startsWith('focus ')) { await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: key.slice(6), origin: { kind: 'person' } }); await pane.redraw() }
    else await pane.press({ key })
    await clock.settle()
  }
  expect(w.escCloses).toBe(true)                   // the form is up
  w.opens.length = w.focuses = 0
  clear(w)
  await clock.advance(POLL)
  await esc($, w)
  expect(w.closes).toBe(0)
  expect(w.isUp).toBe(true)
  expect(w.opens).toEqual([{ id: 'ops-board', title: 'ops board' }])   // once; no focus, place or size asked
  expect(w.focuses).toBe(0)
  clear(w)                                         // no form now: nothing to repair
  await clock.advance(POLL)
  expect(w.opens).toHaveLength(1)
  await pane.unmount()
})

test('A302: a /clear with no form open, or after a form was cancelled, opens nothing', WITH, async ($, on) => {
  const [w, clock, pane] = await start($, on)
  w.opens.length = 0
  clear(w)
  await clock.advance(POLL)
  expect(w.opens).toEqual([])
  await pane.press({ key: 'key:assign' })
  await esc($, w)                                  // the form's Cancel
  expect(w.closes).toBe(0)
  await pane.redraw()
  w.opens.length = 0
  clear(w)
  await clock.advance(POLL)
  expect(w.opens).toEqual([])
  await pane.unmount()
})

test('A302: a closed board stays closed over a /clear', WITH, async ($, on) => {
  const [w, clock, pane] = await start($, on)
  await close($)
  expect(w.isUp).toBe(false)
  w.opens.length = 0
  clear(w)
  await clock.advance(POLL)
  expect(w.opens).toEqual([])
  // closed between the /clear and the poll, with a form's Esc still on the pane
  await pane.press({ key: 'key:assign' })
  expect(w.escCloses).toBe(true)
  w.opens.length = 0
  clear(w)
  await close($)
  expect(w.isUp).toBe(false)
  await clock.advance(POLL)
  expect(w.opens).toEqual([])
  await pane.unmount()
})

for (const [name, keys] of [['assign', ['key:assign']], ['Teams setup', ['tab:priorities', 'key:setup']]] as const) test(`A302: ${name} opened between the /clear and the poll keeps its Esc`, WITH, async ($, on) => {
  const [w, clock, pane] = await start($, on)
  await pane.press({ key: 'key:status' })
  clear(w)
  await pane.redraw()
  for (const key of keys) await pane.press({ key })
  w.opens.length = 0
  await clock.advance(POLL)
  expect(w.opens).toEqual([])
  expect(w.escCloses).toBe(true)
  await esc($, w)                                  // its Cancel
  expect(w.closes).toBe(0)
  await pane.unmount()
})

test('A302: a form opened while the session check looks for one keeps its Esc', WITH, async ($, on) => {
  const [w, clock, drawn] = await start($, on)
  await drawn.press({ key: 'key:status' })
  await drawn.unmount()                            // no draw: the next read of `setup` is the check's, its last
  clear(w)
  let go = () => {}
  w.slow = new Promise<void>(res => { go = res })
  await clock.advance(2000)
  expect(w.slowed).toBe(1)
  const pane = await mount($)
  await pane.press({ key: 'key:assign' })
  await pane.redraw()
  go()
  await clock.advance(POLL)
  expect(w.escCloses).toBe(true)
  await pane.unmount()
})

test('A290: Esc cancels Teams setup and the next Esc leaves the board open; /ops over the open form keeps its Esc', WITH, async ($, on) => {
  const [w, , pane] = await start($, on)
  for (const key of FORMS['Teams setup']!) await pane.press({ key })
  await $.command.run({ command: 'ops', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  expect(w.escCloses).toBe(true)
  await esc($, w)
  expect(w.closes).toBe(0)
  expect(w.escCloses).toBe(false)
  await pane.unmount()
})
