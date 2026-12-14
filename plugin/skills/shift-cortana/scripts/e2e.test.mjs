// F279 T8: shift-cortana end to end - the real scripts (shift.mjs and its worker, peers.mjs,
// ticket-meta, usage-watch, relay-morpheus) over a temp repo and a temp HOME with fake
// profiles. A launch is the fake launcher (fixtures/fake-session.mjs, SKILLATOR_SHIFT_TEST=1):
// no window, no real CLI, no real profile. Every fake records its pid; the test - never the
// shifter - kills what is still running in teardown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as P from '../../peers-uhura/scripts/peers.mjs'

const S = dirname(fileURLToPath(import.meta.url))
const SKILLS = join(S, '..', '..')
const SHIFT = join(S, 'shift.mjs')
const FAKE = join(S, 'fixtures', 'fake-session.mjs')
const PEERS = join(SKILLS, 'peers-uhura', 'scripts', 'peers.mjs')
const TM = join(SKILLS, 'tickets-zordon', 'scripts', 'ticket-meta.sh').replace(/\\/g, '/')
const RELAY = join(SKILLS, 'relay-morpheus', 'hooks', 'relay-morpheus.sh').replace(/\\/g, '/')
const WATCH = join(SKILLS, 'watch-cortana', 'hooks', 'usage-watch.sh').replace(/\\/g, '/')
const win = process.platform === 'win32'
const SH = ['sh', 'C:/Program Files/Git/bin/sh.exe', 'C:/Program Files/Git/usr/bin/sh.exe'].find(
  b => spawnSync(b, ['-c', 'exit 0'], { windowsHide: true, timeout: 5000 }).status === 0)
const fwd = p => p.replace(/\\/g, '/')
const sleep = ms => new Promise(r => setTimeout(r, ms))
// the session, profile and credential vars of whoever runs the tests never reach the fixture
const DROP = /^(CLAUDE|CODEX|ANTHROPIC|OPENAI|SKILLATOR|AGY|ANTIGRAVITY|MUSE|OPENCODE|CURSOR|RELAY|FAKE|GIT_)/i
const F901 = '- [~] F901 — e2e [owner: @sher] [working: cc-aaaa]'

