import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock, Mounted, Plugin } from 'claude-code/testing'

// F81: `c` on the Tickets tab - ticket-meta reconcile's proposals as a form inside the
// ops-board pane (B5: no second pane); accept all / pick / none, each accepted row
// written by its ticket-meta subcommand (the mod writes no file), a refusal in the
// toast, then the board re-read.

const BOARD = `# Tickets

## Open

- [~] F3 — cart drawer keeps items on reload [owner: @vidul] (@cc-4ae496)
- [!] B2 — /orders 500s past page 3 (blocked: F1)
- [ ] B1 — button focus ring missing
- [~] B7 — pairing screen, needs an owner live look
- [~] F8 — sync worker
- [!] B9 — vendor SDK (blocked: the vendor fix)

## Closed

- [x] F1 — product grid on the home page
`
const PROPOSALS = `B2 [!] -> [ ]  blocked on F1, now done
B1 [ ] -> [~]  2 commits name it, newest abc1234
B7 [~] -> [c]  code landed in abc1235
F8 [~] -> [!]  RUN-0001 stage 1 failed
B9 [!] -> [!]  evidence unclear: blocked on 'the vendor fix', no ticket to check
`
const META = '/s/skills/tickets-zordon/scripts/ticket-meta'
const sh = (...a: string[]) => ['/bin/sh', META + '.sh', ...a]

type World = {
  files: Record<string, string>
  runs: (readonly string[])[]
  opens: { id: string; focus?: true; closeOnEscape?: true }[]
  closes: string[]
  toasts: string[]
  writes: string[]
  answer: (argv: readonly string[]) => ProcessRunResult | null | Promise<ProcessRunResult>
}
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, files: Record<string, string>): [World, MockClock] {
  const w: World = { files: { ...files, [META + '.sh']: '#!/bin/sh\n' }, runs: [], opens: [], closes: [], toasts: [], writes: [], answer: () => null }
  const at = (p: string) => w.files[p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { SKILLATOR_ROOT: '/s', PATH: '/bin' })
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
  on('process.run', async ($, e) => {
    if (e.argv.join(' ') === 'git config user.email') return { value: ran('vidul@ikran.in\n') }
    // F245: the board opening reads the Teams inbound mode (graph show) - a background read, as pending's is
    if (e.argv.some(a => /(pending|relay-morpheus)\.(sh|ps1)$/.test(a)) || e.argv.includes('--git-common-dir') || e.argv.includes('@{upstream}..HEAD')
      || (/team\.mjs$/.test(e.argv[1] ?? '') && e.argv[2] === 'graph' && e.argv[3] === 'show')) return { value: ran('', 1, 'not in this test') }
    w.runs.push(e.argv)
    return { value: (await w.answer(e.argv)) ?? ran('', 1, 'unexpected call') }
  })
  on('ui.open', ($, e) => { w.opens.push({ id: e.id, focus: e.focus, closeOnEscape: e.closeOnEscape }); return { value: { isPlaced: true as const } } })
  on('ui.close', ($, e) => { w.closes.push(e.id); return { value: undefined } })
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.focus', { plugin: '*' }, () => ({}))
  return [w, clock]
}

// Another plugin closing the pane stands for Esc (the same ui.close chain); peek reads state.
const PEEK: Plugin = {
  name: 'peek',
  register(on) {
    on('command.run', { command: 'close' }, async ($, e) => { await $.ui.close({ id: e.args }); return { text: 'closed' } })
    on('command.run', { command: 'peek' }, async ($) => ({ text: JSON.stringify((await $.state.get({ plugin: 'ops-board', key: 'reconcile' })).value ?? null) }))
  },
}
const WITH = { plugins: [PEEK], timeoutMs: 60_000 }
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 120 } }
const form = async ($: Engine) => JSON.parse((await $.command.run({ command: 'peek', args: '', ...RUN })).text ?? 'null') as unknown

const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]
const PROPS = { title: 'ops board', isFocused: true, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }

