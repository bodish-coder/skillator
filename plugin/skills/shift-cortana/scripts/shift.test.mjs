// F279 T5: the handover state machine (step over injected deps) and the CLI. Every dep is
// an in-memory fake: no real session, window, CLI or peer file is touched by the unit tests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, utimesSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { step, run, STATES, FINAL, main, newJob, takeDirLock, realDeps } from './shift.mjs'
import { TERMS } from './sequence.mjs'

const H = '/h'
const PW = { kind: 'profile', name: 'work', cli: 'claude', dir: '/h/.claude-work' }
const PX = { kind: 'profile', name: 'codex-w', cli: 'codex', dir: '/h/.codex-w' }
const PA = { kind: 'profile', name: 'claude', cli: 'claude', dir: '/h/.claude' }   // the from-session's own profile
const Q = { known: true, five: 10, seven: 20 }, HOT = { known: true, five: 10, seven: 97 }, UNK = { known: false, five: null, seven: null }
const live = (code, extra = {}) => ({ code, sid: 'sid-' + code, host: 'claude', owner: '@sher', ticket: null, state: 'live', profile_dir: PW.dir, ...extra })

// a profile lock is keyed by its dir, a live-peer lock by its code
const lk = p => p.dir ?? 'peer:' + p.code
// a fake world; `calls` records every side effect in order
function world(o = {}) {
  const calls = []
  let t = 0
  const lives = new Map((o.peers ?? []).map(p => [p.code, p]))
  const rows = { F1: { owner: null, working: 'cc-aaaa' }, ...(o.rows ?? {}) }
  const locks = new Set(o.locked ?? [])
  const bus = []
  let n = 0
  const deps = {
    now: () => t, sleep: async ms => { t += ms; o.onSleep?.(t, lives, bus) },
    log: l => calls.push('log ' + l),
    livePeers: () => [...lives.values()],
    readLive: code => lives.get(code) ?? null,
    ownerOf: rec => rec.owner,
    profiles: () => [PA, PW, PX],
    sequence: () => o.sequence ?? [PW, PX],
    readProfile: async p => { calls.push('quota ' + p.name); return (o.quota ?? {})[p.dir] ?? Q },
    held: () => !!o.held,
    lock: {
      take: p => { if (locks.has(lk(p))) return false; locks.add(lk(p)); calls.push('lock ' + (p.name ?? '@' + p.code)); return true },
      release: p => { if (locks.delete(lk(p))) calls.push('unlock ' + (p.name ?? '@' + p.code)) },
      mark: (p, job, code) => calls.push(`mark ${p.name} ${code}`),
      has: p => locks.has(lk(p)),
    },
    busy: code => Object.values(rows).some(r => r.working === code),
    launch: async (p, job) => {
      calls.push('launch ' + p.name)
      const r = o.launch?.(p, job, lives)
      if (r instanceof Error) throw r
      const code = r?.code ?? (p.cli === 'claude' ? 'cc-b' + p.name.slice(0, 3) : 'cx-b' + p.name.slice(-3))
      if (!o.noShow?.includes(p.name)) lives.set(code, live(code, { profile_dir: p.dir }))
      return { code, sid: 'sid-' + code, how: r?.how ?? 'window', via: r?.via ?? 'fake', note: r?.note ?? null, resume: `CLAUDE_CONFIG_DIR=${p.dir} claude --resume sid-${code}`, script: '/g/1.cmd' }
    },
    row: id => rows[id] ?? null,
    ticketMeta: (args) => {
      calls.push(args.join(' '))
      const r = o.ticketMeta?.(args)
      if (r) return r
      if (args[0] === 'handoff') rows[args[1]] = { ...rows[args[1]], working: args[2] }
      if (args[0] === 'claim') rows[args[1]] = { ...rows[args[1]], owner: '@sher' }
      return { code: 0, out: '', err: '' }
    },
    relay: args => { calls.push('relay ' + args.join(' ')); return o.relay?.(args) ?? { code: 0, out: '', err: '' } },
    sendPeer: (to, kind, { ticket = null } = {}) => {
      const id = `p-${++n}`
      calls.push(`send ${to} ${kind}${ticket ? ' ' + ticket : ''}`)
      if (!o.noAccept) bus.push({ id: 'r' + n, from: to, kind: 'reply', re: id, text: 'accepted' })
      return id
    },
    scanBus: () => bus,
    endPeer: () => calls.push('end'),
    teamSay: text => { calls.push('team ' + text); return o.teamOut === false ? 'offer not sent: teams outbound not set up' : 'offered' },
    wake: (runId, handoff) => { calls.push(`wake ${runId} ${handoff}`); return !!o.wakeArmed },
  }
  return { deps, calls, lives, rows, locks, bus }
}
const job0 = (o = {}) => newJob({ from: 'cc-aaaa', owner: '@sher', repo: '/r', handoff: '/r/docs/h.md', run: null, tickets: ['F1'], mode: 'full', to_fixed: null, from_dir: PA.dir, now: 0, ...o })
const env0 = { SKILLATOR_SHIFT_PRESENCE_S: '180', SKILLATOR_SHIFT_ACCEPT_S: '300' }

test('STATES and FINAL', () => {
  assert.deepEqual(STATES, ['ARMED', 'PICK', 'LAUNCH', 'PRESENCE', 'BOARD', 'SEND', 'ACCEPT', 'DONE', 'UNCONFIRMED', 'FAILED'])
  assert.deepEqual([...FINAL], ['DONE', 'UNCONFIRMED', 'FAILED'])
})

