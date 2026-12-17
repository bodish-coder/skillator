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

// F306a: orchestrate.json's owner-pinned lead resolved against the live participants + their
// headroom. Returns the effective orchestrator and, on fallback, why. The pin is NOT mutated here:
// an absent/null pin reads as pure auto election (lowest live code), so an old file is unchanged.
// stale and gone collapse to reason 'gone' (the live set has already dropped stale records - R1).
export function leadOf(orch, parts, quota, max) {
  const auto = elect(parts)                                  // lowest live code, or null
  const pin = orch?.lead ?? null
  if (!pin) return { code: auto, pinned: false, reason: null, pin: null, to: auto }
  const p = parts.find(x => x.code === pin)
  if (!p) return { code: auto, pinned: true, reason: 'gone', pin, to: auto }   // not live/stale
  const h = headroom(quotaMap(quota).get(profileKey(p.profile_dir)), max)
  if (h === null || h < 0) return { code: auto, pinned: true, reason: `usage ${h === null ? '?' : max - h}%`, pin, to: auto }
  return { code: pin, pinned: true, reason: null, pin, to: pin }               // pin leads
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

// The tick owns `assigned`, `quota`, `seen` and `fallback`; the pool and the owner-pinned
// `lead`/`lead_by`/`lead_at` stay what the file holds now (carried through by `...cur`, so a
// concurrent `orchestrate add|drop|off|lead` wins). `fallback` is only touched when the caller
// sends it (the effective lead). null: the file is gone - write nothing.
export function mergeOrch(cur, mine) {
  if (!cur?.pool) return null
  return {
    ...cur,
    assigned: { ...(cur.assigned ?? {}), ...(mine.assigned ?? {}) },
    quota: mine.quota ?? cur.quota ?? {},
    seen: mine.seen ?? cur.seen ?? {},
    ...(mine.fallback !== undefined ? { fallback: mine.fallback } : {}),
  }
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
  orch.assigned ??= {}
  const quota = await quotaFor(parts, deps, orch)          // quota is needed before the pin decision
  const lead = leadOf(orch, parts, quota, max)
  // write the pool snapshot every tick (code -> cli/profile/headroom) so status + the pane agree
  // without re-deriving quota. quota record = { five, seven, known }, five/seven are USED % (quota.mjs);
  // per-window headroom = max - used, or null when the window/quota is unknown.
  const qm = quotaMap(quota)
  const seen = Object.fromEntries(parts.map(p => {
    const q = qm.get(profileKey(p.profile_dir))
    const hd = w => (q && q.known && q[w] !== null && q[w] !== undefined ? max - q[w] : null)
    return [p.code, { cli: p.host, profile: profileKey(p.profile_dir), h7: hd('seven'), h5: hd('five'), at: new Date(deps.now()).toISOString() }]
  }))
  if (lead.code !== deps.me) { deps.writeOrch({ assigned: orch.assigned, quota: orch.quota, seen }); return [] }
  const lines = []
  if (lead.pinned && lead.reason) {                        // the effective (auto) lead is me; the pin fell back
    const note = { pin: lead.pin, to: lead.code, reason: lead.reason, at: new Date(deps.now()).toISOString() }
    const prev = orch.fallback
    if (!prev || prev.pin !== note.pin || prev.to !== note.to || prev.reason !== note.reason) {
      const line = `orchestrate: lead @${lead.pin} unavailable (${lead.reason}) -> auto @${lead.code}`
      deps.log(line); lines.push(line)                     // the hook prints returned lines (= the toast)
    }
    orch.fallback = note
  } else orch.fallback = null                              // the pin is leading (or there is none): clear the marker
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
    if (next.code !== 0 || st.code !== 0 || cs.code !== 0) { deps.log(`orchestrate: ${run} unreadable: ${firstLine([next, st, cs].find(r => r.code !== 0))}`); deps.writeOrch({ assigned: orch.assigned, quota: orch.quota, seen, fallback: orch.fallback }); return lines }
    const text = st.out + '\n' + cs.out, r = readRun(text)
    if (r.owner && r.owner !== '-' && r.owner !== deps.owner) { deps.log(`orchestrate: ${run} belongs to ${r.owner} - skipped`); deps.writeOrch({ assigned: orch.assigned, quota: orch.quota, seen, fallback: orch.fallback }); return lines }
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
  deps.writeOrch({ assigned: orch.assigned, quota: orch.quota, seen, fallback: orch.fallback })
  return lines
}
