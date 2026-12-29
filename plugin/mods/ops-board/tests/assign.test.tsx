import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunInit, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock, Mounted, Plugin } from 'claude-code/testing'

// F47: the assign / decide form, the Decided button and the team (add, remove),
// every write through ticket-meta, never a file write of the mod's own.
// B5: the forms are drawn INSIDE the ops-board pane - no second pane is opened
// (a pane opened while the board holds the keys is refused the focus and stays an
// unshown tab). Every flow here runs in the one mounted ops-board pane.

const BOARD = `# Tickets

## Open

- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] (@cc-4ae496)
- [?] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @asha]
- [ ] B1 — button focus ring missing [app: ui]
- [>] A4 — dark-mode tokens for packages/ui

## Closed

- [x] F1 — product grid on the home page [app: web, ui] [by: @vidul, @asha]
`
const TEAM = '# Team\n\n- @vidul: Vidul@ikran.in\n  name: Vidul\n- @asha: asha@example.com\n  name: Asha\n'
const META = '/s/skills/tickets-zordon/scripts/ticket-meta'

type Run = { argv: readonly string[]; init: ProcessRunInit | undefined }
type Open = { id: string; title?: string; focus?: true; closeOnEscape?: true; holdToasts?: true; rows?: number }
type World = {
  files: Record<string, string>
  runs: Run[]
  opens: Open[]
  closes: string[]
  scrolls: number[]
  toasts: string[]
  writes: string[]
  answer: (argv: readonly string[]) => ProcessRunResult | null
}
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, files: Record<string, string>, env: Record<string, string> = {}): [World, MockClock] {
  const w: World = { files: { ...files, [META + '.sh']: '#!/bin/sh\n' }, runs: [], opens: [], closes: [], scrolls: [], toasts: [], writes: [], answer: () => null }
  const at = (p: string) => w.files[p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { SKILLATOR_ROOT: '/s', ...env })
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('fs.stat', ($, e) => {
    const f = at(e.path)
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: at(e.path) !== undefined }))
  on('fs.read', ($, e) => {
    const f = at(e.path)
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.write', ($, e) => { w.writes.push(e.path); return { deny: 'the mod must not write files' } })
  on('process.run', ($, e) => {
    if (e.argv.join(' ') === 'git config user.email') return { value: ran('vidul@ikran.in\n') }
    // The band's background polls (pending --machine, relay list: F48; the inbox: A175) are not the form's calls.
    if (e.argv.some(a => /(pending|relay-morpheus)\.(sh|ps1)$/.test(a)) || e.argv.includes('--git-common-dir') || e.argv.includes('@{upstream}..HEAD')) return { value: ran('', 1, 'not in this test') }
    w.runs.push({ argv: e.argv, init: e.init })
    return { value: w.answer(e.argv) ?? ran('', 1, 'unexpected call') }
  })
  on('ui.open', ($, e) => {
    w.opens.push({ id: e.id, title: e.title, focus: e.focus, closeOnEscape: e.closeOnEscape, holdToasts: e.holdToasts, rows: e.rows })
    return { value: { isPlaced: true as const } }
  })
  on('ui.close', ($, e) => { w.closes.push(e.id); return { value: undefined } })
  on('ui.toast', ($, e) => { if (!e.text.endsWith('…')) w.toasts.push(e.text); return { value: undefined } })   // the answers; B73's busy words (late-buttons.test.tsx) aside
  on('ui.scroll', ($, e) => { w.scrolls.push(e.offset); return {} })
  // The person's ring moves (select). Nothing beneath the plugins moves a ring, so the
  // call on $ is answered with no value; the ring's landing is the owner's live check.
  on('ui.focus', { plugin: '*' }, () => ({}))
  return [w, clock]
}

// The test's `$` has no state noun: an inline plugin reads the mod's state back.
const PEEK: Plugin = {
  name: 'peek',
  register(on) {
    // Another plugin closing the pane stands for Esc: the same ui.close chain.
    on('command.run', { command: 'close' }, async ($, e) => { await $.ui.close({ id: e.args }); return { text: 'closed' } })
    on('command.run', { command: 'peek' }, async ($, e) => {
      const v = e.args === 'assign' ? await $.state.get({ plugin: 'ops-board', key: 'assign' })
        : e.args === 'person' ? await $.state.get({ plugin: 'ops-board', key: 'person' })
        : e.args === 'selected' ? await $.state.get({ plugin: 'ops-board', key: 'selected' })
        : e.args === 'board' ? await $.state.get({ plugin: 'ops-board', key: 'board' })
        : await $.state.get({ plugin: 'ops-board', key: 'teamView' })
      return { text: JSON.stringify(v.value ?? null) }
    })
  },
}
const WITH = { plugins: [PEEK] }
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 120 } }
const state = async ($: Engine, key: 'assign' | 'person' | 'teamView' | 'selected' | 'board') =>
  JSON.parse((await $.command.run({ command: 'peek', args: key, ...RUN })).text ?? 'null') as unknown

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}

const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]
const props = (title: string) => ({ title, isFocused: true, bodyColumns: 54, placement: 'dock' as const,
  scroll: { offset: 0, bodyRows: 40 }, view: {} })
// F61: groups start collapsed; these tests act on rows, so every group is opened first.
async function openAll(pane: Mounted<Surface, 'Pane'>) {
  for (const b of (await pane.findAll({ type: 'Button' })).filter(x => x.key?.startsWith('head:') && x.text.endsWith(' ▸')))
    await pane.press({ key: b.key! })
}
const mountPane = async ($: Engine, surface: Surface) => {
  const pane = await $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: props('ops board') })
  await openAll(pane)
  // opening ends on a header; the first row is the selection, as before groups collapsed
  const first = (await pane.findAll({ type: 'Button' })).find(x => x.key?.startsWith('row:') && !/^row:(assigned|decide):/.test(x.key))
  if (first) await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: first.key!, origin: { kind: 'person' } })
  return pane
}
const select = ($: Engine, id: string) =>
  $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'row:' + id, origin: { kind: 'person' } })
// Every pane the mod opened is the ops board itself: never a second pane.
const onlyBoard = (w: World) => expect([...new Set(w.opens.map(o => o.id))]).toEqual(['ops-board'])
// A form up: the board re-opened with Esc as the form's Cancel, nothing else asked.
const formOpen = (w: World) => {
  const o = w.opens.at(-1)!
  expect([o.id, o.title, o.closeOnEscape, o.focus, o.holdToasts]).toEqual(['ops-board', 'ops board', true, undefined, undefined])
}
// The form gone: Esc is the board's own again (hands the keys back, no close).
const formClosed = (w: World) => {
  const o = w.opens.at(-1)!
  expect([o.id, o.closeOnEscape]).toEqual(['ops-board', undefined])
}
const title = async (pane: Mounted<Surface, 'Pane'>) => (await pane.find({ key: 'form:title' }))?.text