test('PICK prefers an idle live peer with headroom over launching', async () => {
  const w = world({ peers: [live('cc-aaaa', { profile_dir: PA.dir }), live('cc-pppp', { profile_dir: PX.dir }), live('cc-busy', { ticket: 'F9', profile_dir: PX.dir }), live('cc-othr', { owner: '@asha', profile_dir: PX.dir })] })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'DONE'); assert.equal(j.target.kind, 'peer'); assert.equal(j.target.code, 'cc-pppp')
  assert.ok(!w.calls.some(c => c.startsWith('launch')))
  assert.match(j.result, /^shift: handed F1 to @cc-pppp \(live peer\)$/m)
})

test('PICK walks the sequence; unknown quota skipped; own profile skipped', async () => {
  const w = world({ sequence: [PA, PW, PX], quota: { [PW.dir]: UNK } })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'DONE'); assert.equal(j.target.name, 'codex-w')
  assert.deepEqual(j.attempts.map(a => [a.name, a.result]), [['claude', 'own profile'], ['work', 'quota unknown'], ['codex-w', 'handed']])
  assert.ok(!w.calls.includes('launch work') && !w.calls.includes('launch claude'))
  assert.ok(!w.calls.includes('quota claude'))
})

test('PICK: a profile over the max is ineligible; a live peer over the max is not a target', async () => {
  const w = world({ peers: [live('cc-pppp', { profile_dir: PW.dir })], quota: { [PW.dir]: HOT } })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.target.name, 'codex-w')
  assert.equal(j.attempts.find(a => a.name === 'work').result, 'over max')
})

test('launch failure (opener exit != 0) -> next candidate, lock released; max 2 launches', async () => {
  const w = world({ sequence: [PW, PX, PA], launch: () => new Error('launch-failed: wt exit 1') })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED')
  assert.deepEqual(j.attempts.map(a => [a.name, a.result]), [['work', 'launch-failed'], ['codex-w', 'launch-failed'], ['claude', 'own profile']])
  assert.ok(w.calls.includes('unlock work') && w.calls.includes('unlock codex-w')); assert.equal(w.locks.size, 0)
  const w2 = world({ sequence: [PW, PX, { ...PW, name: 'w3', dir: '/h/.claude-w3' }], noShow: ['work', 'codex-w', 'w3'] })
  const j2 = await run(job0(), w2.deps, { ...env0, SKILLATOR_SHIFT_PRESENCE_S: '6' })
  assert.equal(w2.calls.filter(c => c.startsWith('launch')).length, 2)
  assert.equal(j2.attempts.find(a => a.name === 'w3').result, 'launch cap')
})

test('no presence within timeout -> reported, NOT killed, lock kept, next candidate', async () => {
  const w = world({ noShow: ['work'] })
  const j = await run(job0(), w.deps, env0)
  assert.equal('kill' in w.deps, false)
  assert.equal(j.attempts[0].result, 'no-presence')
  assert.match(j.result, /did not appear on peers/); assert.match(j.result, /not killed/)
  assert.ok(w.locks.has(PW.dir), 'target lock for the no-show profile is kept')
  assert.ok(!w.calls.includes('unlock work'))
  assert.ok(w.calls.includes('launch codex-w')); assert.equal(j.state, 'DONE'); assert.equal(j.target.name, 'codex-w')
  assert.ok(j.result.indexOf('did not appear') < j.result.indexOf('shift: handed'))
})

test('headless degrade note is carried to the result and the job log', async () => {
  const note = 'no terminal window available (no display) - launched headless; watch it with shift status / peers who'
  const w = world({ launch: () => ({ how: 'headless', via: 'headless', note }) })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'DONE'); assert.ok(j.result.includes('note: ' + note))
  assert.ok(w.calls.some(c => c.startsWith('log ') && c.includes(note)))
  assert.equal(j.launch.how, 'headless')
})

test('BOARD before SEND: claim (unowned) then handoff, then peers send', async () => {
  const w = world({ sequence: [PW] })
  const j = await run(job0(), w.deps, env0)
  const order = w.calls.filter(c => /^(claim|handoff|send) /.test(c))
  assert.deepEqual(order, ['claim F1', 'handoff F1 cc-bwor', 'send @cc-bwor handoff F1'])
  assert.equal(j.state, 'DONE')
})

test('ticket owned by someone else is dropped, not sent', async () => {
  const w = world({ sequence: [PW], rows: { F1: { owner: '@asha', working: 'cc-aaaa' }, F2: { owner: '@sher', working: 'cc-aaaa' } } })
  const j = await run(job0({ tickets: ['F1', 'F2'] }), w.deps, env0)
  assert.deepEqual(j.kept, ['F2'])
  assert.ok(!w.calls.some(c => / F1/.test(c) && /^(claim|handoff|send)/.test(c)))
  assert.ok(w.calls.includes('send @cc-bwor handoff F2'))
  assert.match(j.result, /^shift: handed F2 to @cc-bwor/m)
})

test('handoff refused (not the worker) drops the ticket; none left -> FAILED(board)', async () => {
  const w = world({ sequence: [PW], rows: { F1: { owner: '@sher', working: 'cc-zzzz' } }, ticketMeta: a => (a[0] === 'handoff' ? { code: 1, out: '', err: 'refused: worker is cc-zzzz' } : null) })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.equal(j.why, 'board')
  assert.ok(!w.calls.some(c => c.startsWith('send')))
  assert.match(j.result, /^shift: failed board/m); assert.match(j.result, /^fallback: stop and tell the owner \(handoff at \/r\/docs\/h\.md\)$/m)
})