function world(t, { p2 = { five: 5, seven: 20 }, extra = [], seq = 'profile claude-p1\nprofile claude-p2\nteam @asha\n', rows = [] } = {}) {
  const root = fwd(mkdtempSync(join(tmpdir(), 'shift-e2e-')))
  const home = `${root}/home`, repo = `${root}/repo`, bin = `${root}/bin`, pids = `${root}/pids`
  for (const d of [home, repo, bin, pids, `${root}/watch`, `${home}/.skillator`]) mkdirSync(d, { recursive: true })
  // a `claude` on PATH for launchSpec to resolve; the fake launcher never runs it
  if (win) writeFileSync(`${bin}/claude.cmd`, '@echo off\r\nexit 1\r\n')
  else { writeFileSync(`${bin}/claude`, '#!/bin/sh\nexit 1\n'); chmodSync(`${bin}/claude`, 0o755) }
  writeFileSync(`${root}/gitconfig`, '[user]\n\tname = e2e\n\temail = e2e@example.invalid\n[core]\n\tautocrlf = false\n[safe]\n\tdirectory = *\n')
  const env = {}
  for (const [k, v] of Object.entries(process.env)) if (!DROP.test(k)) env[k] = v
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') ?? 'PATH'
  Object.assign(env, {
    [pathKey]: bin + delimiter + (env[pathKey] ?? ''), HOME: home, USERPROFILE: home,
    GIT_CONFIG_GLOBAL: `${root}/gitconfig`, GIT_CONFIG_NOSYSTEM: '1',
    SKILLATOR_PEERS_KEEPALIVE: 'off', SKILLATOR_SHIFT_TEST: '1', SKILLATOR_SHIFT_LAUNCHER: fwd(FAKE),
    SKILLATOR_SHIFT_PRESENCE_S: '20', SKILLATOR_SHIFT_ACCEPT_S: '30',
    SKILLATOR_TEAMS_CONFIG: `${home}/.skillator/no-teams.json`, SKILLATOR_TEAMS_STATE: `${home}/.skillator/no-teams`,
    CLAUDE_USAGE_WATCH_DIR: `${root}/watch`, FAKE_PID_DIR: pids, FAKE_GUARD_S: '60',
  })
  const prof = (name, q) => {
    mkdirSync(`${home}/.${name}`, { recursive: true })
    writeFileSync(`${home}/.${name}/quota-cache.json`, JSON.stringify({ src: 'claude-code', '5h': q.five, '7d': q.seven, at: Math.floor(Date.now() / 1000) }))
  }
  prof('claude-p1', { five: 10, seven: 96 }); prof('claude-p2', p2)
  for (const [n, q] of extra) prof(n, q)
  writeFileSync(`${home}/.skillator/profiles`, ['claude-p1', 'claude-p2', ...extra.map(e => e[0])].map(n => `${n} claude ~/.${n}`).join('\n') + '\n')
  writeFileSync(`${home}/.skillator/shift`, seq)
  const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, env, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr) }
  git('init', '-q', '-b', 'main')
  mkdirSync(`${repo}/.skillator`); mkdirSync(`${repo}/docs/handoffs`, { recursive: true })
  writeFileSync(`${repo}/TICKETS.md`, ['# Tickets', '', F901, ...rows, ''].join('\n'))
  writeFileSync(`${repo}/.skillator/team.md`, '- @sher: sher@example.invalid\n- @asha: asha@example.invalid\n')
  writeFileSync(`${repo}/docs/handoffs/h.md`, '# handoff\n')
  writeFileSync(`${repo}/.gitignore`, '.skillator/sessions/\n.skillator/worktrees/\n')
  git('add', '-A'); git('commit', '-qm', 'init')
  const w = {
    root, home, repo, env, pids, sd: `${repo}/.git/skillator/shift-cortana`, peersDir: `${repo}/.git/skillator/peers`,
    as: (code, more = {}) => ({ ...env, SKILLATOR_SESSION: '@' + code, CLAUDE_CONFIG_DIR: `${home}/.claude-p1`, ...more }),
    node(file, args, e = env, timeout = 120_000) {
      const r = spawnSync(process.execPath, [file, ...args], { cwd: repo, env: e, encoding: 'utf8', timeout, windowsHide: true })
      return { code: r.status, out: (r.stdout ?? '').replace(/\r/g, ''), err: (r.stderr ?? '').replace(/\r/g, '') }
    },
    sh(file, args, e = env) {
      const r = spawnSync(SH, [file, ...args], { cwd: repo, env: e, encoding: 'utf8', timeout: 120_000, windowsHide: true })
      return { code: r.status, out: (r.stdout ?? '').replace(/\r/g, ''), err: (r.stderr ?? '').replace(/\r/g, '') }
    },
    shift: (args, e) => w.node(SHIFT, args, e, 600_000),
    iam: (code, sid = null) => { const r = w.sh(TM, ['iam', '@sher'], sid ? { ...env, CLAUDE_CODE_SESSION_ID: sid } : { ...env, SKILLATOR_SESSION: '@' + code }); assert.equal(r.code, 0, r.err) },
    beat: (code, profile) => { const r = w.node(PEERS, ['beat'], w.as(code, { CLAUDE_CONFIG_DIR: `${home}/.${profile}` })); assert.equal(r.code, 0, r.err) },
    board: () => readFileSync(`${repo}/TICKETS.md`, 'utf8'),
    bus: () => P.readBus(w.peersDir).map(P.cleanPeerMsg).filter(Boolean),
    fakes: () => readdirSync(pids).filter(n => n.endsWith('.pid')).map(n => ({ code: n.slice(0, -4), pid: +readFileSync(`${pids}/${n}`, 'utf8') })),
    job: () => JSON.parse(readFileSync(`${w.sd}/jobs/${readFileSync(`${w.sd}/last`, 'utf8').trim()}.json`, 'utf8')),
    async waitFor(fn, ms, what) { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) assert.fail(`timed out waiting for ${what}`); await sleep(250) } },
  }
  t.after(async () => {
    // a worker still mid-job ends on its own within its timeouts; give it that long, then the fakes go
    const t0 = Date.now()
    while (Date.now() - t0 < 60_000) { let j = null; try { j = w.job() } catch { break } if (['DONE', 'UNCONFIRMED', 'FAILED'].includes(j.state)) break; await sleep(500) }
    await sleep(1500)
    for (const f of w.fakes()) try { process.kill(f.pid) } catch { /* gone */ }
    for (const f of w.fakes()) { const t1 = Date.now(); while (alive(f.pid) && Date.now() - t1 < 5000) await sleep(100) }
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  })
  w.iam('cc-aaaa')
  const on = w.shift(['on'], w.as('cc-aaaa')); assert.equal(on.code, 0, on.err)
  return w
}
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
const T = { timeout: 300_000, skip: !SH }