test('ticket priority is previewed before saving in the displayed checkout', WITH, async ($, on) => {
  const token = 'a'.repeat(64)
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM, '/bin/node': 'node' }, { PATH: '/bin' })
  w.answer = argv => {
    if (argv.includes('preview')) return ran(`1 ticket(s) would change.\nF3   Unranked -> P5   cart drawer keeps items on reload\nPreview token: ${token}\n`)
    if (!argv.includes('apply')) return null
    w.files['/r/TICKETS.md'] = BOARD.replace('[owner: @vidul]', '[owner: @vidul] [priority: P5]')
    return ran('1 ticket(s) updated to P5.')
  }
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await select($, 'F3')
  await pane.press({ key: 'key:priority' })
  expect(w.runs.some(({ argv }) => argv.includes('apply'))).toBe(false)

  await pane.press({ key: 'priority:P5' })
  expect(w.runs.at(-1)?.argv.slice(-4)).toEqual(['--current-worktree', 'preview', 'P5', 'id=F3'])
  expect(w.runs.some(({ argv }) => argv.includes('apply'))).toBe(false)
  await pane.press({ key: 'priority:save' })
  expect(w.runs.at(-1)?.argv.slice(-5)).toEqual(['--current-worktree', 'apply', token, 'P5', 'id=F3'])
  expect(w.toasts.at(-1)).toContain('F3 priority set to P5')
  expect(w.writes).toEqual([])
  await pane.unmount()
})

test('the Auto-assign popup reviews a filtered preview before saving', WITH, async ($, on) => {
  const token = 'b'.repeat(64)
  const filters = ['app=web', 'release=next release']
  const boardWithRelease = BOARD.replace('[app: web] [owner: @vidul]', '[app: web] [owner: @vidul] [release: next release]')
  const [w, clock] = world(on, { '/r/TICKETS.md': boardWithRelease, '/r/.skillator/team.md': TEAM, '/bin/node': 'node' }, { PATH: '/bin' })
  let stale = true
  w.answer = argv => {
    if (argv.includes('auto-preview')) return ran([
      'Queue Jarvis | Auto-assign preview', '1 ticket(s) would change.', 'P1: 0 · P2: 0 · P3: 1 · P4: 0 · P5: 0',
      'F3       Unranked -> P3   cart drawer keeps items on reload', 'Preview token: ' + token,
    ].join('\n'))
    if (!argv.includes('auto-apply')) return null
    if (stale) {
      stale = false
      return ran('', 1, 'The board or rule changed. Run a new preview before applying.')
    }
    w.files['/r/TICKETS.md'] = boardWithRelease.replace('[owner: @vidul]', '[owner: @vidul] [priority: P3]')
    return ran('1 ticket(s) assigned a priority.')
  }
  await start($, clock)
  const pane = await $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board', props: props('ops board') })
  await pane.press({ key: 'tab:priorities' })
  await pane.press({ key: 'priority:auto-open' })
  expect(await pane.find({ key: 'priority:auto-save' })).toBeUndefined()
  const fields = await pane.findAll({ type: 'Select' })
  expect(fields.map(field => field.key?.slice('priority:auto-filter:'.length)).sort())
    .toEqual(['app', 'depends-on', 'id', 'owner', 'release', 'severity', 'src', 'status', 'type'])
  expect(fields.map(field => field.props.value)).toEqual(Array(9).fill('-'))
  await pane.select({ key: 'priority:auto-filter:app', value: 'web' })
  await pane.select({ key: 'priority:auto-filter:release', value: 'next release' })
  await pane.select({ key: 'priority:auto-filter:id', value: 'F3' })
  await pane.select({ key: 'priority:auto-filter:id', value: '-' })
  await pane.press({ key: 'priority:auto-preview' })
  expect(w.runs.at(-1)?.argv.slice(-4)).toEqual(['--current-worktree', 'auto-preview', ...filters])
  expect((await pane.find({ key: 'priority:auto-summary' }))?.text).toContain('1 ticket(s) would change.')
  expect((await pane.find({ key: 'priority:auto-changes' }))?.text).toContain('Unranked -> P3')
  expect(w.runs.some(({ argv }) => argv.includes('auto-apply'))).toBe(false)
  await pane.press({ key: 'priority:auto-save' })
  expect(w.runs.at(-1)?.argv.slice(-5)).toEqual(['--current-worktree', 'auto-apply', token, ...filters])
  expect((await pane.find({ key: 'priority:auto-error' }))?.text).toContain('Run a new preview')
  expect(await pane.find({ key: 'priority:auto-save' })).toBeUndefined()
  await pane.press({ key: 'priority:auto-preview' })
  expect(w.runs.at(-1)?.argv.slice(-4)).toEqual(['--current-worktree', 'auto-preview', ...filters])
  await pane.press({ key: 'priority:auto-save' })
  expect(w.toasts.at(-1)).toContain('1 ticket(s) assigned a priority.')
  expect(JSON.stringify(await state($, 'board'))).toContain('"priority":"P3"')
  expect(w.writes).toEqual([])
  await pane.unmount()
})

test('mobile Auto-assign can pick and unset a filter', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await $.ui.mount({ plugin: 'ops-board', surface: 'mobile', component: 'Pane', requestId: 'ops-board', props: props('ops board') })
  await pane.press({ key: 'tab:priorities' })
  await pane.press({ key: 'priority:auto-open' })
  expect((await pane.find({ key: 'priority:auto-filter:app' }))?.text).toBe('App -')
  await pane.press({ key: 'priority:auto-filter:app' })
  await pane.press({ key: 'priority:auto-option:web' })
  expect((await pane.find({ key: 'priority:auto-filter:app' }))?.text).toBe('App web')
  await pane.press({ key: 'priority:auto-filter:app' })
  await pane.press({ key: 'priority:auto-option:-' })
  expect((await pane.find({ key: 'priority:auto-filter:app' }))?.text).toBe('App -')
  await pane.unmount()
})

