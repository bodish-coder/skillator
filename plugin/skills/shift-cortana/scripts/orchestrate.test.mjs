// F279 T7: the orchestrator - election, ticket and Relay-stage assignment, the rate-limited tick.
// Pure functions and tick(deps) with fakes only: no session, no window, no real CLI.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { elect, participants, plan, planRun, staleAssignments, tick, parseBoard, relayArgv, mergeOrch, leadOf } from './orchestrate.mjs'
import { main, relayCommand } from './shift.mjs'

const SHIFT = fileURLToPath(new URL('./shift.mjs', import.meta.url))
const dirs = { a: '/p/a', b: '/p/b', c: '/p/c' }
const profiles = Object.entries(dirs).map(([name, dir]) => ({ name, dir, cli: 'claude' }))
const q = (five, seven) => ({ five, seven, src: 'x', known: true })
const quotaOf = m => Object.fromEntries(Object.entries(m).map(([k, v]) => [dirs[k], q(...v)]))
const rec = (k, extra = {}) => ({ code: 'cc-' + k, state: 'live', ticket: null, profile_dir: dirs[k], owner: '@o', ...extra })

test('elect: lowest code among participants; none -> null', () => {
  assert.equal(elect([{ code: 'cx-b1' }, { code: 'cc-zz' }, { code: 'cc-a0' }]), 'cc-a0')
  assert.equal(elect([]), null)
})

test('participants: same verified owner and resolvable profile only', () => {
  const live = [rec('a'), rec('b', { owner: '@other' }), rec('c', { profile_dir: '/p/unknown' }), { ...rec('a'), code: 'cc-d', owner: '-' }, { ...rec('a'), code: 'cc-e', state: 'ended' }]
  assert.deepEqual(participants(live, 'cc-a', '@o', profiles).map(r => r.code), ['cc-a'])
  assert.deepEqual(participants(live, 'cc-a', '-', profiles), [], 'an unverified owner has no participants')
})

test('plan over three fake sessions assigns to the most headroom; one per target per tick', () => {
  const board = parseBoard('- [ ] F1 - one\n- [ ] F2 - two\n')
  const parts = [rec('a'), rec('b'), rec('c')]
  const quota = quotaOf({ a: [80, 80], b: [10, 10], c: [30, 40] })
  assert.deepEqual(plan(['F1', 'F2'], board, parts, quota, 85), [{ id: 'F1', to: 'cc-b' }, { id: 'F2', to: 'cc-c' }])
  assert.deepEqual(plan(['F1', 'F2', 'F1'], board, [rec('b')], quota, 85), [{ id: 'F1', to: 'cc-b' }])
})

test('plan skips worked, started, other-owner and already-assigned tickets', () => {
  const board = parseBoard([
    '- [ ] F1 - worked [working: @cc-z]', '- [~] F2 - started', '- [ ] F3 - theirs [owner: @x]',
    '- [ ] F4 - assigned', '- [ ] F5 - mine [owner: @o]', '- [ ] F6 - busy target', '',
  ].join('\n'))
  const parts = [rec('a'), rec('b', { ticket: 'F9' }), rec('c')]
  const quota = quotaOf({ a: [10, 10], b: [0, 0], c: [20, 20] })
  assert.deepEqual(plan(['F1', 'F2', 'F3', 'F4', 'F5', 'F7'], board, parts, quota, 85, { F4: { to: 'cc-c' } }), [{ id: 'F5', to: 'cc-a' }])
  // a participant with a [working:] row is not idle
  const b2 = parseBoard('- [ ] F5 - mine\n- [~] F8 - x [working: @cc-a]\n')
  assert.deepEqual(plan(['F5'], b2, [rec('a'), rec('c')], quota, 85), [{ id: 'F5', to: 'cc-c' }])
})

