// F94: `ops --status` - one row per CLI profile: name, 5-hour and 7-day % used, or why it
// cannot be read. It starts watch-cortana's `level` reader, at most 15 s each (B32: a read takes 3-7 s),
// one after another. Plain, it is read-only: SKILLATOR_NO_REFRESH=1 keeps usage-watch from
// starting a refresh or writing into any profile; only --refresh reads live. No
// credential file is ever opened (its existence is the login check). Sources and rulings:
// docs/plans/PLAN-ops-status.md.
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { argvFor, NO_SCRIPTS, NO_SH, norm, shellFor } from '../hooks/lib/calls'
import { findSkillsDir, spawnArgv, windowsScripts } from './nodehost'

type Env = Record<string, string | undefined>
export type Profile = { name: string; cli: string; dir: string }
export type Row = [name: string, five: string, seven: string, note: string]
export type Reader = (env: Env, ms: number) => Promise<{ code: number; out: string; err: string }>

const MS = 15_000
// cli, its default dir under home (row name = the cli), the prefix of its named profiles.
const KINDS: [cli: string, def: string, prefix: string][] = [
  ['claude', '.claude', '.claude-'], ['codex', '.codex', '.codex-'],
  ['cursor', '.cursor', '.cursor-'], ['agy', '.gemini/antigravity-cli', '.agy-'],
  ['muse', '.muse', '.muse-'], ['grok', '.grok', '.grok-'],
]
const key = (d: string) => (process.platform === 'win32' ? norm(d).toLowerCase() : norm(d))

// The profiles under home, then ~/.skillator/profiles: `<name> <cli> <dir>` per line renames
// a dir already found, adds a new one, and name `-` hides it.
export function discover(home: string): Profile[] {
  let names: string[] = []
  try { names = readdirSync(home, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() } catch { /* no home */ }
  const out: Profile[] = []
  for (const [cli, def, prefix] of KINDS) {
    if (existsSync(`${home}/${def}`)) out.push({ name: cli, cli, dir: `${home}/${def}` })
    for (const n of names) if (n.startsWith(prefix)) out.push({ name: n.slice(1), cli, dir: `${home}/${n}` })
  }
  let text = ''
  try { text = readFileSync(`${home}/.skillator/profiles`, 'utf8') } catch { return out }
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)\s+(.+)$/.exec(line.trim())
    if (!m || m[1]!.startsWith('#')) continue
    const dir = norm(m[3]!.replace(/^~(?=$|[\\/])/, home))
    const i = out.findIndex(p => key(p.dir) === key(dir))
    if (m[1] === '-') { if (i >= 0) out.splice(i, 1) }
    else if (i >= 0) out[i] = { name: m[1]!, cli: m[2]!, dir: out[i]!.dir }
    else out.push({ name: m[1]!, cli: m[2]!, dir })
  }
  return out
}

// F172: the one profile this process speaks for - the env-named one
// (SKILLATOR_PROFILE_DIR / a CLI's config dir, else SKILLATOR_CLI), resolved
// through the same discovery `ops --status` lists; null when env names none.
export function ownProfile(env: Env): Profile | null {
  const home = norm(env.HOME || env.USERPROFILE || homedir())
  const profiles = discover(home)
  const dirs: Record<string, string | undefined> = {
    claude: env.CLAUDE_CONFIG_DIR,
    'claude-code': env.CLAUDE_CONFIG_DIR,
    codex: env.CODEX_HOME,
    muse: env.MUSE_CONFIG_DIR,
    agy: env.AGY_CONFIG_DIR || env.ANTIGRAVITY_APP_DATA_DIR,
  }
  const dir = env.SKILLATOR_PROFILE_DIR || (env.SKILLATOR_CLI
    ? (Object.hasOwn(dirs, env.SKILLATOR_CLI) ? dirs[env.SKILLATOR_CLI] : undefined)
    : dirs.claude || dirs.codex || dirs.muse || dirs.agy)
  if (dir) {
    const found = profiles.find(p => key(p.dir) === key(dir))
    if (found) return found
    const base = norm(dir).split('/').filter(Boolean).pop() ?? ''
    for (const [cli, def, prefix] of KINDS) {
      if (base === def.split('/').pop()) return { name: cli, cli, dir: norm(dir) }
      if (base.startsWith(prefix)) return { name: base.slice(1), cli, dir: norm(dir) }
    }
    // B32: an agy dir by any name is agy, as usage-watch reads it.
    const cli = env.SKILLATOR_CLI || (dir === env.AGY_CONFIG_DIR || dir === env.ANTIGRAVITY_APP_DATA_DIR ? 'agy' : '')
    return { name: env.SKILLATOR_CLI || base.replace(/^\./, '') || 'none', cli, dir: norm(dir) }
  }
  if (env.SKILLATOR_CLI) return profiles.find(p => p.cli === env.SKILLATOR_CLI) ?? { name: env.SKILLATOR_CLI, cli: env.SKILLATOR_CLI, dir: '' }
  return null
}

