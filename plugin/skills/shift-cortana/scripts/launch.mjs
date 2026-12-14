// F279 shift-cortana: launch a Claude Code or Codex session under one of the owner's own
// profiles, in a new visible terminal window (DESIGN 7). Env, cwd and the session command
// ride in a per-job wrapper because a wt.exe tab inherits the Terminal process's env, not
// ours. Only validated values are written into it; a shell-special character is refused,
// never escaped. No pid is ever kept or returned: presence on peers is the launch proof and
// a no-show is reported, never killed.
import { spawn as nodeSpawn } from 'node:child_process'
import { randomUUID, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync, chmodSync, openSync, closeSync } from 'node:fs'
import { basename, dirname, join, delimiter, resolve, relative, isAbsolute } from 'node:path'
import { CODE_RE, sessionCode } from '../../peers-uhura/scripts/peers.mjs'

const LAUNCHABLE = ['claude', 'codex']
// cmd.exe and sh specials, plus `;` (wt.exe splits its command line on it) and control chars
const UNSAFE = /["%^&|<>!$`;\p{Cc}]/u
const UNSAFE_POSIX = /['\\]/                    // values sit in '...' in the sh wrapper
const RUN_RE = /^RUN-\d{4,}$/
const HEADLESS_TAIL = ' - launched headless; watch it with shift status / peers who'
// another profile's credentials must never ride into the launched session: it authenticates as itself
const CRED_KEYS = ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY']
// nor the caller's profile selectors: B reads its own quota cache and flags and reports its own
// profile_dir (from CLAUDE_CONFIG_DIR / CODEX_HOME, which are set below)
const PROFILE_KEYS = ['SKILLATOR_PROFILE_DIR', 'CLAUDE_USAGE_WATCH_DIR', 'SKILLATOR_CLI']
const UNC = /^(\\\\|\/\/)/
const absPath = p => typeof p === 'string' && (/^[A-Za-z]:[\\/]/.test(p) || /^\/(?!\/)/.test(p))
const LINUX_TERMS = [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['konsole', '-e'], ['xterm', '-e']]

// exclude: dirs whose PATH entries are skipped (the repo, the cwd); relative entries are always skipped
export function defaultWhich(name, env = process.env, platform = process.platform, exclude = []) {
  const exts = platform === 'win32' && !/\.[a-z]+$/i.test(name) ? ['.exe', '.cmd', '.bat', ''] : ['']
  const ex = exclude.filter(Boolean).map(x => resolve(String(x)))
  const inside = d => ex.some(x => { const r = relative(x, d); return r === '' || (!r.startsWith('..') && !isAbsolute(r)) })
  for (const d of String(env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!d || !isAbsolute(d) || UNC.test(d) || inside(resolve(d))) continue
    for (const x of exts) { const f = join(d, name + x); if (existsSync(f)) return f.replace(/\\/g, '/') }
  }
  return null
}

const safe = (platform, ...vals) => {
  for (const v of vals) if (typeof v === 'string' && UNC.test(v)) throw new Error('launch-failed: unc path')
  for (const v of vals) if (typeof v !== 'string' || UNSAFE.test(v) || (platform !== 'win32' && UNSAFE_POSIX.test(v))) throw new Error('launch-failed: unsafe path')
}

function fakeLauncher(env) {
  const f = env.SKILLATOR_SHIFT_LAUNCHER
  return typeof f === 'string' && f && (env.NODE_ENV === 'test' || env.SKILLATOR_SHIFT_TEST === '1') ? f : null
}

// opener for a visible window, or {reason} when this box has none
// cmd.exe by absolute path, never a PATH or cwd lookup
const cmdExe = env => String(env.SystemRoot ?? env.SYSTEMROOT ?? process.env.SystemRoot ?? 'C:\\Windows').replace(/\\/g, '/').replace(/\/$/, '') + '/System32/cmd.exe'

function openerFor(platform, env, which, code, repo, wrapper) {
  if (platform === 'win32') {
    const wt = which('wt.exe'), cmd = cmdExe(env)
    if (wt) return { cmd: wt, args: ['-w', 'new', 'new-tab', '--title', `shift @${code}`, '-d', repo, cmd, '/k', wrapper], via: 'wt' }
    return { cmd, args: ['/c', 'start', `shift @${code}`, cmd, '/k', wrapper], via: 'start' }
  }
  if (platform === 'darwin') {
    const osa = which('osascript')
    if (!osa) return { reason: 'no osascript' }
    return { cmd: osa, args: ['-e', `tell application "Terminal" to do script "sh '${wrapper}'"`], via: 'terminal-app' }
  }
  if (platform === 'linux') {
    if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return { reason: 'no display' }
    const pre = typeof env.SKILLATOR_SHIFT_TERMINAL === 'string' ? env.SKILLATOR_SHIFT_TERMINAL.trim().split(/\s+/).filter(Boolean) : []
    if (pre.length) return { cmd: pre[0], args: [...pre.slice(1), 'sh', wrapper], via: basename(pre[0]) }
    for (const [n, flag] of LINUX_TERMS) { const w = which(n); if (w) return { cmd: w, args: [flag, 'sh', wrapper], via: n } }
    return { reason: 'no terminal found' }
  }
  return { reason: `unsupported platform ${platform}` }
}

function wrapperText(platform, { set, unset, repo, argv }) {
  const [exe, ...rest] = argv
  const cmdline = [platform === 'win32' ? `"${exe}"` : `'${exe}'`, ...rest.slice(0, -1), `"${rest[rest.length - 1]}"`].join(' ')
  if (platform === 'win32') {
    return ['@echo off', ...Object.entries(set).map(([k, v]) => `set "${k}=${v}"`), ...unset.map(k => `set ${k}=`),
      `cd /d "${repo}"`, cmdline, ''].join('\r\n')
  }
  return ['#!/bin/sh', ...Object.entries(set).map(([k, v]) => `export ${k}='${v}'`), ...unset.map(k => `unset ${k}`),
    `cd '${repo}' || exit 1`, `exec ${cmdline}`, ''].join('\n')
}

export function launchSpec(profile, { repo, prompt, env = {}, uuid = null, rand = null, platform = process.platform, which = null, bin = null, wrapperPath } = {}) {
  const cli = profile?.cli
  if (!LAUNCHABLE.includes(cli)) throw new Error(`launch unsupported (v1): ${cli}`)
  safe(platform, profile.dir, repo)
  // the terminal opener and the session binary: absolute paths from PATH, never from the repo or the cwd
  const w = which ?? (n => defaultWhich(n, env, platform, [repo, process.cwd()]))
  const b = bin ?? (n => defaultWhich(n, env, platform, [repo, process.cwd()]))
  let code, sid, identityEnv, set, unset, exe
  if (cli === 'claude') {
    sid = uuid ?? randomUUID()
    code = 'cc-' + sessionCode(sid)
    identityEnv = { CLAUDE_CODE_SESSION_ID: sid }
    set = { CLAUDE_CONFIG_DIR: profile.dir }
    unset = ['CLAUDE_CODE_SESSION_ID', 'SKILLATOR_SESSION', 'CLAUDECODE', 'CODEX_HOME', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', ...CRED_KEYS, ...PROFILE_KEYS]
    exe = 'claude'
  } else {
    const r = rand ?? Array.from({ length: 4 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[randomInt(36)]).join('')
    code = 'cx-' + r
    if (!CODE_RE.test(code)) throw new Error('launch-failed: bad code')
    sid = code
    identityEnv = { SKILLATOR_SESSION: '@' + code }
    set = { CODEX_HOME: profile.dir, SKILLATOR_SESSION: '@' + code }
    unset = ['CLAUDE_CODE_SESSION_ID', 'CLAUDECODE', 'CODEX_THREAD_ID', 'CODEX_SESSION_ID', ...CRED_KEYS, ...PROFILE_KEYS]
    // the profile's own launcher (codex-<profile>) when on PATH, as wake.mjs picks it
    const own = basename(String(profile.dir)).replace(/^\./, '')
    exe = (/^codex-[a-z0-9_-]+$/.test(own) && b(own)) || 'codex'
  }
  const resolved = /^(claude|codex)$/.test(exe) ? b(exe) : exe
  if (!absPath(resolved)) throw new Error(UNC.test(String(resolved ?? '')) ? 'launch-failed: unc path' : `launch-failed: no ${cli} binary on PATH`)
  exe = resolved.replace(/\\/g, '/')
  safe(platform, profile.dir, repo, wrapperPath, prompt, code, sid, exe)
  const fake = fakeLauncher(env)
  const op = fake ? { cmd: process.execPath, args: [fake, cli, code, sid], via: 'fake' } : openerFor(platform, env, w, code, repo, wrapperPath)
  const how = op.cmd ? 'window' : 'headless'
  const argv = cli === 'claude'
    ? [exe, ...(how === 'headless' ? ['-p'] : []), '--session-id', sid, prompt]
    : [exe, ...(how === 'headless' ? ['exec'] : []), prompt]
  const headlessArgv = cli === 'claude' ? [exe, '-p', '--session-id', sid, prompt] : [exe, 'exec', prompt]
  const e = { ...env }
  for (const k of unset) delete e[k]
  Object.assign(e, set)
  delete e.SKILLATOR_SHIFT_LAUNCHER
  return {
    cli, argv, env: e, code, sid, identityEnv, repo, platform, headlessArgv,
    wrapper: { path: wrapperPath, text: wrapperText(platform, { set, unset, repo, argv }) },
    opener: op.cmd ? { cmd: op.cmd, args: op.args } : null, via: op.cmd ? op.via : 'headless',
    how, note: how === 'headless' ? `no terminal window available (${op.reason})${HEADLESS_TAIL}` : null,
  }
}

const childLogOf = spec => String(spec.wrapper.path).replace(/\.launch\.(cmd|sh)$/, '') + '.child.log'

function spawnHeadless(spec, argv, spawn, childLog) {
  const fd = openSync(childLog ?? childLogOf(spec), 'a')
  try {
    const c = spawn(argv[0], argv.slice(1), { cwd: spec.repo, env: spec.env, detached: true, windowsHide: true, stdio: ['ignore', fd, fd] })
    return new Promise((ok, no) => {
      c.once('spawn', () => { c.unref?.(); ok() })
      c.once('error', err => no(new Error(`launch-failed: headless ${err.message}`)))
    })
  } finally { closeSync(fd) }
}

// writes the wrapper, opens the window (or the headless degrade); resolves {how, via, note}
// and never a pid
export async function launch(spec, { spawn = nodeSpawn, childLog = null } = {}) {
  mkdirSync(dirname(spec.wrapper.path), { recursive: true })
  writeFileSync(spec.wrapper.path, spec.wrapper.text)
  if (spec.platform !== 'win32') try { chmodSync(spec.wrapper.path, 0o700) } catch { /* best effort */ }
  if (spec.how === 'headless') {
    await spawnHeadless(spec, spec.argv, spawn, childLog)
    return { how: 'headless', via: 'headless', note: spec.note }
  }
  const via = spec.via
  if (via === 'fake') {
    const c = spawn(spec.opener.cmd, spec.opener.args, { cwd: spec.repo, env: spec.env, detached: true, stdio: 'ignore', windowsHide: true })
    await new Promise((ok, no) => {
      c.once('spawn', () => { c.unref?.(); ok() })
      c.once('error', err => no(new Error(`launch-failed: fake ${err.message}`)))
    })
    return { how: 'window', via, note: null }
  }
  const exit = await new Promise((ok, no) => {
    const c = spawn(spec.opener.cmd, spec.opener.args, { cwd: spec.repo, env: spec.env, detached: true, stdio: 'ignore' })
    c.once('error', err => no(new Error(`launch-failed: ${via} ${err.message}`)))
    c.once('exit', n => ok(n))
    c.unref?.()
  })
  if (exit === 0) return { how: 'window', via, note: null }
  if (spec.platform === 'darwin') {   // no GUI login (e.g. over SSH): degrade, say so
    const note = `no terminal window available (osascript exit ${exit})${HEADLESS_TAIL}`
    await spawnHeadless({ ...spec, note }, spec.headlessArgv, spawn, childLog)
    return { how: 'headless', via: 'headless', note }
  }
  throw new Error(`launch-failed: ${via} exit ${exit}`)
}

// the machine watchdog hold, exactly as wake.mjs reads it
export function held(repo, env = process.env) {
  const d = join(repo, env.RELAY_DIR || '.skillator')
  return existsSync(join(d, 'watchdog.hold')) && !existsSync(join(d, 'watchdog.off'))
}

export function resumeLine(profile, spec) {
  return profile.cli === 'claude' ? `CLAUDE_CONFIG_DIR=${profile.dir} claude --resume ${spec.sid}` : `CODEX_HOME=${profile.dir} codex resume --last`
}

// the fixed launch prompt; the guard sentence makes a late (no-show-then-appears) window stop
export function PROMPT({ from, run = null, handoff, peers }) {
  if (typeof from !== 'string' || !CODE_RE.test(from)) throw new Error('PROMPT: bad from')
  if (run !== null && run !== undefined && !(typeof run === 'string' && RUN_RE.test(run))) throw new Error('PROMPT: bad run')
  for (const [k, v] of [['handoff', handoff], ['peers', peers]])
    if (typeof v !== 'string' || !v || UNSAFE.test(v) || /'/.test(v)) throw new Error(`PROMPT: bad ${k}`)
  return `Shift handover from @${from} (skillator:shift-cortana). First run: node ${peers} beat. Then run node ${peers} inbox. ` +
    `For each handoff of a ticket that is on the queue of your owner, reply: node ${peers} send @${from} reply --re MESSAGE-ID --ticket TICKET-ID --text accepted. ` +
    `If no ticket in TICKETS.md is [working: @YOUR-CODE]${run ? ` and relay-morpheus ${run} chain status does not name you as driver` : ''}, ` +
    `say: shift: nothing was handed to me - and stop - do no other work. ` +
    `Otherwise ${run ? `resume ${run} from its Relay Morpheus run record` : `execute the handoff ${handoff} with skillator:resume-cortana`}. ` +
    'Run the usage-watch check before each non-trivial step.'
}
