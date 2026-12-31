import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { engineFor, keys, tempRepo } from './gitrepo'
import { frame } from '../draw'
import type { Repo } from './gitrepo'
import type { Engine } from '../engine'
import { conflictMarkers } from '../../hooks/lib/explorer'

// F153: a merge conflict in a real temporary repository, through the standalone app's engine:
// the conflict left as git left it, the handoff said as blocked where there is no Claude session,
// a resolution still carrying markers rejected, abort restoring the branch, and a reviewed
// resolution concluding the merge - never a force, a push, or success on unresolved files.

const read = (r: Repo, p: string) => readFile(join(r.dir, p), 'utf8')
const merging = async (r: Repo) => (await r.git('rev-parse', '-q', '--verify', 'MERGE_HEAD')).code === 0
const toast = (e: Engine) => e.state.toast ?? ''

// main and side both change README.md; an untracked note of the person's sits beside them.
async function conflicted(): Promise<{ r: Repo; e: Engine; mainHead: string; argv: string[][] }> {
  const r = await tempRepo()
  await r.ok('switch', '-q', '-c', 'side')
  await r.write('README.md', 'side\n'); await r.ok('commit', '-q', '-am', 'side edit')
  await r.ok('switch', '-q', 'main')
  await r.write('README.md', 'main\n'); await r.ok('commit', '-q', '-am', 'main edit')
  await r.write('notes.txt', 'my own notes\n')
  const mainHead = (await r.ok('rev-parse', 'HEAD')).trim()
  const argv: string[][] = []
  const e = engineFor(r, async (args, run) => { argv.push(args); return run() })
  await e.readAll()
  await keys(e, 'm')
  await e.point({ kind: 'explorer-branch', branch: 'side' })
  assert.deepEqual(e.state.explorer.action?.args, ['merge', '--no-edit', '--', 'side'])
  await keys(e, 'y')
  return { r, e, mainHead, argv }
}

test('F153 a conflicted merge stops with the conflict shown, git\'s state untouched; the handoff is blocked here, said with its prompt', async () => {
  const { r, e, mainHead, argv } = await conflicted()
  try {
    const a = e.state.explorer.action!
    assert.equal(a.conflictAi, true)
    assert.match(a.result ?? '', /conflict/i)
    assert.ok(await merging(r))
    assert.ok(e.state.explorer.x.worktree?.some(f => f.path === 'README.md' && f.staged === 'U'))
    assert.match(await read(r, 'README.md'), /^<<<<<<< HEAD/m)
    await keys(e, 'm')                                                     // hand off: no Claude session here
    assert.match(toast(e), /^▲ merge-smith handoff is blocked here \(no Claude session\) - run in Claude Code: \/skillator:merge-smith/)
    assert.match(toast(e), new RegExp(`current branch \\(HEAD ${mainHead}\\).*Conflicted files: 1 - list them`))
    assert.ok(await merging(r))                                            // the handoff changed nothing
    assert.equal(await read(r, 'notes.txt'), 'my own notes\n')
    assert.ok(!argv.flat().some(a => /force|--hard|^-f$/.test(a)))
    assert.ok(!argv.some(a => a[0] === 'push'))
  } finally { await r.cleanup() }
})

test('F153 unresolved files refuse the concluding commit; a resolution still holding markers is rejected at Run', async () => {
  const { r, e } = await conflicted()
  try {
    await keys(e, 'escape')
    await keys(e, 'c')                                                    // nothing resolved yet
    assert.equal(e.state.explorer.action, null)
    assert.match(toast(e), /1 file\(s\) still conflicted \(README\.md\)/)
    await r.ok('add', 'README.md')                                        // staged with the markers in
    await e.readAll()
    await keys(e, 'c')
    assert.ok(e.state.explorer.action?.warn.some(w => /concludes the merge in progress/.test(w)))
    await keys(e, 'y')
    assert.match(toast(e), /conflict markers left in README\.md - resolve them before committing\. - nothing run|conflict markers left in README\.md/)
    assert.ok(await merging(r))                                           // no success on an unresolved conflict
    assert.equal((await r.ok('log', '-1', '--format=%s')).trim(), 'main edit')
  } finally { await r.cleanup() }
})

test('F153 abort: git merge --abort restores the branch as it was and keeps the person\'s untracked work', async () => {
  const { r, e, mainHead, argv } = await conflicted()
  try {
    const before = argv.length
    await keys(e, 'a')                                                     // F115: asks first, as push and merge do
    assert.deepEqual(argv.slice(before).filter(a => a.includes('--abort')), [])
    assert.ok(await merging(r))
    assert.deepEqual(e.state.explorer.action?.args, ['merge', '--abort'])
    assert.match(frame({ ...e.state, cols: 100, rows: 30 }, { color: false, ascii: false }).join('\n'), /conflict resolutions made so far are lost/)
    await keys(e, 'y')
    assert.match(toast(e), /^✓ git merge --abort: aborted/)
    assert.equal(await merging(r), false)
    assert.equal((await r.ok('rev-parse', 'HEAD')).trim(), mainHead)
    assert.equal(await read(r, 'README.md'), 'main\n')
    assert.equal(await read(r, 'notes.txt'), 'my own notes\n')
  } finally { await r.cleanup() }
})

test('F153 a resolved, reviewed merge: the resolution staged, the commit shows what it concludes, then makes the merge commit', async () => {
  const { r, e, mainHead } = await conflicted()
  try {
    await keys(e, 'escape')
    await r.write('README.md', 'main and side\n')
    await r.ok('add', 'README.md')
    await e.readAll()
    await keys(e, 'c')
    const a = e.state.explorer.action!
    assert.equal(a.kind, 'commit')
    assert.ok(a.warn.some(w => /concludes the merge in progress/.test(w)))
    assert.equal(a.aiReview?.status, 'unavailable')                       // no model here: the local review, said so
    await keys(e, 'y')
    assert.equal(await merging(r), false)
    const parents = (await r.ok('log', '-1', '--format=%P')).trim().split(' ')
    assert.equal(parents.length, 2)
    assert.equal(parents[0], mainHead)
    assert.equal(await read(r, 'README.md'), 'main and side\n')
  } finally { await r.cleanup() }
})

test('F153 conflictMarkers names each file whose staged diff adds a marker line, and only those', () => {
  const diff = [
    'diff --git a/a.txt b/a.txt', '--- a/a.txt', '+++ b/a.txt', '+<<<<<<< HEAD', '+x', '+=======', '+y', '+>>>>>>> side',
    'diff --git a/b.txt b/b.txt', '--- a/b.txt', '+++ b/b.txt', '+Title', '+=======', '+a line with ======= inside', '-<<<<<<< removed',
  ].join('\n')
  assert.deepEqual(conflictMarkers(diff), ['a.txt'])
  assert.deepEqual(conflictMarkers(''), [])
})

test('F115: n on the abort confirm keeps the half resolved merge, and runs no git', async () => {
  const { r, e, argv } = await conflicted()
  try {
    const before = argv.length
    await keys(e, 'a', 'n')
    assert.equal(e.state.explorer.action, null)
    assert.ok(await merging(r))
    assert.deepEqual(argv.slice(before), [])
  } finally { await r.cleanup() }
})
