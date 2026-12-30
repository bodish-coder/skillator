import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock, Plugin } from 'claude-code/testing'
import { INSIGHT_BOARD, TAGS_BOARD } from './fixtures'
import { HEX } from '../hooks/lib/board'
import { BUTTON_FG } from '../hooks/paint'
import { decideQuestionsPrompt } from '../hooks/lib/calls'
import { dayText, hueOf, isoDay } from '../hooks/lib/insights'

// The pane of mock `m-tickets`: one ticket per state, seven closed ones.
const OPEN = `# Tickets

## Open

- [~] F3 — cart drawer keeps items on reload [app: web] [owner: @vidul] (@cc-4ae496)
- [!] B2 — /orders 500s past page 3 [app: api] [by: @asha]
- [?] F2 — /orders endpoint returns the last 20 orders [app: api] [decide: @asha]
- [ ] F1 — product grid on the home page [app: web, ui] [by: @vidul, @asha]
- [ ] B1 — button focus ring missing [app: ui]
- [>] A4 — dark-mode tokens for packages/ui
`
const CLOSED = `
## Closed

- [x] B3 — login redirect loop
- [x] B4 — typo on the pricing page
- [x] B5 — footer overlaps on mobile
- [x] F4 — export button
- [x] F5 — search box
- [x] F6 — saved filters
- [-] B6 — old report layout
`
const BOARD = OPEN + CLOSED
const TEAM = '# Team\n\n- @vidul: Vidul@ikran.in\n- @asha: asha@example.com\n'

const PANE_ID = 'ops-board'
const PANE = { title: 'ops board', isFocused: true, bodyColumns: 54, placement: 'dock' as const,
  scroll: { offset: 0, bodyRows: 40 }, view: {} }

type File = { text: string; mtimeMs: number }
type World = {
  files: Record<string, File>
  placed?: boolean
  opens: { id: string; title?: string; focus?: true; closeOnEscape?: true }[]
  closes: string[]     // B56: closes the board let through
  scrolls: number
  offsets: number[]
  runs: (readonly string[])[]
  commands: string[]
  answer?: (argv: readonly string[]) => ProcessRunResult | null
}
const ran = (stdout: string, exitCode = 0): ProcessRunResult =>
  ({ exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

// The engine beneath the plugin: a repo at /r, its files, git's email, the pane opener.
// readErr: TICKETS.md is there (stat answers) but the engine refuses its read.
function world(on: On, files: Record<string, string>, placed = true, readErr?: string, env: Record<string, string> = {}): [World, MockClock] {
  const w: World = { files: {}, placed, opens: [], closes: [], scrolls: 0, offsets: [], runs: [], commands: [] }
  for (const [p, text] of Object.entries(files)) w.files[p] = { text, mtimeMs: 1000 }
  // The engine hands a hook the path resolved for this machine (C:\r\TICKETS.md on Windows).
  const at = (p: string) => w.files[p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, env)
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('command.register', ($, e) => { w.commands.push(e.name); return { value: { command: e.name } } })
  on('fs.stat', ($, e) => {
    const f = at(e.path)
    return f ? { value: { kind: 'file' as const, size: f.text.length, mtimeMs: f.mtimeMs, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: !!at(e.path) }))
  on('fs.read', ($, e) => {
    const f = at(e.path)
    if (readErr && f && e.path.endsWith('TICKETS.md')) return { deny: readErr }
    return f ? { value: f.text } : { deny: 'ENOENT ' + e.path }
  })
  on('process.run', ($, e) => {
    w.runs.push(e.argv)
    return { value: e.argv.join(' ') === 'git config user.email' ? ran('vidul@ikran.in\n') : w.answer?.(e.argv) ?? ran('', 1) }
  })
  on('ui.open', ($, e) => {
    w.opens.push({ id: e.id, title: e.title, focus: e.focus, ...(e.closeOnEscape ? { closeOnEscape: true as const } : {}) })
    return { value: w.placed ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'narrow: 100 columns, 144 needed' } }
  })
  on('ui.scroll', ($, e) => { w.scrolls++; w.offsets.push(e.offset); return {} })
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('ui.close', ($, e) => { w.closes.push(e.id); return { value: undefined } })
  return [w, clock]
}

async function start($: Engine, clock: MockClock) {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
}

// The test's `$` has no state noun: an inline plugin reads the pane's state back.
const PEEK: Plugin = {
  name: 'peek',
  register(on) {
    on('command.run', { command: 'peek' }, async ($, e) => {
      const v = e.args === 'selected' ? await $.state.get({ plugin: 'ops-board', key: 'selected' })
        : e.args === 'expanded' ? await $.state.get({ plugin: 'ops-board', key: 'expanded' })
        : e.args === 'narrow' ? await $.state.get({ plugin: 'ops-board', key: 'narrow' })
        : e.args === 'tab' ? await $.state.get({ plugin: 'ops-board', key: 'tab' })
        : e.args === 'openGroups' ? await $.state.get({ plugin: 'ops-board', key: 'openGroups' })
        : e.args === 'openRunIds' ? await $.state.get({ plugin: 'ops-board', key: 'openRunIds' })   // F282
        : e.args === 'filter' ? await $.state.get({ plugin: 'ops-board', key: 'filter' })   // F280
        : await $.state.get({ plugin: 'ops-board', key: 'me' })
      return { text: JSON.stringify(v.value ?? null) }
    })
  },
}
const WITH = { plugins: [PEEK] }
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 120 } }
const state = async ($: Engine, key: 'selected' | 'expanded' | 'narrow' | 'tab' | 'me' | 'openGroups' | 'openRunIds' | 'filter') =>
  JSON.parse((await $.command.run({ command: 'peek', args: key, ...RUN })).text ?? 'undefined') as unknown

const SURFACES = ['terminal', 'desktop'] as const

// A161 / F111 at 40 columns: the chrome grew on purpose (Log tab c9ad5c4, Prio tab 17ab8a0) and
// wraps to more rows, so a 14-row pane left one or two list rows; 16 keeps the list a list.
const ROWS = 16
for (const ascii of [false, true]) {
  test(`A161: wheel and page keys reach every expanded row with fixed chrome, ASCII ${ascii}`, WITH, async ($, on) => {
    const cap = ROWS + (ascii ? 1 : 0)
    const detailRows = Array.from({ length: 16 }, (_, i) => String(i).padStart(2, '0') + 'x'.repeat(34)).concat('LAST-DETAIL')
    const raw = detailRows.join(' ')
    const [, clock] = world(on, { '/r/TICKETS.md': `- [ ] F1 — ${raw}\n` }, true, undefined, ascii ? { SKILLATOR_ASCII: '1' } : {})
    await start($, clock)
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40, scroll: { offset: 0, bodyRows: cap } })
    await ui.press({ key: 'head: ' })
    await ui.press({ key: 'row:F1' })
    expect(await ui.find({ key: 'raw:F1' })).toBeDefined()
    const seen = new Set<string>()
    const collect = async () => {
      const detail = await ui.find({ key: 'raw:F1' })
      for (const child of detail?.children ?? []) seen.add(labelOf(child))
      expect(await frameRows(ui, 40)).toBeLessThanOrEqual(cap)
      for (const key of ['tabs', 'filters', 'count', 'keys']) expect(await ui.find({ key })).toBeDefined()
    }
    await collect()
    // The host clamps offset to zero because our rendered frame fits. by still carries the wheel distance.
    for (let i = 0; i < 25; i++) {
      await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by: 1, bodyRows: cap, contentRows: cap,
        origin: { kind: 'person' }, pointer: { column: 3, row: 6 } })
      await collect()
    }
    for (const line of detailRows) expect(seen.has('    ' + line), line).toBe(true)
    expect((await ui.find({ key: 'raw:F1' }))?.text).toContain('LAST-DETAIL')
    for (let i = 0; i < 8; i++) await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by: -cap, bodyRows: cap, contentRows: cap, origin: { kind: 'person' } })
    expect(await ui.find({ key: 'row:F1' })).toBeDefined()
    await ui.unmount()
  })

  test(`A161: PageDown reaches the last ticket without moving selection, ASCII ${ascii}`, WITH, async ($, on) => {
    const many = Array.from({ length: 30 }, (_, i) => `- [ ] F${i + 1} — ticket ${i + 1}`).join('\n')
    const [w, clock] = world(on, { '/r/TICKETS.md': many }, true, undefined, ascii ? { SKILLATOR_ASCII: '1' } : {})
    await start($, clock)
    // F306b: the Orchestrator tab adds one more tab-wrap row in ASCII at 40 cols; give the
    // viewport that one extra row so the fixed-chrome paging invariant holds as before.
    const cap = ROWS + (ascii ? 1 : 0)
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40, scroll: { offset: 0, bodyRows: cap } })
    await ui.press({ key: 'head: ' })
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F1', origin: { kind: 'person' } })
    const seen = new Set(await rowKeys(ui))
    for (let i = 0; i < 16; i++) {   // F280: notice row - one list row fewer per page, more pages to reach F30
      await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by: cap, bodyRows: cap, contentRows: cap, origin: { kind: 'person' } })
      for (const key of await rowKeys(ui)) seen.add(key)
      expect(await frameRows(ui, 40)).toBeLessThanOrEqual(cap)
    }
    expect(await ui.find({ key: 'row:F30' })).toBeDefined()
    expect(seen.size).toBe(30)
    expect(await state($, 'selected')).toBe('F1')
    expect(w.offsets.every(offset => offset === 0)).toBe(true)
    await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by: 1, bodyRows: cap, contentRows: cap, origin: { kind: 'person' } })
    expect(await state($, 'selected')).toBe('F2')
    expect(await ui.find({ key: 'row:F2' })).toBeDefined()
    await ui.press({ key: 'key:assign' })
    expect((await ui.find({ key: 'form:title' }))?.text).toContain('Assign F2')
    const before = w.scrolls
    await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 2, by: cap, bodyRows: cap, contentRows: cap + 2, origin: { kind: 'person' } })
    expect(w.scrolls).toBe(before + 1)
    expect(w.offsets.at(-1)).toBe(2)
    await ui.press({ key: 'cancel' })
    expect(await ui.find({ key: 'row:F2' })).toBeDefined()
    await ui.unmount()
  })
}

const mountPane = ($: Engine, surface: (typeof SURFACES)[number], props = PANE) =>
  $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: PANE_ID, props })

const texts = async (ui: { findAll: (q: { type?: string; key?: string }) => Promise<{ key: string | undefined; text: string }[]> }) =>
  (await ui.findAll({ type: 'Text' })).map(t => t.text)

// F61: every group starts collapsed. The group headers, as drawn; openAll presses each
// collapsed one open, as a person clicking down the list would.
type Ui = { findAll: (q: { type?: string }) => Promise<{ key: string | undefined; text: string }[]>; press: (q: { key: string }) => Promise<unknown> }
const heads = async (ui: Ui) => (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('head:') && b.key !== 'head:assigned' && b.key !== 'head:decide').map(b => b.text.replace(/^[▌▏] /, ''))
const userHeads = async (ui: Ui) => (await ui.findAll({ type: 'Button' })).filter(b => b.key === 'head:assigned' || b.key === 'head:decide').map(b => b.text.replace(/^[▌▏] /, ''))
// F180: the personal sections (`▸ Assigned (1)`) start collapsed too
async function openAll(ui: Ui) {
  for (const b of (await ui.findAll({ type: 'Button' })).filter(x => x.key?.startsWith('head:') && (/ (▸|\+)$/.test(x.text) || /^(?:[▌▏] )?[▸>] /.test(x.text))))
    await ui.press({ key: b.key! })
}
const rowKeys = async (ui: Ui) => (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('row:')).map(b => b.key)

const everyText = async (ui: Ui) => [...await ui.findAll({ type: 'Text' }), ...await ui.findAll({ type: 'Button' })]
// Measure the mounted primitives, including hotkey labels and Box gaps, not the model.
type Drawn = { type?: string; props?: { label?: string; hotkey?: string }; children?: unknown[] }
const labelOf = (el: unknown): string => typeof el === 'string' ? el : el && typeof el === 'object'
  ? (el as Drawn).props?.label ?? ((el as Drawn).children ?? []).map(labelOf).join('') : ''
