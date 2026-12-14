// F279 T4: launch specs per CLI, visible window per platform (DESIGN 7). No real window,
// session or CLI is ever started here: every spawn is a fake.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { launchSpec, launch, held, resumeLine, PROMPT } from './launch.mjs'
import { sessionCode } from '../../peers-uhura/scripts/peers.mjs'

const U = '11111111-2222-3333-4444-555555555555'
const B0 = n => '/b/' + n   // the session binary resolver: absolute, never a PATH/cwd guess
const p = { cli: 'claude', dir: '/h/.claude-w', name: 'w' }
const o = { repo: '/r', prompt: 'P', env: {}, uuid: U, bin: B0, wrapperPath: '/g/1.sh' }

test('claude spec: interactive, session-id, config dir, code from uuid, env scrubbed in the wrapper', () => {
  const s = launchSpec({ cli: 'claude', dir: 'C:/h/.claude-w', name: 'w' }, { repo: 'C:/r', prompt: 'P', env: { CLAUDE_CODE_SESSION_ID: 'old', SKILLATOR_SESSION: '@cc-old', CODEX_HOME: '/x' }, uuid: U, platform: 'win32', which: n => n === 'wt.exe' ? 'C:/wt.exe' : null, bin: B0, wrapperPath: 'C:/g/jobs/1.launch.cmd' })
  assert.deepEqual(s.argv, ['/b/claude', '--session-id', U, 'P'])            // no -p in a window
  assert.equal(s.env.CLAUDE_CONFIG_DIR, 'C:/h/.claude-w')
  assert.equal(s.env.CLAUDE_CODE_SESSION_ID, undefined); assert.equal(s.env.SKILLATOR_SESSION, undefined); assert.equal(s.env.CODEX_HOME, undefined)
  assert.match(s.wrapper.text, /set "CLAUDE_CONFIG_DIR=C:\/h\/\.claude-w"/); assert.match(s.wrapper.text, /set CLAUDE_CODE_SESSION_ID=\r?\n/); assert.match(s.wrapper.text, /cd \/d "C:\/r"/)
  assert.match(s.wrapper.text, /\r\n/)
  assert.match(s.wrapper.text, /"\/b\/claude" --session-id 11111111-2222-3333-4444-555555555555 "P"/)
  assert.equal(s.code, 'cc-' + sessionCode(U)); assert.deepEqual(s.identityEnv, { CLAUDE_CODE_SESSION_ID: U }); assert.equal(s.sid, U)
  assert.equal(s.how, 'window'); assert.equal(s.opener.cmd, 'C:/wt.exe'); assert.equal(s.note, null)
  assert.deepEqual(s.opener.args.slice(0, 4), ['-w', 'new', 'new-tab', '--title'])
  assert.deepEqual(s.opener.args.slice(4), ['shift @' + s.code, '-d', 'C:/r', s.opener.args[7], '/k', 'C:/g/jobs/1.launch.cmd']); assert.match(s.opener.args[7], /^[A-Za-z]:\/.*\/System32\/cmd\.exe$/)
  assert.equal(s.wrapper.path, 'C:/g/jobs/1.launch.cmd')
})

test('win32 without wt.exe opens with start', () => {
  const s = launchSpec({ cli: 'claude', dir: 'C:/h/.c', name: 'c' }, { repo: 'C:/r', prompt: 'P', env: {}, uuid: U, platform: 'win32', which: () => null, bin: B0, wrapperPath: 'C:/g/1.cmd' })
  assert.match(s.opener.cmd, /cmd(\.exe)?$/i); assert.ok(s.opener.args.includes('start')); assert.equal(s.how, 'window')
  assert.deepEqual(s.opener.args.slice(-3), [s.opener.cmd, '/k', 'C:/g/1.cmd'])
})

