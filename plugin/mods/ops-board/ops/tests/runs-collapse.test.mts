import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRuns } from '../../hooks/lib/runs'
import { stageAfterLabel, stageModelLabel, stageStatusLabel, stageSummaryLine, stageSummaryParts } from '../../hooks/lib/runlines'
import { initial, onRuns, reduce, runsItems } from '../state'
import type { State } from '../state'
import { cells, screen } from '../draw'
import { headKey } from '../../hooks/lib/ticketsmodel'

const key = (name: string) => ({ name })

const CHAIN = [
  '## Chain',
  '### AA01 - stage 1 - F46 tickets',
  'tickets: F46 build/sonnet',
  '### AA02 - stage 2 - F47 assign',
  'tickets: F47 cheap/sonnet . F48 deep/build',
  'after: 1',
].join('\n')

test('F273: tickets line parses seat/model onto Stage.model', () => {
  const r = parseRuns('RUN-0099  parse model  0/2 done\n', { 'RUN-0099': CHAIN })[0]!
  assert.equal(r.stages[0]!.model, 'build/sonnet')
  assert.equal(r.stages[1]!.model, 'cheap/sonnet')
  assert.equal(stageModelLabel({ n: 0, code: '', ticket: '', title: '', after: '', files: '', state: '' }), '—')
})

test('F273: stage summary shows status, after and model (right meta; flat line keeps them before title)', () => {
  const r = parseRuns('RUN-0099  parse model  0/2 done\n', { 'RUN-0099': CHAIN })[0]!
  const empty = { n: 0, code: '', ticket: '', title: '', after: '', files: '', state: '' }
  assert.equal(stageAfterLabel(empty), '—')
  assert.equal(stageAfterLabel(r.stages[1]!), '1')
  assert.equal(stageStatusLabel(r.stages[0]!, true), 'pending')
  const parts = stageSummaryParts(r, r.stages[1]!, null)
  const right = parts.right.map(s => s.text).join('')
  assert.match(right, /after 1/)
  assert.match(right, /cheap\/sonnet/)
  assert.match(right, /pending|landed|in flight|open|—/)
  const flat = stageSummaryLine(r, r.stages[1]!, null).segs.map(s => s.text).join('')
  const afterAt = flat.indexOf('after 1')
  const modelAt = flat.indexOf('cheap/sonnet')
  const titleAt = flat.indexOf(parts.left[parts.left.length - 1]!.text)
  assert.ok(afterAt >= 0 && modelAt >= 0 && titleAt >= 0)
  assert.ok(afterAt < titleAt && modelAt < titleAt)
})

test('F273: Enter toggles open run set; stage Enter toggles stageDetail', () => {
  const s0 = initial(80, 24, 0)
  const s = onRuns(reduce(s0, key('8')).state, 'RUN-0012  board  0/2 done\n', { 'RUN-0012': CHAIN })
  assert.deepEqual(s.openRunIds, [])
  const opened = reduce(s, key('return')).state
  assert.deepEqual(opened.openRunIds, ['RUN-0012'])
  assert.ok(runsItems(opened).includes('stage:RUN-0012:1'))
  const staged = reduce({ ...opened, runsSelected: 'stage:RUN-0012:1' }, key('return')).state
  assert.deepEqual(staged.stageDetail, { id: 'RUN-0012', n: 1 })
  const shut = reduce(staged, key('return')).state
  assert.equal(shut.stageDetail, null)
  assert.deepEqual(reduce({ ...opened, runsSelected: 'RUN-0012' }, key('return')).state.openRunIds, [])
})

