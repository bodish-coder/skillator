declare function setTimeout(callback: () => void, delay: number): unknown

import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'
import { healthLines } from '../hooks/lib/healthlines'

// F49: the Health tab (mocks m-health, m-health-hold). Usage from this session's own
// host reading (else its own watch-cortana files), each figure with its age, stale past
// 15 minutes; relay-morpheus's own hold decision on that reading; credit (none on this
// host) apart from spend; the machine facts, worded as the band colours them.

const GB = 1073741824
// Local times, so weekday and clock read the same in any time zone: Sun 18 Oct 2026 12:15.
const NOW = new Date(2026, 9, 18, 12, 15).getTime()
const FIVE_RESET = new Date(2026, 9, 18, 14, 20).toISOString()
const SEVEN_RESET = new Date(2026, 9, 22, 9, 0).toISOString()
const ROOT = '/s'
const RELAY = ROOT + '/skills/relay-morpheus/hooks/relay-morpheus'
const BOARD = '# Tickets\n\n## Open\n\n- [ ] F1 — one\n'
const kv = (disk: number, mem: number, extra: string[] = []) =>
  [`DRIVE=C:`, `DISK_FREE=${disk}`, `DISK_TOTAL=${1000 * GB}`, `MEM_FREE=${mem}`, ...extra, ''].join('\n')
const GREEN_KV = kv(18253611008, 3435973836, ['HOLD=-'])
const RELAY_LIST = 'RUN-0012  the ops board                                2/4 done  (stage 3 open)\n'

type Rate = { kind: string; percentUsed: number; resetsAt?: string }
type World = {
  files: Record<string, string>
  flags: { name: string; mtimeMs: number }[]
  machine: string
  decide: string
  rate: Rate[]
  cost: number | null
  runs: (readonly string[])[]
  relayList: string                          // B48: relay-morpheus list's reply
  toasts: string[]                           // B48 review: every toast said
  status?: () => Promise<ProcessRunResult>   // F176: ops --status --refresh
}
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })
const WATCH = '/h/.claude/handoff-watch'

function world(on: On, env: Record<string, string> = {}, sessionId: 'sid-1' | 'fail' = 'sid-1'): [World, MockClock] {
  const w: World = {
    files: { '/r/TICKETS.md': BOARD, [ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']: '#!/bin/sh\n' },
    flags: [], machine: GREEN_KV, decide: 'RELEASE 41\n', cost: null, runs: [], relayList: RELAY_LIST, toasts: [],
    rate: [{ kind: 'five_hour', percentUsed: 41, resetsAt: FIVE_RESET }, { kind: 'seven_day', percentUsed: 55, resetsAt: SEVEN_RESET }],
  }
  const at = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { SKILLATOR_ROOT: ROOT, HOME: '/h', ...env })
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('session.id', () => sessionId === 'fail' ? { deny: 'no session' } : { value: 'sid-1' })
  on('session.measure', ($, e) => ({ changed: e.changed }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: w.rate,
    ...(w.cost === null ? {} : { cost: { usd: w.cost } }) } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('fs.stat', ($, e) => {
    const f = w.files[at(e.path)]
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: w.files[at(e.path)] !== undefined }))
  on('fs.read', ($, e) => {
    const f = w.files[at(e.path)]
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.list', ($, e) => at(e.path) === WATCH
    ? { value: w.flags.map(f => ({ name: f.name, kind: 'file' as const, size: 3, mtimeMs: f.mtimeMs, isLink: false })) }
    : { deny: 'ENOENT ' + e.path })
  on('process.run', async ($, e) => {
    const a = e.argv
    if (a.join(' ') === 'git config user.email') return { value: ran('vidul@ikran.in\n') }
    w.runs.push(a)
    if (a.includes('--status') && w.status) return { value: await w.status() }
    if (a.includes('--machine')) return { value: ran(w.machine) }
    if (a.includes('decide')) return { value: ran(w.decide) }
    if (a.includes('list')) return { value: ran(w.relayList) }
    if (a.includes('hold')) return { value: ran('watchdog: held\n') }
    return { value: ran('', 1, 'not in this test') }
  })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  return [w, clock]
}

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}
const SURFACES = ['terminal', 'desktop'] as const
const PANE = { title: 'ops board', isFocused: true, bodyColumns: 70, placement: 'dock' as const,
  scroll: { offset: 0, bodyRows: 40 }, view: {} }
async function health($: Engine, surface: (typeof SURFACES)[number]) {
  const ui = await $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: PANE })
  await ui.press({ key: 'tab:health' })
  return ui
}
const bar = (pct: number) => '█'.repeat(Math.round(pct / 100 * 22)) + '░'.repeat(22 - Math.round(pct / 100 * 22))
// m-health's columns: a 9-wide label, a 26-wide figure, the word.
const row = (label: string, fig: string, word: string) => label.padEnd(9) + fig.padEnd(26) + word
const decides = (w: World) => w.runs.filter(a => a.includes('decide'))

