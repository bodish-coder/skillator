#!/usr/bin/env node
// F279 shift-cortana: hand this session's work to a session of the owner's own that still has
// quota - an idle live peer first, else a fresh session launched under the next listed profile
// in a visible window - confirmed on peers-uhura and accepted before this one stops (DESIGN 6).
// The protocol runs in a detached worker (no model tokens while it waits); `go` polls it.
// Nothing here kills a process: a launch keeps no pid, a no-show is reported.
import { spawn as nodeSpawn, spawnSync } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, unlinkSync, realpathSync, mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as P from '../../peers-uhura/scripts/peers.mjs'
import { arm, disarm, readArm, logLine, shiftDir } from './arm.mjs'
import { TERMS, discover, readSequence, sequenceFile, profileKey } from './sequence.mjs'
import { readProfile as quotaRead, maxPct, eligible, rankPeers } from './quota.mjs'
import { launchSpec, launch as openLaunch, held as heldOf, resumeLine, PROMPT } from './launch.mjs'
import { tick, relayArgv, mergeOrch, participants } from './orchestrate.mjs'

const SELF = fileURLToPath(import.meta.url)
const SKILLS = resolve(dirname(SELF), '..', '..')
const PEERS = join(SKILLS, 'peers-uhura', 'scripts', 'peers.mjs')
const TEAM = join(SKILLS, 'teams-uhura', 'scripts', 'team.mjs')
const WAKE = join(SKILLS, 'wake-cortana', 'scripts', 'wake.mjs')
const TM = join(SKILLS, 'tickets-zordon', 'scripts', 'ticket-meta')
const RELAY = join(SKILLS, 'relay-morpheus', 'hooks', 'relay-morpheus')

export const STATES = ['ARMED', 'PICK', 'LAUNCH', 'PRESENCE', 'BOARD', 'SEND', 'ACCEPT', 'DONE', 'UNCONFIRMED', 'FAILED']
export const FINAL = new Set(['DONE', 'UNCONFIRMED', 'FAILED'])
const MAX_LAUNCHES = 2, DEADLINE_MS = 15 * 60e3, POLL_MS = 3000, STALE_JOB_MS = 20 * 60e3, LOCK_STALE_MS = 20 * 60e3
const TICKET_RE = /^[A-Z]{1,3}\d{1,6}$/
const RUN_RE = /^RUN-\d{4,}$/
const PRESENCE_FRESH_S = 60                     // F278's keepalive beat: a live record older than this is not present
const BY_RE = /^@?[A-Za-z0-9_.-]{1,64}$/
const fwd = p => String(p).replace(/\\/g, '/')
const peerKey = code => ({ code, name: '@' + code })
const errMsg = e => String(e?.message ?? e).split(/\r?\n/)[0].slice(0, 300)
const secs = (env, k, d) => (/^\d{1,6}$/.test(env?.[k] ?? '') ? +env[k] : d)

export function newJob({ from, owner, repo, handoff, run = null, tickets = [], mode = 'full', to_fixed = null, from_dir = null, branch = null, now = Date.now() }) {
  const at = new Date(now).toISOString()
  return {
    v: 1, gen: randomUUID(), from, owner, repo: fwd(repo), handoff: fwd(handoff), run, branch, tickets: [...tickets], mode, to_fixed, from_dir,
    state: 'ARMED', why: null, target: null, attempts: [], queue: null, launches: 0, kept: null, msgs: {}, launch: null, resume: null,
    fallback: null, notes: [], result: null, started_at: at, updated_at: at, deadline: new Date(now + DEADLINE_MS).toISOString(), t0: null,
  }
}

const relHandoff = job => (job.handoff.startsWith(job.repo + '/') ? job.handoff.slice(job.repo.length + 1) : job.handoff)
const attempt = (job, a, result) => job.attempts.push({ kind: a.kind, name: a.name ?? a.handle ?? a.code, code: a.code ?? null, result, at: new Date().toISOString() })
const what = job => (job.kept?.length ? job.kept.join(', ') : 'work')

function fail(job, deps, why, extra = '') {
  job.state = 'FAILED'; job.why = why
  let fb
  if (job.mode === 'to') fb = 'tell the owner'
  else if (job.run && (() => { try { return deps.wake(job.run, job.handoff) } catch { return false } })()) fb = 'wake-cortana waits for quota on this profile'
  else if (job.mode === 'live-only') fb = `stop as a 5-hour pause (handoff at ${job.handoff})`
  else fb = `stop and tell the owner (handoff at ${job.handoff})`
  job.fallback = fb
  job.result = [...job.notes, `shift: failed ${why}${extra}`, `fallback: ${fb}`].join('\n')
  return job
}

// candidates in order: idle live peers by headroom, then (mode full) the sequence lines
async function buildQueue(job, deps, env) {
  if (job.mode === 'to') return [{ kind: 'peer', code: job.to_fixed, fixed: true }]
  const keys = new Map(deps.profiles().map(p => [profileKey(p.dir), p]))
  const peers = deps.livePeers().filter(r => r.code !== job.from && r.state === 'live' && r.ticket === null && !deps.busy(r.code)
    && deps.ownerOf(r) === job.owner && r.profile_dir && keys.has(profileKey(r.profile_dir)))
  const quota = {}
  for (const r of peers) { const k = profileKey(r.profile_dir); if (!(k in quota)) quota[k] = await deps.readProfile(keys.get(k)) }
  const q = rankPeers(peers, quota, maxPct(env)).map(r => ({ kind: 'peer', code: r.code }))
  return job.mode === 'full' ? q.concat(deps.sequence().map(e => ({ ...e }))) : q
}

