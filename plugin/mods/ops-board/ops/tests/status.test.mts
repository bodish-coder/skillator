import { mock, test } from 'node:test'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { calculateCursorUsage, discover, getBillingCycleStart, ownProfile, profileRows, recordCursorRun, render, row, status } from '../status'
import type { Reader } from '../status'

// F94: `ops --status` - one row per CLI profile found under a fake HOME (never the owner's
// real ones), the usage reader stubbed. Every percentage here is made up.

const home = () => mkdtempSync(join(tmpdir(), 'ops-status-')).replace(/\\/g, '/')
const dir = (h: string, d: string, ...files: string[]) => {
  mkdirSync(join(h, d), { recursive: true })
  for (const f of files) writeFileSync(join(h, d, f), '')
  return `${h}/${d}`
}
const said = (out: string): Reader => async () => ({ code: 0, out, err: '' })
const NONE = said('src=none 5h=- 7d=- ctx=- max=-\n')

test('status reports each completed profile outside the returned table', async () => {
  const h = home()
  dir(h, '.cursor-one')
  dir(h, '.cursor-two')
  const progress: number[][] = []
  const table = await status({ HOME: h }, h, false, (complete, total) => progress.push([complete, total]))
  assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]])
  assert.match(table, /^profile +5h used +7d used\n/)
  assert.doesNotMatch(table, /profiles read/)
})

