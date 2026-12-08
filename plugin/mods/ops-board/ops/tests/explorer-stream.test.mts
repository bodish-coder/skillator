import { test } from 'node:test'
import assert from 'node:assert/strict'
import { engineFor, gitBin, keys, tempRepo, withRemote } from './gitrepo'
import type { GitHook, Repo } from './gitrepo'
import { spawnArgv } from '../nodehost'
import type { RunResult } from '../nodehost'
import { actionConfirmSegs, explorerBody } from '../explorer'

// F156: a git action's lifecycle in the standalone app, on real temporary repositories: its
// output streamed onto the confirm as it comes, a second press dispatching nothing, a spawn
// failure, git's stderr, a timeout's uncertain outcome, and nothing landing after shutdown.

const toast = (e: { state: { toast: string | null } }) => e.state.toast ?? ''
// F261: the confirm is drawn on Workflows, not in the files body.
const drawn = (e: ReturnType<typeof engineFor>) =>
  (e.state.explorer.action ? actionConfirmSegs(e.state.explorer.action) : explorerBody(e.state, 30))
    .map(r => r.map(g => g.text).join('')).join('\n')

// A fetch that writes progress, then waits on the test before it ends.
function slowFetch(seen: string[][]) {
  let release = () => {}
  let started = () => {}
  const gate = new Promise<void>(r => { release = r })
  const begun = new Promise<void>(r => { started = r })
  const hook: GitHook = async (args, run, o) => {
    seen.push(args)
    if (args[0] !== 'fetch') return run()
    o?.onOut?.('stderr', 'Receiving objects:  50% (1/2)\r')
    o?.onOut?.('stderr', 'Receiving objects: 100% (2/2), done.\n')
    started()
    await gate
    o?.onOut?.('stdout', 'late line\n')
    return { code: 0, out: '', err: 'From origin\n', argv: ['git', ...args] }
  }
  return { hook, release: () => release(), begun }
}

async function scene(fn: (r: Repo) => Promise<void>) {
  const r = await tempRepo()
  try { await withRemote(r); await fn(r) } finally { await r.cleanup() }
}

test('F156 the host streams each piece of git\'s output as it comes, before the end', async () => {
  const pieces: string[] = []
  const r = await spawnArgv([await gitBin(), '--version'], process.cwd(), 15000, undefined, undefined, (s, t) => pieces.push(s + ':' + t))
  assert.equal(r.code, 0)
  assert.match(pieces.join(''), /^stdout:git version /)
})

test('F156 a slow fetch: running with its progress drawn as it comes; a second y dispatches nothing; done said once it ends', () => scene(async r => {
  const seen: string[][] = []
  const slow = slowFetch(seen)
  const e = engineFor(r, slow.hook)
  await e.readAll()
  await keys(e, 'f')
  const run = keys(e, 'y')
  await slow.begun
  const a = e.state.explorer.action!
  assert.equal(a.runState?.status, 'running')
  assert.match(a.runState?.stderr ?? '', /Receiving objects: 100% \(2\/2\), done\./)
  assert.match(drawn(e), /git fetch\? \(running…\)/)
  assert.match(drawn(e), /Receiving objects: 100%/)
  assert.doesNotMatch(drawn(e), /\[y run\]/)
  await keys(e, 'y')                                                      // pressed again while it runs
  assert.match(toast(e), /still running/)
  assert.equal(seen.filter(s => s[0] === 'fetch').length, 1)
  slow.release()
  await run
  assert.equal(e.state.explorer.action, null)
  assert.match(toast(e), /^✓ git fetch --prune/)
}))

test('F156 a spawn failure is a failure (nothing ran), never success or uncertain; that confirm is not run again as it stands', () => scene(async r => {
  const e = engineFor(r, async (args, run) => (args[0] === 'fetch'
    ? spawnArgv([r.root + '/no-such-git.exe', ...args], r.dir, 15000) : run()))
  await e.readAll()
  await keys(e, 'f', 'y')
  const a = e.state.explorer.action!
  assert.equal(a.runState?.status, 'failed')
  assert.match(toast(e), /^■ git fetch failed \(exit -1\): .*ENOENT/)
  assert.match(drawn(e), /\(failed, exit -1\)/)
  await keys(e, 'y')
  assert.match(toast(e), /already ran - Esc, then open it again/)
}))

test('F156 git\'s stderr is the failure said: a remote that is no repository', () => scene(async r => {
  await r.ok('remote', 'set-url', 'origin', r.root + '/gone.git')
  const e = engineFor(r)
  await e.readAll()
  await keys(e, 'f', 'y')
  assert.equal(e.state.explorer.action?.runState?.status, 'failed')
  assert.match(e.state.explorer.action?.runState?.stderr ?? '', /does not appear to be a git repository|not found|No such/i)
  assert.match(toast(e), /^■ git fetch failed \(exit 128\)/)
}))

test('F156 a write that times out is uncertain: said so, with a refresh asked before any retry', () => scene(async r => {
  await r.write('c.txt', 'c\n'); await r.ok('add', 'c.txt'); await r.ok('commit', '-q', '-m', 'local')
  const e = engineFor(r, async (args, run) => (args[0] === 'push'
    ? { code: -1, out: '', err: 'timed out after 120 s', argv: ['git', ...args] } as RunResult : run()))
  await e.readAll()
  await keys(e, 'u', 'y')
  const a = e.state.explorer.action!
  assert.equal(a.runState?.status, 'uncertain')
  assert.match(toast(e), /timed out .*refresh status before retrying/)
  assert.match(drawn(e), /outcome uncertain/)
  await keys(e, 'y')
  assert.match(toast(e), /already ran/)
}))

test('F156 shutdown while git runs: nothing lands after it - no output, no result, no reload', () => scene(async r => {
  const seen: string[][] = []
  const slow = slowFetch(seen)
  const e = engineFor(r, slow.hook)
  await e.readAll()
  await keys(e, 'f')
  const run = keys(e, 'y')
  await slow.begun
  const before = JSON.stringify(e.state.explorer)
  const calls = seen.length
  e.stop()
  slow.release()
  await run
  assert.equal(JSON.stringify(e.state.explorer), before)                // the late line and the result never land
  assert.doesNotMatch(toast(e), /✓/)
  assert.equal(seen.length, calls)                                        // no reload asked after stop
}))