// The reader's env for one profile: its own home set, the other CLI's pointed at a path that
// does not exist, and the in-session overrides dropped.
function readerEnv(p: Profile, base: Env): Env {
  const e: Env = { ...base }
  delete e.CLAUDE_USAGE_WATCH_DIR
  delete e.CLAUDE_CODE_SESSION_ID
  delete e.CODEX_THREAD_ID
  delete e.CODEX_SESSION_ID
  delete e.SKILLATOR_QUOTA_REFRESH_WAIT
  delete e.SKILLATOR_NO_REFRESH   // an inherited one would silently disable --refresh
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

const pct = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? `${Math.round(Number(v))}%` : '-')

export type CursorRun = {
  timestamp?: string | number
  usage?: {
    inputTokens?: number
    outputTokens?: number
    cacheReadTokens?: number
    cacheWriteTokens?: number
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    cost?: number
    cost_usd?: number
  }
  tokens?: number
  cost?: number
  cost_usd?: number
  [key: string]: any
}

export type CursorLedger = {
  budget?: number
  budget_tokens?: number
  budget_cost?: number
  billing_day?: number
  runs?: CursorRun[]
}

export function findCursorLedgerPath(dir: string, base?: Env): string | null {
  const home = norm(base?.HOME || base?.USERPROFILE || homedir())
  const cands = [
    base?.CURSOR_LEDGER_PATH,
    base?.SKILLATOR_PROFILE_DIR ? `${norm(base.SKILLATOR_PROFILE_DIR)}/cursor-ledger.json` : undefined,
    `${norm(dir)}/cursor-ledger.json`,
    base?.SKILLATOR_CONFIG_DIR ? `${norm(base.SKILLATOR_CONFIG_DIR)}/cursor-ledger.json` : undefined,
    `${home}/.skillator/cursor-ledger.json`,
    `${home}/.cursor/cursor-ledger.json`,
    '.skillator/cursor-ledger.json',
  ].filter((p): p is string => Boolean(p))

  for (const c of cands) {
    if (existsSync(c)) return c
  }
  return null
}

export function loadCursorLedger(dir: string, base?: Env): CursorLedger | null {
  const p = findCursorLedgerPath(dir, base)
  if (!p) return null
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as CursorLedger
  } catch {
    return null
  }
}

export function getBillingCycleStart(billingDay: number, now: Date): Date {
  const bDay = Math.max(1, Math.min(31, Math.floor(billingDay)))
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth()
  const day = now.getUTCDate()

  let cycleYear = year
  let cycleMonth = month

  if (day < bDay) {
    cycleMonth -= 1
    if (cycleMonth < 0) {
      cycleMonth = 11
      cycleYear -= 1
    }
  }

  const maxDays = new Date(Date.UTC(cycleYear, cycleMonth + 1, 0)).getUTCDate()
  const clampedDay = Math.min(bDay, maxDays)
  return new Date(Date.UTC(cycleYear, cycleMonth, clampedDay, 0, 0, 0, 0))
}

