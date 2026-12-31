import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { CONNECT_KEYS, connectRows, freshConnect } from '../../hooks/lib/teamsconnect'

// F115: a button added to the plugin pane without a letter fails here, whatever state it is drawn in.
// What the focus picks and Enter presses needs none: tabs, view switches, list rows and the choices of a field.
const ROWS = ["'tab:'", "'panel:'", '"panel:peers"', "'insight:'", '"insight:tickets"', "'recent:'", "'notice:'", '"git:view:local"', '"git:view:incoming"',
  "'filter:option:'", "'sel:'", '"key:group-state"', '"key:group-priority"', "'doc:open:'",   // f, m, x, v and g act for the filter row
  "{'run:' + run.id}", "'log:'", "'rule:'", "'rule:option:'", "'rule:field:'", "'priority:auto-filter:'", "'priority:auto-option:'",
  '"runs:pick:__new__"', "'runs:pick:'", "'orch:switch:'", "'peer-handover:'",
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
  assert.deepEqual(missing, ['agentstab.tsx: key={l.key} plain'])   // named in the next test
})

test('F115: a button whose key or letter comes from a list is named here, so a new one in the list fails', () => {
  const source = (file: string) => readFileSync(new URL('../../hooks/' + file, import.meta.url), 'utf8')
  // Workflows: only the row of a workflow run is a button
  const agents = source('agentstab.tsx')
  assert.equal(agents.match(/press: true/g)?.length, 1)
  assert.match(agents, /const key = 'wf:' \+ r\.key[^\n]*\n\s*lines\.push\(\{ key, press: true/)
  // Tickets: the parts of the closed filter row that f, m, x and v act for
  const parts = /const parts: .*\[\] = \[\n([\s\S]*?)\n    \]\n/.exec(source('pane.tsx'))![1]!
  const bare = [...parts.matchAll(/\{ key: ([^,]+),((?:(?!\{ key: )[\s\S])*)/g)].filter(m => !/hotkey: '[a-z]'/.test(m[2]!)).map(m => m[1])
  assert.deepEqual(bare, ["'filter:app'", "'filter:who'", "'filter:mine'", "'filter:done'", "'filter:reset'"])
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