// B33: a filter with more than 64 choices (every open ticket ID on a big board) pages
// instead of a Select, which the pane refuses past 64 options and then draws nothing.
test('B33 Auto-assign on a board of 70 open tickets draws; Ticket ID pages', WITH, async ($, on) => {
  const many = BOARD.replace('## Closed', Array.from({ length: 70 }, (_, i) => `- [ ] B${100 + i} — bug ${i} [app: ui]`).join('\n') + '\n\n## Closed')
  const [, clock] = world(on, { '/r/TICKETS.md': many, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await $.ui.mount({ plugin: 'ops-board', surface: 'terminal', component: 'Pane', requestId: 'ops-board', props: props('ops board') })
  await pane.press({ key: 'tab:priorities' })
  await pane.press({ key: 'priority:auto-open' })
  expect((await pane.find({ key: 'priority:auto-filter:app' }))?.type).toBe('Select')
  expect((await pane.find({ key: 'priority:auto-filter:id' }))?.type).toBe('Button')
  await pane.press({ key: 'priority:auto-filter:id' })
  await pane.press({ key: 'priority:auto-next' })
  await pane.press({ key: 'priority:auto-option:B115' })
  expect((await pane.find({ key: 'priority:auto-filter:id' }))?.text).toBe('Ticket ID B115')
  await pane.press({ key: 'priority:auto-cancel' })
  expect(await pane.find({ key: 'tab:tickets' })).toBeDefined()
  await pane.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: a on a done ticket opens the form in the pane; who and kind change the preview; Assign runs ticket-meta`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = argv => argv.at(-3) === 'decide' ? ran('- [?] B1 — button focus ring missing [app: ui] [decide: @asha]\n') : null
    await start($, clock)
    const pane = await mountPane($, surface)
    expect((await pane.find({ key: 'key:assign' }))?.props.hotkey).toBe('a')
    expect((await pane.find({ key: 'key:decide' }))?.props.hotkey).toBe('d')
    expect((await pane.find({ key: 'key:team' }))?.props.hotkey).toBe('t')
    await pane.press({ key: 'key:done' })
    await openAll(pane)
    await select($, 'F1')
    await pane.press({ key: 'key:assign' })

    formOpen(w)
    onlyBoard(w)
    expect(await state($, 'assign')).toEqual({ id: 'F1', kind: 'owner', handle: '@vidul', result: null, sessions: [], session: null })
    // the form replaces the Tickets view in the same pane
    expect(await pane.find({ key: 'row:F3' })).toBeUndefined()
    expect(await title(pane)).toBe('Assign F1  Esc cancels')
    expect((await pane.find({ key: 'title' }))?.text).toBe('● done  product grid on the home page')
    expect((await pane.find({ key: 'kind:implementation' }))?.text).toBe('(•) implementation')
    expect((await pane.find({ key: 'kind:decision' }))?.text).toBe('( ) decision')
    expect((await pane.find({ key: 'who:@vidul' }))?.text).toMatch(/^› @vidul +Vidul/)
    expect((await pane.find({ key: 'who:@asha' }))?.text).toMatch(/^ {2}@asha +Asha/)
    expect((await pane.find({ key: 'who:+add' }))?.text).toBe('  + add person')
    // O6 (owner ruling): an owner assignment does not reopen a done [x] ticket - no Change line, no Assign
    expect(await pane.find({ key: 'change' })).toBeUndefined()
    expect((await pane.find({ key: 'noreopen' }))?.text).toBe('! F1 is done - a failure after done is a new ticket with [src: F1]; assign reopens only a cancelled ticket')
    expect(await pane.find({ key: 'go' })).toBeUndefined()
    expect(await pane.find({ key: 'runs' })).toBeUndefined()   // A259: nothing runs under a refusal
    expect(await pane.find({ key: 'cancel' })).toBeDefined()

    await pane.press({ key: 'who:@asha' })
    expect((await pane.find({ key: 'who:@asha' }))?.text).toMatch(/^› @asha +Asha/)
    expect(await pane.find({ key: 'runs' })).toBeUndefined()
    await pane.press({ key: 'kind:decision' })
    expect((await pane.find({ key: 'kind:decision' }))?.text).toBe('(•) decision')
    expect(await title(pane)).toBe('Assign F1 for a decision  Esc cancels')
    // ticket-meta refuses decide from [x] too: no Change line, no Assign (A259)
    expect((await pane.find({ key: 'noreopen' }))?.text).toBe('! F1 is done - a failure after done is a new ticket with [src: F1]; decide does not reopen it')
    expect(await pane.find({ key: 'change' })).toBeUndefined()
    expect(await pane.find({ key: 'go' })).toBeUndefined()
    await pane.input({ key: 'ticket', text: 'B1', kind: 'change' })
    expect(await pane.find({ key: 'noreopen' })).toBeUndefined()
    expect((await pane.find({ key: 'change' }))?.text).toBe('Change  ● pending -> ● decide  decide @asha')
    expect((await pane.find({ key: 'go' }))?.props.variant).toBe('primary')
    // State is colour in the Change line: the two dots differ.
    const dots = (await pane.find({ key: 'change' }))!.children
      .filter(c => typeof (c as { children?: unknown[] }).children?.[0] === 'string' && ((c as { children: string[] }).children[0]!).startsWith('●'))
      .map(c => (c as { props: { color?: string } }).props.color)
    expect(dots).toHaveLength(2)
    expect(dots[0]).not.toBe(dots[1])
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta decide B1 @asha')

    await pane.press({ key: 'go' })
    // runCall, end to end: the engine sees the sh argv, run in the main checkout.
    expect(w.runs).toHaveLength(1)
    expect(w.runs[0]!.argv).toEqual(['/bin/sh', META + '.sh', 'decide', 'B1', '@asha'])
    expect(w.runs[0]!.init?.cwd?.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')).toBe('/r')
    expect(w.runs[0]!.init?.timeoutMs).toBe(30000)
    expect(w.toasts).toHaveLength(1)
    expect(w.toasts[0]).toContain('✓ B1 now decide, for @asha to decide: button focus ring missing')
    expect(w.toasts[0]).toContain(`ran: /bin/sh ${META}.sh decide B1 @asha`)
    // back on the Tickets view, the board never closed
    expect(w.closes).toEqual([])
    formClosed(w)
    onlyBoard(w)
    expect(await state($, 'assign')).toBeNull()
    expect(await pane.find({ key: 'row:F3' })).toBeDefined()
    expect(await pane.find({ key: 'form:title' })).toBeUndefined()
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: d on an in-progress ticket warns first; the ps1 form on Windows; its warning reaches the toast`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM }, { OS: 'Windows_NT' })
    w.answer = () => ran('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @asha] (@cc-4ae496)\n' +
      'warning: F3 was in progress under @cc-4ae496 - its box left [~], the session tag stays; tell that session\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await pane.press({ key: 'key:decide' })            // F3, the first row, is selected -> opens Decide chooser
    expect((await pane.find({ key: 'status:title' }))?.text).toBe('Decide F3  Esc cancels')
    await pane.press({ key: 'decide:assign' })         // (a) Assign a decider -> opens today's assign form
    expect(await state($, 'assign')).toEqual({ id: 'F3', kind: 'decide', handle: '@vidul', result: null, sessions: [], session: null })
    formOpen(w)
    expect(await title(pane)).toBe('Assign F3 for a decision  Esc cancels')
    expect((await pane.find({ key: 'kind:decision' }))?.text).toBe('(•) decision')
    expect((await pane.find({ key: 'warn' }))?.text).toBe('! F3 is in progress under @cc-4ae496 - this moves it to decide; the tag stays - tell that session')
    await pane.press({ key: 'kind:implementation' })
    await pane.press({ key: 'who:@asha' })
    // Q2/O6: an owner assign keeps [~] - no move; a soft warning to tell the session
    expect((await pane.find({ key: 'change' }))?.text).toBe('Change  ● in progress -> ● in progress  owner @asha')
    expect((await pane.find({ key: 'warn' }))?.text).toBe('! F3 is in progress under @cc-4ae496 - the owner changes, the box stays; tell that session')
    await pane.press({ key: 'go' })
    expect(w.runs[0]!.argv).toEqual(['C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', META + '.ps1', 'assign', 'F3', '@asha'])
    expect(w.toasts[0]).toContain('✓ F3 assigned to @asha, still in progress: cart drawer keeps items on reload')
    expect(w.toasts[0]).toContain('warning: F3 was in progress under @cc-4ae496 - its box left [~], the session tag stays; tell that session')
    expect(w.toasts[0]).toContain('ran: C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe -NoProfile -ExecutionPolicy Bypass -File ' + META + '.ps1 assign F3 @asha')
    onlyBoard(w)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: A259 a [session:] tag alone warns to tell that session on an in-progress row`, WITH, async ($, on) => {
    const board = BOARD.replace('(@cc-4ae496)', '[session: cc-1ir0]')
    const [, clock] = world(on, { '/r/TICKETS.md': board, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const pane = await mountPane($, surface)
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'kind:implementation' })
    expect((await pane.find({ key: 'warn' }))?.text).toBe('! F3 is in progress under cc-1ir0 - the owner changes, the box stays; tell that session')
    await pane.unmount()
  })

  test(`${surface}: a decision is drawn only from [ ], [~], [?] - [c] and [-] are refused up front`, WITH, async ($, on) => {
    const board = BOARD.replace('## Closed\n', '- [c] F5 — coded thing\n\n## Closed\n\n- [-] F6 — cancelled thing\n')
    const [w, clock] = world(on, { '/r/TICKETS.md': board, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'kind:decision' })
    for (const [id, box, name] of [['F5', 'c', 'coded'], ['F6', '-', 'cancelled']]) {
      await pane.input({ key: 'ticket', text: id!, kind: 'change' })
      expect((await pane.find({ key: 'noreopen' }))?.text).toBe(`! ${id} is [${box}] ${name} - decide is allowed from: [ ] pending, [~] in progress, [?] decide`)
      expect(await pane.find({ key: 'go' })).toBeUndefined()
      expect(await pane.find({ key: 'runs' })).toBeUndefined()   // A259: nothing runs under a refusal
    }
    for (const id of ['B1', 'F2']) {
      await pane.input({ key: 'ticket', text: id, kind: 'change' })
      expect(await pane.find({ key: 'noreopen' })).toBeUndefined()
      expect(await pane.find({ key: 'go' })).toBeDefined()
    }
    expect(w.runs).toHaveLength(0)
    await pane.unmount()
  })

  test(`${surface}: ticket-meta refusing leaves the form up with its stderr; Cancel goes back to Tickets`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = () => ran('', 1, 'ticket-meta: board is locked by another edit (TICKETS.md.lock)\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'go' })
    expect((await pane.find({ key: 'result' }))?.text).toBe('ticket-meta: board is locked by another edit (TICKETS.md.lock)')
    expect(w.toasts).toEqual([])
    expect((await state($, 'assign') as { result: string }).result).toContain('board is locked')
    formOpen(w)
    expect(w.writes).toEqual([])
    await pane.press({ key: 'cancel' })
    expect(w.closes).toEqual([])
    expect(await state($, 'assign')).toBeNull()
    formClosed(w)
    expect(await pane.find({ key: 'row:B1' })).toBeDefined()
    onlyBoard(w)
    await pane.unmount()
  })

  test(`${surface}: Decided on a ticket waiting on a decision runs ticket-meta decided`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = () => ran('- [ ] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @asha]\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await pane.press({ key: 'decided:F2' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'decided', 'F2']])
    expect(w.toasts[0]).toContain('✓ F2 decided, now pending: /orders endpoint returns the last 20 orders')
    expect(w.toasts[0]).toContain(`ran: /bin/sh ${META}.sh decided F2`)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: + add person in the assign form runs ticket-meta team add, then picks the new person`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = argv => argv.includes('team') ? ran('- @ravi: ravi@example.com, r@x.org   name: Ravi Kumar\n', 0, 'board-fresh: origin/main unchecked (x) - y\n') : null
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'who:+add' })
    expect(await title(pane)).toBe('Add person  Esc cancels')
    expect(await pane.find({ key: 'handle' })).toBeDefined()
    await pane.input({ key: 'handle', text: 'Ravi', kind: 'change' })
    await pane.input({ key: 'name', text: 'Ravi Kumar', kind: 'change' })
    await pane.input({ key: 'emails', text: 'ravi@example.com, r@x.org', kind: 'change' })
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta team add @ravi "Ravi Kumar" ravi@example.com,r@x.org')
    await pane.press({ key: 'add' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'team', 'add', '@ravi', 'Ravi Kumar', 'ravi@example.com,r@x.org']])
    expect(w.toasts[0]).toContain('✓ @ravi added to .skillator/team.md\nboard-fresh: origin/main unchecked (x) - y')   // A305
    // back on the assign form, the new person picked
    expect(await state($, 'person')).toBeNull()
    expect((await state($, 'assign') as { handle: string }).handle).toBe('@ravi')
    expect(await title(pane)).toBe('Assign B1  Esc cancels')
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign B1 @ravi')
    formOpen(w)
    onlyBoard(w)
    expect(w.closes).toEqual([])
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: Cancel on add person from the assign form goes back to the assign form`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'who:+add' })
    await pane.press({ key: 'cancel' })
    expect(await state($, 'person')).toBeNull()
    expect(await title(pane)).toBe('Assign B1  Esc cancels')
    formOpen(w)
    expect(w.runs).toEqual([])
    await pane.unmount()
  })

  // F77: the ticket chosen by number. A ticket selected: the Ticket field is there,
  // prefilled with its ID, and shows its title and state.
  test(`${surface}: F77 a on a selected ticket prefills the Ticket field with its ID, title and state`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    expect(w.toasts).toEqual([])
    expect((await pane.find({ key: 'ticket' }))?.props.value).toBe('B1')
    // With a ticket selected showForm focuses the who list: the Ticket field must
    // not also carry autoFocus, or the ring (and letter hotkeys) would land on it.
    expect((await pane.find({ key: 'ticket' }))?.props.autoFocus).toBeFalsy()
    expect(await title(pane)).toBe('Assign B1  Esc cancels')
    expect((await pane.find({ key: 'title' }))?.text).toBe('● pending  button focus ring missing')
    expect(await pane.find({ key: 'go' })).toBeDefined()
    formOpen(w)
    onlyBoard(w)
    await pane.unmount()
  })

  // No ticket selected (a header): the form opens with an empty Ticket field instead
  // of the toast; a typed ID, any case, resolves against the board; Assign waits for it.
  test(`${surface}: F77 a with no ticket selected opens the form with a Ticket field; f2 resolves and Assign runs on F2`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = () => ran('- [?] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @asha]\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'head:?', origin: { kind: 'person' } })
    expect(await state($, 'selected')).toBe('head:?')
    await pane.press({ key: 'key:decide' })
    expect(w.toasts).toEqual([])
    formOpen(w)
    onlyBoard(w)
    expect((await pane.find({ key: 'status:title' }))?.text).toBe('Decide a ticket  Esc cancels')
    expect((await pane.find({ key: 'status:ticket' }))?.props.value).toBe('')
    await pane.input({ key: 'status:ticket', text: 'f2', kind: 'change' })
    expect((await pane.find({ key: 'status:title' }))?.text).toBe('Decide F2  Esc cancels')
    await pane.press({ key: 'decide:assign' })
    expect(await title(pane)).toBe('Assign F2 for a decision  Esc cancels')
    expect((await pane.find({ key: 'title' }))?.text).toBe('● decide  /orders endpoint returns the last 20 orders')   // fits the 54-column body
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta decide F2 @asha')   // F2's own decider
    await pane.press({ key: 'who:@asha' })
    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'decide', 'F2', '@asha']])
    expect(w.toasts[0]).toContain('✓ F2 now decide, for @asha to decide: /orders endpoint returns the last 20 orders')
    formClosed(w)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  // The owner's live check (2026-11-11, installed 4.22.0): the form opens, the Ticket
  // field is the one to type in, but typed digits are ignored and pick no ticket. A real
  // keypress takes the host's path, not pane.input on trust: when the pane takes the
  // keyboard the ring starts on the drawn autoFocus element (SDK autoFocus); while an
  // Input holds the ring every printable key reaches it alone (ui.input); off an Input
  // a key presses the Button carrying it as hotkey; with the ring nowhere it is lost.
  test(`${surface}: F77 typing f2 through the keyboard path resolves F2 and Assign runs on it`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = () => ran('- [ ] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @asha]\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'head:?', origin: { kind: 'person' } })
    await pane.press({ key: 'key:assign' })
    expect((await pane.find({ key: 'ticket' }))?.props.value).toBe('')
    expect((await pane.find({ key: 'ticket' }))?.props.autoFocus).toBe(true)
    // The pane takes the keyboard: the ring starts where autoFocus says, through the
    // real ui.focus hook (which also disarms the form's letter hotkeys, F115).
    let ring: string | undefined
    if ((await pane.find({ key: 'ticket' }))?.props.autoFocus) {
      ring = 'ticket'
      await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: ring, origin: { kind: 'person' } })
    }
    let text = ''
    for (const ch of 'f2') {
      const hot = ring === 'ticket' ? undefined : (await pane.findAll({ type: 'Button' })).find(b => b.props.hotkey === ch)
      if (hot?.key) { await pane.press({ key: hot.key }); continue }
      if (ring !== 'ticket') continue          // no ring on the field: the key goes nowhere
      text += ch
      await pane.input({ key: 'ticket', text, kind: 'change' })
    }
    expect((await pane.find({ key: 'ticket' }))?.props.value).toBe('f2')
    expect(await title(pane)).toBe('Assign F2  Esc cancels')
    expect((await pane.find({ key: 'title' }))?.text).toContain('/orders endpoint returns')
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign F2 @vidul')
    await pane.press({ key: 'go' })
    expect(w.runs.filter(r => r.argv.join(' ').includes(META)).map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'assign', 'F2', '@vidul']])
    expect(w.toasts[0]).toContain('✓ F2 now pending, owned by @vidul: /orders endpoint returns the last 20 orders')
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: F77 an unknown ID says no such ticket and offers no Assign`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const pane = await mountPane($, surface)
    await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'head: ', origin: { kind: 'person' } })
    await pane.press({ key: 'key:assign' })
    await pane.input({ key: 'ticket', text: 'F99', kind: 'change' })
    expect((await pane.find({ key: 'title' }))?.text).toBe('no such ticket')
    expect(await title(pane)).toBe('Assign a ticket  Esc cancels')
    expect(await pane.find({ key: 'go' })).toBeUndefined()
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign <ID> @vidul')
    await pane.input({ key: 'ticket', text: 'F99', kind: 'submit' })
    expect(w.runs).toEqual([])
    expect(w.toasts).toEqual([])
    formOpen(w)
    await pane.unmount()
  })

  test(`${surface}: F77 a changed ID moves the form to that ticket; Assign runs on the new one`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = () => ran('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @asha] (@cc-4ae496)\n')
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'B1')
    await pane.press({ key: 'key:assign' })
    expect((await pane.find({ key: 'ticket' }))?.props.value).toBe('B1')
    await pane.input({ key: 'ticket', text: 'f3', kind: 'change' })
    expect(await title(pane)).toBe('Assign F3  Esc cancels')
    expect((await pane.find({ key: 'title' }))?.text).toBe('● in progress  cart drawer keeps items on reload')
    expect((await pane.find({ key: 'warn' }))?.text).toBe('! F3 is in progress under @cc-4ae496 - the owner changes, the box stays; tell that session')
    await pane.press({ key: 'who:@asha' })
    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'assign', 'F3', '@asha']])
    expect(w.toasts[0]).toContain('✓ F3 assigned to @asha, still in progress: cart drawer keeps items on reload')
    onlyBoard(w)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: t opens the team view; add and remove go through ticket-meta; t goes back`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = argv => argv.includes('remove')
      ? ran('removed: @asha\nwarning: @asha is still named on open tickets: F2 - reassign them\n')
      : argv.includes('add') ? ran('- @ravi: ravi@example.com   name: Ravi\n') : null
    await start($, clock)
    const pane = await mountPane($, surface)
    await pane.press({ key: 'key:team' })
    expect(await pane.find({ key: 'row:F3' })).toBeUndefined()
    expect((await pane.find({ key: 'member:@vidul' }))?.text).toMatch(/^@vidul +Vidul +vidul@ikran\.in +\(you\) · 1 owned/)
    expect((await pane.find({ key: 'member:@asha' }))?.text).toMatch(/^@asha +Asha +asha@example\.com +1 decide/)
    expect((await pane.find({ key: 'team:add' }))?.props.hotkey).toBe('a')
    expect((await pane.find({ key: 'team:remove' }))?.props.hotkey).toBe('r')
    expect((await pane.find({ key: 'team:back' }))?.props.hotkey).toBe('t')

    await pane.press({ key: 'team:add' })
    formOpen(w)
    onlyBoard(w)
    expect(await title(pane)).toBe('Add person  Esc cancels')
    expect(await pane.find({ key: 'member:@vidul' })).toBeUndefined()
    await pane.input({ key: 'handle', text: '@ravi', kind: 'change' })
    await pane.input({ key: 'name', text: 'Ravi', kind: 'change' })
    await pane.input({ key: 'emails', text: 'ravi@example.com', kind: 'change' })
    await pane.press({ key: 'add' })
    expect(w.runs.at(-1)!.argv).toEqual(['/bin/sh', META + '.sh', 'team', 'add', '@ravi', 'Ravi', 'ravi@example.com'])
    // back on the Team view
    expect(w.closes).toEqual([])
    formClosed(w)
    expect(await pane.find({ key: 'member:@asha' })).toBeDefined()

    await pane.press({ key: 'member:@asha' })
    await pane.press({ key: 'team:remove' })
    expect(w.runs).toHaveLength(1)                       // asks first
    expect((await pane.find({ key: 'confirm' }))?.text).toContain('remove @asha from .skillator/team.md?')
    await pane.press({ key: 'team:remove-yes' })
    expect(w.runs.at(-1)!.argv).toEqual(['/bin/sh', META + '.sh', 'team', 'remove', '@asha'])
    expect(w.toasts.at(-1)).toContain('warning: @asha is still named on open tickets: F2 - reassign them')
    expect(w.toasts.at(-1)).toContain(`ran: /bin/sh ${META}.sh team remove @asha`)

    await pane.press({ key: 'team:back' })
    expect(await pane.find({ key: 'row:F3' })).toBeDefined()
    expect(await state($, 'teamView')).toBeNull()
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  // F80: the lead marked `lead`, me `(you)`, `you: @h` heading the view; l makes the
  // selected person lead through ticket-meta team lead, its refusal the toast.
  test(`${surface}: F80 the Team view marks the lead and you; l makes the selected person lead through ticket-meta`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM.replace('# Team\n', '# Team\nlead: @asha\n') })
    w.answer = argv => argv.includes('lead') ? ran('', 1, 'ticket-meta: only the lead @asha may hand the lead over or clear it (you: @vidul)\n') : null
    await start($, clock)
    const pane = await mountPane($, surface)
    await pane.press({ key: 'key:team' })
    expect((await pane.find({ key: 'team:you' }))?.text).toBe('you: @vidul')
    expect((await pane.find({ key: 'member:@asha' }))?.text).toMatch(/^@asha +Asha +asha@example\.com +lead · 1 decide/)
    expect((await pane.find({ key: 'member:@vidul' }))?.text).toMatch(/^@vidul +Vidul +vidul@ikran\.in +\(you\) · 1 owned/)
    expect((await pane.find({ key: 'team:lead' }))?.props.hotkey).toBe('l')
    await pane.press({ key: 'member:@vidul' })
    await pane.press({ key: 'team:lead' })
    expect(w.runs.at(-1)!.argv).toEqual(['/bin/sh', META + '.sh', 'team', 'lead', '@vidul'])
    expect(w.toasts.at(-1)).toContain('✗ ticket-meta team lead @vidul refused: ticket-meta: only the lead @asha may hand the lead over or clear it (you: @vidul)')
    expect(w.writes).toEqual([])
    await pane.unmount()
  })
}

// B5: the owner pressed a / d / add with the ops-board pane holding the keys and saw
// nothing: each opened a second pane (`ops-assign`) the host refused the focus, left
// as an unshown tab. No press may open any pane but the board itself.
test('a, d, + add person and the Team view add open NO second pane', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:assign' })
  expect(await pane.find({ key: 'form:title' })).toBeDefined()
  await pane.press({ key: 'who:+add' })
  await pane.press({ key: 'cancel' })
  await pane.press({ key: 'cancel' })
  await pane.press({ key: 'key:decide' })
  await pane.press({ key: 'status:cancel' })
  await pane.press({ key: 'key:team' })
  await pane.press({ key: 'team:add' })
  await pane.press({ key: 'cancel' })
  await pane.press({ key: 'team:add-row' })
  expect(await pane.find({ key: 'handle' })).toBeDefined()
  expect(w.opens.length).toBeGreaterThan(0)
  expect(w.opens.filter(o => o.id !== 'ops-board')).toEqual([])
  expect(w.opens.filter(o => o.focus)).toEqual([])      // no focus request the host could refuse
  await pane.unmount()
})

test('Cancel on add person from the Team view goes back to the Team view', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:team' })
  await pane.press({ key: 'team:add' })
  await pane.press({ key: 'cancel' })
  expect(await state($, 'person')).toBeNull()
  expect(await pane.find({ key: 'member:@vidul' })).toBeDefined()
  expect(await state($, 'teamView')).not.toBeNull()
  formClosed(w)
  await pane.unmount()
})

test('no team file: the form says so and still offers + add person', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:assign' })
  expect((await pane.find({ key: 'noteam' }))?.text).toBe('no .skillator/team.md yet - add a person first')
  expect(await pane.find({ key: 'who:+add' })).toBeDefined()
  expect(await pane.find({ key: 'go' })).toBeUndefined()
  expect(w.runs).toEqual([])
  await pane.unmount()
})

test('the add person form refuses a bad handle before any run', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:team' })
  await pane.press({ key: 'team:add' })
  await pane.input({ key: 'handle', text: 'bad name', kind: 'change' })
  await pane.input({ key: 'emails', text: 'b@x.com', kind: 'change' })
  await pane.press({ key: 'add' })
  expect(w.runs).toEqual([])
  expect((await pane.find({ key: 'result' }))?.text).toBe('handle: lower-case a-z 0-9 _ - after the @')
  await pane.unmount()
})

// Esc on the board while a form is up raises ui.close on the board (the form opens
// it closeOnEscape): the mod refuses that close and cancels the form instead.
test('Esc on a form clears the draft, keeps the board open and goes back to the view', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:assign' })
  expect(await state($, 'assign')).not.toBeNull()
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(await state($, 'assign')).toBeNull()
  expect(w.closes).toEqual([])                          // refused: the board stays
  formClosed(w)
  expect(await pane.find({ key: 'row:F3' })).toBeDefined()
  // with no form up, a close is the board's own
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(w.closes).toEqual(['ops-board'])
  await pane.unmount()
})

// B5 round 2 (1): a one-row arrow while a form is up is the form's scroll, never a
// move of the hidden Tickets selection.
test('up/down while a form is up scroll the form and leave the Tickets selection where it was', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await select($, 'F3')
  await pane.press({ key: 'key:assign' })
  await $.ui.scroll({ component: 'Pane', requestId: 'ops-board', offset: 1, by: 1, bodyRows: 6, contentRows: 20, origin: { kind: 'person' } })
  expect(await state($, 'selected')).toBe('F3')
  expect(w.scrolls).toEqual([1])                       // passed through as it came
  await pane.press({ key: 'cancel' })
  expect((await pane.find({ key: 'row:F3' }))?.children.some(c => (c as { props?: { inverse?: boolean } }).props?.inverse)).toBe(true)
  await pane.unmount()
})

// B5 round 2 (2): /ops while a form is up keeps Esc as the form's Cancel; /ops to
// another tab drops the form, so a later Esc or close is the board's own.
test('/ops while a form is up keeps Esc-as-Cancel; /ops runs drops the form and close is the board\'s', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await pane.press({ key: 'key:assign' })
  await $.command.run({ command: 'ops', args: '', ...RUN })
  expect([w.opens.at(-1)!.id, w.opens.at(-1)!.closeOnEscape]).toEqual(['ops-board', true])
  expect(await state($, 'assign')).not.toBeNull()
  await $.command.run({ command: 'ops', args: 'runs', ...RUN })
  expect(await state($, 'assign')).toBeNull()
  formClosed(w)
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(w.closes).toEqual(['ops-board'])
  await pane.unmount()
})

// B5 round 2 (3): Esc on Add person opened from the assign form does what its Cancel
// does - one level back, to the assign form.
test('Esc on add person from the assign form goes back to the assign form', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await select($, 'B1')
  await pane.press({ key: 'key:assign' })
  await pane.press({ key: 'who:+add' })
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(await state($, 'person')).toBeNull()
  expect((await state($, 'assign') as { id: string } | null)?.id).toBe('B1')
  expect(await title(pane)).toBe('Assign B1  Esc cancels')
  expect(w.closes).toEqual([])
  formOpen(w)
  await pane.unmount()
})

// Review fix: team.md is read as ticket-meta reads it (`- ` or `* `, handle case kept,
// dots allowed), and ticket-meta gets the handle exactly as written there.
test('team handles as ticket-meta reads them: @Asha assignable and removable, @j.doe and * @vidul listed', WITH, async ($, on) => {
  const team = '# Team\n\n- @Asha: asha@example.com\n  name: Asha\n- @j.doe: j@example.com\n* @vidul: Vidul@ikran.in\n'
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': team })
  w.answer = argv => argv.includes('remove') ? ran('removed: @Asha\n')
    : argv.includes('decide') ? ran('- [?] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @Asha]\n') : null
  await start($, clock)
  const pane = await mountPane($, 'terminal')
  await select($, 'F2')
  await pane.press({ key: 'key:decide' })
  await pane.press({ key: 'decide:assign' })
  expect(await state($, 'assign')).toEqual({ id: 'F2', kind: 'decide', handle: '@Asha', result: null, sessions: [], session: null })
  expect(await pane.find({ key: 'who:@Asha' })).toBeDefined()
  expect(await pane.find({ key: 'who:@j.doe' })).toBeDefined()
  expect(await pane.find({ key: 'who:@vidul' })).toBeDefined()
  expect(await pane.find({ key: 'who:@asha' })).toBeUndefined()
  await pane.press({ key: 'go' })
  expect(w.runs.at(-1)!.argv).toEqual(['/bin/sh', META + '.sh', 'decide', 'F2', '@Asha'])

  await pane.press({ key: 'key:team' })
  expect((await pane.find({ key: 'member:@Asha' }))?.text).toMatch(/^@Asha +Asha +asha@example\.com +1 decide/)
  expect((await pane.find({ key: 'member:@vidul' }))?.text).toMatch(/\(you\) · 1 owned/)
  await pane.press({ key: 'member:@Asha' })
  await pane.press({ key: 'team:remove' })
  await pane.press({ key: 'team:remove-yes' })
  expect(w.runs.at(-1)!.argv).toEqual(['/bin/sh', META + '.sh', 'team', 'remove', '@Asha'])
  await pane.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: A200 tester radio option previews assign-tester, suppresses in-progress move warning, and routes confirm to meta-assign-tester preserving state/owner/decide`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    w.answer = argv => argv.includes('assign-tester')
      ? ran('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] [tester: @asha] (@cc-4ae496)\n')
      : null
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'F3')
    await pane.press({ key: 'key:assign' })

    expect((await pane.find({ key: 'kind:implementation' }))?.text).toBe('(•) implementation')
    expect((await pane.find({ key: 'kind:decision' }))?.text).toBe('( ) decision')
    expect((await pane.find({ key: 'kind:tester' }))?.text).toBe('( ) tester')
    expect((await pane.find({ key: 'warn' }))?.text).toBe('! F3 is in progress under @cc-4ae496 - the owner changes, the box stays; tell that session')   // Q2/O6: the box stays; a soft warning

    // Focus kind:tester to arm hotkeys and switch to tester mode
    await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'kind:tester', origin: { kind: 'person' } })
    expect((await pane.find({ key: 'kind:tester' }))?.props.hotkey).toBe('t')
    await pane.press({ key: 'kind:tester' })
    expect((await pane.find({ key: 'kind:tester' }))?.text).toBe('(•) tester')
    expect(await title(pane)).toBe('Assign F3 for testing  Esc cancels')
    expect(await pane.find({ key: 'warn' })).toBeUndefined()

    await pane.press({ key: 'who:@asha' })
    expect((await pane.find({ key: 'change' }))?.text).toBe('Change  ● in progress, tester @asha (keeps state, owner & decide; open to any teammate)')
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign-tester F3 @asha')

    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'assign-tester', 'F3', '@asha']])
    expect(w.toasts[0]).toContain('✓ F3 tester assigned tester @asha: cart drawer keeps items on reload')
    formClosed(w)

    // Verify F3 kept box '~' and owner '@vidul', and gained tester '@asha'
    const updatedBoard = await state($, 'board') as { tickets: { id: string; box: string; owner: string | null; tester: string | null }[] }
    const f3 = updatedBoard.tickets.find(t => t.id === 'F3')
    expect(f3?.box).toBe('~')
    expect(f3?.owner).toBe('@vidul')
    expect(f3?.tester).toBe('@asha')
    await pane.unmount()
  })
}