export function calculateCursorUsage(ledger: CursorLedger, now: Date = new Date()): { totalUsage: number; budget: number; pct: number } | null {
  const budget = ledger.budget_tokens ?? ledger.budget_cost ?? ledger.budget
  if (budget == null || budget <= 0) return null

  const billingDay = ledger.billing_day ?? 1
  const cycleStart = getBillingCycleStart(billingDay, now)
  const isCostBudget = Boolean(ledger.budget_cost)

  let total = 0
  for (const r of ledger.runs ?? []) {
    if (r.timestamp) {
      const t = new Date(r.timestamp)
      if (!isNaN(t.getTime()) && t < cycleStart) continue
    }

    if (isCostBudget) {
      const c = r.cost ?? r.cost_usd ?? r.usage?.cost ?? r.usage?.cost_usd ?? 0
      total += Number(c) || 0
    } else {
      const tok = r.tokens ?? r.usage?.total_tokens ?? (
        (r.usage?.inputTokens ?? r.usage?.prompt_tokens ?? 0) +
        (r.usage?.outputTokens ?? r.usage?.completion_tokens ?? 0) +
        (r.usage?.cacheReadTokens ?? 0) +
        (r.usage?.cacheWriteTokens ?? 0)
      )
      total += Number(tok) || 0
    }
  }

  const pct = Math.round((total / budget) * 100)
  return { totalUsage: total, budget, pct }
}

export function recordCursorRun(targetPathOrDir: string, runOrOutput: any): CursorLedger {
  let targetPath = targetPathOrDir
  if (existsSync(targetPathOrDir) && !targetPathOrDir.endsWith('.json')) {
    targetPath = `${targetPathOrDir}/cursor-ledger.json`
  } else if (!targetPathOrDir.endsWith('.json')) {
    targetPath = `${targetPathOrDir}/cursor-ledger.json`
  }

  let ledger: CursorLedger = { budget: 0, billing_day: 1, runs: [] }
  if (existsSync(targetPath)) {
    try {
      ledger = JSON.parse(readFileSync(targetPath, 'utf8'))
      if (!Array.isArray(ledger.runs)) ledger.runs = []
    } catch {
      ledger = { budget: 0, billing_day: 1, runs: [] }
    }
  }

  let entry: CursorRun
  if (typeof runOrOutput === 'string') {
    const lines = runOrOutput.trim().split(/\r?\n/)
    let foundUsage: any = null
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line.trim())
        if (parsed.type === 'result' && parsed.usage) {
          foundUsage = parsed.usage
        } else if (parsed.usage) {
          foundUsage = parsed.usage
        }
      } catch {
        // Not JSON
      }
    }
    entry = {
      timestamp: new Date().toISOString(),
      usage: foundUsage || {},
    }
  } else if (typeof runOrOutput === 'object' && runOrOutput !== null) {
    if (runOrOutput.type === 'result' && runOrOutput.usage) {
      entry = {
        timestamp: runOrOutput.timestamp || new Date().toISOString(),
        usage: runOrOutput.usage,
      }
    } else {
      entry = {
        timestamp: runOrOutput.timestamp || new Date().toISOString(),
        ...runOrOutput,
      }
    }
  } else {
    entry = { timestamp: new Date().toISOString() }
  }

  ledger.runs!.push(entry)
  const parent = targetPath.replace(/[\\/][^\\/]+$/, '')
  if (parent && !existsSync(parent)) {
    mkdirSync(parent, { recursive: true })
  }
  writeFileSync(targetPath, JSON.stringify(ledger, null, 2))
  return ledger
}

// darwin: Claude keeps its login in the Keychain there, so a missing file proves nothing.
export async function row(p: Profile, read: Reader, base: Env, darwin: boolean, plain = false): Promise<Row> {
  const r = (note: string, five = '-', seven = '-'): Row => [p.name, five, seven, note]
  if (p.cli === 'cursor') {
    const ledger = loadCursorLedger(p.dir, base)
    if (ledger) {
      const now = base.SKILLATOR_NOW ? new Date(base.SKILLATOR_NOW) : new Date()
      const usage = calculateCursorUsage(ledger, now)
      if (usage != null) {
        return r(`cursor est ${usage.pct}% of budget (skillator runs only); check cursor.com/settings`)
      }
    }
    return r('no quota source: cursor-agent has no usage command')
  }
  // F239: grok's plan usage is `grok usage --json`, which reads it only on grok's daemon
  // route (its background service); on the shell route it exits 1 without reading the
  // account. Per-session token totals are no quota, so no reader is started.
  if (p.cli === 'grok') {
    return r(loggedIn(p, darwin) ? 'no quota source: grok usage reads the plan only on its daemon route; /usage in grok' : 'not logged in')
  }
  if (p.cli !== 'claude' && p.cli !== 'codex' && p.cli !== 'agy' && p.cli !== 'muse') return r(`profiles file: unknown cli ${p.cli}`)
  const res = await read(plain ? { ...readerEnv(p, base), SKILLATOR_NO_REFRESH: '1' } : readerEnv(p, base), MS)
  if (res.err.startsWith('timed out')) return r(res.err.trim())
  const kv = new Map(res.out.trim().split(/\s+/).map(w => [w.slice(0, w.indexOf('=')), w.slice(w.indexOf('=') + 1)] as const))
  if (!kv.has('src')) return r(`unreadable: ${(res.err || res.out).trim().split(/\r?\n/)[0] || `exit ${res.code}`}`)
  const five = pct(kv.get('5h')), seven = pct(kv.get('7d'))
  if (kv.get('src') !== 'none' && (five !== '-' || seven !== '-')) return r('', five, seven)
  const note = kv.get('note')
  // A completed foreground attempt can still emit this tag. profileRows checks the lock.
  if (note && note !== 'refresh_pending' && note !== 'no_cached_quota') return r(note.replace(/_/g, ' '))
  if (!loggedIn(p, darwin)) return r('not logged in')
  if (note === 'no_cached_quota') return r('no cached quota - p on Health or ops --status --refresh reads it')
  return r('no quota source: no reading in the last 3 h')
}