async function pick(job, deps, env) {
  if (!job.queue) job.queue = await buildQueue(job, deps, env)
  const max = maxPct(env)
  while (job.queue.length) {
    const c = job.queue.shift()
    if (c.kind === 'peer') {
      if (c.fixed) {
        const r = deps.readLive(c.code)
        const bad = !r || r.state !== 'live' ? 'not live' : c.code === job.from ? 'is this session' : deps.ownerOf(r) !== job.owner ? 'other owner' : null
        if (bad) { attempt(job, c, bad); return fail(job, deps, `target @${c.code} ${bad}`) }
      }
      // a peer another in-flight shift is handing to is not idle: the same lock as a profile
      if (!deps.lock.take(peerKey(c.code), job)) {
        attempt(job, c, 'locked')
        if (c.fixed) return fail(job, deps, `target @${c.code} is being shifted to`)
        continue
      }
      job.target = { kind: 'peer', code: c.code, name: c.code, owner: job.owner }
      job.state = 'PRESENCE'; return job
    }
    if (c.kind === 'team') {
      const text = `${c.handle} offer from ${job.owner}: ${job.tickets.length ? job.tickets.join(', ') : 'work'} - handoff ${relHandoff(job)} on branch ${job.branch ?? '?'}. Reply in the channel; ${job.owner} assigns on acceptance.`
      attempt(job, c, deps.teamSay(text)); continue
    }
    // profile
    if (job.from_dir && profileKey(c.dir) === profileKey(job.from_dir)) { attempt(job, c, 'own profile'); continue }
    if (!['claude', 'codex'].includes(c.cli)) { attempt(job, c, 'launch unsupported (v1)'); continue }
    if (deps.held()) { attempt(job, c, 'held'); continue }
    if (job.launches >= MAX_LAUNCHES) { attempt(job, c, 'launch cap'); continue }
    const q = await deps.readProfile(c)
    if (!q.known) { attempt(job, c, 'quota unknown'); deps.log(`quota unknown: ${c.name} ${q.note ?? ''}`.trim()); continue }
    if (!eligible(q, max)) { attempt(job, c, 'over max'); continue }
    if (!deps.lock.take(c, job)) { attempt(job, c, 'locked'); continue }
    job.target = { kind: 'profile', name: c.name, cli: c.cli, dir: c.dir, code: null, owner: job.owner }
    job.state = 'LAUNCH'; return job
  }
  // a held watchdog with nothing but profiles left reads as held, not no-target
  const held = job.mode === 'full' && deps.held() && job.attempts.every(a => a.kind !== 'profile' || a.result === 'held')
  return fail(job, deps, held ? 'held' : 'no-target')
}

export async function step(job, deps, env = {}) {
  job = { ...job }
  const now = deps.now()
  if (job.t0 === null) job.t0 = now
  if (!FINAL.has(job.state) && now - job.t0 > DEADLINE_MS) return fail(job, deps, 'deadline')
  switch (job.state) {
    case 'ARMED': job.state = 'PICK'; return job
    case 'PICK': return pick(job, deps, env)
    case 'LAUNCH': {
      const t = job.target
      let r
      try { r = await deps.launch(t, job) } catch (e) {
        attempt(job, t, 'launch-failed'); deps.log(`launch-failed ${t.name}: ${String(e?.message ?? e)}`)
        deps.lock.release(t); job.target = null; job.state = 'PICK'
        return job
      }
      // a session is opening from here on: a throw below ends the job FAILED (run) with the
      // code recorded and the profile lock kept - PICK never launches a second one for it
      job.launches += 1
      job.target = { ...t, code: r.code }
      job.launch = { how: r.how, via: r.via, code: r.code, script: r.script ?? null }
      job.resume = r.resume ?? null
      try {
        deps.lock.mark(t, job, r.code)                // the profile lock's owner.json names B
        deps.lock.take(peerKey(r.code), job)          // B is a fresh code; held so no one else picks it idle
      } catch (e) { return fail(job, deps, `error ${errMsg(e)}`) }
      if (r.note) { job.notes = [...job.notes, `note: ${r.note}`]; deps.log(`note: ${r.note}`) }
      job.state = 'PRESENCE'
      return job
    }
    case 'PRESENCE': {
      const t = job.target
      if (t.kind === 'peer') {
        const r = deps.readLive(t.code)
        if (!r || r.state !== 'live' || ((r.ticket !== null || deps.busy(t.code)) && !job.to_fixed)) {
          attempt(job, t, 'gone'); deps.lock.release(peerKey(t.code)); job.target = null; job.state = 'PICK'; return job
        }
        job.state = 'BOARD'; return job
      }
      const wait = secs(env, 'SKILLATOR_SHIFT_PRESENCE_S', 180) * 1000, start = deps.now()
      for (;;) {
        const r = deps.readLive(t.code)
        if (r && r.state === 'live') { job.state = 'BOARD'; return job }   // the lock is kept until BOARD is done
        if (deps.now() - job.t0 > DEADLINE_MS) return fail(job, deps, 'deadline')
        if (deps.now() - start >= wait) break
        await deps.sleep(POLL_MS)
      }
      // a window that never showed is reported, never killed; its profile stays locked
      const line = `window for ${t.name} (@${t.code}) did not appear on peers in ${Math.round(wait / 1000)} s - not killed; close it if it is open`
      attempt(job, t, 'no-presence'); job.notes = [...job.notes, line]; deps.log(line)
      job.target = null; job.state = 'PICK'; return job
    }
    case 'BOARD': {
      const B = job.target.code, kept = []
      for (const id of job.tickets) {
        const row = deps.row(id)
        if (!row) { deps.log(`board: ${id} not found - dropped`); continue }
        if (row.owner && row.owner !== job.target.owner) { deps.log(`board: ${id} owned by ${row.owner} - dropped`); continue }
        if (!row.owner) {
          const c = deps.ticketMeta(['claim', id])
          if (c.code !== 0) { deps.log(`board: claim ${id} refused: ${firstLine(c)} - dropped`); continue }
        }
        const h = deps.ticketMeta(['handoff', id, B])
        if (h.code !== 0) { deps.log(`board: handoff ${id} refused: ${firstLine(h)} - dropped`); continue }
        kept.push(id)
      }
      job.kept = kept
      releaseTarget(job, deps)                        // B holds [working:] now (or nothing was moved)
      if (job.tickets.length && !kept.length) { attempt(job, job.target, 'board'); return fail(job, deps, 'board') }
      if (job.run) {
        const d = deps.relay([job.run, 'chain', 'drive', '--driver', '@' + B, '--from', '@' + job.from])
        if (d.code !== 0) deps.log(`chain drive refused: ${firstLine(d)} - the run is left as is`)
      }
      job.state = 'SEND'; return job
    }
    case 'SEND': {
      const B = job.target.code, rel = relHandoff(job), msgs = {}
      for (const id of job.kept) {
        const text = `shift from @${job.from}: ${id} is on your queue ([working: ${B}]). Handoff: ${rel}. Accept with: peers send @${job.from} reply --re <this id> --ticket ${id} --text accepted`
        msgs[id] = deps.sendPeer('@' + B, 'handoff', { ticket: id, text })
      }
      if (!job.kept.length) msgs['-'] = deps.sendPeer('@' + B, 'note', { text: `shift from @${job.from}: the work moves to you. Handoff: ${rel}. Accept with: peers send @${job.from} reply --re <this id> --text accepted` })
      job.msgs = msgs; job.state = 'ACCEPT'; return job
    }
    case 'ACCEPT': {
      const B = '@' + job.target.code, want = new Set(Object.values(job.msgs))
      const wait = secs(env, 'SKILLATOR_SHIFT_ACCEPT_S', 300) * 1000, start = deps.now()
      for (;;) {
        for (const m of deps.scanBus()) if (m.from === B && m.kind === 'reply' && want.has(m.re) && /^accepted/.test(String(m.text))) want.delete(m.re)
        if (!want.size) break
        if (deps.now() - start >= wait) {
          attempt(job, job.target, 'unconfirmed')
          job.state = 'UNCONFIRMED'; job.fallback = 'tell the owner'
          job.result = [...job.notes, `shift: unconfirmed ${B} holds ${what(job)}`, 'fallback: tell the owner'].join('\n')
          return job
        }
        await deps.sleep(POLL_MS)
      }
      attempt(job, job.target, 'handed')
      job.state = 'DONE'
      const via = job.target.kind === 'peer' ? 'live peer' : job.target.name
      job.result = [...job.notes, `shift: handed ${what(job)} to ${B} (${via})`, ...(job.resume ? [`resume: ${job.resume}`] : [])].join('\n')
      if (job.mode !== 'to') deps.endPeer()   // the stopping session leaves the channel
      return job
    }
    default: return job
  }
}