// F178 / A239: the session option loads heartbeat-backed sessions and runs assign-session
for (const surface of SURFACES) {
  test(`${surface}: A239 the session option lazily loads active matching heartbeats and sets the [session:] tag`, WITH, async ($, on) => {
    const [w, clock] = world(on, {
      '/r/TICKETS.md': BOARD,
      '/r/.skillator/team.md': TEAM,
      '/r/.skillator/sessions/cc-2abc.owner': '@asha\nsession: s2\n',
      '/r/.skillator/sessions/cc-2abc.live': 'session: s2\n',
      '/r/.skillator/sessions/cc-collision.owner': '@vidul\nsession: old\n',
      '/r/.skillator/sessions/cc-collision.live': 'session: other\n',
      '/r/.skillator/sessions/cc-stale.owner': '@vidul\nsession: s3\n',
      '/r/.skillator/sessions/cc-stale.live': 'session: s3\n',
      '/r/.skillator/sessions/cc-ended.owner': '@vidul\nsession: s4\n',
      '/r/.skillator/sessions/cc-ended.live': 'ended: s4\n',
    }, { SKILLATOR_SESSION: '@cc-1ir0' })
    on('session.id', () => ({ value: 'sid-1' }))
    let sessionScans = 0
    on('fs.list', ($, e) => {
      if (e.path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '') !== '/r/.skillator/sessions') return { deny: 'ENOENT ' + e.path }
      sessionScans++
      const entries = Object.entries(w.files).filter(([path]) => path.startsWith('/r/.skillator/sessions/'))
      return { value: entries.map(([path, contents]) => {
        const name = path.split('/').at(-1)!
        const mtimeMs = name === 'cc-2abc.owner' ? -50_000_000 : name === 'cc-stale.live' ? 699_000 : 999_000
        return { name, kind: 'file' as const, size: contents.length, mtimeMs, isLink: false }
      }) }
    })
    w.answer = argv => argv.includes('assign-session')
      ? ran('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] [session: cc-2abc] (@cc-4ae496)\n')
      : null
    await start($, clock)
    const pane = await $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: props('ops board') })
    await pane.press({ key: 'head:~' })
    await pane.press({ key: 'row:F3' })
    await pane.press({ key: 'key:assign' })
    expect(sessionScans).toBe(0)
    await pane.press({ key: 'kind:session' })
    expect(sessionScans).toBe(1)
    expect((await pane.find({ key: 'kind:session' }))?.text).toBe('(•) session')
    expect(await pane.find({ key: 'warn' })).toBeUndefined()
    expect((await pane.find({ key: 'ses:cc-1ir0' }))?.text).toContain('@vidul cc-1ir0')
    expect((await pane.find({ key: 'ses:cc-2abc' }))?.text).toContain('@asha cc-2abc')
    expect(await pane.find({ key: 'ses:cc-collision' })).toBeUndefined()
    expect(await pane.find({ key: 'ses:cc-stale' })).toBeUndefined()
    expect(await pane.find({ key: 'ses:cc-ended' })).toBeUndefined()
    await pane.press({ key: 'ses:cc-2abc' })
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign-session F3 cc-2abc')
    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv).filter(a => a[0] !== 'git')).toEqual([['/bin/sh', META + '.sh', 'assign-session', 'F3', 'cc-2abc']])
    expect(w.toasts[0]).toContain('✓ F3 assigned to session cc-2abc')
    await pane.unmount()
  })
}

