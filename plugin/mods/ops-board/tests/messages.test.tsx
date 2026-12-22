import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

test('login requires confirmation and cancel preserves the form', async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login' }))?.text).toBe('Sign in to Dev Tunnels')
  const before = w.runs.length
  await ui.press({ key: 'setup:login' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-yes' }))?.text).toBe('Sign in')
  await ui.press({ key: 'setup:login-no' })
  await clock.settle()
  expect(w.runs.length).toBe(before)
  expect(await ui.find({ key: 'setup:token' })).not.toBeNull()
  await ui.unmount()
})

// F66: the Messages tab and the Teams setup form in the Claude Code pane. The inbox is
// teams-uhura's (<repo>/.git/skillator/team-inbox.jsonl); the setup form's token is
// masked as typed, never drawn back, and goes to `team.mjs config save` on stdin only.

const ROOT = '/s'
const TEAM_JS = ROOT + '/skills/teams-uhura/scripts/team.mjs'
const BOX = '/r/.git/skillator'
const NODE = '/usr/bin/node'        // found on PATH; the '.' entry (the repo) is skipped
const rec = (id: string, from: string, text: string, min: number) =>
  JSON.stringify({ ts: `2026-10-23T09:${String(min).padStart(2, '0')}:00.000Z`, from, email: from.slice(1) + '@x.com', text, id })
const INBOX = [rec('1', '@asha', 'can you look at F12?', 10), rec('2', '@vidul', 'build is red', 11), rec('3', '@asha', 'never mind', 12)].join('\n') + '\n'
const TOKEN = 'YS0zMi1ieXRlLXNlY3VyaXR5LXRva2VuLWZvci10c3Q='
const CFG_NONE = '{"path":"/h/.skillator/teams.json","token":false,"workflowUrl":null,"port":3978,"statusPosts":false}\n'
const CFG_SET = '{"path":"/h/.skillator/teams.json","token":true,"workflowUrl":"prod.example","port":4000,"statusPosts":true}\n'
const SETUP_SH = ROOT + '/skills/teams-uhura/scripts/setup.sh'
const U1 = 'https://ab12cd34-3978.euw.devtunnels.ms', U2 = 'https://zz99yy88-3978.euw.devtunnels.ms'
const KV = (o: Record<string, string> = {}) => Object.entries({ result: 'status', why: '', devtunnel: 'ok', login: 'in', form: 'set', tunnel: 'ready',
  hosted: '0', listener: 'down', port: '3978', url: '', url_changed: '0', expires: '', ...o }).map(([k, v]) => `${k}=${v}`).join('\n') + '\n'
const ARMED = { result: 'armed', hosted: '1', listener: 'up', url: U1 }

type World = { repoRoot: string; gitResult: ProcessRunResult | Error; files: Record<string, string>; runs: { argv: readonly string[]; stdin?: string; env?: Record<string, string> }[]; toasts: string[]; cfg: string; save: ProcessRunResult; auth: ProcessRunResult | Promise<ProcessRunResult>; check?: ProcessRunResult | Promise<ProcessRunResult>; focuses: string[]; arm: Record<string, ProcessRunResult | Promise<ProcessRunResult>>; cfgRun?: ProcessRunResult; clear?: ProcessRunResult; pull?: ProcessRunResult
  graph?: string; graphSave?: ProcessRunResult; signin?: ProcessRunResult; waits?: (ProcessRunResult | Promise<ProcessRunResult>)[]
  teams?: ProcessRunResult[]; channels?: ProcessRunResult; link?: ProcessRunResult[]; auto?: ProcessRunResult | Promise<ProcessRunResult>; opens?: ProcessRunResult; adds?: ProcessRunResult; scrolls?: number[] }
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, cfg = CFG_SET, repoRoot = '/r', commonGitDir: string | null = '/r/.git', windows = false): [World, MockClock] {
  const w: World = {
    repoRoot, gitResult: commonGitDir ? ran(commonGitDir + '\r\n') : ran('', 128, 'not a git repository'),
    files: { [repoRoot + '/TICKETS.md']: '# Tickets\n\n- [ ] F1 — one\n', [ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']: '#!/bin/sh\n',
      [BOX + '/team-inbox.jsonl']: INBOX, [BOX + '/team-inbox.read']: '1\n',
      // a node planted in the repo (the cwd, and the '.' PATH entry) - never what runs
      [NODE]: 'ELF', './node': 'PLANTED', '/r/node': 'PLANTED' },
    runs: [], toasts: [], cfg, save: ran('saved: /h/.skillator/teams.json (this user only)\n'), auth: ran(''), focuses: [], arm: {},
  }
  const at = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  const clock = mock.clock(on, { now: new Date(2026, 9, 23, 12, 0).getTime() })
  mock.env(on, { SKILLATOR_ROOT: ROOT, HOME: '/h', ...(windows ? { OS: 'Windows_NT', PATH: 'C:/tools' } : { PATH: '.:/usr/bin' }) })
  if (windows) for (const p of ['/tools/node.exe', '/tools/git.exe', '/tools/devtunnel.exe', '/Windows/System32/WindowsPowerShell/v1.0/powershell.exe']) w.files[p] = 'fixture'
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: w.repoRoot, remote: null, internal: false, name: 'r' } }))
  on('session.id', () => ({ value: 'sid-1' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('fs.stat', ($, e) => {
    const f = w.files[at(e.path)]
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000 + f.length, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: w.files[at(e.path)] !== undefined }))
  on('fs.read', ($, e) => {
    const f = w.files[at(e.path)]
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.list', ($, e) => ({ deny: 'ENOENT ' + e.path }))
  on('fs.write', ($, e) => ({ deny: 'the mod must not write files: ' + e.path }))
  on('process.run', async ($, e) => {
    const a = e.argv
    if (windows && a[0] === 'C:/tools/git.exe') return { value: ran(a[1] === 'config' ? 'vidul@ikran.in' : '/r/.git') }
    if (a[0] === 'C:/tools/devtunnel.exe' || (a[0]?.endsWith('/powershell.exe') && a.includes('-Command'))) {
      w.runs.push({ argv: a, stdin: e.init?.stdin })
      return { value: await w.auth }
    }
    if (a.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir') {
      if (w.gitResult instanceof Error) throw w.gitResult
      return { value: w.gitResult }
    }
    if (a.join(' ') === 'git config user.email') return { value: ran('vidul@ikran.in\n') }
    w.runs.push({ argv: a, stdin: e.init?.stdin, env: e.init?.env })
    // F177: the setup script's board modes, answered from the fixture - nothing is started
    if (a[0] === '/bin/sh' && a[1] === SETUP_SH && w.arm[a[2] ?? '']) return { value: await w.arm[a[2]!]! }
    if (a[0] === '/usr/bin/pbcopy') return { value: ran('') }
    // F245: the one-press add to team.md
    if (a[1] === ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh' && a[2] === 'team' && a[3] === 'add') return { value: w.adds ?? ran('added\n') }
    if ((a[0] === NODE || a[0] === 'C:/tools/node.exe') && a[1] === TEAM_JS) {
      if (a[2] === 'config' && a[3] === 'show') return { value: w.cfgRun ?? ran(w.cfg) }
      if (a[2] === 'config' && a[3] === 'save') return { value: w.save }
      if (a[2] === 'config' && a[3] === 'clear') return { value: w.clear ?? ran('cleared: /h/.skillator/teams.json\n') }
      if (a[2] === 'inbox' && a[3] === 'tail') return { value: ran(INBOX) }
      // F245: Connect - the lists, the links, the automatic pull, the sign-in with the browser opened
      if (a[2] === 'graph' && a[3] === 'teams') return { value: (w.teams!.length > 1 ? w.teams!.shift()! : w.teams![0]!) }
      if (a[2] === 'graph' && a[3] === 'channels') return { value: w.channels! }
      if (a[2] === 'graph' && a[3] === 'link-members') return { value: (w.link!.length > 1 ? w.link!.shift()! : w.link![0]!) }
      if (a[2] === 'pull' && a[3] === '--auto') return { value: await (w.auto ?? ran('result=off\n')) }
      if (a[2] === 'graph' && a[3] === 'signin' && a.includes('--open')) return { value: w.opens ?? ran('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\nopened=1\n') }
      // F240: the Graph part of the form
      if (a[2] === 'graph' && a[3] === 'show') return { value: w.graph ? ran(w.graph) : ran('', 1, 'not in this test') }
      if (a[2] === 'graph' && a[3] === 'save') return { value: w.graphSave ?? ran('saved: /h/.skillator/teams.json (graph app, this user only)\n') }
      if (a[2] === 'graph' && a[3] === 'open-setup') return { value: ran('opened\n') }
      if (a[2] === 'graph' && a[4] === '--start') return { value: w.signin ?? ran('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\n') }
      if (a[2] === 'graph' && a[4] === '--wait') return { value: await (w.waits?.shift() ?? ran('result=signedin\n')) }
      if (a[2] === 'graph' && a[4] === '--cancel') return { value: ran('result=cancelled\n') }
      if (a[2] === 'pull') return { value: w.pull ?? ran(['result=pulled', 'pulled=2', 'dropped=0', 'partial=0', ''].join('\n')) }
      if (a[2] === 'inbox' && a[3] === 'mark-read') { w.files[commonGitDir + '/skillator/team-inbox.read'] = a[5] + '\n'; return { value: ran(`read up to ${a[5]}\n`) } }
    }
    // F98: the setup script's --check pass (sh here: no OS=Windows_NT in this world)
    if (w.check && a.includes('--check') && a.some(p => /\/teams-uhura\/scripts\/setup\.(ps1|sh)$/.test(p))) return { value: await w.check }
    if (a[0] === '/bin/sh' && a[1] === ROOT + '/skills/teams-uhura/scripts/setup.sh' && a[2] === '--check') return { value: ran('node: v22.11.0\ndevtunnel: missing - the walk installs it\n\n  node        v22.11.0\n  devtunnel   missing\n', 1) }
    if (a.includes('decide')) return { value: ran('UNOBSERVABLE\n') }
    return { value: ran('', 1, 'not in this test') }
  })
  on('prompt.submit', ($, e) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.focus', { plugin: '*' }, ($, e) => { if (e.element) w.focuses.push(e.element); return {} })
  on('ui.scroll', ($, e) => { w.scrolls?.push(e.by); return {} })   // F245: a scroll the board lets through (the setup form up)
  return [w, clock]
}

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}
const PANE = { title: 'ops board', isFocused: true, bodyColumns: 96, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }
const mount = ($: Engine) => $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board', props: PANE })

test('login and refresh discard the older signed-out setup-check table and walk', async ($, on) => {
  const [w, clock] = world(on, CFG_SET, '/r', '/r/.git', true)
  w.check = ran('login: not signed in', 1)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await ui.input({ key: 'setup:port', text: '4321', kind: 'change' })
  await ui.press({ key: 'setup:run' })
  await ui.press({ key: 'setup:run-yes' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:checked' }))?.text).toContain('login: not signed in')
  await ui.press({ key: 'setup:login' })
  await ui.press({ key: 'setup:login-no' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:checked' }))?.text).toContain('login: not signed in')
  await ui.press({ key: 'setup:login' })
  await ui.press({ key: 'setup:login-yes' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:checked' })).toBeUndefined()
  expect(await ui.find({ key: 'setup:walk' })).toBeUndefined()
  w.auth = ran('Logged in as synthetic-test-identity')
  await ui.press({ key: 'setup:login-status' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe('Signed in to Dev Tunnels.')
  expect((await ui.find({ key: 'setup:port' }))?.text).toBe('4321')
  expect(JSON.stringify(await ui.drawn())).not.toContain('login: not signed in')
  expect(w.runs.filter(r => r.argv[3] === 'save')).toHaveLength(0)
  await ui.unmount()
})

for (const action of ['login', 'refresh', 'reopen'] as const) test(`late setup check cannot restore stale output after ${action}`, async ($, on) => {
  const [w, clock] = world(on, CFG_SET, '/r', '/r/.git', true)
  let finish!: (r: ProcessRunResult) => void
  w.check = new Promise(resolve => { finish = resolve })
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await ui.press({ key: 'setup:run' })
  await ui.press({ key: 'setup:run-yes' })
  await clock.settle()
  if (action === 'login') {
    await ui.press({ key: 'setup:login' })
    await ui.press({ key: 'setup:login-yes' })
  } else if (action === 'refresh') {
    w.auth = ran('Logged in as synthetic-test-identity')
    await ui.press({ key: 'setup:login-status' })
  } else {
    await ui.press({ key: 'setup:cancel' })
    await ui.press({ key: 'key:setup' })
  }
  await clock.settle()
  finish(ran('login: not signed in', 1))
  await clock.settle()
  expect(await ui.find({ key: 'setup:checked' })).toBeUndefined()
  expect(await ui.find({ key: 'setup:walk' })).toBeUndefined()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe(action === 'refresh' ? 'Signed in to Dev Tunnels.' : action === 'login' ? 'Sign-in terminal opened. Finish there, then choose Refresh status.' : 'Sign-in status has not been checked.')
  await ui.unmount()
})

test('login native frames: confirmed launch, pending, refresh, missing tool and preserved draft', async ($, on) => {
  const [w, clock] = world(on, CFG_SET, '/r', '/r/.git', true)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  await ui.input({ key: 'setup:port', text: '4321', kind: 'change' })
  await ui.input({ key: 'setup:token', text: 'ylr', kind: 'change' })
  await ui.press({ key: 'setup:login' })
  await clock.settle()
  await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'setup:login-no', origin: { kind: 'person' } })
  expect((await ui.find({ key: 'setup:login-no' }))?.props.hotkey).toBe('n')
  expect((await ui.find({ key: 'setup:login-confirm' }))?.text).toContain('A terminal and browser may open.')
  expect(await ui.find({ key: 'setup:save' })).toBeUndefined()
  let finish!: (r: ProcessRunResult) => void
  w.auth = new Promise(resolve => { finish = resolve })
  await ui.press({ key: 'setup:login-yes' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe('Opening sign-in terminal...')
  await ui.press({ key: 'setup:login' })
  await ui.press({ key: 'setup:login-status' })
  expect(w.runs.filter(r => r.argv.includes('-Command'))).toHaveLength(1)
  finish(ran('private login output'))
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe('Sign-in terminal opened. Finish there, then choose Refresh status.')
  await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'setup:login-status', origin: { kind: 'person' } })
  expect((await ui.find({ key: 'setup:save' }))?.props.hotkey).toBe('s')
  expect((await ui.find({ key: 'setup:port' }))?.text).toBe('4321')
  for (const [out, code, expected] of [['Logged in as synthetic-test-identity', 0, 'Signed in to Dev Tunnels.'], ['Not logged in', 1, 'Not signed in to Dev Tunnels.'], ['unknown', 0, 'Could not determine Dev Tunnels sign-in status.']] as const) {
    w.auth = ran(out, code)
    await ui.press({ key: 'setup:login-status' })
    await clock.settle()
    expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe(expected)
    expect(JSON.stringify(await ui.drawn())).not.toContain('synthetic-test-identity')
  }
  delete w.files['/tools/devtunnel.exe']
  await ui.press({ key: 'setup:login-status' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toContain('Dev Tunnels was not found')
  expect(w.runs.filter(r => r.argv[3] === 'save')).toHaveLength(0)
  expect(w.toasts.join(' ')).not.toContain('private')
  await ui.unmount()
})

test('native login cancellation and stale status cannot overwrite reopened form', async ($, on) => {
  const [w, clock] = world(on, CFG_SET, '/r', '/r/.git', true)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await ui.press({ key: 'setup:login' })
  await clock.settle()
  await ui.press({ key: 'setup:login-no' })
  await clock.settle()
  await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'setup:login', origin: { kind: 'person' } })
  expect((await ui.find({ key: 'setup:save' }))?.props.hotkey).toBe('s')
  expect(w.runs.filter(r => r.argv.includes('-Command'))).toHaveLength(0)
  let finish!: (r: ProcessRunResult) => void
  w.auth = new Promise(resolve => { finish = resolve })
  await ui.press({ key: 'setup:login-status' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe('Checking sign-in status...')
  await ui.press({ key: 'setup:cancel' })
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  finish(ran('Logged in as synthetic-test-identity'))
  await clock.settle()
  expect((await ui.find({ key: 'setup:login-message' }))?.text).toBe('Sign-in status has not been checked.')
  await ui.unmount()
})

test('the Messages tab: unread count on the tab, newest first, a read marker; mark all read runs teams-uhura', async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  expect((await ui.find({ key: 'tab:messages' }))?.text).toBe('Messages 2')
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'head' }))?.text).toContain('2 unread · 3 messages · Teams channel')
  const keys = (await ui.findAll({})).map(x => x.key).filter((k): k is string => !!k && /^(row:|mark$)/.test(k))
  expect(keys).toEqual(['row:3', 'row:2', 'mark', 'row:1'])
  expect((await ui.find({ key: 'row:3' }))?.text).toContain('@asha')
  expect((await ui.find({ key: 'row:3' }))?.text).toContain('never mind')
  await ui.press({ key: 'key:markread' })
  await clock.settle()
  expect(w.runs.find(r => r.argv[2] === 'inbox')?.argv).toEqual([NODE, TEAM_JS, 'inbox', 'mark-read', '--upto', '3'])
  await clock.advance(2100)
  expect((await ui.find({ key: 'tab:messages' }))?.text).toBe('● Messages')
  await ui.unmount()
})

test('F230: p pulls the channel through teams-uhura (Graph) and toasts pulled N; a refusal is said', async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'key:pull' }))?.text).toBe('pull')
  await ui.press({ key: 'key:pull' })
  await clock.settle()
  expect(w.runs.find(r => r.argv[2] === 'pull')?.argv).toEqual([NODE, TEAM_JS, 'pull'])
  expect(w.toasts.some(t => t.startsWith('✓ pulled 2'))).toBe(true)
  w.pull = ran('result=failed\nwhy=not signed in - run: node team.mjs graph signin\n', 1)
  await ui.press({ key: 'key:pull' })
  await clock.settle()
  expect(w.toasts.some(t => t === '✗ pull: not signed in - run: node team.mjs graph signin')).toBe(true)
  await ui.unmount()
})

test('B21: entering Messages shows inbox or unconfigured state; setup opens only on explicit action', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  await start($, clock)
  const ui = await mount($)
  // Navigation when unconfigured does not open setup; shows inbox
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:token' })).toBeUndefined()
  expect(await ui.find({ key: 'head' })).toBeDefined()
  expect(await ui.find({ key: 'row:1' })).toBeDefined()

  expect(await ui.find({ key: 'key:setup' })).toBeUndefined()
  expect(await ui.find({ key: 'key:connect' })).toBeUndefined()
  expect((await ui.find({ key: 'tab:priorities' }))?.text).toBe('Setup')
  await ui.press({ key: 'tab:priorities' })
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:token' })).toBeDefined()

  // Cancel closes setup and returns to Setup
  await ui.press({ key: 'setup:cancel' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:token' })).toBeUndefined()
  expect(await ui.find({ key: 'rule:reload' })).toBeDefined()

  // Re-open setup explicitly to complete setup tests
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:token' })).toBeDefined()

  await ui.input({ key: 'setup:token', text: TOKEN, kind: 'change' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).not.toContain(TOKEN)
  expect(drawn).not.toContain(TOKEN.slice(0, 8))
  expect((await ui.find({ key: 'setup:token' }))?.text).toBe('•'.repeat(TOKEN.length))
  // one more character typed after the bullets: the token grows, still masked
  await ui.input({ key: 'setup:token', text: '•'.repeat(TOKEN.length) + 'A', kind: 'change' })
  expect((await ui.find({ key: 'setup:token' }))?.text).toBe('•'.repeat(TOKEN.length + 1))
  await ui.input({ key: 'setup:token', text: '•'.repeat(TOKEN.length), kind: 'change' })
  await ui.input({ key: 'setup:url', text: 'http://prod.example/w', kind: 'change' })
  await ui.press({ key: 'setup:save' })
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('workflow URL: must be an https URL')
  expect(w.runs.filter(r => r.argv[3] === 'save')).toHaveLength(0)
  await ui.input({ key: 'setup:url', text: 'https://prod.example/w?sig=SECRETSIG', kind: 'change' })
  await ui.input({ key: 'setup:port', text: '80', kind: 'change' })
  await ui.press({ key: 'setup:save' })
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('port: a number from 1024 to 65535')
  await ui.input({ key: 'setup:port', text: '4100', kind: 'change' })
  await ui.press({ key: 'setup:posts' })
  await ui.press({ key: 'setup:save' })
  await clock.settle()
  const save = w.runs.find(r => r.argv[3] === 'save')!
  expect(save.argv).toEqual([NODE, TEAM_JS, 'config', 'save'])
  expect(JSON.parse(save.stdin!)).toEqual({ token: TOKEN, workflowUrl: 'https://prod.example/w?sig=SECRETSIG', port: 4100, statusPosts: true })
  expect(await ui.find({ key: 'setup:token' })).toBeUndefined()
  expect(w.toasts.at(-1)).toContain('✓ Teams settings saved')
  for (const t of w.toasts) expect(t).not.toContain(TOKEN)
  await ui.unmount()
})

test('setup on re-open: the saved token only as set, the URL only as its host; Clear asks, then runs config clear', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:token' })).toBeUndefined()      // a token is saved: no auto form
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:token' }))?.props.placeholder).toBe('(set - type to replace)')
  expect((await ui.find({ key: 'setup:token' }))?.text).toBe('')
  expect((await ui.find({ key: 'setup:url' }))?.props.placeholder).toBe('(set: prod.example - type to replace)')
  expect((await ui.find({ key: 'setup:port' }))?.text).toBe('4000')
  expect((await ui.find({ key: 'setup:posts' }))?.text).toContain('[x] on')
  await ui.press({ key: 'setup:clear' })
  expect((await ui.find({ key: 'setup:confirm' }))?.text).toContain('clear the saved Teams settings?')
  await ui.press({ key: 'setup:clear-yes' })
  await clock.settle()
  expect(w.runs.some(r => r.argv[2] === 'config' && r.argv[3] === 'clear')).toBe(true)
  expect(w.toasts.at(-1)).toContain('✓ Teams settings cleared')
  await ui.unmount()
})

// B29: a config read that fails is said in the form, never a silent fallback path
test('B29: the setup form says when the saved settings cannot be read, and why', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.cfgRun = ran('', 1, 'team: EPERM reading the config')
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  const res = (await ui.find({ key: 'setup:result' }))?.text ?? ''
  expect(res).toContain('saved settings not read')
  expect(res).toContain('EPERM reading the config')
  await ui.unmount()
})

// B29: team.mjs started through a linked plugin path exited 0 having saved nothing, and the
// board said saved. The toast names the file team.mjs wrote; no 'saved: <path>' line, or a
// refusal, is a ✗ toast as well as the form's line. The pane sets no env of its own: the child
// keeps the host's home (verified the same as the board's), so it writes the file the listener reads.
const DUMMY = 'ZHVtbXktdG9rZW4tYjI5'   // base64 of dummy-token-b29: the form asks base64
test('B29: a save toasts the file written; no saved line or a refusal is a ✗ toast', { timeoutMs: 60_000 }, async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const save = async () => {
    await ui.press({ key: 'key:setup' })
    await clock.settle()
    await ui.input({ key: 'setup:token', text: DUMMY, kind: 'change' })
    await ui.press({ key: 'setup:save' })
    await clock.settle()
  }
  await save()
  const run = w.runs.find(r => r.argv[3] === 'save')!
  expect(run.argv).toEqual([NODE, TEAM_JS, 'config', 'save'])
  expect(run.env).toBeUndefined()
  expect(w.toasts.at(-1)).toContain('✓ Teams settings saved - saved: /h/.skillator/teams.json')

  w.save = ran('')                                   // exit 0, nothing said: nothing saved
  await save()
  expect(w.toasts.at(-1)).toContain('✗ Teams settings not saved')
  expect(w.toasts.at(-1)).not.toContain('✓')
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('teams-uhura did not say it saved')

  w.save = ran('', 1, 'team: token: required')       // refused: a toast, not only the form's line
  await ui.press({ key: 'setup:save' })
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('✗ Teams settings not saved: token: required')
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('token: required')
  for (const t of w.toasts) expect(t).not.toContain(DUMMY)
  await ui.unmount()
})

// F98: the form offers the first-time setup script, after a confirm; only its --check pass runs
// here (the walk asks questions and opens a sign-in), and the walk's command is shown for the
// owner's terminal. Cancel runs nothing.
test('F98 Run first-time setup: asks once, No runs nothing, Yes runs setup --check and shows its table and the walk command', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  const setupRuns = () => w.runs.filter(r => r.argv[2] === '--check')
  await ui.press({ key: 'setup:run' })
  expect((await ui.find({ key: 'setup:run-confirm' }))?.text).toContain("run teams-uhura's first-time setup check now?")
  expect(setupRuns()).toHaveLength(0)                       // the confirm first
  await ui.press({ key: 'setup:run-no' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:run-confirm' })).toBeUndefined()
  expect(setupRuns()).toHaveLength(0)                       // No ran nothing
  await ui.press({ key: 'setup:run' })
  await ui.press({ key: 'setup:run-yes' })
  await clock.settle()
  expect(setupRuns().map(r => r.argv)).toEqual([['/bin/sh', ROOT + '/skills/teams-uhura/scripts/setup.sh', '--check']])
  expect(await ui.find({ key: 'setup:run-confirm' })).toBeUndefined()
  expect((await ui.find({ key: 'setup:checked' }))?.text).toContain('devtunnel   missing')
  expect((await ui.find({ key: 'setup:walk' }))?.text).toContain('runs in your terminal: /bin/sh ' + ROOT + '/skills/teams-uhura/scripts/setup.sh')
  expect((await ui.find({ key: 'setup:walk' }))?.text).not.toContain('--check')
  expect(await ui.find({ key: 'setup:result' })).toBeUndefined()   // exit 1 under --check is a table, not an error
  // the form still saves and cancels as before; Cancel drops the check text
  await ui.press({ key: 'setup:cancel' })
  await clock.settle()
  expect(await ui.find({ key: 'setup:checked' })).toBeUndefined()
  await ui.unmount()
})

test('an inbox over 4 MiB: the tab shows its newest messages through teams-uhura, never blank', async ($, on) => {
  const [w, clock] = world(on)
  w.files[BOX + '/team-inbox.jsonl'] = 'x'.repeat(4 * 1024 * 1024 + 10)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'row:3' }))?.text).toContain('never mind')
  expect(w.runs.some(r => r.argv[2] === 'inbox' && r.argv[3] === 'tail')).toBe(true)
  await ui.unmount()
})