test('planRun: NEXT stages to idle participants by headroom; never to the driver; one per target; already-assigned skipped', () => {
  const next = ['NEXT 66 AAAB', 'NEXT 67 AAAC', 'IDLE 68 assigned @cc-c']
  const parts = [rec('a'), rec('b'), rec('c')]
  const quota = quotaOf({ a: [10, 10], b: [20, 20], c: [5, 5] })
  assert.deepEqual(planRun(next, { 68: 'cc-c' }, parts, quota, 85, 'cc-a'), [{ stage: 66, to: 'cc-b' }])
})

// ---- F306a: leadOf (the owner-pinned election decision; the pin is never mutated here)
test('leadOf: a pinned live participant under threshold leads; no fallback', () => {
  const parts = [rec('a'), rec('b'), rec('c')], quota = quotaOf({ a: [50, 50], b: [70, 70], c: [30, 30] })
  assert.deepEqual(leadOf({ lead: 'cc-b' }, parts, quota, 85), { code: 'cc-b', pinned: true, reason: null, pin: 'cc-b', to: 'cc-b' })
})

test('leadOf: a pinned session that is gone falls back to auto, reason gone, pin reported', () => {
  const parts = [rec('a'), rec('b'), rec('c')], quota = quotaOf({ a: [50, 50], b: [70, 70], c: [30, 30] })
  assert.deepEqual(leadOf({ lead: 'cc-z' }, parts, quota, 85), { code: 'cc-a', pinned: true, reason: 'gone', pin: 'cc-z', to: 'cc-a' })
})

test('leadOf: a pinned session over threshold falls back to auto, reason usage NN%', () => {
  const parts = [rec('a'), rec('b'), rec('c')]
  const q2 = quotaOf({ a: [50, 50], b: [90, 90], c: [30, 30] })   // b worst 90 > max 85: headroom < 0
  const r = leadOf({ lead: 'cc-b' }, parts, q2, 85)
  assert.match(r.reason, /^usage \d+%$/)
  assert.equal(r.reason, 'usage 90%')
  assert.equal(r.code, 'cc-a')
  assert.equal(r.pin, 'cc-b')
})

test('leadOf: no pin (cleared / old file) is pure auto election', () => {
  const parts = [rec('a'), rec('b'), rec('c')], quota = quotaOf({ a: [50, 50], b: [70, 70], c: [30, 30] })
  assert.deepEqual(leadOf({}, parts, quota, 85), { code: elect(parts), pinned: false, reason: null, pin: null, to: elect(parts) })
  assert.equal(leadOf(null, parts, quota, 85).code, elect(parts))
})

// ---- tick with fakes
function fakes(o = {}) {
  const calls = [], state = { orch: o.orch ?? { v: 1, pool: { tickets: ['F1', 'F2'] }, assigned: {}, quota: {} }, stampAge: o.stampAge ?? null, touched: 0 }
  const deps = {
    me: o.me ?? 'cc-a', owner: '@o', teamFile: o.teamFile ?? true,
    now: () => Date.parse('2026-12-14T12:00:00Z'),
    stampAge: () => state.stampAge, touchStamp: () => { state.touched++; state.stampAge = 0 },
    live: () => o.live ?? [rec('a'), rec('b'), rec('c')],
    profiles: () => profiles,
    readProfile: async p => quotaOf(o.quota ?? { a: [50, 50], b: [10, 10], c: [30, 30] })[p.dir],
    readOrch: () => state.orch, writeOrch: x => { state.orch = x },
    board: () => o.board ?? '- [ ] F1 - one\n- [ ] F2 - two\n',
    ticketMeta: args => { calls.push(['tm', ...args]); return (o.tm ?? (() => ({ code: 0, out: '', err: '' })))(args) },
    sendPeer: (to, kind, { ticket = null, text }) => { calls.push(['send', to, kind, ticket, text]); return 'm' + calls.length },
    relay: args => { calls.push(['relay', ...args]); return (o.relay ?? (() => ({ code: 0, out: '', err: '' })))(args) },
    log: () => {},
  }
  return { deps, calls, state }
}

test('non-orchestrator tick does nothing', async () => {
  const { deps, calls, state } = fakes({ me: 'cc-b' })
  assert.deepEqual(await tick(deps), [])
  assert.deepEqual(calls, [])
  assert.deepEqual(state.orch.assigned, {})
})

