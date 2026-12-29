// The node binding of the shared lib (design D2, D5): where skillator's scripts live, the
// repo being viewed, and running a call from ../hooks/lib/calls. No Claude Code API here -
// the standalone ops app uses it, and F56 (Pi) takes it as is. argv only, no shell.
import { spawn, execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat as fsStat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { argvFor, callTimeoutMs, devTunnelsArgv, loginMessage, loginStatus, findExe, findNode, isNodeCall, MARKER, NO_NODE, NO_SCRIPTS, NO_SH, norm, shellFor, systemRoot, up, withWarnings } from '../hooks/lib/calls'
import { findBins } from '../hooks/lib/runentries'
import type { Bins } from '../hooks/lib/runentries'
import type { Call } from '../hooks/lib/calls'
import { inboxDirOfCommonGitDir } from '../hooks/lib/inbox'
import { GIT_LOCK_ARGS, LOCK_TODO, NO_GIT } from '../hooks/lib/explorer'
import { createCodexSessions } from './codex-sessions'
import type { CodexSessions, CodexSessionView } from './codex-sessions'
import { findCodexCommand } from './codex-command'

export type RunResult = { code: number; out: string; err: string; argv: string[] }
// Diagnostics are display text, not terminal instructions or unbounded process output.
export const errorText = (error: unknown): string => String((error as Error)?.message ?? error)
  .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 1024)
export type Host = {
  win: boolean
  skillsDir: string | null
  appDir?: string                                    // A222: the app's own folder; installed, <dest>/ops-board/ops
  repoRoot: string                                   // board root: local TICKETS.md wins
  inboxDir?: string | null                          // common Git storage; absent/null = unavailable
  run(call: Call, args: string[], stdin?: string): Promise<RunResult> // never rejects; budgets: callTimeoutMs; cwd = repoRoot; stdin (F66) written then closed
  stat(path: string): Promise<{ mtimeMs: number; size: number } | null>
  read(path: string): Promise<string>
  list?(dir: string): Promise<string[]>              // F276: a folder's names; [] on any error
  write?(path: string, text: string): Promise<void>  // F87: the watchdog mute file; its folder made as needed
  gitEmail(): Promise<string | null>
  // F79: the Run tab - the programs an entry runs (absolute), and one job: its output as it
  // comes, then its end; stop() kills it with its children. Optional: a host may not run jobs.
  bins?(): Promise<Bins>
  spawn?(argv: string[], cwd: string, onOut: (text: string) => void, onEnd: (code: number | null, err: string | null) => void): { stop(): void }
  // F75: git <args> by its absolute path (A150), cwd = repoRoot; 15 s. F154: an action's env over the host's, and its time limit
  // F156: onOut hears the output as it comes
  git?(args: string[], opts?: { env?: Record<string, string>; timeoutMs?: number; onOut?: (stream: 'stdout' | 'stderr', text: string) => void }): Promise<RunResult>
  // F261: seen head/branch, last fetch and auto-fetch. Never inside the checkout or .git.
  readGitActivity?(root: string): Promise<string | null>
  writeGitActivity?(root: string, text: string): Promise<void>
  copy?(text: string): Promise<RunResult>          // A198 / F160: write text to clipboard via system utility
  status?(refresh: boolean): Promise<RunResult>    // F176: the ops --status table (app.ts sets it)
  codexSessions?(onChange: (sessions: CodexSessionView[]) => void): CodexSessions
}

export const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
export const MAX_SKILL_DOC_BYTES = 256 * 1024

