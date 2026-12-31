import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { keyOf, parseArgs, terminalInput, USAGE } from '../app'
const tmpDirs: string[] = []
const mkTmp = (prefix: string): string => { const d = mkdtempSync(prefix); tmpDirs.push(d); return d }
// A279: a poll's child process can hold its folder for a moment after the app quits; rmSync does not retry EBUSY there
after(async () => {
  const held: unknown[] = []   // one held folder does not leave the later ones
  for (const d of tmpDirs) for (let left = 50; ; left--) {
    try { rmSync(d, { recursive: true, force: true }); break } catch (e) { if (!left) { held.push(e); break } await new Promise(r => setTimeout(r, 200)) }
  }
  if (held.length) throw new AggregateError(held, held.length + ' test folders not removed')
})

// The launchers end to end: `--once` draws one frame through ops.sh / ops.ps1, against
// a fixture repo and against this repo (read-only), with a fixture skills dir whose
// scripts print canned facts and log every call - never the real scripts, so no real
// hold is set or released and no board or team file is written.
const ops = resolve(import.meta.dirname, '..')
const win = process.platform === 'win32'
const hasSh = spawnSync('sh', ['-c', 'exit 0']).status === 0
const MACHINE = 'DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=100000000000\nMEM_FREE=9000000000\nHOLD=-\n'
const RUNS = 'RUN-0099  fixture run  1/2 done  (stage 2 open)\n'

// A skills dir: pending --machine, relay list / chain status / chain decide and usage-watch
// level answer from fixtures; ticket-meta and the watchdog refuse. Every call is logged.
function fixtureSkills(): { dir: string; log: string } {
  const dir = mkTmp(join(tmpdir(), 'ops-skills-'))
  const log = join(dir, 'calls.log')
  writeFileSync(log, '')
  const put = (rel: string, sh: string, ps: string) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true })
    writeFileSync(join(dir, rel + '.sh'), `printf '%s\\n' "$(basename "$0") $*" >> '${log.replace(/\\/g, '/')}'\n${sh}\n`)
    writeFileSync(join(dir, rel + '.ps1'), `Add-Content -LiteralPath '${log}' -Value ((Split-Path -Leaf $PSCommandPath) + ' ' + ($args -join ' '))\n$all = $args -join ' '\n${ps}\n`)
  }
  const m = MACHINE.trimEnd().split('\n')
  put('tickets-zordon/scripts/ticket-meta', 'echo "fixture: no writes" >&2; exit 1', '[Console]::Error.WriteLine("fixture: no writes"); exit 1')
  put('tickets-zordon/scripts/pending',
    `case "$*" in *--machine*) printf '%s\\n' ${m.map(l => `'${l}'`).join(' ')} ;; *) exit 1 ;; esac`,
    `if ($all -match '--machine') { ${m.map(l => `Write-Output '${l}'`).join('; ')} } else { exit 1 }`)
  put('relay-morpheus/hooks/relay-morpheus',
    `case "$*" in list*) printf '%s\\n' '${RUNS.trimEnd()}' ;; *'chain status'*) printf '' ;; *'chain decide'*) echo UNOBSERVABLE ;; *) echo "fixture: no $*" >&2; exit 1 ;; esac`,
    `if ($all -match 'list') { Write-Output '${RUNS.trimEnd()}' } elseif ($all -match 'status') { } elseif ($all -match 'decide') { Write-Output 'UNOBSERVABLE' } else { [Console]::Error.WriteLine('fixture: no ' + $all); exit 1 }`)
  put('watch-cortana/hooks/usage-watch', 'echo "src=none 5h=- 7d=- ctx=- max=-"', "Write-Output 'src=none 5h=- 7d=- ctx=- max=-'")
  return { dir, log }
}

// The env with PATH (whatever its case on Windows) led by `dir`.
function withPath(dir: string): NodeJS.ProcessEnv {
  const env = { ...process.env }
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  env[key] = dir + (win ? ';' : ':') + (env[key] ?? '')
  return env
}

type Launcher = 'sh' | 'ps1'
function launch(kind: Launcher, repo: string, args: string[], env: NodeJS.ProcessEnv = process.env) {
  const r = kind === 'sh'
    ? spawnSync('sh', [join(ops, 'ops.sh'), repo, ...args], { encoding: 'utf8', env })
    : spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(ops, 'ops.ps1'), '-Repo', repo, ...args], { encoding: 'utf8', env })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '' }
}
const launchers: [Launcher, boolean][] = [['sh', !hasSh], ['ps1', !win]]

function fixtureRepo(): string {
  const t = mkTmp(join(tmpdir(), 'ops-app-'))
  execFileSync('git', ['init', '-q'], { cwd: t })
  writeFileSync(join(t, 'TICKETS.md'), '# Tickets\n\n## Features\n\n- [ ] F1 — Dark mode [owner: @asha]\n- [~] F2 — Bulk delete\n')
  mkdirSync(join(t, '.skillator'))
  writeFileSync(join(t, '.skillator/team.md'), '- @asha: a@x\n')
  return t
}