function loggedIn(p: Profile, darwin: boolean): boolean {
  if (p.cli === 'agy') return agyLoggedIn(p.dir)
  // F239: a named grok launcher's profile is its own home, GROK_HOME the nested .grok.
  if (p.cli === 'grok') return existsSync(`${p.dir}/auth.json`) || existsSync(`${p.dir}/.grok/auth.json`)
  const cred = p.cli === 'claude' ? '.credentials.json' : 'auth.json'
  return (darwin && p.cli === 'claude') || existsSync(`${p.dir}/${cred}`)
}

// B51: a named agy launcher's profile is its own home, its token in the nested
// .gemini/antigravity-cli. A .gemini/antigravity-cli dir (the default) may hold its login in
// the OS keyring, which no file shows - usage-watch's read says when it does not.
function agyLoggedIn(dir: string): boolean {
  return existsSync(`${dir}/antigravity-oauth-token`) || existsSync(`${dir}/oauth_credentials.json`) ||
    existsSync(`${dir}/.gemini/antigravity-cli/antigravity-oauth-token`) || /\/\.gemini\/antigravity-cli\/?$/.test(norm(dir))
}

const FRESH_MS = 3 * 3600 * 1000
// Matches the lock expiry in both watch-cortana readers and ops/reset.ts.
const REFRESH_LOCK_MS = 90_000
const PENDING = 'refresh pending'
const LAST_KNOWN = `last known, ${PENDING}`
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: unknown) => (isNum(v) ? `${Math.round(v)}%` : '-')
const quotaNum = (v: unknown) => isNum(v) && v >= 0 && v <= 100 ? num(v) : '-'
const hasQuota = (row: Row) => row[1] !== '-' || row[2] !== '-'
// A236: one stat and one read of the profile cache, shared by everything a row needs from it.
type Cache = { c: Record<string, any> | null; mtime: number | undefined }
const loadCache = (p: Profile): Cache => {
  const f = `${p.dir}/quota-cache.json`
  let mtime: number | undefined, c: Record<string, any> | null = null
  try { mtime = statSync(f).mtimeMs } catch { return { c, mtime } }
  try { c = JSON.parse(readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) } catch { /* corrupt */ }
  return { c, mtime }
}

function refreshPending(p: Profile): boolean {
  try { return Date.now() - statSync(`${p.dir}/quota-cache.json.refreshing`).mtimeMs < REFRESH_LOCK_MS }
  catch { return false }
}

const matchesSource = (p: Profile, c: Cache['c']) => c?.src === (p.cli === 'claude' ? 'claude-code' : p.cli)

function lastKnownRow(p: Profile, { c }: Cache): Row | undefined {
  if (!c || !matchesSource(p, c)) return
  for (const record of [c, c.last]) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue
    const five = quotaNum(Object.hasOwn(record, '5h') ? record['5h'] : record.five)
    const seven = quotaNum(Object.hasOwn(record, '7d') ? record['7d'] : record.weekly)
    const old: Row = [p.name, five, seven, LAST_KNOWN]
    if (hasQuota(old)) return old
  }
}

