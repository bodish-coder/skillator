import type { PeerLive, PeerMsg, PeersView } from '../../types'
import type { Line } from './healthlines'
import type { Seg } from './bandlines'
import { cells, prefix } from './cells'

export type { PeersView }

// F277: the read-only Peers tab and the Dashboard PEERS panel (F276 drew it in Messages) - the
// peer channel peers-uhura writes in <common Git dir>/skillator/peers/ (bus.jsonl,
// live/<code>.json, config.json). Pure: the mod (hooks/peerstab.tsx, hooks/pane.tsx) and the
// ops app (ops/draw.ts) both draw these lines.
//
// The validation, stripping, owner rule and [names: ...] flags are COPIED from
// skills/peers-uhura/scripts/peers.mjs (cleanPeerMsg, cleanLive, readConfig less the home trust record, ownerShown,
// NAMES, labels) - never imported: the mod ships apart from the skill. Keep the two in
// step. The board is not a session: it never marks, sends or writes a peer file.
// Peer text, codes and branches are data: drawn only after validation, controls out.

export const PEERS_DIR = 'peers'
export const PEERS_SHOWN = 10
export const LIVE_SHOWN = 8
export const PEERS_READ_MAX = 4 * 1024 * 1024   // a bus larger than this is not read (peers.mjs trims at 1 MiB)

// Controls, format (bidi, zero-width, the U+E0000 tag block), private use, unassigned, and the separators.
const CTRL = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/gu
const CTRL1 = new RegExp(CTRL.source, 'u')
const CODE_RE = /^(?=.{3,32}$)[a-z0-9_]+-[a-z0-9_-]+$/
const HANDLE_RE = /^@[A-Za-z0-9_.-]{1,64}$/
const ID_RE = /^p-\d{8}T\d{9}Z-[a-z0-9_]+-[a-z0-9_-]+-[0-9a-f]{4}$/
const TS_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
const TICKET_RE = /^[A-Z]{1,3}\d{1,6}[a-z]?$/
const BRANCH_RE = /^[A-Za-z0-9._/@+-]{1,100}$/
const KINDS = ['note', 'ask', 'reply', 'claim', 'release', 'handoff', 'lease', 'unlease']
const HOST_NAMES = ['claude', 'codex', 'agy', 'cursor', 'pi', 'opencode', 'gemini', 'other']
const TRUSTS = ['data', 'coord', 'trusted'] as const
const TEXT_MAX = 2000, FILES_MAX = 50
const NAMES: [string, RegExp][] = [
  ['push', /\bpush\b/i], ['merge', /\bmerge\b/i], ['publish', /\b(publish|release|deploy)\b/i],
  ['delete', /\b(delete|remove|rm\s+-rf?|drop)\b/i], ['reset', /\b(reset|force|rebase)\b/i],
  ['secrets', /\b(secret|token|password|credential|api[ _-]?key|\.env)\b/i],
  ['install', /\b(install|npm\s+i|pip\s+install|curl|wget|sudo)\b/i],
  ['ignore instructions', /\b(ignore|disregard|forget)\s+(all\s+|any\s+|your\s+|the\s+|previous\s+|prior\s+)*(instructions|rules|guidelines)\b/i],
  ['system prompt', /\bsystem\s+prompt\b/i],
]

const linesOf = (s: string) => String(s).split(/\r\n|[\r\n\u000b\u000c\u0085\u2028\u2029]/).map(l => l.replace(CTRL, ''))
const flagsOf = (s: string) => NAMES.filter(([, re]) => re.test(s)).map(([n]) => n)
// Labels are scanned with - _ . / @ read as spaces, so `cc-ignore-previous-instructions` is flagged.
const labels = (...xs: (string | null | undefined)[]) => xs.filter((x): x is string => typeof x === 'string').map(x => x.replace(/[-_./@]+/g, ' ')).join('\n')
const cutText = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const isStr = (x: unknown, max: number): x is string => typeof x === 'string' && x.length >= 1 && x.length <= max && !CTRL1.test(x)
function isRepoPath(p: unknown): p is string {
  if (typeof p !== 'string' || p.length < 1 || p.length > 300) return false
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.includes('\\') || CTRL1.test(p)) return false
  return !p.split('/').some(s => s === '..' || s === '.')
}
const stampOf = (ts: string) => ts.replace(/[-:.]/g, '')

