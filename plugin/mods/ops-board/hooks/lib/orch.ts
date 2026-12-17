import type { PeerLive } from '../../types'
import type { Line } from './healthlines'
import type { Seg } from './bandlines'
import { cells, prefix } from './cells'

// F306b: the ops-board Orchestrator tab - shift-cortana's manual orchestrator as the board
// sees it, read-only. shift.mjs writes <common git dir>/skillator/shift-cortana/orchestrate.json
// each tick: the pool, the owner-pinned `lead`/`lead_by`, a `seen` snapshot (code -> cli/profile/
// headroom), the ticket/stage `assigned` map and a `fallback` marker. This module parses that file
// and joins its `seen` snapshot to the live peer rows (lib/peers.ts) - who is present now and who
// is listening.
//
// The parsing, validation, stripping and election order are COPIED from
// skills/shift-cortana/scripts/orchestrate.mjs (leadOf's lowest-live-code election, the seen /
// fallback shapes) and shift.mjs (the lead / pool writers, RUN_RE/TICKET_RE) - never imported:
// the mod ships apart from the skill. Keep the two in step. The board is not a session: it never
// writes, arms or clears orchestrate.json; the owner's press shells a fixed shift.mjs command.
// Codes, reasons, profiles and pool ids are data: parsed only after validation, controls out.

// seen within this many seconds => "listening"; else "idle - acts on next turn" (well under the
// peer channel's stale window, so an idle participant is still live but not attentive).
export const LISTEN_WINDOW_S = 90
export const ORCH_READ_MAX = 1 * 1024 * 1024   // a file larger than this is not parsed

// Controls, format (bidi, zero-width, the tag block), private use, unassigned, the separators.
const CTRL = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/gu
const CTRL1 = new RegExp(CTRL.source, 'u')
const CODE_RE = /^(?=.{3,32}$)[a-z0-9_]+-[a-z0-9_-]+$/
const HANDLE_RE = /^@[A-Za-z0-9_.-]{1,64}$/
const TICKET_RE = /^[A-Z]{1,3}\d{1,6}[a-z]?$/
const RUN_RE = /^RUN-\d{4,}$/
const HOST_NAMES = ['claude', 'codex', 'agy', 'cursor', 'pi', 'opencode', 'gemini', 'other']
const TS_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/
const PROFILE_MAX = 300
const REASON_MAX = 120
const KEY_MAX = 64

export type OrchPool = { kind: 'tickets'; ids: string[] } | { kind: 'run'; id: string }
export type OrchSeen = { cli: string; profile: string; h7: number | null; h5: number | null; at: string | null }
export type OrchFallback = { pin: string; to: string; reason: string }
// The file as read and validated. pool === null => the orchestrator is off (no pool).
export type OrchParsed = {
  pool: OrchPool | null
  lead: string | null            // the owner-pinned participant code (no @), kept across a fallback
  leadBy: string | null          // who pinned it (a handle)
  fallback: OrchFallback | null  // the route-around marker when the pin is unavailable
  seen: Record<string, OrchSeen> // code -> the tick's snapshot
  assigned: Record<string, string> // ticket id / `RUN:stage` -> the assignee code
}
// The effective lead: `code` leads now; `pin` is the raw owner pin (kept even while it falls back).
export type OrchLead = { code: string | null; pinned: boolean; pin: string | null; by: string | null; fallback: OrchFallback | null }
export type OrchRow = {
  code: string; cli: string; profile: string; h7: number | null; h5: number | null
  lastSeen: string | null; assignment: string | null; listening: boolean; isLead: boolean
}
export type OrchView = { pool: OrchPool | null; lead: OrchLead; rows: OrchRow[] } | null   // null => no pool file

export type OrchLine = Line & { code?: string; isLead?: boolean; pinExists?: boolean }

