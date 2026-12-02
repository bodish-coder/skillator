import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandSegs, modelName, yodaOf } from '../../hooks/lib/bandlines'
import type { BandInput, Seg } from '../../hooks/lib/bandlines'
import { healthLines } from '../../hooks/lib/healthlines'

// F219: the band's yoda segment, read from .skillator/grayskull.md (null: no file).
const HEAD = '# grayskull-power is ON for this project\n\n'
const CASES: [string, string | null, string, string][] = [
  ['no grayskull.md', null, 'yoda sad', 'error'],
  ['grayskull.md with no line', HEAD + 'Standing rules:\n', 'yoda wise', 'success'],
  ['code-yoda: ultra', HEAD + 'code-yoda: ultra\r\n', 'yoda strong', 'autoAccept'],
  ['code-yoda: lite', HEAD + 'code-yoda: lite\n', 'yoda bright', 'warning'],
  ['code-yoda: off', HEAD + 'code-yoda: off\n', 'yoda sad', 'error'],
  ['Code-Yoda: Off', HEAD + 'Code-Yoda: Off\r\n', 'yoda sad', 'error'],
  ['indented, trailing comment', HEAD + '  code-yoda: off  # stopped\n', 'yoda sad', 'error'],
  ['code-yoda: max (unknown)', HEAD + 'code-yoda: max\n', 'yoda ?', 'warning'],
  ['fenced off, then real ultra', HEAD + '```\ncode-yoda: off\n```\ncode-yoda: ultra\n', 'yoda strong', 'autoAccept'],
  ['last line wins', HEAD + 'code-yoda: full\n\ncode-yoda: lite\n', 'yoda bright', 'warning'],
]

const input = (over: Partial<BandInput>): BandInput => ({
  watch: { level: 'green', reasons: [] }, machine: null, usage: null, relay: null,
  counts: { open: 165, progress: 78, testing: 0, blocked: 0, decision: 0 },
  narrow: false, cols: 200, now: 0, me: '@sher', session: 'cc-36c6', ...over,
})
const after = (line: Seg[]) => {
  const i = line.findIndex(s => s.text === ' ops @sher cc-36c6')
  assert.ok(i >= 0, 'the user/session segment is on the line')
  return line.slice(i + 1).filter(s => s.text.trim())[0]
}

for (const [name, file, text, color] of CASES) {
  test(`F219 band: ${name} -> ${text} in ${color}`, () => {
    const yoda = yodaOf(file)
    for (const narrow of [false, true]) {
      const seg = after(bandSegs(input({ yoda, narrow }))[0]!)
      assert.equal(seg?.text, text)
      assert.equal(seg?.color, color)
      assert.ok(!seg?.inverse, 'text colour only, no background')
    }
    const health = healthLines({ usage: null, machine: null, relay: null, now: 0, yoda })
      .flatMap(l => l.segs).find(s => s.text.startsWith('yoda '))
    assert.equal(health?.text, text)
    assert.equal(health?.color, color)
  })
}

test('F219 band: no yoda known (not a repo) shows no segment', () => {
  assert.ok(!bandSegs(input({}))[0]!.some(s => s.text.startsWith('yoda ')))
})

// F222: the session's model, short and plain, right after the yoda segment.
const MODELS: [string, string][] = [
  ['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-fable-5-2', 'Fable 5.2'],
  ['claude-haiku-5-5-20261001', 'Haiku 5.5'], ['claude-opus-5-5[1m]', 'Opus 5.5 1M'],
  ['gpt-5', 'gpt-5'], ['opus', 'opus'],
  ['claude-sonnet-4-20250514', 'Sonnet 4'], ['claude-haiku-4-5-20251001', 'Haiku 4.5'],
  ['claude-opus-5-5[[31m]', 'claude-opus-5-5[[31m]'],   // a control char in the suffix never reaches the band
]
for (const [id, short] of MODELS) {
  test(`F222 modelName: ${id} -> ${short}`, () => assert.equal(modelName(id), short))
}

test('F222 band: the model segment follows yoda, plain text, both widths', () => {
  for (const narrow of [false, true]) {
    const line = bandSegs(input({ yoda: 'full', model: 'claude-opus-5-5', narrow }))[0]!.filter(s => s.text.trim())
    const i = line.findIndex(s => s.text === 'yoda wise')
    assert.equal(line[i + 1]?.text, 'Opus 5.5')
    assert.equal(line[i + 1]?.color, undefined)
  }
})

test('F222 band: no model known shows no segment', () => {
  for (const model of [null, '']) {
    const texts = bandSegs(input({ yoda: 'full', model }))[0]!.map(s => s.text).filter(t => t.trim())
    assert.equal(texts[texts.indexOf('yoda wise') + 1], 'disk ')
  }
})

// F225: a blank line between code-yoda and the 5-hour bar; each model's 7-day window after the 7-day bar, Fable first
test('F225 health: a gap after code-yoda; Fable (then other models) 7-day bars after 7-day, dim with their age', () => {
  const now = Date.UTC(2026, 11, 2, 12, 0)
  const usage = { five: { pct: 40, resetsAt: null, source: 'host' as const, at: now }, seven: { pct: 66, resetsAt: null, source: 'host' as const, at: now },
    spendLimitPct: null, costUsd: null, decision: null }
  const lines = healthLines({ usage, machine: null, relay: null, now, yoda: 'wise',
    models: [{ name: 'Opus', pct: 12, at: now - 5 * 60000 }, { name: 'Fable', pct: 30, at: now - 5 * 60000 }] })
  const keys = lines.map(l => l.key)
  const y = keys.indexOf('yoda')
  assert.equal(keys[y + 1], '', 'a blank line after code-yoda')
  assert.equal(keys[y + 2], 'u:five')
  const seven = keys.indexOf('u:seven')
  assert.deepEqual(keys.slice(seven + 1, seven + 3), ['u:model:Fable', 'u:model:Opus'])
  const fable = lines.find(l => l.key === 'u:model:Fable')!.segs.map(s => s.text).join('')
  assert.match(fable, /^Fable {3}█{7}░{15} {2}30% \(5m old\) · watch-cortana$/)
  assert.ok(lines.find(l => l.key === 'u:model:Fable')!.segs.slice(1, 2).every(s => s.dim), 'a cache figure is dim, never shown as live')
  // no models known: no model rows
  assert.ok(!healthLines({ usage, machine: null, relay: null, now, yoda: 'wise' }).some(l => l.key.startsWith('u:model:')))
})

test('F225 review: a model name longer than the label widens every bar alike, a space kept before each', () => {
  const now = Date.UTC(2026, 11, 2, 12, 0)
  const usage = { five: { pct: 40, resetsAt: null, source: 'host' as const, at: now }, seven: { pct: 66, resetsAt: null, source: 'host' as const, at: now },
    spendLimitPct: null, costUsd: null, decision: null }
  const lines = healthLines({ usage, machine: null, relay: null, now, models: [{ name: 'Claude Fable 5.2', pct: 20, at: now }] })
  const text = (k: string) => lines.find(l => l.key === k)!.segs.map(s => s.text).join('')
  const col = (k: string) => text(k).search(/[█░]/)
  assert.equal(col('u:five'), 'Claude Fable 5.2 '.length)
  assert.equal(col('u:seven'), col('u:five'))
  assert.equal(col('u:model:Claude Fable 5.2'), col('u:five'))
  assert.match(text('u:model:Claude Fable 5.2'), /^Claude Fable 5\.2 █/)
  assert.equal(text('profile').indexOf('none detected'), 'Claude Fable 5.2 '.length, 'the profile value lines up with the bars')
})
