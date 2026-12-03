import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { engineFor, keys, tempRepo } from './gitrepo'
import type { Repo } from './gitrepo'
import type { Engine } from '../engine'

// F155: switching the local branch from the Explorer on real temporary repositories, through the
// standalone app's engine: the exact target shown before Run, a dirty tree or an untracked file in
// the way refused, a selection gone stale refused, cancel running nothing - and never a reset,
// a checkout, or a force of any kind.

const branch = async (r: Repo) => (await r.ok('branch', '--show-current')).trim()
const read = (r: Repo, p: string) => readFile(join(r.dir, p), 'utf8')
const toast = (e: Engine) => e.state.toast ?? ''

async function scene(fn: (r: Repo, e: Engine, argv: string[][]) => Promise<void>) {
  const r = await tempRepo()
  try {
    await r.ok('branch', 'dev')
    await r.ok('switch', '-q', 'dev')
    await r.write('dev.txt', 'dev\n'); await r.ok('add', 'dev.txt'); await r.ok('commit', '-q', '-m', 'dev: file')
    await r.ok('switch', '-q', 'main')
    const argv: string[][] = []
    const e = engineFor(r, async (args, run) => { argv.push(args); return run() })
    await e.readAll()
    await fn(r, e, argv)
    assert.ok(!argv.some(a => ['checkout', 'reset', 'restore', 'stash', 'clean'].includes(a[0]!)), 'no checkout, reset, restore, stash or clean')
    assert.ok(!argv.flat().some(a => /^(-f|--force|--discard-changes|--hard)$/.test(a)), 'no force of any kind')
  } finally { await r.cleanup() }
}

test('F155 clean switch: b lists the other local branches, the pick shows the exact argv, y switches; untracked work kept', () => scene(async (r, e) => {
  await r.write('notes.txt', 'mine\n')
  await keys(e, 'b')
  assert.deepEqual(e.state.explorer.action?.pick, ['dev'])
  assert.deepEqual(e.state.explorer.action?.args, [])                     // nothing runs before a pick
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  assert.deepEqual(e.state.explorer.action?.args, ['switch', '--', 'dev'])
  await keys(e, 'y')
  assert.equal(await branch(r), 'dev')
  assert.match(toast(e), /^✓ git switch -- dev/)
  assert.equal(await read(r, 'notes.txt'), 'mine\n')
}))

test('F155 dirty refusal: a tracked change is warned at the confirm and refused at Run, the edit kept', () => scene(async (r, e, argv) => {
  await r.write('README.md', 'my edit\n')
  await keys(e, 'b')
  assert.ok(e.state.explorer.action?.warn.some(w => /uncommitted changes/.test(w)))
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  await keys(e, 'y')
  assert.match(toast(e), /cannot switch branches with uncommitted or conflicting untracked files/)
  assert.ok(!argv.some(a => a[0] === 'switch'))
  assert.equal(await branch(r), 'main')
  assert.equal(await read(r, 'README.md'), 'my edit\n')
}))

test('F155 an untracked file the target tracks: git refuses, the reason said, the file untouched', () => scene(async (r, e) => {
  await r.write('dev.txt', 'my untracked copy\n')
  await keys(e, 'b')
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  await keys(e, 'y')
  assert.equal(await branch(r), 'main')
  assert.match(toast(e), /would be overwritten/)
  assert.match(toast(e), /local changes would be overwritten . commit, stash, or clean conflicting files first/)
  assert.doesNotMatch(toast(e), /^✓/)
  assert.equal(await read(r, 'dev.txt'), 'my untracked copy\n')
}))

test('F155 a stale selection: the picked branch deleted, or HEAD moved, after the confirm opened - nothing switched', () => scene(async (r, e, argv) => {
  await keys(e, 'b')
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  await r.ok('branch', '-D', 'dev')                                     // gone before Run
  await keys(e, 'y')
  assert.equal(await branch(r), 'main')
  assert.match(toast(e), /^■ .*dev/)
  await keys(e, 'y')                                                    // the failed run is never run again as it stands
  assert.match(toast(e), /already ran - Esc, then open it again/)
  await r.ok('branch', 'dev')
  await keys(e, 'escape')
  await e.readAll()
  await keys(e, 'b')
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  await r.write('n.txt', 'n\n'); await r.ok('add', 'n.txt'); await r.ok('commit', '-q', '-m', 'moved')
  const before = argv.filter(a => a[0] === 'switch').length
  await keys(e, 'y')
  assert.match(toast(e), /HEAD moved since the confirm opened - nothing run/)
  assert.equal(argv.filter(a => a[0] === 'switch').length, before)
  assert.equal(await branch(r), 'main')
}))

test('F155 cancel: Esc before or after the pick runs nothing', () => scene(async (r, e, argv) => {
  await keys(e, 'b', 'escape')
  assert.equal(e.state.explorer.action, null)
  await keys(e, 'b')
  await e.point({ kind: 'explorer-branch', branch: 'dev' })
  await keys(e, 'n')
  assert.equal(e.state.explorer.action, null)
  assert.ok(!argv.some(a => a[0] === 'switch'))
  assert.equal(await branch(r), 'main')
}))
