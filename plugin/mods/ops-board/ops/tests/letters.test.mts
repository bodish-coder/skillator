import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { CONNECT_KEYS, connectRows, freshConnect } from '../../hooks/lib/teamsconnect'

// F115: a button added to the plugin pane without a letter fails here, whatever state it is drawn in.
// What the focus picks and Enter presses needs none: tabs, view switches, list rows and the choices of a field.
const ROWS = ["'tab:'", "'panel:'", '"panel:peers"', "'insight:'", '"insight:tickets"', "'recent:'", "'notice:'", '"git:view:local"', '"git:view:incoming"',
  "'filter:option:'", "'sel:'", '{p.key}', '"key:group-state"', '"key:group-priority"', "'doc:open:'", "'doc:complete:'",   // f, m, x, v and g act for the filter row
  '{l.key}', '{head.key}', "'log:'", "'rule:'", "'rule:option:'", "'rule:field:'", '{elementKey}', "'priority:auto-option:'",
  '"runs:pick:__new__"', "'runs:pick:'", '"runs:pick-previous"', '"runs:pick-next"', "'orch:switch:'", "'peer-handover:'",
  '"team:add-row"',   // a: the add button below it
]
test('F115: every button of the pane has a letter, or is a row the focus picks', () => {
  const dir = new URL('../../hooks/', import.meta.url), missing: string[] = []
  let seen = 0
  for (const file of readdirSync(dir).filter(f => f.endsWith('.tsx') && f !== 'band.tsx')) {   // the band's letters would type into the prompt
    const text = readFileSync(new URL(file, dir), 'utf8')
    for (const m of text.matchAll(/<Button\s+([\s\S]*?)(?:onPress|>)/g)) {
      seen++
      if (!/hotkey=/.test(m[1]!) && !ROWS.some(x => m[1]!.slice(0, 60).includes(x))) missing.push(file + ': ' + m[1]!.trim())
    }
  }
  assert.ok(seen > 150, String(seen))
  assert.deepEqual(missing, [])
})

test('F115: on every step of Connect Teams each action has a letter of its own, none the c of Cancel', () => {
  const c = freshConnect(), code = 'ABC', person = { name: 'A', email: 'a@x' }
  for (const s of [{ code, admin: true }, { appMode: true, code }, { step: 'modes' }, { step: 'modes', inbound: 'webhook' }, { step: 'done', askAdmin: true, others: [person] },
    { step: 'failed', error: 'security defaults 530035', askLink: true }]) {
    const letters = connectRows({ ...c, ...s } as typeof c).filter(r => r.kind === 'action' && !r.key.startsWith('connect:add:')).map(r => CONNECT_KEYS[r.key])
    assert.ok(letters.length)
    assert.equal(new Set([...letters, 'c']).size, letters.length + 1, JSON.stringify([s, letters]))
    assert.ok(letters.every(Boolean))
  }
})