test('forced 96%: SHIFT NOW, then go hands F901 to a fake session launched under claude-p2', T, async t => {
  const w = world(t)
  const chk = w.sh(WATCH, ['check'], { ...w.env, CLAUDE_CONFIG_DIR: `${w.home}/.claude-p1`, CLAUDE_CODE_SESSION_ID: 'e2e-s1', CLAUDE_USAGE_SHIFT_PCT: '96' })
  assert.match(chk.out, /^SHIFT NOW \(claude-code 7-day 96(\.0)?%\)/, chk.out + chk.err)
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md'], w.as('cc-aaaa'))
  const m = /^shift: handed F901 to @(cc-[a-z0-9]{4}) \(claude-p2\)$/m.exec(go.out)
  assert.ok(m, go.out + go.err); assert.equal(go.code, 0)
  const B = m[1]
  assert.match(w.node(PEERS, ['who'], w.as('cc-aaaa')).out, new RegExp(`@${B}\\b`))
  const row = w.board().split('\n').find(l => l.includes('F901'))
  assert.match(row, new RegExp(`\\[working: @?${B}\\]`)); assert.match(row, /\[owner: @sher\]/)
  const bus = w.bus()
  const h = bus.findIndex(x => x.kind === 'handoff' && x.to === '@' + B && x.ticket === 'F901' && x.from === '@cc-aaaa')
  assert.ok(h >= 0, 'handoff on the bus')
  const r = bus.findIndex(x => x.kind === 'reply' && x.from === '@' + B && x.re === bus[h].id && /^accepted/.test(x.text))
  assert.ok(r > h, 'accepted reply after the handoff, re = its id')
  const st = w.shift(['status'], w.as('cc-aaaa'))
  assert.match(st.out, /job \S+ DONE target @cc-/); assert.match(st.out, /resume: CLAUDE_CONFIG_DIR=.*claude --resume /)
})

test('no beat: reported as not on peers, NOT killed, lock kept, failed no-target, board unchanged', T, async t => {
  const w = world(t)
  const before = w.board()
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md'], w.as('cc-aaaa', { FAKE_NO_BEAT: '1', FAKE_GUARD_S: '85' }))
  assert.match(go.out, /did not appear on peers .*not killed/, go.out + go.err)
  assert.match(go.out, /^shift: failed no-target$/m); assert.match(go.out, /^fallback: stop and tell the owner/m)
  const [f] = w.fakes()
  assert.ok(f && alive(f.pid), 'the fake child is still running when the job ends - nothing killed it')
  const locks = readdirSync(w.sd).filter(n => /^target-[0-9a-f]{12}\.lock$/.test(n))
  assert.ok(locks.some(n => JSON.parse(readFileSync(`${w.sd}/${n}/owner.json`, 'utf8')).code === f.code), 'claude-p2 lock kept')
  assert.equal(w.board(), before)
})

test('late window: appears after the presence timeout, finds nothing handed, stops; board unchanged', T, async t => {
  const w = world(t, { seq: 'profile claude-p2\n' })
  const before = w.board()
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md'], w.as('cc-aaaa', { FAKE_LATE_S: '25', FAKE_GUARD_S: '10' }))
  assert.match(go.out, /^shift: failed no-target$/m, go.out + go.err)
  const [f] = w.fakes()
  await w.waitFor(() => { try { return /shift: nothing was handed to me/.test(readFileSync(`${w.pids}/${f.code}.log`, 'utf8')) } catch { return false } }, 60_000, 'the late fake to stop')
  assert.equal(w.board(), before)
})

test('no accept: unconfirmed, B holds F901', T, async t => {
  const w = world(t)
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md'], w.as('cc-aaaa', { FAKE_NO_ACCEPT: '1' }))
  assert.match(go.out, /^shift: unconfirmed @cc-[a-z0-9]{4} holds F901$/m, go.out + go.err)
  assert.match(go.out, /^fallback: tell the owner$/m)
})

test('teammate only offered: no launch, no assign, owner still @sher', T, async t => {
  const w = world(t, { p2: { five: 5, seven: 95 } })
  const before = w.board()
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md'], w.as('cc-aaaa'))
  assert.match(go.out, /^shift: failed no-target$/m, go.out + go.err)
  const team = w.job().attempts.find(a => a.kind === 'team')
  assert.equal(team?.name, '@asha'); assert.equal(team.result, 'offer not sent: teams outbound not set up')
  assert.equal(w.fakes().length, 0, 'nothing launched')
  assert.equal(w.board(), before)
})