// F176: the per-model windows under a profile - the cache usage-watch's refresh wrote
// (claude get_usage, agy /usage groups), or for codex the newest fresh rollout's latest
// rate_limits per named bucket (limit_name set; the unnamed one is the profile row).
function modelRows(p: Profile, { c, mtime }: Cache, pending: boolean): Row[] {
  if (p.cli === 'codex') return codexModels(p.dir)
  const stale = mtime === undefined || Date.now() - mtime > FRESH_MS
  if (stale && (!pending || !matchesSource(p, c))) return []
  const models = c?.models
  if (!Array.isArray(models)) return []
  const rows = models.filter(m => typeof m?.name === 'string').map((m): Row =>
    [`  ${m.name}`, quotaNum(m['5h']), quotaNum(m['7d']), stale ? LAST_KNOWN : ''])
  return stale ? rows.filter(hasQuota) : rows
}

function codexModels(dir: string): Row[] {
  let newest: { path: string; mtime: number } | null = null
  const walk = (d: string, depth: number) => {
    let entries: Dirent[] = []
    try { entries = readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const f = `${d}/${e.name}`
      if (e.isDirectory() && depth < 6) walk(f, depth + 1)
      else if (e.isFile() && e.name.endsWith('.jsonl')) {
        let mtime = 0
        try { mtime = statSync(f).mtimeMs } catch { continue }   // rotated away mid-walk
        if (!newest || mtime > newest.mtime) newest = { path: f, mtime }
      }
    }
  }
  walk(`${dir}/sessions`, 0)
  const found = newest as { path: string; mtime: number } | null
  if (!found || Date.now() - found.mtime > FRESH_MS) return []
  const last = new Map<string, any>()
  for (const line of tail(found.path).split(/\r?\n/)) {
    if (!line.includes('"rate_limits"')) continue
    try {
      const rl = JSON.parse(line)?.payload?.rate_limits
      if (rl && typeof rl.limit_name === 'string') last.set(rl.limit_id ?? rl.limit_name, rl)
    } catch { /* a cut first line */ }
  }
  return [...last.values()].map(rl => {
    let five: unknown, seven: unknown
    for (const w of [rl.primary, rl.secondary]) {
      if (typeof w?.resets_at === 'number' && w.resets_at * 1000 < Date.now()) continue   // reset since that line
      if (w?.window_minutes === 10080) seven = w.used_percent
      else if (w) five = w.used_percent
    }
    return [`  ${rl.limit_name}`, num(five), num(seven), '']
  })
}

// The last 2 MB of a rollout: they grow to hundreds of MB.
function tail(path: string): string {
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size, n = Math.min(size, 2 * 1024 * 1024)
    const buf = Buffer.alloc(n)
    readSync(fd, buf, 0, n, size - n)
    return buf.toString('utf8')
  } finally { closeSync(fd) }
}

// Over usage-watch's capped CLI calls (20 s + 30 s) and under its 90 s lock.
const REFRESH_MS = 60_000
// The board runs `ops --status --refresh` under a 300 s cap; forced reads stop in time
// for every row to still be read plainly and printed.
const BUDGET_MS = 270_000
const FORCED = new Set(['claude', 'codex', 'agy', 'muse'])
const requirePolicy = createRequire(import.meta.url)
type QuotaPolicy = {
  WEEKLY_CAP: number
  quotaPolicy: (record: unknown, mtime: number) => { held: number | null; unknown: boolean }
}

function loadPolicy(skills: string | null): QuotaPolicy | null {
  if (!skills) return null
  try { return requirePolicy(`${skills}/watch-cortana/hooks/quota-policy.cjs`) } catch { return null }
}