async function frameRows(ui: Awaited<ReturnType<typeof mountPane>>, cols: number) {
  let height = 3 // filters and the two gaps
  for (const key of ['tabs', 'count', 'keys']) {
    const box = (await ui.find({ key }))!
    let used = 0, rows = 1
    for (const child of box.children) {
      const width = labelOf(child).length + ((child as Drawn).props?.hotkey ? 3 : 0)
      const gap = used ? Number(box.props.gap ?? 0) : 0
      if (used && used + gap + width > cols) { rows++; used = width }
      else used += gap + width
    }
    height += rows
  }
  height += (await ui.findAll({ type: 'Button' })).filter(b => /^(head|row):/.test(b.key ?? '')).length
  for (const box of await ui.findAll({ type: 'Box' })) {
    if (/^(chips|more):/.test(box.key ?? '')) height++
    if (box.key?.startsWith('raw:')) height += box.children.length
  }
  return height
}
for (const cols of [40, 60, 80, 120]) {
  for (const ascii of [false, true]) {
    test(`F111: frame ${cols} columns, ASCII ${ascii}: labels fit, actions remain, list yields`, WITH, async ($, on) => {
      const many = OPEN + Array.from({ length: 40 }, (_, i) => `- [ ] F${i + 10} — pending ticket number ${i + 10}`).join('\n') + CLOSED
      const [, clock] = world(on, { '/r/TICKETS.md': many, '/r/.skillator/team.md': TEAM }, true, undefined, ascii ? { SKILLATOR_ASCII: '1' } : {})
      await start($, clock)
      // F280: notice row - the fixture's rows lack tags, one more chrome row at 60.
      // F306b: a 13th tab (Orchestrator) adds one more tab-wrap row in ASCII mode at 40/60 cols.
      const rows = (cols === 40 ? ROWS : cols === 60 ? 15 : 14) + (ascii && cols <= 60 ? 1 : 0)
      const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: cols, scroll: { offset: 0, bodyRows: rows } })
      await ui.press({ key: 'head:~' })
      for (const el of await everyText(ui)) {
        expect(el.text.length, el.key ?? el.text).toBeLessThanOrEqual(cols)
        if (ascii) expect([...el.text].filter(c => c.charCodeAt(0) > 127), el.key ?? el.text).toEqual([])
      }
      const all = (await everyText(ui)).map(e => e.text).join('\n')
      for (const label of ['move', 'assign', 'decide', 'filter', 'done', 'team', 'reconcile', 'refresh']) expect(all).toContain(label)
      for (const id of ['tickets', 'runs', 'health', 'messages', 'explorer', 'run']) expect(await ui.find({ key: 'tab:' + id })).toBeDefined()
      expect((await ui.find({ key: 'count' }))?.props.flexWrap).toBe('wrap')
      expect((await ui.find({ key: 'tab:tickets' }))?.text).toBe(ascii ? '[Tickets]' : '● Tickets')
      expect((await ui.find({ key: 'row:F3' }))?.text).toMatch(ascii ? /^  wip  F3 / : /^▌  F3 /)
      expect((await heads(ui))[0]).toBe(ascii ? 'IN PROGRESS (1)' : 'IN PROGRESS  1')
      // Move to Pending, then open it: a long list must reserve the footer at every width.
      await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'head: ', origin: { kind: 'person' } })
      expect(await state($, 'selected')).toBe('head: ')
      expect(await ui.find({ key: 'head: ' })).toBeDefined()
      await ui.press({ key: 'head: ' })
      expect(await state($, 'openGroups')).toContain(' ')
      expect((await ui.find({ key: 'more:down' }))?.text).toMatch(ascii ? /^  \.\.\. \d+ more rows v$/ : /^  … \d+ more rows ↓$/)
      expect((await rowKeys(ui)).length).toBeLessThanOrEqual(rows)
      expect(await frameRows(ui, cols)).toBeLessThanOrEqual(rows)
      await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F20', origin: { kind: 'person' } })
      expect(await ui.find({ key: 'row:F20' })).toBeDefined()
      expect(await ui.find({ key: 'more:up' })).toBeDefined()
      await ui.press({ key: 'row:F20' })
      expect(await frameRows(ui, cols)).toBeLessThanOrEqual(rows)
      expect(await ui.find({ key: 'row:F20' })).toBeDefined()
      await ui.unmount()
    })
  }
}
test('F111: selected full-width bar and owner from 56 columns', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  for (const cols of [40, 60]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: cols })
    if (!(await ui.find({ key: 'row:F3' }))) await ui.press({ key: 'head:~' })
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'head:~', origin: { kind: 'person' } })
    if (cols >= 56) {
      const unselected = (await ui.find({ key: 'row:F3' }))!
      expect(unselected.text.length).toBe(cols)
      expect(unselected.text.endsWith('@vidul')).toBe(true)
      expect((await ui.findAll({ type: 'Text' })).some(t => t.text === '@vidul' && t.props.dimColor === true)).toBe(true)
    }
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F3', origin: { kind: 'person' } })
    const row = await ui.find({ key: 'row:F3' })
    expect((row?.text.length ?? 0) + 3).toBe(cols)
    expect(row?.text.includes('@vidul')).toBe(cols >= 56)
    expect(row?.children.some(c => (c as { props?: { inverse?: boolean } }).props?.inverse)).toBe(true)
    await ui.unmount()
  }
})
test('A251: a P-chipped row keeps its owner at 56 columns', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '- [~] F3 — cart drawer [owner: @vidul] [priority: P1]\n' })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 56 })
  if (!(await ui.find({ key: 'row:F3' }))) await ui.press({ key: 'head:~' })
  const row = (await ui.find({ key: 'row:F3' }))!
  expect(row.text.length).toBe(56)
  expect(row.text.endsWith('@vidul')).toBe(true)
  await ui.unmount()
})
for (const cols of [40, 60, 80, 120]) {
  for (const ascii of [false, true]) {
    test(`F111: long owner stays within ${cols} columns, ASCII ${ascii}, selected and unselected`, WITH, async ($, on) => {
      const owner = '@' + 'a'.repeat(80)
      const [, clock] = world(on, { '/r/TICKETS.md': `- [~] F1 — bounded title [owner: ${owner}]\n` }, true, undefined, ascii ? { SKILLATOR_ASCII: '1' } : {})
      await start($, clock)
      const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: cols })
      await ui.press({ key: 'head:~' })
      for (const selected of [false, true, false]) {
        await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: selected ? 'row:F1' : 'head:~', origin: { kind: 'person' } })
        const row = (await ui.find({ key: 'row:F1' }))!
        expect(row.text.length).toBeLessThanOrEqual(cols)
        expect(row.text).toContain('F1')
        if (selected) expect(row.text.length + 3).toBe(cols)
        for (const el of await everyText(ui)) expect(el.text.length, el.key ?? el.text).toBeLessThanOrEqual(cols)
      }
      await ui.unmount()
    })
  }
}
test('F111: /ops ascii toggles, stores and restores the glyph set', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'ascii', ...RUN })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect((await ui.find({ key: 'tab:tickets' }))?.text).toBe('[Tickets]')
  await $.command.run({ command: 'ops', args: 'ascii', ...RUN })
  expect((await ui.find({ key: 'tab:tickets' }))?.text).toBe('● Tickets')
  await start($, clock)
  expect((await ui.find({ key: 'tab:tickets' }))?.text).toBe('● Tickets')
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: rows grouped by state, coloured dots, chips and the count line`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const ui = await mountPane($, surface)
    await openAll(ui)

    expect((await ui.find({ key: 'row:F3' }))?.text).toMatch(/^▌  F3  cart drawer/)
    expect(await heads(ui)).toEqual(['IN PROGRESS  1', 'BLOCKED  1', 'DECIDE  1', 'PENDING  2', 'DEFERRED  1'])
    expect(await rowKeys(ui)).toEqual(['row:F3', 'row:B2', 'row:F2', 'row:F1', 'row:B1', 'row:A4'])
    // State is colour, not a bracket code: the head and the dot share it.
    const dot = async (id: string) => ((await ui.find({ key: 'row:' + id }))!.children
      .find(c => (c as { children?: unknown[] }).children?.[0] === '▌ ') as { props: { color?: string } }).props.color
    const head = async (box: string) => ((await ui.find({ key: 'head:' + box }))!.children[0] as { props: { color?: string } }).props.color
    expect(await dot('F3')).toBeDefined()
    expect(await head('~')).toBe(await dot('F3'))
    expect(await head('?')).toBe(await dot('F2'))
    expect(await dot('B2')).not.toBe(await dot('F3'))
    expect(await ui.find({ type: 'Button', text: /\[~\]/ })).toBeUndefined()
    // chips; the Decided button only on a ticket waiting on a decision. F286: a collapsed row is one line -
    // its chip line shows once expanded; a [?] ticket with a decide tag keeps it (the Decided button)
    expect(await ui.find({ key: 'chips:F3' })).toBeUndefined()
    expect(await ui.find({ key: 'chips:F1' })).toBeUndefined()
    expect(await ui.find({ key: 'decided:F2' })).toBeDefined()
    expect(await ui.find({ key: 'decided:F1' })).toBeUndefined()
    // F170: the decide: chip is F168's decision pink; other chip keys stay violet
    const chipKey = async (k: string) => (await ui.findAll({ type: 'Text' })).find(t => t.text === k)?.props.color
    expect(await chipKey('decide:')).toBe('autoAccept')
    await ui.press({ key: 'row:F3' })
    expect((await ui.find({ key: 'chips:F3' }))?.text).toBe('    app:web  owner:@vidul  @cc-4ae496')
    expect(await chipKey('owner:')).toBe('permission')
    await ui.press({ key: 'row:F1' })
    expect(await ui.find({ key: 'chips:F3' })).toBeUndefined()
    expect((await ui.find({ key: 'chips:F1' }))?.text).toBe('    app:web app:ui  by:@vidul @asha')
    expect(await ui.find({ key: 'decided:F1' })).toBeUndefined()
    await ui.press({ key: 'row:F1' })
    expect((await ui.find({ key: 'count' }))?.text).toBe('5 open●1●1●1●2●1· 7 done hidden')
    for (const k of ['key:assign', 'key:decide', 'key:filter', 'key:done', 'key:status', 'key:help', 'tab:tickets', 'tab:runs', 'tab:health'])
      expect(await ui.find({ key: k }), k).toBeDefined()
    expect(await ui.find({ key: 'tab:workflows' })).toBeUndefined()      // F76: a section of Runs now
    expect((await ui.find({ key: 'key:filter' }))?.props.hotkey).toBe('f')
    expect((await ui.find({ key: 'key:done' }))?.props.hotkey).toBe('x')
    await ui.unmount()
  })

  test(`${surface}: a board that is there but will not load names the error, never "no TICKETS.md"`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD }, true, 'read budget exceeded')
    await start($, clock)
    const ui = await mountPane($, surface)
    const all = (await texts(ui)).join('\n')
    expect(all).not.toContain('no TICKETS.md')
    expect(all).toContain('read budget exceeded')
    expect(all).toContain('/archive-zordon')
    await ui.unmount()
  })

  test(`${surface}: x shows the closed groups, f opens the filters, app:api leaves B2 and F2`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const ui = await mountPane($, surface)

    await openAll(ui)
    await ui.press({ key: 'key:done' })
    expect((await ui.find({ key: 'head:x' }))?.text).toBe('▏ DONE  6  ▸')
    expect((await ui.find({ key: 'head:-' }))?.text).toBe('▏ CANCELLED  1  ▸')
    expect((await ui.find({ key: 'count' }))?.text).toBe('5 open●1●1●1●2●1·●6●1closed')
    await ui.press({ key: 'key:done' })
    expect(await ui.find({ key: 'head:x' })).toBeUndefined()

    expect(await ui.find({ key: 'sel:app' })).toBeUndefined()
    await ui.press({ key: 'key:filter' })
    await ui.select({ key: 'sel:app', value: 'api' })
    const rows = (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('row:')).map(b => b.key)
    expect(rows).toEqual(['row:B2', 'row:F2'])
    // 5 open (deferred A4 not among them): 2 match, 3 hidden - agrees with "5 open".
    expect((await ui.find({ key: 'count' }))?.text).toBe('2 open match · 3 hidden by filter')

    await ui.select({ key: 'sel:who', value: '@vidul' })
    expect((await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('row:'))).toHaveLength(0)
    await ui.select({ key: 'sel:app', value: 'all' })
    const mine = (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('row:')).map(b => b.key)
    expect(mine).toEqual(['row:assigned:F3', 'row:F3', 'row:F1'])
    await ui.unmount()
  })

  test(`${surface}: Docs filters tickets to documentation`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD + '\n## Documentation\n- [ ] D2 — Analysis recorded [Findings](docs/findings.md)\n' })
    await start($, clock)
    const ui = await mountPane($, surface, { ...PANE, bodyColumns: 100 })
    expect((await ui.find({ key: 'filter:documentation' }))?.text).toBe('Docs')
    await ui.press({ key: 'filter:documentation' })
    expect((await ui.find({ key: 'key:only' }))?.text).toBe('only Documentation')
    expect((await ui.find({ key: 'head: ' }))?.text).toContain('PENDING  1')
    expect(await ui.find({ key: 'head:~' })).toBeUndefined()
    await ui.press({ key: 'head: ' })
    expect((await ui.find({ key: 'row:D2' }))?.text).toContain('D2')
    await ui.press({ key: 'key:only' })
    expect(await ui.find({ key: 'head:~' })).toBeDefined()
    await ui.unmount()
  })

  // B57: the closed filter row's parts are buttons - app and who open the filter, mine and done toggle
  test(`${surface}: B57 the closed filter row's app, who, mine and done are pressable`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const ui = await mountPane($, surface, { ...PANE, bodyColumns: 100 })
    const label = async (k: string) => (await ui.find({ key: k }))?.text
    expect(await label('filter:done')).toBe('[ ] done')
    await ui.press({ key: 'filter:done' })
    expect(await label('filter:done')).toBe('[x] done')
    expect(await ui.find({ key: 'head:x' })).toBeDefined()   // the done groups show, as x does
    await ui.press({ key: 'filter:done' })
    expect(await label('filter:mine')).toBe('[ ] mine')
    await ui.press({ key: 'filter:mine' })
    expect(await label('filter:mine')).toBe('[x] mine')
    expect(await label('filter:who')).toBe('who me ▾')
    await ui.press({ key: 'filter:mine' })
    expect(await label('filter:app')).toBe('app all ▾')
    expect(await ui.find({ key: 'sel:app' })).toBeUndefined()
    await ui.press({ key: 'filter:app' })
    expect(await ui.find({ key: 'sel:app' })).toBeDefined()   // the filter opens on its Selects
    await ui.press({ key: 'key:filter' })                      // f closes it again
    expect(await ui.find({ key: 'sel:who' })).toBeUndefined()
    await ui.press({ key: 'filter:who' })
    expect(await ui.find({ key: 'sel:who' })).toBeDefined()
    await ui.unmount()
  })

  // F249: Decided is y, leaving v available to reset the view on a decidable row.
  test(`${surface}: F249 on a decidable selected row y marks Decided and v resets the view`, WITH, async ($, on) => {
    const [w, clock] = world(on, {
      '/r/TICKETS.md': BOARD,
      '/r/.skillator/team.md': TEAM,
      '/s/skills/tickets-zordon/scripts/ticket-meta.sh': '#!/bin/sh\n',
    }, true, undefined, { SKILLATOR_ROOT: '/s' })
    w.answer = argv => argv.slice(-2).join(' ') === 'decided F2'
      ? ran('- [ ] F2 — /orders endpoint returns the last 20 orders [app: api]\n')
      : null
    await start($, clock)
    const ui = await mountPane($, surface, { ...PANE, bodyColumns: 100 })
    await ui.press({ key: 'filter:done' })
    await openAll(ui)
    await ui.press({ key: 'row:F2' })
    const byHotkey = async (h: string) => (await ui.findAll({ type: 'Button' })).filter(b => b.props.hotkey === h)
    expect((await byHotkey('y')).map(b => b.key)).toEqual(['decided:F2'])
    expect((await byHotkey('v')).map(b => b.key)).toEqual(['key:reset'])
    await ui.press({ key: 'decided:F2' })
    expect(w.runs.filter(argv => argv.slice(-2).join(' ') === 'decided F2')).toHaveLength(1)
    await ui.press({ key: 'key:reset' })
    expect(await ui.find({ key: 'key:reset' })).toBeUndefined()
    await ui.unmount()
  })

  // F248: v (reset view) puts grouping, filters, picker and selection back to the default
  test(`${surface}: F248 reset view - key:reset (v) shows only off-default and restores the default view`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    await start($, clock)
    const ui = await mountPane($, surface, { ...PANE, bodyColumns: 100 })
    const label = async (k: string) => (await ui.find({ key: k }))?.text
    expect(await ui.find({ key: 'key:reset' })).toBeUndefined()   // default view: nothing to reset
    await ui.press({ key: 'filter:done' })
    await ui.press({ key: 'filter:mine' })
    await ui.press({ key: 'key:group-priority' })
    await ui.press({ key: 'filter:app' })
    expect((await ui.find({ key: 'key:group-priority' }))?.props.variant).toBe('primary')
    expect(await label('filter:done')).toBeUndefined()            // the filter is open on its Selects
    await ui.press({ key: 'key:filter' })
    expect(await label('filter:done')).toBe('[x] done')
    expect((await ui.find({ key: 'key:group-priority' }))?.props.variant).toBe('primary')
    expect((await ui.find({ key: 'key:reset' }))?.props.hotkey).toBe('v')
    expect(await label('key:reset')).toBe('reset view')
    await ui.press({ key: 'key:reset' })
    expect(await label('filter:done')).toBe('[ ] done')
    expect(await label('filter:mine')).toBe('[ ] mine')
    expect(await label('filter:app')).toBe('app all ▾')
    expect((await ui.find({ key: 'key:group-state' }))?.props.variant).toBe('primary')
    expect(await ui.find({ key: 'sel:app' })).toBeUndefined()
    expect(await ui.find({ key: 'key:reset' })).toBeUndefined()
    expect(await state($, 'selected')).toBeNull()
    await ui.unmount()
  })

  test(`${surface}: no team file - no who or mine filter`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const ui = await mountPane($, surface)
    await ui.press({ key: 'key:filter' })
    expect(await ui.find({ key: 'sel:app' })).toBeDefined()
    expect(await ui.find({ key: 'sel:who' })).toBeUndefined()
    expect(await ui.find({ key: 'key:mine' })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: arrows move the selection, the window stays; focus and enter`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const ui = await mountPane($, surface)
    await openAll(ui)
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F3', origin: { kind: 'person' } })
    const arrow = (by: number) => $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: Math.max(0, by), by,
      bodyRows: 40, contentRows: 30, origin: { kind: 'person' } })

    await arrow(1)                                        // F3 -> the BLOCKED header -> B2
    expect(await state($, 'selected')).toBe('head:!')
    await arrow(1)
    expect(await state($, 'selected')).toBe('B2')
    expect(w.scrolls).toBe(0)
    await arrow(1)
    await arrow(-1)
    expect(await state($, 'selected')).toBe('B2')
    expect(w.scrolls).toBe(0)
    // the selected row is drawn inverted
    expect((await ui.find({ key: 'row:B2' }))?.children.some(c => (c as { props?: { inverse?: boolean } }).props?.inverse)).toBe(true)
    // a wheel tick moves the list without moving the fixed chrome
    await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 1, by: 1, bodyRows: 10, contentRows: 30,
      origin: { kind: 'person' }, pointer: { column: 3, row: 2 } })
    expect(w.scrolls).toBe(0)

    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F1', origin: { kind: 'person' } })
    expect(await state($, 'selected')).toBe('F1')

    await ui.press({ key: 'row:F1' })
    expect(await state($, 'expanded')).toBe('F1')
    expect((await ui.find({ key: 'raw:F1' }))?.text).toBe('    product grid on the home page')
    await ui.press({ key: 'row:F1' })
    expect(await state($, 'expanded')).toBeNull()
    await ui.unmount()
  })

  test(`${surface}: an arrow past the window moves it to keep the selection in view`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const setup = await mountPane($, surface)
    await openAll(setup)
    await setup.unmount()
    const ui = await mountPane($, surface, { ...PANE, scroll: { offset: 0, bodyRows: 14 } })
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:F3', origin: { kind: 'person' } })
    const arrow = (by: number) => $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 1, by,
      bodyRows: 14, contentRows: 14, origin: { kind: 'person' } })
    await arrow(1)
    await arrow(1)
    // The list follows the selection while the host window remains on its chrome.
    expect(await state($, 'selected')).toBe('B2')
    expect(await ui.find({ key: 'row:B2' })).toBeDefined()
    expect(w.scrolls).toBe(0)
    const before = w.scrolls
    for (let i = 0; i < 5; i++) await arrow(1)            // the DECIDE header, F2, the PENDING header, F1, B1
    expect(await state($, 'selected')).toBe('B1')
    expect(w.scrolls).toBe(before)
    expect(await ui.find({ key: 'row:B1' })).toBeDefined()
    expect(await frameRows(ui, PANE.bodyColumns)).toBeLessThanOrEqual(14)
    await ui.unmount()
  })

  test(`${surface}: a board edit shows within one 2 s poll`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const ui = await mountPane($, surface)
    await openAll(ui)
    expect(await ui.find({ key: 'row:F9' })).toBeUndefined()
    w.files['/r/TICKETS.md'] = { text: OPEN + '- [ ] F9 — a new ticket\n' + CLOSED, mtimeMs: 5000 }
    await clock.advance(2000)
    expect((await ui.find({ key: 'row:F9' }))?.text).toMatch(/^▌  F9  a new ticket/)
    await ui.unmount()
  })

  test(`${surface}: tabs switch; Runs and Health draw their own bodies`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
    await start($, clock)
    const ui = await mountPane($, surface)
    await openAll(ui)
    expect((await ui.find({ key: 'tab:tickets' }))?.props.variant).toBe('primary')
    await ui.press({ key: 'tab:health' })
    expect(await state($, 'tab')).toBe('health')
    expect(await ui.find({ key: 'row:F3' })).toBeUndefined()
    expect((await ui.find({ key: 'tab:health' }))?.props.variant).toBe('primary')
    expect((await ui.find({ key: 'h:usage' }))?.text).toBe('USAGE')
    await ui.press({ key: 'tab:runs' })
    expect(await state($, 'tab')).toBe('runs')
    expect(await ui.find({ key: 'h:usage' })).toBeUndefined()
    await ui.press({ key: 'tab:tickets' })
    // F202: back on Tickets from another tab every group is collapsed again
    expect(await ui.find({ key: 'row:F3' })).toBeUndefined()
    expect(await ui.find({ key: 'head:~' })).toBeDefined()
    await ui.unmount()
  })
}

test('open counts [ ] [~] [%] [!] [?] only; deferred keeps its own dim dot after them', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '- [>] A4 — later\n- [>] A5 — later too\n- [ ] F1 — now\n' })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  const count = (await ui.find({ key: 'count' }))!
  expect(count.text).toBe('1 open●1●2')
  type El = { props?: { color?: string }; children?: unknown[] }
  const all = (c: unknown): El[] => (c && typeof c === 'object' ? [c as El, ...((c as El).children ?? []).flatMap(all)] : [])
  const dots = count.children.flatMap(all).filter(c => typeof c.children?.[0] === 'string'
    && (c.children[0] as string).startsWith('●')) as { props: { color?: string }; children: string[] }[]
  expect(dots.map(d => d.children[0])).toEqual(['●1', '●2'])
  expect(dots[1]!.props.color).toBe('inactive')            // deferred is drawn dim
  expect(dots[0]!.props.color).not.toBe('inactive')
  await ui.unmount()
})

// F62: [%] testing is its own group between In progress and Blocked, open, drawn in suggestion.
// F218: no Verified group - a legacy [v] row joins Testing; its [verified:] tag stays off the title.
test('Testing is its own open group in its colour; a legacy [v] joins it, no Verified group', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '- [!] B1 — stuck\n- [%] F7 — built thing (testing: owner live check)\n- [~] F8 — working\n- [ ] F9 — later\n- [v] F10 — checked [verified: PASS 2026-11-30]\n- [x] F11 — done\n' })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await openAll(ui)
  expect(await heads(ui)).toEqual(['IN PROGRESS  1', 'DEV TESTING  2', 'BLOCKED  1', 'PENDING  1'])
  expect((await ui.find({ key: 'row:F7' }))?.text).toMatch(/^▌  F7  built thing/)
  expect(((await ui.find({ key: 'head:%' }))!.children[0] as { props: { color?: string } }).props.color).toBe(HEX.cyan)
  expect((await ui.find({ key: 'row:F10' }))?.text).toMatch(/^▌  F10  checked/)
  expect((await ui.find({ key: 'row:F10' }))?.text).not.toContain('[verified')
  expect(await ui.find({ key: 'head:v' })).toBeUndefined()
  expect((await ui.find({ key: 'count' }))!.text).toBe('5 open●1●2●1●1· 1 done hidden')
  await ui.unmount()
})

test('the key line names t team', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect((await ui.find({ key: 'keys' }))?.text).toContain('team')
  expect((await ui.find({ key: 'key:team' }))?.props.hotkey).toBe('t')
  await ui.unmount()
})

test('long titles are cut to the pane with an ellipsis', WITH, async ($, on) => {
  const long = '- [ ] F7 — ' + 'a very long title that goes on '.repeat(4) + '\n'
  const [, clock] = world(on, { '/r/TICKETS.md': OPEN + long })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await openAll(ui)
  const row = (await ui.find({ key: 'row:F7' }))!.text
  expect(row.length).toBeLessThanOrEqual(54)
  expect(row).toEndWith('…')
  await ui.unmount()
})

test('no board: the pane says so', WITH, async ($, on) => {
  const [, clock] = world(on, {})
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect(await ui.find({ type: 'Text', text: /TICKETS\.md/ })).toBeDefined()
  expect(await ui.find({ key: 'row:F3' })).toBeUndefined()
  await ui.unmount()
})

test('session.start registers /ops, loads me from git and the team file, opens the pane', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  expect(w.commands).toContain('ops')
  expect(w.opens[0]).toEqual({ id: 'ops-board', title: 'ops board', focus: undefined })
  expect(w.runs).toContainEqual(['git', 'config', 'user.email'])
  expect(await state($, 'me')).toBe('@vidul')
  expect(await state($, 'narrow')).toBe(false)
})

test('an unasked open left unplaced sets narrow; /ops opens it and clears narrow', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD }, false)
  await start($, clock)
  expect(await state($, 'narrow')).toBe(true)
  w.placed = true
  const out = await $.command.run({ command: 'ops', args: '', ...RUN })
  expect(out.text).toBe('ops board opened.')
  expect(w.opens).toHaveLength(2)
  expect(await state($, 'narrow')).toBe(false)
})

test('/ops runs switches the tab; an unknown word says how to use it', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const run = (args: string) => $.command.run({ command: 'ops', args, ...RUN })
  expect((await run('runs')).text).toBe('ops board opened on Workflows, Runs open.')   // F76: runs is an alias
  expect(await state($, 'tab')).toBe('runs')
  expect((await run('bogus')).text).toBe('usage: /ops [tickets|workflows|health|messages|peers|orchestrator|explorer|build|log|help|dashboard|setup|docs|resume [force]|watchdog on|watchdog off|watchdog status] - runs and agents open Workflows too, run opens Build, guide opens Help;'
    + ' resume force releases the hold whatever the reading and mutes memory red until it reads green once (watchdog on unmutes)')
})

test('Docs is a dedicated tab with an action for each artifact and archived documentation', WITH, async ($, on) => {
  const [, clock] = world(on, {
    '/r/TICKETS.md': BOARD + '\n- [ ] D1 — Research [Notes](docs/notes.md) [Report](docs/report.html)\n',
    '/r/TICKETS-archive.md': '- [x] D2 — Archived decision [Brief](docs/brief.md)\n',
  })
  await start($, clock)
  const ui = await mountPane($, 'desktop', { ...PANE, bodyColumns: 100 })
  expect(await ui.find({ key: 'tab:docs' })).toBeDefined()
  expect((await $.command.run({ command: 'ops', args: 'docs', ...RUN })).text).toBe('ops board opened on Docs.')
  expect((await ui.find({ key: 'tab:docs' }))?.props.variant).toBe('primary')
  expect((await ui.find({ key: 'doc:open:D1:docs/notes.md' }))?.text).toContain('Open Notes')
  expect((await ui.find({ key: 'doc:open:D1:docs/report.html' }))?.text).toContain('Open Report')
  expect((await ui.find({ key: 'doc:open:D2:docs/brief.md' }))?.text).toContain('Open Brief')
  expect(await ui.find({ key: 'doc:complete:D1' })).toBeDefined()
  expect(await ui.find({ key: 'doc:complete:D2' })).toBeUndefined()
  expect(await ui.find({ key: 'head:~' })).toBeUndefined()
  await ui.press({ key: 'tab:tickets' })
  await ui.press({ key: 'head: ' })
  expect(await ui.find({ key: 'row:D1' })).toBeDefined()
  await ui.unmount()
})

test('/ops dashboard shows health, missing relay facts and unread summaries; F224: ticket counts are Status rows, no Tickets panel', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  expect((await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })).text).toBe('ops board opened on Dashboard.')
  await clock.settle()
  for (const bodyColumns of [60, 100]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
    expect((await ui.find({ key: 'tab:dashboard' }))?.props.variant).toBe('primary')
    expect(await ui.find({ key: 'git:health' })).toBeDefined() // nested inside Health, not a fourth panel
    expect(await ui.find({ key: 'git:refresh' })).toBeDefined()
    expect(await ui.find({ key: 'dash:force' })).toBeDefined()
    expect(await ui.find({ key: 'panel:git' })).toBeUndefined()
    expect((await ui.find({ key: 'git:local' }))?.text).toContain('Not checked')
    expect((await ui.findAll({ type: 'Text' })).map(t => t.text).join(' ')).toContain('Last fetch unknown')
    expect(await ui.find({ type: 'Text', text: /open \/ \d+ blocked/ })).toBeUndefined()
    expect(await ui.find({ key: 'panel:tickets' })).toBeUndefined()
    expect((await ui.find({ key: 'insight:box:!' }))?.text).toMatch(/^Blocked +1$/)
    expect((await ui.find({ key: 'insight:box:?' }))?.text).toMatch(/^Decide +1$/)
    expect(await ui.find({ type: 'Text', text: /^5h \S.* {5,}7d \S/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Relay runs unavailable' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '0 unread' })).toBeDefined()
    // F232: a TICKETS heading over the counts. B70: it sits on the button fill, so the label uses BUTTON_FG
    expect((await ui.find({ type: 'Text', text: /^TICKETS$/ }))?.props.color).toBe(BUTTON_FG)
    // owner 2026-12-03: the plugin versions live on the Health tab, not the Dashboard
    expect(await ui.find({ type: 'Text', text: /skillator \S+ · ops-board|^skillator / })).toBeUndefined()
    await ui.unmount()
  }
  // F232: the TICKETS heading opens its tab, as the other panel headings do (F195)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:tickets' })
  expect((await ui.find({ key: 'tab:tickets' }))?.props.variant).toBe('primary')
  await ui.unmount()
})

test('F310: Dashboard HEALTH shows this session id under HEALTH at 40 and 100', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  on('session.id', () => ({ value: 'sid-1' }))
  await start($, clock)
  expect((await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })).text).toBe('ops board opened on Dashboard.')
  await clock.settle()
  for (const bodyColumns of [40, 100]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
    const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    const healthAt = texts.findIndex(t => t === 'HEALTH')
    expect(healthAt).toBeGreaterThan(-1)
    // owner 2026-12-27: the code has its own line under the id, and both stay above SYSTEM
    const idAt = texts.lastIndexOf('session sid-1')   // a row and its text both carry it
    expect(idAt).toBeGreaterThan(healthAt)
    expect(texts[idAt + 1]).toMatch(/^code {4}cc-\w+$/)
    if (bodyColumns === 100) expect(texts.indexOf('SYSTEM')).toBeGreaterThan(idAt + 1)
    expect(texts.join('\n')).not.toMatch(/session unknown/)
    await ui.unmount()
  }
})

const QUICK = ['next', 'continue', 'resume', 'status']
test('F206: the Dashboard quick row sends each word to the session exactly as typed', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const submits: string[] = []
  on('prompt.submit', ($, e) => { submits.push(e.text); return { text: e.text } })
  on('ui.toast', () => ({ value: undefined }))
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal')
  const drawn = (await ui.findAll({ type: 'Button' })).filter(b => /^quick:/.test(String(b.key)))
  expect(drawn.map(b => [b.text, b.props.hotkey])).toEqual([['next', 'n'], ['continue', 'c'], ['resume', 'u'], ['status', 's'], ['ask', 'a']])   // F329: no go
  for (const word of QUICK) await ui.press({ key: 'quick:' + word })
  expect(submits).toEqual(QUICK)
  await ui.unmount()
})

test('F206: push joins the Dashboard quick row, hotkey p, only when a release commit is ahead', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const submits: string[] = []
  on('prompt.submit', ($, e) => { submits.push(e.text); return { text: e.text } })
  on('ui.toast', () => ({ value: undefined }))
  w.answer = argv => argv.join(' ') === 'git log -1 --format=%s @{upstream}..HEAD' ? ran('release: skillator 9.9.9\n') : null
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal')
  const drawn = (await ui.findAll({ type: 'Button' })).map(b => b.key).filter(k => /^quick:/.test(String(k)))
  expect(drawn.slice(-2)).toEqual(['quick:ask', 'quick:push'])   // F329
  const push = await ui.find({ key: 'quick:push' })
  expect(push?.text).toBe('push')
  expect(push?.props.hotkey).toBe('p')
  await ui.press({ key: 'quick:push' })
  expect(submits).toEqual(['push'])
  await ui.unmount()
})

test('F206: no push in the Dashboard quick row without a release commit ahead', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal')
  expect(await ui.find({ key: 'quick:push' })).toBeFalsy()
  await ui.unmount()
})

test('F206: the Dashboard quick row wraps and fits 40 columns', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40 })
  const row = (await ui.find({ key: 'quick' }))!
  expect(row.props.flexWrap).toBe('wrap')
  let used = 0, rows = 1
  for (const child of row.children) {
    const width = labelOf(child).length + ((child as Drawn).props?.hotkey ? 3 : 0)
    expect(width).toBeLessThanOrEqual(40)
    const gap = used ? Number(row.props.gap ?? 0) : 0
    if (used && used + gap + width > 40) { rows++; used = width } else used += gap + width
  }
  expect(rows).toBeLessThanOrEqual(2)
  for (const word of QUICK) expect((await ui.find({ key: 'quick:' + word }))?.text).toBe(word)
  await ui.unmount()
})

test('F162: Tickets tab bottom keys row displays the session owner handle', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  // The mock drops a Text's key (key:me): the keys row's own text carries the handle.
  expect((await ui.find({ key: 'keys' }))?.text).toContain('@vidul')
  await ui.unmount()
})

test('the first render arms the poll when session.start never ran (a hot reload)', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const ui = await mountPane($, 'terminal')
  await clock.settle()
  await openAll(ui)
  expect((await ui.find({ key: 'row:F3' }))?.text).toMatch(/^▌  F3/)
  w.files['/r/TICKETS.md'] = { text: OPEN + '- [ ] F9 — later\n', mtimeMs: 9000 }
  await clock.advance(2000)
  expect(await ui.find({ key: 'row:F9' })).toBeDefined()
  await ui.unmount()
})

// B4: a 3.8 MB board of long ticket lines (the owner's shape: ~1400 tickets, most closed,
// a line up to tens of KB). Held whole - title and line both carrying the text - the
// parsed board was 7.7 M characters, over the host's 4 MiB $.state value limit, and
// the pane said "TICKETS.md not loaded" with the file fine. Generated, never a real board.
function bigBoard(): string {
  const words = 'the operator sees the map widget overlap the coverage layer after a link drop and '
  const out = ['# Tickets', '', '## Open', '']
  for (let i = 1; i <= 1400; i++) {
    const box = i % 7 === 0 ? '~' : i % 11 === 0 ? '!' : 'x'
    const len = i === 1400 ? 43_000 : 2_700
    out.push(`- [${box}] F${i} — ${words.repeat(Math.ceil(len / words.length)).slice(0, len)}`)
  }
  return out.join('\r\n') + '\r\n'
}

test('a 3.8 MB board of long lines loads in the pane (B4)', WITH, async ($, on) => {
  const big = bigBoard()
  expect(big.length).toBeGreaterThan(3_800_000)
  expect(big.length).toBeLessThan(4 * 1024 * 1024)
  const [, clock] = world(on, { '/r/TICKETS.md': big })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  const all = (await texts(ui)).join('\n')
  expect(all).not.toContain('not loaded')
  // F61: headers only at first; the open set held is a few boxes, never rows.
  expect(await heads(ui)).toEqual(['IN PROGRESS  200  ▸', 'BLOCKED  109  ▸'])
  expect(await ui.find({ key: 'row:F7' })).toBeUndefined()
  await ui.press({ key: 'head:~' })
  expect(await ui.find({ key: 'row:F7' })).toBeDefined()
  expect(JSON.stringify(await state($, 'openGroups'))).toBe('["~"]')
  expect((await ui.find({ key: 'count' }))?.text).toBe('309 open●200●109· 1091 done hidden')
  await ui.unmount()
})

// ---- F61: collapsible status groups ----

test('F61: every group starts collapsed - headers with counts, no rows; a click opens one, again closes it', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect(await heads(ui)).toEqual(['IN PROGRESS  1  ▸', 'BLOCKED  1  ▸', 'DECIDE  1  ▸', 'PENDING  2  ▸', 'DEFERRED  1  ▸'])
  expect(await rowKeys(ui)).toEqual([])
  // collapsed groups are not an empty board: no "no open tickets" over the headers
  expect((await texts(ui)).join('\n')).not.toMatch(/no open tickets|no ticket matches/)
  expect(await state($, 'openGroups')).toBeNull()       // never set: the atom's default, no groups open
  // the first header is the selection, drawn inverse; the count line is the board's, not the view's
  const inv = async (k: string) => ((await ui.find({ key: k }))!.children[0] as { props: { inverse?: boolean } }).props.inverse
  expect(await inv('head:~')).toBe(true)
  expect(await inv('head:!')).toBe(false)
  expect((await ui.find({ key: 'count' }))?.text).toBe('5 open●1●1●1●2●1· 7 done hidden')

  await ui.press({ key: 'head: ' })
  expect(await state($, 'openGroups')).toEqual([' '])
  expect(await state($, 'selected')).toBe('head: ')
  expect((await ui.find({ key: 'head: ' }))?.text).toBe('▌ PENDING  2')
  expect(await rowKeys(ui)).toEqual(['row:F1', 'row:B1'])
  await ui.press({ key: 'head: ' })
  expect(await rowKeys(ui)).toEqual([])
  expect((await ui.find({ key: 'head: ' }))?.text).toBe('▏ PENDING  2  ▸')
  await ui.unmount()
})

// The mod also moves the focus ring onto the item ($.ui.focus) so Enter acts on it; the
// test engine has no ring to move (no implementation for ui.focus) - checked live.
test('F61: up/down walk the headers and the rows of open groups; Tab onto a header selects it', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  const arrow = (by: number) => $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by,
    bodyRows: 40, contentRows: 30, origin: { kind: 'person' } })
  await arrow(1)
  expect(await state($, 'selected')).toBe('head:!')       // collapsed: header to header
  await ui.press({ key: 'head:!' })
  await arrow(1)
  expect(await state($, 'selected')).toBe('B2')           // into the open group's rows
  await arrow(1)
  expect(await state($, 'selected')).toBe('head:?')
  await arrow(-1)
  await arrow(-1)
  expect(await state($, 'selected')).toBe('head:!')
  await arrow(-1)
  await arrow(-1)                                         // at the top: the arrow scrolls as the engine would
  expect(await state($, 'selected')).toBe('head:~')
  // Tab landing on a header selects it
  await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'head:>', origin: { kind: 'person' } })
  expect(await state($, 'selected')).toBe('head:>')
  await ui.unmount()
})

test('F61: a click on the header of the selected ticket\'s group closes it and selects the header', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'head: ' })
  await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:B1', origin: { kind: 'person' } })
  await ui.press({ key: 'head:~' })                       // another group opened: B1 stays selected
  await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:B1', origin: { kind: 'person' } })
  expect(await state($, 'selected')).toBe('B1')
  // collapse PENDING by its header: the header is the selection, drawn inverse
  await ui.press({ key: 'head: ' })
  expect(await ui.find({ key: 'row:B1' })).toBeUndefined()
  expect(((await ui.find({ key: 'head: ' }))!.children[0] as { props: { inverse?: boolean } }).props.inverse).toBe(true)
  await ui.unmount()
})

// F77: on a header a / d no longer toast 'select a ticket first' - the form opens with
// an empty Ticket field to type the ID in; on a row it opens on that ticket as before.
test('F61: a and d on a ticket row still open the in-pane form; on a header they ask for a ticket by number', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  const toasts: string[] = []
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'key:assign' })                   // the first header is selected: the form asks for the ID
  expect(toasts).toEqual([])
  expect((await ui.find({ key: 'form:title' }))?.text).toBe('Assign a ticket  Esc cancels')
  expect((await ui.find({ key: 'ticket' }))?.props.value).toBe('')
  expect(await ui.find({ key: 'go' })).toBeUndefined()
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ key: 'form:title' })).toBeUndefined()
  await ui.press({ key: 'head:?' })
  await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by: 1, bodyRows: 40, contentRows: 30, origin: { kind: 'person' } })
  expect(await state($, 'selected')).toBe('F2')
  await ui.press({ key: 'key:decide' })
  expect((await ui.find({ key: 'status:title' }))?.text).toBe('Decide F2  Esc cancels')
  await ui.press({ key: 'decide:assign' })
  expect((await ui.find({ key: 'form:title' }))?.text).toBe('Assign F2 for a decision  Esc cancels')
  expect(w.opens.length).toBeGreaterThan(0)
  await ui.unmount()
})

test('F61: a filter shows the matching groups with their filtered counts; x adds Done collapsed', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'key:filter' })
  await ui.select({ key: 'sel:app', value: 'web' })
  expect(await heads(ui)).toEqual(['IN PROGRESS  1  ▸', 'PENDING  1  ▸'])
  expect((await texts(ui)).join('\n')).not.toContain('no ticket matches the filter')
  await ui.select({ key: 'sel:app', value: 'all' })
  await ui.press({ key: 'key:done' })
  expect(await heads(ui)).toEqual(['IN PROGRESS  1  ▸', 'BLOCKED  1  ▸', 'DECIDE  1  ▸', 'PENDING  2  ▸', 'DEFERRED  1  ▸', 'DONE  6  ▸', 'CANCELLED  1  ▸'])
  await ui.unmount()
})

for (const cols of [80, 60, 40]) {
  test(`F61: headers fit ${cols} columns`, WITH, async ($, on) => {
    const many = Array.from({ length: 240 }, (_, i) => `- [ ] F${i + 1} — pending ticket number ${i + 1}`).join('\n') + '\n- [?] F999 — ' + 'a decision '.repeat(10) + '\n'
    const [, clock] = world(on, { '/r/TICKETS.md': many })
    await start($, clock)
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: cols })
    expect(await heads(ui)).toEqual(['DECIDE  1  ▸', 'PENDING  240  ▸'])
    await openAll(ui)
    for (const b of (await ui.findAll({ type: 'Button' })).filter(x => /^(head|row):/.test(x.key ?? '')))
      expect(b.text.length, b.key).toBeLessThanOrEqual(cols)
    await ui.unmount()
  })
}

test('F61: a selected ticket an edit moves into a collapsed group shows as its header; opening lands back on it', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'head: ' })
  await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:B1', origin: { kind: 'person' } })
  expect(await state($, 'selected')).toBe('B1')
  // B1 goes [ ] -> [!] in the file: BLOCKED is collapsed, its header stands for B1
  w.files['/r/TICKETS.md'] = { text: BOARD.replace('- [ ] B1', '- [!] B1'), mtimeMs: 7000 }
  await clock.advance(2000)
  expect(await ui.find({ key: 'row:B1' })).toBeUndefined()
  expect(((await ui.find({ key: 'head:!' }))!.children[0] as { props: { inverse?: boolean } }).props.inverse).toBe(true)
  await ui.press({ key: 'head:!' })
  expect(await state($, 'selected')).toBe('B1')
  expect((await ui.find({ key: 'row:B1' }))?.children.some(c => (c as { props?: { inverse?: boolean } }).props?.inverse)).toBe(true)
  await ui.unmount()
})

// F78: r re-reads TICKETS.md and team.md now, even when the 2 s poll sees no mtime or
// size change (an edit inside the stat's resolution, a board the pane holds stale).
for (const surface of SURFACES) {
  test(`${surface}: F78 r refreshes the board and the team regardless of mtime and size`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
    const toasts: string[] = []
    on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
    await start($, clock)
    const ui = await mountPane($, surface)
    await openAll(ui)
    expect((await ui.find({ key: 'row:B1' }))?.text).toMatch(/button focus ring missing/)
    // same length, same mtime: the 2 s poll keeps the board it holds
    w.files['/r/TICKETS.md'] = { text: BOARD.replace('button focus ring missing', 'button focus ring MISSING'), mtimeMs: 1000 }
    w.files['/r/.skillator/team.md'] = { text: TEAM.replace('@asha', '@ashb'), mtimeMs: 1000 }
    await clock.advance(2000)
    expect((await ui.find({ key: 'row:B1' }))?.text).toMatch(/button focus ring missing/)
    await ui.press({ key: 'key:refresh' })
    await clock.settle()
    expect((await ui.find({ key: 'row:B1' }))?.text).toMatch(/button focus ring MISSING/)
    expect(toasts.at(-1)).toBe('ops board: refreshed - 13 tickets, 2 people')
    await ui.unmount()
  })
}

// Review #14: F77's typed Ticket field needs an Input; a surface without one (mobile) keeps
// the old refusal on a header rather than a form whose Ticket field cannot be filled.
test('mobile: a on a header says select a ticket first - no form it cannot fill', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  const toasts: string[] = []
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  await start($, clock)
  const ui = await $.ui.mount({ plugin: 'ops-board', surface: 'mobile', component: 'Pane', requestId: PANE_ID, props: PANE })
  await ui.press({ key: 'key:assign' })
  expect(toasts).toEqual(['ops board: select a ticket first'])
  expect(await ui.find({ key: 'form:title' })).toBeUndefined()
  await ui.unmount()
})

// B14: six tabs are ~72 cells; a 54-column pane cut Explorer mid-word and dropped Build.
// The bar and the key rows wrap whole buttons instead.
test('B14: the tab bar and the key rows wrap whole buttons', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40 })
  expect((await ui.find({ key: 'tabs' }))?.props.flexWrap).toBe('wrap')
  expect((await ui.find({ key: 'keys' }))?.props.flexWrap).toBe('wrap')
  for (const id of ['tickets', 'runs', 'health', 'messages', 'explorer', 'run', 'help']) expect(await ui.find({ key: 'tab:' + id }), id).toBeDefined()
  await ui.unmount()
})

test('B67: Help explains skills, commands and all tabs above the catalog', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 96 })
  await ui.press({ key: 'tab:help' })
  const lines = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  const overview = lines.slice(0, lines.findIndex(line => line.startsWith('Help Guide'))).join('\n')
  expect(overview).toContain('A skill is')
  expect(overview).toContain('A command is')
  for (const tab of ['Dashboard', 'Tickets', 'Health', 'Messages', 'Explorer', 'Build', 'Log', 'Help', 'Workflows', 'Setup', 'Docs', 'Peers', 'Orchestrator'])
    expect(overview).toContain(tab + ' — ')
  expect(overview).toContain('Messages — Read your Teams inbox and pull new messages.')
  expect(overview).toContain('Setup — Edit priority rules and connect Microsoft Teams.')
  expect(await ui.find({ key: 'help:filter' })).toBeDefined()
  await ui.press({ key: 'help:toggle-doc' })
  await clock.settle()
  expect(await ui.find({ key: 'help:doc' })).toBeDefined()
  expect(await ui.find({ key: 'help:overview' })).toBeUndefined()
  await ui.unmount()
})

// A221: Help's Run sends a plugin command as skillator:<id>; the mod-native /ops stays bare.
test('A221: Help Run launches a plugin command as skillator:<id> and /ops bare', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const ran: string[] = []
  const labels: string[] = []
  for (const command of ['skillator:gauntlet-run', 'gauntlet-run', 'skillator:ops', 'ops'])
    on('command.run', { command }, ($, e) => { ran.push(e.command); return { text: 'ok' } })
  on('ui.toast', () => ({ value: undefined }))
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 96 })
  await ui.press({ key: 'tab:help' })
  for (const id of ['gauntlet-run', 'ops']) {
    await ui.press({ key: 'help:skill:' + id })
    labels.push(labelOf(await ui.find({ key: 'help:run' })))
    await ui.press({ key: 'help:run' })
    await clock.settle()
  }
  expect(ran).toEqual(['skillator:gauntlet-run', 'ops'])
  expect(labels).toEqual(['Run /skillator:gauntlet-run', 'Run /ops'])
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: A199 personalized Assigned and Decide sections fold via pointer and keyboard, and refresh on user or reassignment changes`, WITH, async ($, on) => {
    // The reassignment at the end runs ticket-meta (F178's assign form): it answers B1's new line.
    const [w, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM, '/s/skills/tickets-zordon/scripts/ticket-meta.sh': '#!/bin/sh\n' },
      true, undefined, { SKILLATOR_ROOT: '/s' })
    w.answer = argv => argv.includes('assign') ? ran('- [ ] B1 — button focus ring missing [app: ui] [owner: @asha]\n') : null
    await start($, clock)
    const ui = await mountPane($, surface)

    // Active user is @vidul -> Assigned (1) with F3, Mine to decide (0); F180: both start collapsed
    expect(await userHeads(ui)).toEqual(['▸ Assigned (1)', '▸ Mine to decide (0)'])
    await ui.press({ key: 'head:assigned' })
    await ui.press({ key: 'head:decide' })
    expect(await userHeads(ui)).toEqual(['▾ Assigned (1)', '▾ Mine to decide (0)'])
    expect(((await ui.find({ key: 'head:decide' }))!.children.at(-1) as { props: { color?: string } }).props.color).toBe('autoAccept')
    expect(await ui.find({ key: 'row:assigned:F3' })).toBeDefined()

    // Pointer fold/unfold on head:assigned
    await ui.press({ key: 'head:assigned' })
    expect(await state($, 'openGroups')).not.toContain('unfold:assigned')
    expect(await userHeads(ui)).toEqual(['▸ Assigned (1)', '▾ Mine to decide (0)'])
    expect(await ui.find({ key: 'row:assigned:F3' })).toBeUndefined()
    await ui.press({ key: 'head:assigned' })
    expect(await state($, 'openGroups')).toContain('unfold:assigned')
    expect(await ui.find({ key: 'row:assigned:F3' })).toBeDefined()

    // Keyboard navigation (ui.scroll) up into personalized sections and folding Decide
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'head:decide', origin: { kind: 'person' } })
    expect(await state($, 'selected')).toBe('head:decide')
    expect((await ui.find({ key: 'head:decide' }))?.props.hotkey).toBe('o')
    await ui.press({ key: 'head:decide' })
    expect(await state($, 'openGroups')).not.toContain('unfold:decide')
    expect(await userHeads(ui)).toEqual(['▾ Assigned (1)', '▸ Mine to decide (0)'])
    await ui.press({ key: 'head:decide' })
    expect(await state($, 'openGroups')).toContain('unfold:decide')

    // Switch active user in Team view to @asha -> Assigned (0), Mine to decide (1) with F2
    await ui.press({ key: 'key:team' })
    await ui.press({ key: 'member:@asha' })
    await ui.press({ key: 'team:back' })
    expect(await state($, 'me')).toBe('@asha')
    expect(await userHeads(ui)).toEqual(['▾ Assigned (0)', '▾ Mine to decide (1)'])
    expect(await ui.find({ key: 'row:assigned:F3' })).toBeUndefined()
    expect(await ui.find({ key: 'row:decide:F2' })).toBeDefined()

    // Reassign B1 to @asha -> Assigned (1) with B1 refreshes immediately
    await ui.press({ key: 'head: ' })
    await $.ui.focus({ component: 'Pane', requestId: PANE_ID, plugin: 'ops-board', element: 'row:B1', origin: { kind: 'person' } })
    await ui.press({ key: 'key:assign' })
    await ui.press({ key: 'who:@asha' })
    await ui.press({ key: 'go' })
    expect(await userHeads(ui)).toEqual(['▾ Assigned (1)', '▾ Mine to decide (1)'])
    expect(await ui.find({ key: 'row:assigned:B1' })).toBeDefined()
    await ui.unmount()
  })
}

