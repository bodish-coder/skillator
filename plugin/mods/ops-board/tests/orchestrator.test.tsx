import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'

// F306b: the Orchestrator tab in the Claude Code pane. shift-cortana writes
// <common git dir>/skillator/shift-cortana/orchestrate.json each tick; the board reads it
// (validated, joined to the live peers) and drives the owner's pin through FIXED shift.mjs
// commands. It never writes, arms or clears orchestrate.json itself.

const ROOT = '/s'
const SHIFT_JS = ROOT + '/skills/shift-cortana/scripts/shift.mjs'
const COMMON = '/r/.git/skillator'
const ORCH = COMMON + '/shift-cortana/orchestrate.json'
const PEERS = COMMON + '/peers'
const NOW = new Date('2026-12-18T12:00:00.000Z').getTime()
const iso = (agoS: number) => new Date(NOW - agoS * 1000).toISOString()
const LISTEN_W = 90

const live = (code: string, agoS: number, host = 'claude') => JSON.stringify({
  v: 1, code, sid: code, host, owner: '@sher', branch: 'main', worktree: 'C:/w/r', ticket: null,
  files: [], state: 'live', last_seen: iso(agoS),
})
const seen = (code: string, host = 'claude', h7: number | null = 70, h5: number | null = 60) =>
  ({ cli: host, profile: 'C:/Users/me/.config/' + host, h7, h5, at: iso(5) })
const orchFile = (o: Record<string, unknown>) => JSON.stringify({ v: 1, pool: { tickets: ['F1'] }, assigned: {}, quota: {}, at: iso(1), ...o })