const ONCE = ['--once', '--cols', '80', '--rows', '20', '--no-color']

for (const [kind, skip] of launchers) {
  test(`${kind}: --once draws the fixture repo's board at 80 columns, the band from the scripts' facts`, { skip }, () => {
    const t = fixtureRepo()
    const s = fixtureSkills()
    const r = launch(kind, t, [...ONCE, '--skills', s.dir])
    assert.equal(r.code, 0, r.err)
    const lines = r.out.replace(/\r?\n$/, '').split(/\r?\n/)
    assert.equal(lines.length, 20, r.out)
    for (const l of lines) { assert.ok([...l].length <= 80, l); assert.doesNotMatch(l, /\x1b/) }
    // F75 + F79 + F160: seven tabs leave no room at 80 columns for "ops · <repo>" - spread() drops it (draw.test: it shows at 100)
    assert.match(lines[0]!, /^ 1 Dashboard   2 Tickets   3 Health   4 Messages   5 Explorer   6 Build   7 Help$/)
    // F61: every group starts collapsed - its header and count, no rows
    assert.match(r.out, /› ▸ In progress \(1\)\r?\n  ▸ Pending \(1\)\r?\n/)
    assert.doesNotMatch(r.out, /F2  Bulk delete/)
    assert.match(lines.at(-1)!, /^● ops · mem 8\.4 GB · C: 84 GB free · 5h \? · 7d \?/)
    const calls = readFileSync(s.log, 'utf8')
    assert.match(calls, /--machine/)
    assert.match(calls, /list/)
    assert.match(calls, /level/)
    assert.doesNotMatch(calls, /ticket-meta|watchdog|hold|release|queue/)
  })

  test(`${kind}: --once on a copy of this repo's board reads its board and runs read-only; no board, team or hold file touched`, { skip }, () => {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ops, encoding: 'utf8' }).trim()
    // A290: a copy, since other sessions write the real board while this runs
    const repo = mkTmp(join(tmpdir(), 'ops-app-'))
    execFileSync('git', ['init', '-q'], { cwd: repo })
    mkdirSync(join(repo, '.skillator'))
    const names = ['TICKETS.md', '.skillator/team.md', '.skillator/watchdog.hold']
    for (const f of names) if (existsSync(resolve(common, '..', f))) copyFileSync(resolve(common, '..', f), join(repo, f))
    const files = names.map(f => join(repo, f))
    assert.ok(existsSync(files[0]!))
    const before = files.map(f => (existsSync(f) ? `${statSync(f).mtimeMs}:${readFileSync(f, 'utf8')}` : 'none'))
    const s = fixtureSkills()
    const r = launch(kind, repo, [...ONCE, '--skills', s.dir, '--tab', 'runs'])
    assert.equal(r.code, 0, r.err)
    const lines = r.out.replace(/\r?\n$/, '').split(/\r?\n/)
    assert.equal(lines.length, 20, r.out)
    assert.match(lines[0]!, /3 Health   4 Messages(?: \(\d+\))?   5 Explorer   6 Build(?:   7 Help)?$/) // the repo label does not fit at 80 beside seven tabs
    assert.match(r.out, /› ▸ ● RUN-0099  fixture run +1\/2 done/)
    assert.match(lines.at(-1)!, /RUN-0099|mem 8\.4 GB/)
    assert.deepEqual(files.map(f => (existsSync(f) ? `${statSync(f).mtimeMs}:${readFileSync(f, 'utf8')}` : 'none')), before)
    assert.doesNotMatch(readFileSync(s.log, 'utf8'), /ticket-meta|watchdog|hold|release|queue/)
  })

  test(`${kind}: a TICKETS.md that is there but will not read names the error, never "no TICKETS.md"`, { skip }, () => {
    const t = mkTmp(join(tmpdir(), 'ops-app-'))
    execFileSync('git', ['init', '-q'], { cwd: t })
    mkdirSync(join(t, 'TICKETS.md'))                  // stat answers, the read fails (EISDIR)
    const r = launch(kind, t, [...ONCE, '--skills', fixtureSkills().dir])
    assert.equal(r.code, 0, r.err)
    assert.doesNotMatch(r.out, /no TICKETS\.md/)
    assert.match(r.out, /TICKETS\.md not loaded: /)
  })

  test(`${kind}: a bad flag is refused by the app, its exit code passed through`, { skip }, () => {
    const r = launch(kind, fixtureRepo(), ['--bogus'])
    assert.equal(r.code, 2)
    assert.match(r.out + r.err, /ops: unknown flag --bogus/)
  })
}