// F178: 'This session (<code>)' beside Assigned and Mine to decide - only when the board knows its session code
for (const surface of SURFACES) {
  test(`${surface}: F178 the This session section lists open tickets tagged [session: <code>] of this session`, WITH, async ($, on) => {
    const board = BOARD.replace('[app: ui]\n', '[app: ui] [session: cc-1ir0]\n')
    const [, clock] = world(on, { '/r/TICKETS.md': board, '/r/.skillator/team.md': TEAM }, true, undefined, { SKILLATOR_SESSION: '@cc-1ir0' })
    on('session.id', () => ({ value: 'sid-1' }))
    await start($, clock)
    const ui = await mountPane($, surface)
    const head = async () => (await ui.find({ key: 'head:session' }))?.text.replace(/^[▌▏] /, '')
    expect((await head())?.endsWith('This session (cc-1ir0) (1)')).toBe(true)
    if (!(await ui.find({ key: 'row:session:B1' }))) await ui.press({ key: 'head:session' })
    expect(await ui.find({ key: 'row:session:B1' })).toBeDefined()
    expect((await texts(ui)).join(' ')).not.toContain('session:')   // F286: no chip line under a collapsed row
    await ui.press({ key: 'row:session:B1' })
    expect((await texts(ui)).join(' ')).toContain('session:')
    await ui.unmount()
  })
}
test('F178: no session code, no This session section', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD.replace('[app: ui]\n', '[app: ui] [session: cc-1ir0]\n'), '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect(await ui.find({ key: 'head:session' })).toBeUndefined()
  await ui.unmount()
})