test('B64: a sender named only by a Workflows card is marked on the row and in the detail', async ($, on) => {
  const [w, clock] = world(on)
  w.files[BOX + '/team-inbox.jsonl'] = JSON.stringify({ ...JSON.parse(rec('9', '@asha', 'run plans pushed', 30)), via: 'card' }) + '\n' + rec('8', '@vidul', 'hi', 29) + '\n'
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'row:9' }))?.text).toContain('@asha?')
  expect((await ui.find({ key: 'row:8' }))?.text).not.toContain('@vidul?')
  await ui.press({ key: 'row:9' })
  await clock.settle()
  expect((await ui.find({ key: 'x:9:from' }))?.text).toContain('named by a Workflows card')
  await ui.unmount()
})

test('a message with control characters draws as plain text', async ($, on) => {
  const [w, clock] = world(on)
  w.files[BOX + '/team-inbox.jsonl'] = rec('9', '@asha', 'x\u001b[2J y', 30) + '\n'
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'row:9' }))?.text).toContain('x[2J y')
  expect(JSON.stringify(await ui.drawn())).not.toContain('\\u001b')
  await ui.unmount()
})


test('A175: linked board reads common Git inbox and marker, including spaces', async ($, on) => {
  const common = '/main checkout/.git'
  const [w, clock] = world(on, CFG_SET, '/linked checkout', common)
  w.files[common + '/skillator/team-inbox.jsonl'] = INBOX
  w.files[common + '/skillator/team-inbox.read'] = '1\r\n'
  delete w.files[BOX + '/team-inbox.jsonl']
  delete w.files[BOX + '/team-inbox.read']
  await start($, clock)
  const ui = await mount($)
  expect((await ui.find({ key: 'tab:messages' }))?.text).toBe('Messages 2')
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'head' }))?.text).toContain('2 unread \u00b7 3 messages')
  await ui.press({ key: 'key:markread' })
  await clock.settle()
  expect(w.files[common + '/skillator/team-inbox.read']).toBe('3\n')
  await clock.advance(2100)
  expect((await ui.find({ key: 'head' }))?.text).toContain('0 unread \u00b7 3 messages')
  await ui.unmount()
})