// F178 fix: a ticket's [session:] code that is not live still shows as the current value;
// the form offers clear (assign-session <ID> -), and Assign is gone while nothing changes
for (const surface of SURFACES) {
  test(`${surface}: F178 a not-live [session:] code is the current value, clear drops it, no change disables Assign`, WITH, async ($, on) => {
    const board = BOARD.replace('[owner: @vidul] (@cc-4ae496)', '[owner: @vidul] [session: cc-dead] (@cc-4ae496)')
    const [w, clock] = world(on, { '/r/TICKETS.md': board, '/r/.skillator/team.md': TEAM }, { SKILLATOR_SESSION: '@cc-1ir0' })
    on('session.id', () => ({ value: 'sid-1' }))
    w.answer = argv => argv.includes('assign-session')
      ? ran('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] (@cc-4ae496)\n')
      : null
    await start($, clock)
    const pane = await $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: props('ops board') })
    await pane.press({ key: 'head:~' })
    await pane.press({ key: 'row:F3' })
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'kind:session' })
    expect((await pane.find({ key: 'ses:cc-dead' }))?.text).toContain('› @? cc-dead (not live)')
    expect(await pane.find({ key: 'go' })).toBeUndefined()
    await pane.press({ key: 'ses:-' })
    expect((await pane.find({ key: 'ses:-' }))?.text).toContain('› clear')
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta assign-session F3 -')
    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv).filter(a => a[0] !== 'git')).toEqual([['/bin/sh', META + '.sh', 'assign-session', 'F3', '-']])
    expect(w.toasts[0]).toContain('✓ F3 session cleared')
    await pane.unmount()
  })
}

