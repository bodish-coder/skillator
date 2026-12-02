import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dashboardPanels, pluginVersions } from '../../hooks/lib/dashboard'
import { frame } from '../draw'
import { initial } from '../state'

// F220: the Health panel title carries the skillator and ops-board versions
const manifest = (dir: string, version: string) => {
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true })
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'x', version }))
}
const versionsAt = (root: string) => pluginVersions(root, async p => readFileSync(p, 'utf8'), async d => readdirSync(d))
const withTemp = async (fn: (dir: string) => Promise<void>) => {
  const dir = mkdtempSync(join(tmpdir(), 'f220-'))
  try { await fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('F220: plugin cache layout - the highest skillator version beside ops-board', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  for (const v of ['4.36.0', '4.37.0', '4.4.0']) manifest(join(dir, 'skillator', 'skillator', v), v)
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator 4.37.0 · ops-board 0.25.0')
}))

test('F220: repo checkout layout - plugin/.claude-plugin beside plugin/mods/ops-board', () => withTemp(async dir => {
  manifest(join(dir, 'plugin'), '4.37.0')
  manifest(join(dir, 'plugin', 'mods', 'ops-board'), '0.25.0')
  assert.equal(await versionsAt(join(dir, 'plugin', 'mods', 'ops-board')), 'skillator 4.37.0 · ops-board 0.25.0')
}))

test('F220 review: an empty highest skillator dir falls back to the next one with a manifest', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  manifest(join(dir, 'skillator', 'skillator', '4.36.0'), '4.36.0')
  mkdirSync(join(dir, 'skillator', 'skillator', '4.37.0'), { recursive: true })
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator 4.36.0 · ops-board 0.25.0')
}))

test('F220: no skillator install reads ?', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator ? · ops-board 0.25.0')
}))

// F226: the title alone, then two columns - versions, RAM | Disk, 5h | 7d - the right column lined up
test('F220/F226: the Dashboard Health panel - versions, machine and usage as lined-up pairs under the title', () => {
  const versions = 'skillator 4.37.0 · ops-board 0.25.0'
  const health = { usage: null, machine: null, relay: null, now: 0 }
  const panels = dashboardPanels({ health, runs: null, unread: 0, versions })
  assert.equal(panels[0]!.title, 'Health')
  assert.equal(panels[0]!.note, undefined)
  const col = 'skillator 4.37.0'.length + 5   // the widest left cell that has a right one, then five spaces
  assert.deepEqual(panels[0]!.lines!.map(l => l.text), [
    'skillator 4.37.0'.padEnd(col) + 'ops-board 0.25.0',
    'Machine facts unavailable',
    '5h unavailable'.padEnd(col) + '7d unavailable'])
  const right = panels[0]!.lines!.filter(l => l.text.includes('  ')).map(l => l.text.search(/ {2,}\S/) + l.text.slice(l.text.search(/ {2,}\S/)).search(/\S/))
  assert.equal(new Set(right).size, 1, 'the right column lines up')
  const text = frame({ ...initial(100, 30, 0), tab: 'dashboard', versions }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(text, /^Health\b/m)
  assert.match(text, /skillator 4\.37\.0 +ops-board 0\.25\.0/)
  assert.doesNotMatch(text, /Health  skillator/, 'the versions are no longer on the title line')
})

test('F226: RAM | Disk pair, 5h | 7d pair; a hold word first and amber', () => {
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 1.4 * 2 ** 30, locks: [], hold: null }
  const usage = { five: { pct: 3, resetsAt: null, source: 'host' as const, at: 0 }, seven: { pct: 1, resetsAt: null, source: 'host' as const, at: 0 },
    spendLimitPct: null, costUsd: null, decision: null }
  const lines = dashboardPanels({ health: { usage, machine, relay: null, now: 0 }, runs: null, unread: 0, versions: 'skillator 4.39.0 · ops-board 0.26.0' })[0]!.lines!
  assert.deepEqual(lines.map(l => l.text), [
    'skillator 4.39.0     ops-board 0.26.0',
    'RAM 1.4 GB free      Disk 97 GB free',
    '5h 3%                7d 1%'])
  const held = dashboardPanels({ health: { usage: { ...usage, decision: 'HOLD 91' }, machine, relay: null, now: 0 }, runs: null, unread: 0 })[0]!.lines!
  assert.deepEqual([held[0]!.text, held[0]!.warning], ['Relay hold', true])
})

// F226 review: a cramped board keeps Health's status, never the versions; a narrow cell joins a pair; watchdog is amber
test('F226 review: cramped boards keep RAM | Disk, not the versions', () => {
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 1.4 * 2 ** 30, locks: [], hold: null }
  for (const [cols, rows] of [[70, 9], [70, 14], [100, 12]] as const) {
    const text = frame({ ...initial(cols, rows, 0), tab: 'dashboard', machine, versions: 'skillator 4.39.0 · ops-board 0.26.0' },
      { color: false, ascii: false, plain: true }).join('\n')
    assert.match(text, /RAM 1\.4 GB free/, `${cols}x${rows}`)
  }
})

test('F226 review: a pair wider than its cell is joined by " · "; a watchdog word is amber', async () => {
  const { fitLine } = await import('../../hooks/lib/dashboard')
  const line = { text: '5h 45% cached (12m)'.padEnd(30) + '7d 45% cached (3h 12m)', pair: ['5h 45% cached (12m)', '7d 45% cached (3h 12m)'] as [string, string] }
  assert.equal(fitLine(line, 80), line.text)
  assert.equal(fitLine(line, 40), '5h 45% cached (12m) · 7d 45% cached (3h 12m)')
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 8 * 2 ** 30, locks: [], hold: null, watchdogOff: true }
  const first = dashboardPanels({ health: { usage: null, machine, relay: null, now: 0 }, runs: null, unread: 0 })[0]!.lines![0]!
  assert.deepEqual([first.text, first.warning], ['Watchdog off', true])
})