test('A175: failed Git resolution never reads a guessed inbox', async ($, on) => {
  const [, clock] = world(on, CFG_SET, '/r', null)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' })
  await clock.settle()
  expect((await ui.find({ key: 'head' }))?.text).toContain('no team messages yet')
  await ui.unmount()
})


for (const failure of ['nonzero', 'empty', 'throws', 'changed-root'] as const) {
  test('A175: loaded inbox becomes unavailable and recovers with unchanged stats: ' + failure, async ($, on) => {
    const [w, clock] = world(on)
    await start($, clock)
    const ui = await mount($)
    await ui.press({ key: 'tab:messages' })
    await clock.settle()
    expect((await ui.find({ key: 'head' }))?.text).toContain('2 unread \u00b7 3 messages')
    w.gitResult = failure === 'throws' ? new Error('resolution failed') : failure === 'empty' ? ran('') : ran('', 128)
    if (failure === 'changed-root') w.repoRoot = '/other checkout'
    await clock.advance(2100)
    expect((await ui.find({ key: 'head' }))?.text).toContain('no team messages yet')
    w.gitResult = ran('/r/.git\r\n')
    await clock.advance(2100)
    expect((await ui.find({ key: 'head' }))?.text).toContain('2 unread \u00b7 3 messages')
    await ui.unmount()
  })
}