// F89: --open. PATH loses every dir holding a real wt (never launched from a test); `stub`
// puts a wt first that logs its arguments one per line.
function wtEnv(stub: Launcher | null, lad: string): { env: NodeJS.ProcessEnv; log: string } {
  const env = { ...process.env, LOCALAPPDATA: lad }
  // B32: -Open forwards these CLI identity vars as --env; the runner's own must not leak into the tab line
  for (const k of ['SKILLATOR_CLI', 'SKILLATOR_PROFILE_DIR', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'MUSE_CONFIG_DIR', 'AGY_CONFIG_DIR', 'ANTIGRAVITY_APP_DATA_DIR']) delete env[k]
  const key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  const hasWt = (d: string) => { try { return readdirSync(d).some(n => /^wt(\.exe|\.cmd)?$/i.test(n)) } catch { return false } }
  const dirs = (env[key] ?? '').split(';').filter(d => d && !hasWt(d))
  const bin = mkTmp(join(tmpdir(), 'ops-wt-'))
  const log = join(bin, 'wt.log')
  if (stub === 'ps1') writeFileSync(join(bin, 'wt.cmd'), `@echo off\r\nfor %%a in (%*) do >>"${log}" echo(%%~a\r\n`)
  if (stub === 'sh') writeFileSync(join(bin, 'wt'), `#!/bin/sh\nprintf '%s\\n' "$@" > '${log.replace(/\\/g, '/')}'\n`)
  if (stub) dirs.unshift(bin)
  env[key] = dirs.join(';')
  return { env, log }
}

for (const [kind, flag] of [['ps1', '-Open'], ['sh', '--open']] as const) {
  const skip = !win || (kind === 'sh' && !hasSh)
  test(`${kind}: ${flag} with wt on PATH starts the board in a new tab of the current window, the profile when installed`, { skip }, () => {
    const t = fixtureRepo()
    const lad = mkTmp(join(tmpdir(), 'ops-lad-'))
    mkdirSync(join(lad, 'Microsoft/Windows Terminal/Fragments/skillator'), { recursive: true })
    writeFileSync(join(lad, 'Microsoft/Windows Terminal/Fragments/skillator/ops.json'), '{}')
    const { env, log } = wtEnv(kind, lad)
    const r = launch(kind, t, [flag, '--tab', 'health'], env)
    assert.equal(r.code, 0, r.err)
    assert.equal(r.out, '')                                  // nothing drawn here
    const a = readFileSync(log, 'utf8').trim().split(/\r?\n/)
    assert.deepEqual(a.slice(0, 7), ['-w', '0', 'new-tab', '--title', 'ops', '-p', 'skillator ops'])
    assert.equal(a[7], '-d')
    assert.equal(resolve(a[8]!).toLowerCase(), resolve(t).toLowerCase())
    assert.match(a.slice(9).join(' '), kind === 'ps1' ? /^powershell -NoProfile -ExecutionPolicy Bypass -File \S+ops\.ps1 -Repo \S+ --tab health$/ : /sh\.exe \S+\/ops\.sh --tab health$/)
    assert.ok(!a.includes('--open') && !a.includes('-Open'), a.join(' '))
    // no fragment installed: the tab opens in the default profile
    const bare = wtEnv(kind, mkTmp(join(tmpdir(), 'ops-lad-')))
    assert.equal(launch(kind, t, [flag], bare.env).code, 0)
    assert.ok(!readFileSync(bare.log, 'utf8').includes('skillator ops'))
  })
  test(`${kind}: ${flag} with no wt runs the board here, as without it`, { skip }, () => {
    const { env, log } = wtEnv(null, mkTmp(join(tmpdir(), 'ops-lad-')))
    const r = launch(kind, fixtureRepo(), [flag, ...ONCE, '--skills', fixtureSkills().dir], env)
    assert.equal(r.code, 0, r.err)
    assert.equal(r.out.replace(/\r?\n$/, '').split(/\r?\n/).length, 20, r.out)
    assert.ok(!existsSync(log))
  })
}

test('--help prints the usage and the launcher line, exit 0', () => {
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(ops, 'loader.mjs')).href, join(ops, 'app.ts'), '--help'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.startsWith(USAGE + '\n'), r.stdout)
  assert.match(r.stdout, /--open/)
  assert.match(r.stdout, /--font-size N/)
  assert.match(r.stdout, /Ctrl\+minus/)
})

test('B62: Workflows lists the newest runs of this repo with the real list script, and no timeout note', { skip: !hasSh }, () => {
  const repo = resolve(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ops, encoding: 'utf8' }).trim(), '..')
  const runs = readdirSync(join(repo, '.skillator')).filter(f => /^run-\d+.*\.md$/.test(f)).sort().slice(-8)
  assert.ok(runs.length > 0)
  const t = fixtureRepo()     // eight runs in a small repo: git starts for each run, and all of them take minutes (list.test.mjs has 60)
  for (const f of runs) copyFileSync(join(repo, '.skillator', f), join(t, '.skillator', f))
  const s = fixtureSkills()   // facts from fixtures; only the run list comes from the real script
  const real = join(ops, '../../../skills/relay-morpheus/hooks/relay-morpheus.sh').replace(/\\/g, '/')
  writeFileSync(join(s.dir, 'relay-morpheus/hooks/relay-morpheus.sh'), `case "$*" in list*) exec sh '${real}' list ;; *) exit 1 ;; esac\n`)
  const r = launch('sh', t, ['--skills', s.dir, '--once', '--cols', '100', '--rows', '40', '--no-color', '--tab', 'workflows'])
  assert.equal(r.code, 0, r.err)
  assert.ok(r.out.includes(`Runs (${runs.length})`), r.out)
  assert.doesNotMatch(r.out, /list failed|list timed out/)
})

