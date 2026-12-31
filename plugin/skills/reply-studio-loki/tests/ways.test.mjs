// F333: the user chooses the way at the setup, each way keeps the yes, and the old name still works.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const skills = resolve(import.meta.dirname, '../..')
const read = path => readFileSync(join(skills, path), 'utf8').replaceAll('\r\n', '\n')
const flat = text => text.replace(/\s+/g, ' ')
const has = (text, ...wanted) => { for (const w of wanted) assert.ok(text.includes(w), 'missing: ' + w) }
const raw = read('reply-studio-loki/SKILL.md'), skill = flat(raw)

test('F333: every way is offered before any setup, with cost and limit', () => {
  const ways = raw.split('## Choose the way')[1].split('\n## ')[0]
  const rows = ways.split('\n').filter(l => l.startsWith('| **')).map(l => l.split('|').map(c => c.trim()))
  assert.deepEqual(rows.map(r => r[1]), ['**ManyChat**', '**Meta Business Suite**', '**Own program**', '**By hand**'])
  for (const r of rows) assert.ok(r[2] && r[3] && r[4], r[1])
  has(flat(ways), 'Show all four', 'Do not choose for the user', 'no Meta app', 'Look up the price', 'references/ways.md')
  assert.ok(raw.indexOf('## Choose the way') < raw.indexOf('## Setup, step by step'))
})

test('F333: nothing is promised that is not proved, and the yes stays', () => {
  const w = flat(read('reply-studio-loki/references/ways.md'))
  has(w, 'User comments on your Post or Reel', 'Send as a Private Reply', 'https://help.manychat.com/', 'https://www.facebook.com/business/help/')
  has(w, 'does not say', 'All three must be there', 'the user logs in', 'Never ask for a password', 'only after the yes', 'second account')
  assert.doesNotMatch(w + skill, /\$\d/, 'a price gets old')
  has(skill, 'for every way', 'One way for each post')
})

test('F333: studio-loki uses the way that was chosen', () => {
  const setup = flat(read('studio-loki/references/setup.md'))
  has(setup, 'skillator:reply-studio-loki', 'ManyChat', 'Business Suite', 'own program', '`ready: <way>`')
  has(flat(read('studio-loki/references/platforms.md')), '`ready: own program`', '`ready: ManyChat`')
  has(flat(read('studio-loki/references/publish.md')), 'ManyChat or Business Suite', 'word for word')
})

test('F333: the old name points here', () => {
  const old = read('insta-reply-loki/SKILL.md')
  assert.match(old, /^---\nname: insta-reply-loki\n/)
  has(flat(old), '`skillator:reply-studio-loki` - invoke that now', 'one release')
  assert.ok(old.length < 1500, 'a pointer only')
  const muse = read('../.muse-plugin/plugin.json')
  for (const id of ['reply-studio-loki', 'insta-reply-loki']) has(muse, `"path": "skills/${id}/SKILL.md"`)
  has(read('../../README.md'), '- **reply-studio-loki**')
  has(read('grayskull-power/references/routing.md'), '`reply-studio-loki`')
})