test('piped --status emits the quota table on stdout and keeps stderr quiet', () => {
  const h = home()
  dir(h, '.cursor-one')
  const opsDir = fileURLToPath(new URL('../', import.meta.url))
  const result = spawnSync(process.execPath, ['--import', './loader.mjs', 'app.ts', '--status'], {
    cwd: opsDir, env: { ...process.env, HOME: h }, encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^profile +5h used +7d used\ncursor-one /)
  assert.equal(result.stderr, '')
})

test('an active refresh displays last-known cache values including zero', async () => {
  const h = home()
  const d = dir(h, '.claude', '.credentials.json', 'quota-cache.json.refreshing')
  const cache = join(d, 'quota-cache.json')
  writeFileSync(cache, JSON.stringify({ src: 'claude-code', '5h': 0, weekly: 38,
    models: [{ name: 'Sonnet', '7d': 0 }, { name: 'Empty', '7d': null }] }))
  utimesSync(cache, 1, 1)
  const p = discover(h)[0]!
  const read = said('src=none 5h=- 7d=- note=refresh_pending\n')
  assert.deepEqual(await profileRows(p, read, {}, false, false), [
    ['claude', '0%', '38%', 'last known, refresh pending'],
    ['  Sonnet', '-', '0%', 'last known, refresh pending'],
  ])

  const current = said('src=claude-code 5h=18 7d=-\n')
  assert.deepEqual((await profileRows(p, current, {}, false, false))[0], ['claude', '18%', '-', 'refresh pending'])

  const lock = join(d, 'quota-cache.json.refreshing')
  const expired = (Date.now() / 1000) - 91
  utimesSync(lock, expired, expired)
  assert.deepEqual(await profileRows(p, read, {}, false, false), [
    ['claude', '-', '-', 'no quota source: no reading in the last 3 h'],
  ])
})

test('refresh fallback accepts carried windows but rejects invalid and mismatched cache values', async () => {
  const h = home()
  const d = dir(h, '.codex', 'auth.json', 'quota-cache.json.refreshing')
  const cache = join(d, 'quota-cache.json')
  const p = discover(h)[0]!
  writeFileSync(cache, JSON.stringify({ src: 'codex', last: { at: 1, '5h': -1, '7d': 0 } }))
  assert.deepEqual(await profileRows(p, NONE, {}, false, false), [['codex', '-', '0%', 'last known, refresh pending']])
  writeFileSync(cache, JSON.stringify({ src: 'claude-code', '5h': 0 }))
  assert.deepEqual(await profileRows(p, NONE, {}, false, false), [['codex', '-', '-', 'refresh pending']])
})

test('a profile with a reading shows its 5h and 7d % used; the reader sees only that profile', async () => {
  const h = home()
  const d = dir(h, '.claude-alpha', '.credentials.json')
  writeFileSync(join(h, '.claude.json'), '')                       // a file, not a profile
  const ps = discover(h)
  assert.deepEqual(ps, [{ name: 'claude-alpha', cli: 'claude', dir: d }])
  let env: Record<string, string | undefined> = {}
  const read: Reader = async e => { env = e; return { code: 0, out: 'src=claude-code 5h=12.0 7d=34.5 ctx=- max=34.5\n', err: '' } }
  const r = await row(ps[0]!, read, { CLAUDE_USAGE_WATCH_DIR: 'x', CLAUDE_CODE_SESSION_ID: 'y' }, false)
  assert.deepEqual(r, ['claude-alpha', '12%', '35%', ''])
  assert.equal(env.CLAUDE_CONFIG_DIR, d)
  assert.equal(env.CLAUDE_CODE_SESSION_ID, undefined)
  assert.equal(env.CLAUDE_USAGE_WATCH_DIR, undefined)
  assert.ok(env.CODEX_HOME?.startsWith(d + '/'), 'codex usage never leaks into a claude row')
})

test('a profile with no credential file and no reading says not logged in', async () => {
  const h = home()
  const d = dir(h, '.codex-beta')
  let env: Record<string, string | undefined> = {}
  const read: Reader = async e => { env = e; return NONE(e, 0) }
  assert.deepEqual(await row(discover(h)[0]!, read, {}, false), ['codex-beta', '-', '-', 'not logged in'])
  assert.equal(env.CODEX_HOME, d)
  assert.ok(env.CLAUDE_USAGE_WATCH_DIR?.startsWith(d + '/'), 'claude usage never leaks into a codex row')
})

test('no quota source: cursor has none; a logged-in profile with no fresh reading says so', async () => {
  const h = home()
  dir(h, '.cursor-gamma')
  dir(h, '.agy-delta', 'antigravity-oauth-token')
  dir(h, '.codex-eps', 'auth.json')
  let calls = 0
  const read: Reader = async e => { calls++; return NONE(e, 0) }
  const rows = []
  for (const p of discover(h)) rows.push(await row(p, read, {}, false))
  assert.equal(calls, 2, 'the reader runs for live quota profiles (codex, agy, claude, muse), not cursor')
  assert.deepEqual(rows.map(r => [r[0], r[3]]), [
    ['codex-eps', 'no quota source: no reading in the last 3 h'],
    ['cursor-gamma', 'no quota source: cursor-agent has no usage command'],
    ['agy-delta', 'no quota source: no reading in the last 3 h'],
  ])
})

test('F239: grok profiles are listed; login is auth.json existing, and grok has no quota source', async () => {
  const h = home()
  dir(h, '.grok', 'auth.json')        // the default profile: GROK_HOME is ~/.grok
  dir(h, '.grok-x/.grok', 'auth.json') // a named launcher: HOME is ~/.grok-x, GROK_HOME the nested .grok
  dir(h, '.grok-y/.grok')              // a named one never logged in
  let calls = 0
  const read: Reader = async e => { calls++; return NONE(e, 0) }
  const ps = discover(h)
  assert.deepEqual(ps.map(p => [p.name, p.cli, p.dir]), [
    ['grok', 'grok', `${h}/.grok`], ['grok-x', 'grok', `${h}/.grok-x`], ['grok-y', 'grok', `${h}/.grok-y`],
  ])
  const rows = []
  for (const p of ps) rows.push(...await profileRows(p, read, {}, false, true))
  assert.equal(calls, 0, 'no reader is started for grok, plain or --refresh')
  const why = 'no quota source: grok usage reads the plan only on its daemon route; /usage in grok'
  assert.deepEqual(rows, [['grok', '-', '-', why], ['grok-x', '-', '-', why], ['grok-y', '-', '-', 'not logged in']])
  assert.match(await status({ HOME: h }, h), /^grok-x +- +- +no quota source/m)
})

test('F172: ownProfile names the env-named profile via the same discovery; none says null', () => {
  const h = home()
  const d = dir(h, '.claude-alpha', '.credentials.json')
  dir(h, '.codex')
  assert.deepEqual(ownProfile({ HOME: h, SKILLATOR_PROFILE_DIR: d }), { name: 'claude-alpha', cli: 'claude', dir: d })
  assert.deepEqual(ownProfile({ HOME: h, SKILLATOR_CLI: 'codex' }), { name: 'codex', cli: 'codex', dir: `${h}/.codex` })
  assert.equal(ownProfile({ HOME: h }), null)
  assert.equal(ownProfile({ HOME: h, SKILLATOR_PROFILE_DIR: `${h}/.claude-beta` })?.name, 'claude-beta')
})

test('a reader that runs out of time says so in its row', async () => {
  const h = home()
  dir(h, '.claude-zeta', '.credentials.json')
  const read: Reader = async () => ({ code: -1, out: '', err: 'timed out after 5 s' })
  assert.deepEqual(await row(discover(h)[0]!, read, {}, false), ['claude-zeta', '-', '-', 'timed out after 5 s'])
})

test('F118: agy and muse live quota sources show % used; not logged in and cursor stay truthful', async () => {
  const h = home()
  const agyDir = dir(h, '.agy-work', 'antigravity-oauth-token')
  const museDir = dir(h, '.muse-work')
  const read: Reader = async e => {
    if (e.AGY_CONFIG_DIR === agyDir) return { code: 0, out: 'src=agy 5h=15.0 7d=71.0 ctx=- max=71.0\n', err: '' }
    if (e.MUSE_CONFIG_DIR === museDir) return { code: 0, out: 'src=muse 5h=- 7d=- ctx=- max=- note=not_logged_in\n', err: '' }
    return NONE(e, 0)
  }
  const ps = discover(h)
  const agyRow = await row(ps.find(p => p.name === 'agy-work')!, read, {}, false)
  assert.deepEqual(agyRow, ['agy-work', '15%', '71%', ''])
  const museRow = await row(ps.find(p => p.name === 'muse-work')!, read, {}, false)
  assert.deepEqual(museRow, ['muse-work', '-', '-', 'not logged in'])
})

// B51: a named agy launcher's token sits under its own .gemini/antigravity-cli; the default
// ~/.gemini/antigravity-cli logs in through the OS keyring (no file). Each gets its own read.
test('B51: two agy profiles, each read on its own dir: nested token and default keyring are logged in', async () => {
  const h = home()
  const def = dir(h, '.gemini/antigravity-cli')
  const raz = dir(h, '.agy-raz/.gemini/antigravity-cli', 'antigravity-oauth-token').replace(/\/\.gemini\/antigravity-cli$/, '')
  const ksk = dir(h, '.agy-ksk/.gemini/antigravity-cli').replace(/\/\.gemini\/antigravity-cli$/, '')
  const waits: string[] = []
  const read: Reader = async (e, ms) => {
    if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') { waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
    if (e.AGY_CONFIG_DIR === raz) return said('src=agy 5h=1.0 7d=20.0 ctx=- max=20.0\n')(e, ms)
    if (e.AGY_CONFIG_DIR === def) return said('src=agy 5h=2.0 7d=42.0 ctx=- max=42.0\n')(e, ms)
    return NONE(e, ms)
  }
  const out: string[][] = []
  for (const p of discover(h).filter(p => p.cli === 'agy')) out.push(...await profileRows(p, read, {}, false, true))
  assert.deepEqual(waits.sort(), [def, raz].sort(), 'a forced read for each logged-in agy profile, not the tokenless one')
  assert.deepEqual(out, [['agy', '2%', '42%', ''], ['agy-ksk', '-', '-', 'not logged in'], ['agy-raz', '1%', '20%', '']])
})

test('~/.skillator/profiles renames, adds and hides; the table is aligned', async () => {
  const h = home()
  dir(h, '.claude-one')
  dir(h, '.claude-two')
  const extra = dir(h, 'my codex')
  mkdirSync(join(h, '.skillator'))
  writeFileSync(join(h, '.skillator/profiles'), [
    '# name cli config-dir',
    `vidul claude ${h}/.claude-one`,
    `- claude ~/.claude-two`,
    `work codex ~/my codex`,
    'odd vim /nowhere',
    '',
  ].join('\r\n'))
  const ps = discover(h)
  assert.deepEqual(ps, [
    { name: 'vidul', cli: 'claude', dir: `${h}/.claude-one` },
    { name: 'work', cli: 'codex', dir: extra },
    { name: 'odd', cli: 'vim', dir: '/nowhere' },
  ])
  const rows = []
  for (const p of ps) rows.push(await row(p, said('src=codex 5h=- 7d=9.4 ctx=- max=9.4\n'), {}, false))
  assert.deepEqual(rows[2], ['odd', '-', '-', 'profiles file: unknown cli vim'])
  assert.equal(render(rows), [
    'profile  5h used  7d used',
    'vidul    -        9%',
    'work     -        9%',
    'odd      -        -        profiles file: unknown cli vim',
  ].join('\n') + '\n')
})

test('F119: cursor estimated ledger sums fixture runs and calculates budget %', async () => {
  const h = home()
  const d = dir(h, '.cursor-work')
  const ledgerPath = join(d, 'cursor-ledger.json')

  // Initialize ledger with a 10,000 token monthly budget
  writeFileSync(ledgerPath, JSON.stringify({ budget: 10000, billing_day: 1, runs: [] }, null, 2))

  // Run 1: simulated cursor-agent -p ... --output-format json result line
  const fixture1 = JSON.stringify({
    type: 'result',
    subtype: 'success',
    usage: { inputTokens: 1500, outputTokens: 500, cacheReadTokens: 200, cacheWriteTokens: 300 },
  })
  recordCursorRun(ledgerPath, fixture1)

  // Run 2: simulated run object
  recordCursorRun(ledgerPath, {
    usage: { prompt_tokens: 1000, completion_tokens: 1500 },
  })

  const ps = discover(h)
  const cursorProf = ps.find(p => p.name === 'cursor-work')!
  assert.ok(cursorProf, 'cursor-work profile discovered')

  let calls = 0
  const read: Reader = async () => { calls++; return NONE({}, 0) }
  const r = await row(cursorProf, read, { HOME: h }, false)

  assert.equal(calls, 0, 'no external reader is spawned for cursor')
  // Total tokens = (1500 + 500 + 200 + 300) + (1000 + 1500) = 2500 + 2500 = 5000 tokens
  // 5000 / 10000 = 50%
  assert.deepEqual(r, [
    'cursor-work',
    '-',
    '-',
    'cursor est 50% of budget (skillator runs only); check cursor.com/settings',
  ])
})

test('F119: billing day reset excludes runs from prior billing cycle', () => {
  // Billing day 15
  const cycleStartMidOct = getBillingCycleStart(15, new Date('2026-10-25T12:00:00Z'))
  assert.equal(cycleStartMidOct.toISOString().slice(0, 10), '2026-10-15')

  const cycleStartEarlyOct = getBillingCycleStart(15, new Date('2026-10-10T12:00:00Z'))
  assert.equal(cycleStartEarlyOct.toISOString().slice(0, 10), '2026-09-15')

  const ledger = {
    budget: 1000,
    billing_day: 15,
    runs: [
      { timestamp: '2026-10-05T10:00:00Z', tokens: 400 }, // prior cycle
      { timestamp: '2026-10-18T10:00:00Z', tokens: 250 }, // current cycle
      { timestamp: '2026-10-22T10:00:00Z', tokens: 150 }, // current cycle
    ],
  }

  // At 2026-10-25, the cycle began 2026-10-15. Run on 10-05 is reset/ignored.
  const usage = calculateCursorUsage(ledger, new Date('2026-10-25T12:00:00Z'))
  assert.ok(usage)
  assert.equal(usage.totalUsage, 400) // 250 + 150
  assert.equal(usage.pct, 40) // 400 / 1000 = 40%
})

test('F119: cursor cost-based budget and status row alignment', async () => {
  const h = home()
  const d = dir(h, '.cursor-cost')
  writeFileSync(join(d, 'cursor-ledger.json'), JSON.stringify({
    budget_cost: 50,
    billing_day: 1,
    runs: [
      { timestamp: '2026-10-02T10:00:00Z', cost: 12.50 },
      { timestamp: '2026-10-05T10:00:00Z', cost_usd: 17.50 },
    ],
  }))

  const ps = discover(h)
  const cursorProf = ps.find(p => p.name === 'cursor-cost')!
  const r = await row(cursorProf, NONE, { HOME: h, SKILLATOR_NOW: '2026-10-20T12:00:00Z' }, false)
  // Total cost = 12.50 + 17.50 = 30.00 / 50 = 60%
  assert.deepEqual(r, [
    'cursor-cost',
    '-',
    '-',
    'cursor est 60% of budget (skillator runs only); check cursor.com/settings',
  ])

  const rendered = render([r])
  assert.ok(rendered.includes('cursor-cost'))
  assert.ok(rendered.includes('cursor est 60% of budget (skillator runs only); check cursor.com/settings'))
  assert.ok(rendered.includes('check cursor.com/settings'))
})

test('F119: watch-cortana check mode outputs estimated cursor budget and never fires 90% gate', () => {
  if (process.platform !== 'win32') return
  const h = home()
  const d = dir(h, '.cursor')
  const ledgerPath = join(d, 'cursor-ledger.json')
  // 95% usage - higher than 90% and 92% gates!
  writeFileSync(ledgerPath, JSON.stringify({
    budget: 1000,
    runs: [{ tokens: 950 }],
  }))
  const hookPath = fileURLToPath(new URL('../../../../skills/watch-cortana/hooks/usage-watch.ps1', import.meta.url))
  const out = execFileSync('powershell', [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    hookPath,
    '-Mode',
    'check',
  ], {
    env: {
      ...process.env,
      HOME: h,
      USERPROFILE: h,
      SKILLATOR_CLI: 'cursor',
      SKILLATOR_PROFILE_DIR: d,
      CODEX_THREAD_ID: undefined,
      CODEX_SESSION_ID: undefined,
      CLAUDE_CODE_SESSION_ID: undefined,
      CURSOR_LEDGER_PATH: ledgerPath,
    },
    encoding: 'utf8',
  }).trim()

  assert.equal(out, 'watch-cortana: cursor est 95% of budget (skillator runs only) - check cursor.com/settings')
  assert.ok(!out.includes('HANDOFF NOW'), 'never fires 90% gate as authoritative')
})

// F176: per-model rows under each profile, and the forced read (`ops --status --refresh`).
// The codex lines are real rollout lines (no account fields); the cache models are the
// shape usage-watch's refresh writes from claude get_usage / agy /usage.
const FIXTURE = (n: string) => readFileSync(fileURLToPath(new URL(`./f176/${n}`, import.meta.url)), 'utf8')

test('F176: model rows come from the profile cache (claude, agy) and the newest fresh codex rollout', async () => {
  const h = home()
  const c = dir(h, '.claude-m', '.credentials.json')
  writeFileSync(join(c, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '5h': 12.5, '7d': 61, models: [{ name: 'Opus', '7d': 40 }, { name: 'Fable', '7d': 43 }] }))
  const x = dir(h, '.codex-m', 'auth.json')
  mkdirSync(join(x, 'sessions/2026/09/02'), { recursive: true })
  // the real lines' resets_at moved to the future: a window already reset shows '-'
  const later = (Math.floor(Date.now() / 1000) + 3600)
  writeFileSync(join(x, 'sessions/2026/09/02/rollout-a.jsonl'), FIXTURE('codex-rollout.jsonl').replace(/"resets_at":1789\d+/g, `"resets_at":${later}`))
  const ps = discover(h)
  const read = said('src=claude-code 5h=12.5 7d=61.0 ctx=- max=61.0\n')
  assert.deepEqual(await profileRows(ps.find(p => p.cli === 'claude')!, read, {}, false, false), [
    ['claude-m', '13%', '61%', ''],
    ['  Opus', '-', '40%', ''],
    ['  Fable', '-', '43%', ''],
  ])
  const codexRows = await profileRows(ps.find(p => p.cli === 'codex')!, said('src=codex 5h=- 7d=30.0 ctx=- max=30.0\n'), {}, false, false)
  assert.deepEqual(codexRows, [['codex-m', '-', '30%', ''], ['  GPT-5.3-Codex-Spark', '-', '0%', '']])
})