test('phrase: go --to a live fake peer hands F901, no launch', T, async t => {
  const w = world(t)
  w.iam('cc-bbbb')
  const c = spawn(process.execPath, [FAKE, 'codex', 'cc-bbbb', 'cc-bbbb'], { cwd: w.repo, env: w.env, detached: true, stdio: 'ignore', windowsHide: true })
  c.unref()
  await w.waitFor(() => existsSync(`${w.peersDir}/live/cc-bbbb.json`), 30_000, 'cc-bbbb on peers')
  const go = w.shift(['go', '--handoff', 'docs/handoffs/h.md', '--to', '@cc-bbbb'], w.as('cc-aaaa'))
  assert.match(go.out, /^shift: handed F901 to @cc-bbbb \(live peer\)$/m, go.out + go.err)
  assert.deepEqual(w.fakes().map(f => f.code), ['cc-bbbb'], 'no launch')
  assert.match(w.board(), /\[working: @?cc-bbbb\]/)
})

// participants: live records of the owner's sessions (peers beat), the shape the orchestrator reads
const PARTS = [['cc-ppp2', 'claude-p2'], ['cc-ppp3', 'claude-p3'], ['cc-ppp4', 'claude-p4']]
const EXTRA = [['claude-p3', { five: 5, seven: 10 }], ['claude-p4', { five: 5, seven: 30 }]]

test('orchestrator over three sessions: lowest code ticks, F902 -> p3, F903 -> p4', T, async t => {
  const w = world(t, { p2: { five: 5, seven: 50 }, extra: EXTRA, rows: ['- [ ] F902 — e2e2 [owner: @sher]', '- [ ] F903 — e2e3 [owner: @sher]'] })
  w.beat('cc-aaaa', 'claude-p1')
  for (const [c, p] of PARTS) { w.iam(c); w.beat(c, p) }
  assert.equal(w.shift(['orchestrate', 'on', 'F902', 'F903'], w.as('cc-aaaa')).code, 0)
  const tk = w.shift(['tick'], w.as('cc-aaaa'))
  assert.match(tk.out, /^orchestrate: F902 -> @cc-ppp3$/m, tk.out + tk.err)
  assert.match(tk.out, /^orchestrate: F903 -> @cc-ppp4$/m)
  const b = w.board()
  assert.match(b, /F902 .*\[working: @?cc-ppp3\]/); assert.match(b, /F903 .*\[working: @?cc-ppp4\]/)
  assert.ok(w.bus().some(x => x.kind === 'handoff' && x.to === '@cc-ppp3' && x.ticket === 'F902'))
})