test('accepted replies for every id -> DONE with resume line; peers end as from', async () => {
  const w = world({ sequence: [PW], rows: { F2: { owner: '@sher', working: 'cc-aaaa' } } })
  const j = await run(job0({ tickets: ['F1', 'F2'] }), w.deps, env0)
  assert.equal(j.state, 'DONE'); assert.equal(Object.keys(j.msgs).length, 2)
  assert.equal(j.resume, 'CLAUDE_CONFIG_DIR=/h/.claude-work claude --resume sid-cc-bwor')
  assert.match(j.result, /^shift: handed F1, F2 to @cc-bwor \(work\)$/m); assert.match(j.result, /^resume: CLAUDE_CONFIG_DIR=/m)
  assert.equal(w.calls.at(-2), 'end'); assert.ok(w.calls.includes('unlock work'))
})

test('no ticket -> one note, accepted -> DONE handed work', async () => {
  const w = world({ sequence: [PW] })
  const j = await run(job0({ tickets: [] }), w.deps, env0)
  assert.ok(w.calls.includes('send @cc-bwor note')); assert.match(j.result, /^shift: handed work to @cc-bwor \(work\)$/m)
})

test('no accept -> UNCONFIRMED, nothing reverted', async () => {
  const w = world({ sequence: [PW], noAccept: true })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'UNCONFIRMED'); assert.equal(w.rows.F1.working, 'cc-bwor')
  assert.ok(!w.calls.some(c => c.startsWith('handoff F1 cc-aaaa') || c.startsWith('takeover')))
  assert.match(j.result, /^shift: unconfirmed @cc-bwor holds F1$/m); assert.match(j.result, /^fallback: tell the owner$/m)
  assert.ok(!w.calls.includes('end'))
})

