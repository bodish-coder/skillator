import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBoard } from '../../hooks/lib/board'
import { buildModel, expandedDescription, rowText, shortTitle, ticketRunMap, UNI, wrapDescription } from '../../hooks/lib/ticketsmodel'
import { initial, point, reduce, viewOf } from '../state'
import { frameSegs } from '../draw'
import type { RunView } from '../../types'

const BOARD_MD = [
  '# TICKETS',
  '',
  '## Features',
  '- [ ] F281 — Workflows tab: run dot color. Full long description explaining yellow planned, blue complete, green merged, white pushed in detail [app: ops-board] [priority: P1] [owner: @sher] [tester: @sher] (@ag-9065:sher:direct)',
  '- [~] F279 — Shift handover across profiles. Active run ticket with extra context [app: skillator] [priority: P2] [owner: @sher]',
  '- [ ] F283 — Plain ticket without a run [app: skillator] [owner: @vidul]',
  '',
].join('\n')

const RUNS: RunView[] = [
  {
    id: 'RUN-0056', title: 'F281 dot color', done: 0, total: 2, planned: true,
    stages: [{ n: 1, code: 'S1', ticket: 'F281', title: 'run dot', after: '-', files: '-', state: 'pending', model: null }],
    decisions: [],
  },
  {
    id: 'RUN-0055', title: 'F279 shift', done: 2, total: 4, planned: false,
    stages: [{ n: 1, code: 'S1', ticket: 'F279', title: 'shift', after: '-', files: '-', state: '~', model: null }],
    decisions: [],
  },
  {
    id: 'RUN-0050', title: 'Finished run', done: 2, total: 2, planned: false,
    stages: [{ n: 1, code: 'S1', ticket: 'F283', title: 'old', after: '-', files: '-', state: 'x', model: null }],
    decisions: [],
  },
]

test('F282: shortTitle cuts at first sentence and caps long titles', () => {
  assert.equal(shortTitle('Workflows tab: run dot color. Full long description here'), 'Workflows tab: run dot color')
  assert.equal(shortTitle('Plain short title'), 'Plain short title')
  const long = 'A very long title without any period that goes well past sixty characters in total'
  const s = shortTitle(long, 60)
  assert.ok(s.length <= 60)
  assert.ok(!s.endsWith(' '))
})

test('F282: ticketRunMap maps planned and active runs, ignores finished runs', () => {
  const map = ticketRunMap(RUNS)
  assert.equal(map.get('F281')?.label, 'RUN-0056 (planned)')
  assert.equal(map.get('F279')?.label, 'RUN-0055 (2/4)')
  assert.equal(map.has('F283'), false)
  // A290: a landed stage of an old run does not claim the ticket another run has in flight
  const old: RunView = { ...RUNS[1]!, id: 'RUN-0012', done: 1, stages: [{ ...RUNS[1]!.stages[0]!, state: 'x' }] }
  assert.equal(ticketRunMap([old, RUNS[1]!]).get('F279')?.id, 'RUN-0055')
})

test('F282: rowText shows short title + run across 40, 54, and 96 cols', () => {
  const board = parseBoard(BOARD_MD, 'TICKETS.md', 1, BOARD_MD.length)
  const t = board.tickets[0]!
  const run = ticketRunMap(RUNS).get('F281')!

  const wide = rowText(t, 96, UNI, false, false, 0, run)
  assert.ok(wide.text.includes('Workflows tab: run dot color'))
  assert.ok(!wide.text.includes('Full long description'))
  assert.ok(wide.text.includes('RUN-0056 (planned)'))
  assert.equal(wide.runText, 'RUN-0056 (planned)')

  const mid = rowText(t, 54, UNI, false, false, 0, run)   // F286: under 56 columns the run drops, the person stays
  assert.equal(mid.runText, null)
  assert.ok(mid.text.endsWith('@sher'))
  assert.equal(rowText(t, 60, UNI, false, false, 0, run).runText, 'RUN-0056')

  const narrow = rowText(t, 40, UNI, false, false, 0, run)
  assert.equal(narrow.runText, null)
  assert.ok(narrow.text.includes('F281'))
})

test('F282: expandedDescription strips prefix and tags and wraps cleanly', () => {
  const board = parseBoard(BOARD_MD, 'TICKETS.md', 1, BOARD_MD.length)
  const desc = expandedDescription(board.tickets[0]!)
  assert.ok(desc.startsWith('Workflows tab: run dot color. Full long description'))
  assert.ok(!desc.includes('[app: ops-board]'))
  assert.ok(!desc.includes('@ag-9065'))
  const lines = wrapDescription(desc, 40)
  assert.ok(lines.length >= 2)
  assert.ok(lines.every(l => l.length <= 40))
})

test('F282: standalone draw shows planned run, expanded description, and jump-run switches to Workflows', () => {
  const board = parseBoard(BOARD_MD, 'TICKETS.md', 1, BOARD_MD.length)
  let s = {
    ...initial(96, 30),
    board,
    runs: RUNS,
    open: [' ', '~'],
    selected: 'F281',
    expanded: null as string | null,
  }
  const m = buildModel(viewOf(s))
  assert.equal(m.ticketRuns.get('F281')?.id, 'RUN-0056')

  const collapsed = frameSegs(s).map(r => r.map(g => g.text).join('')).join('\n')
  assert.ok(collapsed.includes('RUN-0056 (planned)'))
  assert.ok(collapsed.includes('RUN-0055 (2/4)'))
  assert.ok(!collapsed.includes('RUN-0050'))
  assert.ok(!collapsed.includes('Full long description explaining'))

  // Expand F281 via Enter
  s = reduce(s, { name: 'return' }).state
  assert.equal(s.expanded, 'F281')
  const expandedRows = frameSegs(s)
  const expandedText = expandedRows.map(r => r.map(g => g.text).join('')).join('\n')
  assert.ok(expandedText.includes('Full long description explaining'))
  assert.ok(expandedText.includes('↗ RUN-0056 (planned)'))

  // Clicking jump-run switches to Workflows tab with RUN-0056 open and selected
  const jumped = point(s, { kind: 'jump-run', id: 'RUN-0056' }).state
  assert.equal(jumped.tab, 'runs')
  assert.ok(jumped.runsOpen.includes('runs'))
  assert.ok(jumped.openRunIds.includes('RUN-0056'))
  assert.equal(jumped.runsSelected, 'RUN-0056')
})