const codeOf = (v: unknown): string | null => (typeof v === 'string' && CODE_RE.test(v) ? v : null)
const handleOf = (v: unknown): string | null => (typeof v === 'string' && HANDLE_RE.test(v) ? v : null)
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null)
const tsOrNull = (v: unknown): string | null => (typeof v === 'string' && TS_RE.test(v) ? v : null)
const boundStr = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length >= 1 && v.length <= max && !CTRL1.test(v) ? v : null)

function parsePool(v: unknown): OrchPool | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.run === 'string' && RUN_RE.test(o.run)) return { kind: 'run', id: o.run }
  if (Array.isArray(o.tickets)) {
    const ids = o.tickets.filter((t): t is string => typeof t === 'string' && TICKET_RE.test(t))
    if (ids.length) return { kind: 'tickets', ids }
  }
  return null
}

function parseFallback(v: unknown): OrchFallback | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const pin = codeOf(o.pin), to = codeOf(o.to)
  if (!pin || !to) return null
  return { pin, to, reason: boundStr(o.reason, REASON_MAX) ?? '?' }
}

function parseSeen(v: unknown): Record<string, OrchSeen> {
  const out: Record<string, OrchSeen> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!CODE_RE.test(k) || !raw || typeof raw !== 'object') continue
    const s = raw as Record<string, unknown>
    out[k] = {
      cli: typeof s.cli === 'string' && HOST_NAMES.includes(s.cli) ? s.cli : '?',
      profile: boundStr(s.profile, PROFILE_MAX) ?? '?',
      h7: numOrNull(s.h7), h5: numOrNull(s.h5), at: tsOrNull(s.at),
    }
  }
  return out
}

function parseAssigned(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    if (k.length < 1 || k.length > KEY_MAX || CTRL1.test(k)) continue
    const to = raw && typeof raw === 'object' ? codeOf((raw as Record<string, unknown>).to) : null
    if (to) out[k] = to
  }
  return out
}

// The orchestrate.json text (or null when the file is absent/too big) -> the validated shape, or
// null when it is not a JSON object. An old file with no lead reads as pure auto election.
export function parseOrch(text: string | null): OrchParsed | null {
  if (text === null) return null
  let x: Record<string, unknown>
  try { const v: unknown = JSON.parse(text); if (!v || typeof v !== 'object' || Array.isArray(v)) return null; x = v as Record<string, unknown> } catch { return null }
  return {
    pool: parsePool(x.pool),
    lead: codeOf(x.lead),
    leadBy: handleOf(x.lead_by),
    fallback: parseFallback(x.fallback),
    seen: parseSeen(x.seen),
    assigned: parseAssigned(x.assigned),
  }
}

// orchestrate.json sits beside the peer channel: <common>/skillator/shift-cortana/orchestrate.json
// (arm.mjs shiftDir). `inboxDir` is <common>/skillator (messagestab inboxDirSeen).
export function orchPath(inboxDir: string): string {
  return inboxDir.replace(/\\/g, '/').replace(/\/+$/, '') + '/shift-cortana/orchestrate.json'
}

// elect: the lowest live code (orchestrate.mjs elect), or null when no one is live.
const elect = (codes: string[]): string | null => (codes.length ? [...codes].sort()[0]! : null)

// The parsed file joined to the live peer rows. null when the orchestrator is off (no pool).
// The pin resolves exactly as the engine's leadOf: a fallback marker means the pin fell back and
// the auto lead (fallback.to) conducts; else a live pin leads; else the lowest live code.
export function orchView(parsed: OrchParsed | null, peersLive: PeerLive[], now: number): OrchView {
  if (!parsed || !parsed.pool) return null
  const liveCodes = peersLive.map(r => r.code)
  const auto = elect(liveCodes)
  let effective: string | null
  let pinnedChip = false
  if (parsed.fallback) effective = parsed.fallback.to                 // the pin fell back; auto conducts
  else if (parsed.lead && liveCodes.includes(parsed.lead)) { effective = parsed.lead; pinnedChip = true }
  else effective = auto                                               // no pin, or pin not yet live / no marker
  const lead: OrchLead = { code: effective, pinned: pinnedChip, pin: parsed.lead, by: pinnedChip ? parsed.leadBy : null, fallback: parsed.fallback }
  const rows: OrchRow[] = [...peersLive]
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
    .map(r => {
      const s = parsed.seen[r.code]
      const seenMs = r.lastSeen ? Date.parse(r.lastSeen) : NaN
      const assignment = Object.keys(parsed.assigned).find(k => parsed.assigned[k] === r.code) ?? null
      return {
        code: r.code,
        cli: s?.cli ?? r.host ?? '?',
        profile: s?.profile ?? '-',
        h7: s?.h7 ?? null, h5: s?.h5 ?? null,
        lastSeen: r.lastSeen ?? null,
        assignment,
        listening: Number.isFinite(seenMs) ? now - seenMs < LISTEN_WINDOW_S * 1000 : false,
        isLead: effective !== null && r.code === effective,
      }
    })
  return { pool: parsed.pool, lead, rows }
}

