import type { FsEntry, ProcessRunInit, ProcessRunResult, SessionRepo, SessionUsage } from 'claude-code'
import type { Usage } from '../../types'
import { usageFrom, usageFromFlags } from './facts'
import type { Flag } from './facts'
import { argvFor, devTunnelsArgv, loginMessage, loginStatus, findExe, findNode, isNodeCall, MARKER, NO_NODE, NO_SCRIPTS, NO_SH, norm, shellFor, systemRoot, up } from './calls'
import type { Call } from './calls'

// The process timeout for a call. F176: ops-status may read several profiles, each up to 55 s.
// B62: relay-list reads every run file - 30 s was too short for a repo with ~40 runs under Git Bash.
export const callTimeoutMs = (call: Call, args: readonly string[]): number =>
  call === 'pending-machine' ? 15000 : call === 'ops-status' ? 300000 : call === 'team-graph-wait' ? 600000
  : call === 'intake-files' && args[0] === 'pick' ? 130000 : call === 'relay-list' ? 120000 : 30000

export { argvFor, findNode, NO_SCRIPTS } from './calls'
export type { Call } from './calls'

// $-using: the platform, where skillator's scripts live (the skills dir), and running a
// call from the table in ./calls (design §2, D2/D3). No shell: argv only.

// The part of `$` this file uses. The plugin's `$` (EngineInterface) is one.
export type HostApi = {
  plugin: { root: string }
  env: { get: (name: string) => Promise<string | undefined> }
  process: { run: (argv: readonly string[], init?: ProcessRunInit) => Promise<ProcessRunResult> }
  fs: {
    exists: (path: string) => Promise<boolean>
    read: (path: string) => Promise<string>
    list: (path?: string) => Promise<FsEntry[]>
    stat?: (path: string) => Promise<{ mtimeMs: number; size: number }>
  }
  session: {
    repo: () => Promise<SessionRepo | null>
    usage: () => Promise<SessionUsage>
    id: () => Promise<string>
  }
}

export const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
export const MAX_SKILL_DOC_BYTES = 256 * 1024

export async function readSkillDocHost($: HostApi, skillId: string): Promise<{ code: number; out: string; err: string; path: string | null }> {
  if (!SKILL_ID_RE.test(skillId)) {
    return { code: 1, out: '', err: `Invalid skill ID: ${skillId}`, path: null }
  }
  let docPath: string | null = null
  let displayPath = `${skillId}/SKILL.md`

  const skills = await skillatorRoot($)
  if (skills) {
    const baseDir = norm(skills)
    const cand = `${baseDir}/${skillId}/SKILL.md`
    if (cand.startsWith(baseDir + '/') && !cand.includes('..')) {
      if (await $.fs.exists(cand)) {
        docPath = cand
      }
    }
  }

  if (!docPath) {
    // A222: commands of skillator's plugin tree above the skills dir (only with its plugin.json) -
    // installed, ops-board is a plugin of its own; then the repo's plugin/commands as a dev fallback
    const repo = await $.session.repo()
    const plugin = skills ? up(norm(skills), 1) : null
    const own = plugin && (await $.fs.exists(plugin + '/.claude-plugin/plugin.json')) ? plugin + '/commands' : null
    const cmdDirs = [own, repo?.root && norm(repo.root) + '/plugin/commands']
    const doc = skillId === 'ops' ? 'skillator-ops' : skillId   // F171: /ops is documented by its plugin command
    for (const dir of cmdDirs) {
      if (docPath || !dir) continue
      for (const ext of ['md', 'txt']) {
        const cand = `${dir}/${doc}.${ext}`
        if (!docPath && !cand.includes('..') && (await $.fs.exists(cand))) {
          docPath = cand
          displayPath = `plugin/commands/${doc}.${ext}`
        }
      }
    }
  }

  if (!docPath) {
    if (!skills) return { code: 127, out: '', err: NO_SCRIPTS, path: null }
    return { code: 1, out: '', err: `SKILL.md not found for ${skillId}`, path: displayPath }
  }

  try {
    try {
      const st = await $.fs.stat!(docPath)
      if (st.size > MAX_SKILL_DOC_BYTES) {
        return { code: 1, out: '', err: `SKILL.md exceeds ${MAX_SKILL_DOC_BYTES} byte limit`, path: displayPath }
      }
    } catch {}
    const raw = await $.fs.read(docPath)
    if (raw.length > MAX_SKILL_DOC_BYTES) {
      return { code: 1, out: '', err: `SKILL.md exceeds ${MAX_SKILL_DOC_BYTES} byte limit`, path: displayPath }
    }
    const sanitized = raw.replace(/\r\n/g, '\n').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    return { code: 0, out: sanitized, err: '', path: displayPath }
  } catch (e) {
    return { code: 1, out: '', err: e instanceof Error ? e.message : String(e), path: displayPath }
  }
}