test('F273: norun section header is on the cursor walk', () => {
  const s = onRuns(reduce(initial(80, 24, 0), key('8')).state, 'RUN-0012  x  0/1 done\n', {})
  const items = runsItems(s)
  assert.ok(items.includes(headKey('norun')))
  const wi = items.indexOf(headKey('workflows'))
  const ni = items.indexOf(headKey('norun'))
  assert.ok(wi >= 0 && ni > wi)
})
// F275 (owner): the Workflows actions match the other tabs' key rows - lowercase "k label" badges
// in the one footer, no "Start Run  [s]" bar, no per-run action line. A key that does nothing for
// the row under the cursor is not drawn; m (the run mode) is global and stays.
const P = { color: false, ascii: false, plain: true }
const ST = (rows: string[]) => ['## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|', ...rows, ''].join('\n')
const NOW = new Date(2026, 9, 18, 12, 0).getTime()
const LIVE = new Date(NOW - 5 * 60_000).toISOString().slice(0, 16) + 'Z'
const RUNS = 'RUN-0012  board sweep  1/3 done\nRUN-0013  driven run  0/2 done\nRUN-0011  done before  2/2 done\n'
const CHAINS = {
  'RUN-0012': ST(['| 1 | S1 F46 | x | build | - | abc |', '| 2 | S2 F47 | pending | - | - | |', '| 3 | S3 F48 | pending | - | - | |'])
    + '## Chain\ndriver: -     hold: -     mode: agents\n### S1 - stage 1 - F46 a\ntickets: F46\n### S2 - stage 2 - F47 b\ntickets: F47\n### S3 - stage 3 - F48 c\ntickets: F48\n',
  'RUN-0013': ST(['| 1 | T1 B2 | pending | - | - | |', '| 2 | T2 B3 | pending | - | - | |'])
    + `## Chain\ndriver: @cc-live ${LIVE}     hold: -     mode: agents\n### T1 - stage 1 - B2 a\ntickets: B2\n### T2 - stage 2 - B3 b\ntickets: B3\n`,
  'RUN-0011': ST(['| 1 | U1 F1 | x | build | - | a1 |', '| 2 | U2 F2 | x | build | - | a2 |'])
    + '## Chain\n### U1 - stage 1 - F1 a\ntickets: F1\n### U2 - stage 2 - F2 b\ntickets: F2\n',
}
const runsState = (cols = 120, rows = 30): State => ({ ...onRuns(reduce(initial(cols, rows, NOW), key('8')).state, RUNS, CHAINS), cols, rows, now: NOW })
const at = (s: State, sel: string) => screen({ ...s, runsSelected: sel }, P)
const footer = (lines: string[]) => lines.filter(l => /\[q quit\]/.test(l) || /\[(s|e|r|p|m) /.test(l)).join(' · ')

test('F275: no Start Run bar, no per-run action line, no Title-case badges', () => {
  const s = { ...runsState(), openRunIds: ['RUN-0012', 'RUN-0013', 'RUN-0011'] }
  const sc = at(s, 'RUN-0012')
  const all = sc.lines.join('\n')
  assert.doesNotMatch(all, /Start Run {2}\[s\]/)
  assert.doesNotMatch(all, /\[(s Start|Engage|Rerun|Push Pending|Mode: [^\]]*)\]/)
  assert.doesNotMatch(all, /\[d diagnose\]/)          // the standalone has no Diagnose; never hint a dead key
  // the engage/push hints are no longer drawn under each run: every e/p badge sits on the footer
  const ys = sc.hits.filter(h => h.action.kind === 'key' && ['e', 'p', 'r', 's', 'm'].includes((h.action as { key: { name: string } }).key.name)).map(h => h.y)
  assert.ok(ys.length > 0)
  assert.ok(ys.every(y => sc.lines[y - 1]!.includes('[q quit]') || sc.lines[y - 1]!.includes('[s start run]') || /\[(e|r|p|m) /.test(sc.lines[y - 1]!)), 'only footer badges')
  assert.ok(Math.min(...ys) > sc.lines.findIndex(l => l.includes('RUN-0011')), 'key row sits under the runs')
})

test('F275: one footer key row in the other tabs\' style, acting on the run under the cursor', () => {
  const s = runsState()
  // an active run with pending stages: every action
  assert.match(footer(at(s, 'RUN-0012').lines), /\[s start run\] · \[e engage\] · \[r rerun\] · \[p push pending\] · \[m mode: \|\|\/seq\]/)
  // a live driver: no engage; the refusal is said under the open run
  const driven = at({ ...s, openRunIds: ['RUN-0013'] }, 'RUN-0013')
  assert.doesNotMatch(footer(driven.lines), /\[e engage\]/)
  assert.match(footer(driven.lines), /\[s start run\] · \[r rerun\] · \[p push pending\] · \[m mode/)
  assert.ok(driven.lines.some(l => l.includes('RUN-0013 not engaged')), driven.lines.join('\n'))
  // a finished run: nothing to engage or push
  const fin = footer(at(s, 'RUN-0011').lines)
  assert.doesNotMatch(fin, /\[e engage\]|\[p push pending\]/)
  assert.match(fin, /\[s start run\] · \[r rerun\] · \[m mode/)
  // on a section header there is no run: start run and mode only
  const head = footer(at(s, headKey('runs')).lines)
  assert.doesNotMatch(head, /\[e engage\]|\[r rerun\]|\[p push pending\]/)
  assert.match(head, /\[s start run\] · \[m mode/)
  // a stage row acts on its run
  const opened = { ...s, openRunIds: ['RUN-0012'] }
  assert.match(footer(at(opened, 'stage:RUN-0012:2').lines), /\[enter detail\] · \[s start run\] · \[e engage\]/)
  // one key row at 120 columns, on a run and on a stage (i still toggles the detail, no second badge)
  for (const sel of ['RUN-0012', 'stage:RUN-0012:2']) {
    const rows = at(opened, sel).lines.filter(l => l.includes('[q quit]') || l.includes('[s start run]'))
    assert.equal(rows.length, 1, `${sel}: ${rows.join(' / ')}`)
    assert.match(rows[0]!, /^\[↑↓ move\] · \[enter (expand|collapse|detail)\] · \[s start run\] · \[e engage\] · \[r rerun\] · \[p push pending\] · \[m mode: \|\|\/seq\] · \[q quit\]$/)
  }
})

test('F275: the key badges are clickable and press their key', () => {
  const sc = at(runsState(), 'RUN-0012')
  for (const [k, label] of [['s', '[s start run]'], ['e', '[e engage]'], ['r', '[r rerun]'], ['p', '[p push pending]'], ['m', '[m mode: ||/seq]']] as const) {
    const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as { key: { name: string } }).key.name === k)
    assert.ok(hit, `hit for ${k}`)
    assert.equal(sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width), label)
  }
})

test('F275: the Workflows frame fits at 60, 80, 100 and 120 columns on every cursor row; ASCII fallback stays ASCII', () => {
  for (const cols of [60, 80, 100, 120]) {
    const s = { ...runsState(cols, 30), openRunIds: ['RUN-0012', 'RUN-0013', 'RUN-0011'] }
    for (const sel of runsItems(s)) {
      const sc = at(s, sel)
      for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cols} ${sel}: ${cells(l)} > ${cols}: ${l}`)
      const f = footer(sc.lines)
      assert.match(f, /\[s start run\]/, `${cols} ${sel}: start run on the key row`)
      const ascii = screen({ ...s, runsSelected: sel }, { color: false, ascii: true, plain: true }).lines.join('')
      const bad = [...ascii].filter(c => c.codePointAt(0)! > 127)
      assert.deepEqual(bad, [], `${cols} ${sel}: ascii fallback leaked ${bad.slice(0, 5).join('')}`)
    }
  }
})
