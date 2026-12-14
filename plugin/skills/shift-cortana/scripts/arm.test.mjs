import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { arm, disarm, readArm, logLine, shiftDir, ARM_DAYS } from './arm.mjs'

const DAY = 864e5
const T0 = new Date(Date.now() - 2 * DAY)
const T1 = new Date(+T0 + 3600e3)
let c, onPath, logPath
beforeEach(() => {
  c = mkdtempSync(join(tmpdir(), 'shift-arm-'))
  onPath = join(shiftDir(c), 'on'); logPath = join(shiftDir(c), 'log')
})

test('shiftDir and ARM_DAYS', () => {
  assert.equal(shiftDir('/g').replace(/\\/g, '/'), '/g/skillator/shift-cortana')
  assert.equal(ARM_DAYS, 7)
})

test('arm writes on with by/at/expires and logs armed', () => {
  const r = arm(c, { by: '@cc-o0kb', now: T0 })
  const on = JSON.parse(readFileSync(onPath, 'utf8'))
  assert.deepEqual([on.v, on.by, on.at, on.expires], [1, '@cc-o0kb', T0.toISOString(), new Date(+T0 + 7 * DAY).toISOString()])
  assert.match(readFileSync(logPath, 'utf8'), /armed by @cc-o0kb until /)
  assert.equal(r.rearmed, false)
  assert.deepEqual([r.by, r.at, r.expires], [on.by, on.at, on.expires])
})

test('re-arm refreshes and logs re-armed', () => {
  arm(c, { by: '@a', now: T0 })
  const r = arm(c, { by: '@b', now: T1 })
  assert.equal(r.rearmed, true)
  assert.equal(JSON.parse(readFileSync(onPath, 'utf8')).by, '@b')
  assert.match(readFileSync(logPath, 'utf8'), /re-armed by @b until /)
})

test('readArm: armed under 7 days by mtime; expired after; JSON expires never trusted over mtime', () => {
  arm(c, { by: '@a', now: T0 })
  assert.equal(readArm(c, T1).state, 'armed')
  assert.equal(readArm(c, T1).by, '@a')
  utimesSync(onPath, +T0 / 1000, (+T0 - 8 * DAY) / 1000)
  assert.equal(readArm(c, new Date()).state, 'expired')
  // a far-future JSON expires does not keep an old file armed
  writeFileSync(onPath, JSON.stringify({ v: 1, by: '@a', at: T0.toISOString(), expires: '2999-01-01T00:00:00.000Z' }))
  utimesSync(onPath, +T0 / 1000, (+T0 - 8 * DAY) / 1000)
  assert.equal(readArm(c, new Date()).state, 'expired')
})

test('readArm: absent -> off', () => {
  assert.deepEqual(readArm(c, T0), { state: 'off', by: null, at: null, expires: null })
})

test('disarm deletes on, logs disarmed by who; absent -> not armed', () => {
  arm(c, { by: '@a', now: T0 })
  assert.equal(disarm(c, { by: 'ops-board', now: T1 }), 'disarmed')
  assert.equal(existsSync(onPath), false)
  assert.match(readFileSync(logPath, 'utf8'), /disarmed by ops-board/)
  assert.equal(disarm(c, { by: '@a', now: T1 }), 'not armed')
})

test('an expired arm is logged expired once by the next on/off', () => {
  arm(c, { by: '@a', now: T0 })
  utimesSync(onPath, +T0 / 1000, (+T0 - 8 * DAY) / 1000)
  arm(c, { by: '@b', now: T1 })
  const log = readFileSync(logPath, 'utf8')
  assert.equal(log.match(/ expired /g)?.length, 1)
  assert.match(log, /\barmed by @b until /)
})

test('bad JSON in on still reads armed by mtime with by ?', () => {
  arm(c, { by: '@a', now: T0 })
  writeFileSync(onPath, '{not json')
  const r = readArm(c, new Date())
  assert.equal(r.state, 'armed')
  assert.equal(r.by, '?')
})

test('a hostile by never reaches the log raw', () => {
  arm(c, { by: '@x\nevil line', now: T0 })
  assert.equal(readFileSync(logPath, 'utf8').split('\n').filter(Boolean).length, 1)
  assert.equal(JSON.parse(readFileSync(onPath, 'utf8')).by, '@unknown')
})

test('logLine appends one stamped line', () => {
  logLine(c, 'job g1 DONE x', T0)
  logLine(c, 'two\nlines', T1)
  const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean)
  assert.deepEqual(lines, [`${T0.toISOString()} job g1 DONE x`, `${T1.toISOString()} two lines`])
})