function releaseTarget(job, deps) {
  const t = job.target
  if (!t) return
  if (t.kind === 'profile') deps.lock.release(t)
  if (t.code) deps.lock.release(peerKey(t.code))
}

const firstLine = r => String(r.err || r.out || `exit ${r.code}`).trim().split(/\r?\n/)[0]

// drive a job to a final state; `save` persists every transition
export async function run(job, deps, env = {}, save = () => {}) {
  while (!FINAL.has(job.state)) {
    const prev = job.state
    const line = () => `${prev} -> ${job.state}${job.target?.code ? ' @' + job.target.code : ''}${FINAL.has(job.state) ? ' ' + job.result.split('\n').filter(l => l.startsWith('shift:'))[0] : ''}`
    // any throw (a dep, the log, a write) ends the job FAILED with its fallback line, never a
    // dead worker. Locks it holds are left to go stale (20 min): B may be mid-start.
    try {
      job = await step(job, deps, env)
      job.updated_at = new Date().toISOString()
      deps.log(line())
    } catch (e) {
      job = fail({ ...job }, deps, `error ${errMsg(e)}`); job.updated_at = new Date().toISOString()
      try { deps.log(line()) } catch { /* the log is what failed */ }
    }
    // a transition that cannot be saved is not driven further blind
    try { save(job) } catch (e) {
      if (!FINAL.has(job.state)) job = fail({ ...job }, deps, `error save: ${errMsg(e)}`)
      job.save_error = errMsg(e)
      return job
    }
  }
  return job
}

// mkdir lock. Ruling (F279 re-verify 5): every create and every stale break of <d> happens
// inside a short <d>.mutex section (mkdir), so <d> can only go absent -> present under the
// mutex and a stale <d> seen there is still the same one when it is removed - no rename/put-back
// race between three takers. A mutex older than 10 s (a taker that died inside the section) is
// broken by rename to a unique tomb - cost if wrong: a taker paused > 10 s inside that section
// could share the lock once. Release is by owner token (realDeps), so a broken holder never
// removes its successor's lock.
const MUTEX_STALE_MS = 10e3
function enterMutex(mx, now) {
  try { mkdirSync(mx); return true } catch (e) { if (e?.code !== 'EEXIST') throw e }
  let m
  try { m = statSync(mx).mtimeMs } catch { return false }
  if (now() - m <= MUTEX_STALE_MS) return false
  const tomb = `${mx}.tomb-${process.pid}-${randomUUID().slice(0, 8)}`
  try { renameSync(mx, tomb) } catch { return false }
  rmSync(tomb, { recursive: true, force: true })
  try { mkdirSync(mx); return true } catch { return false }
}
export function takeDirLock(d, staleMs, { now = Date.now, afterStale = null } = {}) {
  const mx = d + '.mutex'
  if (!enterMutex(mx, now)) return false
  try {
    let m = null
    try { m = statSync(d).mtimeMs } catch { /* absent */ }
    if (m !== null) {
      if (now() - m <= staleMs) return false
      afterStale?.()
      rmSync(d, { recursive: true, force: true })
    }
    try { mkdirSync(d); return true } catch { return false }
  } finally { rmSync(mx, { recursive: true, force: true }) }
}

