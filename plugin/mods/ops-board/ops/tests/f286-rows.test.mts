import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBoard } from '../../hooks/lib/board'
import { initial } from '../state'
import { frameSegs } from '../draw'
import type { RunView } from '../../types'

// F286: every collapsed ticket is one line - priority, ID, short title, person, run badge. The person is the
// tester while testing ([%] tester; [b] bench-tester else tester; [^] live-tester else tester), else the owner.
const BOARD_MD = [
  '# TICKETS',
  '',
  '## Features',
  '- [%] F1 — Dev testing row. More words that stay hidden [priority: P1] [app: web] [owner: @sher] [tester: @asha]',
  '- [b] F2 — Bench row [priority: P2] [owner: @sher] [tester: @asha] [bench-tester: @ravi]',
  '- [^] F3 — Live row [owner: @sher] [tester: @asha] [live-tester: @lena]',
  '- [^] F4 — Live row no live tester [owner: @sher] [tester: @asha]',
  '- [ ] F5 — Pending row [priority: P3] [app: web] [owner: @vidul] [tester: @asha]',
  '',
].join('\n')
const RUNS: RunView[] = [{
  id: 'RUN-0099', title: 'r', done: 1, total: 3, planned: false,
  stages: [{ n: 1, code: 'S1', ticket: 'F5', title: 'x', after: '-', files: '-', state: '~', model: null }],
  decisions: [],
}]

const frame = (cols: number, expanded: string | null = null) => {
  const board = parseBoard(BOARD_MD, 'TICKETS.md', 1, BOARD_MD.length)
  const s = { ...initial(cols, 40), board, runs: RUNS, open: ['%', 'b', '^', ' '], selected: null, expanded }
  return frameSegs(s).map(r => r.map(g => g.text).join(''))
}
const rowOf = (lines: string[], id: string) => lines.find(l => new RegExp(`\\s${id}\\s`).test(l))!

test('F286 ops: a collapsed row is one line - no chip line under it', () => {
  const lines = frame(96)
  for (const id of ['F1', 'F2', 'F3', 'F4', 'F5']) {
    const i = lines.indexOf(rowOf(lines, id))
    assert.ok(i >= 0, id)
    assert.ok(!/owner:|tester:|app:/.test(lines[i + 1] ?? ''), `${id}: ${lines[i + 1]}`)
  }
  assert.ok(!lines.join('\n').includes('More words that stay hidden'))
})

test('F286 ops: expanded, the chip line shows under the row', () => {
  const lines = frame(96, 'F5')
  const i = lines.indexOf(rowOf(lines, 'F5'))
  assert.match(lines[i + 1]!, /owner:/)
})

test('F286 ops: the person is the tester while testing, the owner otherwise; person before run', () => {
  const lines = frame(96)
  assert.match(rowOf(lines, 'F1'), /@asha\s*$/)
  assert.match(rowOf(lines, 'F2'), /@ravi\s*$/)
  assert.match(rowOf(lines, 'F3'), /@lena\s*$/)
  assert.match(rowOf(lines, 'F4'), /@asha\s*$/)
  assert.match(rowOf(lines, 'F5'), /@vidul  RUN-0099 \(1\/3\)\s*$/)
  assert.match(rowOf(lines, 'F1'), /P1  F1  Dev testing row /)
})

test('F286 ops: rows fit 40, 54 and 96 columns; narrow drops the run before the person', () => {
  for (const cols of [40, 54, 96]) {
    const lines = frame(cols)
    for (const id of ['F1', 'F2', 'F3', 'F4', 'F5']) {
      const row = rowOf(lines, id)
      assert.ok(row, `${cols} ${id}`)
      assert.ok([...row].length <= cols, `${cols} ${id}: ${[...row].length} '${row}'`)
    }
  }
  assert.match(rowOf(frame(54), 'F5'), /@vidul\s*$/)
  assert.ok(!rowOf(frame(54), 'F5').includes('RUN-0099'))
})
