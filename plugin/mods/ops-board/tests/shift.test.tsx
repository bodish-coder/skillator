import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock } from 'claude-code/testing'
import { parseShift, readShift, shiftText } from '../hooks/lib/shift'

// F279 T12 (DESIGN 12b): the board shows shift-cortana's arm (toast + band line) and disarms it
// with one press through the fixed `shift-off` call. It never writes, deletes or arms `on` itself.

const ROOT = '/s'
const ON = '/r/.git/skillator/shift-cortana/on'
const NOW = new Date(2026, 11, 14, 12, 0).getTime()
const DAY = 864e5
const SHIFT_JS = ROOT + '/skills/shift-cortana/scripts/shift.mjs'
const arm = (by: string, at: number) => JSON.stringify({ v: 1, by, at: new Date(at).toISOString(), expires: new Date(at + 7 * DAY).toISOString() }) + '\n'

type World = { files: Record<string, string>; mtimes: Record<string, number>; writes: string[]; runs: string[][]; toasts: string[]; offExit: number }
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, files: Record<string, string> = {}, mtimes: Record<string, number> = {}): [World, MockClock] {
  const w: World = { files: { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one\n', '/usr/bin/node': 'ELF',
    [ROOT + '/skills/tickets-zordon/scripts/ticket-meta.sh']: '#!/bin/sh\n', ...files }, mtimes, writes: [], runs: [], toasts: [], offExit: 0 }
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
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: w.mtimes[at(e.path)] ?? 1000, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: w.files[at(e.path)] !== undefined }))
  on('fs.read', ($, e) => {
    const f = w.files[at(e.path)]
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.list', ($, e) => ({ deny: 'ENOENT ' + e.path }))
  on('fs.write', ($, e) => { w.writes.push(at(e.path)); return { value: undefined } })
  on('process.run', ($, e) => {
    const a = e.argv
    if (a.join(' ') === 'git rev-parse --path-format=absolute --git-common-dir') return { value: ran('/r/.git\n') }
    w.runs.push([...a])
    if (a[1] === SHIFT_JS) {
      if (w.offExit !== 0) return { value: ran('', w.offExit, 'shift: cannot remove on\nmore') }
      delete w.files[ON]                          // the script disarms, never the mod
      return { value: ran('shift: disarmed\n') }
    }
    return { value: ran('', 1, 'not in this test') }
  })
  on('ui.open', () => ({ value: { isPlaced: true as const } }))
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  return [w, clock]
}

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}
const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 12, bodyColumns: 139, scroll: { offset: 0, bodyRows: 12 }, view: {} }
const mountBand = ($: Engine, columns = 144) =>
  $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'AbovePrompt', props: { ...BAND, bodyColumns: columns - 5 }, viewport: { columns, rows: 40 } })
const offButtons = async (ui: Awaited<ReturnType<typeof mountBand>>) => (await ui.findAll({ type: 'Button' })).filter(b => b.key === 'shift-off')

test('readShift: armed under 7 days by mtime, expired after, off when absent, bad JSON -> by ?', async () => {
  const io = (text: string | null, mtimeMs: number) => ({
    stat: async (p: string) => { if (text === null || p !== ON) throw new Error('ENOENT'); return { mtimeMs } },
    read: async () => text ?? '',
  })
  const at = NOW - DAY
  expect(await readShift('/r/.git', NOW, io(arm('@cc-o0kb', at), at))).toEqual({ state: 'armed', by: '@cc-o0kb', at: new Date(at).toISOString(), expires: new Date(at + 7 * DAY).toISOString() })
  // the JSON's expires is display only: the mtime says expired
  expect((await readShift('/r/.git', NOW, io(arm('@cc-o0kb', at), NOW - 8 * DAY))).state).toBe('expired')
  expect(await readShift('/r/.git', NOW, io(null, 0))).toEqual({ state: 'off', by: null, at: null, expires: null })
  expect(await readShift('/r/.git', NOW, io('{"half', NOW - 1000))).toEqual({ state: 'armed', by: '?', at: null, expires: null })
  // hostile text in by never reaches the band as given
  expect(parseShift(JSON.stringify({ by: '@x\u001b[2J' }), NOW, NOW).by).toBe('?')
  expect(shiftText(parseShift(arm('cc-o0kb', at), at, NOW), false, NOW)).toBe('shift armed by @cc-o0kb until Dec 20')
})