// F102: the font size of the installed Windows Terminal profile, in a temporary LOCALAPPDATA
const FRAG = 'Microsoft/Windows Terminal/Fragments/skillator/ops.json'
for (const [kind] of launchers) {
  test(`${kind}: F102 --font-size writes only the size of the installed profile, 6 to 72, and starts no board`, { skip: !win || (kind === 'sh' && !hasSh) }, () => {
    const lad = mkTmp(join(tmpdir(), 'ops-lad-'))
    const env = { ...process.env, LOCALAPPDATA: lad }
    const shipped = readFileSync(join(ops, 'wt-fragment.json'), 'utf8')
    const repo = fixtureRepo()
    const none = launch(kind, repo, ['--font-size', '9'], env)
    assert.equal(none.code, 2)
    assert.match(none.err, /no 'skillator ops' profile installed/)
    assert.ok(!existsSync(join(lad, FRAG)))
    mkdirSync(join(lad, FRAG, '..'), { recursive: true })
    writeFileSync(join(lad, FRAG), shipped)
    const read = () => readFileSync(join(lad, FRAG), 'utf8')
    for (const n of [9, 6, 72, 14, 14]) {
      const r = launch(kind, repo, ['--font-size', String(n)], env)
      assert.equal(r.code, 0, r.err)
      assert.match(r.out, new RegExp(`^skillator ops font size ${n} - `))
      assert.doesNotMatch(r.out, /1 Dashboard/)
      assert.equal(read(), shipped.replace('"size": 11', `"size": ${n}`))
      assert.equal(JSON.parse(read()).profiles[0].font.size, n)
    }
    for (const bad of [['--font-size', '5'], ['--font-size', '73'], ['--font-size', '-1'], ['--font-size', '9.5'], ['--font-size', 'big'], ['--font-size']]) {
      const r = launch(kind, repo, bad, env)
      assert.equal(r.code, 2, bad.join(' '))
      assert.match(r.err, /font size must be 6\.\.72/)
    }
    assert.equal(JSON.parse(read()).profiles[0].font.size, 14)
  })
}
test('F93: the README names the Build tab, its two words, and the agents in Workflows', () => {
  const intro = readFileSync(join(ops, '..', 'README.md'), 'utf8').replace(/\s+/g, ' ').split(' ## ')[0]!
  assert.match(intro, /Workflows also lists the session's agents; `build` is the Build tab's word, `run` an alias/)
  assert.doesNotMatch(intro, /\bAgents tab|\bRun tab/)
})

test('F102: ops --help and the README say how to zoom and that the in-session pane has the font of its terminal', () => {
  const help = spawnSync(process.execPath, ['--import', pathToFileURL(join(ops, 'loader.mjs')).href, join(ops, 'app.ts'), '--help'], { encoding: 'utf8' }).stdout
  const readme = readFileSync(join(ops, '..', 'README.md'), 'utf8')
  for (const [name, text] of [['help', help], ['README', readme]] as const) {
    const flat = text.replace(/\s+/g, ' ')
    for (const re of [/ops --font-size/, /install\.ps1 -OpsFontSize/, /Ctrl\+minus/, /Ctrl\+scroll/, /any Windows Terminal or herdr tab live/, /in-session pane draws in the host terminal's font/, /update keeps/]) assert.match(flat, re, name)
  }
})

// B30: the plugin cache is reached through a link (~/.claude-<profile>/plugins -> ~/.claude/plugins);
// argv[1] keeps the link's spelling, import.meta.url the real path, so main never ran.
test('B30: --help still prints through a linked ops directory, the way ops.sh starts it', t => {
  const d = mkdtempSync(join(tmpdir(), 'ops-b30-'))
  const link = join(d, 'linked')
  symlinkSync(ops, link, win ? 'junction' : 'dir')
  // The link goes first: a recursive rm must never walk through it into the repo.
  t.after(() => { (win ? rmdirSync : unlinkSync)(link); rmSync(d, { recursive: true, force: true }) })
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(link, 'loader.mjs')).href, join(link, 'app.ts'), '--help'], { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] })
  assert.equal(r.status, 0, r.stderr)
  assert.ok(r.stdout.startsWith(USAGE + '\n'), r.stdout)
})