test('F176: --refresh reads logged-in rows once, in the foreground (B50: held rows too), and skips the rest', async () => {
  const h = home()
  dir(h, '.claude-blank', '.credentials.json')
  const hot = dir(h, '.claude-hot', '.credentials.json')
  writeFileSync(join(hot, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '5h': 1, '7d': 95 }))
  dir(h, '.claude-out')
  dir(h, '.codex-cx', 'auth.json')
  const calls: { dir: string | undefined; wait: string | undefined; ms: number }[] = []
  const filled = new Set<string>(), locked = new Set<string>()
  // as usage-watch level: a cold plain read starts a background refresh and holds the lock,
  // and a held lock turns the foreground read away
  const read: Reader = async (e, ms) => {
    const d = e.SKILLATOR_PROFILE_DIR!
    calls.push({ dir: d, wait: e.SKILLATOR_QUOTA_REFRESH_WAIT, ms })
    if (filled.has(d)) {
      return e.SKILLATOR_CLI === 'codex'
        ? said('src=codex 5h=- 7d=0.0 ctx=- max=0.0\n')(e, ms)
        : said('src=claude-code 5h=4.0 7d=20.0 ctx=- max=20.0\n')(e, ms)
    }
    if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1' && !locked.has(d)) filled.add(d)
    else locked.add(d)
    return NONE(e, 0)
  }
  const out: string[][] = []
  for (const p of discover(h)) out.push(...await profileRows(p, read, {}, false, true))
  assert.deepEqual(out.map(r => [r[0], r[1], r[2]]), [
    ['claude-blank', '4%', '20%'], ['claude-hot', '4%', '20%'], ['claude-out', '-', '-'], ['codex-cx', '-', '0%'],
  ])
  const waits = calls.filter(c => c.wait === '1')
  assert.deepEqual(waits.map(c => c.dir), [`${h}/.claude-blank`, `${h}/.claude-hot`, `${h}/.codex-cx`])
  assert.ok(waits[0]!.ms >= 50000 && waits[0]!.ms < 90000, 'over the capped CLI calls, inside the 90 s refresh lock')
})

