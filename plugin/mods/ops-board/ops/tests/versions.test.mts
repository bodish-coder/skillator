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

test('F220: the Dashboard Health panel shows the versions next to its title', () => {
  const versions = 'skillator 4.37.0 · ops-board 0.25.0'
  const health = { usage: null, machine: null, relay: null, now: 0 }
  const panels = dashboardPanels({ board: null, health, runs: null, unread: 0, versions })
  assert.equal(panels[1]!.title, 'Health')
  assert.equal(panels[1]!.note, versions)
  assert.equal(panels.filter(p => p.note).length, 1)
  const text = frame({ ...initial(100, 30, 0), tab: 'dashboard', versions }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(text, /Health  skillator 4\.37\.0 · ops-board 0\.25\.0/)
})