// ---------------- real deps (the worker) ----------------
function commonOf(cwd) {
  const loc = P.peersDir(cwd)
  return loc ? { common: dirname(dirname(loc.dir)), peers: loc.dir, main: loc.main } : null
}
const writeJson = (f, o) => { mkdirSync(dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(o, null, 1) + '\n'); renameSync(t, f) }
const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }

function ownerFileOf(main, rec) {
  try {
    const l = readFileSync(join(main, '.skillator', 'sessions', rec.code + '.owner'), 'utf8').split(/\r?\n/)
    return l[1] === `session: ${rec.sid}` && /^@[A-Za-z0-9_.-]+$/.test(l[0]) ? l[0] : '-'
  } catch { return '-' }
}

function rowOf(repo, id) {
  let text = ''
  try { text = readFileSync(join(repo, 'TICKETS.md'), 'utf8') } catch { return null }
  const line = text.split(/\r?\n/).find(l => new RegExp(`^- \\[.\\] ${id} `).test(l))
  if (!line) return null
  return { owner: /\[owner: (@[^\]\s]+)\]/.exec(line)?.[1] ?? null, working: /\[working: @?([^\]\s]+)\]/.exec(line)?.[1] ?? null }
}

function workingRows(repo, code) {
  let text = ''
  try { text = readFileSync(join(repo, 'TICKETS.md'), 'utf8') } catch { return [] }
  const out = []
  for (const l of text.split(/\r?\n/)) {
    const m = /^- \[.\] ([A-Z]{1,3}\d{1,6}) /.exec(l)
    if (m && new RegExp(`\\[working: @?${code}\\]`).test(l)) out.push(m[1])
  }
  return out
}

function script(base, args, env, cwd) {
  const ps = process.platform === 'win32' ? P.findPowershell({ env }) : null
  const [cmd, a] = ps ? [ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', base + '.ps1', ...args]] : ['sh', [base + '.sh', ...args]]
  const r = spawnSync(cmd, a, { cwd, env, encoding: 'utf8', timeout: 120_000, windowsHide: true })
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? String(r.error?.message ?? '') }
}
// relay-morpheus with sh-style argv; on win32 the ps1 twin with its flags (orchestrate.mjs relayArgv)
export function relayCommand(args, platform, ps) {
  return platform === 'win32' && ps ? [ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', RELAY + '.ps1', ...relayArgv(args, 'ps1')]] : ['sh', [RELAY + '.sh', ...args]]
}
// orchestrate.json writers (CLI on/add/drop, the tick) take one short lock; a wait over 5 s gives up
function withOrchLock(sd, fn) {
  mkdirSync(sd, { recursive: true })
  const lk = join(sd, 'orchestrate.lock'), t0 = Date.now()
  while (!takeDirLock(lk, 30e3)) { if (Date.now() - t0 > 5e3) throw new Error('orchestrate.json is locked'); const w = Date.now() + 50; while (Date.now() < w) { /* spin */ } }
  try { return fn() } finally { rmSync(lk, { recursive: true, force: true }) }
}
function relayReal(args, env, cwd) {
  const [cmd, a] = relayCommand(args, process.platform, process.platform === 'win32' ? P.findPowershell({ env }) : null)
  const r = spawnSync(cmd, a, { cwd, env, encoding: 'utf8', timeout: 120_000, windowsHide: true })
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? String(r.error?.message ?? '') }
}
const nodeRun = (file, args, env, cwd) => {
  const r = spawnSync(process.execPath, [file, ...args], { cwd, env, encoding: 'utf8', timeout: 60_000, windowsHide: true })
  return { code: r.status ?? 1, out: r.stdout ?? '', err: r.stderr ?? '' }
}
const tmpText = text => { const d = mkdtempSync(join(tmpdir(), 'shift-')); const f = join(d, 'msg.txt'); writeFileSync(f, text); return { f, done: () => rmSync(d, { recursive: true, force: true }) } }

