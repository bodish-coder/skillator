import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clone, engineFor, keys, tempRepo, withRemote } from './gitrepo'
import type { Repo } from './gitrepo'
import type { Engine } from '../engine'

// F154: the standalone app's Explorer actions on real temporary git repositories, driven
// through the engine as the app drives it - keys, and the same keys as pointer clicks (B25).
// Every repo lives under the OS temp dir and is removed after.

const head = async (r: Repo, ref = 'HEAD') => (await r.ok('rev-parse', ref)).trim()
const subjects = async (r: Repo, ref = 'HEAD') => (await r.ok('log', '--format=%s', ref)).trim().split('\n')
const toast = (e: Engine) => e.state.toast ?? ''
const click = (e: Engine, name: string) => e.point({ kind: 'key', key: { name } })

async function scene(fn: (r: Repo) => Promise<void>, opts?: { remote?: boolean }) {
  const r = await tempRepo()
  try {
    if (opts?.remote) await withRemote(r)
    await fn(r)
  } finally { await r.cleanup() }
}

test('F154 commit: c shows the exact argv on the staged file, y commits it; the index is what was committed', () => scene(async r => {
  await r.write('src/a.ts', 'export const a = 1\n')
  await r.ok('add', 'src/a.ts')
  const e = engineFor(r)
  await e.readAll()
  await keys(e, 'c')
  const a = e.state.explorer.action!
  assert.equal(a.kind, 'commit')
  assert.deepEqual(a.args, ['commit', '-m', a.message])
  assert.deepEqual(a.files?.map(f => f.path), ['src/a.ts'])
  await keys(e, 'y')
  assert.equal(e.state.explorer.action, null)
  assert.match(toast(e), /^✓ git commit -m /)
  assert.deepEqual(await subjects(r), [a.message!, 'first'])
  assert.equal((await r.ok('status', '--porcelain')).trim(), '')
}))

test('F154 fetch, pull and push against a local bare remote: each runs only on y, fast-forward only, explicit refspec', () => scene(async r => {
  const bare = r.root + '/origin.git'
  const other = await clone(r, bare)
  await other.write('b.txt', 'from the other clone\n')
  await other.ok('add', 'b.txt')
  await other.ok('commit', '-q', '-m', 'other: b')
  await other.ok('push', '-q', 'origin', 'main')
  const e = engineFor(r)
  await e.readAll()
  await keys(e, 'f')
  assert.deepEqual(e.state.explorer.action?.args, ['fetch', '--prune'])
  assert.equal(await head(r, 'origin/main'), await head(r))               // nothing fetched before y
  await keys(e, 'y')
  assert.equal(await head(r, 'origin/main'), await head(other))
  assert.deepEqual(e.state.explorer.x.upstream, { name: 'origin/main', ahead: 0, behind: 1 })
  await keys(e, 'p')
  assert.deepEqual(e.state.explorer.action?.args, ['pull', '--ff-only', '--no-rebase'])
  assert.notEqual(await head(r), await head(other))
  await keys(e, 'y')
  assert.equal(await head(r), await head(other))
  // push: a local commit sent by the explicit refspec the confirm shows
  await r.write('c.txt', 'c\n'); await r.ok('add', 'c.txt'); await r.ok('commit', '-q', '-m', 'local: c')
  await e.readAll()
  await keys(e, 'u')
  assert.deepEqual(e.state.explorer.action?.args, ['push', 'origin', 'HEAD:refs/heads/main'])
  await keys(e, 'y')
  assert.match(toast(e), /^✓ git push origin HEAD:refs\/heads\/main/)
  await other.ok('fetch', '-q')
  assert.equal(await head(other, 'origin/main'), await head(r))
  // a fetch that cannot reach its remote records the failure and leaves the counts
  const kept = e.state.explorer.x.upstream
  await r.ok('remote', 'set-url', 'origin', r.root + '/missing.git')
  await keys(e, 'f')
  await keys(e, 'y')
  const err = e.state.gitActivity.fetchError ?? ''
  assert.match(err, /missing|not a git|fatal|unable/i)
  assert.equal([...err].every(ch => ch.charCodeAt(0) < 128), true)
  assert.deepEqual(e.state.explorer.x.upstream, kept)
}, { remote: true }))

