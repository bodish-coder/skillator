// F279 T7 (DESIGN 11, 11b): the orchestrator. Stateless election (lowest live code among the
// owner's own sessions), then - on the orchestrator only - ticket-pool assignment through
// ticket-meta and Relay-run stage assignment through relay-morpheus `chain assign|unassign`.
// It never dispatches, merges or lands a stage, never moves a worked ticket, never assigns
// outside the owner's pool or to another owner's session. Its peer messages are fixed text.
import { profileKey } from './sequence.mjs'
import { headroom } from './quota.mjs'

export const TICK_MS = 120e3
const QUOTA_TTL_MS = 10 * 60e3
const STALE_MIN = 20
const TICKET_RE = /^[A-Z]{1,3}\d{1,6}$/
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const firstLine = r => String(r?.err || r?.out || `exit ${r?.code}`).trim().split(/\r?\n/)[0]

export function elect(parts) {
  return parts.length ? parts.map(p => p.code).sort(byCode)[0] : null
}

// live records (with `owner` from the verified owner file) of this owner, on a discovered profile
export function participants(live, me, owner, profiles) {
  if (!/^@[A-Za-z0-9_.-]+$/.test(String(owner))) return []
  const keys = new Set(profiles.map(p => profileKey(p.dir)))
  return live.filter(r => r.state === 'live' && r.owner === owner && r.profile_dir && keys.has(profileKey(r.profile_dir)))
}

// TICKETS.md rows -> { id: { box, owner, working } }
export function parseBoard(text) {
  const out = {}
  for (const l of String(text).split(/\r?\n/)) {
    const m = /^- \[(.)\] ([A-Z]{1,3}\d{1,6}) /.exec(l)
    if (!m) continue
    out[m[2]] = { box: m[1], owner: /\[owner: (@[^\]\s]+)\]/.exec(l)?.[1] ?? null, working: /\[working: @?([^\]\s]+)\]/.exec(l)?.[1] ?? null }
  }
  return out
}

const quotaMap = quota => new Map(Object.entries(quota).map(([d, q]) => [profileKey(d), q]))
// idle targets by headroom (>= 0), most first, ties lowest code
function targets(parts, quota, max, busy) {
  const qm = quotaMap(quota)
  return parts
    .filter(p => p.ticket == null && !busy(p.code))
    .map(p => ({ p, h: headroom(qm.get(profileKey(p.profile_dir)), max) }))
    .filter(x => x.h !== null && x.h >= 0)
    .sort((a, b) => b.h - a.h || byCode(a.p.code, b.p.code))
    .map(x => x.p.code)
}

export function plan(pool, board, parts, quota, max, assigned = {}) {
  const owner = parts[0]?.owner ?? null
  const working = new Set(Object.values(board).map(r => r.working).filter(Boolean))
  const free = targets(parts, quota, max, c => working.has(c))
  const out = []
  for (const id of [...new Set(pool)]) {
    if (!free.length) break
    const r = board[id]
    if (!r || id in assigned || r.box !== ' ' || r.working || (r.owner && r.owner !== owner)) continue
    out.push({ id, to: free.shift() })
  }
  return out
}

export function planRun(nextLines, assignedNow, parts, quota, max, driver, board = {}) {
  const has = new Set([...Object.values(assignedNow), ...Object.values(board).map(r => r.working).filter(Boolean)])
  const free = targets(parts.filter(p => p.code !== driver), quota, max, c => has.has(c))
  const out = []
  for (const l of nextLines) {
    const m = /^NEXT (\d+)\b/.exec(l)
    if (!m || !free.length || m[1] in assignedNow) continue
    out.push({ stage: +m[1], to: free.shift() })
  }
  return out
}