test('sh launcher refuses an old node with exit 2', { skip: !hasSh }, () => {
  const t = mkTmp(join(tmpdir(), 'ops-node-'))
  mkdirSync(join(t, 'bin'))
  writeFileSync(join(t, 'bin/node'), '#!/bin/sh\n[ "$1" = "-p" ] && echo 20.0.0\n')
  execFileSync('chmod', ['+x', join(t, 'bin/node')])
  const r = launch('sh', t, ['--once'], withPath(join(t, 'bin')))
  assert.equal(r.code, 2)
  assert.match(r.out + r.err, /ops needs node 22\.18 or newer \(found 20\.0\.0\): https:\/\/nodejs\.org/)
})

test('ps1 launcher refuses an old node with exit 2', { skip: !win }, () => {
  const t = mkTmp(join(tmpdir(), 'ops-node-'))
  mkdirSync(join(t, 'bin'))
  writeFileSync(join(t, 'bin/node.cmd'), '@echo 22.17.9\r\n')
  const r = launch('ps1', t, ['--once'], withPath(join(t, 'bin')))
  assert.equal(r.code, 2)
  assert.match(r.out + r.err, /ops needs node 22\.18 or newer \(found 22\.17\.9\): https:\/\/nodejs\.org/)
})

// The live loop without a pty: stdin is a pipe that says it is a TTY and logs raw mode.
const FAKE_TTY = 'data:text/javascript,' + encodeURIComponent(
  "process.stdin.isTTY = true; process.stdin.setRawMode = on => { process.stderr.write('raw:' + on + '\\n'); return process.stdin }")

for (const cols of [40, 60, 80, 100, 120]) {
  test(`live: pressing 1 opens the Dashboard at ${cols} columns`, async () => {
    const s = fixtureSkills()
    const ttySize = 'data:text/javascript,' + encodeURIComponent(
      `Object.assign(process.stdout, { isTTY: true, columns: ${cols}, rows: 24 })`)
    const child = spawn(process.execPath, ['--import', FAKE_TTY, '--import', ttySize,
      '--import', pathToFileURL(join(ops, 'loader.mjs')).href, join(ops, 'app.ts'),
      '--no-color', '--ascii', '--skills', s.dir], { cwd: fixtureRepo() })
    let out = '', err = '', dashboard = ''
    let sent = false
    const bare = (text: string) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    child.stderr.setEncoding('utf8').on('data', (text: string) => { err += text })
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      out += text
      if (!sent && bare(out).includes('In progress (1)')) {
        sent = true
        child.stdin.write('1')
      }
      const latest = bare(out.split('\x1b[H').at(-1) ?? '')
      if (sent && !dashboard && latest.split('\r\n').length === 24 &&
        latest.includes('0 unread') && (cols < 80 ? /Running +1 .*Planned +0 .*Completed +0/.test(latest) : latest.includes('RUN-0099 1/2 stages')) &&
        /Open 2|TICKETS {2}2 open/.test(latest)) {   // F224: the board is read - its insights or ticket line drawn
        dashboard = latest
        child.stdin.write('q')
      }
    })
    const timer = setTimeout(() => child.kill(), 20000)
    const code = await new Promise<number | null>(resolve => child.on('close', resolve))
    clearTimeout(timer)
    assert.equal(code, 0, err + bare(out).slice(-800))
    assert.match(dashboard, /RAM 8\.4 GB free/)
    assert.match(dashboard, /0 unread/)
    for (const line of dashboard.split('\r\n')) {
      assert.ok(line.length <= cols, `${line.length} > ${cols}: ${line}`)
      assert.doesNotMatch(line, /[^\x20-\x7e]/)
    }
  })
}