// F180: a fresh pane - every personal section and status group collapsed, no ticket row; a press opens one
for (const surface of SURFACES) {
  test(`${surface}: F180 the Tickets tab opens with every section and status group collapsed`, WITH, async ($, on) => {
    const [, clock] = world(on, { '/r/TICKETS.md': BOARD.replace('[app: ui]\n', '[app: ui] [session: cc-1ir0]\n'), '/r/.skillator/team.md': TEAM }, true, undefined, { SKILLATOR_SESSION: '@cc-1ir0' })
    on('session.id', () => ({ value: 'sid-1' }))
    await start($, clock)
    const ui = await mountPane($, surface)
    expect(await userHeads(ui)).toEqual(['▸ Assigned (1)', '▸ Mine to decide (0)'])
    expect((await ui.find({ key: 'head:session' }))?.text).toContain('▸ This session (cc-1ir0) (1)')
    const hs = (await heads(ui)).filter(h => !h.includes('This session'))   // heads() keeps head:session
    expect(hs.length).toBeGreaterThan(0)
    expect(hs.every(h => h.endsWith(' ▸'))).toBe(true)
    expect((await ui.findAll({ type: 'Button' })).some(b => b.key?.startsWith('row:'))).toBe(false)
    await ui.press({ key: 'head:assigned' })
    expect(await userHeads(ui)).toEqual(['▾ Assigned (1)', '▸ Mine to decide (0)'])
    expect(await ui.find({ key: 'row:assigned:F3' })).toBeDefined()
    await ui.unmount()
  })
}

