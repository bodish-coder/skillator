import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseRuns } from '../../hooks/lib/runs'
import { stageModelLabel } from '../../hooks/lib/runlines'
import { initial, onRuns, reduce, runsItems } from '../state'
import { headKey } from '../../hooks/lib/ticketsmodel'

const key = (name: string) => ({ name })

const CHAIN = [
  '## Chain',
  '### AA01 - stage 1 - F46 tickets',
  'tickets: F46 build/sonnet',
  '### AA02 - stage 2 - F47 assign',
  'tickets: F47 cheap/sonnet . F48 deep/build',
].join('\n')

test('F273: tickets line parses seat/model onto Stage.model', () => {
  const r = parseRuns('RUN-0099  parse model  0/2 done\n', { 'RUN-0099': CHAIN })[0]!
  assert.equal(r.stages[0]!.model, 'build/sonnet')
  assert.equal(r.stages[1]!.model, 'cheap/sonnet')
  assert.equal(stageModelLabel({ n: 0, code: '', ticket: '', title: '', after: '', files: '', state: '' }), '—')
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