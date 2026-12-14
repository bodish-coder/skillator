// F279 T12 (DESIGN 12b): the terminal app shows shift-cortana's arm on its band and disarms it
// with one key, O, through the fixed shift-off call. --once reads only; it never runs it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, reduce, onShift } from '../state'
import type { Effect, State } from '../state'
import { cells, frame, screen } from '../draw'
import { makeEngine } from '../engine'
import type { Host } from '../nodehost'

const NOW = new Date(2026, 11, 14, 12, 0).getTime()
const DAY = 864e5
const P = { color: false, ascii: false, plain: true }
const AT = NOW - DAY
const ARMED = { state: 'armed' as const, by: '@cc-o0kb', at: new Date(AT).toISOString(), expires: new Date(AT + 7 * DAY).toISOString() }
const runs = (e: Effect[]) => e.filter((x): x is Extract<Effect, { kind: 'run' }> => x.kind === 'run')

test('header band: the shift line and [O] shift off while armed; expired without the key; nothing when off', () => {
  for (const cols of [40, 80, 120]) {
    const s = { ...onShift(initial(cols, 30, NOW), ARMED), toast: null }   // the arm's toast aside: the band line
    const lines = frame(s, P)
    const line = lines.find(l => l.includes('shift'))
    assert.ok(line, `${cols}: no shift line:\n${lines.join('\n')}`)
    assert.match(line!, cols < 110 ? /^shift on @cc-o0kb \[O\] shift off$/ : /^shift armed by @cc-o0kb until Dec 20 \[O\] shift off$/)
    for (const l of lines) assert.ok(cells(l) <= cols, `${cols}: ${l}`)
    // the key is pressable on the line
    const { hits } = screen(s, P)
    assert.ok(hits.some(h => h.action.kind === 'key' && h.action.key.name === 'O'), `${cols}: [O] not pressable`)
  }
  const exp = frame(onShift(initial(120, 30, NOW), { ...ARMED, state: 'expired' }), P)
  assert.ok(exp.includes('shift expired - re-arm with shift on'))
  assert.equal(exp.some(l => l.includes('[O]')), false)
  const off = frame(onShift(initial(120, 30, NOW), { state: 'off', by: null, at: null, expires: null }), P)
  assert.equal(off.some(l => /\bshift (armed|on|expired)\b/.test(l)), false)
})

test('onShift: a new at toasts "shift armed by @cc-o0kb" once; the same at does not', () => {
  const a = onShift(initial(120, 30, NOW), ARMED)
  assert.equal(a.toast, 'shift armed by @cc-o0kb')
  const b = onShift({ ...a, toast: null }, ARMED)
  assert.equal(b.toast, null)
  const c = onShift(b, { ...ARMED, by: '@cx-ab12', at: new Date(NOW).toISOString() })
  assert.equal(c.toast, 'shift armed by @cx-ab12')
  assert.equal(onShift(initial(120, 30, NOW), { ...ARMED, state: 'expired' }).toast, null)
})

test('key O: exactly one shift-off effect while armed; nothing when unarmed; the result toasts', () => {
  const s = onShift(initial(120, 30, NOW), ARMED)
  const step = reduce({ ...s, toast: null }, { name: 'O', shift: true })
  assert.deepEqual(runs(step.effects).map(e => [e.call, e.args]), [['shift-off', []]])
  assert.equal(step.effects.length, 1)
  assert.deepEqual(reduce(initial(120, 30, NOW), { name: 'O', shift: true }).effects, [])
  assert.deepEqual(reduce(onShift(initial(120, 30, NOW), { ...ARMED, state: 'expired' }), { name: 'O', shift: true }).effects, [])
  const then = runs(step.effects)[0]!.then
  const st = (x: State | { state: State; effects: Effect[] }): State => ('effects' in x ? x.state : x)
  const ok = st(then({ code: 0, out: 'shift: disarmed\n', err: '', argv: [] })(step.state))
  assert.equal(ok.toast, 'shift off - disarmed')
  assert.equal(ok.shift?.state, 'off')
  assert.equal(st(then({ code: 1, out: '', err: 'shift: cannot remove on\nmore', argv: [] })(step.state)).toast, 'shift: cannot remove on')
})

test('--once reads the arm and runs no shift-off, even on O', async () => {
  const calls: string[] = []
  const ON = '/r/.git/skillator/shift-cortana/on'
  const host: Host = {
    repoRoot: '/r', inboxDir: '/r/.git/skillator', win: false, skillsDir: '/s',
    async run(call) { calls.push(call); return { code: 1, out: '', err: 'no', argv: [] } },
    async stat(p) { return p === ON ? { mtimeMs: Date.now() - 1000, size: 10 } : null },
    async read(p) { if (p === ON) return JSON.stringify({ v: 1, by: '@cc-o0kb', at: ARMED.at, expires: ARMED.expires }); throw new Error('ENOENT ' + p) },
    async gitEmail() { return null },
  }
  const engine = makeEngine({ host, state: initial(120, 30, Date.now()), email: null, once: true, onChange() {}, onQuit() {} })
  await engine.readAll()
  assert.equal(engine.state.shift?.state, 'armed')
  await engine.key({ name: 'O', shift: true })
  assert.equal(calls.includes('shift-off'), false)
  await engine.stop()
})