// A289: mouse.ts and then readline each held a lone Esc, some 540 ms together, so a key in that time became alt+key.
// Each case: what the terminal sends, with the gap in ms before each part, and what the board must get.
const INPUT: [string, [number, string][], string[]][] = [
  ['Esc, then q after 300 ms', [[0, '\x1b'], [300, 'q']], ['escape', 'q']],
  ['Esc alone', [[0, '\x1b']], ['escape']],
  ['an arrow key', [[0, '\x1b[A']], ['up']],
  ['an arrow key in three parts', [[0, '\x1b'], [20, '['], [20, 'A']], ['up']],
  ['an arrow key, its last bytes after the mouse wait', [[0, '\x1b'], [70, '[A']], ['up']],
  ['alt+q', [[0, '\x1bq']], ['alt+q']],
  ['alt+q in two parts', [[0, '\x1b'], [20, 'q']], ['alt+q']],
  ['a paste in two parts', [[0, 'ab'], [20, 'c\x1b[Bd']], ['a', 'b', 'c', 'down', 'd']],
  ['a mouse press in parts, then a key', [[0, '\x1b[<0;1'], [20, '2;3M'], [20, 'x']], ['mouse 12,3', 'x']],
  // A300: the rest of a key that comes after its Esc went out as a key is dropped, not typed
  ['A300 a late left arrow, then a key', [[0, '\x1b'], [250, '[D'], [20, 'x']], ['escape', 'x']],
  ['A300 a late left arrow in application mode', [[0, '\x1b'], [250, 'OD']], ['escape']],
  ['A300 a late left arrow after the old 540 ms', [[0, '\x1b'], [650, '[D']], ['escape']],
  ['A300 a late ctrl+left', [[0, '\x1b'], [250, '[1;5D']], ['escape']],
  ['A300 a late Home and End', [[0, '\x1b'], [250, '[H'], [20, '\x1b'], [250, '[4~']], ['escape', 'escape']],
  ['A300 a late F1 and F5', [[0, '\x1b'], [250, 'OP'], [20, '\x1b'], [250, '[15~']], ['escape', 'escape']],
  ['A300 a late F1 of the Linux console', [[0, '\x1b'], [250, '[[A']], ['escape']],
  ['A300 a late left arrow in three parts', [[0, '\x1b'], [250, '['], [250, 'D']], ['escape']],
  ['A300 a late F5 in three parts', [[0, '\x1b'], [250, '[1'], [250, '5~']], ['escape']],
  ['A300 a late last byte only', [[0, '\x1b['], [250, 'D']], ['left']],
  ['A300 a part between, then a late last byte', [[0, '\x1b'], [100, '['], [100, 'D']], ['left']],
  ['A300 a late last byte of ctrl+left', [[0, '\x1b[1;'], [250, '5D']], ['left']],
  ['A300 a mouse press 70 ms late', [[0, '\x1b'], [70, '[<0;12;3M']], ['mouse 12,3']],
  ['A300 a mouse press 400 ms late', [[0, '\x1b'], [400, '[<0;12;3M']], ['escape']],
  ['A300 the late digits of a mouse press', [[0, '\x1b[<0;1'], [500, '2;3M'], [20, 'x']], ['x']],
  ['A300 a late mouse press in three parts', [[0, '\x1b'], [250, '[<0;1'], [250, '2;3M']], ['escape']],
  ['A300 typed [ after Esc', [[0, '\x1b'], [300, '[']], ['escape', '[']],
  ['A300 typed O after Esc', [[0, '\x1b'], [300, 'O']], ['escape', 'O']],
  ['A300 typed digit after Esc', [[0, '\x1b'], [300, '2']], ['escape', '2']],
  ['A300 typed [ q, O q and [ 5 q after Esc', [[0, '\x1b'], [300, '['], [50, 'q'], [0, '\x1b'], [300, 'Oq'], [0, '\x1b'], [300, '['], [50, '5'], [50, 'q']],
    ['escape', '[', 'q', 'escape', 'O', 'q', 'escape', '[', '5', 'q']],
  ['A300 typed [ D with no Esc before', [[0, '['], [50, 'D'], [50, 'OD']], ['[', 'D', 'O', 'D']],
  ['A300 a key and two Esc in one read, then q', [[0, 'x\x1b\x1b'], [300, 'q']], ['x', 'escape', 'escape', 'q']],
  ['A300 Enter after a sequence cut short', [[0, '\x1b['], [250, '\r']], ['return']],
  ['A300 alt+up as two Esc', [[0, '\x1b\x1b[A']], ['up']],
  ['A300 alt+up as two Esc in two parts', [[0, '\x1b\x1b'], [20, '[A']], ['up']],
  ['A300 Esc and at once a mouse press', [[0, '\x1b'], [20, '\x1b[<0;12;3M']], ['escape', 'mouse 12,3']],
  ['A300 typed [ 5 after Esc, then nothing', [[0, '\x1b'], [300, '['], [50, '5']], ['escape', '[', '5']],
  ['A300 a late F5 that never ends', [[0, '\x1b'], [250, '[1;5']], ['escape']],
  ['A290 alt+[, then a key after the wait', [[0, '\x1b['], [1200, 'D']], ['D']],
  ['A290 alt+shift+O, then a key after the wait', [[0, '\x1bO'], [1200, 'D']], ['D']],
  ['A290 digits typed after a cut mouse report', [[0, '\x1b[<0;1'], [600, '2'], [600, '3'], [100, '4']], ['3', '4']],
  ['A290 a late tail that another key interrupts', [[0, '\x1b'], [250, '[1;5'], [50, '\x1b[A']], ['escape', 'up']],
  ['A290 a late tail of a mouse press, then a key', [[0, '\x1b'], [250, '[<0;1'], [50, 'q']], ['escape', 'q']],
  ['A290 a typed O after Esc, then an arrow key', [[0, '\x1b'], [300, 'O'], [200, '\x1b[A']], ['escape', 'O', 'up']],
  ['A290 a typed [ after Esc, then two keys in one read', [[0, '\x1b'], [300, '['], [200, 'ok']], ['escape', '[', 'o', 'k']],
  ['A290 text pasted soon after Esc', [[0, '\x1b'], [300, 'Objec']], ['escape', 'O', 'b', 'j', 'e', 'c']],
  ['A290 text with a [ pasted soon after Esc', [[0, '\x1b'], [300, '[Done']], ['escape', '[', 'D', 'o', 'n', 'e']],
  ['A290 a late shift+left as ESC O 5 D', [[0, '\x1b'], [250, 'O5D']], ['escape']],
  ['A290 a late left arrow and two keys in one read', [[0, '\x1b'], [250, '[Dxy']], ['escape', 'x', 'y']],
  ['A290 alt+shift+O, then a digit', [[0, '\x1bO'], [400, '5']], ['5']],
  ['A290 a late left arrow and a key in one read', [[0, '\x1b'], [250, '[Dx']], ['escape', 'x']],
]
for (const [name, parts, want] of INPUT) test(`A289 terminal input: ${name}`, async () => {
  const got: string[] = []
  const input = terminalInput(k => got.push((k.meta && k.name !== 'escape' ? 'alt+' : '') + k.name), e => got.push(`mouse ${e.x},${e.y}`))
  const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
  for (const [gap, text] of parts) { if (gap) await wait(gap); input.write(text) }
  await wait(1300)     // longer than both waits: nothing more can come
  input.close()
  assert.deepEqual(got, want)
})