async function start($: Engine, clock: MockClock, surface: Surface): Promise<Mounted<Surface, 'Pane'>> {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
  return $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: PROPS })
}
const head = async (pane: Mounted<Surface, 'Pane'>, box: string) => (await pane.find({ key: 'head:' + box }))?.text

test('F185: the pane displays one draft and sends the exact edit, accept and reject decisions', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const data = { id: 'draft-id', revision: 'r1', type: 'B', title: 'Login crash', description: 'Repro', duplicates: ['B7'] }
  let queue = [data, { ...data, id: 'other', title: 'Other draft' }]
  w.answer = argv => {
    if (argv[2] !== 'intake') return null
    if (argv[3] === 'list') return ran(JSON.stringify(queue))
    if (argv[3] === 'edit') queue = [{ ...data, revision: 'r2', title: 'Crash after login' }, queue[1]!]
    if (argv[3] === 'accept') queue = queue.slice(1)
    return ran(argv[3] === 'accept' ? 'B10' : '{}')
  }
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:intake' })
  await clock.settle()
  expect(w.runs).toEqual([sh('intake', 'list')])
  expect(w.toasts).toEqual([])
  expect(w.opens.at(-1)).toEqual({ id: 'ops-board', focus: undefined, closeOnEscape: true })
  expect((await pane.find({ key: 'form:title' }))?.text).toBe('Intake draft')
  expect((await pane.find({ key: 'detail:0' }))?.text).toBe('Possible duplicates: B7')
  await pane.press({ key: 'intake:edit' })
  await pane.input({ key: 'intake:title', text: 'Crash after login', kind: 'change' })
  await pane.press({ key: 'intake:save' })
  await pane.press({ key: 'key:intake' })
  await pane.press({ key: 'intake:accept' })
  await pane.press({ key: 'key:intake' })
  await pane.press({ key: 'intake:reject' })
  expect(w.runs.filter(a => a[2] === 'intake' && a[3] !== 'list')).toEqual([
    sh('intake', 'edit', 'draft-id', 'r1', encodeURIComponent(JSON.stringify({ title: 'Crash after login', description: 'Repro' }))),
    sh('intake', 'accept', 'draft-id', 'r2'), sh('intake', 'reject', 'other', 'r1'),
  ])
  expect(w.writes).toEqual([])
  await pane.unmount()
})