test('F177 frames: nothing arms before the key; c connects in one press - status, URL, copy; d disconnects', async ($, on) => {
  const [w, clock] = world(on)
  const modes = () => w.runs.filter(r => r.argv[1] === SETUP_SH).map(r => r.argv[2])
  w.arm = { '--status': ran(KV()), '--arm': ran(KV(ARMED)), '--disarm': ran(KV({ result: 'disarmed' })) }
  w.files['/usr/bin/pbcopy'] = 'ELF'
  await start($, clock)
  const ui = await mount($)
  await clock.advance(4100)                                  // board start and two polls
  expect(modes()).toEqual([])                                // ran no setup mode at all
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  expect(modes()).toEqual(['--status'])                      // entering the tab only reads
  expect((await ui.find({ key: 'arm' }))?.text).toContain('Teams  ○ tunnel not hosted · ○ listener down · form saved')
  expect(await ui.find({ key: 'arm:url' })).toBeUndefined()
  expect((await ui.find({ key: 'key:connect' }))?.props.hotkey).toBe('c')
  expect((await ui.find({ key: 'key:disconnect' }))?.props.hotkey).toBe('x')
  expect((await ui.find({ key: 'key:copyurl' }))?.props.hotkey).toBe('y')
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  expect(modes()).toEqual(['--status', '--arm'])             // one press, one run
  expect((await ui.find({ key: 'arm' }))?.text).toContain('Teams  ● tunnel hosted · ● listener up :3978 · form saved')
  expect((await ui.find({ key: 'arm:url' }))?.text).toContain(U1)
  expect(w.toasts.at(-1)).toContain('✓ Teams connected - tunnel hosted, listener up on 127.0.0.1:3978')
  expect(w.toasts.at(-1)).toContain('ran: /bin/sh ' + SETUP_SH + ' --arm')
  expect(w.toasts.join('\n')).not.toContain('devtunnels.ms')  // the URL is on the tab, never in a toast
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  expect(w.runs.find(r => r.argv[0] === '/usr/bin/pbcopy')?.stdin).toBe(U1)
  expect(w.toasts.at(-1)).toContain('✓ tunnel URL copied')
  expect(modes()).toEqual(['--status', '--arm'])             // unchanged URL: no --ack
  await ui.press({ key: 'key:disconnect' })
  await clock.settle()
  expect(modes()).toEqual(['--status', '--arm', '--disarm'])
  expect((await ui.find({ key: 'arm' }))?.text).toContain('Teams  ○ tunnel not hosted · ○ listener down · form saved')
  expect(await ui.find({ key: 'arm:url' })).toBeUndefined()
  expect(w.toasts.at(-1)).toContain('✓ Teams disconnected - tunnel stopped, listener stopped')
  await ui.unmount()
})

test('F177 refusals: devtunnel missing, not signed in, no token - a toast each, the status line says what is missing', async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  for (const [why, facts] of [
    ['devtunnel is not installed - s, then First-time setup', { devtunnel: 'missing', login: '-', tunnel: '-' }],
    ['not signed in to Dev Tunnels - s, then Sign in to Dev Tunnels', { login: 'out', tunnel: '-' }],
    ['the form has no token - s, paste the security token, save', { form: 'notset' }],
  ] as const) {
    w.arm = { '--arm': ran(KV({ result: 'refused', why, ...facts })) }
    const setupRuns = () => w.runs.filter(r => r.argv[1] === SETUP_SH).length
    const before = setupRuns()
    await ui.press({ key: 'key:connect' })
    await clock.settle()
    expect(w.toasts.at(-1)).toContain('✗ Teams not connected: ' + why)
    expect(setupRuns()).toBe(before + 1)                     // the one --arm; nothing after a refusal
    expect((await ui.find({ key: 'arm' }))?.text).toContain('○ tunnel not hosted · ○ listener down')
  }
  expect((await ui.find({ key: 'arm' }))?.text).toContain('form: no token')
  // A226 review 1: a key twice - the reply is not read, and the toast says so without echoing it
  w.arm = { '--arm': ran(KV({ result: 'refused', why: 'x' }) + 'result=armed\nhosted=1\n') }
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('✗ Teams: unexpected output from teams-uhura')
  expect(w.toasts.at(-1)).not.toContain('hosted=1')
  // the script could not run: a toast, no crash
  w.arm = {}
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('✗ Teams: not in this test')
  await ui.unmount()
})

test('F177 URL guard frames: unchanged URL - no warning; changed - the warning with the new URL, cleared when y copies it', async ($, on) => {
  const [w, clock] = world(on)
  const modes = () => w.runs.filter(r => r.argv[1] === SETUP_SH).map(r => r.argv[2])
  const warns = async () => (await ui.findAll({})).filter(x => !!x.key && x.key.startsWith('arm:warn')).map(x => x.text)
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.arm = { '--status': ran(KV({ ...ARMED, result: 'status' })) }
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  expect(await warns()).toEqual([])                          // the URL last shown: no warning
  // the tunnel was recreated: a new id
  w.arm = { '--status': ran(KV({ ...ARMED, result: 'status', url: U2, url_changed: '1' })), '--ack': ran(KV({ ...ARMED, result: 'acked', url: U2 })) }
  await ui.press({ key: 'tab:tickets' })
  await clock.settle()
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const shown = await warns()
  expect(shown[0]).toContain('▲ tunnel URL changed - update the Teams outgoing webhook callback to')
  expect(shown.join('\n')).toContain(U2)
  expect((await ui.find({ key: 'arm:url' }))?.text).toContain(U2)
  // A226 review 1: y while c is in flight - copied, and acked once the arm is done, with no second press
  let finish!: (r: ProcessRunResult) => void
  w.arm['--arm'] = new Promise(resolve => { finish = resolve })
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  expect(w.runs.filter(r => r.argv[0] === '/usr/bin/pbcopy').at(-1)?.stdin).toBe(U2)
  expect(modes()).not.toContain('--ack')                     // not under the arm
  finish(ran(KV({ ...ARMED, url: U2, url_changed: '1' })))
  await clock.settle()
  expect(modes().at(-1)).toBe('--ack')                       // the owner took the new URL
  expect(modes().filter(m => m === '--ack')).toHaveLength(1)
  expect(w.runs.filter(r => r.argv[1] === SETUP_SH).at(-1)?.argv[3]).toBe(U2)  // A226 d: the URL copied, not the one read at ack time
  expect(w.toasts.join('\n')).not.toContain('devtunnels.ms')
  expect(await warns()).toEqual([])
  // A226 review 1: a failed ack's toast names the URL by <url>, redacted by value
  w.arm = { '--status': ran(KV({ ...ARMED, result: 'status', url: U2, url_changed: '1' })), '--ack': ran(KV({ ...ARMED, result: 'failed', why: 'no tunnel URL to remember', url: '' })) }
  await ui.press({ key: 'tab:tickets' })
  await clock.settle()
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('✗ Teams: no tunnel URL to remember')
  expect(w.toasts.at(-1)).toContain(' --ack <url>')
  expect(w.toasts.join('\n')).not.toContain('devtunnels.ms')
  await ui.unmount()
})