// A290: after a busy moment a read can come before the timer that is already due
test('A290 terminal input: a key that is read after the wait does not join Esc, also when the timer is late', async () => {
  const got: string[] = []
  const input = terminalInput(k => got.push((k.meta && k.name !== 'escape' ? 'alt+' : '') + k.name), () => {})
  input.write('\x1b')
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
  input.write('q')
  await new Promise(done => setTimeout(done, 50))
  input.close()
  assert.deepEqual(got, ['escape', 'q'])
})

test('live: Setup login confirmation cancels without launching or saving at 60 columns', async () => {
  const s = fixtureSkills()
  const child = spawn(process.execPath, ['--import', FAKE_TTY, '--import', pathToFileURL(join(ops, 'loader.mjs')).href, join(ops, 'app.ts'),
    '--cols', '60', '--rows', '40', '--no-color', '--ascii', '--tab', 'setup', '--skills', s.dir], { cwd: fixtureRepo(), env: { ...process.env, HOME: s.dir, USERPROFILE: s.dir } })
  let out = '', err = '', stage = 0
  child.stderr.setEncoding('utf8').on('data', (d: string) => { err += d })
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    out += d
    const plain = d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    if (stage === 0 && plain.includes('Setup')) { stage = 1; child.stdin.write('s') }
    else if (stage === 1 && plain.includes('Sign in to Dev Tunnels')) { stage = 2; child.stdin.write('\t'.repeat(/>\s*\[ Connect Teams/.test(plain) ? 7 : 5)) }
    else if (stage === 2 && />\s*\[ Sign in to Dev Tunnels/.test(plain)) { stage = 3; child.stdin.write('\r') }
    else if (stage === 3 && plain.includes('y sign in')) { stage = 4; child.stdin.write('n') }
    else if (stage === 4 && plain.includes('enter activate/save')) { stage = 5; child.stdin.write('\x1b') }
    // A279: q only once Esc closed the form - Esc is a key after some 140 ms (A289), and a q read before that makes it alt+q
    else if (stage === 5 && plain.includes('Dashboard') && !plain.includes('enter activate/save')) { stage = 6; child.stdin.write('q') }
  })
  const timer = setTimeout(() => child.kill(), 60000)
  const code = await new Promise<number | null>(resolve => child.on('close', resolve))
  clearTimeout(timer)
  assert.equal(code, 0, 'stage ' + stage + err + out.slice(-2600))
  assert.equal(stage, 6)
  assert.match(out, /Sign in to Dev Tunnels/)
  assert.match(out, /y sign in/)
  assert.doesNotMatch(out, /Opening sign-in terminal|Sign-in terminal opened/)
  assert.doesNotMatch(readFileSync(s.log, 'utf8'), /config save|user login/)
})