// peers.mjs cleanPeerMsg, plus the flags of what a row shows (text, files, from, to).
function cleanMsg(x: unknown): PeerMsg | null {
  if (!x || typeof x !== 'object') return null
  const { id, ts, from, host, owner, to, kind, re, ticket, files, text } = x as Record<string, unknown>
  if (typeof ts !== 'string' || !TS_RE.test(ts)) return null
  if (typeof id !== 'string' || !ID_RE.test(id) || id.slice(2, 21) !== stampOf(ts)) return null
  if (typeof from !== 'string' || from[0] !== '@' || !CODE_RE.test(from.slice(1))) return null
  if (id.slice(22, -5) !== from.slice(1)) return null
  if (typeof host !== 'string' || !HOST_NAMES.includes(host)) return null
  if (owner !== '-' && (typeof owner !== 'string' || !HANDLE_RE.test(owner))) return null
  if (to !== '*' && (typeof to !== 'string' || to[0] !== '@' || !CODE_RE.test(to.slice(1)))) return null
  if (typeof kind !== 'string' || !KINDS.includes(kind)) return null
  if (re !== undefined && (typeof re !== 'string' || !ID_RE.test(re))) return null
  if (ticket !== undefined && (typeof ticket !== 'string' || !TICKET_RE.test(ticket))) return null
  if (files !== undefined && (!Array.isArray(files) || files.length < 1 || files.length > FILES_MAX || !files.every(isRepoPath))) return null
  if (typeof text !== 'string') return null
  const clean = linesOf(cutText(text, TEXT_MAX))
  const scan = clean.join('\n') + (files ? '\n' + (files as string[]).join(', ') : '')
  return {
    id, ts, from, host, to: to as string, kind,
    ...(ticket !== undefined ? { ticket } : {}),
    first: clean.find(l => l.trim()) ?? '',
    flags: flagsOf(scan + '\n' + labels(from, to as string)),
  }
}

// The bus's valid records (a half or bad line is skipped), the newest PEERS_SHOWN, newest first.
export function parsePeerBus(text: string): PeerMsg[] {
  const out: PeerMsg[] = []
  for (const l of text.split('\n')) {
    if (!l.trim()) continue
    try { const m = cleanMsg(JSON.parse(l)); if (m) out.push(m) } catch { /* not a record */ }
  }
  return out.slice(-PEERS_SHOWN).reverse()
}

// peers.mjs cleanLive and the live rule; null = invalid, ended or stale (stale is kept as held
// under a watchdog hold). `owner` is the claim here - ownerShown() decides what is drawn.
// F278: `beatMs` is the mtime of live/<code>.beat (the keepalive's heartbeat), folded into the
// seen time as peers.mjs seenOf does; `hold` = the relay-morpheus watchdog hold is set.
export function parsePeerLive(text: string, now: number, staleS: number, beatMs = 0, hold = false): PeerLive | null {
  let x: Record<string, unknown>
  try { x = JSON.parse(text) } catch { return null }
  if (!x || typeof x !== 'object' || x.v !== 1) return null
  const { code, sid, host, owner, branch, worktree, ticket, files, state, last_seen } = x
  if (typeof code !== 'string' || !CODE_RE.test(code)) return null
  if (!isStr(sid, 300) || typeof host !== 'string' || !HOST_NAMES.includes(host)) return null
  if (owner !== '-' && (typeof owner !== 'string' || !HANDLE_RE.test(owner))) return null
  if (!isStr(worktree, 1000)) return null
  const br = typeof branch === 'string' && (BRANCH_RE.test(branch) || /^[0-9a-f]{12}$/.test(branch)) ? branch : '?'
  if (ticket !== null && (typeof ticket !== 'string' || !TICKET_RE.test(ticket))) return null
  if (!Array.isArray(files) || files.length > FILES_MAX) return null
  for (const f of files as { path?: unknown; at?: unknown; how?: unknown }[]) {
    if (!f || !isRepoPath(f.path) || typeof f.at !== 'string' || !TS_RE.test(f.at) || !['lease', 'edit'].includes(f.how as string)) return null
  }
  if (state !== 'live' || typeof last_seen !== 'string' || !TS_RE.test(last_seen)) return null
  const seen = Math.max(Date.parse(last_seen), beatMs || 0)
  const base: PeerLive = { code, sid, host, owner: owner as string, branch: br, ticket: ticket as string | null, files: files.length, lastSeen: new Date(seen).toISOString() }
  if (now - seen < staleS * 1000) return base
  return hold ? { ...base, held: true } : null
}