// A235 3: the URL y copied under d is never acked after the disarm. A235 fix 1: an ack reply
// never overwrites the view of an arm started after it
test('A235 3: no deferred ack after a disarm; an ack reply never overwrites a later arm', async ($, on) => {
  const [w, clock] = world(on)
  const modes = () => w.runs.filter(r => r.argv[1] === SETUP_SH).map(r => r.argv[2])
  const warns = async () => (await ui.findAll({})).filter(x => !!x.key && x.key.startsWith('arm:warn')).map(x => x.text)
  const later = () => { let done!: (r: ProcessRunResult) => void; const p = new Promise<ProcessRunResult>(r => { done = r }); return [p, (r: ProcessRunResult) => done(r)] as const }
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.arm = { '--status': ran(KV({ ...ARMED, result: 'status', url: U2, url_changed: '1' })) }
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  // y under d: copied, never acked once the disarm lands
  const [disarm, endDisarm] = later()
  w.arm['--disarm'] = disarm
  await ui.press({ key: 'key:disconnect' })
  await clock.settle()
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  endDisarm(ran(KV({ result: 'disarmed' })))
  await clock.settle()
  expect(modes()).not.toContain('--ack')
  // y under c: acked after it; c pressed while that ack is in flight lands armed, then the ack replies
  w.arm['--status'] = ran(KV({ ...ARMED, result: 'status', url: U2, url_changed: '1' }))
  await ui.press({ key: 'tab:tickets' })
  await clock.settle()
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const [arm, endArm] = later()
  const [ack, endAck] = later()
  w.arm['--arm'] = arm
  w.arm['--ack'] = ack
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  endArm(ran(KV({ ...ARMED, url: U2, url_changed: '1' })))
  await clock.settle()
  expect(modes().at(-1)).toBe('--ack')
  const U3 = 'https://nn11mm22-3978.euw.devtunnels.ms'
  w.arm['--arm'] = ran(KV({ ...ARMED, url: U3, url_changed: '1' }))
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  endAck(ran(KV({ ...ARMED, result: 'acked', url: U2 })))
  await clock.settle()
  expect((await ui.find({ key: 'arm:url' }))?.text).toContain(U3)   // the armed view stays
  expect((await warns()).join(' ')).toContain('tunnel URL changed')
  await ui.unmount()
})

// A235 fix 3: the ack y deferred under c runs only after an armed (or hosted) reply
test('A235 fix 3: the deferred ack is dropped after a refused, failed or unreadable arm reply', async ($, on) => {
  const [w, clock] = world(on)
  const modes = () => w.runs.filter(r => r.argv[1] === SETUP_SH).map(r => r.argv[2])
  const later = () => { let done!: (r: ProcessRunResult) => void; const p = new Promise<ProcessRunResult>(r => { done = r }); return [p, (r: ProcessRunResult) => done(r)] as const }
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.arm = { '--status': ran(KV({ ...ARMED, result: 'status', url: U2, url_changed: '1' })), '--ack': ran(KV({ ...ARMED, result: 'acked', url: U2 })) }
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const keep = { url: U2, url_changed: '1' }                 // so the next y still has a URL to copy
  for (const reply of [ran(KV({ result: 'refused', why: 'not signed in', ...keep })), ran(KV({ result: 'failed', why: 'the tunnel did not start', ...keep })), ran('result=armed\nresult=armed\n')]) {
    const [arm, endArm] = later()
    w.arm['--arm'] = arm
    await ui.press({ key: 'key:connect' })
    await clock.settle()
    await ui.press({ key: 'key:copyurl' })
    await clock.settle()
    endArm(reply)
    await clock.settle()
    expect(modes()).not.toContain('--ack')
  }
  // a failed reply that still says hosted=1: the ack runs
  const [arm, endArm] = later()
  w.arm['--arm'] = arm
  await ui.press({ key: 'key:connect' })
  await clock.settle()
  await ui.press({ key: 'key:copyurl' })
  await clock.settle()
  endArm(ran(KV({ result: 'failed', why: 'x', hosted: '1', url: U2, url_changed: '1' })))
  await clock.settle()
  expect(modes().filter(m => m === '--ack')).toHaveLength(1)
  await ui.unmount()
})

// A235 8: Clear counts only with team.mjs's 'cleared:' or 'nothing saved' line
test('A235 8: an exit 0 from config clear without its line is not a clear', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  const clear = async () => {
    await ui.press({ key: 'key:setup' })
    await clock.settle()
    await ui.press({ key: 'setup:clear' })
    await ui.press({ key: 'setup:clear-yes' })
    await clock.settle()
  }
  w.clear = ran('')
  await clear()
  expect(w.toasts.join('\n')).not.toContain('✓ Teams settings cleared')
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('teams-uhura did not say it cleared')
  w.clear = ran('nothing saved at /h/.skillator/teams.json\n')
  await ui.press({ key: 'setup:clear' })
  await ui.press({ key: 'setup:clear-yes' })
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('✓ Teams settings cleared - nothing saved at /h/.skillator/teams.json')
  await ui.unmount()
})

// --- F240: the Graph backfill set up and signed in from the form, never typed ---
const G_NONE = '{"configured":false,"missing":"team id: a GUID (paste the channel link: it carries it)","mode":"delegated","tenant":"organizations","clientId":"14d82eec-204b-4c2f-b7e8-296a70dab67e","teamId":null,"channelId":null,"clientSecret":false,"certPath":null,"signedIn":false}\n'
const G_DELEGATED = '{"configured":true,"missing":null,"mode":"delegated","tenant":"organizations","clientId":"14d82eec-204b-4c2f-b7e8-296a70dab67e","teamId":"t","channelId":"c","clientSecret":false,"certPath":null,"signedIn":false}\n'
const G_SIGNED = G_DELEGATED.replace('"signedIn":false', '"signedIn":true')
const G_LINK = 'https://teams.microsoft.com/l/channel/19%3aa1b2c3d4e5f6%40thread.tacv2/General?groupId=0f9a1c2e-1111-4000-8000-00000000beef&tenantId=72f988bf-86f1-41af-91ab-2d7cd011db47'
const G_SECRET = 'zz-Graph-Secret-zz'

