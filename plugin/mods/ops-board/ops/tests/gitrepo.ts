// F153-F156: real, throw-away git repositories for the Explorer's integration tests. Each lives
// under the OS temp dir, has its own user.name/email, and never reads the person's git config
// (GIT_CONFIG_GLOBAL points at an empty file, the system config is off). Nothing here touches the
// repo the tests run from.
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gitFor, spawnArgv } from '../nodehost'
import type { Host, RunResult } from '../nodehost'
import { initial } from '../state'
import type { State } from '../state'
import { makeEngine } from '../engine'
import type { Engine } from '../engine'

const exists = async (p: string) => access(p).then(() => true, () => false)
let bin: string | null = null
export async function gitBin(): Promise<string> {
  bin ??= await gitFor(process.env, process.platform === 'win32', exists)
  if (!bin) throw new Error('git not found on PATH')
  return bin
}

export type Repo = {
  root: string                        // the temp folder holding this repo (and its remotes)
  dir: string                         // the working tree
  env: Record<string, string>         // the isolation every git run here gets
  git(...args: string[]): Promise<RunResult>
  ok(...args: string[]): Promise<string>  // a setup step: fails the test when git does
  write(path: string, text: string): Promise<void>
  cleanup(): Promise<void>
}

// A repo with one commit on main (README.md), or none with `empty`.
export async function tempRepo(opts: { empty?: boolean; root?: string; name?: string } = {}): Promise<Repo> {
  const root = opts.root ?? await mkdtemp(join(tmpdir(), 'ops-explorer-'))
  const dir = join(root, opts.name ?? 'work')
  await mkdir(dir, { recursive: true })
  const globalCfg = join(root, 'empty.gitconfig')
  await writeFile(globalCfg, '')
  const env: Record<string, string> = { GIT_CONFIG_GLOBAL: globalCfg, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
    GIT_AUTHOR_DATE: '2026-12-03T10:00:00Z', GIT_COMMITTER_DATE: '2026-12-03T10:00:00Z' }
  const git = async (...args: string[]) => spawnArgv([await gitBin(), ...args], dir, 30000, undefined, { ...process.env, ...env })
  const ok = async (...args: string[]) => {
    const r = await git(...args)
    if (r.code !== 0) throw new Error(`setup git ${args.join(' ')} failed: ${r.err || r.out}`)
    return r.out
  }
  const repo: Repo = {
    root, dir, env, git, ok,
    write: async (path, text) => { await mkdir(dirname(join(dir, path)), { recursive: true }); await writeFile(join(dir, path), text) },
    cleanup: () => rm(root, { recursive: true, force: true, maxRetries: 5 }),
  }
  await ok('init', '-q', '-b', 'main')
  await ok('config', 'user.name', 'Explorer Test')
  await ok('config', 'user.email', 'explorer@example.test')
  await ok('config', 'commit.gpgsign', 'false')
  await ok('config', 'core.autocrlf', 'false')
  if (!opts.empty) {
    await repo.write('README.md', 'one\n')
    await ok('add', 'README.md')
    await ok('commit', '-q', '-m', 'first')
  }
  return repo
}

// A bare repo beside it as `origin`, main pushed and tracked.
export async function withRemote(repo: Repo): Promise<string> {
  const bare = join(repo.root, 'origin.git')
  await mkdir(bare, { recursive: true })
  const r = await spawnArgv([await gitBin(), 'init', '-q', '--bare', '-b', 'main', bare], repo.root, 30000, undefined, { ...process.env, ...repo.env })
  if (r.code !== 0) throw new Error('bare init failed: ' + r.err)
  await repo.ok('remote', 'add', 'origin', bare)
  await repo.ok('push', '-q', '-u', 'origin', 'main')
  return bare
}

// A second clone of the same remote, to make commits the first one has not.
export async function clone(repo: Repo, bare: string, name = 'other'): Promise<Repo> {
  const r = await spawnArgv([await gitBin(), 'clone', '-q', bare, join(repo.root, name)], repo.root, 30000, undefined, { ...process.env, ...repo.env })
  if (r.code !== 0) throw new Error('clone failed: ' + r.err)
  const other = await tempRepo({ root: repo.root, name, empty: true })
  return { ...other, cleanup: async () => {} }
}

// The standalone app's host on the repo: git really runs there; every other call is absent.
// `gitHook` lets a test see (or replace) a run.
export type GitHook = (args: string[], run: () => Promise<RunResult>, opts?: Parameters<NonNullable<Host['git']>>[1]) => Promise<RunResult>
export function hostFor(repo: Repo, gitHook?: GitHook): Host {
  return {
    win: process.platform === 'win32', skillsDir: null, repoRoot: repo.dir,
    async run() { return { code: 127, out: '', err: 'not here', argv: [] } },
    async stat() { return null },
    async read(p) { throw new Error('no ' + p) },
    gitEmail: async () => 'explorer@example.test',
    async git(args, o) {
      const run = async () => spawnArgv([await gitBin(), ...args], repo.dir, o?.timeoutMs ?? 30000, undefined, { ...process.env, ...repo.env, ...(o?.env ?? {}) }, o?.onOut)
      return gitHook ? gitHook(args, run, o) : run()
    },
    async readGitActivity() {
      try { return await readFile(join(repo.root, 'app-cache', 'activity.json'), 'utf8') } catch { return null }
    },
    async writeGitActivity(_root, text) {
      const dir = join(repo.root, 'app-cache')
      await mkdir(dir, { recursive: true })
      const dest = join(dir, 'activity.json')
      const tmp = dest + '.tmp'
      await writeFile(tmp, text, 'utf8')
      await rm(dest, { force: true })
      await rename(tmp, dest)
    },
  }
}

export function engineFor(repo: Repo, gitHook?: GitHook): Engine {
  const state: State = { ...initial(100, 40, Date.now()), tab: 'explorer' }
  return makeEngine({ host: hostFor(repo, gitHook), email: null, once: false, state, onChange: () => {}, onQuit: () => {} })
}

// The engine's Explorer: its state read again (each key's effects have run when key() resolves).
const GIT_KEYS = new Set(['c', 'p', 'u', 'm', 'b', 'f', 'v'])
// F261: commit/pull/push/merge/switch/fetch/revert live on Workflows, not Explorer.
export const keys = async (e: Engine, ...names: string[]) => {
  for (const name of names) {
    if (GIT_KEYS.has(name) && e.state.tab === 'explorer' && !e.state.explorer.action) await e.point({ kind: 'git-open', side: 'local' })
    await e.key({ name })
  }
}