test('Relay run pool: tick assigns stages through relay-morpheus; only the assignee dispatches', T, async t => {
  const w = world(t, { extra: EXTRA })
  const renv = { ...w.env, RELAY_DIR: `${w.repo}/.skillator`, RELAY_WORKTREE: 'on', RELAY_TICKET_META: `${w.repo}/nope.sh`, RELAY_LEVEL_CMD: 'echo src=claude-code 5h=10 7d=10 ctx=5 max=10', RELAY_CHAIN_DRIVER: '' }
  const init = w.sh(RELAY, ['init', 'T.md', 'e2e run', 'stage a', 'stage b', 'stage c'], renv)
  assert.equal(init.code, 0, init.err)
  const runFile = init.out.split('\n')[0].trim()
  const id = 'RUN-' + /run-(\d{4,})/i.exec(runFile)[1]
  const text = readFileSync(runFile.startsWith('/') || /^[A-Za-z]:/.test(runFile) ? runFile : `${w.repo}/${runFile}`, 'utf8')
  const [a, b] = ['a', 'b'].map(x => new RegExp(`^\\|\\s*(\\d+)\\s*\\|\\s*stage ${x}\\s*\\|`, 'm').exec(text)[1])
  writeFileSync(`${w.root}/p.txt`, 'do work\n')
  const R = (args, who = 'cc-aaaa') => w.sh(RELAY, [id, ...args], { ...renv, SKILLATOR_SESSION: '@' + who })
  for (const [n, f] of [[a, 'src/a.py'], [b, 'src/b.py']]) { const p = R(['chain', 'plan', n, '--prompt-file', `${w.root}/p.txt`, '--files', f]); assert.equal(p.code, 0, p.err) }
  const d = R(['chain', 'drive', '--driver', '@cc-aaaa']); assert.equal(d.code, 0, d.err)
  w.beat('cc-aaaa', 'claude-p1')
  for (const [c, p] of PARTS.slice(1)) { w.iam(c); w.beat(c, p) }
  const tenv = { ...w.as('cc-aaaa'), RELAY_DIR: renv.RELAY_DIR, RELAY_TICKET_META: renv.RELAY_TICKET_META }
  const on = w.shift(['orchestrate', 'on', '--run', id], tenv); assert.equal(on.code, 0, on.err)
  const tk = w.shift(['tick'], tenv)
  assert.match(tk.out, new RegExp(`^orchestrate: ${id} stage ${a} -> @cc-ppp3$`, 'm'), tk.out + tk.err)
  assert.match(tk.out, new RegExp(`^orchestrate: ${id} stage ${b} -> @cc-ppp4$`, 'm'))
  const st = R(['chain', 'status']).out
  assert.match(st, /^assigned: @cc-ppp3 /m); assert.match(st, /^assigned: @cc-ppp4 /m)
  const notes = w.bus().filter(x => x.kind === 'note' && /orchestrator @cc-aaaa/.test(x.text))
  assert.ok(notes.some(x => x.to === '@cc-ppp3' && x.text.includes(`stage ${a} is assigned to you`)))
  assert.ok(notes.some(x => x.to === '@cc-ppp4' && x.text.includes(`stage ${b} is assigned to you`)))
  const nx = R(['chain', 'next']).out
  assert.match(nx, new RegExp(`^IDLE ${a} assigned @cc-ppp3$`, 'm')); assert.match(nx, new RegExp(`^IDLE ${b} assigned @cc-ppp4$`, 'm'))
  const other = R(['chain', 'dispatch', a, '--driver', '@cc-aaaa'])
  assert.equal(other.code, 2, other.err); assert.match(other.err, /assigned to/)
  const mine = R(['chain', 'dispatch', a, '--driver', '@cc-ppp3'], 'cc-ppp3')
  assert.equal(mine.code, 0, mine.err); assert.match(mine.err + mine.out, new RegExp(`works and commits in: .*\\.s${a}\\b`))
  rmSync(`${w.sd}/tick.stamp`, { force: true })   // past the 120 s rate limit
  const notesBefore = w.bus().filter(x => x.kind === 'note').length
  const again = w.shift(['tick'], tenv)
  assert.equal(again.code, 0); assert.doesNotMatch(again.out, /orchestrate: .* -> /)
  assert.equal(w.bus().filter(x => x.kind === 'note').length, notesBefore, 'no new notes')
  const wt = spawnSync('git', ['worktree', 'list', '--porcelain'], { cwd: w.repo, env: w.env, encoding: 'utf8' }).stdout
  for (const l of wt.split('\n').filter(x => x.startsWith('worktree ')).slice(1)) spawnSync('git', ['worktree', 'remove', '--force', l.slice(9)], { cwd: w.repo, env: w.env })
})

test('arm is visible and expires: on logs by whom; an 8-day-old on reads unarmed (HANDOFF NOW); off --by ops-board', T, async t => {
  const w = world(t)
  const on = w.shift(['on'], w.as('cc-aaaa'))
  assert.match(on.out, /shift armed by @cc-aaaa until /)
  assert.match(readFileSync(`${w.sd}/log`, 'utf8'), /armed by @cc-aaaa/)
  const old = (Date.now() - 8 * 864e5) / 1000; utimesSync(`${w.sd}/on`, old, old)
  writeFileSync(`${w.home}/.claude-p1/quota-cache.json`, JSON.stringify({ src: 'claude-code', '5h': 10, '7d': 97, at: Math.floor(Date.now() / 1000) }))
  const chk = w.sh(WATCH, ['check'], { ...w.env, CLAUDE_CONFIG_DIR: `${w.home}/.claude-p1`, CLAUDE_CODE_SESSION_ID: 'e2e-s8' })
  assert.match(chk.out, /^HANDOFF NOW/, chk.out + chk.err); assert.doesNotMatch(chk.out, /SHIFT NOW/)
  const off = w.shift(['off', '--by', 'ops-board'], w.env)
  assert.equal(off.code, 0, off.err)
  assert.ok(!existsSync(`${w.sd}/on`))
  assert.match(readFileSync(`${w.sd}/log`, 'utf8'), /disarmed by ops-board/)
})
