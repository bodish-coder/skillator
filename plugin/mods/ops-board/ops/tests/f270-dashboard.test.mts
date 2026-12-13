import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cells, screen } from '../draw'
import { initial, onBoard, onRuns, point, reduce } from '../state'
import type { State } from '../state'
import { parseBoard } from '../../hooks/lib/board'
import { BOARD } from '../../tests/fixtures'

const fresh = onBoard(initial(80, 24, 0), parseBoard(BOARD, 'T', 1, 1), [{ handle: '@asha', emails: [] }], null)
const withRuns = onRuns({ ...fresh, open: ['~', '%', '!', '?', ' ', '>', 'x', '-'], selected: 'B2' },
  `RUN-0012  the ops board  2/4 done\n`, 0)
const git = {
  ...withRuns.explorer,
  x: { ...withRuns.explorer.x, upstream: { name: 'origin/main' as const, ahead: 0, behind: 2 }, worktree: [] },
}
const activity = { root: 'C:/repo', branch: 'main', head: 'abc', lastFetchAt: null, fetchError: null, readError: null, headNotice: null, autoFetch: false }
const dash: State = { ...withRuns, tab: 'dashboard', cols: 80, rows: 24, explorer: git, gitActivity: activity }
const P = { color: false, ascii: true, plain: true }

test('F270: Dashboard standalone frame shows Refresh git and Force resume actions', () => {
  const sc = screen(dash, P)
  const body = sc.lines.join('\n')
  assert.match(body, /Refresh git/)
  assert.match(body, /[Ff]orce resume/)   // F277: the [f force resume] hint, no longer a row under HEALTH
  assert.ok(sc.hits.some(h => h.action.kind === 'git-refresh'), 'git-refresh hit')
  assert.ok(sc.hits.some(h => h.action.kind === 'force-resume'), 'force-resume hit')
  for (const l of sc.lines) assert.ok(cells(l) <= dash.cols, `${cells(l)} > ${dash.cols}: ${l}`)
})

test('F270: F on Dashboard tab triggers force resume; insights/recent skip it', () => {
  assert.ok(reduce(dash, { name: 'F' }).effects.some(e => e.kind === 'run' && (e as { call?: string }).call === 'pending-machine'))
  assert.ok(!reduce({ ...dash, dashInsights: true }, { name: 'F' }).effects.some(e => e.kind === 'run' && (e as { call?: string }).call === 'pending-machine'))
  assert.ok(!reduce({ ...dash, recent: { days: 7, sel: 0 } }, { name: 'F' }).effects.some(e => e.kind === 'run' && (e as { call?: string }).call === 'pending-machine'))
  assert.equal(point(dash, { kind: 'force-resume' }).effects[0]?.kind, 'run')
})