// F279 T6: with shift-cortana armed for the repo, usage-watch emits SHIFT NOW at 96%
// (7-day, or 5-hour live-only) instead of nothing; 97% HANDOFF NOW is unchanged for an
// unarmed repo or after a shift fired. sh and ps1 must print the same bytes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const hooks = fileURLToPath(new URL('../hooks/', import.meta.url))
const shExe = ['sh', 'C:/Program Files/Git/bin/sh.exe', 'C:/Program Files/Git/usr/bin/sh.exe'].find(
  bin => spawnSync(bin, ['-c', 'exit 0'], { windowsHide: true, timeout: 5000 }).status === 0)
const shPathPrefix = shExe && shExe.includes('/') ? [dirname(shExe), 'C:/Program Files/Git/usr/bin'].join(delimiter) + delimiter : ''
const win = process.platform === 'win32'
const ps = win ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : null
const DROP = ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', 'SKILLATOR_CLI', 'SKILLATOR_PROFILE_DIR', 'CODEX_HOME',
  'CLAUDE_CONFIG_DIR', 'CLAUDE_USAGE_WATCH_DIR', 'AGY_CONFIG_DIR', 'ANTIGRAVITY_APP_DATA_DIR', 'MUSE_CONFIG_DIR', 'CURSOR_LEDGER_PATH',
  'SKILLATOR_CONFIG_DIR', 'CLAUDE_USAGE_HANDOFF_PCT', 'CLAUDE_USAGE_HANDOFF_WEEKLY_PCT', 'CLAUDE_USAGE_SHIFT_PCT', 'SKILLATOR_SHIFT', 'SKILLATOR_NO_REFRESH']