// --- drawing (pure, like lib/peers.ts peerTabLines) ---

const fit = (s: string, room: number) => (room <= 0 ? '' : cells(s) <= room ? s : prefix(s, Math.max(0, room - 3)) + '…')
const poolText = (p: OrchPool): string => (p.kind === 'run' ? 'run ' + p.id : 'tickets: ' + p.ids.join(' '))
const profileName = (p: string) => p.split('/').pop() || p
const ageS = (ts: string | null, now: number) => (ts ? Math.max(0, Math.floor((now - Date.parse(ts)) / 1000)) : 0)

// The lead chip: `lead @<code> pinned` when the owner's pin conducts, else `lead @<code> auto`.
export function chipText(lead: OrchLead): string {
  if (!lead.code) return 'lead -'
  return `lead @${lead.code} ${lead.pinned ? 'pinned' : 'auto'}`
}
// The route-around banner (warning colour): `lead @<pin> → @<to> (<reason>)`.
export const bannerText = (f: OrchFallback): string => `lead @${f.pin} \u2192 @${f.to} (${f.reason})`

// The tab's lines: a head (title · pool · chip), the fallback banner when present, then one row
// per live participant, each cut to `cols` (never wrapped). An idle row (last seen beyond the
// listen window) is drawn dim and its tail reads `idle - acts on next turn`.
export function orchTabLines(view: OrchView, cols: number, now: number): OrchLine[] {
  if (!view) return [{ key: 'orch:nopool', segs: [{ text: fit('No orchestrator pool - shift.mjs orchestrate on <IDs | --run RUN-x>', cols), dim: true }] }]
  const head = `Orchestrator`
  const poolStr = view.pool ? ' · ' + poolText(view.pool) : ''
  const chip = ' · ' + chipText(view.lead)
  const out: OrchLine[] = [{ key: 'orch:head', segs: [
    { text: fit(head, cols), bold: true },
    { text: fit(poolStr, Math.max(0, cols - cells(head))), dim: true },
    { text: fit(chip, Math.max(0, cols - cells(head) - cells(poolStr))) },
  ] }]
  if (view.lead.fallback) out.push({ key: 'orch:fallback', segs: [{ text: fit(bannerText(view.lead.fallback), cols), color: 'warning', bold: true }] })
  for (const r of view.rows) {
    const hd = (h: number | null) => (h === null ? '-' : String(h))
    const tail = r.listening ? 'listening' : 'idle - acts on next turn'
    const body = `  ${r.isLead ? '* ' : ''}@${r.code} · ${r.cli} · ${profileName(r.profile)} · 7d ${hd(r.h7)}% 5h ${hd(r.h5)}% · seen ${ageS(r.lastSeen, now)}s · ${r.assignment ?? 'idle'} · ${tail}`
    const segs: Seg[] = [{ text: fit(body, cols), dim: !r.listening }]
    out.push({ key: 'orch:row:' + r.code, segs, code: r.code, isLead: r.isLead, pinExists: view.lead.pin !== null })
  }
  if (!view.rows.length) out.push({ key: 'orch:none', segs: [{ text: fit('  no live participants', cols), dim: true }] })
  return out
}