test('darwin uses Terminal via osascript; linux picks the first terminal; no display -> headless with a note', () => {
  const d = launchSpec(p, { ...o, platform: 'darwin', which: () => '/usr/bin/osascript' })
  assert.equal(d.opener.cmd, '/usr/bin/osascript'); assert.match(d.opener.args[1], /tell application "Terminal" to do script "sh '\/g\/1\.sh'"/)
  const l = launchSpec(p, { ...o, platform: 'linux', env: { DISPLAY: ':0' }, which: n => n === 'gnome-terminal' ? '/usr/bin/gnome-terminal' : null })
  assert.equal(l.opener.cmd, '/usr/bin/gnome-terminal'); assert.deepEqual(l.opener.args, ['--', 'sh', '/g/1.sh'])
  assert.equal(launchSpec(p, { ...o, platform: 'linux', env: { WAYLAND_DISPLAY: 'w' }, which: n => n === 'x-terminal-emulator' ? '/usr/bin/x' : '/usr/bin/other' }).opener.cmd, '/usr/bin/x')
  const h = launchSpec(p, { ...o, platform: 'linux', env: {}, which: () => '/usr/bin/xterm' })
  assert.equal(h.how, 'headless'); assert.equal(h.opener, null); assert.ok(h.argv.includes('-p')); assert.match(h.note, /no terminal window available/)
  const none = launchSpec(p, { ...o, platform: 'linux', env: { DISPLAY: ':0' }, which: () => null })
  assert.equal(none.how, 'headless'); assert.match(none.note, /no terminal window available \(no terminal found\)/)
  const k = launchSpec(p, { ...o, platform: 'linux', env: { DISPLAY: ':0', SKILLATOR_SHIFT_TERMINAL: 'kitty --' }, which: () => null })
  assert.equal(k.opener.cmd, 'kitty'); assert.deepEqual(k.opener.args, ['--', 'sh', '/g/1.sh'])
  const nd = launchSpec(p, { ...o, platform: 'darwin', which: () => null })
  assert.equal(nd.how, 'headless')
})