// five: the 5-hour window (.fivehour); main: the main flag (max of every window, context
// included - defaults to five)
function fixture(t, { wk, five, armed, onAgeDays = 0, main }) {
  const root = mkdtempSync(join(tmpdir(), 'shift-trigger-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const repo = join(root, 'repo'), watch = join(root, 'watch')
  mkdirSync(repo); mkdirSync(watch)
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  if ((main ?? five) !== null) writeFileSync(join(watch, 's1'), String(main ?? five))
  if (five !== null) writeFileSync(join(watch, 's1.fivehour'), String(five))
  if (wk !== null) writeFileSync(join(watch, 's1.weekly'), String(wk))
  if (armed) {
    const sd = join(repo, '.git', 'skillator', 'shift-cortana'); mkdirSync(sd, { recursive: true })
    const on = join(sd, 'on'); writeFileSync(on, '{"v":1,"by":"@cc-test"}\n')
    if (onAgeDays) { const t0 = (Date.now() - onAgeDays * 864e5) / 1000; utimesSync(on, t0, t0) }
  }
  const env = { ...process.env, HOME: root, USERPROFILE: root, CODEX_HOME: join(root, 'no-codex') }
  for (const k of DROP) delete env[k]
  Object.assign(env, { CLAUDE_USAGE_WATCH_DIR: watch, CLAUDE_CODE_SESSION_ID: 's1' })
  return { root, repo, watch, env }
}
function runSh(f, mode, extra = {}, stdin = '') {
  const env = { ...f.env, ...extra, PATH: shPathPrefix + (f.env.PATH ?? f.env.Path ?? '') }
  const r = spawnSync(shExe, [join(hooks, 'usage-watch.sh').replace(/\\/g, '/'), mode], { cwd: f.repo, env, input: stdin, encoding: 'utf8', windowsHide: true, timeout: 60000 })
  assert.equal(r.status, 0, r.stderr); return r.stdout.replace(/\r\n/g, '\n').trimEnd()
}
function runPs(f, mode, extra = {}, stdin = '') {
  const r = spawnSync(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(hooks, 'usage-watch.ps1'), '-Mode', mode], { cwd: f.repo, env: { ...f.env, ...extra }, input: stdin, encoding: 'utf8', windowsHide: true, timeout: 60000 })
  assert.equal(r.status, 0, r.stderr); return r.stdout.replace(/\r\n/g, '\n').trimEnd()
}
// both twins, each on its own fresh fixture (check writes one-shot markers); outputs identical
function both(t, opts, mode = 'check', extra = {}, stdin = '') {
  const a = runSh(fixture(t, opts), mode, extra, stdin)
  if (win) assert.equal(runPs(fixture(t, opts), mode, extra, stdin), a, 'sh and ps1 differ')
  return a
}

for (const [wk, five, armed, want] of [
  ['96', '10', true, /^SHIFT NOW \(claude-code 7-day 96%\)\n/],
  ['96', '10', false, /^watch-cortana: .* - ok$/],
  ['97', '10', true, /^SHIFT NOW \(claude-code 7-day 97%\)\n/],
  ['97', '10', false, /^HANDOFF NOW \(claude-code 7-day 97%\)\n/],
  ['50', '96', true, /^SHIFT NOW \(claude-code 5-hour 96%\) live-only\n/],
  ['50', '96', false, /^HANDOFF NOW \(claude-code 96%\)\n/],
]) test(`check wk=${wk} 5h=${five} armed=${armed}`, { skip: !shExe }, t => {
  assert.match(both(t, { wk, five, armed }), want)
})

test('after a shift fired, the next check at 97 gives HANDOFF NOW weekly', { skip: !shExe }, t => {
  const f = fixture(t, { wk: '96', five: '10', armed: true })
  assert.match(runSh(f, 'check'), /^SHIFT NOW \(claude-code 7-day 96%\)/)
  assert.ok(existsSync(join(f.watch, 's1.shift.done')))
  assert.match(runSh(f, 'check'), /^watch-cortana: .* - ok$/)            // once per session
  writeFileSync(join(f.watch, 's1.weekly'), '97')
  assert.match(runSh(f, 'check'), /^HANDOFF NOW \(claude-code 7-day 97%\)/)
  if (win) {
    const g = fixture(t, { wk: '96', five: '10', armed: true })
    assert.match(runPs(g, 'check'), /^SHIFT NOW/); assert.ok(existsSync(join(g.watch, 's1.shift.done')))
    writeFileSync(join(g.watch, 's1.weekly'), '97')
    assert.match(runPs(g, 'check'), /^HANDOFF NOW \(claude-code 7-day 97%\)/)
  }
})

test('SKILLATOR_SHIFT=off disarms', { skip: !shExe }, t => {
  assert.match(both(t, { wk: '97', five: '10', armed: true }, 'check', { SKILLATOR_SHIFT: 'off' }), /^HANDOFF NOW \(claude-code 7-day 97%\)/)
})

test('an on file older than 7 days is unarmed (expired) - wk=97 gives HANDOFF NOW', { skip: !shExe }, t => {
  assert.match(both(t, { wk: '97', five: '10', armed: true, onAgeDays: 8 }), /^HANDOFF NOW \(claude-code 7-day 97%\)/)
})

test('CLAUDE_USAGE_SHIFT_PCT moves the shift threshold; invalid falls back to 96', { skip: !shExe }, t => {
  assert.match(both(t, { wk: '93', five: '10', armed: true }, 'check', { CLAUDE_USAGE_SHIFT_PCT: '93' }), /^SHIFT NOW \(claude-code 7-day 93%\)/)
  assert.match(both(t, { wk: '93', five: '10', armed: true }, 'check', { CLAUDE_USAGE_SHIFT_PCT: 'x' }), /- ok$/)
})

test('order text names shift.mjs go --handoff and the three preserve steps', { skip: !shExe }, t => {
  const out = both(t, { wk: '96', five: '10', armed: true })
  assert.match(out, /Usage has reached 96% of the 7-day limit and shift-cortana is armed\. In order: \(1\) if any subagent/)
  assert.match(out, /\(2\) invoke skillator:tickets-zordon to sync TICKETS\.md/)
  assert.match(out, /\(3\) invoke skillator:handoff-cortana and write the document/)
  assert.match(out, /Ruling: shift at 96%/)
  assert.match(out, /\(4\) run node \S*shift-cortana\/scripts\/shift\.mjs go --handoff HANDOFF-PATH \[--run RUN-xxxx\] with a 600000 ms tool timeout/)
  assert.match(out, /fallback: line says\. Do not start new work\.$/)
  assert.doesNotMatch(out, /live-only/)
  const five = both(t, { wk: '50', five: '96', armed: true })
  assert.match(five, /shift\.mjs go --handoff HANDOFF-PATH --live-only/); assert.match(five, /stop as a 5-hour pause/)
})

test('gate (Stop stdin) emits a block whose reason starts with the SHIFT order when armed', { skip: !shExe }, t => {
  const stdin = '{"session_id":"s1","stop_hook_active":false}'
  const out = both(t, { wk: '96', five: '10', armed: true }, 'gate', {}, stdin)
  const j = JSON.parse(out)
  assert.equal(j.decision, 'block'); assert.match(j.reason, /^Usage has reached 96% of the 7-day limit and shift-cortana is armed\./)
  const un = both(t, { wk: '96', five: '10', armed: false }, 'gate', {}, stdin)
  assert.equal(un, '')
  const five = JSON.parse(both(t, { wk: '50', five: '96', armed: true }, 'gate', {}, stdin))
  assert.match(five.reason, /^Usage has reached 96% of the 5-hour limit and shift-cortana is armed\./)
})

test('claude session with no flag file falls back to a fresh profile quota-cache.json', { skip: !shExe }, t => {
  const mk = () => {
    const f = fixture(t, { wk: null, five: null, armed: true })
    const prof = join(f.root, 'prof'); mkdirSync(prof)
    writeFileSync(join(prof, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '5h': 10, '7d': 96.4, at: Math.floor(Date.now() / 1000) }))
    return { f, prof }
  }
  const a = mk(); const out = runSh(a.f, 'check', { CLAUDE_CONFIG_DIR: a.prof })
  assert.match(out, /^SHIFT NOW \(claude-code 7-day 96\.4%\)/)
  if (win) { const b = mk(); assert.equal(runPs(b.f, 'check', { CLAUDE_CONFIG_DIR: b.prof }), out) }
})

test('SHIFT NOW 5-hour names the 5-hour window only: a 96% context window never shifts', { skip: !shExe }, t => {
  const out = both(t, { wk: '50', five: '10', main: '96', armed: true })
  assert.doesNotMatch(out, /SHIFT NOW/); assert.match(out, /^HANDOFF NOW \(claude-code 96%\)/)
  assert.match(both(t, { wk: '50', five: '96.5', main: '97', armed: true }), /^SHIFT NOW \(claude-code 5-hour 96\.5%\) live-only\n/)
  const g = JSON.parse(both(t, { wk: '50', five: '10', main: '96', armed: true }, 'gate', {}, '{"session_id":"s1","stop_hook_active":false}'))
  assert.doesNotMatch(g.reason, /shift-cortana is armed/)
})

test('CLAUDE_USAGE_SHIFT_PCT with a trailing dot (96. / 9.) is invalid and falls back to 96 in both twins', { skip: !shExe }, t => {
  assert.match(both(t, { wk: '50', five: '10', armed: true }, 'check', { CLAUDE_USAGE_SHIFT_PCT: '9.' }), /- ok$/)
  assert.match(both(t, { wk: '96', five: '10', armed: true }, 'check', { CLAUDE_USAGE_SHIFT_PCT: '96.' }), /^SHIFT NOW \(claude-code 7-day 96%\)/)
})