test('orchestrator tick: claim/start/handoff then peers send, in that order; refusal skips the ticket', async () => {
  const { deps, calls, state } = fakes({ tm: a => (a[0] === 'start' && a[1] === 'F2' ? { code: 2, out: '', err: 'REFUSED: taken' } : { code: 0, out: '', err: '' }) })
  const out = await tick(deps)
  assert.deepEqual(calls.slice(0, 4).map(c => c.slice(0, 3)), [['tm', 'claim', 'F1'], ['tm', 'start', 'F1'], ['tm', 'handoff', 'F1'], ['send', '@cc-b', 'handoff']])
  assert.deepEqual(calls[2], ['tm', 'handoff', 'F1', 'cc-b'])
  assert.equal(calls[3][3], 'F1')
  assert.match(calls[3][4], /^orchestrator @cc-a: F1 is on your queue \(\[working: @cc-b\]\); start with ticket-meta start F1$/)
  assert.deepEqual(calls.slice(4).map(c => c.slice(0, 3)), [['tm', 'claim', 'F2'], ['tm', 'start', 'F2']], 'F2 refused at start: no handoff, no send')
  assert.deepEqual(Object.keys(state.orch.assigned), ['F1'])
  assert.equal(out.length, 1)
  // owned by the owner: no claim; no team file: no claim
  const f2 = fakes({ board: '- [ ] F1 - one [owner: @o]\n', orch: { v: 1, pool: { tickets: ['F1'] }, assigned: {}, quota: {} } })
  await tick(f2.deps)
  assert.deepEqual(f2.calls[0].slice(0, 2), ['tm', 'start'])
})

const STATUS = (driver, extra = '') => [
  'owner: @o', '## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|',
  '| 66 | AAAB a |   | - | - | - |', '| 67 | AAAC b |   | - | - | - |', extra,
  '## Chain', `driver: ${driver} 2026-12-14T11:59Z     hold: -     mode: workflow`, '### AAAB - stage 66 - a', 'prompt: |', '### AAAC - stage 67 - b', 'prompt: |',
].join('\n')
function runFakes(o = {}) {
  return fakes({
    orch: { v: 1, pool: { run: 'RUN-0012' }, assigned: {}, quota: {} },
    relay: o.relay ?? (a => {
      if (a[1] === 'chain' && a[2] === 'next') return { code: 0, out: 'NEXT 66 AAAB\nNEXT 67 AAAC\n', err: '' }
      if (a[1] === 'status') return { code: 0, out: STATUS('@cc-a').split('## Chain')[0], err: '' }
      if (a[1] === 'chain' && a[2] === 'status') return { code: 0, out: '## Chain' + STATUS('@cc-a').split('## Chain')[1], err: '' }
      if (a[1] === 'chain' && a[2] === 'assign') return o.assign?.(a) ?? { code: 0, out: `ASSIGNED ${a[3]} ${a[5]}`, err: '' }
      return { code: 0, out: '', err: '' }
    }),
    ...o,
  })
}

test('run tick: chain assign then peers note, in that order; assign refused (exit 2) -> skipped, no note', async () => {
  const { deps, calls, state } = runFakes({ assign: a => (a[3] === '67' ? { code: 2, out: '', err: 'REFUSED: already assigned' } : null) })
  await tick(deps)
  const writes = calls.filter(c => c[0] === 'send' || (c[0] === 'relay' && c[2] === 'chain' && ['assign', 'unassign'].includes(c[3])))
  assert.deepEqual(writes.map(c => c.slice(0, 5)), [
    ['relay', 'RUN-0012', 'chain', 'assign', '66'], ['send', '@cc-b', 'note', null, writes[1][4]], ['relay', 'RUN-0012', 'chain', 'assign', '67']])
  assert.deepEqual(writes[0], ['relay', 'RUN-0012', 'chain', 'assign', '66', '--to', '@cc-b', '--by', '@cc-a'])
  assert.equal(writes[1][4], 'orchestrator @cc-a: RUN-0012 stage 66 is assigned to you. Check: relay-morpheus.sh RUN-0012 chain status. Start: relay-morpheus.sh RUN-0012 chain dispatch 66 --driver @cc-b (it works in its own stage worktree). When committed: send @cc-a reply --re <this id> --text "stage 66 ready <sha>".')
  assert.deepEqual(state.orch.assigned, { 'RUN-0012:66': { to: 'cc-b', at: state.orch.assigned['RUN-0012:66'].at } })
})