test('live: alt screen, hidden cursor, raw keys; 2 reads the runs, q quits and restores the terminal', async () => {
  const s = fixtureSkills()
  const child = spawn(process.execPath, ['--import', FAKE_TTY, '--import', pathToFileURL(join(ops, 'loader.mjs')).href, join(ops, 'app.ts'),
    '--cols', '80', '--rows', '20', '--no-color', '--skills', s.dir], { cwd: fixtureRepo() })
  let out = '', err = ''
  child.stderr.setEncoding('utf8').on('data', (d: string) => { err += d })
  const sent = new Set<string>()
  const send = (k: string) => { if (!sent.has(k)) { sent.add(k); child.stdin.write(k) } }
  child.stdout.setEncoding('utf8').on('data', (d: string) => {
    out += d
    if (/▸ In progress \(1\)/.test(out)) send('8')
    if (sent.has('8') && /RUN-0099  fixture run/.test(out)) send('q')
  })
  const timer = setTimeout(() => child.kill(), 60000)
  const code = await new Promise<number | null>(res => child.on('close', c => res(c)))
  clearTimeout(timer)
  assert.equal(code, 0, err + out.slice(-400))
  assert.ok(out.startsWith('\x1b[?1049h\x1b[?25l'), JSON.stringify(out.slice(0, 40)))
  assert.ok(out.endsWith('\x1b[0m\x1b[?25h\x1b[?1049l'), JSON.stringify(out.slice(-40)))
  assert.match(out, / \x1b\[1;7m2 Tickets\x1b\[0m/)        // F89: --no-color keeps the active tab marked
  assert.match(err, /raw:true[\s\S]*raw:false/)
  assert.doesNotMatch(readFileSync(s.log, 'utf8'), /ticket-meta|watchdog|hold|release|queue/)
})

test('flags: sizes, paint, tab, skills; anything else is an error', () => {
  assert.deepEqual(parseArgs(['--once', '--cols', '90', '--rows', '30', '--no-color', '--ascii', '--skills', '/s', '--tab', 'health']),
    { once: true, cols: 90, rows: 30, color: false, ascii: true, skills: '/s', tab: 'health', error: null })
  assert.equal(parseArgs([], {}).color, true)
  assert.equal(parseArgs([], { NO_COLOR: '1' }).color, false)
  assert.match(parseArgs(['--cols', 'x']).error ?? '', /--cols/)
  assert.match(parseArgs(['--tab', 'bogus']).error ?? '', /--tab/)
  // F76: the Workflows tab (id runs) is --tab workflows; --tab runs stays an alias
  assert.equal(parseArgs(['--tab', 'workflows']).tab, 'runs')
  assert.equal(parseArgs(['--tab', 'runs']).tab, 'runs')
  assert.equal(parseArgs(['--tab', 'setup']).tab, 'priorities')
  assert.equal(parseArgs(['--tab', 'priorities']).tab, 'priorities')
  assert.equal(parseArgs(['--tab', 'dashboard']).tab, 'dashboard')
  assert.equal(parseArgs(['--tab', 'docs']).tab, 'docs')
  assert.equal(parseArgs(['--tab', 'bogus']).error, 'ops: --tab is one of tickets, workflows, health, messages, explorer, build, help, dashboard, setup, docs, peers, got bogus')
  assert.equal(parseArgs(['--tab', 'agents']).tab, 'runs')          // F93: the agents word opens Workflows
  assert.equal(parseArgs(['--tab', 'build']).tab, 'run')            // F93: Build is tab run; run stays an alias
  assert.equal(parseArgs(['--tab', 'explorer']).tab, 'explorer')
  assert.equal(parseArgs(['--tab', 'run']).tab, 'run')
  assert.equal(parseArgs(['--tab', 'help']).tab, 'help')
  assert.equal(parseArgs(['--tab', 'guide']).tab, 'help')
  assert.equal(parseArgs(['--tab', 'skills']).tab, 'help')
  assert.match(USAGE, /--tab tickets\|workflows\|health\|messages\|explorer\|build\|help\|dashboard\|setup\|docs\|peers\]$/)
  assert.match(parseArgs(['stray']).error ?? '', /unknown flag stray/)
})

test('keys: readline keypresses become the reducer keys (capitals keep their letter)', () => {
  assert.deepEqual(keyOf('D', { name: 'd', shift: true }), { name: 'D', sequence: 'D', shift: true, ctrl: false })
  assert.deepEqual(keyOf('R', { name: 'r', shift: true }), { name: 'R', sequence: 'R', shift: true, ctrl: false })
  assert.deepEqual(keyOf('1', { name: '1' }), { name: '1', sequence: '1', shift: false, ctrl: false })
  assert.deepEqual(keyOf(undefined, { name: 'up' }), { name: 'up', shift: false, ctrl: false })
  assert.deepEqual(keyOf('\x03', { name: 'c', ctrl: true }), { name: 'c', shift: false, ctrl: true })
  assert.deepEqual(keyOf('\x1b[Z', { name: 'tab', shift: true }), { name: 'tab', shift: true, ctrl: false })
  assert.equal(keyOf('é', undefined)?.name, 'é')
  assert.equal(keyOf(undefined, undefined), null)
  // T7a: the typed character rides along for the Add person form; editing keys by readline's names
  assert.deepEqual(keyOf(' ', { name: 'space' }), { name: 'space', sequence: ' ', shift: false, ctrl: false })
  assert.deepEqual(keyOf('@', undefined), { name: '@', sequence: '@', shift: false, ctrl: false })
  assert.deepEqual(keyOf('\x7f', { name: 'backspace' }), { name: 'backspace', shift: false, ctrl: false })
  assert.deepEqual(keyOf('\x1b[3~', { name: 'delete' }), { name: 'delete', shift: false, ctrl: false })
  assert.deepEqual(keyOf('\t', { name: 'tab' }), { name: 'tab', shift: false, ctrl: false })
  assert.equal(keyOf('\x01', { name: 'a', ctrl: true })?.sequence, undefined)
})