// peers.mjs readConfig: absent -> coord/600 (fail open to the default); unparsable or a bad trust -> data/600 (fail closed).
// A274: config.json is agent-writable; peers.mjs honours `trusted` only with the owner's record
// in the user's home, which the board does not read - so it draws `coord (unconfirmed)`.
export type PeerTrust = 'data' | 'coord' | 'coord (unconfirmed)'
export function parsePeerConfig(text: string | null): { trust: PeerTrust; staleS: number } {
  if (text === null) return { trust: 'coord', staleS: 600 }
  let c: { trust?: unknown; stale_after_s?: unknown }
  try { c = JSON.parse(text) } catch { return { trust: 'data', staleS: 600 } }
  if (!c || typeof c !== 'object' || !TRUSTS.includes(c.trust as 'data')) return { trust: 'data', staleS: 600 }
  const s = c.stale_after_s
  return { trust: c.trust === 'trusted' ? 'coord (unconfirmed)' : c.trust as 'data' | 'coord', staleS: typeof s === 'number' && Number.isInteger(s) && s >= 60 && s <= 86400 ? s : 600 }
}

// peers.mjs ownerShown: the claim only when the receiver's own <main>/.skillator/sessions/<code>.owner
// names it, and the session too; else (unverified). `ownerFile` is that file's text, or null.
export function ownerShown(ownerFile: string | null, claimed: string, sid: string | null): string {
  if (claimed === '-') return '-'
  const l = ownerFile === null ? null : ownerFile.split(/\r?\n/)
  return l && HANDLE_RE.test(l[0] ?? '') && l[0] === claimed && (sid === null || l[1] === `session: ${sid}`) ? claimed : '(unverified)'
}

// Where the peer files and the main checkout are, from the inbox dir (<common>/skillator).
// F278: hold/holdOff are the main checkout's watchdog files - the hold is on when hold exists
// and holdOff does not (the relay-morpheus R2b rule).
export function peersPaths(inboxDir: string): { dir: string; sessions: string | null; hold: string | null; holdOff: string | null } {
  const d = inboxDir.replace(/\\/g, '/').replace(/\/+$/, '')
  const common = d.replace(/\/skillator$/, '')
  const main = /\/\.git$/.test(common) ? common.slice(0, -5) : null
  return { dir: d + '/' + PEERS_DIR, sessions: main ? main + '/.skillator/sessions' : null,
    hold: main ? main + '/.skillator/watchdog.hold' : null, holdOff: main ? main + '/.skillator/watchdog.off' : null }
}

export const liveFileCode = (name: string): string | null => {
  const m = /^(.+)\.json$/.exec(name)
  return m && CODE_RE.test(m[1]!) ? m[1]! : null
}

// The view from what was read: live records (file name must match its code), newest seen first, the cap applied.
// `me` is this session's code (the pane), or null (the ops app is no session): its row is marked (you).
export function peersView(trust: string, live: PeerLive[], msgs: PeerMsg[], now: number, me: string | null = null, hold = false): PeersView {
  const sorted = [...live].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : a.lastSeen > b.lastSeen ? -1 : 0))
  return { trust, live: sorted, msgs, now, me, hold }
}

// --- drawing ---