test('F176 verify: past the deadline no forced read runs, and every row is still read', async () => {
  const h = home()
  const carried = dir(h, '.claude-carried', '.credentials.json')
  writeFileSync(join(carried, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '5h': 10, '7d': 95, at: Math.floor(Date.now() / 1000) - 86400 } }))
  dir(h, '.claude-late', '.credentials.json')
  const waits: string[] = [], plain: string[] = []
  const read: Reader = async (e, ms) => {
    if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') waits.push(e.SKILLATOR_PROFILE_DIR!)
    else if (e.SKILLATOR_NO_REFRESH === '1') plain.push(e.SKILLATOR_PROFILE_DIR!)
    return NONE(e, ms)
  }
  const out: string[][] = []
  for (const p of discover(h)) out.push(...await profileRows(p, read, {}, false, true, Date.now() + 1000))
  assert.deepEqual(waits, [], 'no forced read')
  assert.deepEqual(plain, [carried, `${h}/.claude-late`], 'every row read, plain')
  assert.deepEqual(out.map(r => r[3]), ['not refreshed: out of time - press p again', 'not refreshed: out of time - press p again'])
})

// B50 owner ruling 2026-12-03: a held row (last 7d >= 90% under 7 days old) still gets the
// free forced read; only the paid turn stays blocked (usage-watch's quota-policy gate).
test('B50: a held row (last 7d >= 90%) still gets the free forced read; no reading names the turn hold', async () => {
  const h = home()
  const carried = dir(h, '.claude-carried', '.credentials.json')
  writeFileSync(join(carried, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '5h': 10, '7d': 95, at: Math.floor(Date.now() / 1000) - 86400 } }))
  const weekly = dir(h, '.claude-weekly', '.credentials.json')
  writeFileSync(join(weekly, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', weekly: 92 }))
  const fills = dir(h, '.claude-wfills', '.credentials.json')
  writeFileSync(join(fills, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '7d': 93 }))
  // get_usage gave limits with no windows; quota-policy withheld the turn at 91%
  const nowin = dir(h, '.claude-nowin', '.credentials.json')
  writeFileSync(join(nowin, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '7d': 91 }))
  const waits: string[] = []
  const read: Reader = async (e, ms) => {
    if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') { waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
    if (e.SKILLATOR_PROFILE_DIR === fills) return said('src=claude-code 5h=40.0 7d=94.0 ctx=- max=94.0\n')(e, ms)
    if (e.SKILLATOR_PROFILE_DIR === nowin) return said('src=claude-code 5h=- 7d=- ctx=- max=- note=no_plan_rate_limits\n')(e, ms)
    if (e.SKILLATOR_PROFILE_DIR === weekly) return said('src=claude-code 5h=- 7d=- ctx=- max=- note=not_logged_in_-_run_claude_/login\n')(e, ms)
    return NONE(e, ms)
  }
  const out: string[][] = []
  for (const p of discover(h)) out.push(...await profileRows(p, read, {}, false, true))
  assert.deepEqual(waits, [carried, nowin, weekly, fills], 'the free read runs on every held row')
  assert.deepEqual(out, [
    ['claude-carried', '-', '-', 'no reading, and no paid turn at last 7d 95% >= 90%'],
    ['claude-nowin', '-', '-', 'no reading, and no paid turn at last 7d 91% >= 90%'],
    ['claude-weekly', '-', '-', 'not logged in - run claude /login'],
    ['claude-wfills', '40%', '94%', ''],
  ])
})

