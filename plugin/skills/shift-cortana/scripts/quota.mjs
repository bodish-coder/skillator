// F279 shift-cortana: read one profile's quota the way the ops board does (watch-cortana's
// `usage-watch level` under that profile's env) and rank targets by headroom (DESIGN 3).
// A profile whose quota cannot be read is never eligible - it is never launched on a guess.
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { profileKey } from './sequence.mjs'

const WATCH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'watch-cortana', 'hooks')
const TIMEOUT_MS = 20000

// ponytail: copy of mods/ops-board/ops/status.ts readerEnv - keep in step.
export function readerEnv(p, base = process.env) {
  const e = { ...base }
  delete e.CLAUDE_USAGE_WATCH_DIR
  delete e.CLAUDE_CODE_SESSION_ID
  delete e.CODEX_THREAD_ID
  delete e.CODEX_SESSION_ID
  delete e.SKILLATOR_QUOTA_REFRESH_WAIT
  delete e.SKILLATOR_NO_REFRESH
  e.SKILLATOR_CLI = p.cli
  e.SKILLATOR_PROFILE_DIR = p.dir
  const none = `${p.dir}/.ops-status-none`
  if (p.cli === 'claude') { e.CLAUDE_CONFIG_DIR = p.dir; e.CODEX_HOME = none }
  else if (p.cli === 'codex') { e.CODEX_HOME = p.dir; e.CLAUDE_USAGE_WATCH_DIR = none }
  else if (p.cli === 'agy') { e.AGY_CONFIG_DIR = p.dir; e.CLAUDE_USAGE_WATCH_DIR = none; e.CODEX_HOME = none }
  else if (p.cli === 'muse') { e.MUSE_CONFIG_DIR = p.dir; e.CLAUDE_USAGE_WATCH_DIR = none; e.CODEX_HOME = none }
  else { e.CODEX_HOME = none; e.CLAUDE_USAGE_WATCH_DIR = none }
  return e
}

const num = v => (v && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null)

export function parseLevel(stdout) {
  const kv = {}
  for (const t of String(stdout).trim().split(/\s+/)) { const i = t.indexOf('='); if (i > 0) kv[t.slice(0, i)] = t.slice(i + 1) }
  return { src: kv.src || null, five: num(kv['5h']), seven: num(kv['7d']), note: kv.note || null }
}

function defaultRun(cmd, args, env, ms) {
  return new Promise(resolve => {
    let out = '', err = '', done = false
    const c = spawn(cmd, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const finish = r => { if (!done) { done = true; clearTimeout(t); resolve(r) } }
    const t = setTimeout(() => { c.kill(); finish({ out, err: err || 'timeout', code: 124 }) }, ms)
    c.stdout.on('data', d => { out += d }); c.stderr.on('data', d => { err += d })
    c.on('error', e => finish({ out, err: e.message, code: 127 }))
    c.on('close', code => finish({ out, err, code }))
  })
}

function levelCommand() {
  if (process.platform === 'win32') {
    const ps = `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    return [ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(WATCH, 'usage-watch.ps1'), '-Mode', 'level']]
  }
  return ['sh', [join(WATCH, 'usage-watch.sh'), 'level']]
}

// -> {five, seven, src, note, known}. Unknown: a failed/timed-out read, no src, src=none, or no window.
export async function readProfile(p, { run = defaultRun, base = process.env } = {}) {
  const [cmd, args] = levelCommand()
  let r
  try { r = await run(cmd, args, readerEnv(p, base), TIMEOUT_MS) } catch (e) { r = { out: '', err: String(e?.message || e), code: 1 } }
  const q = parseLevel(r?.out ?? '')
  const known = !!q.src && q.src !== 'none' && (q.five !== null || q.seven !== null)
  if (!known && !q.note) q.note = String(r?.err || `exit ${r?.code}`).trim().split(/\r?\n/)[0] || 'no reading'
  return { ...q, known }
}

export function maxPct(env = process.env) {
  const v = env.SKILLATOR_SHIFT_MAX_PCT
  return v && /^\d+$/.test(v) && +v >= 1 && +v <= 99 ? +v : 85
}

// A missing 5h with a known 7d counts as 0 (some Codex accounts report one window).
// A missing 7d is not read as 0: the window shift guards is the 7-day one.
const worst = q => (q?.known && q.seven !== null ? Math.max(q.five ?? 0, q.seven) : null)

export function headroom(q, max) {
  const w = worst(q)
  return w === null ? null : max - w
}

export const eligible = (q, max) => (headroom(q, max) ?? -1) >= 0

// Live peers with a resolved profile and headroom >= 0, most headroom first, ties by code.
export function rankPeers(peers, quotaByDir, max) {
  const byKey = new Map(Object.entries(quotaByDir).map(([d, q]) => [profileKey(d), q]))
  return peers
    .map(p => ({ p, h: p.profile_dir ? headroom(byKey.get(profileKey(p.profile_dir)), max) : null }))
    .filter(x => x.h !== null && x.h >= 0)
    .sort((a, b) => b.h - a.h || (a.p.code < b.p.code ? -1 : a.p.code > b.p.code ? 1 : 0))
    .map(x => x.p)
}