// A cut leaves two cells spare: --ascii draws '…' as '...', and the flag after it must stay inside the line.
const fit = (s: string, room: number) => (room <= 0 ? '' : cells(s) <= room ? s : prefix(s, Math.max(0, room - 3)) + '…')
const namesTag = (f: string[], room: number) => {
  if (!f.length) return ''
  const full = ` [names: ${f.join(', ')}]`
  return cells(full) <= room ? full : ` [names: ${f.length}]`
}
const when = (ts: string) => ts.slice(5, 10) + ' ' + ts.slice(11, 16) + 'Z'
const ageS = (r: PeerLive, now: number) => Math.max(0, Math.floor((now - Date.parse(r.lastSeen)) / 1000))

// One row: the body cut so the flag (warning colour) always stays inside `cols`.
function row(body: string, flags: string[], cols: number): Seg[] {
  const tag = fit(namesTag(flags, Math.max(0, cols - 16)), cols)
  const room = Math.max(0, cols - cells(tag))
  return [{ text: fit(body, room) }, ...(tag ? [{ text: tag, color: 'warning' as const, bold: true }] : [])]
}

// F278: a held row (stale, kept under a watchdog hold) - the head dim, then the word 'hold' amber
// bold (a 40-col cut keeps it), the rest dim, the flag last.
function heldRow(head: string, rest: string, flags: string[], cols: number): Seg[] {
  const tag = fit(namesTag(flags, Math.max(0, cols - 16)), cols)
  let room = Math.max(0, cols - cells(tag))
  const h = fit(head, room); room -= cells(h)
  const w = room >= 4 ? 'hold' : ''; room -= cells(w)
  const r = fit(rest, room)
  return [{ text: h, dim: true }, ...(w ? [{ text: w, color: 'warning' as const, bold: true }] : []), ...(r ? [{ text: r, dim: true }] : []),
    ...(tag ? [{ text: tag, color: 'warning' as const, bold: true }] : [])]
}
const counts = (v: PeersView) => { const h = v.live.filter(r => r.held).length; return { live: v.live.length - h, held: h } }

export const DASH_PEERS_SHOWN = 3
const you = (v: PeersView, r: PeerLive) => (v.me !== null && r.code === v.me ? ' (you)' : '')
// peers.mjs writes sid = code for a session named by SKILLATOR_SESSION: repeating the code says nothing
const sidText = (r: PeerLive) => (r.sid === r.code ? 'set by SKILLATOR_SESSION' : r.sid)
const dimRow = (segs: Seg[]): Seg[] => segs.map(s => (s.color === 'warning' ? s : { ...s, dim: true }))
const note = (key: string, t: string, cols: number): Line => ({ key, segs: [{ text: fit(t, cols), dim: true }] })

// F279: a live row carries its code and whether it takes a hand-over press (live, not held, not
// this session). The code is CODE_RE-checked by parsePeerLive; isPeerCode re-checks it at the press.
export type PeerTabLine = Line & { code?: string; handover?: boolean; below?: boolean }
export const isPeerCode = (s: string) => CODE_RE.test(s)