test('stale assignee (not live, heartbeat > 20 min) -> chain unassign --why stale, then reassignable next tick', async () => {
  const text = STATUS('@cc-a').replace('| 66 | AAAB a |   | - | - | - |', '| 66 | AAAB a | ~ | - | 2026-12-14T11:10Z | - |').replace('### AAAB - stage 66 - a', '### AAAB - stage 66 - a\nassigned: @cc-gone 2026-12-14T11:00Z')
  assert.deepEqual(staleAssignments(text, [rec('a'), rec('b')], Date.parse('2026-12-14T12:00:00Z')), [66])
  assert.deepEqual(staleAssignments(text, [rec('a'), { ...rec('b'), code: 'cc-gone' }], Date.parse('2026-12-14T12:00:00Z')), [], 'live assignee: kept')
  const fresh = text.replace('2026-12-14T11:10Z', '2026-12-14T11:55Z')
  assert.deepEqual(staleAssignments(fresh, [rec('a')], Date.parse('2026-12-14T12:00:00Z')), [], 'fresh heartbeat: kept')
  const { deps, calls } = runFakes({
    relay: a => {
      if (a[1] === 'chain' && a[2] === 'next') return { code: 0, out: 'NEXT 67 AAAC\nIDLE 66 inflight assigned @cc-gone\n', err: '' }
      if (a[1] === 'status') return { code: 0, out: text.split('## Chain')[0], err: '' }
      if (a[1] === 'chain' && a[2] === 'status') return { code: 0, out: '## Chain' + text.split('## Chain')[1], err: '' }
      return { code: 0, out: '', err: '' }
    },
  })
  await tick(deps)
  const un = calls.find(c => c[3] === 'unassign')
  assert.deepEqual(un, ['relay', 'RUN-0012', 'chain', 'unassign', '66', '--by', '@cc-a', '--why', 'stale'])
  assert.ok(!calls.some(c => c[3] === 'assign' && c[4] === '66'), 'not reassigned in the same tick')
})

test('the run tick never calls chain dispatch, chain merge or stage', async () => {
  const { deps, calls } = runFakes()
  await tick(deps)
  const verbs = new Set(calls.filter(c => c[0] === 'relay').map(c => (c[2] === 'chain' ? c[3] : c[2])))
  for (const v of verbs) assert.ok(['next', 'status', 'assign', 'unassign'].includes(v), v)
})

test('tick is rate-limited by tick.stamp (120 s)', async () => {
  const young = fakes({ stampAge: 60e3 })
  assert.deepEqual(await tick(young.deps), [])
  assert.equal(young.state.touched, 0); assert.deepEqual(young.calls, [])
  const old = fakes({ stampAge: 121e3 })
  await tick(old.deps)
  assert.equal(old.state.touched, 1); assert.ok(old.calls.length > 0)
})

test('relayArgv maps the sh verbs onto relay-morpheus.ps1 flags', () => {
  assert.deepEqual(relayArgv(['RUN-0012', 'chain', 'assign', '66', '--to', '@cc-b', '--by', '@cc-a'], 'ps1'),
    ['-Id', 'RUN-0012', '-Mode', 'chain', '-Action', 'assign', '-N', '66', '-To', '@cc-b', '-By', '@cc-a'])
  assert.deepEqual(relayArgv(['RUN-0012', 'chain', 'next', '--assignable'], 'ps1'), ['-Id', 'RUN-0012', '-Mode', 'chain', '-Action', 'next', '-Assignable'])
  assert.deepEqual(relayArgv(['RUN-0012', 'status'], 'ps1'), ['-Id', 'RUN-0012', '-Mode', 'status'])
  assert.deepEqual(relayArgv(['RUN-0012', 'status'], 'sh'), ['RUN-0012', 'status'])
})