export async function readSkillDoc(host: Pick<Host, 'skillsDir' | 'appDir' | 'repoRoot' | 'stat' | 'read'>, skillId: string): Promise<RunResult> {
  if (!SKILL_ID_RE.test(skillId)) {
    return { code: 1, out: '', err: `Invalid skill ID: ${errorText(skillId)}`, argv: [] }
  }
  let resolvedDoc: string | null = null
  let displayPath = `${skillId}/SKILL.md`

  if (host.skillsDir) {
    const baseDir = norm(resolve(host.skillsDir))
    const cand = norm(resolve(baseDir, skillId, 'SKILL.md'))
    if (!cand.startsWith(baseDir + '/')) {
      return { code: 1, out: '', err: 'Skill path escapes skillsDir boundary', argv: [] }
    }
    const st = await host.stat(cand)
    if (st) {
      resolvedDoc = cand
      const relLabel = norm(relative(host.repoRoot, cand))
      displayPath = relLabel && !relLabel.startsWith('..') ? relLabel : `${skillId}/SKILL.md`
    }
  }

  // A222: commands of skillator's plugin tree above the skills dir (only with its plugin.json),
  // then the installer's <dest>/ops-board/commands beside the app, then the repo's as a dev fallback
  const plugin = host.skillsDir ? resolve(host.skillsDir, '..') : null
  const cmdDirs = [
    plugin && await host.stat(join(plugin, '.claude-plugin', 'plugin.json')) ? join(plugin, 'commands') : null,
    host.appDir && resolve(host.appDir, '..', 'commands'),
    host.repoRoot && resolve(host.repoRoot, 'plugin', 'commands'),
  ]
  const doc = skillId === 'ops' ? 'skillator-ops' : skillId   // F171: /ops is documented by its plugin command
  for (const dir of cmdDirs) {
    if (resolvedDoc || !dir) continue
    const base = norm(dir)
    for (const ext of ['md', 'txt']) {
      const cand = norm(resolve(base, `${doc}.${ext}`))
      if (!resolvedDoc && cand.startsWith(base + '/') && await host.stat(cand)) {
        resolvedDoc = cand
        displayPath = `plugin/commands/${doc}.${ext}`
      }
    }
  }

  if (!resolvedDoc) {
    if (!host.skillsDir) return { code: 127, out: '', err: NO_SCRIPTS, argv: [] }
    return { code: 1, out: '', err: `SKILL.md not found for ${skillId}`, argv: [displayPath] }
  }
  const st = await host.stat(resolvedDoc)
  if (st && st.size > MAX_SKILL_DOC_BYTES) {
    return { code: 1, out: '', err: `SKILL.md exceeds ${MAX_SKILL_DOC_BYTES} byte limit (${st.size} bytes)`, argv: [displayPath] }
  }
  try {
    const raw = await host.read(resolvedDoc)
    const sanitized = raw.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    return { code: 0, out: sanitized, err: '', argv: [displayPath] }
  } catch (e) {
    return { code: 1, out: '', err: errorText(e), argv: [displayPath] }
  }
}

export async function copyToClipboard(text: string, cwd: string, env: Record<string, string | undefined> = process.env): Promise<RunResult> {
  const win = process.platform === 'win32'
  if (win) {
    const clip = systemRoot(env.SystemRoot ?? env.SYSTEMROOT) + '/System32/clip.exe'
    if (!existsSync(clip)) return { code: 127, out: '', err: 'clip.exe not found', argv: [] }
    return spawnArgv([clip], cwd, 5000, text)
  }
  if (process.platform === 'darwin') {
    const pbcopy = '/usr/bin/pbcopy'
    if (!existsSync(pbcopy)) return { code: 127, out: '', err: 'pbcopy not found', argv: [] }
    return spawnArgv([pbcopy], cwd, 5000, text)
  }
  for (const [cmd, args] of [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]] as const) {
    const bin = await findExe(cmd, env.PATH ?? env.Path, false, fileExists)
    if (bin) {
      const r = await spawnArgv([bin, ...args], cwd, 5000, text)
      if (r.code === 0) return r
    }
  }
  return { code: 127, out: '', err: 'no clipboard utility available', argv: [] }
}

type Env = Record<string, string | undefined>

// The skills dir (the directory that contains tickets-zordon/): the first holding the
// marker of $SKILLATOR_ROOT/skills, $SKILLATOR_ROOT (a flat install dest), appDir three up
// + /skills (repo: mods/ops-board/ops), appDir two up (installed: <dest>/ops-board/ops),
// then each installPath + /skills of skillator@skillator in installed_plugins.json under
// $CLAUDE_CONFIG_DIR, else ~/.claude. None: null. A136: never the repo being viewed - any
// repo opened would otherwise have its own scripts run by the polls, unasked.
export function findSkillsDir(appDir: string, env: Env, exists: (p: string) => boolean, readJson: (p: string) => unknown): string | null {
  const has = (d: string) => { try { return exists(d + '/' + MARKER) } catch { return false } }
  const root = env.SKILLATOR_ROOT
  const tries = root ? [norm(root) + '/skills', norm(root)] : []
  tries.push(up(appDir, 3) + '/skills', up(appDir, 2))
  for (const t of tries) if (has(t)) return t
  const home = env.HOME || env.USERPROFILE
  const cfg = env.CLAUDE_CONFIG_DIR ? norm(env.CLAUDE_CONFIG_DIR) : home ? norm(home) + '/.claude' : null
  if (!cfg) return null
  let installed: unknown
  try { installed = readJson(cfg + '/plugins/installed_plugins.json') } catch { return null }
  const entries = (installed as { plugins?: Record<string, unknown> } | null)?.plugins?.['skillator@skillator']
  if (!Array.isArray(entries)) return null
  for (const e of entries) {
    const p = (e as { installPath?: unknown })?.installPath
    if (typeof p === 'string' && p && has(norm(p) + '/skills')) return norm(p) + '/skills'
  }
  return null
}