test('F240: Graph from the form - status, app mode saved over stdin with the secret masked, never echoed', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.graph = G_NONE
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-status' }))?.text).toContain('Graph backfill: not set up - team id')
  expect(await ui.find({ key: 'setup:g-secret' })).toBeUndefined()   // delegated: no secret
  await ui.press({ key: 'setup:g-mode' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-mode' }))?.text).toContain('(•) app')
  await ui.input({ key: 'setup:g-link', text: G_LINK, kind: 'change' })
  await ui.input({ key: 'setup:g-client', text: '0f9a1c2e-2222-4000-8000-00000000beef', kind: 'change' })
  await ui.input({ key: 'setup:g-secret', text: G_SECRET, kind: 'change' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-secret' }))?.text).toBe('•'.repeat(G_SECRET.length))
  w.graph = G_DELEGATED.replace('"mode":"delegated"', '"mode":"app"').replace('"clientSecret":false', '"clientSecret":true')
  await ui.press({ key: 'setup:g-save' })
  await clock.settle()
  const save = w.runs.find(r => r.argv[2] === 'graph' && r.argv[3] === 'save')!
  expect(save.argv).toEqual([NODE, TEAM_JS, 'graph', 'save'])
  expect(JSON.parse(save.stdin!)).toEqual({ mode: 'app', link: G_LINK, clientId: '0f9a1c2e-2222-4000-8000-00000000beef', clientSecret: G_SECRET, clearCert: true })
  expect(w.toasts.at(-1)).toContain('✓ Graph settings saved')
  expect((await ui.find({ key: 'setup:g-secret' }))?.text).toBe('')
  expect((await ui.find({ key: 'setup:g-secret' }))?.props.placeholder).toBe('(saved - type to replace)')
  expect((await ui.find({ key: 'setup:g-status' }))?.text).toContain('configured · app')
  for (const r of w.runs) expect(r.argv.join(' ')).not.toContain(G_SECRET)
  for (const t of w.toasts) expect(t).not.toContain(G_SECRET)
  // a refusal: the form's line and a toast
  w.graphSave = ran('', 1, 'team: client id: a GUID')
  await ui.press({ key: 'setup:g-save' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('client id: a GUID')
  expect(w.toasts.at(-1)).toContain('✗ Graph settings not saved')
  await ui.unmount()
})

test('F240: sign in from the form - the URL and code shown and copyable while it waits, then signed in or the error', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.graph = G_DELEGATED
  w.files['/usr/bin/pbcopy'] = 'ELF'
  let answer: (r: ProcessRunResult) => void = () => {}
  w.waits = [ran('result=waiting\n'), new Promise<ProcessRunResult>(res => { answer = res })]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-status' }))?.text).toContain('configured · delegated · not signed in')
  await ui.press({ key: 'setup:g-signin' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-signin-message' }))?.text).toContain('Open https://microsoft.com/devicelogin and enter the code ABCD-1234')
  await ui.press({ key: 'setup:g-device' })
  await clock.settle()
  expect(w.runs.some(r => r.argv.slice(2).join(' ') === 'graph open-setup device')).toBe(true)
  expect(w.runs.filter(r => r.argv[4] === '--wait').length).toBe(2)   // waiting: run again
  await ui.press({ key: 'setup:g-signin' })                          // one at a time
  await clock.settle()
  expect(w.runs.filter(r => r.argv[4] === '--start').length).toBe(1)
  await ui.press({ key: 'setup:g-copy' })
  await clock.settle()
  expect(w.runs.find(r => r.argv[0] === '/usr/bin/pbcopy')?.stdin).toBe('ABCD-1234')
  w.graph = G_SIGNED
  answer(ran('result=signedin\n'))
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-signin-message' }))?.text).toContain('✓ signed in to Microsoft Graph')
  expect((await ui.find({ key: 'setup:g-status' }))?.text).toContain('signed in')
  expect(await ui.find({ key: 'setup:g-copy' })).toBeUndefined()
  // a refused sign-in says why
  w.waits = [ran('result=failed\nwhy=sign-in not finished (access_denied)\n', 1)]
  await ui.press({ key: 'setup:g-signin' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:g-signin-message' }))?.text).toContain('✗ sign-in not finished (access_denied)')
  await ui.unmount()
})

test('Graph browser setup opens Entra and saves the two IDs before a channel is selected', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.graph = G_NONE
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  await ui.press({ key: 'setup:g-browser' })
  await clock.settle()
  await ui.press({ key: 'setup:g-entra' })
  await ui.press({ key: 'setup:g-guide' })
  await clock.settle()
  expect(w.runs.filter(r => r.argv[3] === 'open-setup').map(r => r.argv[4])).toEqual(['entra', 'guide'])
  await ui.press({ key: 'setup:g-save' })
  await clock.settle()
  expect((await ui.find({ key: 'setup:result' }))?.text).toContain('Directory (tenant) ID')
  const tenant = '72f988bf-86f1-41af-91ab-2d7cd011db47'
  const clientId = 'abc00000-0000-4000-8000-000000000001'
  await ui.input({ key: 'setup:g-tenant', text: tenant, kind: 'change' })
  await ui.input({ key: 'setup:g-client', text: clientId, kind: 'change' })
  await clock.settle()
  await ui.press({ key: 'setup:g-save' })
  await clock.settle()
  const save = w.runs.find(r => r.argv.slice(2).join(' ') === 'graph save')!
  expect(JSON.parse(save.stdin!)).toEqual({ mode: 'delegated', browserSignin: true, tenant, clientId })
  await ui.unmount()
})

test('F240: closing the form while a sign-in waits cancels it', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.graph = G_DELEGATED
  let answer: (r: ProcessRunResult) => void = () => {}
  w.waits = [new Promise<ProcessRunResult>(res => { answer = res })]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' })
  await clock.settle()
  await ui.press({ key: 'key:setup' })
  await clock.settle()
  await ui.press({ key: 'setup:g-signin' })
  await clock.settle()
  await ui.press({ key: 'setup:cancel' })
  await clock.settle()
  expect(w.runs.some(r => r.argv[4] === '--cancel')).toBe(true)
  answer(ran('result=cancelled\n'))
  await clock.settle()
  expect(await ui.find({ key: 'setup:g-signin-message' })).toBeUndefined()
  await ui.unmount()
})

const C_TEAM = '0f9a1c2e-1111-4000-8000-00000000beef', C_CHAN = '19:a1b2c3d4e5f6@thread.tacv2'
const TEAMS_OK = ran(`{"result":"ok","teams":[{"id":"${C_TEAM}","name":"Skillator"}],"more":0}\n`)
const CHANS_OK = ran(`{"result":"ok","channels":[{"id":"${C_CHAN}","name":"General","kind":"standard"}],"more":0}\n`)
const LINK_OK = ran('{"result":"ok","linked":[{"handle":"@vidul","email":"vidul@x.com"}],"already":0,"kept":0,"noEmail":0,"others":[{"name":"Eve","email":"eve@x.com"}],"more":0}\n')
const SECRETS = ['AT1', 'RT1', 'DEVICE-SECRET']

for (const connect of [false, true]) test(`Graph PKCE: ${connect ? 'Connect' : 'manual'} waits for the browser without a copy action`, async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.signin = w.opens = ran('result=browser\n')
  w.teams = [ran('{"result":"failed","code":"not-signed-in","why":"not signed in"}\n', 1), TEAMS_OK]
  w.files['/usr/bin/pbcopy'] = 'ELF'
  let release: (r: ProcessRunResult) => void = () => {}
  w.waits = [new Promise<ProcessRunResult>(res => { release = res })]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: connect ? 'setup:connect' : 'setup:g-signin' }); await clock.settle()
  expect((await ui.find({ key: connect ? 'connect:browser' : 'setup:g-signin-message' }))?.text).toContain('Complete Microsoft sign-in in your browser')
  expect(await ui.find({ key: connect ? 'connect:copy' : 'setup:g-copy' })).toBeUndefined()
  expect(w.runs.some(r => r.argv[0] === '/usr/bin/pbcopy')).toBe(false)
  expect(w.runs.filter(r => r.argv[4] === '--wait')).toHaveLength(1)
  if (connect) {
    release(ran('result=signedin\n')); await clock.settle()
    expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Team')
  } else {
    await ui.press({ key: 'setup:cancel' }); await clock.settle()
    expect(w.runs.some(r => r.argv[4] === '--cancel')).toBe(true)
    release(ran('result=cancelled\n')); await clock.settle()
    expect(await ui.find({ key: 'setup:g-signin-message' })).toBeUndefined()
  }
  await ui.unmount()
})

test('F245: Connect - sign in (browser opened, code copied), pick team and channel, modes, save over stdin, link, first pull', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.teams = [ran('{"result":"failed","code":"not-signed-in","why":"not signed in"}\n', 1), TEAMS_OK]
  w.channels = CHANS_OK; w.link = [LINK_OK]
  w.waits = [ran('result=signedin\n')]
  w.pull = ran('result=pulled\npulled=3\ndropped=0\npartial=0\n')
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  expect((await ui.find({ key: 'setup:connect' }))?.text).toBe('Connect Teams')
  let release: (r: ProcessRunResult) => void = () => {}
  w.waits = [new Promise<ProcessRunResult>(res => { release = res })]
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 1 of 5 · Sign in')
  expect((await ui.find({ key: 'connect:code' }))?.text).toContain('Browser opened https://microsoft.com/devicelogin - enter the code ABCD-1234 (copied)')
  expect(w.runs.find(r => r.argv[0] === '/usr/bin/pbcopy')?.stdin).toBe('ABCD-1234')
  expect(w.runs.some(r => r.argv.join(' ').endsWith('graph signin --start --open'))).toBe(true)
  release(ran('result=signedin\n')); await clock.settle()
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 2 of 5 · Team')
  await ui.press({ key: 'connect:pick:' + C_TEAM }); await clock.settle()
  expect(w.runs.some(r => r.argv.slice(2).join(' ') === 'graph channels ' + C_TEAM)).toBe(true)
  await ui.press({ key: 'connect:pick:' + C_CHAN }); await clock.settle()
  expect((await ui.find({ key: 'connect:inbound' }))?.text).toContain('Graph, when the board is open')
  expect((await ui.find({ key: 'connect:outbound' }))?.text).toContain('Graph, as you')
  w.graph = G_SIGNED.replace('}', ',"inbound":"view","outbound":"graph"}')
  await ui.press({ key: 'connect:go' }); await clock.settle()
  const save = w.runs.find(r => r.argv.slice(2).join(' ') === 'graph save' && r.stdin?.includes(C_TEAM))
  expect(JSON.parse(save!.stdin!)).toEqual({ mode: 'delegated', teamId: C_TEAM, channelId: C_CHAN, inbound: 'view', outbound: 'graph' })
  expect(save!.argv.join(' ')).not.toContain(C_CHAN)                                    // stdin only
  expect((await ui.find({ key: 'connect:summary' }))?.text).toContain('✓ Skillator / General · linked @vidul · pulled 3')
  expect(w.toasts.some(t => t.includes('pulled 3'))).toBe(true)
  // one press adds the listed person, then links again; nobody is added unpressed
  expect(w.runs.some(r => r.argv.includes('add'))).toBe(false)
  await ui.press({ key: 'connect:add:eve@x.com' }); await clock.settle()
  const add = w.runs.find(r => r.argv.includes('add'))
  expect(add!.argv.slice(-3)).toEqual(['@eve', 'Eve', 'eve@x.com'])
  expect(w.runs.filter(r => r.argv.slice(2).join(' ') === 'graph link-members').length).toBe(2)
  const all = JSON.stringify([w.toasts, w.runs.map(r => r.argv)])
  for (const s of SECRETS) expect(all).not.toContain(s)
  await ui.unmount()
})

test('F245: listing refused after a good sign-in falls back to the channel link, said why; a refused pull offers Grant as admin', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.teams = [ran('{"result":"failed","code":"not-signed-in","why":"not signed in"}\n', 1), ran('{"result":"failed","code":"forbidden","why":"Graph said 403 - Team.ReadBasic.All not granted"}\n', 1)]
  w.waits = [ran('result=signedin\n')]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  expect((await ui.find({ key: 'connect:error' }))?.text).toContain('Your teams could not be listed (Graph said 403 - Team.ReadBasic.All not granted). Paste the channel link instead')
  await ui.press({ key: 'connect:link' }); await clock.settle()
  expect(await ui.find({ key: 'connect:step' })).toBeUndefined()                         // back on the form
  expect(await ui.find({ key: 'setup:g-link' })).not.toBeNull()
  // second run: the list works, the pull lacks consent
  w.teams = [TEAMS_OK]; w.channels = CHANS_OK
  w.link = [ran('{"result":"failed","code":"consent","why":"TeamMember.Read.All is not approved for your account"}\n', 1)]
  w.pull = ran('result=failed\nwhy=ChannelMessage.Read.All is not approved for your account\n', 1)
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_TEAM }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_CHAN }); await clock.settle()
  await ui.press({ key: 'connect:go' }); await clock.settle()
  expect((await ui.find({ key: 'connect:note:0' }))?.text).toContain('Team members not read')
  expect((await ui.find({ key: 'connect:note:1' }))?.text).toContain('Messages not read')
  expect((await ui.find({ key: 'connect:admin' }))?.text).toBe('Grant as admin')
  expect(await ui.find({ key: 'connect:admin-note' })).toBeUndefined()
  let release: (r: ProcessRunResult) => void = () => {}
  w.waits = [new Promise<ProcessRunResult>(res => { release = res })]
  await ui.press({ key: 'connect:admin' }); await clock.settle()
  expect(w.runs.some(r => r.argv.join(' ').endsWith('graph signin --start --open --admin'))).toBe(true)
  // the admin's sign-in step says what to do when the admin is not the owner (graph.mjs keeps whoever signs in)
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 1 of 5 · Sign in')
  expect((await ui.find({ key: 'connect:admin-note' }))?.text).toBe('If the admin is not you: graph signout, then Connect again.')
  release(ran('result=signedin\n')); await clock.settle()
  await ui.unmount()
})