export async function copyHost($: HostApi, text: string): Promise<{ code: number; err: string }> {
  const win = await isWindows($)
  const repo = await $.session.repo()
  const init: ProcessRunInit = { ...(repo ? { cwd: repo.root } : {}), timeoutMs: 5000, stdin: text }
  try {
    if (win) {
      const clip = systemRoot(await systemRootOf($)) + '/System32/clip.exe'
      if (!(await $.fs.exists(clip))) return { code: 127, err: 'clip.exe not found' }
      const r = await $.process.run([clip], init)
      return { code: r.exitCode, err: r.stderr }
    }
    if (await $.fs.exists('/usr/bin/pbcopy')) {
      const r = await $.process.run(['/usr/bin/pbcopy'], init)
      return { code: r.exitCode, err: r.stderr }
    }
    const path = await pathOf($)
    for (const [cmd, args] of [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]] as const) {
      const bin = await findExe(cmd, path, false, p => $.fs.exists(p))
      if (bin) {
        const r = await $.process.run([bin, ...args], init)
        if (r.exitCode === 0) return { code: 0, err: '' }
      }
    }
    return { code: 127, err: 'no clipboard utility available' }
  } catch (e) {
    return { code: 1, err: e instanceof Error ? e.message : String(e) }
  }
}

export async function isWindows($: HostApi): Promise<boolean> {
  return (await $.env.get('OS')) === 'Windows_NT'
}

async function has($: HostApi, dir: string): Promise<boolean> {
  try { return await $.fs.exists(dir + '/' + MARKER) } catch { return false }
}

async function configDir($: HostApi): Promise<string | null> {
  const cfg = await $.env.get('CLAUDE_CONFIG_DIR')
  if (cfg) return norm(cfg)
  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
  return home ? norm(home) + '/.claude' : null
}

// The skills dir (the directory that contains tickets-zordon/): the first that holds
// tickets-zordon/scripts/ticket-meta.sh of $SKILLATOR_ROOT/skills, $SKILLATOR_ROOT itself
// (a flat install dest), the plugin folder two up + /skills (a repo checkout), then each
// installPath + /skills of skillator@skillator in <config dir>/plugins/installed_plugins.json.
// None: null. A136: never the session's repo - any repo opened would otherwise have its
// own scripts run by the band's poll, unasked. Developing in a checkout: set SKILLATOR_ROOT.
export async function skillatorRoot($: HostApi): Promise<string | null> {
  const env = await $.env.get('SKILLATOR_ROOT')
  const tries = env ? [norm(env) + '/skills', norm(env)] : []
  tries.push(up($.plugin.root, 2) + '/skills', up($.plugin.root, 1) + '/skills', up($.plugin.root, 1))
  for (const t of tries) if (await has($, t)) return t
  const cfg = await configDir($)
  if (!cfg) return null
  let installed: unknown
  try { installed = JSON.parse(await $.fs.read(cfg + '/plugins/installed_plugins.json')) } catch { return null }
  const entries = (installed as { plugins?: Record<string, unknown> })?.plugins?.['skillator@skillator']
  if (!Array.isArray(entries)) return null
  for (const e of entries) {
    const p = (e as { installPath?: unknown })?.installPath
    if (typeof p === 'string' && p && await has($, norm(p) + '/skills')) return norm(p) + '/skills'
  }
  return null
}

async function pathOf($: HostApi): Promise<string | undefined> {
  return (await $.env.get('PATH')) ?? (await $.env.get('Path'))
}
async function systemRootOf($: HostApi): Promise<string | undefined> {
  return (await $.env.get('SystemRoot')) ?? (await $.env.get('SYSTEMROOT'))
}

// A150: the git the mod runs (cwd = the repo). Windows: git.exe in the first absolute PATH
// entry holding one, else none - never a bare `git`, which a Windows spawn may look up in
// the cwd first. Elsewhere `git` as is (Ruling: execvp searches PATH only, never the cwd,
// unless PATH itself names '.' or an empty entry - the user's own shell does the same).
export async function gitBin($: HostApi): Promise<string | null> {
  return await isWindows($) ? findExe('git', await pathOf($), true, p => $.fs.exists(p)) : 'git'
}