test('Intake files are available while the approval queue is empty', WITH, async ($, on) => {
  const helper = '/s/skills/tickets-zordon/scripts/intake-files.mjs'
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/bin/node': 'node', [helper]: 'helper' })
  const path = '/r/example results.json'
  const folder = '/r/samples'
  w.answer = argv => {
    if (argv[1] === helper) {
      if (argv[2] === 'pick') return ran(JSON.stringify(argv[3] === 'folder' ? folder : path))
      return ran(JSON.stringify(folder + '/skillator-intake-fixture'))
    }
    if (argv[2] === 'intake') return ran('[]')
    return null
  }
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:intake' })
  expect((await pane.find({ key: 'form:title' }))?.text).toBe('Intake files')
  await pane.press({ key: 'intake:browse:folder' })
  await pane.press({ key: 'intake:samples' })
  await pane.press({ key: 'intake:browse:file' })
  await pane.press({ key: 'intake:import' })
  expect(w.runs).toEqual([
    sh('intake', 'list'),
    ['/bin/node', helper, 'pick', 'folder'],
    ['/bin/node', helper, 'samples', folder],
    ['/bin/node', helper, 'pick', 'file'],
    sh('intake', 'xml', path),
    sh('intake', 'list'),
  ])
  expect(w.writes).toEqual([])
  await pane.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: F81 c lists the proposals in the pane; Accept all runs each one's ticket-meta subcommand, then re-reads the board`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    w.answer = argv => {
      const a = argv.slice(2)
      if (a[0] === 'reconcile') return ran(PROPOSALS)
      if (a[0] === 'unblock') {
        w.files['/r/TICKETS.md'] = w.files['/r/TICKETS.md']!.replace('- [!] B2 — /orders 500s past page 3 (blocked: F1)', '- [ ] B2 — /orders 500s past page 3')
        return ran('- [ ] B2 — /orders 500s past page 3\n')
      }
      return ['start', 'coded', 'block'].includes(a[0]!) ? ran('- [x] ok\n') : null
    }
    const pane = await start($, clock, surface)
    expect((await pane.find({ key: 'key:reconcile' }))?.props.hotkey).toBe('c')
    expect(await head(pane, '!')).toMatch(/  2  ▸$/)
    await pane.press({ key: 'key:reconcile' })

    expect(w.runs).toEqual([sh('reconcile')])
    expect(w.opens.filter(o => o.id !== 'ops-board')).toEqual([])        // B5: the board itself, no second pane
    expect(w.opens.at(-1)).toEqual({ id: 'ops-board', focus: undefined, closeOnEscape: true })
    expect((await pane.find({ key: 'form:title' }))?.text).toBe('Reconcile tickets  Esc cancels')
    expect(await pane.find({ key: 'row:B1' })).toBeUndefined()           // the form in place of the Tickets view
    expect((await pane.find({ key: 'rec:B2' }))?.text).toBe('[ ] B2  ● blocked -> ● pending  blocked on F1, now done')
    expect((await pane.find({ key: 'rec:F8' }))?.text).toBe('[ ] F8  ● in progress -> ● blocked  RUN-0001 stage 1 failed')
    // evidence unclear: shown, kept, not a button
    expect((await pane.find({ key: 'rec:B9' }))?.type).not.toBe('Button')
    expect((await pane.find({ key: 'rec:B9' }))?.text).toBe("    B9  ● blocked  stays - evidence unclear: blocked on 'the vendor fix', no ticket to check")
    expect(await pane.find({ key: 'reconcile:picked' })).toBeUndefined()

    expect((await pane.find({ key: 'reconcile:all' }))?.props.hotkey).toBe('a')
    expect((await pane.find({ key: 'reconcile:none' }))?.props.hotkey).toBe('n')
    await pane.press({ key: 'rec:B1' })
    expect((await pane.find({ key: 'reconcile:picked' }))?.props.hotkey).toBe('p')
    await pane.press({ key: 'reconcile:all' })
    await clock.settle()
    expect(w.runs.slice(1)).toEqual([sh('unblock', 'B2'), sh('start', 'B1'),
      sh('coded', 'B7'), sh('block', 'F8', 'RUN-0001 stage 1 failed')])
    expect(w.toasts.at(-1)).toBe(['✓ reconcile: 4 of 4 applied', '✓ B2 now pending', '✓ B1 now in progress', '✓ B7 now coded', '✓ F8 now blocked'].join('\n'))
    expect(await form($)).toBeNull()
    expect(await pane.find({ key: 'form:title' })).toBeUndefined()
    expect(w.closes).toEqual([])
    // the board read again at once: B2 left the blocked group
    expect(await head(pane, '!')).toMatch(/  1  ▸$/)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: F81 pick applies only the rows picked; a refusal goes in the toast`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    w.answer = argv => argv[2] === 'reconcile' ? ran(PROPOSALS)
      : argv[2] === 'block' ? ran('', 1, 'ticket-meta: F8 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked\n') : null
    const pane = await start($, clock, surface)
    await pane.press({ key: 'key:reconcile' })
    await pane.press({ key: 'rec:F8' })
    expect((await pane.find({ key: 'rec:F8' }))?.text).toMatch(/^\[x\] F8 /)
    await pane.press({ key: 'rec:B1' })
    await pane.press({ key: 'rec:B1' })                                  // picked, then unpicked
    expect((await pane.find({ key: 'rec:B1' }))?.text).toMatch(/^\[ \] B1 /)
    expect(await form($)).toMatchObject({ picked: ['F8'] })
    expect((await pane.find({ key: 'reconcile:picked' }))?.text).toBe('Apply picked (1)')
    await pane.press({ key: 'reconcile:picked' })
    expect(w.runs.slice(1)).toEqual([sh('block', 'F8', 'RUN-0001 stage 1 failed')])
    expect(w.toasts.at(-1)).toBe('✗ reconcile: 0 of 1 applied\n✗ F8 refused: ticket-meta: F8 is [x] done - block is allowed from: [ ] pending, [~] in progress, [!] blocked')
    expect(await form($)).toBeNull()
    expect(w.writes).toEqual([])
    await pane.unmount()
  })

  test(`${surface}: F81 None and Esc close the form with nothing applied`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    w.answer = argv => argv[2] === 'reconcile' ? ran(PROPOSALS) : null
    const pane = await start($, clock, surface)
    await pane.press({ key: 'key:reconcile' })
    await pane.press({ key: 'rec:B2' })
    await pane.press({ key: 'reconcile:none' })
    expect(await form($)).toBeNull()
    expect(await pane.find({ key: 'key:reconcile' })).toBeDefined()
    await pane.press({ key: 'key:reconcile' })
    await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
    expect(await form($)).toBeNull()
    expect(w.closes).toEqual([])                                        // Esc cancels the form, the board stays
    expect(w.runs).toEqual([sh('reconcile'), sh('reconcile')])
    await pane.unmount()
  })
}

test('A280 a late reconcile answer never opens over another tab or form: a toast says it is ready', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  let open = () => {}
  let held = new Promise<void>(r => { open = r })
  w.answer = argv => argv[2] === 'reconcile' ? held.then(() => ran(PROPOSALS)) : null
  const pane = await start($, clock, 'terminal')
  for (const away of ['tab:health', 'key:team', 'closed', 'key:status']) {
    held = new Promise<void>(r => { open = r })
    const press = pane.press({ key: 'key:reconcile' })
    await clock.settle()
    expect(w.toasts.at(-1)).toBe('Checking the board against its evidence…')
    if (away === 'closed') await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
    else await pane.press({ key: away })
    const opens = w.opens.length
    open()
    await press
    await clock.settle()
    expect(await form($)).toBeNull()
    expect(w.toasts.at(-1)).toBe('ops board: reconcile: 4 tickets to change - press c on Tickets to see them')
    expect(w.opens.length).toBe(opens)                                  // a closed board stays closed
    if (away === 'tab:health') await pane.press({ key: 'tab:tickets' })
    if (away === 'key:team') await pane.press({ key: 'team:back' })
  }
  await pane.unmount()
})

test('A290 a Reconcile box that opens late takes no Accept all at once; a late one never covers, nor is covered by, intake', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  let open = () => {}
  const held = new Promise<void>(r => { open = r })
  w.answer = argv => argv[2] === 'reconcile' ? held.then(() => ran(PROPOSALS)) : argv[2] === 'intake' ? ran('[]') : ran('')
  const pane = await start($, clock, 'terminal')
  const press = pane.press({ key: 'key:reconcile' })
  await clock.advance(60_000)
  open()
  await press
  await clock.settle()
  await pane.press({ key: 'reconcile:all' })
  expect(w.toasts.at(-1)).toContain('opened just now - nothing written')
  expect(w.runs.some(a => a[2] === 'start')).toBe(false)
  await clock.advance(1500)
  await pane.press({ key: 'reconcile:all' })
  await clock.settle()
  expect(w.runs.some(a => a[2] === 'start')).toBe(true)
  let list = () => {}
  const listed = new Promise<void>(r => { list = r })
  w.answer = argv => argv[2] === 'reconcile' ? ran(PROPOSALS) : listed.then(() => ran('[]'))
  const intake = pane.press({ key: 'key:intake' })
  await clock.settle()
  await pane.press({ key: 'key:reconcile' })
  list()
  await intake
  await clock.settle()
  expect(w.toasts.at(-1)).toContain('intake not opened over another form')
  expect(await form($)).not.toBeNull()
  expect(await pane.find({ key: 'reconcile:all' })).toBeDefined()
  await pane.unmount()
})

test('A298 the last write of a slow Reconcile leaves a form opened meanwhile as it is', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  let done = () => {}
  const held = new Promise<void>(r => { done = r })
  w.answer = argv => argv[2] === 'reconcile' ? ran(PROPOSALS) : argv[2] === 'start' ? held.then(() => ran(''))
    : argv[2] === 'intake' ? ran(JSON.stringify([{ id: 'draft-id', revision: 'r1', type: 'B', title: 'Login crash', description: 'Repro', duplicates: [] }])) : null
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:reconcile' })
  await pane.press({ key: 'rec:B1' })
  const apply = pane.press({ key: 'reconcile:picked' })
  await clock.settle()
  await pane.press({ key: 'reconcile:none' })
  await pane.press({ key: 'key:intake' })
  await clock.settle()
  expect((await pane.find({ key: 'form:title' }))?.text).toBe('Intake draft')
  done()
  await apply
  await clock.settle()
  expect(w.toasts.at(-1)).toBe('✓ reconcile: 1 of 1 applied\n✓ B1 now in progress')
  expect((await pane.find({ key: 'form:title' }))?.text).toBe('Intake draft')
  await pane.unmount()
})

test('A305 a row applied without a check for updates says so', WITH, async ($, on) => {
  const un = 'board-fresh: origin/main unchecked (the fetch failed or took over 5 s) - the board is written as it is'
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  w.answer = argv => argv[2] === 'reconcile' ? ran(PROPOSALS) : argv[2] === 'start' ? ran('- [~] B1', 0, un + '\n') : null
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:reconcile' })
  await pane.press({ key: 'rec:B1' })
  await pane.press({ key: 'reconcile:picked' })
  await clock.settle()
  expect(w.toasts.at(-1)).toBe('✓ reconcile: 1 of 1 applied\n✓ B1 now in progress\n' + un)
  await pane.unmount()
})

test('B16 reconcile with only stays rows: a toast naming each row and why, no dead form', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  w.answer = () => ran("A157 [!] -> [!]  evidence unclear: blocked on 'x', no ticket to check\n")
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:reconcile' })
  expect(w.toasts.at(-1)).toBe("ops board: reconcile - nothing to change\nA157 stays - evidence unclear: blocked on 'x', no ticket to check")
  expect(await form($)).toBeNull()
  expect(await pane.find({ key: 'form:title' })).toBeUndefined()
  await pane.unmount()
})

test('F81 nothing to reconcile, or reconcile refused: a toast, no form',WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  let out = ran('no change: nothing to reconcile\n')
  w.answer = () => out
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:reconcile' })
  expect(w.toasts.at(-1)).toBe('ops board: reconcile - every [!] [ ] [~] row matches its evidence')
  expect(await form($)).toBeNull()
  out = ran('', 1, 'ticket-meta: no TICKETS.md at /r/TICKETS.md\n')
  await pane.press({ key: 'key:reconcile' })
  expect(w.toasts.at(-1)).toBe('✗ ticket-meta reconcile refused: ticket-meta: no TICKETS.md at /r/TICKETS.md')
  expect(await pane.find({ key: 'form:title' })).toBeUndefined()
  await pane.unmount()
})

for (const surface of SURFACES) test(`${surface}: F115 picked success applies once and refreshes immediately`, WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  w.answer = argv => {
    if (argv[2] === 'reconcile') return ran(PROPOSALS)
    if (argv[2] === 'unblock') {
      w.files['/r/TICKETS.md'] = BOARD.replace('- [!] B2', '- [ ] B2')
      return ran('unblocked B2')
    }
    return null
  }
  const pane = await start($, clock, surface)
  await pane.press({ key: 'key:reconcile' })
  await pane.press({ key: 'rec:B2' })
  expect((await pane.find({ key: 'reconcile:picked' }))?.props.hotkey).toBe('p')
  await pane.press({ key: 'reconcile:picked' })
  expect(w.runs).toEqual([sh('reconcile'), sh('unblock', 'B2')])
  expect(w.toasts.at(-1)).toBe('\u2713 reconcile: 1 of 1 applied\n\u2713 B2 now pending')
  expect(await form($)).toBeNull()
  expect(await head(pane, '!')).toMatch(/  1  \u25b8$/)
  await pane.unmount()
})