const readJsonFile = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8'))

const platformWin = () => process.platform === 'win32'
const fileExists = async (p: string) => existsSync(p)

// git's stdout trimmed, or null when git is absent, fails, or prints nothing.
async function git(args: string[], cwd: string): Promise<string | null> {
  const bin = await gitFor(process.env, platformWin(), fileExists)
  if (!bin) return null
  return new Promise(res => {
    try {
      execFile(bin, args, { cwd, windowsHide: true, timeout: 10000 }, (err, out) => {
        const s = String(out ?? '').trim()
        res(err || !s ? null : s)
      })
    } catch { res(null) }
  })
}

// The repo root: if this worktree/checkout has TICKETS.md, prefer its toplevel;
// else the main checkout (git-common-dir's parent); else toplevel; else cwd.
async function findRepoRoot(cwd: string): Promise<string> {
  const top = await git(['rev-parse', '--show-toplevel'], cwd)
  if (top) {
    const topPath = norm(top)
    if (existsSync(join(topPath, 'TICKETS.md'))) return topPath
  }
  const common = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd)
  if (common && /\/\.git$/.test(norm(common))) return norm(common).replace(/\/\.git$/, '')
  return norm(top ?? cwd)
}

// F156: onOut hears each piece of output as it comes (git's progress included), before the end.
export function spawnArgv(argv: string[], cwd: string, timeoutMs: number, stdin?: string, env?: Env, onOut?: (stream: 'stdout' | 'stderr', text: string) => void): Promise<RunResult> {
  return new Promise(res => {
    let out = '', err = '', done = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let exitTimer: ReturnType<typeof setTimeout> | undefined
    let child: ReturnType<typeof spawn> | undefined
    const finish = (r: Omit<RunResult, 'argv'>) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(exitTimer)
      try { child?.stdout?.destroy() } catch { /* closed */ }
      try { child?.stderr?.destroy() } catch { /* closed */ }
      res({ ...r, err: r.err.slice(-4096), argv })
    }
    try { child = spawn(argv[0]!, argv.slice(1), { cwd, windowsHide: true, ...(env ? { env } : {}) }) }
    catch (e) { finish({ code: -1, out: '', err: String((e as Error)?.message ?? e) }); return }
    timer = setTimeout(() => {
      try { child?.kill() } catch { /* already gone */ }
      finish({ code: -1, out, err: 'timed out after ' + timeoutMs / 1000 + ' s' })
    }, timeoutMs)
    child.stdout?.setEncoding('utf8').on('data', (d: string) => { out += d; if (!done) onOut?.('stdout', d) })
    child.stderr?.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-4096); if (!done) onOut?.('stderr', d) })
    child.on('error', e => finish({ code: -1, out, err: err + String(e?.message ?? e) }))
    child.on('exit', code => {
      exitTimer = setTimeout(() => finish({ code: code ?? -1, out, err }), 50)
    })
    child.on('close', code => finish({ code: code ?? -1, out, err }))
    child.stdin?.on('error', () => { /* the child closed it early */ })
    child.stdin?.end(stdin ?? '')
  })
}

// A303: git, and after a kill at the time limit the index lock that is there, by its real path. Never deleted.
export async function spawnGit(argv: string[], cwd: string, timeoutMs: number, env?: Env, onOut?: (stream: 'stdout' | 'stderr', text: string) => void): Promise<RunResult> {
  const r = await spawnArgv(argv, cwd, timeoutMs, undefined, env, onOut)
  if (r.code !== -1 || !r.err.startsWith('timed out after')) return r
  const at = (await spawnArgv([argv[0]!, ...GIT_LOCK_ARGS], cwd, 5000, undefined, env)).out.trim()
  const lock = at && resolve(cwd, at)
  return lock && existsSync(lock) ? { ...r, err: `${r.err} - ${norm(lock)} is there: ${LOCK_TODO}` } : r
}

