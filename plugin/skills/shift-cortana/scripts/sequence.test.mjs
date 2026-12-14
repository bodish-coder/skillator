import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { discover, readSequence, sequenceFile, profileKey, TERMS } from './sequence.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ops = join(here, '..', '..', '..', 'mods', 'ops-board', 'ops')

// Fixture home: .claude, .claude-work1 (renamed `work`), .codex-work (hidden).
const home = mkdtempSync(join(tmpdir(), 'shift-seq-')).replace(/\\/g, '/')
for (const d of ['.claude', '.claude-work1', '.codex-work', '.skillator']) mkdirSync(join(home, d))
writeFileSync(join(home, '.skillator', 'profiles'), 'work claude ~/.claude-work1\n- codex ~/.codex-work\n')

test('discover matches status.ts: rename, hide, add', () => {
  const p = discover(home)
  assert.deepEqual(p.map(x => [x.name, x.cli]), [['claude', 'claude'], ['work', 'claude']])
  assert.deepEqual(p.map(x => x.dir), [`${home}/.claude`, `${home}/.claude-work1`])
})

test('readSequence keeps order, resolves names, reports bad lines', () => {
  const r = readSequence('# c\nprofile work\nteam @asha\nprofile nope\nbogus line\n', discover(home))
  assert.deepEqual(r.entries.map(e => e.kind === 'team' ? e.handle : e.name), ['work', '@asha'])
  assert.deepEqual(r.entries[0], { kind: 'profile', name: 'work', cli: 'claude', dir: `${home}/.claude-work1` })
  assert.deepEqual(r.errors, ['unknown profile nope', 'bad line 5: bogus line'])
})

test('readSequence: CRLF, blanks and indented comments are fine', () => {
  const r = readSequence('\r\n  # x\r\nprofile claude\r\n\r\n', discover(home))
  assert.deepEqual(r.entries.map(e => e.name), ['claude'])
  assert.deepEqual(r.errors, [])
})

test('a hidden profile cannot be listed', () => {
  assert.deepEqual(readSequence('profile codex-work\n', discover(home)).errors, ['unknown profile codex-work'])
})

test('team handle shape is checked', () => {
  assert.deepEqual(readSequence('team asha\n', []).errors, ['bad line 1: team asha'])
})

test('sequenceFile honours SKILLATOR_SHIFT_FILE', () => {
  assert.equal(sequenceFile({ SKILLATOR_SHIFT_FILE: '/x/s' }, '/h'), '/x/s')
  assert.equal(sequenceFile({}, '/h'), '/h/.skillator/shift')
})

test('profileKey: forward slashes, no trailing slash; case-folded on win32 only', () => {
  const k = profileKey('C:\\Users\\X\\.claude-w\\')
  assert.equal(k, process.platform === 'win32' ? 'c:/users/x/.claude-w' : 'C:/Users/X/.claude-w')
})

test('TERMS is the CONSTRAINTS statement, verbatim', () => {
  assert.equal(TERMS, "shift-cortana moves your work between profiles you hold yourself. It does not create accounts, share or borrow credentials, or spread use across accounts where a provider's terms forbid it; each profile line in ~/.skillator/shift is your statement that the profile is yours to use under its provider's terms.")
})

test('parity: status.ts discover gives the same name/cli/dir list', () => {
  const code = `import { discover } from ${JSON.stringify(pathToFileURL(join(ops, 'status.ts')).href)}; process.stdout.write(JSON.stringify(discover(${JSON.stringify(home)})))`
  const r = spawnSync(process.execPath, ['--import', pathToFileURL(join(ops, 'loader.mjs')).href, '--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60000 })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), discover(home))
})