test('no target -> FAILED(no-target) -> wake fallback when armed, else stop', async () => {
  const w = world({ sequence: [], wakeArmed: true })
  const j = await run(job0({ run: 'RUN-0042' }), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.equal(j.why, 'no-target')
  assert.ok(w.calls.includes('wake RUN-0042 /r/docs/h.md'))
  assert.match(j.result, /^shift: failed no-target$/m); assert.match(j.result, /^fallback: wake-cortana waits for quota on this profile$/m)
  const w2 = world({ sequence: [] })
  const j2 = await run(job0(), w2.deps, env0)
  assert.ok(!w2.calls.some(c => c.startsWith('wake'))); assert.match(j2.result, /^fallback: stop and tell the owner \(handoff at \/r\/docs\/h\.md\)$/m)
  const w3 = world({ sequence: [], wakeArmed: false })
  const j3 = await run(job0({ run: 'RUN-0042' }), w3.deps, env0)
  assert.match(j3.result, /^fallback: stop and tell the owner/m)
})

test('team line -> offer posted via teamSay, walk continues, never DONE by offer', async () => {
  const w = world({ sequence: [{ kind: 'team', handle: '@asha' }, PW] })
  const j = await run(job0(), w.deps, env0)
  const say = w.calls.find(c => c.startsWith('team '))
  assert.match(say, /^team @asha offer from @sher: F1 - handoff docs\/h\.md/)
  assert.equal(j.attempts[0].result, 'offered'); assert.equal(j.target.name, 'work'); assert.equal(j.state, 'DONE')
  const w2 = world({ sequence: [{ kind: 'team', handle: '@asha' }], teamOut: false })
  const j2 = await run(job0(), w2.deps, env0)
  assert.equal(j2.state, 'FAILED'); assert.equal(j2.attempts[0].result, 'offer not sent: teams outbound not set up')
  assert.ok(!w2.calls.some(c => /^(claim|handoff|assign)/.test(c)))
})

test('watchdog held -> no launch, live peer still allowed', async () => {
  const w = world({ held: true })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.equal(j.why, 'held'); assert.ok(!w.calls.some(c => c.startsWith('launch')))
  const w2 = world({ held: true, peers: [live('cc-pppp', { profile_dir: PX.dir })] })
  const j2 = await run(job0(), w2.deps, env0)
  assert.equal(j2.state, 'DONE'); assert.equal(j2.target.code, 'cc-pppp')
})

test('live-only mode never launches; fallback is the 5-hour pause', async () => {
  const w = world({})
  const j = await run(job0({ mode: 'live-only' }), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.ok(!w.calls.some(c => c.startsWith('launch') || c.startsWith('quota')))
  assert.match(j.result, /^fallback: stop as a 5-hour pause/m)
})

test('mode to: only the fixed code; not live -> failed target, no launch, no quota read', async () => {
  const w = world({})
  const j = await run(job0({ mode: 'to', to_fixed: 'cc-gone' }), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.match(j.result, /^shift: failed target @cc-gone not live$/m); assert.match(j.result, /^fallback: tell the owner$/m)
  assert.ok(!w.calls.some(c => c.startsWith('launch') || c.startsWith('quota')))
  const w2 = world({ peers: [live('cc-fix1', { profile_dir: null })], quota: { [PW.dir]: HOT } })
  const j2 = await run(job0({ mode: 'to', to_fixed: 'cc-fix1' }), w2.deps, env0)
  assert.equal(j2.state, 'DONE'); assert.ok(!w2.calls.some(c => c.startsWith('quota'))); assert.ok(!w2.calls.includes('end'))
  const w3 = world({ peers: [live('cc-fix2', { owner: '@asha' })] })
  assert.match((await run(job0({ mode: 'to', to_fixed: 'cc-fix2' }), w3.deps, env0)).result, /^shift: failed target @cc-fix2 other owner$/m)
})

test('target lock: a second job skips a profile being launched into', async () => {
  const w = world({ locked: [PW.dir] })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.attempts[0].result, 'locked'); assert.equal(j.target.name, 'codex-w'); assert.ok(!w.calls.includes('launch work'))
})

test('go with --run hands the driver role (relay chain drive) after the board move and before SEND', async () => {
  const w = world({ sequence: [PW] })
  await run(job0({ run: 'RUN-0042' }), w.deps, env0)
  const order = w.calls.filter(c => /^(claim|handoff|send|relay) /.test(c))
  assert.deepEqual(order, ['claim F1', 'handoff F1 cc-bwor', 'relay RUN-0042 chain drive --driver @cc-bwor --from @cc-aaaa', 'send @cc-bwor handoff F1'])
  const w2 = world({ sequence: [PW], relay: () => ({ code: 2, out: '', err: 'refused: another driver' }) })
  const j2 = await run(job0({ run: 'RUN-0042' }), w2.deps, env0)
  assert.equal(j2.state, 'DONE'); assert.ok(w2.calls.some(c => c.startsWith('log ') && c.includes('chain drive refused')))
})

test('the overall deadline ends a job as FAILED(deadline)', async () => {
  const w = world({ noShow: ['work', 'codex-w'] })
  const j = await run(job0(), w.deps, { ...env0, SKILLATOR_SHIFT_PRESENCE_S: '600' })
  assert.equal(j.state, 'FAILED'); assert.equal(j.why, 'deadline')
})

// ---- CLI ----
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' })
function repo(t) {
  const d = mkdtempSync(join(tmpdir(), 'shift-cli-'))
  t.after(() => rmSync(d, { recursive: true, force: true }))
  git(d, 'init', '-q', '-b', 'main')
  mkdirSync(join(d, 'docs')); writeFileSync(join(d, 'docs', 'h.md'), '# h\n'); writeFileSync(join(d, 'docs', 'h.txt'), 'x\n')
  writeFileSync(join(d, 'TICKETS.md'), '- [~] F1 — a [working: cc-aaaa]\n')
  return d
}
async function cli(cwd, env, ...argv) {
  let out = '', err = ''
  const code = await main(argv, { env: { SKILLATOR_PEERS_KEEPALIVE: 'off', HOME: cwd, USERPROFILE: cwd, ...env }, cwd, stdout: s => { out += s }, stderr: s => { err += s } }, { spawnWorker: () => { throw new Error('no worker in a CLI test') }, anchor: () => null, home: cwd })
  return { code, out, err }
}
const ME = { SKILLATOR_SESSION: '@cc-aaaa' }

test('on / doctor print the TERMS statement verbatim', async t => {
  const r = repo(t)
  const on = await cli(r, ME, 'on')
  assert.equal(on.code, 0); assert.ok(on.out.includes(TERMS))
  const doc = await cli(r, { ...ME, SKILLATOR_SHIFT_FILE: join(r, 'seq') }, 'doctor')
  assert.ok(doc.out.includes(TERMS))
})

test('doctor reports bad sequence lines and unsupported launch CLIs', async t => {
  const r = repo(t)
  mkdirSync(join(r, '.claude-work')); mkdirSync(join(r, '.cursor'))
  writeFileSync(join(r, 'seq'), 'profile nope\nprofile cursor\nprofile claude-work\nbogus\n')
  const doc = await cli(r, { ...ME, SKILLATOR_SHIFT_FILE: join(r, 'seq') }, 'doctor')
  assert.match(doc.out, /unknown profile nope/); assert.match(doc.out, /bad line 4: bogus/)
  assert.match(doc.out, /cursor: launch unsupported \(v1\)/); assert.match(doc.out, /claude-work: claude/)
})

test('on prints "shift armed by @<code> until" and logs; off --by ops-board disarms and logs; off when unarmed says not armed, exit 0', async t => {
  const r = repo(t)
  const on = await cli(r, ME, 'on')
  assert.match(on.out, /shift armed by @cc-aaaa until \d{4}-\d{2}-\d{2} - visible on the ops board; shift off \(or the board's Shift off button\) disarms/)
  const sd = join(r, '.git', 'skillator', 'shift-cortana')
  assert.ok(existsSync(join(sd, 'on'))); assert.match(readFileSync(join(sd, 'log'), 'utf8'), /armed by @cc-aaaa until/)
  const off = await cli(r, {}, 'off', '--by', 'ops-board')
  assert.equal(off.code, 0); assert.match(off.out, /^shift: disarmed/m)
  assert.equal(existsSync(join(sd, 'on')), false); assert.match(readFileSync(join(sd, 'log'), 'utf8'), /disarmed by ops-board/)
  const again = await cli(r, {}, 'off')
  assert.equal(again.code, 0); assert.match(again.out, /^shift: not armed/m)
  const st = await cli(r, {}, 'status')
  assert.match(st.out, /^shift: off/m); assert.match(st.out, /disarmed by ops-board/)
})

test('go refuses a handoff outside the repo or not .md', async t => {
  const r = repo(t)
  const o = mkdtempSync(join(tmpdir(), 'shift-out-')); t.after(() => rmSync(o, { recursive: true, force: true }))
  writeFileSync(join(o, 'x.md'), 'x')
  const a = await cli(r, ME, 'go', '--handoff', join(o, 'x.md'))
  assert.notEqual(a.code, 0); assert.match(a.out + a.err, /handoff must be a \.md file inside the repo/)
  const b = await cli(r, ME, 'go', '--handoff', 'docs/h.txt')
  assert.notEqual(b.code, 0); assert.match(b.out + b.err, /handoff must be a \.md file inside the repo/)
  const c = await cli(r, ME, 'go', '--handoff', 'docs/h.md', '--run', 'RUN-1')
  assert.notEqual(c.code, 0); assert.match(c.out + c.err, /bad --run/)
  const d = await cli(r, ME, 'go', '--handoff', 'docs/h.md', '--to', '@BAD CODE')
  assert.notEqual(d.code, 0); assert.match(d.out + d.err, /bad --to/)
})

test('go: no session code -> failed with fallback stop; SKILLATOR_PEERS=off refused', async t => {
  const r = repo(t)
  const a = await cli(r, { CLAUDE_CODE_SESSION_ID: '', SKILLATOR_SESSION: '' }, 'go', '--handoff', 'docs/h.md')
  assert.match(a.out, /^shift: failed no session code$/m); assert.match(a.out, /^fallback: stop$/m)
  const b = await cli(r, { ...ME, SKILLATOR_PEERS: 'off' }, 'go', '--handoff', 'docs/h.md')
  assert.match(b.out, /^shift: failed peers off/m); assert.match(b.out, /^fallback: stop/m)
})

test('second go from the same session while a job is in flight is refused', async t => {
  const r = repo(t)
  const jobs = join(r, '.git', 'skillator', 'shift-cortana', 'jobs'); mkdirSync(jobs, { recursive: true })
  writeFileSync(join(jobs, 'g1.json'), JSON.stringify({ v: 1, gen: 'g1', from: 'cc-aaaa', state: 'PRESENCE', updated_at: new Date().toISOString() }))
  const a = await cli(r, ME, 'go', '--handoff', 'docs/h.md')
  assert.match(a.out, /^shift: a shift from @cc-aaaa is in flight \(g1\)$/m)
  // a stale one (not updated for 20 min) is final
  writeFileSync(join(jobs, 'g1.json'), JSON.stringify({ v: 1, gen: 'g1', from: 'cc-aaaa', state: 'PRESENCE', updated_at: new Date(Date.now() - 21 * 60e3).toISOString() }))
  let spawned = null
  let out = ''
  await main(['go', '--handoff', 'docs/h.md'], { env: { ...ME, SKILLATOR_PEERS_KEEPALIVE: 'off' }, cwd: r, stdout: s => { out += s }, stderr: () => {} },
    { spawnWorker: (repoDir, gen) => { spawned = gen }, waitS: 0, anchor: () => null, home: r })
  assert.ok(spawned); assert.match(out, /^shift: pending ARMED - see shift status$/m)
  const j = JSON.parse(readFileSync(join(jobs, spawned + '.json'), 'utf8'))
  assert.deepEqual([j.from, j.state, j.tickets, j.mode], ['cc-aaaa', 'ARMED', ['F1'], 'full'])
})

// ---- F279 T5 held-verify fixes ----
test('a throwing dep (sendPeer, lock.take) ends the job FAILED(error <msg>) with the fallback line', async () => {
  const w = world({ sequence: [PW] })
  w.deps.sendPeer = () => { throw new Error('peers send failed: boom') }
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.equal(j.why, 'error peers send failed: boom')
  assert.match(j.result, /^shift: failed error peers send failed: boom$/m); assert.match(j.result, /^fallback: stop and tell the owner \(handoff at \/r\/docs\/h\.md\)$/m)
  const w2 = world({ sequence: [PW] })
  w2.deps.lock.take = () => { throw new Error('EACCES: lock') }
  const j2 = await run(job0({ run: 'RUN-0042' }), w2.deps, env0)
  assert.equal(j2.state, 'FAILED'); assert.match(j2.result, /^shift: failed error EACCES: lock$/m)
  assert.ok(w2.calls.includes('wake RUN-0042 /r/docs/h.md'))
  const w3 = world({ sequence: [PW], wakeArmed: true })
  w3.deps.sendPeer = () => { throw new Error('x') }
  w3.deps.wake = () => { throw new Error('wake broke') }       // the fallback itself throwing still ends FAILED
  const j3 = await run(job0({ run: 'RUN-0042' }), w3.deps, env0)
  assert.equal(j3.state, 'FAILED'); assert.match(j3.result, /^fallback: stop and tell the owner/m)
})

test('worker: realDeps construction throwing ends the job FAILED(error) on disk with the fallback line', async t => {
  const r = repo(t)
  const jobs = join(r, '.git', 'skillator', 'shift-cortana', 'jobs'); mkdirSync(jobs, { recursive: true })
  const nr = mkdtempSync(join(tmpdir(), 'shift-norepo-')); t.after(() => rmSync(nr, { recursive: true, force: true }))
  const j = newJob({ from: 'cc-aaaa', owner: '@sher', repo: nr, handoff: join(r, 'docs', 'h.md'), tickets: ['F1'] })   // not a git repo: realDeps throws
  writeFileSync(join(jobs, j.gen + '.json'), JSON.stringify(j))
  const code = await main(['worker', r, j.gen], { env: { SKILLATOR_PEERS_KEEPALIVE: 'off' }, cwd: r, stdout: () => {}, stderr: () => {} }, { home: r })
  const end = JSON.parse(readFileSync(join(jobs, j.gen + '.json'), 'utf8'))
  assert.equal(end.state, 'FAILED'); assert.match(end.why, /^error /); assert.match(end.result, /^fallback: stop and tell the owner/m)
  assert.equal(code, 1)
})

test('target lock kept from launch until BOARD is done (not released at presence)', async () => {
  const w = world({ sequence: [PW] })
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'DONE')
  const at = c => w.calls.indexOf(c)
  assert.ok(at('handoff F1 cc-bwor') >= 0 && at('unlock work') > at('handoff F1 cc-bwor'), w.calls.join('\n'))
  assert.ok(at('mark work cc-bwor') > at('launch work'), 'owner.json records the launched code')
  assert.ok(at('lock @cc-bwor') > at('launch work') && at('unlock @cc-bwor') > at('handoff F1 cc-bwor'))
  assert.equal(w.locks.size, 0)
})

test('two shifters racing for one idle peer: only one picks it; a peer holding [working:] is not idle', async () => {
  const w = world({ peers: [live('cc-pppp', { profile_dir: PX.dir })], rows: { F2: { owner: null, working: 'cc-cccc' } }, sequence: [PW] })
  let a = job0(), b = job0({ from: 'cc-cccc', tickets: ['F2'] })
  while (a.state !== 'PRESENCE') a = await step(a, w.deps, env0)   // A has picked cc-pppp, not yet on the board
  assert.equal(a.target.code, 'cc-pppp')
  b = await run(b, w.deps, env0)
  assert.notEqual(b.target.code, 'cc-pppp'); assert.deepEqual(b.attempts[0] && [b.attempts[0].name, b.attempts[0].result], ['cc-pppp', 'locked'])
  a = await run(a, w.deps, env0)
  assert.equal(a.state, 'DONE'); assert.equal(a.target.code, 'cc-pppp')
  // cc-pppp now holds [working:] F1: a third shifter does not see it as idle
  const c = await run(job0({ from: 'cc-dddd', tickets: [] }), w.deps, env0)
  assert.notEqual(c.target?.code, 'cc-pppp')
  assert.ok(!c.attempts.some(x => x.name === 'cc-pppp' && x.result === 'handed'))
})

test('takeDirLock: fresh lock refused; stale lock broken atomically; a racer never steals the fresh lock', () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-lock-'))
  try {
    const L = join(d, 'x.lock')
    assert.equal(takeDirLock(L, 60e3), true); assert.equal(takeDirLock(L, 60e3), false)
    const old = new Date(Date.now() - 5 * 60e3); writeFileSync(join(L, 'owner.json'), '{}'); utimesSync(L, old, old)
    // racer B arrives while A breaks the stale lock: A is inside the mutex, B loses, A takes it fresh
    let b = null
    assert.equal(takeDirLock(L, 60e3, { afterStale: () => { b = takeDirLock(L, 60e3) } }), true)
    assert.equal(b, false); assert.ok(existsSync(L)); assert.equal(existsSync(join(L, 'owner.json')), false)
    assert.deepEqual(readdirSync(d), ['x.lock'], 'no tomb left behind')
    utimesSync(L, old, old)
    assert.equal(takeDirLock(L, 60e3), true)
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('realDeps: presence freshness is F278 livePeers (60 s), owner.json records the code, the target lock dies whole', t => {
  const r = repo(t)
  const pd = join(r, '.git', 'skillator', 'peers', 'live'); mkdirSync(pd, { recursive: true })
  const rec = (code, ago) => ({ v: 1, code, sid: 's-' + code, host: 'claude', owner: '-', branch: 'main', worktree: r, ticket: null, files: [], state: 'live', last_seen: new Date(Date.now() - ago).toISOString() })
  writeFileSync(join(pd, 'cc-new1.json'), JSON.stringify(rec('cc-new1', 5e3)))
  writeFileSync(join(pd, 'cc-old1.json'), JSON.stringify(rec('cc-old1', 5 * 60e3)))   // under stale_after_s 600, over the 60 s beat
  const j = newJob({ from: 'cc-aaaa', owner: '-', repo: r, handoff: join(r, 'docs', 'h.md') })
  const d = realDeps(j, { env: { SKILLATOR_PEERS_KEEPALIVE: 'off' }, home: r })
  assert.ok(d.readLive('cc-new1')); assert.equal(d.readLive('cc-old1'), null)
  const p = { name: 'w', cli: 'claude', dir: join(r, '.claude-w') }
  assert.equal(d.lock.take(p, j), true); assert.equal(d.lock.take(p, j), false)
  d.lock.mark(p, j, 'cc-bwww')
  const sd = join(r, '.git', 'skillator', 'shift-cortana')
  const lockd = readdirSync(sd).find(n => n.startsWith('target-'))
  assert.equal(JSON.parse(readFileSync(join(sd, lockd, 'owner.json'), 'utf8')).code, 'cc-bwww')
  assert.equal(d.lock.take({ code: 'cc-new1' }, j), true); assert.equal(d.lock.take({ code: 'cc-new1' }, j), false)
  d.lock.release(p); d.lock.release({ code: 'cc-new1' })
  assert.deepEqual(readdirSync(sd).filter(n => n.startsWith('target-')), [])
  assert.equal(d.busy('cc-aaaa'), true); assert.equal(d.busy('cc-new1'), false)
})

test('off --by must be a handle; a bad one is refused before it reaches the log', async t => {
  const r = repo(t)
  await cli(r, ME, 'on')
  const bad = await cli(r, {}, 'off', '--by', 'x y\nINJECT')
  assert.equal(bad.code, 2); assert.match(bad.err, /bad --by/)
  const log = readFileSync(join(r, '.git', 'skillator', 'shift-cortana', 'log'), 'utf8')
  assert.doesNotMatch(log, /INJECT/); assert.ok(existsSync(join(r, '.git', 'skillator', 'shift-cortana', 'on')))
  assert.equal((await cli(r, {}, 'off', '--by', '@sher')).code, 0)
})

// ---- F279 T5 re-verify ----
test('(3) a throwing log or save ends the job FAILED with the fallback line; the run stops', async () => {
  const w = world({ sequence: [PW] })
  let n = 0
  w.deps.log = l => { if (/^PICK -> /.test(l)) throw new Error('log disk full'); w.calls.push('log ' + l) }
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.match(j.result, /^shift: failed error log disk full$/m); assert.match(j.result, /^fallback: /m)
  const w2 = world({ sequence: [PW] })
  const j2 = await run(job0(), w2.deps, env0, () => { n++; throw new Error('EROFS save') })
  assert.equal(j2.state, 'FAILED'); assert.equal(j2.save_error, 'EROFS save'); assert.match(j2.result, /^fallback: /m)
  assert.equal(n, 1, 'no transitions are driven blind after a save failed')
  assert.ok(!w2.calls.some(c => c.startsWith('launch')))
})

test('(3) worker: a repo arg outside git exits non-zero with the fallback line on stderr', async t => {
  const nr = mkdtempSync(join(tmpdir(), 'shift-norepo-')); t.after(() => rmSync(nr, { recursive: true, force: true }))
  let err = ''
  const code = await main(['worker', nr, '11111111-2222-3333-4444-555555555555'], { env: {}, cwd: nr, stdout: () => {}, stderr: s => { err += s } }, { home: nr })
  assert.equal(code, 1); assert.match(err, /^shift: failed error /m); assert.match(err, /^fallback: stop and tell the owner/m)
})

test('(3) worker: a save that throws exits non-zero with the fallback line on stderr', async t => {
  const r = repo(t)
  const jobs = join(r, '.git', 'skillator', 'shift-cortana', 'jobs'); mkdirSync(jobs, { recursive: true })
  const nr = mkdtempSync(join(tmpdir(), 'shift-norepo-')); t.after(() => rmSync(nr, { recursive: true, force: true }))
  const j = newJob({ from: 'cc-aaaa', owner: '@sher', repo: nr, handoff: join(r, 'docs', 'h.md'), tickets: ['F1'] })
  writeFileSync(join(jobs, j.gen + '.json'), JSON.stringify(j))
  mkdirSync(join(jobs, j.gen + '.json.' + process.pid + '.tmp'))   // the temp write path is a dir: every save throws
  let err = ''
  const code = await main(['worker', r, j.gen], { env: { SKILLATOR_PEERS_KEEPALIVE: 'off' }, cwd: r, stdout: () => {}, stderr: s => { err += s } }, { home: r })
  assert.equal(code, 1); assert.match(err, /^shift: failed error /m); assert.match(err, /^fallback: /m)
})

test('N2: a throw after a successful launch keeps the profile lock and the code, never launches again', async () => {
  const w = world({ sequence: [PW, PX] })
  const take = w.deps.lock.take
  w.deps.lock.take = (p, job) => { if (p.code && !p.dir) throw new Error('EACCES peer lock'); return take(p, job) }
  const j = await run(job0(), w.deps, env0)
  assert.equal(j.state, 'FAILED'); assert.match(j.result, /^shift: failed error EACCES peer lock$/m)
  assert.equal(w.calls.filter(c => c.startsWith('launch ')).length, 1)
  assert.ok(!j.attempts.some(a => a.result === 'launch-failed'))
  assert.equal(j.target.code, 'cc-bwor'); assert.equal(j.launch.code, 'cc-bwor'); assert.equal(j.launches, 1)
  assert.ok(w.locks.has(PW.dir), 'the launched profile stays locked')
})

test('(5) takeDirLock: three takers on a stale lock - one wins; release by a non-owner token is refused', () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-lock3-'))
  try {
    const L = join(d, 'x.lock')
    mkdirSync(L); const old = new Date(Date.now() - 5 * 60e3); utimesSync(L, old, old)
    const got = {}
    got.A = takeDirLock(L, 60e3, { afterStale: () => {
      got.B = takeDirLock(L, 60e3)                     // both arrive while A breaks the stale lock
      got.C = takeDirLock(L, 60e3)
    } })
    assert.deepEqual(got, { A: true, B: false, C: false })
    assert.deepEqual(readdirSync(d), ['x.lock'], 'no tomb or mutex left behind')
    // a stale mutex (a taker that died inside the short section) does not block for ever
    rmSync(L, { recursive: true }); mkdirSync(L + '.mutex'); utimesSync(L + '.mutex', old, old)
    assert.equal(takeDirLock(L, 60e3), true)
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('(5) realDeps release removes the target lock only when owner.json names this job', t => {
  const r = repo(t)
  const j1 = newJob({ from: 'cc-aaaa', owner: '-', repo: r, handoff: join(r, 'docs', 'h.md') })
  const j2 = newJob({ from: 'cc-cccc', owner: '-', repo: r, handoff: join(r, 'docs', 'h.md') })
  const d1 = realDeps(j1, { env: { SKILLATOR_PEERS_KEEPALIVE: 'off' }, home: r }), d2 = realDeps(j2, { env: { SKILLATOR_PEERS_KEEPALIVE: 'off' }, home: r })
  const p = { name: 'w', cli: 'claude', dir: join(r, '.claude-w') }
  assert.equal(d2.lock.take(p, j2), true)
  d1.lock.release(p)                                    // j1 had it once, went stale, was broken; j2 holds it now
  assert.equal(d1.lock.take(p, j1), false, 'j2 still holds it')
  d2.lock.release(p); assert.equal(d1.lock.take(p, j1), true)
})

// ---- F306a: orchestrate lead / switch / lead - (the owner-pinned manual lead)
async function cliD(cwd, env, argv, deps = {}) {
  let out = '', err = ''
  const code = await main(argv, { env: { SKILLATOR_PEERS_KEEPALIVE: 'off', HOME: cwd, USERPROFILE: cwd, ...env }, cwd, stdout: s => { out += s }, stderr: s => { err += s } }, { anchor: () => null, home: cwd, ...deps })
  return { code, out, err }
}
const orchFile = d => join(d, '.git', 'skillator', 'shift-cortana', 'orchestrate.json')
const orchOf = d => JSON.parse(readFileSync(orchFile(d), 'utf8'))

test('orchestrate lead @code pins a live same-owner participant; switch re-pins; lead - clears', async t => {
  const r = repo(t)
  mkdirSync(join(r, '.claude-b')); mkdirSync(join(r, '.claude-c'))
  const owner = '@sher'
  const peer = (code, dir, o = owner) => ({ code, sid: 's-' + code, host: 'claude', state: 'live', ticket: null, owner: o, profile_dir: join(r, dir) })
  const peers = [peer('cc-bbbb', '.claude-b'), peer('cc-cccc', '.claude-c')]
  const deps = { livePeers: () => peers, owner }
  assert.equal((await cliD(r, ME, ['orchestrate', 'on', 'F1'], deps)).code, 0)

  const lead = await cliD(r, ME, ['orchestrate', 'lead', '@cc-bbbb'], deps)
  assert.equal(lead.code, 0, lead.err)
  assert.match(lead.out, /orchestrate: lead @cc-bbbb \(pinned by @cc-aaaa\)/)
  let o = orchOf(r)
  assert.equal(o.lead, 'cc-bbbb'); assert.equal(o.lead_by, '@cc-aaaa'); assert.ok(o.lead_at)
  assert.deepEqual(o.pool, { tickets: ['F1'] }, 'the pool is preserved through the pin write')

  const sw = await cliD(r, ME, ['orchestrate', 'switch', '@cc-cccc'], deps)
  assert.equal(sw.code, 0, sw.err)
  o = orchOf(r); assert.equal(o.lead, 'cc-cccc')
  const sd = join(r, '.git', 'skillator', 'shift-cortana')
  assert.match(readFileSync(join(sd, 'log'), 'utf8'), /orchestrate lead switched @cc-bbbb -> @cc-cccc by @cc-aaaa/)

  const clr = await cliD(r, ME, ['orchestrate', 'lead', '-'], deps)
  assert.equal(clr.code, 0, clr.err)
  assert.match(clr.out, /lead cleared - auto lowest-code election/)
  o = orchOf(r); assert.equal(o.lead, null); assert.equal(o.lead_by, null); assert.equal(o.fallback, null)
})

test('orchestrate lead refuses a non-participant and another owner\'s session; the shift law', async t => {
  const r = repo(t)
  mkdirSync(join(r, '.claude-b'))
  const owner = '@sher'
  const peers = [
    { code: 'cc-bbbb', sid: 's-b', host: 'claude', state: 'live', ticket: null, owner, profile_dir: join(r, '.claude-b') },
    { code: 'cc-xxxx', sid: 's-x', host: 'claude', state: 'live', ticket: null, owner: '@other', profile_dir: join(r, '.claude-b') },
  ]
  const deps = { livePeers: () => peers, owner }
  assert.equal((await cliD(r, ME, ['orchestrate', 'on', 'F1'], deps)).code, 0)

  const gone = await cliD(r, ME, ['orchestrate', 'lead', '@cc-dddd'], deps)
  assert.equal(gone.code, 2); assert.match(gone.err, /@cc-dddd is not a live participant/)

  const other = await cliD(r, ME, ['orchestrate', 'lead', '@cc-xxxx'], deps)
  assert.equal(other.code, 2); assert.match(other.err, /@cc-xxxx is another owner's session/)

  assert.equal(orchOf(r).lead ?? null, null, 'a refused pin never writes lead')

  // lead with no pool at all is refused
  const r2 = repo(t)
  const noPool = await cliD(r2, ME, ['orchestrate', 'lead', '@cc-bbbb'], deps)
  assert.equal(noPool.code, 2); assert.match(noPool.err, /no pool - orchestrate on/)
})