// F79: one Run tab job - argv only, no shell; output piece by piece, then its end. Stop kills
// the tree: taskkill /T by absolute path on Windows (A150), the process group elsewhere.
export function spawnJob(argv: string[], cwd: string, onOut: (text: string) => void, onEnd: (code: number | null, err: string | null) => void): { stop(): void } {
  let done = false
  const end = (code: number | null, err: string | null) => { if (!done) { done = true; onEnd(code, err) } }
  const win = platformWin()
  let child: ReturnType<typeof spawn>
  try { child = spawn(argv[0]!, argv.slice(1), { cwd, windowsHide: true, detached: !win }) }
  catch (e) { queueMicrotask(() => end(null, String((e as Error)?.message ?? e))); return { stop() { /* never started */ } } }
  child.stdout?.setEncoding('utf8').on('data', (d: string) => onOut(d))
  child.stderr?.setEncoding('utf8').on('data', (d: string) => onOut(d))
  child.on('error', e => end(null, String(e?.message ?? e)))
  child.on('close', code => end(code, null))
  child.stdin?.on('error', () => { /* closed early */ })
  child.stdin?.end()
  return {
    stop() {
      if (done || !child.pid) return
      try { child.kill() } catch { /* gone */ }
      try {
        if (win) execFile(systemRoot(process.env.SystemRoot ?? process.env.SYSTEMROOT) + '/System32/taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true, timeout: 500 }, () => {})
        else process.kill(-child.pid, 'SIGTERM')
      } catch { /* ignore */ }
    },
  }
}

// Which spelling of the scripts runs (A142): the .ps1 on Windows, the .sh elsewhere - and
// under Git Bash on Windows too, chosen by the launching shell, not the platform. The
// launcher says which it is (SKILLATOR_OPS_SHELL: ops.sh sets sh, ops.ps1 sets ps1); with
// no launcher word, MSYSTEM (set by Git Bash / MSYS2) means sh. The Claude Code mod
// (hooks/lib/host.ts) keeps the platform: no shell launches it.
export function windowsScripts(env: Env): boolean {
  if (env.OS !== 'Windows_NT') return false
  if (env.SKILLATOR_OPS_SHELL === 'sh') return false
  if (env.SKILLATOR_OPS_SHELL === 'ps1') return true
  return !env.MSYSTEM
}

// F66: the node a node call runs, by absolute path - never a bare `node`, which libuv on
// Windows looks up in the child's cwd (the repo) first. Ruling: this process's own
// binary when it is node (the standalone app, pi on node); otherwise (the Antigravity
// IDE's Electron, a bun-run host) the first node on PATH in an absolute entry; else none.
export async function nodeFor(execPath: string, env: Env, win: boolean, exists: (p: string) => Promise<boolean>): Promise<string | null> {
  if (/(^|[\\/])node(\.exe)?$/i.test(execPath)) return execPath
  return findNode(env.PATH ?? env.Path, win, exists)
}

// A150: the git this host runs (cwd = the repo). Windows: git.exe in the first absolute
// PATH entry holding one, else none - never a bare `git`, which libuv looks up in the cwd
// first. Elsewhere `git` as is (Ruling: execvp searches PATH only, never the cwd, unless
// PATH itself names '.' or an empty entry - the user's own shell does the same there).
// F261: one file per checkout, under the app cache (or SKILLATOR_OPS_CACHE), never the work tree.
export function gitActivityCacheFile(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = env.SKILLATOR_OPS_CACHE?.trim() || join(homedir(), '.skillator', 'ops-board')
  const key = createHash('sha256').update(norm(resolve(root))).digest('hex') + '.json'
  return join(base, 'git-activity', key)
}

const cacheInsideCheckout = (file: string, root: string): boolean => {
  const c = norm(resolve(file))
  const r = norm(resolve(root))
  return c === r || c.startsWith(r + '/')
}

export async function readGitActivityFile(root: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const file = gitActivityCacheFile(root, env)
  if (cacheInsideCheckout(file, root)) return null
  try { return await readFile(file, 'utf8') } catch { return null }
}

export async function writeGitActivityFile(root: string, text: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const file = gitActivityCacheFile(root, env)
  if (cacheInsideCheckout(file, root)) throw new Error('seen state not saved')
  await mkdir(dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid + '.tmp'
  await writeFile(tmp, text, 'utf8')
  await rm(file, { force: true })
  try { await rename(tmp, file) } catch (err) { await rm(tmp, { force: true }); throw err }
}

export async function gitFor(env: Env, win: boolean, exists: (p: string) => Promise<boolean>): Promise<string | null> {
  return win ? findExe('git', env.PATH ?? env.Path, true, exists) : 'git'
}

// opts.skills (the app's --skills): that dir, or its skills/ child, when it holds the marker.
export async function makeHost(opts: { appDir: string; cwd: string; skills?: string; managedCodex?: boolean }): Promise<Host> {
  const win = windowsScripts(process.env)
  const has = (d: string) => existsSync(d + '/' + MARKER)
  const skillsDir = opts.skills !== undefined
    ? [norm(opts.skills), norm(opts.skills) + '/skills'].find(has) ?? null
    : findSkillsDir(opts.appDir, process.env, existsSync, readJsonFile)
  const repoRoot = await findRepoRoot(opts.cwd)
  const commonGitDir = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], opts.cwd)
  const inboxDir = commonGitDir ? inboxDirOfCommonGitDir(commonGitDir) : null
  const abs = (p: string) => (isAbsolute(p) ? p : join(repoRoot, p))
  return {
    win, skillsDir, appDir: opts.appDir, repoRoot, inboxDir,
    async run(call, args, stdin) {
      if (call === 'team-login' || call === 'team-login-status') {
        if (args.length || stdin !== undefined) return { code: 1, out: '', err: 'Dev Tunnels actions accept no arguments or stdin.', argv: [] }
        const env = process.env
        const built = await devTunnelsArgv(call, platformWin(), { path: env.PATH ?? env.Path, systemRoot: env.SystemRoot ?? env.SYSTEMROOT }, fileExists)
        if ('error' in built) return { code: 127, out: '', err: built.error, argv: [] }
        const r = await spawnArgv(built.argv, repoRoot, 30000)
        const message = call === 'team-login' ? loginMessage(r) : loginStatus(r)
        return { code: r.code, out: r.code === 0 ? message : '', err: r.code === 0 ? '' : message, argv: built.argv }
      }
      if (!skillsDir) return { code: 127, out: '', err: NO_SCRIPTS, argv: [] }
      // F66 / A150: node, sh and powershell all by absolute path - never from the repo.
      let bin: string
      if (isNodeCall(call)) {
        const n = await nodeFor(process.execPath, process.env, platformWin(), fileExists)
        if (!n) return { code: 127, out: '', err: NO_NODE, argv: [] }
        bin = n
      } else {
        const env = process.env
        const sh = await shellFor(win, platformWin(), { path: env.PATH ?? env.Path, systemRoot: env.SystemRoot ?? env.SYSTEMROOT }, fileExists)
        if (!sh) return { code: 127, out: '', err: NO_SH, argv: [] }
        bin = sh
      }
      return withWarnings(call, await spawnArgv(argvFor(call, win, skillsDir, args, bin), repoRoot, callTimeoutMs(call, args), stdin))
    },
    async stat(path) {
      try { const s = await fsStat(abs(path)); return { mtimeMs: s.mtimeMs, size: s.size } } catch { return null }
    },
    read: path => readFile(abs(path), 'utf8'),
    async list(dir) { try { return await readdir(abs(dir)) } catch { return [] } },
    async write(path, text) { await mkdir(dirname(abs(path)), { recursive: true }); await writeFile(abs(path), text, 'utf8') },
    gitEmail: () => git(['config', 'user.email'], repoRoot),
    bins: async () => {
      const env = process.env
      const node = await nodeFor(process.execPath, env, platformWin(), fileExists)
      return findBins(platformWin(), { path: env.PATH ?? env.Path, systemRoot: env.SystemRoot ?? env.SYSTEMROOT }, fileExists, node)
    },
    spawn: (argv, cwd, onOut, onEnd) => spawnJob(argv, cwd, onOut, onEnd),
    async git(args, opts) {
      const bin = await gitFor(process.env, platformWin(), fileExists)
      if (!bin) return { code: 127, out: '', err: NO_GIT, argv: [] }
      return spawnGit([bin, ...args], repoRoot, opts?.timeoutMs ?? 15000, opts?.env ? { ...process.env, ...opts.env } : undefined, opts?.onOut)
    },
    readGitActivity: root => readGitActivityFile(root),
    writeGitActivity: (root, text) => writeGitActivityFile(root, text),
    copy: text => copyToClipboard(text, repoRoot),
    ...(opts.managedCodex ? { codexSessions: (onChange: (sessions: CodexSessionView[]) => void) => createCodexSessions({
      cwd: repoRoot, onChange,
      binary: async () => {
        const env = process.env
        const win = platformWin()
        const nodeExe = await nodeFor(process.execPath, env, win, fileExists)
        const command = await findCodexCommand({ win, nodeExe, path: env.PATH ?? env.Path, override: env.SKILLATOR_CODEX_BIN, exists: fileExists })
        if (!command) throw new Error('Install Codex on PATH or set SKILLATOR_CODEX_BIN to its absolute executable or launcher path.')
        return command
      },
    }) } : {}),
  }
}