test('F245: a refresh refused by MFA / Conditional Access (policy) offers the sign-in in Connect', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.teams = [ran('{"result":"failed","code":"policy","why":"blocked by your organisation\'s sign-in rules (Conditional Access / MFA) - sign in again, or ask your admin"}\n', 1), TEAMS_OK]
  w.waits = [ran('result=signedin\n')]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  expect(w.runs.some(r => r.argv.join(' ').endsWith('graph signin --start --open'))).toBe(true)
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 2 of 5 · Team')
  await ui.unmount()
})

test('F245: c on Setup before the setup views are read waits - no Connect, no browser; once read and empty it starts Connect', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)                                                 // graph show fails: its view stays unread
  w.teams = [TEAMS_OK]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  const before = w.runs.length
  await ui.press({ key: 'key:connect' }); await clock.settle()
  expect(w.toasts.at(-1)).toContain('reading setup')
  expect(w.runs.slice(before).some(r => /graph (teams|signin)|--arm/.test(r.argv.join(' ')))).toBe(false)
  expect(await ui.find({ key: 'setup:connect' })).toBeUndefined()                       // no form opened
  w.graph = G_NONE                                                                       // the re-read it started now lands
  await ui.press({ key: 'key:connect' }); await clock.settle()
  await ui.press({ key: 'key:connect' }); await clock.settle()
  expect(w.runs.some(r => r.argv.slice(2).join(' ') === 'graph teams')).toBe(true)
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 2 of 5 · Team')
  await ui.unmount()
})

// The pane draws every Connect row (nothing windowed) and, with the setup form up, the wheel and
// page keys go to the host's own scrolling - so no note can be cut off out of reach.
test('F245: the pane Connect Done page draws every row and lets the host scroll it - no note out of reach', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.scrolls = []
  w.teams = [TEAMS_OK]; w.channels = CHANS_OK
  w.link = [ran('{"result":"failed","code":"consent","why":"TeamMember.Read.All is not approved for your account"}\n', 1)]
  w.pull = ran('result=failed\nwhy=ChannelMessage.Read.All is not approved for your account\n', 1)
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_TEAM }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_CHAN }); await clock.settle()
  await ui.press({ key: 'connect:inbound' }); await clock.settle()                       // webhook: its steps note
  await ui.press({ key: 'connect:outbound' }); await clock.settle()                      // Workflows: its steps note
  await ui.press({ key: 'connect:go' }); await clock.settle()
  expect((await ui.find({ key: 'connect:summary' }))?.text).toContain('linked nobody new')
  expect((await ui.find({ key: 'connect:note:0' }))?.text).toContain('Link senders by hand: node team.mjs link')
  expect((await ui.find({ key: 'connect:note:1' }))?.text).toContain('Messages not read')
  expect((await ui.find({ key: 'connect:note:2' }))?.text).toContain('Instant inbound')
  expect((await ui.find({ key: 'connect:note:3' }))?.text).toContain('Workflows')
  expect((await ui.find({ key: 'connect:done' }))?.text).toBe('Done')
  for (const by of [1, -1, 10, -10]) await $.ui.scroll({ component: 'Pane', requestId: 'ops-board', offset: 0, by, bodyRows: 10, contentRows: 40, origin: { kind: 'person' } })
  await clock.settle()
  expect(w.scrolls).toEqual([1, -1, 10, -10])                                            // every one reached the host
  await ui.unmount()
})

test('F245: the webhook Done step copies the tunnel URL, as its note says and the terminal does', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.arm['--status'] = ran(KV({ ...ARMED, result: 'status' }))
  w.teams = [TEAMS_OK]; w.channels = CHANS_OK; w.link = [LINK_OK]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_TEAM }); await clock.settle()
  await ui.press({ key: 'connect:pick:' + C_CHAN }); await clock.settle()
  await ui.press({ key: 'connect:inbound' }); await clock.settle()                       // the outgoing webhook
  expect((await ui.find({ key: 'connect:inbound' }))?.text).toContain('Outgoing webhook')
  expect(w.runs.some(r => r.argv[0] === '/usr/bin/pbcopy')).toBe(false)
  await ui.press({ key: 'connect:go' }); await clock.settle()
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Step 5 of 5 · Done')
  expect(w.runs.find(r => r.argv[0] === '/usr/bin/pbcopy')?.stdin).toBe(U1)
  expect(w.toasts.some(t => t.includes('tunnel URL copied'))).toBe(true)
  await ui.unmount()
})

test('F245 r3: an automatic pull holds the pull slot - p meanwhile says still pulling and runs nothing', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_SIGNED.replace('}', ',"inbound":"view","outbound":"graph"}')
  let release: (r: ProcessRunResult) => void = () => {}
  w.auto = new Promise<ProcessRunResult>(res => { release = res })
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' }); await clock.settle()
  const pulls = () => w.runs.filter(r => r.argv.slice(2).join(' ') === 'pull').length
  await ui.press({ key: 'key:pull' }); await clock.settle()
  expect(pulls()).toBe(0)
  expect(w.toasts.at(-1)).toBe('Teams: still pulling - one moment')
  release(ran('result=pulled\npulled=0\n')); await clock.settle()
  await ui.press({ key: 'key:pull' }); await clock.settle()
  expect(pulls()).toBe(1)
  await ui.unmount()
})