// F201: g groups the Tickets tab by P1..P5 then Unranked; rows sort P1 first in a state group and show their P chip.
// F202: coming back to Tickets from another tab collapses every group.
test('F201 by priority groups P1..P5 then Unranked; state groups sort P1 first; F202 tabs back collapse', WITH, async ($, on) => {
  const board = BOARD.replace('- [ ] B1 — button focus ring missing [app: ui]', '- [ ] B1 — button focus ring missing [app: ui] [priority: P1]')
    .replace('[app: web, ui] [by: @vidul, @asha]', '[app: web, ui] [priority: P3] [by: @vidul, @asha]')
  const [, clock] = world(on, { '/r/TICKETS.md': board, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'head: ' })
  const rows = (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('row:')).map(b => b.key)
  expect(rows).toEqual(['row:B1', 'row:F1'])
  expect((await ui.find({ key: 'row:B1' }))?.text).toContain('P1 ')
  await ui.press({ key: 'key:group-priority' })
  const keys = (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('head:') && /head:(P\d|unranked)/.test(b.key)).map(b => b.key)
  expect(keys).toEqual(['head:P1', 'head:P3', 'head:unranked'])
  expect((await ui.find({ key: 'head:P1' }))?.text).toContain('P1 CRITICAL')
  expect((await ui.find({ key: 'key:group-priority' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'head:P1' })
  expect(await ui.find({ key: 'row:B1' })).toBeDefined()
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'tab:tickets' })
  expect(await state($, 'openGroups')).toEqual([])
  expect(await ui.find({ key: 'row:B1' })).toBeUndefined()
  await ui.unmount()
})

// F271: the "both" control owns hotkey g and cycles; "by state" / "by priority" set directly.
test('F271: three grouping buttons; g cycles state → priority → both', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  expect(await ui.find({ key: 'key:group-state' })).toBeDefined()
  expect(await ui.find({ key: 'key:group-priority' })).toBeDefined()
  expect(await ui.find({ key: 'key:group-both' })).toBeDefined()
  expect((await ui.find({ key: 'key:group-state' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'key:group-both' })   // g: state → priority
  expect((await ui.find({ key: 'key:group-priority' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'key:group-both' })   // g: priority → both
  expect((await ui.find({ key: 'key:group-both' }))?.props.variant).toBe('primary')
  await ui.press({ key: 'key:group-both' })   // g: both → state
  expect((await ui.find({ key: 'key:group-state' }))?.props.variant).toBe('primary')
  await ui.unmount()
})

// B36: a personal row draws its raw line by the model's rule - its own key or the bare id -
// so the list window (counted from the model) matches what is drawn.
test('B36 expanding F3 in its group draws the raw line under Assigned too, as the model counts it', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await openAll(ui)
  await ui.press({ key: 'row:F3' })
  expect(await state($, 'expanded')).toBe('F3')
  expect(await ui.find({ key: 'raw:F3' })).toBeDefined()
  expect(await ui.find({ key: 'raw:assigned:F3' })).toBeDefined()
  await ui.unmount()
})

// B35: 70 apps and 70 team members - the app and who Selects would pass 64 options, which
// the pane refuses (drawing nothing); they page instead, as B33's Auto-assign filters do.
test('B35 the Tickets filter pages app and who past 64 options', WITH, async ($, on) => {
  const n = (i: number) => String(i).padStart(2, '0')
  const tickets = Array.from({ length: 70 }, (_, i) => `- [ ] B${100 + i} — bug ${i} [app: a${n(i)}]`).join('\n')
  const team = '# Team\n\n' + Array.from({ length: 70 }, (_, i) => `- @m${n(i)}: m${n(i)}@example.com\n`).join('')
  const [, clock] = world(on, { '/r/TICKETS.md': `# Tickets\n\n## Open\n\n${tickets}\n`, '/r/.skillator/team.md': team })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'key:filter' })
  expect((await ui.find({ key: 'sel:app' }))?.type).toBe('Button')
  expect((await ui.find({ key: 'sel:who' }))?.type).toBe('Button')
  await ui.press({ key: 'sel:app' })
  await ui.press({ key: 'filter:next' })
  await ui.press({ key: 'filter:option:a50' })   // page 2 at 40 rows
  expect((await ui.find({ key: 'sel:app' }))?.text).toBe('app a50')
  expect((await ui.find({ key: 'count' }))?.text).toContain('1 open match')
  await ui.press({ key: 'sel:who' })
  await ui.press({ key: 'filter:next' })
  await ui.press({ key: 'filter:previous' })
  await ui.press({ key: 'filter:option:@m03' })
  expect((await ui.find({ key: 'sel:who' }))?.text).toBe('who @m03')
  await ui.press({ key: 'sel:who' })
  await ui.press({ key: 'filter:back' })
  expect((await ui.find({ key: 'sel:who' }))?.text).toBe('who @m03')
  await ui.press({ key: 'sel:app' })
  expect((await ui.find({ key: 'key:reset' }))?.props.hotkey).toBe('v')
  await ui.press({ key: 'key:reset' })
  expect(await ui.find({ key: 'sel:app' })).toBeUndefined()
  expect((await ui.find({ key: 'filter:app' }))?.text).toContain('all')
  await ui.unmount()
})