test('F154 revert of the selected commit and merge of a picked branch, by pointer: the bar and the confirm buttons are the keys', () => scene(async r => {
  await r.write('x.txt', 'x\n'); await r.ok('add', 'x.txt'); await r.ok('commit', '-q', '-m', 'add x')
  const added = await head(r)
  await r.ok('switch', '-q', '-c', 'feature')
  await r.write('y.txt', 'y\n'); await r.ok('add', 'y.txt'); await r.ok('commit', '-q', '-m', 'feature: y')
  await r.ok('switch', '-q', 'main')
  const e = engineFor(r)
  await e.readAll()
  await e.point({ kind: 'git-open', side: 'local' })
  await e.point({ kind: 'row', area: 'runs', id: 'xc:' + added })         // the commit row on Workflows
  assert.equal(e.state.explorer.x.selected, 'xc:' + added)
  await click(e, 'v')                                                      // [v revert]
  assert.deepEqual(e.state.explorer.action?.args, ['revert', '--no-edit', added])
  await click(e, 'y')                                                      // [y run]
  assert.deepEqual((await subjects(r)).slice(0, 2), ['Revert "add x"', 'add x'])
  await click(e, 'm')                                                      // [m merge]
  assert.deepEqual(e.state.explorer.action?.pick, ['feature'])
  assert.deepEqual(e.state.explorer.action?.args, [])                       // nothing to run before a pick
  await e.point({ kind: 'explorer-branch', branch: 'feature' })
  assert.deepEqual(e.state.explorer.action?.args, ['merge', '--no-edit', '--', 'feature'])
  await click(e, 'y')
  assert.ok((await subjects(r)).includes('feature: y'))
  assert.equal((await r.ok('branch', '--show-current')).trim(), 'main')     // a merge never switches
}))

test('F154 dirty, stale and conflicted states: refused with why, nothing run', () => scene(async r => {
  const e = engineFor(r)
  await e.readAll()
  // dirty: a tracked file changed refuses pull, merge and revert
  await r.write('README.md', 'changed\n')
  await keys(e, 'p')
  assert.equal(e.state.explorer.action, null)
  assert.match(toast(e), /working tree has 1 uncommitted changes/)
  await r.ok('checkout', '--', 'README.md')
  // stale: HEAD moves between the confirm and y - nothing run
  const fetches: string[][] = []
  const e2 = engineFor(r, async (args, run) => { if (args[0] === 'pull') fetches.push(args); return run() })
  await e2.readAll()
  await keys(e2, 'p')
  await r.write('m.txt', 'm\n'); await r.ok('add', 'm.txt'); await r.ok('commit', '-q', '-m', 'moved again')
  await keys(e2, 'y')
  assert.match(toast(e2), /HEAD moved since the confirm opened - nothing run/)
  assert.deepEqual(fetches, [])
  // conflicted: a merge stopped on a conflict refuses pull, merge and revert until it is finished or aborted
  await r.ok('switch', '-q', '-c', 'side')
  await r.write('README.md', 'side\n'); await r.ok('commit', '-q', '-am', 'side edit')
  await r.ok('switch', '-q', 'main')
  await r.write('README.md', 'main\n'); await r.ok('commit', '-q', '-am', 'main edit')
  assert.notEqual((await r.git('merge', '--no-edit', 'side')).code, 0)
  await e2.readAll()
  for (const k of ['p', 'm', 'u']) {
    await keys(e2, k)
    assert.equal(e2.state.explorer.action, null, k)
    assert.match(toast(e2), /MERGE_HEAD exists in the git dir/, k)
  }
}))

test('F154 an auth failure on a remote action is said as one, no credential prompt is waited on; cancel runs nothing', () => scene(async r => {
  // a remote whose transport refuses the login, as an ssh server rejecting the key does
  await r.ok('remote', 'add', 'locked', 'ssh://git@locked.invalid/repo.git')
  await r.ok('config', 'core.sshCommand', 'echo "git@locked.invalid: Permission denied (publickey)." >&2; exit 255; :')
  await r.ok('config', 'branch.main.remote', 'locked')
  await r.ok('config', 'branch.main.merge', 'refs/heads/main')
  const seen: { args: string[]; env?: Record<string, string>; timeoutMs?: number }[] = []
  const e = engineFor(r, async (args, run, o) => { seen.push({ args, ...o }); return run() })
  await e.readAll()
  await keys(e, 'f', 'escape')
  assert.equal(e.state.explorer.action, null)
  assert.ok(!seen.some(s => s.args[0] === 'fetch'))                         // cancel ran nothing
  await keys(e, 'f', 'y')
  const fetch = seen.find(s => s.args[0] === 'fetch')!
  assert.equal(fetch.env?.GIT_TERMINAL_PROMPT, '0')
  assert.equal(fetch.env?.GCM_INTERACTIVE, 'never')
  assert.equal(fetch.timeoutMs, 120000)
  assert.match(toast(e), /remote authentication failed/)
  assert.doesNotMatch(toast(e), /^✓/)
}))