test('POSIX wrapper: export/unset, cd, exec the double-quoted command', () => {
  const s = launchSpec(p, { ...o, platform: 'linux', env: { DISPLAY: ':0' }, which: () => '/usr/bin/xterm' })
  assert.match(s.wrapper.text, /^#!\/bin\/sh\n/)
  assert.match(s.wrapper.text, /export CLAUDE_CONFIG_DIR='\/h\/\.claude-w'\n/)
  assert.match(s.wrapper.text, /unset CLAUDE_CODE_SESSION_ID\n/)
  assert.match(s.wrapper.text, /cd '\/r' \|\| exit 1\n/)
  assert.match(s.wrapper.text, /exec '\/b\/claude' --session-id 11111111-2222-3333-4444-555555555555 "P"\n/)
  assert.doesNotMatch(s.wrapper.text, /\r/)
})

test('unsafe characters in a path are refused, never escaped', () => {
  assert.throws(() => launchSpec({ cli: 'claude', dir: 'C:/h/a&b', name: 'x' }, { repo: 'C:/r', prompt: 'P', env: {}, uuid: U, platform: 'win32', which: () => null, bin: B0, wrapperPath: 'C:/g/1.cmd' }), /launch-failed: unsafe path/)
  for (const bad of ['C:/r%x', 'C:/r"x', 'C:/r!x', 'C:/r$x', 'C:/r`x', 'C:/r^x', 'C:/r|x', 'C:/r<x', 'C:/r\nx', 'C:/r;x'])
    assert.throws(() => launchSpec({ cli: 'claude', dir: 'C:/h/c', name: 'x' }, { repo: bad, prompt: 'P', env: {}, uuid: U, platform: 'win32', which: () => null, bin: B0, wrapperPath: 'C:/g/1.cmd' }), /launch-failed: unsafe path/, bad)
  assert.throws(() => launchSpec(p, { ...o, platform: 'linux', env: {}, which: () => null, repo: "/r/o'b" }), /launch-failed: unsafe path/)
  assert.throws(() => launchSpec(p, { ...o, platform: 'linux', env: {}, which: () => null, prompt: 'a"b' }), /launch-failed: unsafe path/)
})

test('launch resolves {how, via} and never a pid', async () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-launch-'))
  try {
    const calls = []
    const spawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts })
      const c = new EventEmitter(); c.pid = 4242; c.unref = () => {}
      setImmediate(() => { c.emit('spawn'); c.emit('exit', 0, null) })
      return c
    }
    const wp = join(d, '1.launch.cmd').replace(/\\/g, '/')
    const s = launchSpec({ cli: 'claude', dir: 'C:/h/.c', name: 'c' }, { repo: 'C:/r', prompt: 'P', env: {}, uuid: U, platform: 'win32', which: n => n === 'wt.exe' ? 'C:/wt.exe' : null, bin: B0, wrapperPath: wp })
    const r = await launch(s, { spawn })
    assert.equal(r.how, 'window'); assert.equal(r.via, 'wt'); assert.equal('pid' in r, false)
    assert.equal(readFileSync(wp, 'utf8'), s.wrapper.text)
    assert.equal(calls.length, 1); assert.equal(calls[0].cmd, 'C:/wt.exe'); assert.equal(calls[0].opts.detached, true); assert.ok(!calls[0].opts.shell)
    // opener exit != 0 -> launch-failed
    const bad = (cmd, args, opts) => { const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => { c.emit('spawn'); c.emit('exit', 3, null) }); return c }
    await assert.rejects(launch(s, { spawn: bad }), /launch-failed: wt exit 3/)
    // spawn error -> launch-failed
    const err = () => { const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit('error', new Error('ENOENT'))); return c }
    await assert.rejects(launch(s, { spawn: err }), /launch-failed: wt ENOENT/)
    // headless: spawns argv detached with the session env, stdout to the child log
    const h = launchSpec(p, { ...o, platform: 'linux', env: {}, which: () => null, bin: B0, wrapperPath: join(d, '2.launch.sh').replace(/\\/g, '/') })
    calls.length = 0
    const hr = await launch(h, { spawn, childLog: join(d, '2.child.log') })
    assert.deepEqual(hr, { how: 'headless', via: 'headless', note: h.note })
    assert.equal(calls[0].cmd, '/b/claude'); assert.deepEqual(calls[0].args, ['-p', '--session-id', U, 'P']); assert.equal(calls[0].opts.env.CLAUDE_CONFIG_DIR, '/h/.claude-w')
    assert.equal(calls[0].opts.windowsHide, true); assert.equal(calls[0].opts.cwd, '/r')
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('darwin: osascript failing degrades to headless with a note', async () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-launch-'))
  try {
    const calls = []
    const spawn = (cmd, args, opts) => {
      calls.push(cmd)
      const c = new EventEmitter(); c.unref = () => {}
      setImmediate(() => { c.emit('spawn'); if (cmd.endsWith('osascript')) c.emit('exit', 1, null) })
      return c
    }
    const s = launchSpec(p, { ...o, platform: 'darwin', which: () => '/usr/bin/osascript', bin: B0, wrapperPath: join(d, '1.launch.sh').replace(/\\/g, '/') })
    const r = await launch(s, { spawn, childLog: join(d, '1.child.log') })
    assert.equal(r.how, 'headless'); assert.match(r.note, /no terminal window available \(osascript exit 1\)/)
    assert.deepEqual(calls, ['/usr/bin/osascript', '/b/claude'])
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('codex spec: interactive codex, CODEX_HOME, minted SKILLATOR_SESSION', () => {
  const s = launchSpec({ cli: 'codex', dir: '/h/.codex-w', name: 'codex-w' }, { repo: '/r', prompt: 'P', env: { DISPLAY: ':0', CLAUDE_CODE_SESSION_ID: 'x', CODEX_THREAD_ID: 't' }, rand: 'ab12', platform: 'linux', which: () => '/usr/bin/xterm', bin: B0, wrapperPath: '/g/1.sh' })
  assert.notEqual(s.argv[1], 'exec'); assert.equal(s.env.CODEX_HOME, '/h/.codex-w')
  assert.deepEqual(s.argv, ['/b/codex-w', 'P'])                                // the profile's launcher when on PATH
  assert.equal(s.env.SKILLATOR_SESSION, '@cx-ab12'); assert.equal(s.code, 'cx-ab12'); assert.equal(s.sid, 'cx-ab12')
  assert.equal(s.env.CLAUDE_CODE_SESSION_ID, undefined); assert.equal(s.env.CODEX_THREAD_ID, undefined)
  assert.deepEqual(s.identityEnv, { SKILLATOR_SESSION: '@cx-ab12' })
  assert.match(s.wrapper.text, /export SKILLATOR_SESSION='@cx-ab12'/)
  const plain = launchSpec({ cli: 'codex', dir: '/h/.codex', name: 'codex' }, { repo: '/r', prompt: 'P', env: {}, rand: 'zz99', platform: 'linux', which: () => null, bin: B0, wrapperPath: '/g/1.sh' })
  assert.deepEqual(plain.argv, ['/b/codex', 'exec', 'P'])                       // headless degrade
  assert.ok(/^cx-[a-z0-9]{4}$/.test(launchSpec({ cli: 'codex', dir: '/h/.codex', name: 'codex' }, { repo: '/r', prompt: 'P', env: {}, platform: 'linux', which: () => null, bin: B0, wrapperPath: '/g/1.sh' }).code))
})

test('other CLIs are unsupported', () => {
  for (const cli of ['agy', 'cursor', 'pi', 'opencode', 'gemini', 'muse', 'grok'])
    assert.throws(() => launchSpec({ cli, dir: '/h/.x' }, { repo: '/r', prompt: 'P', env: {} }), new RegExp(`launch unsupported \\(v1\\): ${cli}`))
})

test('never a bypass flag', () => {
  for (const cli of ['claude', 'codex']) for (const platform of ['win32', 'linux']) {
    const s = launchSpec({ cli, dir: '/d', name: 'n' }, { repo: '/r', prompt: 'P', env: {}, rand: 'ab12', uuid: U, platform, which: () => null, bin: B0, wrapperPath: '/g/1' })
    assert.ok(![...s.argv, s.wrapper.text].some(a => /dangerously|bypass|yolo/i.test(a)))
  }
})

test('fake launcher only with the test flag; replaces the opener, still writes the wrapper, how=window', () => {
  const q = { cli: 'claude', dir: '/d', name: 'n' }, oo = { repo: '/r', prompt: 'P', uuid: U, platform: 'win32', which: () => 'C:/wt.exe', bin: B0, wrapperPath: '/g/1.cmd' }
  assert.notEqual(launchSpec(q, { ...oo, env: { SKILLATOR_SHIFT_LAUNCHER: '/f.mjs' } }).opener.cmd, process.execPath)
  const f = launchSpec(q, { ...oo, env: { SKILLATOR_SHIFT_LAUNCHER: '/f.mjs', SKILLATOR_SHIFT_TEST: '1' } })
  assert.equal(f.opener.cmd, process.execPath); assert.deepEqual(f.opener.args, ['/f.mjs', 'claude', f.code, U]); assert.equal(f.how, 'window'); assert.ok(f.wrapper.text.length > 0)
  assert.equal(launchSpec(q, { ...oo, env: { SKILLATOR_SHIFT_LAUNCHER: '/f.mjs', NODE_ENV: 'test' } }).opener.cmd, process.execPath)
  // a fake window never even reaches for a real terminal on a display-less box
  assert.equal(launchSpec(q, { ...oo, platform: 'linux', which: () => null, env: { SKILLATOR_SHIFT_LAUNCHER: '/f.mjs', SKILLATOR_SHIFT_TEST: '1' } }).how, 'window')
})

test('fake launcher spawn resolves on spawn with via fake and the session env', async () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-launch-'))
  try {
    const calls = []
    const spawn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit('spawn')); return c }
    const f = launchSpec({ cli: 'claude', dir: '/d', name: 'n' }, { repo: '/r', prompt: 'P', uuid: U, platform: 'linux', which: () => null, bin: B0, wrapperPath: join(d, '1.sh').replace(/\\/g, '/'), env: { SKILLATOR_SHIFT_LAUNCHER: '/f.mjs', SKILLATOR_SHIFT_TEST: '1' } })
    assert.deepEqual(await launch(f, { spawn }), { how: 'window', via: 'fake', note: null })
    assert.equal(calls[0].opts.env.CLAUDE_CONFIG_DIR, '/d'); assert.equal(calls[0].opts.detached, true)
  } finally { rmSync(d, { recursive: true, force: true }) }
})