test('band shows "shift armed by @cc-o0kb until" and a shift-off button while armed; nothing when off; expired line without button', async ($, on) => {
  const [w, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  await start($, clock)
  let ui = await mountBand($)
  expect((await ui.find({ key: 'band-shift' }))?.text).toBe('shift armed by @cc-o0kb until Dec 20 shift off')
  expect(await offButtons(ui)).toHaveLength(1)
  await ui.unmount()
  w.mtimes[ON] = NOW - 8 * DAY
  await clock.advance(60_000)
  await clock.settle()
  ui = await mountBand($)
  expect((await ui.find({ key: 'band-shift' }))?.text).toBe('shift expired - re-arm with shift on')
  expect(await offButtons(ui)).toHaveLength(0)
  await ui.unmount()
  delete w.files[ON]
  await clock.advance(60_000)
  await clock.settle()
  ui = await mountBand($)
  expect(await ui.find({ key: 'band-shift' })).toBeUndefined()
  expect(await offButtons(ui)).toHaveLength(0)
  await ui.unmount()
})

test('a new arm (new at) toasts "shift armed by @cc-o0kb" once; the same at does not toast again', async ($, on) => {
  const [w, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  await start($, clock)
  expect(w.toasts.filter(t => t.startsWith('shift armed'))).toEqual(['shift armed by @cc-o0kb'])   // the board opens on an armed repo
  await clock.advance(120_000)
  await clock.settle()
  expect(w.toasts.filter(t => t.startsWith('shift armed'))).toHaveLength(1)
  w.files[ON] = arm('@cx-ab12', NOW); w.mtimes[ON] = NOW
  await clock.advance(60_000)
  await clock.settle()
  expect(w.toasts.filter(t => t.startsWith('shift armed'))).toEqual(['shift armed by @cc-o0kb', 'shift armed by @cx-ab12'])
})

test('press shift-off -> runCall("shift-off", []) once; exit 0 -> toast "shift off - disarmed" and the line goes away after re-read', async ($, on) => {
  const [w, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  await start($, clock)
  const ui = await mountBand($)
  await ui.press({ key: 'shift-off' })
  await clock.settle()
  expect(w.runs.filter(a => a[1] === SHIFT_JS)).toEqual([['/usr/bin/node', SHIFT_JS, 'off', '--by', 'ops-board']])
  expect(w.toasts).toContain('shift off - disarmed')
  await ui.unmount()
  const again = await mountBand($)
  expect(await again.find({ key: 'band-shift' })).toBeUndefined()
  await again.unmount()
})

test('shift-off failing toasts its first stderr line and keeps the line', async ($, on) => {
  const [w, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  w.offExit = 1
  await start($, clock)
  const ui = await mountBand($)
  await ui.press({ key: 'shift-off' })
  await clock.settle()
  expect(w.toasts).toContain('shift: cannot remove on')
  expect((await ui.find({ key: 'band-shift' }))?.text).toContain('shift armed by @cc-o0kb')
  await ui.unmount()
})

test('the mod never writes or deletes the on file', async ($, on) => {
  const [w, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  await start($, clock)
  const ui = await mountBand($)
  await ui.press({ key: 'shift-off' })
  await clock.advance(120_000)
  await clock.settle()
  await ui.unmount()
  expect(w.writes.filter(p => p.includes('shift-cortana'))).toEqual([])
  // the only process touching it is the fixed shift-off call
  expect(w.runs.filter(a => a.some(x => x.includes('shift-cortana')))).toEqual([['/usr/bin/node', SHIFT_JS, 'off', '--by', 'ops-board']])
})

test('narrow band (< NARROW_COLUMNS) keeps "shift on @<code>" and the button', async ($, on) => {
  const [, clock] = world(on, { [ON]: arm('@cc-o0kb', NOW - DAY) }, { [ON]: NOW - DAY })
  await start($, clock)
  for (const cols of [40, 80]) {
    const ui = await mountBand($, cols)
    expect((await ui.find({ key: 'band-shift' }))?.text).toBe('shift on @cc-o0kb shift off')
    expect(await offButtons(ui)).toHaveLength(1)
    await ui.unmount()
  }
})