// ---- CLI: orchestrate on|add|drop|off|status
function repo(t) {
  const d = mkdtempSync(join(tmpdir(), 'orch-')); t.after(() => rmSync(d, { recursive: true, force: true }))
  spawnSync('git', ['init', '-q', d])
  return d
}
async function cli(cwd, argv, deps = {}) {
  let out = '', err = ''
  const code = await main(argv, { env: { ...process.env, SKILLATOR_SESSION: '@cc-a' }, cwd, stdout: s => { out += s }, stderr: s => { err += s } }, deps)
  return { code, out, err }
}
const orchFile = d => join(d, '.git', 'skillator', 'shift-cortana', 'orchestrate.json')

test('orchestrate on needs ticket ids or --run; both -> refused; off deletes the file', async (t) => {
  const d = repo(t)
  const none = await cli(d, ['orchestrate', 'on'])
  assert.equal(none.code, 2); assert.match(none.err, /name the tickets or --run RUN-x/)
  const both = await cli(d, ['orchestrate', 'on', 'F1', '--run', 'RUN-0012'])
  assert.equal(both.code, 2); assert.ok(!existsSync(orchFile(d)))
  const bad = await cli(d, ['orchestrate', 'on', 'F1', 'rm -rf'])
  assert.equal(bad.code, 2)
  const on = await cli(d, ['orchestrate', 'on', 'F1', 'F2', 'F1'])
  assert.equal(on.code, 0, on.err)
  assert.deepEqual(JSON.parse(readFileSync(orchFile(d), 'utf8')).pool, { tickets: ['F1', 'F2'] })
  assert.equal((await cli(d, ['orchestrate', 'add', 'F3'])).code, 0)
  assert.equal((await cli(d, ['orchestrate', 'drop', 'F1'])).code, 0)
  assert.deepEqual(JSON.parse(readFileSync(orchFile(d), 'utf8')).pool, { tickets: ['F2', 'F3'] })
  assert.match((await cli(d, ['orchestrate', 'status'])).out, /pool: F2 F3/)
  assert.equal((await cli(d, ['orchestrate', 'off'])).code, 0)
  assert.ok(!existsSync(orchFile(d)))
})