export function realDeps(job, { env = process.env, home = homedir() } = {}) {
  const loc = commonOf(job.repo)
  const sd = shiftDir(loc.common)
  const as = { ...env, SKILLATOR_SESSION: '@' + job.from }
  // a profile by its dir, a live peer by its code
  const lockDir = p => join(sd, `target-${createHash('sha1').update(p.dir ? profileKey(p.dir) : 'peer:' + p.code).digest('hex').slice(0, 12)}.lock`)
  const profiles = discover(home)
  return {
    now: () => performance.now(), sleep: ms => new Promise(r => setTimeout(r, ms)),
    log: l => { mkdirSync(join(sd, 'jobs'), { recursive: true }); writeFileSync(join(sd, 'jobs', job.gen + '.log'), `${new Date().toISOString()} ${l}\n`, { flag: 'a' }) },
    livePeers: () => P.livePeers(loc.peers, Date.now(), PRESENCE_FRESH_S, { reap: { main: loc.main } }),
    busy: code => workingRows(job.repo, code).length > 0,
    readLive(code) { return this.livePeers().find(r => r.code === code) ?? null },
    ownerOf: rec => ownerFileOf(loc.main, rec),
    profiles: () => profiles,
    sequence: () => {
      let text = ''
      try { text = readFileSync(sequenceFile(env, home), 'utf8') } catch { return [] }
      return readSequence(text, profiles).entries
    },
    readProfile: p => quotaRead(p, { base: env }),
    held: () => heldOf(job.repo, env),
    lock: {
      take(p, j) {
        const d = lockDir(p)
        mkdirSync(sd, { recursive: true })
        if (!takeDirLock(d, LOCK_STALE_MS)) return false
        try { writeFileSync(join(d, 'owner.json'), JSON.stringify({ gen: j.gen, at: new Date().toISOString(), code: p.code ?? null }) + '\n') } catch (e) { rmSync(d, { recursive: true, force: true }); throw e }
        return true
      },
      mark(p, j, code) { try { writeFileSync(join(lockDir(p), 'owner.json'), JSON.stringify({ gen: j.gen, at: new Date().toISOString(), code }) + '\n') } catch { /* lock dir gone: best effort */ } },
      // only this job's own lock: one broken as stale and re-taken belongs to its new holder
      release(p) { const d = lockDir(p); if (readJson(join(d, 'owner.json'))?.gen === job.gen) rmSync(d, { recursive: true, force: true }) },
    },
    async launch(p, j) {
      const wrapperPath = fwd(join(sd, 'jobs', `${j.gen}.launch.${process.platform === 'win32' ? 'cmd' : 'sh'}`))
      const prompt = PROMPT({ from: j.from, run: j.run, handoff: relHandoff(j), peers: fwd(PEERS) })
      const spec = launchSpec(p, { repo: j.repo, prompt, env, platform: process.platform, wrapperPath })
      // B's owner file before launch, written under B's own identity, so its owner reads verified
      if (j.owner && j.owner !== '-') {
        const ie = { ...env, ...spec.identityEnv }
        if (!spec.identityEnv.SKILLATOR_SESSION) delete ie.SKILLATOR_SESSION
        delete ie.CODEX_THREAD_ID
        const r = script(TM, ['iam', j.owner], ie, j.repo)
        if (r.code !== 0) this.log(`iam for @${spec.code} refused: ${firstLine(r)}`)
      }
      const r = await openLaunch(spec, { childLog: join(sd, 'jobs', `${j.gen}.child.log`) })
      return { code: spec.code, sid: spec.sid, how: r.how, via: r.via, note: r.note, resume: resumeLine(p, spec), script: wrapperPath }
    },
    row: id => rowOf(job.repo, id),
    ticketMeta: args => script(TM, args, as, job.repo),
    relay: args => relayReal(args, as, job.repo),
    sendPeer(to, kind, { ticket = null, text }) {
      const t = tmpText(text)
      try {
        const r = nodeRun(PEERS, ['send', to, kind, '--file', t.f, ...(ticket ? ['--ticket', ticket] : [])], as, job.repo)
        const id = /^sent (\S+)/m.exec(r.out)?.[1]
        if (!id) throw new Error(`peers send failed: ${firstLine(r)}`)
        return id
      } finally { t.done() }
    },
    scanBus: () => P.readBus(loc.peers).map(P.cleanPeerMsg).filter(Boolean),
    endPeer: () => nodeRun(PEERS, ['end'], as, job.repo),
    teamSay(text) {
      const t = tmpText(text)
      try { return nodeRun(TEAM, ['say', '--file', t.f], env, job.repo).code === 0 ? 'offered' : 'offer not sent: teams outbound not set up' } finally { t.done() }
    },
    wake: wakeOf(env, job.repo),
  }
}
const wakeOf = (env, repo) => (runId, handoff) => nodeRun(WAKE, ['handoff', runId, handoff], env, repo).code === 0

// ---------------- CLI ----------------
function parse(argv) {
  const o = { ticket: [] }, pos = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (['--handoff', '--run', '--to', '--by'].includes(a)) o[a.slice(2)] = argv[++i]
    else if (a === '--ticket') o.ticket.push(argv[++i])
    else if (a === '--live-only' || a === '--wait') o[a.slice(2)] = true
    else pos.push(a)
  }
  return { o, pos }
}

function within(root, file) {
  const r = relative(root, file)
  return !!r && !r.startsWith('..') && !isAbsolute(r)
}

const isFinalJob = (j, now = Date.now()) => !j || FINAL.has(j.state) || now - Date.parse(j.updated_at ?? 0) > STALE_JOB_MS

function spawnWorkerReal(repo, gen, sd) {
  mkdirSync(join(sd, 'jobs'), { recursive: true })
  const fd = openSync(join(sd, 'jobs', gen + '.log'), 'a')
  const c = nodeSpawn(process.execPath, [SELF, 'worker', repo, gen], { cwd: repo, detached: true, windowsHide: true, stdio: ['ignore', fd, fd] })
  c.on('error', () => {}); c.unref()
}