// F176: a profile's row and its model rows. `refresh`: a supported logged-in profile
// is first read by usage-watch level with SKILLATOR_QUOTA_REFRESH_WAIT - it reads the CLI
// in the foreground only when the cache is blank or stale, under its lock and backoff (a
// plain read first would take that lock for a background read); never on a last 7d that is
// there but not a number (unknown), nor past `deadline`. B50 owner ruling 2026-12-03: a last
// 7d >= 90% under 7 days old (`held`) still gets this free read - only the paid turn stays
// blocked, by usage-watch's quota-policy gate. A turn that gave no limits (`turned_at`)
// holds only the paid turn - that gate keeps it 24 h - not this read.
// B50: the row itself is always read plain (SKILLATOR_NO_REFRESH=1). A background refresh
// started here would land after ops --status printed and exited - a standing 'refresh
// pending' that never showed its result.
export async function profileRows(p: Profile, read: Reader, base: Env, darwin: boolean, refresh: boolean, deadline = Infinity,
  policy = loadPolicy(findSkillsDir(import.meta.dirname, base, existsSync, file => JSON.parse(readFileSync(file, 'utf8')))),
): Promise<Row[]> {
  let held: number | null = null, late = false, unknown = false, cache: Cache | undefined
  if (refresh && FORCED.has(p.cli) && loggedIn(p, darwin)) {
    cache = loadCache(p)
    const decision = policy?.quotaPolicy(cache.c, (cache.mtime ?? NaN) / 1000)
    unknown = decision?.unknown ?? true
    held = decision?.held ?? null
    if (!unknown) {
      if (Date.now() + REFRESH_MS > deadline) late = true
      else await read({ ...readerEnv(p, base), SKILLATOR_QUOTA_REFRESH_WAIT: '1' }, REFRESH_MS)
    }
  }
  let main = await row(p, read, base, darwin, true)
  cache = loadCache(p)   // after row() and any forced read: via and models as they are now
  const pending = FORCED.has(p.cli) && refreshPending(p)
  if (pending) {
    if (hasQuota(main)) main[3] = cache.c?.via === 'turn' ? `via one turn, ${PENDING}` : PENDING
    else main = lastKnownRow(p, cache) ?? [main[0], '-', '-', PENDING]
  }
  else if (unknown && main[1] === '-' && main[2] === '-') main = [main[0], '-', '-', 'not refreshed: last 7d unknown']
  else if (late && main[1] === '-' && main[2] === '-') main = [main[0], '-', '-', 'not refreshed: out of time - press p again']
  // The free read ran and gave nothing (or limits with no windows, whose turn quota-policy
  // withheld: 'no plan rate limits'); a reason it stated (e.g. not logged in) stays.
  else if (policy && held !== null && !hasQuota(main) && /^(no quota source|no cached quota|no plan rate limits$|$)/.test(main[3])) main = [main[0], '-', '-', `no reading, and no paid turn at last 7d ${Math.round(held)}% >= ${policy.WEEKLY_CAP}%`]
  else if (!main[3] && (main[1] !== '-' || main[2] !== '-') && cache.c?.via === 'turn') main = [main[0], main[1], main[2], 'via one turn']
  return [main, ...modelRows(p, cache, pending)]
}

export function render(rows: Row[]): string {
  const all: Row[] = [['profile', '5h used', '7d used', ''], ...rows]
  const w = [0, 1, 2].map(i => Math.max(...all.map(x => x[i]!.length)))
  return all.map(x => x.map((c, i) => (i < 3 ? c.padEnd(w[i]! + 2) : c)).join('').trimEnd()).join('\n') + '\n'
}

export async function status(env: Env, appDir: string, refresh = false,
  progress?: (completed: number, total: number) => void,
): Promise<string> {
  const home = norm(env.HOME || env.USERPROFILE || homedir())
  const profiles = discover(home)
  if (!profiles.length) return `ops --status: no CLI profiles found under ${home}\n`
  progress?.(0, profiles.length)
  const skills = findSkillsDir(appDir, env, existsSync, p => JSON.parse(readFileSync(p, 'utf8')))
  const win = windowsScripts(env)
  const sh = await shellFor(win, process.platform === 'win32', { path: env.PATH ?? env.Path, systemRoot: env.SystemRoot ?? env.SYSTEMROOT }, async p => existsSync(p))
  const read: Reader = async (e, ms) => {
    if (!skills) return { code: 127, out: '', err: NO_SCRIPTS }
    if (!sh) return { code: 127, out: '', err: NO_SH }
    return spawnArgv(argvFor('usage-level', win, skills, [], sh), home, ms, undefined, e)
  }
  const rows: Row[] = [], deadline = Date.now() + BUDGET_MS
  const policy = loadPolicy(skills)
  let completed = 0
  for (const p of profiles) {
    rows.push(...await profileRows(p, read, env, process.platform === 'darwin', refresh, deadline, policy))
    progress?.(++completed, profiles.length)
  }
  return render(rows)
}