// F178 fix: switching kind moves the ring to a drawn control, so the form's letter hotkeys stay armed
for (const surface of SURFACES) {
  test(`${surface}: F178 switching kind keeps the form's hotkeys armed`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM }, { SKILLATOR_SESSION: '@cc-1ir0' })
    on('session.id', () => ({ value: 'sid-1' }))
    await start($, clock)
    const pane = await $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: props('ops board') })
    await pane.press({ key: 'head:~' })
    await pane.press({ key: 'row:F3' })
    await pane.press({ key: 'key:assign' })
    await pane.press({ key: 'kind:session' })            // the who rows go; the ring must not stay on one
    expect((await pane.find({ key: 'kind:session' }))?.text).toBe('(•) session')
    expect((await pane.find({ key: 'kind:implementation' }))?.props.hotkey).toBe('a')
    await pane.press({ key: 'kind:implementation' })     // and back: the session rows go
    expect((await pane.find({ key: 'kind:tester' }))?.props.hotkey).toBe('t')
    expect(w.runs.filter(r => r.argv.join(' ').includes(META))).toEqual([])
    await pane.unmount()
  })
}

// F207: the live tester radio - lists only team.md members with `  role: live-tester` (owner P4),
// runs ticket-meta live, and moves the ticket to live testing [^].
const LIVE_BOARD = BOARD.replace('- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] (@cc-4ae496)', '- [%] F3 — cart drawer [owner: @vidul] (testing: unit run)')
const LIVE_TEAM = '# Team\n\n- @vidul: Vidul@ikran.in\n  name: Vidul\n- @asha: asha@example.com\n  role: live-tester\n  name: Asha\n'
for (const surface of SURFACES) {
  test(`${surface}: F207 assign: the live tester radio runs ticket-meta live and moves the ticket to live testing`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': LIVE_BOARD, '/r/.skillator/team.md': LIVE_TEAM })
    w.answer = argv => argv.includes('live') ? ran('- [^] F3 — cart drawer [owner: @vidul] [live-tester: @asha] (testing: unit run)\n') : null
    await start($, clock)
    const pane = await mountPane($, surface)
    await select($, 'F3')
    await pane.press({ key: 'key:assign' })
    expect((await pane.find({ key: 'kind:live' }))?.text).toBe('( ) live tester')
    await $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element: 'kind:live', origin: { kind: 'person' } })
    expect((await pane.find({ key: 'kind:live' }))?.props.hotkey).toBe('l')
    await pane.press({ key: 'kind:live' })
    expect((await pane.find({ key: 'kind:live' }))?.text).toBe('(•) live tester')
    expect(await title(pane)).toBe('Assign F3 for live testing  Esc cancels')
    expect(await pane.find({ key: 'who:@vidul' })).toBeUndefined()
    await pane.press({ key: 'who:@asha' })
    expect((await pane.find({ key: 'runs' }))?.text).toBe('Runs    ticket-meta live F3 @asha')
    await pane.press({ key: 'go' })
    expect(w.runs.map(r => r.argv)).toEqual([['/bin/sh', META + '.sh', 'live', 'F3', '@asha']])
    expect(w.toasts[0]).toContain('✓ F3 now live testing, live tester @asha: cart drawer')
    formClosed(w)
    const b = await state($, 'board') as { tickets: { id: string; box: string; owner: string | null; liveTester?: string | null }[] }
    const f3 = b.tickets.find(t => t.id === 'F3')
    expect([f3?.box, f3?.owner, f3?.liveTester]).toEqual(['^', '@vidul', '@asha'])
    await pane.unmount()
  })
}