// B50: in --refresh the row is read plain after the forced read - a background refresh started
// there landed after ops --status printed, a standing 'refresh pending'.
test('B50: --refresh never reads a row without SKILLATOR_NO_REFRESH, so it never leaves a background refresh', async () => {
  const h = home()
  dir(h, '.claude-in', '.credentials.json')
  dir(h, '.claude-out')
  dir(h, '.codex-cx', 'auth.json')
  const reads: { wait?: string; plain?: string }[] = []
  const read: Reader = async (e, ms) => { reads.push({ wait: e.SKILLATOR_QUOTA_REFRESH_WAIT, plain: e.SKILLATOR_NO_REFRESH }); return NONE(e, ms) }
  for (const p of discover(h)) await profileRows(p, read, {}, false, true)
  assert.ok(reads.length > 0)
  for (const r of reads) assert.ok(r.wait === '1' || r.plain === '1', JSON.stringify(r))
})

test('F176 money: a carried 7d over 7 days old no longer holds the forced read (usage-watch then reads, no turn)', async () => {
  const h = home()
  const old = dir(h, '.claude-old', '.credentials.json')
  writeFileSync(join(old, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': 95, at: Math.floor(Date.now() / 1000) - 8 * 86400 } }))
  const noAt = dir(h, '.claude-noat', '.credentials.json')
  writeFileSync(join(noAt, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': 95 } }))
  const waits: string[] = []
  const read: Reader = async (e, ms) => { if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
  for (const p of discover(h)) await profileRows(p, read, {}, false, true)
  assert.deepEqual(waits, [`${h}/.claude-noat`, `${h}/.claude-old`])
})

test('F176 last round: a top-level 7d over 7 days old (its at, else the file mtime) is aged - the forced read goes ahead', async () => {
  const h = home(), now = Math.floor(Date.now() / 1000)
  const atOld = dir(h, '.claude-atold', '.credentials.json')
  writeFileSync(join(atOld, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '7d': 95, at: now - 8 * 86400 }))
  const mOld = dir(h, '.claude-mold', '.credentials.json')
  writeFileSync(join(mOld, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', weekly: 95 }))
  const t = new Date(Date.now() - 8 * 86400 * 1000); utimesSync(join(mOld, 'quota-cache.json'), t, t)
  const fresh = dir(h, '.claude-new', '.credentials.json')
  writeFileSync(join(fresh, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '7d': 95 }))
  const waits: string[] = []
  const read: Reader = async (e, ms) => { if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
  for (const p of discover(h)) await profileRows(p, read, {}, false, true)
  // B50: the fresh 95 (held) is read too - free; quota-policy.cjs still blocks its paid turn.
  assert.deepEqual(waits, [`${h}/.claude-atold`, `${h}/.claude-mold`, `${h}/.claude-new`])
})

// A236 (7): turned_at holds only the paid turn - usage-watch's own gate keeps it 24 h - so the
// free get_usage read still runs and the row can fill inside the 24 h.
test('A236: a turn that gave no limits does not hold the free forced read', async () => {
  const h = home(), now = Math.floor(Date.now() / 1000)
  const rec = (turned_at: number) => JSON.stringify({ src: 'claude-code', note: 'one turn gave no limits', failures: 1, backoff_secs: 60, last: null, turned_at })
  writeFileSync(join(dir(h, '.claude-held', '.credentials.json'), 'quota-cache.json'), rec(now - 3600))
  writeFileSync(join(dir(h, '.claude-past', '.credentials.json'), 'quota-cache.json'), rec(now - 86400 - 60))
  const waits: string[] = []
  const read: Reader = async (e, ms) => {
    if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') { waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
    return said('src=claude-code 5h=7.0 7d=30.0 ctx=- max=30.0\n')(e, ms)
  }
  const out: string[][] = []
  for (const p of discover(h)) out.push(...await profileRows(p, read, {}, false, true))
  assert.deepEqual(waits, [`${h}/.claude-held`, `${h}/.claude-past`])
  assert.deepEqual(out.find(r => r[0] === 'claude-held'), ['claude-held', '7%', '30%', ''])
})

// A236 (6, part): a 7d or an at that is there but not a number is unknown - it holds the forced
// read, never lets it through.
test('A236: a non-number 7d or at holds the forced read as unknown', async () => {
  const h = home(), now = Math.floor(Date.now() / 1000)
  const put = (name: string, c: unknown) => writeFileSync(join(dir(h, `.claude-${name}`, '.credentials.json'), 'quota-cache.json'), JSON.stringify(c))
  put('s7d', { src: 'claude-code', '7d': '95' })
  put('sweekly', { src: 'claude-code', weekly: '95' })
  put('sat', { src: 'claude-code', '7d': 95, at: String(now) })
  put('slast', { src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': '95', at: now } })
  put('slastat', { src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': 95, at: String(now) } })
  const waits: string[] = []
  const read: Reader = async (e, ms) => { if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
  const out: string[][] = []
  for (const p of discover(h)) out.push(...await profileRows(p, read, {}, false, true))
  assert.deepEqual(waits, [], 'no forced read on an unknown 7d')
  for (const r of out) assert.equal(r[3], 'not refreshed: last 7d unknown', r[0])
})

// A236 fix round (7): a non-number 7d or at older than the 7-day age (its at, else the file
// mtime) is aged out like a numeric one - the forced read runs.
test('A236: a non-number 7d or at older than 7 days is aged out and the forced read runs', async () => {
  const h = home(), old = Math.floor(Date.now() / 1000) - 8 * 86400
  const put = (name: string, c: unknown) => {
    const f = join(dir(h, `.claude-${name}`, '.credentials.json'), 'quota-cache.json')
    writeFileSync(f, JSON.stringify(c)); utimesSync(f, old, old)
  }
  put('s7d', { src: 'claude-code', '7d': '95' })
  put('sat', { src: 'claude-code', '7d': 95, at: 'x' })
  put('slast', { src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': '95', at: old } })
  put('slastat', { src: 'claude-code', note: 'x', failures: 1, backoff_secs: 60, last: { '7d': 95, at: 'x' } })
  const waits: string[] = []
  const read: Reader = async (e, ms) => { if (e.SKILLATOR_QUOTA_REFRESH_WAIT === '1') waits.push(e.SKILLATOR_PROFILE_DIR!); return NONE(e, ms) }
  for (const p of discover(h)) await profileRows(p, read, {}, false, true)
  assert.deepEqual(waits.sort(), ['s7d', 'sat', 'slast', 'slastat'].map(n => `${h}/.claude-${n}`).sort())
})

// A236 fix round (7): with the forced read held, the cache is re-read after row() - a level read
// that rewrote it shows its via and model rows, not the ones from before.
test('A236: a held row re-reads the cache after its level read', async () => {
  const h = home()
  const f = join(dir(h, '.claude-heldfresh', '.credentials.json'), 'quota-cache.json')
  writeFileSync(f, JSON.stringify({ src: 'claude-code', '7d': 95, models: [{ name: 'Opus', '7d': 3 }] }))
  const p = discover(h)[0]!
  const read: Reader = async (e, ms) => {
    writeFileSync(f, JSON.stringify({ src: 'claude-code', '5h': 23, '7d': 95, via: 'turn', models: [{ name: 'Sonnet', '7d': 4 }] }))
    return said('src=claude-code 5h=23.0 7d=95.0 ctx=- max=95.0\n')(e, ms)
  }
  const rows = await profileRows(p, read, {}, false, true)
  assert.deepEqual(rows, [['claude-heldfresh', '23%', '95%', 'via one turn'], ['  Sonnet', '-', '4%', '']])
})

// A236 (9): one stat and one read of quota-cache.json per row (the main row's via note and
// its model rows share them).
test('A236: a row reads quota-cache.json once', async () => {
  const h = home()
  const c = dir(h, '.claude-once', '.credentials.json')
  writeFileSync(join(c, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '5h': 23, '7d': 5, via: 'turn', models: [{ name: 'Opus', '7d': 3 }] }))
  const p = discover(h)[0]!
  const hits = { read: 0, stat: 0 }
  const realRead = fs.readFileSync, realStat = fs.statSync
  mock.method(fs, 'readFileSync', (f: any, ...a: any[]) => { if (String(f).endsWith('quota-cache.json')) hits.read++; return (realRead as any)(f, ...a) })
  mock.method(fs, 'statSync', (f: any, ...a: any[]) => { if (String(f).endsWith('quota-cache.json')) hits.stat++; return (realStat as any)(f, ...a) })
  syncBuiltinESMExports()
  try {
    const rows = await profileRows(p, said('src=claude-code 5h=23.0 7d=5.0 ctx=- max=23.0\n'), {}, false, false)
    assert.deepEqual(rows, [['claude-once', '23%', '5%', 'via one turn'], ['  Opus', '-', '3%', '']])
  } finally { mock.restoreAll(); syncBuiltinESMExports() }
  assert.deepEqual(hits, { read: 1, stat: 1 })
})

test('F176: a reading a forced read got from one tiny turn says so on its row', async () => {
  const h = home()
  const c = dir(h, '.claude-t', '.credentials.json')
  writeFileSync(join(c, 'quota-cache.json'), JSON.stringify({ src: 'claude-code', '5h': 23, '7d': 5, via: 'turn' }))
  const rows = await profileRows(discover(h)[0]!, said('src=claude-code 5h=23.0 7d=5.0 ctx=- max=23.0\n'), {}, false, false)
  assert.deepEqual(rows, [['claude-t', '23%', '5%', 'via one turn']])
})

// F94 verify: plain `ops --status` is read-only on every other profile - the real
// usage-watch reader, a stub `claude` on PATH that logs each call, a fake HOME.
const tree = (d: string): string[] => fs.readdirSync(d, { recursive: true }).map(String).sort()
test('F94: plain --status writes nothing into an uncached profile and spawns no claude; --refresh still does', async () => {
  const h = home()
  const c = dir(h, '.claude-cold', '.credentials.json')
  const bin = dir(h, 'bin'), log = `${h}/claude-calls.log`
  writeFileSync(join(bin, 'claude.cmd'), `@echo %*>>"${log}"\r\n`)
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\necho "$@" >> '${log}'\n`, { mode: 0o755 })
  const env: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^(path|skillator_root)$/i.test(k)) env[k] = v
  Object.assign(env, { HOME: h, USERPROFILE: h, PATH: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? process.env.Path}` })
  const appDir = fileURLToPath(new URL('../', import.meta.url))
  const before = tree(c)
  const plain = await status(env, appDir, false)
  await new Promise(r => setTimeout(r, 1500))   // a background refresh would have logged by now
  assert.deepEqual(tree(c), before, 'no lock or cache written under the profile')
  assert.equal(fs.existsSync(log), false, 'no claude spawned')
  assert.match(plain, /claude-cold +- +- +no cached quota - p on Health or ops --status --refresh reads it/)
  await status(env, appDir, true)
  assert.ok(fs.existsSync(log), '--refresh still reads live')
})

test('review 2: an inherited SKILLATOR_NO_REFRESH=1 does not disable --refresh', async () => {
  const h = home()
  dir(h, '.claude-cold', '.credentials.json')
  const bin = dir(h, 'bin'), log = `${h}/claude-calls.log`
  writeFileSync(join(bin, 'claude.cmd'), `@echo %*>>"${log}"
`)
  writeFileSync(join(bin, 'claude'), `#!/bin/sh
echo "$@" >> '${log}'
`, { mode: 0o755 })
  const env: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^(path|skillator_root)$/i.test(k)) env[k] = v
  Object.assign(env, { HOME: h, USERPROFILE: h, SKILLATOR_NO_REFRESH: '1', PATH: `${bin}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? process.env.Path}` })
  await status(env, fileURLToPath(new URL('../', import.meta.url)), true)
  assert.ok(fs.existsSync(log), 'the stub claude is called')
})