test('orchestrate on --run refuses a run owned by another handle or with no ## Chain', async (t) => {
  const d = repo(t)
  const relayOf = (owner, chain) => a => (a[1] === 'status' ? { code: 0, out: (owner ? `owner: ${owner}\n` : '') + '## Stages\n', err: '' }
    : a[1] === 'chain' ? { code: 0, out: chain ? '## Chain\ndriver: -     hold: -     mode: workflow\n' : '', err: '' } : { code: 1, out: '', err: 'x' })
  const other = await cli(d, ['orchestrate', 'on', '--run', 'RUN-0012'], { relay: relayOf('@h', true), owner: '@o' })
  assert.equal(other.code, 2); assert.match(other.err, /RUN-0012 belongs to @h/)
  const noChain = await cli(d, ['orchestrate', 'on', '--run', 'RUN-0012'], { relay: relayOf('@o', false), owner: '@o' })
  assert.equal(noChain.code, 2); assert.match(noChain.err, /no ## Chain/)
  const badId = await cli(d, ['orchestrate', 'on', '--run', 'RUN-12x'], { relay: relayOf(null, true), owner: '@o' })
  assert.equal(badId.code, 2)
  const ok = await cli(d, ['orchestrate', 'on', '--run', 'RUN-0012'], { relay: relayOf(null, true), owner: '@o' })
  assert.equal(ok.code, 0, ok.err)
  assert.deepEqual(JSON.parse(readFileSync(orchFile(d), 'utf8')).pool, { run: 'RUN-0012' })
  assert.equal((await cli(d, ['orchestrate', 'add', 'F1'])).code, 2, 'add is for a ticket pool only')
})

test('shift.mjs tick with no orchestrate.json is silent and writes nothing', (t) => {
  const d = repo(t)
  const r = spawnSync(process.execPath, [SHIFT, 'tick'], { cwd: d, encoding: 'utf8', env: { ...process.env, SKILLATOR_SESSION: '@cc-a' } })
  assert.equal(r.status, 0); assert.equal(r.stdout, '')
  assert.ok(!existsSync(join(d, '.git', 'skillator', 'shift-cortana', 'tick.stamp')))
  mkdirSync(join(d, '.git', 'skillator', 'shift-cortana'), { recursive: true })
  writeFileSync(orchFile(d), JSON.stringify({ v: 1, pool: { tickets: ['F1'] }, assigned: {}, quota: {} }))
  const r2 = spawnSync(process.execPath, [SHIFT, 'tick'], { cwd: d, encoding: 'utf8', env: { ...process.env, SKILLATOR_SESSION: '@cc-a' } })
  assert.equal(r2.status, 0); assert.equal(r2.stdout, '')
  assert.ok(existsSync(join(d, '.git', 'skillator', 'shift-cortana', 'tick.stamp')), 'the tick stamps even with no participants')
})

// ---- verify findings (held verify of T7)
test('HIGH: realDeps.relay goes through relayCommand - on win32 the ps1 flag form, never sh positionals', () => {
  const [cmd, argv] = relayCommand(['RUN-0012', 'chain', 'drive', '--driver', '@cc-b', '--from', '@cc-a'], 'win32', 'C:/ps.exe')
  assert.equal(cmd, 'C:/ps.exe')
  assert.deepEqual(argv.slice(-10), ['-Id', 'RUN-0012', '-Mode', 'chain', '-Action', 'drive', '-Driver', '@cc-b', '-From', '@cc-a'])
  assert.match(argv[argv.indexOf('-File') + 1], /relay-morpheus\.ps1$/)
  const [c2, a2] = relayCommand(['RUN-0012', 'status'], 'linux', null)
  assert.equal(c2, 'sh'); assert.deepEqual(a2.slice(1), ['RUN-0012', 'status'])
  assert.doesNotMatch(readFileSync(SHIFT, 'utf8'), /script\(RELAY\b/, 'no relay call bypasses relayCommand')
})

test('M1: tick writes only the fields it owns; mergeOrch keeps a concurrent add/drop pool', async () => {
  const { deps } = fakes()
  let written = null; deps.writeOrch = x => { written = x }
  await tick(deps)
  assert.deepEqual(Object.keys(written).sort(), ['assigned', 'fallback', 'quota', 'seen'])
  const cur = { v: 1, pool: { tickets: ['F1', 'F2', 'F3'] }, assigned: { F9: { to: 'cc-x', at: 't' } }, quota: {} }
  const m = mergeOrch(cur, { assigned: { F1: { to: 'cc-b', at: 't2' } }, quota: { k: 1 } })
  assert.deepEqual(m.pool, { tickets: ['F1', 'F2', 'F3'] })
  assert.deepEqual(Object.keys(m.assigned).sort(), ['F1', 'F9'])
  assert.equal(mergeOrch(null, { assigned: {}, quota: {} }), null, 'orchestrate off meanwhile: nothing written')
})

test('M2: the stage message names the driver after the assign (the assigner took a stale one)', async () => {
  const { deps, calls } = runFakes({
    relay: a => {
      const t = STATUS('@cc-old')
      if (a[1] === 'chain' && a[2] === 'next') return { code: 0, out: 'NEXT 66 AAAB\n', err: '' }
      if (a[1] === 'status') return { code: 0, out: t.split('## Chain')[0], err: '' }
      if (a[1] === 'chain' && a[2] === 'status') return { code: 0, out: '## Chain' + t.split('## Chain')[1], err: '' }
      return { code: 0, out: 'ASSIGNED', err: '' }
    },
  })
  await tick(deps)
  const note = calls.find(c => c[0] === 'send')
  assert.match(note[4], /When committed: send @cc-a reply/)
})

test('L4: planRun - a participant holding a [working:] row is not idle', () => {
  const parts = [rec('b'), rec('c')]
  const quota = quotaOf({ b: [10, 10], c: [50, 50] })
  const board = parseBoard('- [~] F8 - x [working: @cc-b]\n')
  assert.deepEqual(planRun(['NEXT 66 X'], {}, parts, quota, 85, 'cc-a', board), [{ stage: 66, to: 'cc-c' }])
})

test('L6: staleAssignments skips landed stages', () => {
  const text = STATUS('@cc-a').replace('| 66 | AAAB a |   | - | - | - |', '| 66 | AAAB a | x | - | 2026-12-14T10:00Z | abc1234 |').replace('### AAAB - stage 66 - a', '### AAAB - stage 66 - a\nassigned: @cc-gone 2026-12-14T09:00Z')
  assert.deepEqual(staleAssignments(text, [rec('a')], Date.parse('2026-12-14T12:00:00Z')), [])
})

// ---- F306a: the tick keeps the pin across a fallback, and logs the fallback once per reason-change
test('tick: the pin survives a fallback (tick never writes lead) and the route-around line is emitted', async () => {
  // cc-z is pinned but not in the live set -> 'gone'; me (cc-a) is the effective auto lead.
  let file = { v: 1, pool: { tickets: [] }, assigned: {}, quota: {}, lead: 'cc-z', lead_by: '@cc-a', lead_at: 't0' }
  const h = fakes({ live: [rec('a'), rec('b')] })
  h.deps.readOrch = () => file
  h.deps.writeOrch = x => { const m = mergeOrch(file, x); if (m) file = m }
  const out1 = await tick(h.deps)
  assert.equal(file.lead, 'cc-z', 'the owner pin is never cleared by a transient fallback')
  assert.equal(file.lead_by, '@cc-a')
  assert.ok(out1.some(l => l === 'orchestrate: lead @cc-z unavailable (gone) -> auto @cc-a'), out1.join('|'))
  assert.deepEqual(file.fallback, { pin: 'cc-z', to: 'cc-a', reason: 'gone', at: file.fallback.at })
  // a second tick with the same reason does not re-log (the change-guard); pin still kept
  h.state.stampAge = 200e3
  const out2 = await tick(h.deps)
  assert.ok(!out2.some(l => /unavailable/.test(l)), 'same (pin,to,reason) is logged once, not every tick')
  assert.equal(file.lead, 'cc-z')
})

test('tick: when the pin recovers (leads again) the fallback marker is cleared', async () => {
  // cc-b is pinned, live and under threshold -> it is the lead; me (cc-a) is NOT the lead, so I
  // only write the seen snapshot and never touch fallback.
  let file = { v: 1, pool: { tickets: [] }, assigned: {}, quota: {}, lead: 'cc-b', fallback: { pin: 'cc-b', to: 'cc-a', reason: 'gone', at: 't' } }
  const h = fakes({ me: 'cc-a', live: [rec('a'), rec('b')], quota: { a: [50, 50], b: [10, 10], c: [30, 30] } })
  h.deps.readOrch = () => file
  h.deps.writeOrch = x => { const m = mergeOrch(file, x); if (m) file = m }
  const out = await tick(h.deps)
  assert.deepEqual(out, [], 'a non-lead session assigns nothing')
  assert.equal(file.lead, 'cc-b')
  assert.ok(file.seen['cc-b'], 'the seen snapshot is written every tick')
  // the lead (cc-b) running its own tick clears the stale fallback marker
  let fileB = { v: 1, pool: { tickets: [] }, assigned: {}, quota: {}, lead: 'cc-b', fallback: { pin: 'cc-b', to: 'cc-a', reason: 'gone', at: 't' } }
  const hb = fakes({ me: 'cc-b', live: [rec('a'), rec('b')], quota: { a: [50, 50], b: [10, 10], c: [30, 30] } })
  hb.deps.readOrch = () => fileB
  hb.deps.writeOrch = x => { const m = mergeOrch(fileB, x); if (m) fileB = m }
  await tick(hb.deps)
  assert.equal(fileB.fallback, null, 'the effective lead clears the marker when the pin leads again')
})