// B35 review 2: the picker's page fits the pane's rows (at least 3 options), not a fixed 12
test('B35 the filter picker pages to the pane height', WITH, async ($, on) => {
  const n = (i: number) => String(i).padStart(2, '0')
  const [, clock] = world(on, { '/r/TICKETS.md': `# Tickets\n\n## Open\n\n${Array.from({ length: 70 }, (_, i) => `- [ ] B${100 + i} — bug ${i} [app: a${n(i)}]`).join('\n')}\n` })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 } })
  await ui.press({ key: 'key:filter' })
  await ui.press({ key: 'sel:app' })
  const shown = (await ui.findAll({ type: 'Button' })).filter(b => b.key?.startsWith('filter:option:')).length
  expect(shown).toBeGreaterThanOrEqual(3)
  expect(shown).toBeLessThanOrEqual(10 - 3)   // a tab row, the title and the pages row
  expect(await ui.find({ key: 'filter:next' })).toBeDefined()
  await ui.unmount()
})

// B35 review: the picker's page is clamped when the values shrink, and leaving the tab drops it
test('B35 the filter picker clamps its page and closes on a tab switch', WITH, async ($, on) => {
  const n = (i: number) => String(i).padStart(2, '0')
  const board = (k: number) => `# Tickets\n\n## Open\n\n${Array.from({ length: k }, (_, i) => `- [ ] B${100 + i} — bug ${i} [app: a${n(i)}]`).join('\n')}\n`
  const [w, clock] = world(on, { '/r/TICKETS.md': board(70) })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'key:filter' })
  await ui.press({ key: 'sel:app' })
  while (await ui.find({ key: 'filter:next' })) await ui.press({ key: 'filter:next' })
  expect(await ui.find({ key: 'filter:option:a69' })).toBeDefined()
  w.files['/r/TICKETS.md'] = { text: board(5), mtimeMs: 9000 }
  await clock.advance(2000)
  expect(await ui.find({ key: 'filter:option:a00' })).toBeDefined()
  await ui.press({ key: 'tab:runs' })
  await ui.press({ key: 'tab:tickets' })
  expect(await ui.find({ key: 'filter:title' })).toBeUndefined()
  await ui.unmount()
})

// F207: [^] live testing is its own open group right after Testing, in the testing colour; its
// row carries the live-tester: chip.
test('F207 pane: a Live testing group and the live-tester chip', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '- [%] F7 — built thing (testing: unit run)\n- [^] F8 — in live test [live-tester: @asha]\n- [ ] F9 — later\n' })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await openAll(ui)
  expect(await heads(ui)).toEqual(['DEV TESTING  1', 'LIVE TESTING  1', 'PENDING  1'])
  expect((await ui.find({ key: 'row:F8' }))?.text).toMatch(/^▌  F8  in live test/)
  expect(((await ui.find({ key: 'head:^' }))!.children[0] as { props: { color?: string } }).props.color).toBe(HEX.blue)   // F231: live testing blue, apart from testing (F232: hex)
  expect(await ui.find({ key: 'chips:F8' })).toBeUndefined()   // F286: collapsed - one line, the live tester at its right
  expect((await ui.find({ key: 'row:F8' }))?.text).toMatch(/@asha$/)
  await ui.press({ key: 'row:F8' })
  expect((await ui.find({ key: 'chips:F8' }))?.text).toContain('live-tester:@asha')
  await ui.unmount()
})

// F215: the Dashboard's ticket insights - the model's numbers, each row a link into Tickets
const INSIGHT_ROWS: [string, RegExp][] = [
  ['insight:open', /^Open 10$/], ['insight:deferred', /^Deferred 1$/], ['insight:closed', /^Closed 3$/], ['insight:total', /^Total 14$/],
  ['insight:box:~', /^In progress +2$/], ['insight:box:c', /^Coded +1$/], ['insight:box:%', /^Dev testing +2$/], ['insight:box:b', /^Bench testing +0$/], ['insight:box:^', /^Live testing +1$/],
  ['insight:box:!', /^Blocked +1$/], ['insight:box:?', /^Decide +1$/],
  ['insight:box: ', /^Pending +2$/], ['insight:box:>', /^Deferred +1$/], ['insight:box:x', /^Done +2$/], ['insight:box:-', /^Cancelled +1$/],
  ['insight:app:api', /^api +5$/], ['insight:app:ui', /^ui +2$/], ['insight:app:web', /^web +2$/], ['insight:app:', /^No app +2$/],
]
test('F215: the Dashboard gives ticket insights by status, priority, owner and app at 60 and 100 columns', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  for (const bodyColumns of [60, 100]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
    const width = Math.floor((bodyColumns - 2) / 2)   // F235: Status and App, two columns from 36
    expect(await ui.find({ type: 'Text', text: /open \/ \d+ blocked/ })).toBeUndefined()   // F224: the Tickets panel is gone
    for (const [key, text] of INSIGHT_ROWS) {
      const el = await ui.find({ key })
      expect(el).toBeDefined()
      expect([key, text.test(el!.text)]).toEqual([key, true])
      expect(el!.text.length).toBeLessThanOrEqual(width)
    }
    for (const id of ['status', 'app']) {
      expect((await ui.find({ key: 'insight:sec:' + id }))?.props.width).toBe(width)
    }
    expect((await ui.find({ key: 'insight:totals' }))?.props.flexWrap).toBe('wrap')
    const buttons = (await ui.findAll({ type: 'Button' })).map(b => b.key)
    expect(buttons.includes('insight:app:api')).toBe(true)
    expect(buttons.includes('insight:op:@asha/P4')).toBe(false)   // a zero cell is text, not a link
    expect(buttons.some(k => String(k).startsWith('insight:owner:') || String(k).startsWith('insight:priority:'))).toBe(false)   // F235: no Owner or Priority section
    expect(await ui.find({ key: 'insight:sec:owner' })).toBeUndefined()
    expect(await ui.find({ key: 'insight:sec:priority' })).toBeUndefined()
    await ui.unmount()
  }
})

test('F215: an insight row opens Tickets showing exactly its tickets; the only button clears it', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:app:ui' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await rowKeys(ui)).toEqual(['row:B1', 'row:F6'])
  expect((await ui.find({ key: 'key:only' }))?.text).toBe('only ui')
  await ui.press({ key: 'key:only' })
  expect(await ui.find({ key: 'key:only' })).toBeUndefined()
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:closed' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await rowKeys(ui)).toEqual(['row:B4', 'row:F7', 'row:B5'])
  expect((await ui.find({ key: 'key:only' }))?.text).toBe('only Closed')
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:box:~' })
  expect(await rowKeys(ui)).toEqual(['row:F1', 'row:F2'])
  await ui.unmount()
})

test('Dashboard app insight keeps priority grouping and opens matching tickets', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'key:group-priority' })
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:app:ui' })
  expect((await ui.find({ key: 'key:group-priority' }))?.props.variant).toBe('primary')
  expect(await rowKeys(ui)).toEqual(['row:B1', 'row:F6'])
  expect((await ui.find({ key: 'key:reset' }))?.props.hotkey).toBe('v')
  await ui.press({ key: 'key:reset' })
  expect((await ui.find({ key: 'key:group-state' }))?.props.variant).toBe('primary')
  expect(await ui.find({ key: 'key:only' })).toBeUndefined()
  await ui.unmount()
})

// F223: Owner priority in the pane - a line per owner, each nonzero cell a link; too narrow says so
test('F223: the pane draws the Owner priority grid, its cells open Tickets; a narrow pane says it needs room', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  for (const bodyColumns of [60, 100]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
    expect(await ui.find({ type: 'Text', text: 'Open + closed' })).toBeDefined()
    expect((await ui.find({ key: 'insight:grid:head' }))?.text).toMatch(/P1 +P2 +P3 +P4 +P5 +Unranked +Total( │ Closed  Last 7d)?$/)
    expect((await ui.find({ key: 'insight:grid:owner:@asha' }))?.text).toMatch(/^@asha +1 +1 +1 +· +· +· +3( │ +· +·)?$/)
    expect((await ui.find({ key: 'insight:grid:note:op-sum' }))?.text).toMatch(/^Total +2 +2 +2 +· +1 +3 +10( │ +· +·)?$/)
    for (const key of ['insight:grid:head', 'insight:grid:owner:@asha', 'insight:grid:note:op-sum']) {
      expect((await ui.find({ key }))!.text.length).toBeLessThanOrEqual(bodyColumns)
    }
    const buttons = (await ui.findAll({ type: 'Button' })).map(b => b.key)
    expect(buttons.includes('insight:op:@asha/P1')).toBe(true)
    expect(buttons.includes('insight:op:@asha/P4')).toBe(false)   // a zero cell is text
    expect(buttons.some(k => String(k).startsWith('insight:note:'))).toBe(false)   // a sum is text
    await ui.unmount()
  }
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:op:@vidul/' })
  expect(await state($, 'tab')).toBe('tickets')
  expect((await rowKeys(ui)).length).toBe(1)
  expect((await ui.find({ key: 'key:only' }))?.text).toBe('only @vidul Unranked')
  await ui.unmount()
})

test('F223: a pane too narrow for every grid column shows the title and says it needs a wider pane', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '- [ ] F1 — a P1; [owner: @asha]\n- [ ] F2 — b P4; [owner: @asha]\n- [ ] F3 — c P5;\n' })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40 })
  expect(await ui.find({ type: 'Text', text: 'Open + closed' })).toBeDefined()
  expect((await ui.find({ key: 'insight:grid:narrow' }))?.text).toBe('needs a wider pane')
  expect((await ui.findAll({ type: 'Button' })).some(b => String(b.key).startsWith('insight:op:'))).toBe(false)
  await ui.unmount()
})

// F234: Open + closed - Closed and Last 7d after the bar, dated by the pane's clock (mock: 1_000_000 ms)
const PANE_NOW = 1_000_000
const closedBoard = () => [
  '- [ ] F1 — open one [priority: P1] [owner: @asha]',
  `- [x] F10 — closed today **Done ${isoDay(PANE_NOW)}** [owner: @asha]`,
  `- [x] F11 — closed ten days back **Done ${isoDay(PANE_NOW, 10)}** [owner: @asha]`,
  `- [-] F12 — cancelled today **Done ${isoDay(PANE_NOW)}**`,
  '- [x] F13 — closed with no date [owner: @asha]',
  '',
].join('\n')
test('F234: the pane grid shows Closed and Last 7d per owner, each a link, and the closed-since date', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': closedBoard() })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  expect(await ui.find({ type: 'Text', text: 'Open + closed' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: 'closed since ' + dayText(isoDay(PANE_NOW, 10), true) })).toBeDefined()
  expect((await ui.find({ key: 'insight:grid:head' }))?.text).toMatch(/Total │ Closed  Last 7d$/)
  expect((await ui.find({ key: 'insight:grid:owner:@asha' }))?.text).toMatch(/ 1 │ +2 +1$/)
  expect((await ui.find({ key: 'insight:grid:owner:' }))?.text).toMatch(/ · │ +1 +1$/)
  expect((await ui.find({ key: 'insight:grid:note:op-sum' }))?.text).toMatch(/ 1 │ +3 +2$/)
  const buttons = (await ui.findAll({ type: 'Button' })).map(b => String(b.key))
  const from = isoDay(PANE_NOW, 6) + '..' + isoDay(PANE_NOW)
  for (const k of ['insight:cl:@asha/', `insight:cl:@asha/${from}`, 'insight:cl:/', `insight:cl:/${from}`]) expect([k, buttons.includes(k)]).toEqual([k, true])
  expect(buttons.some(k => k.startsWith('insight:note:op-sum'))).toBe(false)   // the Total line is text
  expect((await ui.find({ key: 'insight:recent' }))?.props.hotkey).toBe('d')
  await ui.press({ key: 'insight:cl:@asha/' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await rowKeys(ui)).toEqual(['row:F10', 'row:F11'])   // F13 has no date: in no column
  await ui.unmount()
  // a narrow pane drops the closed columns first and keeps the open ones
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const narrow = await mountPane($, 'terminal', { ...PANE, bodyColumns: 54 })
  expect((await narrow.find({ key: 'insight:grid:head' }))?.text).toMatch(/Total$/)
  expect((await narrow.findAll({ type: 'Button' })).some(b => String(b.key).startsWith('insight:cl:'))).toBe(false)
  expect(await narrow.find({ key: 'insight:recent' })).toBeDefined()
  await narrow.unmount()
})

test('F234: recently closed opens a newest-first list, switches 7/30 days, a row opens its ticket, back returns', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': closedBoard() })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:recent' })
  expect((await ui.find({ key: 'recent:head' }))?.text).toMatch(/^Recently closed\s*last 7 days · 2/)
  expect(await ui.find({ key: 'insight:grid:head' })).toBeUndefined()
  const rows = async () => (await ui.findAll({ type: 'Button' })).map(b => String(b.key)).filter(k => k.startsWith('recent:F'))
  expect(await rows()).toEqual(['recent:F12', 'recent:F10'])
  expect((await ui.find({ key: 'recent:F10' }))?.text).toMatch(new RegExp(`^${dayText(isoDay(PANE_NOW))} +F10 +closed today +@asha$`))
  expect((await ui.find({ key: 'recent:back' }))?.props.hotkey).toBe('d')
  expect((await ui.find({ key: 'recent:window' }))?.props.hotkey).toBe('w')
  await ui.press({ key: 'recent:window' })
  expect((await ui.find({ key: 'recent:head' }))?.text).toMatch(/last 30 days · 3/)
  expect(await rows()).toEqual(['recent:F12', 'recent:F10', 'recent:F11'])
  await ui.press({ key: 'recent:F11' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await state($, 'expanded')).toBe('F11')
  expect(await rowKeys(ui)).toEqual(['row:F11'])
  await ui.press({ key: 'tab:dashboard' })
  expect(await ui.find({ key: 'recent:head' })).toBeUndefined()   // the list closed as the ticket opened
  await ui.press({ key: 'insight:recent' })
  await ui.press({ key: 'recent:back' })
  expect(await ui.find({ key: 'recent:head' })).toBeUndefined()
  expect(await ui.find({ key: 'insight:grid:head' })).toBeDefined()
  await ui.unmount()
})

// B56: Esc on the board while Recently closed is up: the list goes, the board stays (the list
// opens the pane closeOnEscape, as a form does); with the list gone, Esc is the board's own again.
const CLOSER: Plugin = {
  name: 'closer',
  register(on) { on('command.run', { command: 'close' }, async ($, e) => { await $.ui.close({ id: e.args ?? '' }); return { text: 'closed' } }) },
}
const WITH_CLOSE = { plugins: [PEEK, CLOSER] }
test('B56: Esc closes the Recently closed list, not the board; the next Esc is the board\'s', WITH_CLOSE, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': closedBoard() })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:recent' })
  expect(w.opens.at(-1)?.closeOnEscape).toBe(true)
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(await ui.find({ key: 'recent:head' })).toBeUndefined()
  expect(await ui.find({ key: 'insight:grid:head' })).toBeDefined()
  expect(w.closes).toEqual([])                              // refused: the board stays
  expect(w.opens.at(-1)?.closeOnEscape).toBeUndefined()
  expect(await state($, 'tab')).toBe('dashboard')
  // a tab switch takes the list down, so a return to the Dashboard never shows it without its Esc
  await ui.press({ key: 'insight:recent' })
  await ui.press({ key: 'tab:tickets' })
  expect(w.opens.at(-1)?.closeOnEscape).toBeUndefined()
  await ui.press({ key: 'tab:dashboard' })
  expect(await ui.find({ key: 'recent:head' })).toBeUndefined()
  await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
  expect(w.closes).toEqual(['ops-board'])
  await ui.unmount()
})