for (const surface of SURFACES) {
  test(`${surface}: m-health - bars, resets, relay's decision, no credit source, machine ok`, async ($, on) => {
    const [w, clock] = world(on)
    await start($, clock)
    const ui = await health($, surface)
    const text = async (key: string) => (await ui.find({ key }))?.text
    expect(await text('h:usage')).toBe('USAGE')
    expect(await text('profile')).toBe('profile claude · 5h 41% · 7d 55% · resets today 14:20 · in 2h 05m')
    // the plugin versions under the profile line - moved here from the Dashboard (owner 2026-12-03)
    expect(await text('versions')).toMatch(/^plugins +skillator \S+ · ops-board \S+$/)
    expect(await ui.find({ key: 'update:scope' })).toBeDefined()
    expect(await text('update:run')).toBe('Update')
    expect(await text('u:five')).toBe(`5-hour  ${bar(41)}  41%`)
    expect(await text('r:five')).toBe('        resets today 14:20 · in 2h 05m')
    expect(await text('u:seven')).toBe(`7-day   ${bar(55)}  55%`)
    expect(await text('r:seven')).toBe('        resets Thu 22 Oct 09:00')
    expect(await text('relay')).toBe('relay: stages run (RELEASE 41) - 7-day 55% of 97% stop (42% to stop)')
    expect(await text('decide')).toBe('same decision relay-morpheus makes: chain decide --level "src=host 5h=41 7d=55 ctx=- max=-"')
    // relay-morpheus decided it, on this session's own line, never empty.
    expect(decides(w)).toEqual([['/bin/sh', RELAY + '.sh', 'chain', 'decide', '--level', 'src=host 5h=41 7d=55 ctx=- max=-']])
    expect(await text('h:credit')).toBe('CREDIT')
    expect(await text('credit')).toBe('not available · this host exposes no credit source')
    expect(await ui.find({ key: 'spend' })).toBeUndefined()
    expect(await ui.find({ key: 'cost' })).toBeUndefined()
    expect(await text('h:machine')).toBe('MACHINE')
    expect(await text('disk')).toBe(row('disk C:', '17 GB free of 1000 GB', 'ok'))
    expect(await text('mem')).toBe('memory   3.2 GB free               ok')
    expect(await text('locks')).toBe('locks    none stale                ok')
    await ui.unmount()
  })

  test(`${surface}: Health runs only the selected updater on Update`, async ($, on) => {
    const [, clock] = world(on)
    const commands: string[] = []
    for (const command of ['skillator:skillator-update', 'skillator:skillator-update-all']) {
      on('command.run', { command }, ($, e) => { commands.push(e.command); return { text: 'ok' } })
    }
    await start($, clock)
    const ui = await health($, surface)
    expect(await ui.find({ key: 'update:profile' })).toBeUndefined()
    await ui.press({ key: 'update:run' })
    expect(commands).toEqual(['skillator:skillator-update'])
    await ui.select({ key: 'update:scope', value: 'all' })
    expect(commands).toEqual(['skillator:skillator-update'])
    await ui.press({ key: 'update:run' })
    expect(commands).toEqual(['skillator:skillator-update', 'skillator:skillator-update-all'])
    await ui.unmount()
  })

  test(`${surface}: m-health-hold - relay says HOLD 82: the hold, what finishes, when it resumes`, async ($, on) => {
    const [w, clock] = world(on)
    w.rate = [{ kind: 'five_hour', percentUsed: 82, resetsAt: FIVE_RESET }, { kind: 'seven_day', percentUsed: 61 }]
    w.decide = 'HOLD 82\n'
    await start($, clock)
    const ui = await health($, surface)
    const text = async (key: string) => (await ui.find({ key }))?.text
    expect(await text('u:five')).toBe(`5-hour  ${bar(82)}  82%`)
    expect(await text('u:seven')).toBe(`7-day   ${bar(61)}  61%`)
    expect(await ui.find({ key: 'r:seven' })).toBeUndefined()
    expect(await text('hold')).toBe('▲ 5-hour hold reached (82%)')
    expect(await text('hold:run')).toBe('RUN-0012 finishes its stage in flight, then holds.')
    expect(await text('hold:when')).toBe('It resumes on its own after 14:20.')
    expect(await text('decide')).toBe('same decision relay-morpheus makes: chain decide --level "src=host 5h=82 7d=61 ctx=- max=-"')
    expect(await ui.find({ key: 'relay' })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: F310 Health tab shows this session id under USAGE`, async ($, on) => {
    const [, clock] = world(on)
    await start($, clock)
    const ui = await health($, surface)
    expect(await (await ui.find({ key: 'h:usage' }))?.text).toBe('USAGE')
    expect(await (await ui.find({ key: 'session' }))?.text).toBe('session sid-1')
    expect(await (await ui.find({ key: 'session:code' }))?.text).toBe('code    cc-icym')
    expect(await (await ui.find({ key: 'profile' }))?.text).toMatch(/^profile /)
    await ui.unmount()
  })

  test(`${surface}: F310 Health tab says session unknown when session.id fails`, async ($, on) => {
    const [, clock] = world(on, {}, 'fail')
    await start($, clock)
    const ui = await health($, surface)
    expect(await (await ui.find({ key: 'session' }))?.text).toBe('session unknown')
    await ui.unmount()
  })
}

test('F310: Health tab shows sid and SKILLATOR_SESSION tag when both differ', async ($, on) => {
  const [, clock] = world(on, { SKILLATOR_SESSION: '@cu-pend21' })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await (await ui.find({ key: 'session' }))?.text).toBe('session sid-1')
  expect(await (await ui.find({ key: 'session:code' }))?.text).toBe('code    cu-pend21')
  await ui.unmount()
})

test('HOLD 91 7d: the 7-day stop, waiting for its reset', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = [{ kind: 'five_hour', percentUsed: 41 }, { kind: 'seven_day', percentUsed: 91, resetsAt: SEVEN_RESET }]
  w.decide = 'HOLD 91 7d\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'hold' }))?.text).toBe('■ 7-day hold reached (91%)')
  expect((await ui.find({ key: 'hold:when' }))?.text).toBe('It waits for the 7-day reset (Thu 22 Oct 09:00), or your go past it.')
  await ui.unmount()
})

test('spend limit and this session spend are shown as spend, apart from credit', async ($, on) => {
  const [w, clock] = world(on)
  w.rate.push({ kind: 'spend_limit', percentUsed: 34 })
  w.cost = 1.234
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'credit' }))?.text).toBe('not available · this host exposes no credit source')
  expect((await ui.find({ key: 'spend' }))?.text).toBe('spend limit 34% used')
  expect((await ui.find({ key: 'cost' }))?.text).toBe('this session spent $1.23 (from /cost)')
  await ui.unmount()
})

test('no host reading: this session\'s weekly flag file, 3h old, shows its age and stale; the decision drops it', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = []
  w.decide = 'UNOBSERVABLE\n'
  w.flags = [{ name: 'sid-1.weekly', mtimeMs: NOW - 3 * 3600_000 }]
  w.files[WATCH + '/sid-1.weekly'] = '55\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'u:five' }))?.text).toBe('5-hour  not available')
  expect((await ui.find({ key: 'u:seven' }))?.text).toBe(`7-day   ${bar(55)}  55% (3h old, stale) · watch-cortana`)
  expect((await ui.find({ key: 'relay' }))?.text).toBe('relay: no usage reading (UNOBSERVABLE)')
  // A stale figure never decides a hold; the line is still never empty.
  expect(decides(w).at(-1)?.at(-1)).toBe('src=none 5h=- 7d=- ctx=- max=-')
  await ui.unmount()
})

test('a flag file named for another session is ignored: not available', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = []
  w.flags = [{ name: 'sid-2.weekly', mtimeMs: NOW - 60_000 }, { name: 'sid-2', mtimeMs: NOW - 60_000 }]
  w.files[WATCH + '/sid-2.weekly'] = '55\n'
  w.files[WATCH + '/sid-2'] = '40\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'u:five' }))?.text).toBe('5-hour  not available')
  expect((await ui.find({ key: 'u:seven' }))?.text).toBe('7-day   not available')
  await ui.unmount()
})

// A140: 16 minutes on the mock clock run every wait due on the way - ~720 timer
// callbacks (2 s board poll x480, 5 s agents x192, 30 s runs x32, 60 s slow x16),
// measured at 300-640 ms per simulated minute: 6-8 s of real work, past the 5 s default.
test('a host figure past 15 minutes shows its age and stale, and is re-decided without it', { timeoutMs: 30_000 }, async ($, on) => {
  const [w, clock] = world(on)
  await start($, clock)
  w.rate = []                                   // no new reading: the last one ages
  await clock.advance(16 * 60_000)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'u:seven' }))?.text).toBe(`7-day   ${bar(55)}  55% (16m old, stale)`)
  expect(decides(w).at(-1)?.at(-1)).toBe('src=none 5h=- 7d=- ctx=- max=-')
  // decided again only when the line changed, not on every poll
  const n = decides(w).length
  await clock.advance(60_000)
  expect(decides(w)).toHaveLength(n)
  await ui.unmount()
})

test('Windows: the decision runs through the ps1 with -Text', async ($, on) => {
  const [w, clock] = world(on, { OS: 'Windows_NT' })
  await start($, clock)
  expect(decides(w)[0]).toEqual(['C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY + '.ps1',
    '-Mode', 'chain', '-Action', 'decide', '-Text', 'src=host 5h=41 7d=55 ctx=- max=-'])
})

test('machine below a threshold: the words agree with the colour', async ($, on) => {
  const [w, clock] = world(on)
  w.machine = kv(Math.round(0.97 * GB), Math.round(1.99 * GB), ['LOCK=.skillator/run.md.lock|34|pid 1', 'HOLD=-'])
  await start($, clock)
  const ui = await health($, 'terminal')
  const disk = await ui.find({ key: 'disk' })
  expect(disk?.text).toBe(row('disk C:', '0.9 GB free of 1000 GB', 'below 1 GB'))
  expect(JSON.stringify(disk)).toContain('"color":"error"')
  expect((await ui.find({ key: 'mem' }))?.text).toBe('memory   1.9 GB free               low')
  expect((await ui.find({ key: 'locks' }))?.text).toBe('locks    1 stale, not deleted      stale')
  await ui.unmount()
})

test('F82: a stale board is amber, board-fresh\'s refusal red with its reason; none when not behind', async ($, on) => {
  const [w, clock] = world(on)
  w.machine = kv(18253611008, 3435973836, ['HOLD=-', 'BOARD=refused|3|origin/main|3 behind origin/main, 1 local commit(s) not on it'])
  await start($, clock)
  const ui = await health($, 'terminal')
  const b = await ui.find({ key: 'board' })
  expect(b?.text).toBe('board    stale: 3 behind origin/main')
  expect(JSON.stringify(b)).toContain('"color":"warning"')
  const why = await ui.find({ key: 'board:why' })
  expect(why?.text).toBe('         refused: 3 behind origin/main, 1 local commit(s) not on it')
  expect(JSON.stringify(why)).toContain('"color":"error"')
  await ui.unmount()
})
test('F82: not behind (no BOARD key): no board line', async ($, on) => {
  const [, clock] = world(on)
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await ui.find({ key: 'board' })).toBeFalsy()
  await ui.unmount()
})

test('no machine facts yet, no usage at all: said, never a figure', async ($, on) => {
  const [w, clock] = world(on)
  w.machine = ''
  w.rate = []
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'machine' }))?.text).toBe('machine facts not read yet')
  expect((await ui.find({ key: 'u:five' }))?.text).toBe('5-hour  not available')
  await ui.unmount()
})

// Review round 2, R6: an empty hold file (HOLD=? -) is held, its reason unknown.
test('a hold with no reason: held (reason unknown)', async ($, on) => {
  const [w, clock] = world(on)
  w.machine = kv(18253611008, 3435973836, ['HOLD=? -'])
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'held' }))?.text).toBe('held     held (reason unknown) - /ops resume to release')
  await ui.unmount()
})

test('F172: 7-day at 94% is amber not green, 5h low is plain, relay names the 7-day stop distance', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = [{ kind: 'five_hour', percentUsed: 14, resetsAt: FIVE_RESET }, { kind: 'seven_day', percentUsed: 94, resetsAt: SEVEN_RESET }]
  w.decide = 'RELEASE 14\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  const seven = await ui.find({ key: 'u:seven' })
  expect(seven?.text).toBe(`7-day   ${bar(94)}  94%`)
  expect(JSON.stringify(seven)).toContain('"color":"warning"')
  expect(JSON.stringify(seven)).not.toContain('"color":"success"')
  const five = await ui.find({ key: 'u:five' })
  expect(JSON.stringify(five)).not.toContain('"color":"success"')
  expect(JSON.stringify(five)).not.toContain('"color":"warning"')
  expect((await ui.find({ key: 'relay' }))?.text).toBe('relay: stages run (RELEASE 14) - 7-day 94% of 97% stop (3% to stop)')
  expect((await ui.find({ key: 'profile' }))?.text).toBe('profile claude · 5h 14% · 7d 94% · resets today 14:20 · in 2h 05m')
  const locks = await ui.find({ key: 'locks' })
  expect(locks?.text).toBe('locks    none stale                ok')
  expect(JSON.stringify(locks)).not.toContain('"color":"success"')
  await ui.unmount()
})

test('F172: at or past the relay thresholds the bars are red (5h 85, 7d 97)', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = [{ kind: 'five_hour', percentUsed: 85, resetsAt: FIVE_RESET }, { kind: 'seven_day', percentUsed: 97, resetsAt: SEVEN_RESET }]
  w.decide = 'HOLD 97 7d\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(JSON.stringify(await ui.find({ key: 'u:five' }))).toContain('"color":"error"')
  expect(JSON.stringify(await ui.find({ key: 'u:seven' }))).toContain('"color":"error"')
  await ui.unmount()
})

test('F172: an unreadable profile shows its reason, never a guessed figure', async ($, on) => {
  const [w, clock] = world(on)
  w.rate = []
  w.decide = 'UNOBSERVABLE\n'
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'profile' }))?.text).toBe('profile claude · no usage reading')
  await ui.unmount()
})

test('Health tab exposes refresh, resume, resume-cli and force buttons with hotkeys', async ($, on) => {
  const [, clock] = world(on)
  on('prompt.submit', ($, e) => ({ text: e.text }))
  await start($, clock)
  const ui = await health($, 'terminal')

  const btnRefresh = await ui.find({ key: 'key:health-refresh' })
  expect(btnRefresh).toBeTruthy()
  expect(btnRefresh?.props.hotkey).toBe('r')

  const btnResume = await ui.find({ key: 'key:resume' })
  expect(btnResume).toBeTruthy()
  expect(btnResume?.props.hotkey).toBe('u')

  const btnCli = await ui.find({ key: 'key:resume-cli' })
  expect(btnCli).toBeTruthy()
  expect(btnCli?.props.hotkey).toBe('c')

  const btnForce = await ui.find({ key: 'key:force' })
  expect(btnForce).toBeTruthy()
  expect(btnForce?.props.hotkey).toBe('f')

  // F172 (1): the actions show once - one row of buttons, each hotkey once, and the
  // old ACTIONS heading and its '[r refresh]  [u resume] ..' text line are gone
  const rows = (await ui.findAll({ type: 'Box' })).filter(b => b.key === 'keys')
  expect(rows.length).toBe(1)
  const hotkeys = (await ui.findAll({ type: 'Button' })).map(b => b.props.hotkey).filter(k => typeof k === 'string' && ['r', 'u', 'c', 'f'].includes(k))
  expect(hotkeys.sort()).toEqual(['c', 'f', 'r', 'u'])
  expect(await ui.find({ key: 'actions' })).toBeFalsy()
  expect(await ui.find({ key: 'h:actions' })).toBeFalsy()
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).not.toContain('[r refresh]')
  expect(drawn).not.toContain('[f force resume]')
  expect(drawn).not.toContain('ACTIONS')

  await ui.press({ key: 'key:health-refresh' })
  await ui.press({ key: 'key:resume-cli' })
  await ui.unmount()
})

// B48: resume-cli with an open run submits its plain 'continue RUN-n' prompt; with none,
// the slash fallback runs through command.run - the host refuses a slash prompt.
test('B48: resume-cli with an open run submits continue RUN-n as a prompt', async ($, on) => {
  const [, clock] = world(on)
  const submits: string[] = [], commands: string[] = []
  on('prompt.submit', ($, e) => { submits.push(e.text); return { text: e.text } })
  on('command.run', { command: 'skillator:relay-morpheus' }, ($, e) => { commands.push(`/${e.command} ${e.args}`); return { text: 'ok' } })
  await start($, clock)
  const ui = await health($, 'terminal')
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  expect(submits.length).toBe(1)
  expect(submits[0]).toContain('continue RUN-0012')
  expect(commands).toEqual([])
  await ui.unmount()
})

test('A282: a dropped resume prompt is not said sent', async ($, on) => {
  const [w, clock] = world(on)
  on('prompt.submit', () => ({ drop: 'removed from the queue' }))
  await start($, clock)
  const ui = await health($, 'terminal')
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  await new Promise<void>(r => setTimeout(r, 0))
  expect(w.toasts.at(-1)).toStartWith('■ Resume not sent: continue RUN-0012')
  expect(w.toasts.at(-1)).toEndWith('- removed from the queue')
  expect(w.toasts.some(t => t.startsWith('✓ Resume sent'))).toBe(false)
  await ui.unmount()
})

test('B48: resume-cli with no open run runs /skillator:relay-morpheus resume through command.run', async ($, on) => {
  const [w, clock] = world(on)
  w.relayList = ''
  const submits: string[] = [], commands: string[] = []
  on('prompt.submit', ($, e) => { submits.push(e.text); return { text: e.text } })
  on('command.run', { command: 'skillator:relay-morpheus' }, ($, e) => { commands.push(`/${e.command} ${e.args}`); return { text: 'ok' } })
  await start($, clock)
  const ui = await health($, 'terminal')
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  expect(commands).toEqual(['/skillator:relay-morpheus resume'])
  expect(submits).toEqual([])
  await new Promise<void>(r => setTimeout(r, 0))   // the sent toast follows the host's acceptance
  expect(w.toasts.some(t => t.startsWith('✓ Resume sent to CLI: /skillator:relay-morpheus resume'))).toBe(true)
  await ui.unmount()
})

test('B48 review: a refused relay-morpheus resume is toasted as a failure, never as sent', async ($, on) => {
  const [w, clock] = world(on)
  w.relayList = ''
  const { toasts } = w
  on('command.run', { command: 'skillator:relay-morpheus' }, () => { throw new Error('host refused') })
  await start($, clock)
  const ui = await health($, 'terminal')
  await ui.press({ key: 'key:resume-cli' })
  await clock.settle()
  await new Promise<void>(r => setTimeout(r, 0))   // flush the fire-and-forget command's rejection
  expect(toasts.some(t => t.startsWith('✓ Resume sent'))).toBe(false)
  expect(toasts.at(-1)).toContain('■ Resume not sent: /skillator:relay-morpheus resume')
  await ui.unmount()
})


// F176 owner ruling 2026-11-17: the Health tab shows every profile with its model rows,
// the standalone app's table (`ops --status --refresh`); p is the forced read, one at a time.
const TABLE = 'profile        5h used  7d used\nclaude-bodish  23%      5%       via one turn\n  Opus         -        40%\ncodex          -        30%\n'
test('F176: p on Health reads every profile once and draws the per-model table', async ($, on) => {
  const [w, clock] = world(on)
  let release: () => void = () => {}
  const gate = new Promise<void>(r => { release = r })
  w.status = async () => { await gate; return ran(TABLE) }
  await start($, clock)
  const ui = await health($, 'terminal')
  const text = async (key: string) => (await ui.find({ key }))?.text
  expect((await ui.find({ key: 'key:health-profiles' }))?.props.hotkey).toBe('p')
  expect(await text('h:profiles')).toBe('PROFILES')
  expect(await text('profiles')).toBe('p reads every profile (a blank one once)')
  const first = ui.press({ key: 'key:health-profiles' })
  await clock.settle()
  expect(await text('profiles')).toBe('reading every profile...')
  await ui.press({ key: 'key:health-profiles' })            // in flight: no second read
  release()
  await first
  await clock.settle()
  const reads = w.runs.filter(a => a.includes('--status'))
  expect(reads.length).toBe(1)
  expect(reads[0]!.slice(-2)).toEqual(['--status', '--refresh'])
  expect(await text('prof:0')).toBe('profile        5h used  7d used')
  expect(await text('prof:1')).toBe('claude-bodish  23%      5%       via one turn')
  expect(await text('prof:2')).toBe('  Opus         -        40%')
  expect(await text('prof:3')).toBe('codex          -        30%')
  expect(await ui.find({ key: 'profiles' })).toBeUndefined()
  await ui.unmount()
})

// F225: per-model 7-day rows from the hosting profile's quota-cache.json - the default profile (~/.claude,
// no CLAUDE_CONFIG_DIR), only this CLI's cache, figures 0..100 rounded, one row a name, aged by the cache's `at`
test('F225: Fable then other model 7-day rows from ~/.claude/quota-cache.json, after the 7-day bar', async ($, on) => {
  const [w, clock] = world(on)
  w.files['/h/.claude/quota-cache.json'] = JSON.stringify({ src: 'claude-code', at: Math.floor((NOW - 5 * 60000) / 1000), '5h': 41, '7d': 55,
    models: [{ name: 'Opus', '7d': 40 }, { name: 'Sonnet', '7d': 250 }, { name: 'Fable', '7d': 12.34 }, { name: 'Opus', '7d': 41 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'u:model:Fable' }))?.text).toBe(`Fable   ${bar(12.3)}  12.3% (5m old) · watch-cortana`)
  expect((await ui.find({ key: 'u:model:Opus' }))?.text).toBe(`Opus    ${bar(41)}  41% (5m old) · watch-cortana`)
  expect(await ui.find({ key: 'u:model:Sonnet' })).toBeUndefined()   // 250 is not a percentage
  const keys = (await ui.findAll({ type: 'Box' })).map(b => b.key).filter(k => /^u:(seven|model:)/.test(String(k)))
  expect(keys).toEqual(['u:seven', 'u:model:Fable', 'u:model:Opus'])
  await ui.unmount()
})

test('F225: a cache another CLI wrote shows no model rows', async ($, on) => {
  const [w, clock] = world(on)
  w.files['/h/.claude/quota-cache.json'] = JSON.stringify({ src: 'agy', at: Math.floor(NOW / 1000), models: [{ name: 'Gemini', '7d': 10 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect((await ui.findAll({ type: 'Box' })).some(b => String(b.key).startsWith('u:model:'))).toBe(false)
  await ui.unmount()
})

test('F225 review: no `at` in the cache - its mtime ages it; past the 7-day window the rows go; a BOM still parses', async ($, on) => {
  const [w, clock] = world(on)
  // the harness stats every file at mtime 1000 (1970): far past the window, so no model row
  w.files['/h/.claude/quota-cache.json'] = '﻿' + JSON.stringify({ src: 'claude-code', '5h': 41, '7d': 55, models: [{ name: 'Fable', '7d': 30 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await ui.find({ key: 'u:model:Fable' })).toBeUndefined()
  await ui.unmount()
  // the same BOM'd cache with a fresh `at` shows its row
  w.files['/h/.claude/quota-cache.json'] = '﻿' + JSON.stringify({ src: 'claude-code', at: Math.floor(NOW / 1000), models: [{ name: 'Fable', '7d': 30 }] })
  const again = await health($, 'terminal')
  expect((await again.find({ key: 'u:model:Fable' }))?.text).toBe(`Fable   ${bar(30)}  30% (0m old) · watch-cortana`)
  await again.unmount()
})

// F225 review 3: the profile is the one the USAGE profile line names (status.ts ownProfile, env-only) -
// CODEX_HOME alone is a Codex host, so its cache, never ~/.claude's; a dir names its CLI by its basename
test('F225 review: CODEX_HOME alone reads the Codex cache, not ~/.claude', async ($, on) => {
  const [w, clock] = world(on, { CODEX_HOME: '/h/.codex' })
  w.files['/h/.claude/quota-cache.json'] = JSON.stringify({ src: 'claude-code', at: Math.floor(NOW / 1000), models: [{ name: 'Fable', '7d': 5 }] })
  w.files['/h/.codex/quota-cache.json'] = JSON.stringify({ src: 'codex', at: Math.floor(NOW / 1000), models: [{ name: 'gpt-5', '7d': 7 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await ui.find({ key: 'u:model:gpt-5' })).toBeDefined()
  expect(await ui.find({ key: 'u:model:Fable' })).toBeUndefined()
  await ui.unmount()
})

test('F225 review: SKILLATOR_PROFILE_DIR=~/.codex-work is Codex by its name; ANTIGRAVITY_APP_DATA_DIR is agy', async ($, on) => {
  const [w, clock] = world(on, { SKILLATOR_PROFILE_DIR: '/h/.codex-work' })
  w.files['/h/.codex-work/quota-cache.json'] = JSON.stringify({ src: 'codex', at: Math.floor(NOW / 1000), models: [{ name: 'gpt-5', '7d': 9 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await ui.find({ key: 'u:model:gpt-5' })).toBeDefined()
  await ui.unmount()
})

test('F225 review: an agy host named only by ANTIGRAVITY_APP_DATA_DIR reads its cache', async ($, on) => {
  const [w, clock] = world(on, { ANTIGRAVITY_APP_DATA_DIR: '/h/agy-data' })
  w.files['/h/agy-data/quota-cache.json'] = JSON.stringify({ src: 'agy', at: Math.floor(NOW / 1000), models: [{ name: 'Gemini', '7d': 11 }] })
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await ui.find({ key: 'u:model:Gemini' })).toBeDefined()
  await ui.unmount()
})

// F312: this session's model and strength - read from the engine, changed through /model and /effort
const STEP = { turnId: 't-1', index: 0, model: 'claude-fable-5-2', messageCount: 1 }
function session(on: On) {
  const s = { model: 'claude-fable-5-2' as string | null, seen: [] as unknown[] }
  on('session.model', () => s.model ? { value: s.model } : { deny: 'no model' })
  on('turn.step', async function* ($, e) {
    s.seen.push(e)
    yield { kind: 'text' as const, index: 0, text: 'hi' }
    return { turnId: e.turnId, index: e.index, answer: 'hi', toolUses: [], stopReason: 'end_turn' as const, usage: null }
  })
  return s
}
async function step($: Engine, clock: MockClock, over: Record<string, unknown> = {}) {
  let text = ''
  const it = $.turn.step({ ...STEP, ...over } as Parameters<Engine['turn']['step']>[0])
  for await (const c of it) if (c.kind === 'text') text += c.text
  await clock.settle()
  return text
}
type Ui = Awaited<ReturnType<typeof health>>
const raw = async (ui: Ui, key: string) => String((await ui.find({ key }))?.props.value)   // with its draw count: the terminal draws only a new one
const value = async (ui: Ui, key: string) => (await raw(ui, key)).replace(/#\d+$/, '')
// what a dropdown says: its shown option's label
const shown = async (ui: Ui, key: string) => { const p = (await ui.find({ key }))?.props; return (p?.options as { value: string; label: string }[]).find(o => o.value === p?.value)?.label }
const values = async (ui: Ui, key: string) => ((await ui.find({ key }))?.props.options as { value: string }[]).map(o => o.value)

test('F312: a main-loop step sets the strength, a subagent step does not; the step passes untouched', async ($, on) => {
  const [, clock] = world(on)
  const s = session(on)
  await start($, clock)
  const ui = await health($, 'terminal')
  expect(await value(ui, 'set:model')).toBe('claude-fable-5-2')
  expect(await values(ui, 'set:model')).toEqual(['claude-fable-5-2', 'default', 'fable', 'opus', 'sonnet', 'haiku'])
  expect((await ui.find({ key: 'set:effort' }))?.props.options).toContainEqual({ value: '', label: 'not known yet' })
  expect(await value(ui, 'set:effort')).toBe('')
  expect(await step($, clock, { effort: 'low', agentId: 'a-1' })).toBe('hi')
  expect(await value(ui, 'set:effort')).toBe('')
  expect(await step($, clock, { effort: 'medium' })).toBe('hi')
  expect(s.seen.at(-1)).toMatchObject({ ...STEP, effort: 'medium' })
  expect(await value(ui, 'set:effort')).toBe('medium')
  expect((await ui.find({ key: 'set:effort' }))?.props.options).toEqual([{ value: 'low', label: 'low' }, { value: 'medium', label: 'med' },
    { value: 'high', label: 'high' }, { value: 'xhigh', label: 'xhigh' }, { value: 'max', label: 'max' }])
  // another model: its level may differ - not known until its next step
  s.model = 'claude-opus-4-6'
  await clock.advance(2000)
  expect(await value(ui, 'set:model')).toBe('claude-opus-4-6')
  expect(await value(ui, 'set:effort')).toBe('')
  expect(await values(ui, 'set:effort')).not.toContain('xhigh')   // the docs' table: Opus 4.6 takes no xhigh
  // a step on a model that takes no effort carries none
  await step($, clock, { effort: 7 })
  expect(await value(ui, 'set:effort')).toBe('7')
  await step($, clock)
  expect(await value(ui, 'set:effort')).toBe('')
  await ui.unmount()
})

// As Claude Code 2.1.358 answers: the call resolves with nothing, its words are the transcript rows after it.
test('F312: the answer is read from the transcript row; a refused pick says so and is not left on screen', async ($, on) => {
  const [w, clock] = world(on)
  session(on)
  const row = async (text: string) => {
    await $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'command', origin: { kind: 'plugin', name: 'ops-board' }, uuid: 'u' } as never)
    await clock.settle()
    await clock.settle()
  }
  const answered = async (command: string, args: string, said: string) => {
    await row(`<command-name>/${command}</command-name>\n<command-message>${command}</command-message>\n<command-args>${args}</command-args>`)
    await row(`<local-command-stdout>${said}</local-command-stdout>`)
  }
  for (const command of ['model', 'effort']) on('command.run', { command }, () => ({}) as never)
  await start($, clock)
  await step($, clock, { effort: 'high' })
  const ui = await health($, 'terminal')
  const before = await raw(ui, 'set:effort')

  await ui.select({ key: 'set:effort', value: 'low' })
  await clock.settle()
  expect(await shown(ui, 'set:effort')).toBe('high, low queued')   // another value drawn: the terminal drops the pick it kept
  const queued = await raw(ui, 'set:effort')
  await ui.select({ key: 'set:effort', value: 'low' })   // the queued one again: sent once, drawn anew
  await clock.settle()
  expect(await shown(ui, 'set:effort')).toBe('high, low queued')
  expect(await raw(ui, 'set:effort')).not.toBe(queued)
  await answered('effort', 'low', 'CLAUDE_CODE_EFFORT_LEVEL=high overrides this session — clear it and low takes over')
  expect(w.toasts.at(-1)).toMatch(/^CLAUDE_CODE_EFFORT_LEVEL=high overrides/)
  expect(await value(ui, 'set:effort')).toBe('high')
  expect(await raw(ui, 'set:effort')).not.toBe(before)   // new even if the queued draw never reached the screen

  await ui.select({ key: 'set:effort', value: 'low' })
  await clock.settle()
  await answered('effort', 'low', 'Set effort level to low (saved as your default for new sessions): Quick')
  expect(w.toasts.at(-1)).toMatch(/^Set effort level to low \(saved as your default/)
  expect(await value(ui, 'set:effort')).toBe('low')

  await ui.select({ key: 'set:model', value: 'opus' })
  await clock.settle()
  await answered('model', 'opus', 'Network error. Please check your internet connection · model not changed')
  expect(w.toasts.at(-1)).toMatch(/model not changed$/)
  expect(await value(ui, 'set:model')).toBe('claude-fable-5-2')

  // typed by the person: heard too, no toast; another command's output is not
  const n = w.toasts.length
  await answered('effort', 'max', 'Set effort level to max (this session only): Maximum')
  expect(await value(ui, 'set:effort')).toBe('max')
  await answered('echo', '', 'Set effort level to low')
  expect(await value(ui, 'set:effort')).toBe('max')
  expect(w.toasts).toHaveLength(n)

  // the same value queued twice around another: each pick hears its own row
  const said = async (args: string) => {
    for (const text of [`<command-name>/effort</command-name>\n<command-args>${args}</command-args>`, `<local-command-stdout>Set effort level to ${args}</local-command-stdout>`])
      await $.session.append({ message: { type: 'user', role: 'user', content: [{ type: 'text', text }] }, door: 'command', origin: { kind: 'plugin', name: 'ops-board' }, uuid: 'u' } as never)
  }
  for (const to of ['low', 'high', 'low']) { await ui.select({ key: 'set:effort', value: to }); await clock.settle() }
  for (const to of ['low', 'high', 'low']) await said(to)
  await clock.settle()
  await clock.settle()
  await clock.advance(6000)
  expect(w.toasts.filter(t => t.includes('in the transcript'))).toEqual([])
  expect(await value(ui, 'set:effort')).toBe('low')
  await answered('effort', 'max', 'Set effort level to max (this session only): Maximum')

  // a second pick while the first waits: another value again, or the terminal would show it as in force
  const firstDraw = await (async () => { await ui.select({ key: 'set:effort', value: 'low' }); await clock.settle(); return value(ui, 'set:effort') })()
  await ui.select({ key: 'set:effort', value: 'high' })
  await clock.settle()
  expect(await shown(ui, 'set:effort')).toBe('max, high queued')
  expect(await value(ui, 'set:effort')).not.toBe(firstDraw)
  for (const to of ['low', 'high']) await said(to)
  await clock.settle()
  await clock.settle()
  expect(await value(ui, 'set:effort')).toBe('high')
  // typed /effort auto: the level is not known until a step names it
  await answered('effort', 'auto', 'Effort level set to auto')
  expect(await value(ui, 'set:effort')).toBe('')
  await answered('effort', 'max', 'Set effort level to max (this session only): Maximum')

  // no row comes: said plainly, never as done
  await ui.select({ key: 'set:effort', value: 'low' })
  await clock.advance(6000)
  await clock.settle()
  expect(w.toasts.at(-1)).toBe('/effort low was sent - its answer is in the transcript')
  expect(await value(ui, 'set:effort')).toBe('max')
  await ui.unmount()
})

test('F312: a waiting pick left in the state by a reload is not shown', async ($, on) => {
  const [, clock] = world(on)
  session(on)
  on('state.get', async ($, e, next) => (e.plugin === 'ops-board' && e.key === 'settingWait' ? { value: { value: { model: { to: null, draws: 0 }, effort: { to: 'low', draws: 1 } }, version: 1 } } as never : next(e)))
  await start($, clock)
  await step($, clock, { effort: 'high' })
  const ui = await health($, 'terminal')
  expect(await value(ui, 'set:effort')).toBe('high')
  await ui.unmount()
})

test('F312: a pick runs /model or /effort; only an accepted one moves what is shown', async ($, on) => {
  const [w, clock] = world(on)
  const s = session(on)
  const ran: string[] = []
  let answer: () => Promise<{ text?: string } | { deny: string }> = async () => ({ text: '' })
  for (const command of ['model', 'effort']) on('command.run', { command }, ($, e) => { ran.push(`/${e.command} ${e.args}`); return answer() as never })
  await start($, clock)
  await step($, clock, { effort: 'high' })
  const ui = await health($, 'terminal')
  expect((await ui.find({ key: 'set:note' }))?.text).toMatch(/default for new sessions/)

  // queued until the session is idle: the pick does not wait on it, and nothing is shown as changed yet
  let release = () => {}
  const idle = new Promise<void>(r => { release = r })
  answer = async () => { await idle; return { text: 'Set effort level to low (saved as your default for new sessions): Quick' } }
  await ui.select({ key: 'set:effort', value: 'low' })
  await clock.settle()
  expect(ran).toEqual(['/effort low'])
  expect(w.toasts.at(-1)).toBe('/effort low queued - it runs when the session is idle')
  expect(await shown(ui, 'set:effort')).toBe('high, low queued')
  release()
  await clock.settle()
  await clock.settle()
  expect(w.toasts.at(-1)).toMatch(/^Set effort level to low/)
  expect(await value(ui, 'set:effort')).toBe('low')

  // refused in words, then by rejection: the engine's own text, the shown value stays
  answer = async () => ({ text: "Effort isn't used on this model" })
  await ui.select({ key: 'set:effort', value: 'max' })
  await clock.settle()
  await clock.settle()
  expect(w.toasts.at(-1)).toBe("Effort isn't used on this model")
  expect(await value(ui, 'set:effort')).toBe('low')
  answer = async () => { throw new Error('stopped') }
  await ui.select({ key: 'set:model', value: 'opus' })
  await clock.settle()
  await clock.settle()
  expect(w.toasts.at(-1)).toMatch(/^■ \/model opus not run: /)
  expect(await value(ui, 'set:model')).toBe('claude-fable-5-2')

  // accepted: the model is re-read from the engine, the strength waits for its next step
  answer = async () => { s.model = 'claude-opus-5-6'; return { text: 'Set model to Opus 5.6' } }
  await ui.select({ key: 'set:model', value: 'opus' })
  await clock.settle()
  await clock.settle()
  expect(await value(ui, 'set:model')).toBe('claude-opus-5-6')
  expect(await value(ui, 'set:effort')).toBe('')
  // a queued pick can be taken back: the pick of the shown value queues too, the same pick twice does not
  await step($, clock, { effort: 'high' })
  let go = () => {}
  const later = new Promise<void>(r => { go = r })
  answer = async () => { const to = ran.at(-1)!.split(' ')[1]; await later; return { text: `Set effort level to ${to}` } }
  const from = ran.length
  await ui.select({ key: 'set:effort', value: 'low' })
  await ui.select({ key: 'set:effort', value: 'low' })
  await ui.select({ key: 'set:effort', value: 'high' })
  await clock.settle()
  expect(ran.slice(from)).toEqual(['/effort low', '/effort high'])
  go()
  await clock.settle()
  await clock.settle()
  expect(await value(ui, 'set:effort')).toBe('high')

  // the value already shown runs nothing
  const n = ran.length
  await ui.select({ key: 'set:model', value: 'claude-opus-5-6' })
  await ui.select({ key: 'set:effort', value: 'high' })
  expect(ran).toHaveLength(n)
  await ui.unmount()
})

test('F312: without a Select surface Health shows model and strength as lines', () => {
  const v = { usage: null, machine: null, relay: null, now: NOW }
  const text = (over: object, key: string) => healthLines({ ...v, ...over }).find(l => l.key === key)?.segs.map(x => x.text).join('')
  expect(text({ model: 'claude-fable-5-2', effort: 'medium' }, 'set:model')).toBe('model     Fable 5.2')
  expect(text({ model: 'claude-fable-5-2', effort: 'medium' }, 'set:effort')).toBe('strength  med')
  expect(text({ model: null, effort: null }, 'set:model')).toBe('model     not known yet')
  expect(text({ model: 'claude-fable-5-2', effort: null }, 'set:effort')).toBe('strength  not known yet')
  expect(text({}, 'set:model')).toBeUndefined()   // the standalone app has no session
})