// Runs one call in the main checkout (the session's cwd outside a repo). Never rejects:
// a command that cannot start or outlasts its budget comes back as code -1, its reason
// in `err`. 30 s budget; `pending --machine` (the band's poll) 15 s.
// `stdin` (F66: the setup form's values for team-config-save) is written to the child's
// standard input - never put on argv.
export async function runCall($: HostApi, call: Call, args: string[], stdin?: string): Promise<{ code: number; out: string; err: string; argv: string[] }> {
  const win = await isWindows($)
  const repo = await $.session.repo()
  if (call === 'team-login' || call === 'team-login-status') {
    if (args.length || stdin !== undefined) return { code: 1, out: '', err: 'Dev Tunnels actions accept no arguments or stdin.', argv: [] }
    const built = await devTunnelsArgv(call, win, { path: await pathOf($), systemRoot: await systemRootOf($) }, p => $.fs.exists(p))
    if ('error' in built) return { code: 127, out: '', err: built.error, argv: [] }
    let r: { code: number; out: string; err: string }
    try {
      const result = await $.process.run(built.argv, { ...(repo ? { cwd: repo.root } : {}), timeoutMs: 30000 })
      r = { code: result.exitCode, out: result.stdout, err: result.stderr }
    } catch { r = { code: -1, out: '', err: '' } }
    const message = call === 'team-login' ? loginMessage(r) : loginStatus(r)
    return { code: r.code, out: r.code === 0 ? message : '', err: r.code === 0 ? '' : message, argv: built.argv }
  }
  const skills = await skillatorRoot($)
  if (!skills) return { code: 127, out: '', err: NO_SCRIPTS, argv: [] }
  // F66 / A150: node, sh and powershell all by absolute path, never a bare name the
  // child's cwd (the repo) could supply. node: found on PATH (absolute entries) - the mod
  // has no node of its own to reuse; powershell: System32's; sh: /bin/sh.
  let bin: string
  const exists = (p: string) => $.fs.exists(p)
  if (isNodeCall(call)) {
    const found = await findNode(await pathOf($), win, exists)
    if (!found) return { code: 127, out: '', err: NO_NODE, argv: [] }
    bin = found
  } else {
    const sh = await shellFor(win, win, { path: await pathOf($), systemRoot: await systemRootOf($) }, exists)
    if (!sh) return { code: 127, out: '', err: NO_SH, argv: [] }
    bin = sh
  }
  const argv = argvFor(call, win, skills, args, bin)
  const timeoutMs = callTimeoutMs(call, args)
  const init: ProcessRunInit = { ...(repo ? { cwd: repo.root } : {}), timeoutMs, ...(stdin !== undefined ? { stdin } : {}) }
  try {
    const r = await $.process.run(argv, init)
    return { code: r.exitCode, out: r.stdout, err: r.stderr, argv }
  } catch (e) {
    return { code: -1, out: '', err: e instanceof Error ? e.message : String(e), argv }
  }
}

// Usage: this session's own host reading first. Only when the host has none, the
// watch-cortana flag files named by THIS session's id (`<id>`, `<id>.weekly` in
// $CLAUDE_USAGE_WATCH_DIR, else $CLAUDE_CONFIG_DIR/handoff-watch, else
// ~/.claude/handoff-watch - the order usage-watch writes them), dated by their mtime.
export async function readUsage($: HostApi, now: number): Promise<Usage> {
  const u = await $.session.usage()
  const cost = u.cost?.usd ?? null
  if (u.rateLimits.length) return usageFrom(u.rateLimits, cost, now)
  const dirEnv = await $.env.get('CLAUDE_USAGE_WATCH_DIR')
  const cfgEnv = await $.env.get('CLAUDE_CONFIG_DIR')
  const home = (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
  const dir = dirEnv ? norm(dirEnv) : cfgEnv ? norm(cfgEnv) + '/handoff-watch' : home ? norm(home) + '/.claude/handoff-watch' : null
  const id = await $.session.id()
  if (!dir || !id) return usageFromFlags(null, null, cost)
  let entries: FsEntry[] = []
  try { entries = await $.fs.list(dir) } catch { return usageFromFlags(null, null, cost) }
  const flag = async (name: string): Promise<Flag | null> => {
    const e = entries.find(x => x.name === name && x.kind === 'file')
    if (!e) return null
    try { return { text: await $.fs.read(dir + '/' + name), mtimeMs: e.mtimeMs } } catch { return null }
  }
  return usageFromFlags(await flag(id), await flag(id + '.weekly'), cost)
}