// B56: up/down on the list walk its rows (the ring follows, the row's ID inverse), Enter is the row's
// own press; a list taller than the pane is windowed so the selected row stays drawn.
const longClosed = () => Array.from({ length: 30 }, (_, i) => `- [x] F${100 + i} — closed ${i} **Done ${isoDay(PANE_NOW)}** [owner: @asha]`).join('\n') + '\n'
test('B56: up/down walk the Recently closed rows and keep the selected row in a short pane', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': longClosed() })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100, scroll: { offset: 0, bodyRows: 12 } })
  await ui.press({ key: 'insight:recent' })
  const shown = async () => (await ui.findAll({ type: 'Button' })).map(b => String(b.key)).filter(k => /^recent:F\d/.test(k))
  const inverse = async (id: string) => !!(await ui.find({ key: 'recent:' + id }))?.children.some(c => (c as { props?: { inverse?: boolean } }).props?.inverse)
  const first = (await shown())[0]!
  expect(await shown()).not.toHaveLength(30)                // windowed to the pane
  expect(await ui.find({ key: 'recent:more' })).toBeDefined()
  expect(await inverse(first.slice('recent:'.length))).toBe(true)
  const arrow = async (by: number) => { await $.ui.scroll({ component: 'Pane', requestId: PANE_ID, offset: 0, by, bodyRows: 12, contentRows: 40, origin: { kind: 'person' } }); await clock.settle() }
  await arrow(1)
  const second = (await shown())[1]!
  expect(await inverse(second.slice('recent:'.length))).toBe(true)
  expect(await inverse(first.slice('recent:'.length))).toBe(false)
  for (let i = 0; i < 40; i++) await arrow(1)              // past the end: clamps on the last row
  const rows = await shown()
  const last = rows.at(-1)!
  expect(await inverse(last.slice('recent:'.length))).toBe(true)
  expect(await ui.find({ key: 'recent:more' })).toBeUndefined()   // the last row reached: nothing more below
  expect(rows).not.toContain(first)                         // the window followed the selection down
  await arrow(-1)
  expect(await inverse(rows.at(-2)!.slice('recent:'.length))).toBe(true)
  expect(w.scrolls).toBe(0)                                 // the arrows never scrolled the pane itself
  await ui.unmount()
})

// F235: TICKETS-archive.md's closed rows count in Status, the totals, the grid and Recently closed;
// a count made only of archived rows is text (they are not on the Tickets tab)
test('F235: the archive counts on the Dashboard; archived-only counts and rows are text', WITH, async ($, on) => {
  const archive = [
    `- [x] F2 — archived close **Done ${isoDay(PANE_NOW, 3)}** [owner: @cara]`,
    `- [-] B9 — archived cancel **Cancelled ${isoDay(PANE_NOW, 40)}** [owner: @asha]`,
    '- [x] F3 — archived undated',
    '',
  ].join('\n')
  const [, clock] = world(on, { '/r/TICKETS.md': closedBoard(), '/r/TICKETS-archive.md': archive })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  expect((await ui.find({ key: 'insight:closed' }))?.text).toBe('Closed 7')   // 4 on the board + 3 archived
  expect((await ui.find({ key: 'insight:total' }))?.text).toBe('Total 8')
  expect((await ui.find({ key: 'insight:box:x' }))?.text).toMatch(/^Done +5$/)
  expect((await ui.find({ key: 'insight:box:-' }))?.text).toMatch(/^Cancelled +2$/)
  expect(await ui.find({ key: 'insight:sec:owner' })).toBeUndefined()
  expect(await ui.find({ key: 'insight:sec:priority' })).toBeUndefined()
  expect((await ui.find({ key: 'insight:grid:owner:@asha' }))?.text).toMatch(/ 1 │ +3 +1$/)
  expect((await ui.find({ key: 'insight:grid:owner:@cara' }))?.text).toMatch(/ · │ +1 +1$/)
  expect(await ui.find({ type: 'Text', text: 'closed since ' + dayText(isoDay(PANE_NOW, 40), true) })).toBeDefined()
  const buttons = (await ui.findAll({ type: 'Button' })).map(b => String(b.key))
  expect(buttons.includes('insight:closed')).toBe(true)              // board rows in it: a link
  expect(buttons.includes('insight:cl:@cara/')).toBe(false)          // archived only: text
  expect((await ui.find({ key: 'insight:cl:@cara/' }))?.type).toBe('Box')
  await ui.press({ key: 'insight:recent' })
  expect((await ui.find({ key: 'recent:head' }))?.text).toMatch(/last 7 days · 3/)
  const row = await ui.find({ key: 'recent:F2' })
  expect([row?.type, /archived +@cara$/.test(row?.text ?? '')]).toEqual(['Box', true])
  expect((await ui.find({ key: 'recent:F10' }))?.type).toBe('Button')
  await ui.unmount()
})

// F237: the Testers grid below Open + closed - a line per tester, its counts links; an archived-only close is text
test('F237: the pane draws the Testers grid, its cells open Tickets filtered to that tester and column', WITH, async ($, on) => {
  const board = [
    '- [c] F1 — coded [owner: @asha] [tester: @ben]',
    '- [%] F3 — passed then failed [tester: @ben] [verified: PASS 2026-11-30] [verified: FAIL 2026-12-01]',
    '- [%] F4 — an owner check [verified: OWNER 2026-12-01]',
    '- [^] F5 — live [tester: @ben] [live-tester: @dee]',
    `- [x] F10 — closed today **Done ${isoDay(PANE_NOW)}** [tester: @ben]`,
    '',
  ].join('\n')
  const archive = `- [x] F20 — archived close **Done ${isoDay(PANE_NOW, 2)}** [tester: @fay]\n`
  const [, clock] = world(on, { '/r/TICKETS.md': board, '/r/TICKETS-archive.md': archive })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 150 })
  await ui.press({ key: 'insight:testers:view' })   // F243: these counts are the Total view's
  expect(await ui.find({ type: 'Text', text: 'Testers' })).toBeDefined()
  // the Testers grid is below Open + closed
  expect((await ui.findAll({ type: 'Box' })).map(b => String(b.key)).filter(k => ['insight:grid', 'insight:testers:viewline', 'insight:testers'].includes(k))).toEqual(['insight:grid', 'insight:testers:viewline', 'insight:testers'])
  expect(await ui.find({ type: 'Text', text: 'verified since ' + dayText(isoDay(PANE_NOW, 2), true) })).toBeDefined()
  expect((await ui.find({ key: 'insight:testers:head' }))?.text).toMatch(/Assigned +Coded +Pass +Owner +Fail +Bnc +Live +BnP +BnF +Live pass +Live fail +Total │ Closed +Last 7d$/)   // F241: Assigned first; F243: the live columns
  expect((await ui.find({ key: 'insight:testers:tester:@ben' }))?.text).toMatch(/^@ben +2 +1 +· +· +1 +· +· +·( +·){3} +2 │ +1 +1$/)
  expect((await ui.find({ key: 'insight:testers:tester:@dee' }))?.text).toMatch(/^@dee +1( +·){5} +1( +·){4} +1 │ +· +·$/)
  expect((await ui.find({ key: 'insight:testers:tester:@fay' }))?.text).toMatch(/^@fay( +·){12} │ +1 +1$/)
  expect((await ui.find({ key: 'insight:testers:tester:' }))?.text).toMatch(/^Unassigned +1 +· +· +1 +· +· +· +·( +·){3} +1 │ +· +·$/)
  expect((await ui.find({ key: 'insight:testers:note:ts-sum' }))?.text).toMatch(/^Total +4 +1 +· +1 +1 +· +1( +·){4} +4 │ +2 +2$/)
  expect((await ui.find({ key: 'insight:testers:fails' }))?.text).toBe('1 failed still in Testing')
  expect((await ui.find({ key: 'insight:testers:hint' }))?.text).toBe('assign testers from Tickets (a, tester)')
  const buttons = (await ui.findAll({ type: 'Button' })).map(b => String(b.key))
  for (const k of ['insight:ts:@ben/assigned', 'insight:ts:/assigned', 'insight:ts:@ben/coded', 'insight:ts:@ben/fail', 'insight:ts:@ben/', 'insight:tcl:@ben/', 'insight:ts:@dee/live', 'insight:ts:/owner']) expect([k, buttons.includes(k)]).toEqual([k, true])
  expect(buttons.includes('insight:tcl:@fay/')).toBe(false)   // archived only: text
  expect(buttons.some(k => k.startsWith('insight:note:ts-sum'))).toBe(false)   // the Total line is text
  await ui.press({ key: 'insight:ts:@ben/fail' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await rowKeys(ui)).toEqual(['row:F3'])
  await ui.unmount()
  // a narrow pane drops the closed columns first; every open column stays (F241: in their short forms)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const narrow = await mountPane($, 'terminal', { ...PANE, bodyColumns: 54 })
  expect((await narrow.find({ key: 'insight:testers:head' }))?.text).toMatch(/Asg +Cod +Pas +Own +Fai +Bnc +Liv +BnP +BnF +LvP +LvF +Tot$/)
  expect((await narrow.findAll({ type: 'Button' })).some(b => String(b.key).startsWith('insight:tcl:'))).toBe(false)
  await narrow.unmount()
})

// F243: the Testers view - P1+P2 at start, t / the label cycles Total and Last 30 days; every cell follows it
test('F243: the pane Testers grid opens on P1+P2, its label cycles the view, a cell opens that view\'s tickets', WITH, async ($, on) => {
  const board = [
    `- [c] F1 — coded, logged ${isoDay(PANE_NOW, 3)} [tester: @ben] [priority: P1]`,
    '- [%] F3 — passed long ago [tester: @ben] [priority: P3] [verified: PASS 1969-06-01]',
    '- [^] F5 — live [tester: @ben] [live-tester: @dee] [priority: P2]',
    `- [x] F6 — live pass **Done ${isoDay(PANE_NOW, 1)}** [live-tester: @dee] [priority: P3]`,
    '- [~] F7 — live fail [tester: @ben] [live-tester: @dee] [priority: P1]',
    '',
  ].join('\n')
  const [, clock] = world(on, { '/r/TICKETS.md': board })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 150 })
  const line = async (k: string) => (await ui.find({ key: 'insight:testers:' + k }))?.text
  const view = async () => await ui.find({ key: 'insight:testers:view' })
  const viewName = async () => (await ui.find({ key: 'insight:testers:viewname' }))?.text   // F246
  const W = `${isoDay(PANE_NOW, 29)}..${isoDay(PANE_NOW)}`
  // P1+P2 at start
  expect((await view())?.type).toBe('Button')
  expect((await view())?.props.hotkey).toBe('t')
  expect((await view())?.text).toBe('toggle view')
  expect(await viewName()).toBe('View - P1+P2')
  expect(await line('head')).toMatch(/^ +Assigned +Coded +Pass +Owner +Fail +Bnc +Live +BnP +BnF +Live pass +Live fail +Total │ Closed +Last 7d$/)
  expect(await line('tester:@ben')).toMatch(/^@ben +2 +1( +·){9} +1 │ +· +·$/)
  expect(await line('tester:@dee')).toMatch(/^@dee +1( +·){4} +· +1( +·){3} +1 +1 │ +· +·$/)
  expect(await line('tester:')).toMatch(/^Unassigned( +·){12} │ +· +·$/)
  expect(await line('note:ts-sum')).toMatch(/^Total +3 +1( +·){3} +· +1( +·){3} +1 +2 │ +· +·$/)
  const keys = async () => (await ui.findAll({ type: 'Button' })).map(b => String(b.key))
  for (const k of ['insight:ts:@ben/assigned/p12', 'insight:ts:@dee/livefail/p12', 'insight:ts:@ben//p12']) expect([k, (await keys()).includes(k)]).toEqual([k, true])
  expect((await keys()).some(k => /^insight:(ts|tcl):/.test(k) && !k.endsWith('/p12'))).toBe(false)   // no cell of another view
  // Total
  await ui.press({ key: 'insight:testers:view' })
  expect(await viewName()).toBe('View - Total')
  expect(await line('tester:@ben')).toMatch(/^@ben +3 +1 +1( +·){8} +2 │ +· +·$/)
  expect(await line('tester:@dee')).toMatch(/^@dee +1( +·){4} +· +1( +·){2} +1 +1 +1 │ +1 +1$/)
  expect((await keys()).includes('insight:ts:@dee/livepass')).toBe(true)
  // Last 30 days: F3 (an old date) and the undated F5 and F7 fall out
  await ui.press({ key: 'insight:testers:view' })
  expect(await viewName()).toBe('View - Last 30 days')
  expect(await line('tester:@ben')).toMatch(/^@ben +1 +1( +·){9} +1 │ +· +·$/)
  expect(await line('tester:@dee')).toMatch(/^@dee( +·){9} +1 +· +· │ +1 +1$/)
  expect((await keys()).includes(`insight:ts:@dee/livepass/${W}`)).toBe(true)
  // round to P1+P2; a cell opens Tickets cut to that view's tickets
  await ui.press({ key: 'insight:testers:view' })
  expect(await viewName()).toBe('View - P1+P2')
  await ui.press({ key: 'insight:ts:@dee/livefail/p12' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await rowKeys(ui)).toEqual(['row:F7'])
  await ui.unmount()
  // The twelve columns no longer fit at 40. Keep the view picker available.
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const narrow = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40 })
  expect(await narrow.find({ key: 'insight:testers:head' })).toBeUndefined()
  expect((await narrow.find({ key: 'insight:testers:narrow' }))?.text).toBe('needs a wider pane')
  expect((await narrow.find({ key: 'insight:testers:title' }))?.props.flexWrap).toBe('wrap')
  expect((await narrow.find({ key: 'insight:testers:view' }))?.props.hotkey).toBe('t')
  await narrow.unmount()
})

// F195: each Dashboard panel title is a press target that opens its tab, as the TUI's titles do
test('F195: pressing each Dashboard panel title switches to its tab', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  await start($, clock)
  for (const bodyColumns of [60, 100]) {
    for (const [title, tab] of [['HEALTH', 'health'], ['WORKFLOWS', 'runs'], ['MESSAGES', 'messages']] as const) {   // F224: no Tickets panel; F232: titles drawn uppercase
      await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
      await clock.settle()
      const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
      const button = await ui.find({ key: 'panel:' + tab })
      expect([tab, button?.type, button?.text]).toEqual([tab, 'Button', title])
      await ui.press({ key: 'panel:' + tab })
      expect([bodyColumns, title, await state($, 'tab')]).toEqual([bodyColumns, title, tab])
      await ui.unmount()
    }
  }
})