type World = { files: Record<string, string>; writes: string[]; runs: string[][]; toasts: string[] }
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, files: Record<string, string>): [World, MockClock] {
  const w: World = { files: { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n', '/usr/bin/node': 'ELF',
    [ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']: '#!/bin/sh\n', ...files }, writes: [], runs: [], toasts: [] }
  const at = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { SKILLATOR_ROOT: ROOT, HOME: '/h', PATH: '/usr/bin' })
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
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
  on('fs.list', ($, e) => {
    const d = at(e.path).replace(/\/+$/, '') + '/'
    const names = Object.keys(w.files).filter(p => p.startsWith(d) && !p.slice(d.length).includes('/')).map(p => p.slice(d.length))
    return names.length ? { value: names.map(name => ({ name, kind: 'file' as const, size: w.files[d + name]!.length, mtimeMs: 1000, isLink: false })) } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.write', ($, e) => { w.writes.push(at(e.path)); return { value: undefined } })
  on('process.run', ($, e) => {
    const a = e.argv
    if (a.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir') return { value: ran('/r/.git\n') }
    if (a[1] === SHIFT_JS) { w.runs.push([...a]); return { value: ran('orchestrate: lead @cc-b (pinned by @cc-a)\n') } }
    w.runs.push([...a])
    return { value: ran('', 1, 'not in this test') }
  })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('ui.scroll', () => ({}))
  return [w, clock]
}

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}
const PANE = { title: 'ops board', isFocused: true, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 60 }, view: {} }
const mount = ($: Engine, bodyColumns = PANE.bodyColumns) => $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board', props: { ...PANE, bodyColumns } })
const open = async (ui: Awaited<ReturnType<typeof mount>>) => { await ui.press({ key: 'tab:orchestrator' }) }

const PEER_FILES = (codes: [string, number][]) => Object.fromEntries(codes.map(([c, a]) => [PEERS + '/live/' + c + '.json', live(c, a)]))
const OWNERS = {
  '/r/.skillator/sessions/cc-a.owner': '@sher\nsession: cc-a\n',
  '/r/.skillator/sessions/cc-b.owner': '@sher\nsession: cc-b\n',
  '/r/.skillator/sessions/cc-c.owner': '@sher\nsession: cc-c\n',
}

test('pinned lead: the chip reads pinned, the pin row is the lead (no button), other rows offer switch', async ($, on) => {
  const [w, clock] = world(on, {
    [ORCH]: orchFile({ lead: 'cc-b', lead_by: '@sher', seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b'), 'cc-c': seen('cc-c') } }),
    ...PEER_FILES([['cc-a', 2], ['cc-b', 2], ['cc-c', 2]]), ...OWNERS,
  })
  await start($, clock)
  const ui = await mount($)
  await open(ui)
  await clock.settle()
  const head = (await ui.find({ key: 'orch:head' }))!.text
  expect(head).toContain('Orchestrator')
  expect(head).toContain('tickets: F1')
  expect(head).toContain('lead @cc-b pinned')
  // the lead row has no action button; the other two offer switch (a pin is set)
  expect(await ui.find({ key: 'orch:lead:cc-b' })).toBeUndefined()
  expect(await ui.find({ key: 'orch:switch:cc-a' })).toBeDefined()
  expect(await ui.find({ key: 'orch:switch:cc-c' })).toBeDefined()
  // header controls: off and clear pin
  expect(await ui.find({ key: 'orch:off' })).toBeDefined()
  expect(await ui.find({ key: 'orch:clear' })).toBeDefined()
  expect((await ui.find({ key: 'orch:row:cc-b' }))!.text).toContain('@cc-b')
  await ui.unmount()
  expect(w.writes.filter(p => p.includes('orchestrate.json'))).toEqual([])
})

test('auto lead: no pin -> chip auto, lowest live code leads; pressing a row runs exactly orchestrate lead @code and writes nothing', async ($, on) => {
  const [w, clock] = world(on, {
    [ORCH]: orchFile({ seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b') } }),
    ...PEER_FILES([['cc-a', 2], ['cc-b', 2]]), ...OWNERS,
  })
  await start($, clock)
  const ui = await mount($)
  await open(ui)
  await clock.settle()
  expect((await ui.find({ key: 'orch:head' }))!.text).toContain('lead @cc-a auto')
  expect(await ui.find({ key: 'orch:clear' })).toBeUndefined()   // no pin to clear
  expect((await ui.find({ key: 'orch:help' }))!.text).toContain('add / drop / reassign')   // F306c footer
  // no pin set -> a non-lead row pins (lead), not switch
  expect(await ui.find({ key: 'orch:lead:cc-b' })).toBeDefined()
  await ui.press({ key: 'orch:lead:cc-b' })
  await clock.settle()
  expect(w.runs.filter(a => a[1] === SHIFT_JS)).toEqual([['/usr/bin/node', SHIFT_JS, 'orchestrate', 'lead', '@cc-b']])
  expect(w.toasts.some(t => t.startsWith('orchestrate:'))).toBe(true)
  await ui.unmount()
  // the mod never writes orchestrate.json; the only process touching shift-cortana is the fixed call
  expect(w.writes.filter(p => p.includes('shift-cortana'))).toEqual([])
  expect(w.runs.filter(a => a.some(x => x.includes('shift-cortana')))).toEqual([['/usr/bin/node', SHIFT_JS, 'orchestrate', 'lead', '@cc-b']])
})

test('stale lead shows the fallback banner lead @pin -> @to (reason) and the auto chip', async ($, on) => {
  const [, clock] = world(on, {
    [ORCH]: orchFile({ lead: 'cc-b', lead_by: '@sher',
      fallback: { pin: 'cc-b', to: 'cc-c', reason: 'gone', at: iso(1) },
      seen: { 'cc-a': seen('cc-a'), 'cc-c': seen('cc-c') } }),
    ...PEER_FILES([['cc-a', 2], ['cc-c', 2]]), ...OWNERS,   // cc-b is gone
  })
  await start($, clock)
  const ui = await mount($)
  await open(ui)
  await clock.settle()
  expect((await ui.find({ key: 'orch:head' }))!.text).toContain('lead @cc-c auto')
  expect((await ui.find({ key: 'orch:fallback' }))!.text).toBe('lead @cc-b \u2192 @cc-c (gone)')
  expect((await ui.find({ key: 'orch:row:cc-c' }))!.text).toContain('@cc-c')
  // the pin is kept: a different row still offers switch, and clear pin is present
  expect(await ui.find({ key: 'orch:clear' })).toBeDefined()
  await ui.unmount()
})

test('an idle participant (last seen beyond the listen window) is drawn dim; a listening one is not', async ($, on) => {
  const [, clock] = world(on, {
    [ORCH]: orchFile({ seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b') } }),
    ...PEER_FILES([['cc-a', 3], ['cc-b', LISTEN_W + 60]]), ...OWNERS,
  })
  await start($, clock)
  const ui = await mount($, 160)
  await open(ui)
  await clock.settle()
  const idle = (await ui.find({ key: 'orch:row:cc-b' }))!
  expect(idle.text).toContain('idle - acts on next turn')
  const dimTexts = (await ui.findAll({ type: 'Text' })).filter(t => t.props.dimColor && /cc-b/.test(t.text ?? ''))
  expect(dimTexts.length).toBeGreaterThan(0)
  const listening = (await ui.find({ key: 'orch:row:cc-a' }))!
  expect(listening.text).toContain('listening')
  await ui.unmount()
})

test('no pool (orchestrator off) -> one line, no header keys, no row buttons', async ($, on) => {
  const [, clock] = world(on, { [ORCH]: JSON.stringify({ v: 1 }), ...PEER_FILES([['cc-a', 2]]), ...OWNERS })
  await start($, clock)
  const ui = await mount($)
  await open(ui)
  await clock.settle()
  expect(await ui.find({ key: 'orch:nopool' })).toBeDefined()     // the off message
  expect(await ui.find({ key: 'orch:off' })).toBeUndefined()      // no header keys row when off
  expect((await ui.findAll({ type: 'Button' })).filter(b => (b.key ?? '').startsWith('orch:'))).toEqual([])
  await ui.unmount()
})
