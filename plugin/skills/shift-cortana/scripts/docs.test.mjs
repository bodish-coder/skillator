// F279 T9: the shift-cortana skill and the doc lines other skills carry for it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TERMS } from './sequence.mjs'

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = p => readFileSync(join(SKILLS, p), 'utf8')

test('SKILL.md: name, trigger phrase, TERMS verbatim, law', () => {
  const s = read('shift-cortana/SKILL.md')
  assert.match(s, /^name: shift-cortana$/m)
  assert.ok(s.includes('handover this session work to @<code>'))
  assert.ok(s.includes(TERMS))
  assert.match(s, /never start a session under a teammate's credentials/i)
})
test('handoff-cortana defers the @code form to shift-cortana', () => assert.match(read('handoff-cortana/SKILL.md').split('---')[1], /shift-cortana/))
test('arming.md carries the 96/97 rule', () => assert.match(read('grayskull-power/references/arming.md'), /shift-cortana armed, 96%/))
test('SKILL.md states visible arming, 7-day expiry, the Shift off button, and the window/no-kill launch', () => {
  const s = read('shift-cortana/SKILL.md')
  for (const t of ['shift armed by @<code>', '7 days', 'Shift off', 'never killed', 'orchestrate on --run']) assert.ok(s.includes(t), t)
})
test('SKILL.md: orchestrator lead/switch/lead - and the turn-constraint truth', () => {
  const s = read('shift-cortana/SKILL.md')
  for (const t of ['orchestrate lead @<code>', 'orchestrate switch @<code>', 'orchestrate lead -', 'visible note', 'An idle session has no turn', 'listen-loop', 'peers inbox --if-due']) assert.ok(s.includes(t), t)
})
test('relay-morpheus documents stage assignment and who lands', () => {
  const s = read('relay-morpheus/SKILL.md') + read('relay-morpheus/references/chain.md')
  for (const t of ['chain assign', 'chain unassign', 'chain drive', '--assignable', 'assigned @', 'only the driver']) assert.ok(s.includes(t), t)
})
test('peers-uhura defines a Relay stage on your queue', () => assert.match(read('peers-uhura/SKILL.md'), /assigned: @<you>/))