// F215 review: an insight press after the Team view lands on the filtered list, not the team
test('F215: an insight press from the Dashboard closes a Team view left open on Tickets', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD, '/r/.skillator/team.md': TEAM })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'key:team' })
  expect(await ui.find({ key: 'member:@asha' })).toBeDefined()   // the Team view is up
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:app:ui' })
  expect(await state($, 'tab')).toBe('tickets')
  expect(await ui.find({ key: 'member:@asha' })).toBeUndefined()
  expect(await rowKeys(ui)).toEqual(['row:B1', 'row:F6'])
  await ui.unmount()
})

// F215 review: a closed or deferred insight counts what the list shows, not the open tickets
test('F215: the count line under a Closed or Deferred insight counts the tickets shown', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 100 })
  await ui.press({ key: 'insight:closed' })
  expect((await ui.find({ key: 'count' }))?.text).toBe('3 match')
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:box:>' })
  expect(await rowKeys(ui)).toEqual(['row:A1'])
  expect((await ui.find({ key: 'count' }))?.text).toBe('1 match')
  await ui.press({ key: 'tab:dashboard' })
  await ui.press({ key: 'insight:app:ui' })
  expect((await ui.find({ key: 'count' }))?.text).toBe('2 open match · 8 hidden by filter')
  await ui.unmount()
})

// F215 review: in a narrow pane the only button is cut so the filter row stays one row
test('F215: at 34 columns the only button fits the filter row', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': INSIGHT_BOARD })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 34 })
  await ui.press({ key: 'insight:box:^' })
  expect(await state($, 'tab')).toBe('tickets')
  const only = (await ui.find({ key: 'key:only' }))?.text ?? ''
  expect(await ui.find({ key: 'key:group-state' })).toBeDefined()
  expect(await ui.find({ key: 'key:group-priority' })).toBeDefined()
  expect(await ui.find({ key: 'key:group-both' })).toBeDefined()
  expect(only.startsWith('only')).toBe(true)
  expect((await ui.find({ key: 'key:only' }))?.text.length).toBeLessThanOrEqual(16)   // F271: grouping uses more of the row; only is truncated
  await ui.unmount()
})

test('F280: the Tickets tab shows the missing-tag notice; a count filters, again clears', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': TAGS_BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 80 })
  await ui.press({ key: 'tab:tickets' })
  expect((await ui.find({ key: 'notice:missing:app' }))?.text).toBe('2 no app')
  expect((await ui.find({ key: 'notice:missing:owner' }))?.text).toBe('3 no owner')
  expect((await ui.find({ key: 'notice:missing:tester' }))?.text).toBe('3 no tester')
  expect((await ui.find({ key: 'notice:missing:priority' }))?.text).toBe('1 no priority')
  await ui.press({ key: 'notice:missing:tester' })
  expect(((await state($, 'filter')) as { only: string | null }).only).toBe('missing:tester')
  expect((await rowKeys(ui)).sort()).toEqual(['row:F2', 'row:F3', 'row:F6'])
  expect((await ui.find({ key: 'count' }))?.text).toBe('3 open match · 1 hidden by filter')
  expect((await ui.find({ key: 'notice:missing:tester' }))?.text).toBe('3 no tester')   // counts do not follow the filter
  await ui.press({ key: 'notice:missing:tester' })
  expect(((await state($, 'filter')) as { only: string | null }).only).toBe(null)
  await ui.unmount()
})

test('F280: at 40 columns the notice is one short line', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': TAGS_BOARD })
  await start($, clock)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 40 })
  await ui.press({ key: 'tab:tickets' })
  expect((await ui.find({ key: 'notice:missing:owner' }))?.text).toBe('3 own')
  expect(((await ui.find({ key: 'notice' }))?.text ?? '').length).toBeLessThanOrEqual(40)
  await ui.unmount()
})

// one world per test (the kit registers hooks before the first $ call)
test('F280: with nothing missing the notice is not drawn', WITH, async ($, on) => {
  const [, clock2] = world(on, { '/r/TICKETS.md': '# T\n\n## F\n\n- [ ] F1 — x [app: a] [priority: P1] [owner: @a] [tester: @a]\n' })
  await start($, clock2)
  const ui2 = await mountPane($, 'terminal', { ...PANE, bodyColumns: 80 })
  await ui2.press({ key: 'tab:tickets' })
  expect(await ui2.find({ key: 'notice' })).toBeUndefined()
  await ui2.unmount()
})

test('F282: Tickets tab shows short title, planned run badge, expanded description, and jump-to-run', WITH, async ($, on) => {
  const board = '# TICKETS\n\n## Features\n- [ ] F281 — Workflows tab: run dot color. Full long description explaining all four lifecycle colors [app: ops-board] [priority: P1] [owner: @sher] [tester: @sher]\n'
  const [w, clock] = world(on, { '/r/TICKETS.md': board, '/s/skills/tickets-zordon/scripts/ticket-meta.sh': '#!/bin/sh' }, true, undefined, { SKILLATOR_ROOT: '/s', HOME: '/h' })
  w.answer = a => a.includes('list') ? ran('RUN-0056  F281 dot color                              0/1 done\n')
    : a.includes('resume') ? ran('## Chain\ndriver: -     hold: -     mode: workflow\n### AB12 - stage 1 - F281 run dot\ntickets: F281 build/sonnet\nfiles: -\nprompt: |\n  do F281\n') : null
  await start($, clock)
  await clock.advance(30_000)
  const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns: 96 })
  await ui.press({ key: 'head: ' })
  const row = await ui.find({ key: 'row:F281' })
  expect(row?.text).toContain('Workflows tab: run dot color')
  expect(row?.text).not.toContain('Full long description')
  expect(row?.text).toContain('RUN-0056 (planned)')
  await ui.press({ key: 'row:F281' })
  const raw = await ui.find({ key: 'raw:F281' })
  expect(raw?.text).toContain('Full long description explaining all four lifecycle colors')
  expect(raw?.text).not.toContain('[app: ops-board]')
  const jump = await ui.find({ key: 'jump-run:F281' })
  expect(jump?.text).toContain('RUN-0056 (planned)')
  await ui.press({ key: 'jump-run:F281' })
  expect(await state($, 'tab')).toBe('runs')
  expect(await state($, 'openRunIds')).toEqual(['RUN-0056'])
  await ui.unmount()
})

test('F283: Tickets command bar is pinned above long list across 40/60/80/120 cols and action buttons are tinted while rows are not', WITH, async ($, on) => {
  const many = '# Tickets\n\n## Open\n\n' + Array.from({ length: 45 }, (_, i) => `- [ ] F${i + 1} — Ticket item ${i + 1} [app: ops-board]`).join('\n') + '\n'
  const [, clock] = world(on, { '/r/TICKETS.md': many })
  await start($, clock)
  for (const bodyColumns of [40, 60, 80, 120]) {
    const ui = await mountPane($, 'terminal', { ...PANE, bodyColumns })
    await ui.press({ key: 'tab:tickets' })
    if (!(await ui.find({ key: 'row:F1' }))) await ui.press({ key: 'head: ' })
    const nodes = await ui.findAll({})
    const keysIdx = nodes.findIndex(n => n.key === 'keys')
    const headIdx = nodes.findIndex(n => n.key === 'head: ')
    const firstRowIdx = nodes.findIndex(n => n.key === 'row:F1')
    expect(keysIdx).toBeGreaterThanOrEqual(0)
    expect(headIdx).toBeGreaterThan(keysIdx)
    expect(firstRowIdx).toBeGreaterThan(keysIdx)

    // B70: action buttons share BUTTON_BG (#7eb6e8); tabs use TAB_BG (#8a6828); rows stay untinted
    const assignBtn = await ui.find({ key: 'key:assign' })
    const activeTab = await ui.find({ key: 'tab:tickets' })
    const inactiveTab = await ui.find({ key: 'tab:dashboard' })
    const row = await ui.find({ key: 'row:F1' })
    expect(assignBtn?.text).toBe('assign')
    expect(JSON.stringify(assignBtn)).toContain('"backgroundColor":"#7eb6e8"')
    expect(JSON.stringify(assignBtn)).toContain('"color":"#0b2036"')
    expect(JSON.stringify(activeTab)).toContain('"backgroundColor":"#e0b15a"')
    expect(JSON.stringify(activeTab)).toContain('"color":"#1a1408"')
    expect(JSON.stringify(inactiveTab)).toContain('"backgroundColor":"#8a6828"')
    expect(JSON.stringify(inactiveTab)).toContain('"color":"#fff6e0"')
    expect(JSON.stringify(inactiveTab)).not.toContain('"backgroundColor":"#7eb6e8"')
    expect(JSON.stringify(row)).not.toContain('"backgroundColor":"#7eb6e8"')
    expect(JSON.stringify(row)).not.toContain('"backgroundColor":"#8a6828"')
    await ui.unmount()
  }
})

// F313: `ask` on the Dashboard quick row - the Tickets `ask` text, a short toast
test('F313: ask sends the open-questions prompt from the Dashboard, hotkey a, one owner per key', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const submits: string[] = [], toasts: string[] = []
  on('prompt.submit', ($, e) => { submits.push(e.text); return { text: e.text } })
  on('ui.toast', ($, e) => { toasts.push(e.text); return { value: undefined } })
  await start($, clock)
  await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
  await clock.settle()
  const ui = await mountPane($, 'terminal')
  const ask = await ui.find({ key: 'quick:ask' })
  expect(ask?.text).toBe('ask')
  expect(ask?.props.hotkey).toBe('a')
  const keys = (await ui.findAll({ type: 'Button' })).map(b => b.props.hotkey).filter(Boolean)
  expect(new Set(keys).size).toBe(keys.length)
  await ui.press({ key: 'quick:ask' })
  await clock.settle()
  expect(submits).toEqual([decideQuestionsPrompt()])
  expect(toasts.at(-1)).toBe('✓ Sent to session: ask')
  await ui.unmount()
})

// A277: `[app: all]` put `all` in the app filter twice; the host refuses a list naming one value twice and drew no pane.
for (const more of [0, 70]) {
  test(`A277: an app called all and a handle listed twice are one filter entry each, ${more ? 'paged' : 'as Selects'}`, WITH, async ($, on) => {
    const tickets = ['[app: all]', '[app: web]', '[app: all, web]', ...Array.from({ length: more }, (_, i) => `[app: b${i}]`)].map((tag, i) => `- [ ] F${i + 1} — ticket ${i + 1} ${tag}`)
    const [, clock] = world(on, { '/r/TICKETS.md': `# Tickets\n\n## Open\n\n${tickets.join('\n')}\n`,
      '/r/.skillator/team.md': '# Team\n\n- @asha: a@example.com\n- @asha: b@example.com\n' })
    await start($, clock)
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'key:filter' })
    const values = async (key: string) => ((await ui.find({ key }))?.props.options as { value: string }[]).map(o => o.value)
    expect(await values('sel:who')).toEqual(['all', '@asha'])
    if (more) {
      await ui.press({ key: 'sel:app' })
      expect((await ui.findAll({ type: 'Button' })).filter(b => b.key === 'filter:option:all')).toHaveLength(1)
      while (!await ui.find({ key: 'filter:option:web' })) await ui.press({ key: 'filter:next' })
      await ui.press({ key: 'filter:option:web' })
      expect((await ui.find({ key: 'count' }))?.text).toContain('2 open match')
      await ui.press({ key: 'sel:app' })
      await ui.press({ key: 'filter:option:all' })
    } else {
      expect(await values('sel:app')).toEqual(['all', 'web'])
      await ui.select({ key: 'sel:app', value: 'web' })
      expect((await ui.find({ key: 'count' }))?.text).toContain('2 open match')
      await ui.select({ key: 'sel:app', value: 'all' })
    }
    expect(await state($, 'filter')).toMatchObject({ app: null })   // `all` is every ticket, not the app of that name
    await ui.unmount()
  })
}

// A288: the host refuses an option with a control character and drew no pane; a zero-width space made a second `all`.
test('A288: an app name with a control or an invisible character is a normal filter entry', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] F1 — one [app: we\x01b]\n- [ ] F2 — two [app: web]\n- [ ] F3 — three [app: all\u200b, \x02]\n' })
  await start($, clock)
  const ui = await mountPane($, 'terminal')
  await ui.press({ key: 'key:filter' })
  expect(((await ui.find({ key: 'sel:app' }))?.props.options as { value: string }[]).map(o => o.value)).toEqual(['all', 'web'])
  await ui.select({ key: 'sel:app', value: 'web' })
  expect((await ui.find({ key: 'count' }))?.text).toContain('2 open match')
  await ui.unmount()
})

// F227: the pane draws the same colours as the terminal board (ops/tests/versions.test.mts)
for (const surface of ['terminal', 'desktop'] as const) {
  test(`${surface}: F227 the Dashboard - usage by level, owner and app hues, Unowned and zeros dim, sums bold`, WITH, async ($, on) => {
    const board = ['# Tickets', '- [ ] F1 — one [owner: @ikran] [app: ops-board] [priority: P1]', '- [~] F2 — two [app: skillator] [priority: P2]', ''].join('\n')
    const [, clock] = world(on, { '/r/TICKETS.md': board })
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [
      { kind: 'five_hour', percentUsed: 75, isEnforced: true }, { kind: 'seven_day', percentUsed: 97, isEnforced: true }] } }))
    await start($, clock)
    await $.command.run({ command: 'ops', args: 'dashboard', ...RUN })
    await clock.settle()
    const ui = await mountPane($, surface, { ...PANE, bodyColumns: 120 })
    const texts = await ui.findAll({ type: 'Text' })
    const style = (text: string | RegExp) => {
      const t = texts.filter(x => typeof text === 'string' ? x.text.trim() === text : text.test(x.text)).at(-1)   // a line of one part gives two nodes; the inner one has the style
      return t && { color: t.props.color, dim: !!t.props.dimColor, bold: !!t.props.bold }
    }
    expect(style('75%')).toEqual({ color: 'warning', dim: false, bold: false })
    expect(style('97%')).toEqual({ color: 'error', dim: false, bold: false })
    expect(style('0 unread')?.dim).toBe(true)
    expect(style('@ikran')).toEqual({ color: hueOf('@ikran'), dim: false, bold: false })
    expect(style(/^ops-board +1$/)?.color).toBe(hueOf('ops-board'))
    expect(style('Unowned')).toEqual({ color: undefined, dim: true, bold: false })
    expect(style('Total')?.bold).toBe(true)
    const zeros = texts.filter(t => t.text.trim() === '·' && t.props.color === undefined)
    expect(zeros.length).toBeGreaterThan(0)
    expect(zeros.every(t => t.props.dimColor === true)).toBe(true)
    await ui.unmount()
  })
}