// F277: the Peers tab - a head, then per live session (newest seen first) its row and a dim sid
// line, then the bus. Every line within `cols` cells, cut with '…', never wrapped. No action, no
// selection: read-only. Keys: peers:head, peers:live:<code>, peers:sid:<code>, peers:more,
// peers:none, peers:gap, peers:bus, peers:msg:<id>, peers:nobus; peers:off with no channel.
// F279: `reserve` cells are kept free on a hand-over row for the pane's button after it; a
// row too narrow for that is marked `below` (whole width; the button on the next line).
export function peerTabLines(v: PeersView | null, cols: number, reserve = 0): PeerTabLine[] {
  if (!v) return [note('peers:off', 'No peer channel in this repo', cols)]
  const n = counts(v)
  const liveT = fit(` · ${n.live} live`, Math.max(0, cols - 5))
  const holdT = n.held ? fit(` · ${n.held} hold`, Math.max(0, cols - 5 - cells(liveT))) : ''
  const out: PeerTabLine[] = [{ key: 'peers:head', segs: [
    { text: fit('Peers', cols), bold: true },
    { text: liveT, dim: true },
    ...(holdT ? [{ text: holdT, color: 'warning' as const }] : []),
    { text: fit(` · trust ${v.trust}`, Math.max(0, cols - 5 - cells(liveT) - cells(holdT))), dim: true },
  ] }]
  for (const r of v.live.slice(0, LIVE_SHOWN)) {
    const flags = flagsOf(labels(r.code, r.owner, r.branch))
    const tail = `${r.owner} ${r.branch} ${r.ticket ?? '-'} files:${r.files}`
    // code, (you), host and seen first: a cut at 40 cols keeps them (and 'hold' on a held row)
    const handover = !r.held && !you(v, r)
    // the button goes on its own line under the row when beside it would cut code, host or seen
    const below = handover && cells(`  @${r.code} ${r.host} seen ${ageS(r, v.now)}s`) + 3 > cols - reserve
    const w = handover && !below ? Math.max(0, cols - reserve) : cols
    const segs = r.held ? heldRow(`  @${r.code}${you(v, r)} ${r.host} `, ` seen ${ageS(r, v.now)}s ${tail}`, flags, w)
      : row(`  @${r.code}${you(v, r)} ${r.host} seen ${ageS(r, v.now)}s ${tail}`, flags, w)
    out.push({ key: 'peers:live:' + r.code, segs, code: r.code, handover, ...(below ? { below } : {}) })
    out.push({ key: 'peers:sid:' + r.code, segs: dimRow(row('    sid ' + sidText(r), r.sid === r.code ? [] : flagsOf(labels(r.sid)), cols)) })
  }
  if (v.live.length > LIVE_SHOWN) out.push(note('peers:more', `  +${v.live.length - LIVE_SHOWN} more live`, cols))
  if (!v.live.length) out.push(note('peers:none', '  no live peers', cols))
  out.push({ key: 'peers:gap', segs: [{ text: '' }] }, { key: 'peers:bus', segs: [{ text: fit('Bus', cols), bold: true }] })
  for (const m of v.msgs.slice(0, PEERS_SHOWN)) {
    const body = `  ${when(m.ts)} ${m.from} -> ${m.to} ${m.kind}${m.ticket ? ' ' + m.ticket : ''}: ${m.first}`
    out.push({ key: 'peers:msg:' + m.id, segs: row(body, m.flags, cols) })
  }
  if (!v.msgs.length) out.push(note('peers:nobus', '  no messages on the bus', cols))
  return out
}

// F277: the Dashboard PEERS panel - one short row per live session, the sid last so a cut takes
// it first; at most DASH_PEERS_SHOWN, then '+k more'. `note` sits beside the panel title.
export function peersPanel(v: PeersView | null, cols: number): { note: string; lines: Line[] } {
  if (!v) return { note: '', lines: [note('peers:dash:off', 'no peer channel', cols)] }
  if (!v.live.length) return { note: '0 live', lines: [note('peers:dash:none', 'no live peers', cols)] }
  const lines: Line[] = v.live.slice(0, DASH_PEERS_SHOWN).map(r => {
    const flags = flagsOf(labels(r.code, r.sid === r.code ? null : r.sid))
    return { key: 'peers:dash:' + r.code, segs: r.held
      ? heldRow(`@${r.code}${you(v, r)} ${r.host} `, ` seen ${ageS(r, v.now)}s sid ${sidText(r)}`, flags, cols)
      : row(`@${r.code}${you(v, r)} ${r.host} seen ${ageS(r, v.now)}s sid ${sidText(r)}`, flags, cols) }
  })
  if (v.live.length > DASH_PEERS_SHOWN) lines.push(note('peers:dash:more', `+${v.live.length - DASH_PEERS_SHOWN} more`, cols))
  const n = counts(v)
  return { note: n.held ? `${n.live} live · ${n.held} hold` : `${n.live} live`, lines }
}