test('held: hold file without off', () => {
  const r = mkdtempSync(join(tmpdir(), 'shift-held-'))
  try {
    assert.equal(held(r, {}), false)
    mkdirSync(join(r, '.skillator')); writeFileSync(join(r, '.skillator', 'watchdog.hold'), '')
    assert.equal(held(r, {}), true)
    writeFileSync(join(r, '.skillator', 'watchdog.off'), '')
    assert.equal(held(r, {}), false)
    mkdirSync(join(r, 'relay')); writeFileSync(join(r, 'relay', 'watchdog.hold'), '')
    assert.equal(held(r, { RELAY_DIR: 'relay' }), true)
  } finally { rmSync(r, { recursive: true, force: true }) }
})

test('resumeLine per cli', () => {
  assert.equal(resumeLine({ cli: 'claude', dir: '/h/.claude-w' }, { sid: U }), `CLAUDE_CONFIG_DIR=/h/.claude-w claude --resume ${U}`)
  assert.equal(resumeLine({ cli: 'codex', dir: '/h/.codex-w' }, { sid: 'cx-ab12' }), 'CODEX_HOME=/h/.codex-w codex resume --last')
})

test('PROMPT interpolates only validated values and carries the nothing-handed guard', () => {
  assert.throws(() => PROMPT({ from: 'cc-x;rm', run: null, handoff: 'docs/h.md', peers: '/p/peers.mjs' }))
  assert.throws(() => PROMPT({ from: 'cc-o0kb', run: 'RUN-1;x', handoff: 'docs/h.md', peers: '/p/peers.mjs' }))
  assert.throws(() => PROMPT({ from: 'cc-o0kb', run: null, handoff: 'docs/h&x.md', peers: '/p/peers.mjs' }))
  const t = PROMPT({ from: 'cc-o0kb', run: 'RUN-0042', handoff: 'docs/h.md', peers: '/p/peers.mjs' })
  assert.match(t, /resume RUN-0042 from its Relay Morpheus run record/)
  assert.match(t, /shift: nothing was handed to me/)
  assert.match(t, /node \/p\/peers\.mjs beat/); assert.match(t, /send @cc-o0kb reply/)
  assert.doesNotMatch(t, /["%^&|<>!$`]/)
  const n = PROMPT({ from: 'cc-o0kb', run: null, handoff: 'docs/h.md', peers: '/p/peers.mjs' })
  assert.match(n, /execute the handoff docs\/h\.md with skillator:resume-cortana/)
  assert.doesNotMatch(n, /RUN-|["%^&|<>!$`]/)
})

// F279 T4 held-verify fixes: absolute binaries, UNC refusal, credential isolation
const BIN = n => (n.startsWith('codex-') ? null : '/opt/bin/' + n)
test('absolute binaries: cmd.exe from SystemRoot; claude/codex resolved to absolute paths, refused if unresolvable', () => {
  const env = { SystemRoot: 'C:\\Windows' }
  const s = launchSpec({ cli: 'claude', dir: 'C:/h/.c', name: 'c' }, { repo: 'C:/r', prompt: 'P', env, uuid: U, platform: 'win32', which: () => null, bin: n => 'C:/Tools/' + n + '.exe', wrapperPath: 'C:/g/1.cmd' })
  assert.equal(s.opener.cmd, 'C:/Windows/System32/cmd.exe')
  assert.deepEqual(s.opener.args.slice(-3), ['C:/Windows/System32/cmd.exe', '/k', 'C:/g/1.cmd'])
  assert.equal(s.argv[0], 'C:/Tools/claude.exe'); assert.equal(s.headlessArgv[0], 'C:/Tools/claude.exe')
  assert.match(s.wrapper.text, /"C:\/Tools\/claude\.exe" --session-id /)
  const w = launchSpec({ cli: 'claude', dir: 'C:/h/.c', name: 'c' }, { repo: 'C:/r', prompt: 'P', env, uuid: U, platform: 'win32', which: n => n === 'wt.exe' ? 'C:/wt.exe' : null, bin: n => 'C:/Tools/' + n + '.exe', wrapperPath: 'C:/g/1.cmd' })
  assert.deepEqual(w.opener.args.slice(-3), ['C:/Windows/System32/cmd.exe', '/k', 'C:/g/1.cmd'])
  const x = launchSpec({ cli: 'codex', dir: '/h/.codex', name: 'codex' }, { repo: '/r', prompt: 'P', env: {}, rand: 'ab12', platform: 'linux', which: () => null, bin: BIN, wrapperPath: '/g/1.sh' })
  assert.deepEqual(x.argv, ['/opt/bin/codex', 'exec', 'P']); assert.match(x.wrapper.text, /exec '\/opt\/bin\/codex' exec "P"/)
  for (const bad of [() => null, () => 'claude', () => './claude', () => '//srv/share/claude'])
    assert.throws(() => launchSpec(p, { ...o, platform: 'linux', env: {}, which: () => null, bin: bad }), /launch-failed: (no claude binary|unc path)/)
})
test('default binary lookup skips PATH entries that are relative or inside the repo or cwd', () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-bin-'))
  try {
    const repo = join(d, 'repo'), good = join(d, 'good')
    mkdirSync(join(repo, 'bin'), { recursive: true }); mkdirSync(good)
    for (const f of [join(repo, 'claude'), join(repo, 'bin', 'claude'), join(good, 'claude')]) writeFileSync(f, '')
    const env = { DISPLAY: ':0', PATH: ['.', repo, join(repo, 'bin'), good].join(process.platform === 'win32' ? ';' : ':') }
    const s = launchSpec(p, { ...o, bin: null, repo: repo.replace(/\\/g, '/'), platform: 'linux', env, which: () => '/usr/bin/xterm' })
    assert.equal(s.argv[0], join(good, 'claude').replace(/\\/g, '/'))
    const none = { ...env, PATH: ['.', repo].join(process.platform === 'win32' ? ';' : ':') }
    assert.throws(() => launchSpec(p, { ...o, bin: null, repo: repo.replace(/\\/g, '/'), platform: 'linux', env: none, which: () => '/usr/bin/xterm' }), /launch-failed: no claude binary/)
  } finally { rmSync(d, { recursive: true, force: true }) }
})
test('UNC repo or profile paths are refused', () => {
  for (const [dir, repo] of [['//srv/h/.c', 'C:/r'], ['C:/h/.c', '//srv/r'], ['\\\\srv\\h\\.c', 'C:/r'], ['C:/h/.c', '\\\\srv\\r']])
    assert.throws(() => launchSpec({ cli: 'claude', dir, name: 'c' }, { repo, prompt: 'P', env: {}, uuid: U, platform: 'win32', which: () => null, bin: n => 'C:/T/' + n + '.exe', wrapperPath: 'C:/g/1.cmd' }), /launch-failed: unc path/, `${dir} ${repo}`)
})
test('credential isolation: API keys and tokens are unset in spec.env and in both wrappers', () => {
  const KEYS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY']
  const env = Object.fromEntries(KEYS.map(k => [k, 'secret']))
  for (const cli of ['claude', 'codex']) for (const platform of ['win32', 'linux']) {
    const s = launchSpec({ cli, dir: '/h/.x', name: 'x' }, { repo: '/r', prompt: 'P', env: { ...env, DISPLAY: ':0' }, rand: 'ab12', uuid: U, platform, which: () => '/usr/bin/xterm', bin: BIN, wrapperPath: '/g/1' })
    for (const k of KEYS) {
      assert.equal(s.env[k], undefined, `${cli} ${platform} ${k}`)
      assert.match(s.wrapper.text, platform === 'win32' ? new RegExp(`set ${k}=\\r\\n`) : new RegExp(`unset ${k}\\n`), `${cli} ${platform} ${k}`)
    }
    assert.doesNotMatch(s.wrapper.text, /secret/)
  }
})

// F279 T4 re-verify: N1 the caller's profile selectors never ride into B; N3 terminal lookup exclusions
test('N1: A\'s SKILLATOR_PROFILE_DIR / CLAUDE_USAGE_WATCH_DIR / SKILLATOR_CLI / SKILLATOR_SESSION are unset for both CLIs', () => {
  const KEYS = ['SKILLATOR_PROFILE_DIR', 'CLAUDE_USAGE_WATCH_DIR', 'SKILLATOR_CLI']
  const env = { SKILLATOR_PROFILE_DIR: '/h/.claude-a', CLAUDE_USAGE_WATCH_DIR: '/h/.claude-a/handoff-watch', SKILLATOR_CLI: 'claude', SKILLATOR_SESSION: '@cc-aaaa', DISPLAY: ':0' }
  for (const cli of ['claude', 'codex']) for (const platform of ['win32', 'linux']) {
    const s = launchSpec({ cli, dir: '/h/.y', name: 'y' }, { repo: '/r', prompt: 'P', env, rand: 'ab12', uuid: U, platform, which: () => '/usr/bin/xterm', bin: BIN, wrapperPath: '/g/1' })
    for (const k of KEYS) {
      assert.equal(s.env[k], undefined, `${cli} ${platform} ${k}`)
      assert.match(s.wrapper.text, platform === 'win32' ? new RegExp(`set ${k}=\\r\\n`) : new RegExp(`unset ${k}\\n`), `${cli} ${platform} ${k}`)
    }
    assert.notEqual(s.env.SKILLATOR_SESSION, '@cc-aaaa'); assert.doesNotMatch(s.wrapper.text, /claude-a/)
  }
})
test('N3: wt.exe / osascript / linux terminal lookup skips relative, repo and cwd PATH entries', () => {
  const d = mkdtempSync(join(tmpdir(), 'shift-term-'))
  try {
    const repo = join(d, 'repo'), good = join(d, 'good'), sep = process.platform === 'win32' ? ';' : ':'
    mkdirSync(repo); mkdirSync(good)
    for (const n of ['wt.exe', 'osascript', 'xterm']) { writeFileSync(join(repo, n), ''); writeFileSync(join(good, n), '') }
    const R = repo.replace(/\\/g, '/'), G = good.replace(/\\/g, '/')
    const base = { repo: R, prompt: 'P', uuid: U, bin: B0, wrapperPath: '/g/1.sh' }
    const env = { PATH: ['.', repo, good].join(sep), DISPLAY: ':0' }
    assert.equal(launchSpec(p, { ...base, platform: 'win32', env }).opener.cmd, G + '/wt.exe')
    assert.equal(launchSpec(p, { ...base, platform: 'darwin', env }).opener.cmd, G + '/osascript')
    assert.equal(launchSpec(p, { ...base, platform: 'linux', env }).opener.cmd, G + '/xterm')
    const only = { PATH: ['.', repo].join(sep), DISPLAY: ':0' }
    assert.equal(launchSpec(p, { ...base, platform: 'linux', env: only }).how, 'headless')
    assert.equal(launchSpec(p, { ...base, platform: 'win32', env: only }).via, 'start')
  } finally { rmSync(d, { recursive: true, force: true }) }
})