// relay `status` + `chain status` text -> { driver, assigned: {stage: code}, rows: {stage: {state, hb}} }
export function readRun(text) {
  const res = { driver: null, assigned: {}, rows: {}, owner: null }
  let cs = null
  for (const l of String(text).split(/\r?\n/)) {
    let m
    if ((m = /^owner: (\S+)/.exec(l))) res.owner = m[1]
    else if ((m = /^\| *(\d+) *\|[^|]*\|([^|]*)\|[^|]*\|([^|]*)\|/.exec(l))) res.rows[+m[1]] = { state: m[2].trim(), hb: m[3].trim() }
    else if ((m = /^driver: (\S+)/.exec(l))) res.driver = m[1] === '-' ? null : m[1].replace(/^@/, '')
    else if ((m = /^### [A-Z0-9]{4} - stage (\d+) - /.exec(l))) cs = +m[1]
    else if (/^#/.test(l) || l === 'prompt: |') cs = null
    else if (cs !== null && (m = /^assigned: @(\S+)/.exec(l))) res.assigned[cs] = m[1]
  }
  return res
}

// stale: the assignee is not live, and (if dispatched) its stage heartbeat is older than 20 min
export function staleAssignments(statusText, live, now) {
  const r = readRun(statusText), codes = new Set(live.map(x => x.code))
  const out = []
  for (const [s, code] of Object.entries(r.assigned)) {
    if (codes.has(code)) continue
    const row = r.rows[s]
    if (['x', '>', '-'].includes(row?.state)) continue   // landed or closed: nothing to take back
    if (row?.state === '~') {
      const t = Date.parse(row.hb.replace(/Z$/, ':00Z'))
      if (Number.isFinite(t) && now - t < STALE_MIN * 60e3) continue
    }
    out.push(+s)
  }
  return out
}

// relay-morpheus.sh argv -> relay-morpheus.ps1 flags (kind 'ps1'); sh argv unchanged
export function relayArgv(args, kind) {
  if (kind !== 'ps1') return [...args]
  const [id, mode, ...rest] = args
  const out = ['-Id', id, '-Mode', mode]
  if (mode === 'chain') out.push('-Action', rest.shift())
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (/^\d+$/.test(a)) out.push('-N', a)
    else if (a === '--assignable' || a === '--all') out.push('-' + a[2].toUpperCase() + a.slice(3))
    else if (/^--[a-z]+$/.test(a)) out.push('-' + a[2].toUpperCase() + a.slice(3), rest[++i])
    else throw new Error(`relay: unexpected argument ${a}`)
  }
  return out
}

async function quotaFor(parts, deps, orch) {
  const cache = orch.quota ?? {}, now = deps.now(), out = {}
  const byKey = new Map(deps.profiles().map(p => [profileKey(p.dir), p]))
  for (const p of parts) {
    const k = profileKey(p.profile_dir)
    if (k in out) continue
    const c = cache[k]
    if (c && now - c.at < QUOTA_TTL_MS) { out[k] = c.q; continue }
    const q = await deps.readProfile(byKey.get(k))
    cache[k] = { q, at: now }; out[k] = q
  }
  orch.quota = cache
  return out
}

// driver: after a successful `chain assign` the assigner is the chain's driver (assign sets it)
const stageText = (me, run, n, to, driver) => `orchestrator @${me}: ${run} stage ${n} is assigned to you. Check: relay-morpheus.sh ${run} chain status. Start: relay-morpheus.sh ${run} chain dispatch ${n} --driver @${to} (it works in its own stage worktree). When committed: send @${driver ?? me} reply --re <this id> --text "stage ${n} ready <sha>".`

// The tick owns `assigned` and `quota` only; the pool stays what the file holds now (a
// concurrent `orchestrate add|drop|off` wins). null: the file is gone - write nothing.
export function mergeOrch(cur, mine) {
  if (!cur?.pool) return null
  return { ...cur, assigned: { ...(cur.assigned ?? {}), ...(mine.assigned ?? {}) }, quota: mine.quota ?? cur.quota ?? {} }
}

// One tick. Returns the lines to print (empty = silent). Rate-limited by the tick stamp.
export async function tick(deps, max = 85) {
  const age = deps.stampAge()
  if (age !== null && age < TICK_MS) return []
  deps.touchStamp()
  const orch = deps.readOrch()
  if (!orch?.pool) return []
  const live = deps.live()
  const parts = participants(live, deps.me, deps.owner, deps.profiles())
  if (elect(parts) !== deps.me) return []
  orch.assigned ??= {}
  const quota = await quotaFor(parts, deps, orch)
  const lines = []
  if (orch.pool.tickets) {
    const board = parseBoard(deps.board())
    for (const { id, to } of plan(orch.pool.tickets.filter(t => TICKET_RE.test(t)), board, parts, quota, max, orch.assigned)) {
      const steps = [...(board[id].owner || !deps.teamFile ? [] : [['claim', id]]), ['start', id], ['handoff', id, to]]
      const bad = steps.find(a => deps.ticketMeta(a).code !== 0)
      if (bad) { deps.log(`orchestrate: ${bad[0]} ${id} refused - skipped`); continue }
      deps.sendPeer('@' + to, 'handoff', { ticket: id, text: `orchestrator @${deps.me}: ${id} is on your queue ([working: @${to}]); start with ticket-meta start ${id}` })
      orch.assigned[id] = { to, at: new Date(deps.now()).toISOString() }
      lines.push(`orchestrate: ${id} -> @${to}`)
    }
  } else if (orch.pool.run) {
    const run = orch.pool.run
    const next = deps.relay([run, 'chain', 'next', '--assignable'])
    const st = deps.relay([run, 'status']), cs = deps.relay([run, 'chain', 'status'])
    if (next.code !== 0 || st.code !== 0 || cs.code !== 0) { deps.log(`orchestrate: ${run} unreadable: ${firstLine([next, st, cs].find(r => r.code !== 0))}`); deps.writeOrch({ assigned: orch.assigned, quota: orch.quota }); return lines }
    const text = st.out + '\n' + cs.out, r = readRun(text)
    if (r.owner && r.owner !== '-' && r.owner !== deps.owner) { deps.log(`orchestrate: ${run} belongs to ${r.owner} - skipped`); deps.writeOrch({ assigned: orch.assigned, quota: orch.quota }); return lines }
    const assignedNow = { ...r.assigned }
    for (const s of staleAssignments(text, live, deps.now())) {
      const u = deps.relay([run, 'chain', 'unassign', String(s), '--by', '@' + deps.me, '--why', 'stale'])
      if (u.code === 0) lines.push(`orchestrate: ${run} stage ${s} unassigned from @${assignedNow[s]} (stale)`)
      // assignable again next tick (it reads as failed or pending then); not handed out in this one
    }
    for (const { stage, to } of planRun(next.out.split(/\r?\n/), assignedNow, parts, quota, max, r.driver, parseBoard(deps.board()))) {
      const a = deps.relay([run, 'chain', 'assign', String(stage), '--to', '@' + to, '--by', '@' + deps.me])
      if (a.code !== 0) { deps.log(`orchestrate: assign ${run} stage ${stage} refused: ${firstLine(a)} - skipped`); continue }
      deps.sendPeer('@' + to, 'note', { text: stageText(deps.me, run, stage, to, deps.me) })
      orch.assigned[`${run}:${stage}`] = { to, at: new Date(deps.now()).toISOString() }
      lines.push(`orchestrate: ${run} stage ${stage} -> @${to}`)
    }
  }
  deps.writeOrch({ assigned: orch.assigned, quota: orch.quota })
  return lines
}