test('F245 r4: Connect with the backfill in app mode asks first - Cancel changes nothing; Switch saves delegated (said), then signs in', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_NONE
  w.files['/usr/bin/pbcopy'] = 'ELF'
  w.teams = [ran('{"result":"failed","code":"mode","why":"mode: delegated (app mode has no sign-in)"}\n', 1)]
  w.graphSave = ran('saved: /h/.skillator/teams.json (graph delegated, this user only)\n')
  let release: (r: ProcessRunResult) => void = () => {}
  w.waits = [new Promise<ProcessRunResult>(res => { release = res })]
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  const saves = () => w.runs.filter(r => r.argv.slice(2).join(' ') === 'graph save')
  const signins = () => w.runs.filter(r => r.argv.join(' ').endsWith('graph signin --start --open'))
  // the refusal asks: nothing saved, no sign-in
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  expect((await ui.find({ key: 'connect:app-note' }))?.text).toBe('Graph backfill is in app mode. Connect switches it to your own sign-in: this removes the saved app secret / certificate path and replaces the client id in teams.json.')
  expect((await ui.find({ key: 'connect:switch' }))?.text).toBe('Switch and sign in')
  expect((await ui.find({ key: 'connect:keep' }))?.text).toBe('Cancel')
  expect(saves().length).toBe(0); expect(signins().length).toBe(0)
  // Cancel: Connect ends, graph save never runs
  await ui.press({ key: 'connect:keep' }); await clock.settle()
  expect(saves().length).toBe(0); expect(signins().length).toBe(0)
  expect((await ui.find({ key: 'connect:error' }))?.text).toMatch(/nothing changed.*app mode/)
  // Connect again, then Switch: saves delegated over stdin, says what it removed, then signs in
  await ui.press({ key: 'setup:cancel' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await ui.press({ key: 'setup:connect' }); await clock.settle()
  await ui.press({ key: 'connect:switch' }); await clock.settle()
  expect(saves().length).toBe(1)
  expect(JSON.parse(saves()[0]!.stdin!)).toEqual({ mode: 'delegated', clientId: '14d82eec-204b-4c2f-b7e8-296a70dab67e' })
  expect(w.toasts.some(x => /removed from teams\.json.*client id/.test(x))).toBe(true)
  expect(signins().length).toBe(1)
  expect((await ui.find({ key: 'connect:step' }))?.text).toContain('Sign in')
  release(ran('result=failed\nwhy=access_denied\n')); await clock.settle()   // end the sign-in before the pane goes
  await ui.unmount()
})

test('F245: closing the form during Connect cancels the sign-in; the automatic pull runs on entering Messages and every minute only in poll', async ($, on) => {
  const [w, clock] = world(on, CFG_NONE)
  w.graph = G_SIGNED.replace('}', ',"inbound":"view","outbound":"graph"}')
  w.auto = ran('result=pulled\npulled=2\n')
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' }); await clock.settle()
  const autos = () => w.runs.filter(r => r.argv.slice(2).join(' ') === 'pull --auto').length
  expect(autos()).toBe(2)                                                                // the board opening, then Messages (team.mjs gates the 55 s)
  expect(w.toasts.at(-1)).toContain('✓ Teams: pulled 2')
  await clock.advance(61_000); await clock.settle()
  expect(autos()).toBe(2)                                                                // view: no timer pull
  w.graph = G_SIGNED.replace('}', ',"inbound":"poll","outbound":"graph"}')
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()                             // re-reads graph show
  await clock.advance(61_000); await clock.settle()
  expect(autos()).toBe(3)
  // c with Graph inbound starts nothing
  const before = w.runs.length
  await ui.press({ key: 'setup:cancel' }); await clock.settle()
  await ui.press({ key: 'key:connect' }); await clock.settle()
  expect(w.toasts.at(-1)).toContain('connected through Graph')
  expect(w.runs.slice(before).some(r => r.argv.includes('--arm'))).toBe(false)
  await ui.unmount()
})

// The board opening pulls (Graph inbound view or poll) and the minute timer works without Messages
// ever being visited - as the terminal board's start does. team.mjs gates the 55 s itself.
for (const [inbound, onOpen, onMinute] of [['view', 1, 0], ['poll', 1, 1], ['webhook', 0, 0]] as const) {
  test(`F245: the board opening on the Dashboard pulls with inbound ${inbound}${onMinute ? ', and the minute timer pulls' : ''} - Messages never visited`, async ($, on) => {
    const [w, clock] = world(on, CFG_NONE)
    w.graph = G_SIGNED.replace('}', `,"inbound":"${inbound}","outbound":"graph"}`)
    w.auto = ran('result=pulled\npulled=2\n')
    await start($, clock)
    const ui = await mount($); await clock.settle()
    await ui.press({ key: 'tab:dashboard' }); await clock.settle()
    const autos = () => w.runs.filter(r => r.argv.slice(2).join(' ') === 'pull --auto').length
    expect(w.runs.some(r => r.argv.slice(2).join(' ') === 'graph show')).toBe(true)
    expect(autos()).toBe(onOpen)
    if (onOpen) expect(w.toasts).toContain('✓ Teams: pulled 2')
    await clock.advance(61_000); await clock.settle()
    expect(autos()).toBe(onOpen + onMinute)
    await ui.unmount()
  })
}

// --- F245 Q-3 / Q-1 in the pane: mention colour, f mentions only, a list that scrolls, e every minute ---
const mrec = (id: string, min: number, mention: boolean) =>
  JSON.stringify({ ts: `2026-10-23T09:${String(min).padStart(2, '0')}:00.000Z`, from: '@asha', email: 'asha@x.com', ...(mention ? { mention: true } : {}), text: 'message ' + id, id })
const MANY = Array.from({ length: 60 }, (_, i) => mrec('n' + i, i, i % 10 === 0)).join('\n') + '\n'
const scrollBy = ($: Engine, by: number) => $.ui.scroll({ component: 'Pane', requestId: 'ops-board', offset: 0, by, bodyRows: 20, contentRows: 80, origin: { kind: 'person' } })

test('F245 Q-3: a mention row shows @ in the warning colour; f lists only mentions and the actions work on that list', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.files[BOX + '/team-inbox.jsonl'] = MANY; w.files[BOX + '/team-inbox.read'] = 'n57\n'
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:messages' }); await clock.settle()
  const row = await ui.find({ key: 'row:n50' })
  expect(row?.text).toContain('@')
  expect(JSON.stringify(row)).toContain('"color":"warning"')
  expect(JSON.stringify(await ui.find({ key: 'row:n51' }))).not.toContain('"color":"warning"')
  expect((await ui.find({ key: 'key:mentions' }))?.text).toBe('mentions')
  await ui.press({ key: 'key:mentions' }); await clock.settle()
  expect((await ui.find({ key: 'head' }))?.text).toContain('mentions only (6)')
  expect(await ui.find({ key: 'row:n59' })).toBeUndefined()
  expect(await ui.find({ key: 'row:n40' })).not.toBeUndefined()
  expect((await ui.find({ key: 'key:mentions' }))?.text).toBe('all messages')
  await ui.press({ key: 'row:n40' }); await clock.settle()                                // open: marks read up to it, as an unfiltered row does
  expect((await ui.find({ key: 'x:n40:0' }))?.text).toContain('message n40')
  await ui.press({ key: 'key:mentions' }); await clock.settle()
  expect(await ui.find({ key: 'row:n41' })).not.toBeUndefined()                         // every message again (round n40: the list windows on it)
  await ui.unmount()
})

test('F245 Q-3: the Messages list scrolls - arrows and the wheel move the selection, the window follows, what is hidden is counted', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.files[BOX + '/team-inbox.jsonl'] = MANY
  await start($, clock)
  const ui = await mount($)                                                             // the fixture pane: bodyRows 40
  await ui.press({ key: 'tab:messages' }); await clock.settle()
  expect(await ui.find({ key: 'row:n59' })).not.toBeUndefined()
  expect(await ui.find({ key: 'row:n5' })).toBeUndefined()                              // windowed: not all 60 rows are drawn
  expect((await ui.find({ key: 'more:below' }))?.text).toMatch(/^↓ \d+ more$/)
  for (let i = 0; i < 45; i++) await scrollBy($, 1)
  await clock.settle()
  expect(await ui.find({ key: 'row:n14' })).not.toBeUndefined()                         // the selection (n14) is drawn
  expect(await ui.find({ key: 'row:n59' })).toBeUndefined()
  expect((await ui.find({ key: 'more:above' }))?.text).toMatch(/^↑ \d+ more$/)
  // the selection follows, so Enter (o) opens it: a plugin's own ui.focus does not reach the harness's hooks,
  // so the row's inverse and its hotkey are what is checked
  const selected = async (id: string) => { const b = await ui.find({ key: 'row:' + id }); return !!b && JSON.stringify(b).includes('"inverse":true') }
  expect(await selected('n14')).toBe(true)
  expect((await ui.find({ key: 'row:n14' }))?.props.hotkey).toBe('o')
  await scrollBy($, -100); await clock.settle()                                         // the wheel / page: clamped at the top
  expect(await ui.find({ key: 'row:n59' })).not.toBeUndefined()
  expect(await ui.find({ key: 'more:above' })).toBeUndefined()
  // the setup form up: arrows are the form's, the list does not move
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  await ui.press({ key: 'key:setup' }); await clock.settle()
  await scrollBy($, 1); await clock.settle()
  await ui.press({ key: 'setup:cancel' }); await clock.settle()
  await ui.press({ key: 'tab:messages' }); await clock.settle()
  expect(await selected('n59')).toBe(true)
  await ui.unmount()
})

test('F245 Q-1: every minute is a toggle on Setup - saved over stdin, the terms said, shown only with Graph inbound', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.graph = G_SIGNED.replace('}', ',"inbound":"view","outbound":"graph"}')
  w.graphSave = ran('saved: /h/.skillator/teams.json (graph delegated, this user only)\n')
  await start($, clock)
  const ui = await mount($)
  await ui.press({ key: 'tab:priorities' }); await clock.settle()
  expect((await ui.find({ key: 'key:minute' }))?.text).toBe('every minute: off')
  w.graph = G_SIGNED.replace('}', ',"inbound":"poll","outbound":"graph"}')
  await ui.press({ key: 'key:minute' }); await clock.settle()
  const save = w.runs.filter(r => r.argv.slice(2).join(' ') === 'graph save').at(-1)!
  expect(save.stdin).toBe('{"inbound":"poll"}')
  expect(w.toasts.at(-1)).toContain('every minute: on')
  expect(w.toasts.at(-1)).toContain('once a day')
  expect((await ui.find({ key: 'key:minute' }))?.text).toBe('every minute: on')
  await ui.unmount()
})

test('F245 Q-1: with the webhook inbound there is no every-minute toggle to press', async ($, on) => {
  const [w2, clock2] = world(on, CFG_SET)
  w2.graph = G_DELEGATED
  await start($, clock2)
  const ui2 = await mount($)
  await ui2.press({ key: 'tab:priorities' }); await clock2.settle()
  expect(await ui2.find({ key: 'key:minute' })).toBeUndefined()
  await ui2.unmount()
})

test('F283: Messages command bar is pinned above long message list across 40/60/80/120 cols and buttons are tinted while rows are not', async ($, on) => {
  const [w, clock] = world(on, CFG_SET)
  w.files[BOX + '/team-inbox.jsonl'] = MANY
  await start($, clock)
  for (const bodyColumns of [40, 60, 80, 120]) {
    const ui = await $.ui.mount({
      plugin: 'ops-board',
      surface: 'terminal',
      component: 'Pane',
      requestId: 'ops-board',
      props: { ...PANE, bodyColumns },
    })
    await ui.press({ key: 'tab:messages' }); await clock.settle()
    const nodes = await ui.findAll({})
    const keysIdx = nodes.findIndex(n => n.key === 'keys')
    const firstRowIdx = nodes.findIndex(n => n.key === 'row:n59')
    expect(keysIdx).toBeGreaterThanOrEqual(0)
    expect(firstRowIdx).toBeGreaterThan(keysIdx)

    const pullBtn = await ui.find({ key: 'key:pull' })
    const row = await ui.find({ key: 'row:n59' })
    expect(pullBtn?.text).toBe('pull')
    expect(JSON.stringify(pullBtn)).toContain('"backgroundColor":"#7eb6e8"')
    expect(JSON.stringify(pullBtn)).toContain('"color":"#0b2036"')
    expect(JSON.stringify(row)).not.toContain('"backgroundColor":"#7eb6e8"')
    await ui.unmount()
  }
})