export async function main(argv, { env = process.env, cwd = process.cwd(), stdout = s => process.stdout.write(s), stderr = s => process.stderr.write(s) } = {}, deps = {}) {
  const say = s => stdout(s + '\n')
  const [cmd, ...rest] = argv
  const { o } = parse(rest)
  const home = deps.home ?? homedir()
  const loc = commonOf(cwd)
  if (!loc && cmd !== 'doctor' && cmd !== 'worker') { stderr('shift: not in a git repository\n'); return 2 }
  const sd = loc ? shiftDir(loc.common) : null
  const who = () => { try { return P.whoAmI({ env, cwd }, { anchor: deps.anchor ?? P.findAnchor }) } catch { return { code: null } } }
  switch (cmd) {
    case 'on': {
      const w = who()
      const r = arm(loc.common, { by: w.code ? '@' + w.code : '@unknown' })
      say(TERMS)
      say(`shift armed by ${r.by} until ${r.expires.slice(0, 10)} - visible on the ops board; shift off (or the board's Shift off button) disarms`)
      return 0
    }
    case 'off': {
      if (o.by !== undefined && !BY_RE.test(String(o.by))) { stderr('shift: bad --by (a handle: @name)\n'); return 2 }
      const w = o.by ? null : who()
      const by = o.by ?? (w.code ? '@' + w.code : '@unknown')
      say(`shift: ${disarm(loc.common, { by })}`)
      return 0
    }
    case 'status': {
      const a = readArm(loc.common)
      say(a.state === 'off' ? 'shift: off' : `shift: ${a.state} by ${a.by} at ${a.at ?? '?'}${a.state === 'expired' ? ' - re-arm with shift on' : ''}`)
      const gen = (() => { try { return readFileSync(join(sd, 'last'), 'utf8').trim() } catch { return null } })()
      const j = gen && /^[0-9a-f-]{36}$/.test(gen) ? readJson(join(sd, 'jobs', gen + '.json')) : null
      if (j) {
        say(`job ${j.gen} ${isFinalJob(j) && !FINAL.has(j.state) ? 'stale' : j.state} target ${j.target?.code ? '@' + j.target.code : '-'}`)
        if (j.result) say(j.result)
        if (j.resume) say(`resume: ${j.resume}`)
      }
      let log = ''
      try { log = readFileSync(join(sd, 'log'), 'utf8') } catch { /* none */ }
      for (const l of log.split('\n').filter(Boolean).slice(-10)) say(l)
      return 0
    }
    case 'doctor': {
      say(TERMS)
      const f = sequenceFile(env, home)
      const profiles = discover(home)
      let text = ''
      try { text = readFileSync(f, 'utf8') } catch { say(`sequence: ${f} absent - no own-profile targets`) }
      const s = readSequence(text, profiles)
      for (const e of s.entries) {
        if (e.kind === 'team') say(`  team ${e.handle}`)
        else say(`  profile ${e.name}: ${['claude', 'codex'].includes(e.cli) ? `${e.cli} ${e.dir}` : 'launch unsupported (v1)'}`)
      }
      for (const e of s.errors) say(`  error: ${e}`)
      if (loc) say(`arm: ${readArm(loc.common).state}`)
      if (env.SKILLATOR_PEERS === 'off') say('peers: off - shift cannot confirm presence')
      return 0
    }
    case 'go': {
      const bad = m => { stderr(`shift: ${m}\n`); return 2 }
      let handoff
      try { handoff = realpathSync(resolve(cwd, o.handoff ?? '')) } catch { handoff = null }
      if (!o.handoff || !handoff || !handoff.endsWith('.md') || !within(realpathSync(loc.main), handoff) || !statSync(handoff).isFile()) return bad('handoff must be a .md file inside the repo')
      if (o.run !== undefined && !RUN_RE.test(o.run)) return bad('bad --run (RUN-nnnn)')
      if (o.to !== undefined && !P.CODE_RE.test(String(o.to).replace(/^@/, ''))) return bad('bad --to (@<code>)')
      for (const t of o.ticket) if (!TICKET_RE.test(t)) return bad(`bad --ticket ${t}`)
      const failed = (m, fb) => { say(`shift: failed ${m}`); say(`fallback: ${fb}`); return 1 }
      if (env.SKILLATOR_PEERS === 'off') return failed('peers off - presence cannot be confirmed', 'stop')
      const w = who()
      if (!w.code) return failed('no session code', 'stop')
      const teamFile = existsSync(join(loc.main, '.skillator', 'team.md'))
      const owner = ownerFileOf(loc.main, { code: w.code, sid: w.sid })
      if (teamFile && owner === '-') return failed('no owner - run ticket-meta iam @you', 'stop')
      // per-repo command lock: one go at a time decides about in-flight jobs
      const lk = join(sd, 'go.lock')
      mkdirSync(sd, { recursive: true })
      if (!takeDirLock(lk, 60e3)) return failed('another shift command holds the lock', 'try again')
      let job
      try {
        let names = []
        try { names = readdirSync(join(sd, 'jobs')).filter(n => n.endsWith('.json')) } catch { /* none */ }
        for (const n of names) {
          const j = readJson(join(sd, 'jobs', n))
          if (j && j.from === w.code && !isFinalJob(j)) { say(`shift: a shift from @${w.code} is in flight (${j.gen})`); return 1 }
        }
        const tickets = o.ticket.length ? [...new Set(o.ticket)] : workingRows(loc.main, w.code)
        const me = P.livePeers(loc.peers, Date.now(), P.DEFAULTS.stale_after_s).find(r => r.code === w.code)
        let branch = null
        try { const h = readFileSync(join(loc.main, '.git', 'HEAD'), 'utf8').trim(); branch = h.startsWith('ref: refs/heads/') ? h.slice(16) : h.slice(0, 12) } catch { /* none */ }
        job = newJob({
          from: w.code, owner, repo: loc.main, handoff, run: o.run ?? null, tickets, branch,
          mode: o.to ? 'to' : o['live-only'] ? 'live-only' : 'full', to_fixed: o.to ? String(o.to).replace(/^@/, '') : null,
          from_dir: me?.profile_dir ?? P.profileDirOf(env, w.host, home),
        })
        writeJson(join(sd, 'jobs', job.gen + '.json'), job)
        writeFileSync(join(sd, 'last'), job.gen + '\n')
        logLine(loc.common, `job ${job.gen} ARMED from @${w.code} mode ${job.mode}`)
      } finally { rmSync(lk, { recursive: true, force: true }) }
      ;(deps.spawnWorker ?? ((r, g) => spawnWorkerReal(r, g, sd)))(loc.main, job.gen)
      const waitMs = (deps.waitS ?? 540) * 1000, t0 = Date.now()
      for (;;) {
        const j = readJson(join(sd, 'jobs', job.gen + '.json')) ?? job
        if (FINAL.has(j.state)) { say(j.result); return j.state === 'DONE' ? 0 : 1 }
        if (Date.now() - t0 >= waitMs) { say(`shift: pending ${j.state} - see shift status`); return 1 }
        await new Promise(r => setTimeout(r, 2000))
      }
    }
    case 'worker': {
      const [repo, gen] = rest
      if (!/^[0-9a-f-]{36}$/.test(gen ?? '')) return 2
      // a failure here cannot rely on the job file: the result and fallback go to stderr too
      const bail = (job, e) => { const end = fail({ mode: 'full', run: null, handoff: '?', notes: [], ...(job ?? {}) }, { wake: wakeOf(env, repo) }, `error ${errMsg(e)}`); stderr(end.result + '\n'); return end }
      const l2 = commonOf(repo)
      if (!l2) { bail(null, new Error(`not a git repository: ${repo}`)); return 1 }
      const sd2 = shiftDir(l2.common), f = join(sd2, 'jobs', gen + '.json')
      const job = readJson(f)
      if (!job) return 2
      const shiftLine = end => end.result.split('\n').filter(l => l.startsWith('shift:'))[0] ?? ''
      let deps2
      try { deps2 = realDeps(job, { env, home }) } catch (e) {
        const end = { ...fail({ ...job }, { wake: wakeOf(env, repo) }, `error ${errMsg(e)}`), updated_at: new Date().toISOString() }
        try { writeJson(f, end) } catch { stderr(end.result + '\n') }
        try { logLine(l2.common, `job ${gen} FAILED ${shiftLine(end)}`) } catch { /* best effort */ }
        return 1
      }
      const end = await run(job, deps2, env, j => writeJson(f, j))
      try { logLine(l2.common, `job ${gen} ${end.state} ${shiftLine(end)}`) } catch { /* best effort */ }
      try { unlinkSync(join(sd2, 'jobs', `${gen}.launch.${process.platform === 'win32' ? 'cmd' : 'sh'}`)) } catch { /* none */ }
      if (end.save_error) { stderr(end.result + '\n'); return 1 }
      return 0
    }
    // DESIGN 11: the owner's word turns the orchestrator on for one pool - named tickets or one run
    case 'orchestrate': {
      const f = join(sd, 'orchestrate.json'), [sub, ...ids] = parse(rest).pos
      const bad = m => { stderr(`shift: ${m}\n`); return 2 }
      const cur = readJson(f)
      const save = x => { withOrchLock(sd, () => writeJson(f, x)); logLine(loc.common, `orchestrate ${sub} ${x.pool.run ?? x.pool.tickets.join(' ')}`) }
      // D7: only the ticket-pool subs take ticket ids; `lead @code` / `lead -` / `switch @code`
      // carry a code (or `-`) and reach their own handler below.
      if (['on', 'add', 'drop'].includes(sub)) {
        for (const t of ids) if (!TICKET_RE.test(t)) return bad(`bad ticket id ${t}`)
      }
      switch (sub) {
        case 'on': {
          if (ids.length && o.run !== undefined) return bad('name the tickets or --run RUN-x, not both - one pool per repo')
          if (!ids.length && o.run === undefined) return bad('name the tickets or --run RUN-x')
          if (o.run !== undefined) {
            if (!RUN_RE.test(o.run)) return bad('bad --run (RUN-nnnn)')
            const relay = deps.relay ?? (a => relayReal(a, env, loc.main))
            const st = relay([o.run, 'status']), cs = relay([o.run, 'chain', 'status'])
            if (st.code !== 0 || cs.code !== 0) return bad(`${o.run}: ${firstLine(st.code !== 0 ? st : cs)}`)
            if (!/^## Chain$/m.test(cs.out)) return bad(`${o.run} has no ## Chain - plan its chain first`)
            const runOwner = /^owner: (\S+)/m.exec(st.out)?.[1] ?? '-'
            const w = who(), me = deps.owner ?? ownerFileOf(loc.main, { code: w.code, sid: w.sid })
            if (runOwner !== '-' && runOwner !== me) return bad(`${o.run} belongs to ${runOwner}`)
            save({ v: 1, pool: { run: o.run }, assigned: {}, quota: {}, at: new Date().toISOString() })
          } else save({ v: 1, pool: { tickets: [...new Set(ids)] }, assigned: {}, quota: {}, at: new Date().toISOString() })
          say(`orchestrate: on - ${o.run ?? [...new Set(ids)].join(' ')}`)
          return 0
        }
        case 'add': case 'drop': {
          if (!cur?.pool?.tickets) return bad('no ticket pool - orchestrate on <IDs> first (add|drop is for a ticket pool)')
          if (!ids.length) return bad(`orchestrate ${sub} <IDs>`)
          // read-modify-write under the orchestrate lock, so a tick's write cannot drop it
          const pool = withOrchLock(sd, () => {
            const c = readJson(f)
            if (!c?.pool?.tickets) return null
            const p = sub === 'add' ? [...new Set([...c.pool.tickets, ...ids])] : c.pool.tickets.filter(t => !ids.includes(t))
            writeJson(f, { ...c, pool: { tickets: p } }); return p
          })
          if (!pool) return bad('no ticket pool - orchestrate on <IDs> first (add|drop is for a ticket pool)')
          logLine(loc.common, `orchestrate ${sub} ${pool.join(' ')}`)
          say(`orchestrate: pool ${pool.join(' ') || '(empty)'}`)
          return 0
        }
        case 'off': rmSync(f, { force: true }); logLine(loc.common, 'orchestrate off'); say('orchestrate: off'); return 0
        case 'lead': case 'switch': {
          const raw = ids[0]
          if (!cur?.pool) return bad('no pool - orchestrate on <IDs | --run RUN-x> first')
          if (sub === 'lead' && raw === '-') {                 // clear the pin -> auto election
            const old = cur.lead
            withOrchLock(sd, () => { const c = readJson(f); if (c) writeJson(f, { ...c, lead: null, lead_by: null, lead_at: null, fallback: null }) })
            logLine(loc.common, `orchestrate lead - (cleared${old ? ' @' + old : ''})`)
            say('orchestrate: lead cleared - auto lowest-code election'); return 0
          }
          const code = String(raw ?? '').replace(/^@/, '')
          if (!P.CODE_RE.test(code)) return bad('usage: orchestrate lead @<code> | lead - | switch @<code>')
          // validate: a LIVE participant of THIS owner on a discovered profile (the shift law) -
          // never pin another owner's session, never pin a stale/absent one.
          const w = who(); if (!w.code) return bad('no session code')
          const owner = deps.owner ?? ownerFileOf(loc.main, { code: w.code, sid: w.sid })
          const staleS = (() => { try { return P.readConfig(loc.peers, { main: loc.main }).stale_after_s } catch { return P.DEFAULTS.stale_after_s } })()
          const live = deps.livePeers ? deps.livePeers() : P.livePeers(loc.peers, Date.now(), staleS).map(r => ({ ...r, owner: ownerFileOf(loc.main, r) }))
          const parts = participants(live, w.code, owner, discover(home))
          if (!parts.some(p => p.code === code)) {
            const other = live.find(r => r.code === code)
            return bad(other && other.owner !== owner ? `@${code} is another owner's session` : `@${code} is not a live participant of the pool`)
          }
          const old = cur.lead ?? null
          withOrchLock(sd, () => { const c = readJson(f); if (c) writeJson(f, { ...c, lead: code, lead_by: '@' + w.code, lead_at: new Date().toISOString(), fallback: null }) })
          logLine(loc.common, sub === 'switch' ? `orchestrate lead switched ${old ? '@' + old : '-'} -> @${code} by @${w.code}` : `orchestrate lead pinned @${code} by @${w.code}`)
          say(`orchestrate: lead @${code} (pinned by @${w.code})`); return 0
        }
        case 'status': {
          if (!cur?.pool) { say('orchestrate: off'); return 0 }
          say(`orchestrate: on - pool: ${cur.pool.run ?? cur.pool.tickets.join(' ')}`)
          const seen = cur.seen ?? {}
          // the lead line: a fallback shows the route-around; else a pin; else the auto lowest code.
          if (cur.fallback) say(`  lead: @${cur.fallback.to} (auto; pin @${cur.fallback.pin} unavailable - ${cur.fallback.reason})`)
          else if (cur.lead) say(`  lead: @${cur.lead} (pinned by owner)`)
          else { const first = Object.keys(seen).sort()[0]; say(`  lead: ${first ? '@' + first : '-'} (auto lowest-code)`) }
          for (const [code, s] of Object.entries(seen)) {
            const a = Object.entries(cur.assigned ?? {}).find(([, v]) => v.to === code)
            say(`  @${code} | ${s.cli} | ${String(s.profile).split('/').pop()} | 7d ${s.h7 ?? '-'}% 5h ${s.h5 ?? '-'}% | ${a ? a[0] : 'idle'}`)
          }
          for (const [k, v] of Object.entries(cur.assigned ?? {})) say(`  ${k} -> @${v.to} at ${v.at}`)
          return 0
        }
        default: return bad('usage: orchestrate on [IDs | --run RUN-x] | add IDs | drop IDs | lead @code | lead - | switch @code | off | status')
      }
    }
    // Stop-hook tick (peers-hook.sh): silent unless it assigned something; any failure silent
    case 'tick': {
      try {
        const f = join(sd, 'orchestrate.json')
        if (!existsSync(f)) return 0
        const stamp = join(sd, 'tick.stamp'), w = who()
        if (!w.code) { writeFileSync(stamp, ''); return 0 }
        const staleS = (() => { try { return P.readConfig(loc.peers, { main: loc.main }).stale_after_s } catch { return P.DEFAULTS.stale_after_s } })()
        const profiles = discover(home)
        const lines = await tick({
          me: w.code, owner: ownerFileOf(loc.main, { code: w.code, sid: w.sid }), teamFile: existsSync(join(loc.main, '.skillator', 'team.md')),
          now: () => Date.now(),
          stampAge: () => { try { return Date.now() - statSync(stamp).mtimeMs } catch { return null } },
          touchStamp: () => writeFileSync(stamp, new Date().toISOString() + '\n'),
          live: () => P.livePeers(loc.peers, Date.now(), staleS).map(r => ({ ...r, owner: ownerFileOf(loc.main, r) })),
          profiles: () => profiles,
          readProfile: p => quotaRead(p, { base: env }),
          readOrch: () => readJson(f), writeOrch: x => withOrchLock(sd, () => { const m = mergeOrch(readJson(f), x); if (m) writeJson(f, m) }),
          board: () => { try { return readFileSync(join(loc.main, 'TICKETS.md'), 'utf8') } catch { return '' } },
          ticketMeta: a => script(TM, a, { ...env, SKILLATOR_SESSION: '@' + w.code }, loc.main),
          sendPeer: (to, kind, m) => realDeps({ repo: loc.main, from: w.code, gen: 'tick' }, { env, home }).sendPeer(to, kind, m),
          relay: deps.relay ?? (a => relayReal(a, { ...env, SKILLATOR_SESSION: '@' + w.code }, loc.main)),
          log: l => logLine(loc.common, l),
        }, maxPct(env))
        for (const l of lines) say(l)
      } catch { /* a tick never fails a hook */ }
      return 0
    }
    default:
      stderr('usage: shift.mjs on | off [--by who] | status | doctor | go --handoff <md> [--run RUN-x] [--ticket ID]... [--live-only] [--to @code] | orchestrate on [IDs | --run RUN-x]|add|drop|off|status | tick | worker <repo> <gen>\n')
      return 2
  }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  main(process.argv.slice(2)).then(c => { process.exitCode = c }, e => { process.stderr.write(`shift: ${e?.message ?? e}\n`); process.exitCode = 2 })
}
