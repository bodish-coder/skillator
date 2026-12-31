// F245: the Connect flow's rules, shared by the mod (hooks/messagestab.tsx) and the ops app
// (ops/state.ts). Pure. Everything here came from teams-uhura's stdout or a Graph directory
// name: untrusted text - ids are checked, names are stripped of controls and cut. Nothing here
// ever holds a token: team.mjs never prints one.
import type { GraphView } from '../../types'
import { BROWSER_SIGNIN_PROMPT } from './graphsetup'

export type Pick = { id: string; name: string; kind?: string }
export type Inbound = 'view' | 'poll' | 'webhook'
export type Outbound = 'graph' | 'workflow'
export type Step = 'signin' | 'team' | 'channel' | 'modes' | 'working' | 'done' | 'failed'
export type Person = { name: string; email: string }
export type Connect = { step: Step; busy: string | null; admin: boolean; url: string | null; code: string | null; copied: boolean; opened: boolean
  teams: Pick[]; team: Pick | null; channels: Pick[]; channel: Pick | null; index: number
  inbound: Inbound; outbound: Outbound; linked: string[]; others: Person[]; pulled: number | null; notes: string[]; error: string | null; askAdmin: boolean; askLink: boolean
  scroll?: { step: Step; top: number }   // the terminal page's PgUp / PgDn: the first body line shown, for the step it was set on
  browser?: boolean
  appMode?: boolean }   // r4: the backfill is in app mode - Switch and sign in, or Cancel (nothing changed)

export const INBOUND: Inbound[] = ['view', 'poll', 'webhook']
export const OUTBOUND: Outbound[] = ['graph', 'workflow']
// Q-1 (owner): Graph inbound pulls when the board opens, on Messages and on p; "every minute" is a
// separate on/off toggle (off by default) - stored as inbound 'poll' (on) / 'view' (off).
export const INBOUND_LABEL: Record<Inbound, string> = { view: 'Graph, when the board is open', poll: 'Graph, when the board is open', webhook: 'Outgoing webhook (instant)' }
export const nextInbound = (i: Inbound): Inbound => (i === 'webhook' ? 'view' : 'webhook')
export const toggleMinute = (i: Inbound): Inbound => (i === 'poll' ? 'view' : i === 'view' ? 'poll' : i)
export const MINUTE_NOTE = `Microsoft's Teams API terms allow polling a resource once a day - every minute is your call.`
export const MINUTE_ON = `✓ every minute: on - ${MINUTE_NOTE}`
export const MINUTE_OFF = '✓ every minute: off - pulls when the board opens, on Messages, and on p'
export const MINUTE_NEEDS = 'every-minute pulls need Graph inbound - s, Connect Teams'
export const OUTBOUND_LABEL: Record<Outbound, string> = { graph: 'Graph, as you', workflow: 'Workflows webhook' }
export const ADMIN_NOT_YOU = 'If the admin is not you: graph signout, then Connect again.'
export const STEP_NO: Record<Step, number> = { signin: 1, team: 2, channel: 3, modes: 4, working: 5, done: 5, failed: 0 }
const STEP_NAME: Record<Step, string> = { signin: 'Sign in', team: 'Team', channel: 'Channel', modes: 'Modes', working: 'Connecting', done: 'Done', failed: 'Not connected' }

export const freshConnect = (): Connect => ({ step: 'signin', busy: 'Checking the Microsoft sign-in…', admin: false, url: null, code: null, copied: false, opened: false,
  teams: [], team: null, channels: [], channel: null, index: 0, inbound: 'view', outbound: 'graph', linked: [], others: [], pulled: null, notes: [], error: null, askAdmin: false, askLink: false })

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CHANNEL = /^19:[A-Za-z0-9_.=-]{1,200}@thread\.[a-z0-9]{1,20}$/i
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/
const tidy = (x: unknown, max = 80) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '')
const lastJson = (out: string): Record<string, unknown> | null => {
  try { const j = JSON.parse(out.trim().split(/\r?\n/).pop() ?? '') as unknown; return j && typeof j === 'object' && !Array.isArray(j) ? j as Record<string, unknown> : null } catch { return null }
}
const BAD = { ok: false as const, code: 'bad-output', why: 'unexpected output from teams-uhura' }
const refusal = (j: Record<string, unknown>) => ({ ok: false as const, code: tidy(j.code, 40) || 'error', why: tidy(j.why, 300) || 'refused' })

export type ListOut = { ok: true; items: Pick[]; more: number } | { ok: false; code: string; why: string }
export function parseList(out: string, key: 'teams' | 'channels'): ListOut {
  const j = lastJson(out)
  if (!j) return BAD
  if (j.result !== 'ok') return refusal(j)
  const idOk = key === 'teams' ? GUID : CHANNEL
  const items = (Array.isArray(j[key]) ? j[key] as Record<string, unknown>[] : [])
    .filter(x => x && typeof x.id === 'string' && idOk.test(x.id))
    .map(x => ({ id: x.id as string, name: tidy(x.name) || (x.id as string), ...(key === 'channels' && tidy(x.kind, 20) ? { kind: tidy(x.kind, 20) } : {}) }))
  return { ok: true, items, more: typeof j.more === 'number' ? j.more : 0 }
}

export type LinkOut = { ok: true; linked: string[]; others: Person[]; already: number; kept: number } | { ok: false; code: string; why: string }
export function parseLinked(out: string): LinkOut {
  const j = lastJson(out)
  if (!j) return BAD
  if (j.result !== 'ok') return refusal(j)
  const arr = (k: string) => (Array.isArray(j[k]) ? j[k] as Record<string, unknown>[] : [])
  return { ok: true,
    linked: arr('linked').map(x => tidy(x?.handle, 40)).filter(h => /^@[A-Za-z0-9_.-]+$/.test(h)),
    others: arr('others').map(x => ({ name: tidy(x?.name, 60), email: tidy(x?.email, 120).toLowerCase() })).filter(p => EMAIL.test(p.email)),
    already: typeof j.already === 'number' ? j.already : 0, kept: typeof j.kept === 'number' ? j.kept : 0 }
}

export function parsePull(out: string): { result: string | null; pulled: number; why: string | null } {
  const kv: Record<string, string> = Object.create(null)
  for (const l of out.split(/\r?\n/)) { const m = /^(result|pulled|why)=(.*)$/.exec(l); if (m) kv[m[1]!] = tidy(m[2], 300) }
  return { result: kv.result ?? null, pulled: /^\d+$/.test(kv.pulled ?? '') ? Number(kv.pulled) : 0, why: kv.why || null }
}

// policy: a refresh Conditional Access / MFA refused (50076 / 50079) - the cache is kept, a fresh sign-in passes it
export const needsSignin = (code: string) => code === 'not-signed-in' || code === 'consent' || code === 'policy'

// The plain words for a refused piece, and today's path for it.
export function fallback(piece: 'list' | 'members' | 'pull', code: string, why: string): string {
  const said = why || code
  if (piece === 'list') return `Your teams could not be listed (${said}). Paste the channel link instead: Graph backfill, Channel link, Save.`
  if (piece === 'members') return `Team members not read (${said}). Link senders by hand: node team.mjs link <id> <email> - the listener's log and the pull's dropped count name them.`
  return `Messages not read (${said}). A tenant admin can approve it once: Grant as admin. Or use the outgoing webhook: First-time setup.`
}

export const connectJson = (c: Connect): string =>
  JSON.stringify({ mode: 'delegated', teamId: c.team?.id ?? '', channelId: c.channel?.id ?? '', inbound: c.inbound, outbound: c.outbound })

// A handle for a one-press add: the email's local part, in the handle alphabet, unique.
export function handleFor(email: string, taken: string[]): string {
  const base = '@' + ((email.split('@')[0] ?? '').toLowerCase().replace(/\+.*$/, '').replace(/[^a-z0-9_.-]/g, '').replace(/^[.-]+|[.-]+$/g, '') || 'member')
  const used = new Set(taken.map(h => h.toLowerCase()))
  if (!used.has(base)) return base
  for (let n = 2; ; n++) if (!used.has(base + n)) return base + n
}

// F115: the letters of Connect Teams' actions (it has no text field); its teams, channels and people are list rows
export const CONNECT_KEYS: Record<string, string> = {
  'connect:switch': 'w', 'connect:keep': 'k', 'connect:copy': 'y', 'connect:open': 'o', 'connect:inbound': 'i', 'connect:minute': 't',
  'connect:outbound': 'u', 'connect:go': 'g', 'connect:admin': 'a', 'connect:done': 'd', 'connect:browser-setup': 'b', 'connect:link': 'l',
}

export type Row = { key: string; text: string; kind: 'title' | 'text' | 'action' | 'pick' | 'note' | 'error' }
// What both boards draw, in order. A row's key is the pane's element key and the terminal's hit id.
export function connectRows(c: Connect): Row[] {
  const head: Row = { key: 'connect:step', kind: 'title', text: c.step === 'failed' ? 'Not connected' : `Step ${STEP_NO[c.step]} of 5 · ${STEP_NAME[c.step]}${c.busy ? ' · ' + c.busy : ''}` }
  const rows: Row[] = [head]
  // Grant as admin: graph.mjs keeps whoever completes the code - an admin who is not the owner is then who
  // this machine runs as. Right under the step line, which the terminal page pins with it.
  if (c.step === 'signin' && c.admin) rows.push({ key: 'connect:admin-note', kind: 'note', text: ADMIN_NOT_YOU })
  if (c.step === 'signin' && c.appMode) {
    rows.push({ key: 'connect:app-note', kind: 'text', text: APP_MODE_ASK })
    rows.push({ key: 'connect:switch', kind: 'action', text: 'Switch and sign in' }, { key: 'connect:keep', kind: 'action', text: 'Cancel' })
  }
  if (c.step === 'signin' && c.browser) rows.push({ key: 'connect:browser', kind: 'text', text: BROWSER_SIGNIN_PROMPT })
  if (c.step === 'signin' && c.code) {
    rows.push({ key: 'connect:code', kind: 'text', text: `${c.opened ? 'Browser opened' : 'Open'} ${c.url ?? 'https://microsoft.com/devicelogin'} - enter the code ${c.code}${c.copied ? ' (copied)' : ''}` })
    rows.push({ key: 'connect:copy', kind: 'action', text: 'Copy the code' }, { key: 'connect:open', kind: 'action', text: 'Open the page again' })
    rows.push({ key: 'connect:note', kind: 'note', text: `Waiting for the sign-in… "Need admin approval" on the page? Esc, then Graph backfill: paste the channel link.` })
  }
  if (c.step === 'team' || c.step === 'channel') {
    const list = c.step === 'team' ? c.teams : c.channels
    for (const p of list) rows.push({ key: 'connect:pick:' + p.id, kind: 'pick', text: p.name + (p.kind && p.kind !== 'standard' ? ` (${p.kind})` : '') })
  }
  if (c.step === 'modes') {
    rows.push({ key: 'connect:inbound', kind: 'action', text: `Messages in   ${INBOUND_LABEL[c.inbound]}` })
    if (c.inbound !== 'webhook') rows.push({ key: 'connect:minute', kind: 'action', text: `Every minute  ${c.inbound === 'poll' ? '[x] on' : '[ ] off'}` })
    rows.push({ key: 'connect:outbound', kind: 'action', text: `Replies out   ${OUTBOUND_LABEL[c.outbound]}` })
    if (c.inbound === 'poll') rows.push({ key: 'connect:note', kind: 'note', text: MINUTE_NOTE })
    if (c.inbound === 'webhook' && c.channel?.kind && c.channel.kind !== 'standard') rows.push({ key: 'connect:note', kind: 'note', text: 'Outgoing webhooks do not work in private channels.' })
    rows.push({ key: 'connect:go', kind: 'action', text: 'Connect' })
  }
  if (c.step === 'done') {
    rows.push({ key: 'connect:summary', kind: 'text', text: `✓ ${c.team?.name ?? 'team'} / ${c.channel?.name ?? 'channel'} · linked ${c.linked.length ? c.linked.join(' ') : 'nobody new'}${c.pulled !== null ? ` · pulled ${c.pulled}` : ''}` })
    for (const [i, n] of c.notes.entries()) rows.push({ key: 'connect:note:' + i, kind: 'note', text: n })
    if (c.askAdmin) rows.push({ key: 'connect:admin', kind: 'action', text: 'Grant as admin' })
    for (const p of c.others) rows.push({ key: 'connect:add:' + p.email, kind: 'action', text: `add ${p.name || p.email} <${p.email}> to team.md` })
    rows.push({ key: 'connect:done', kind: 'action', text: 'Done' })
  }
  if (c.step === 'failed') {
    rows.push({ key: 'connect:error', kind: 'error', text: c.error ?? 'not connected' })
    if (/security defaults|530035/i.test(c.error ?? '')) rows.push({ key: 'connect:browser-setup', kind: 'action', text: 'Set up browser sign-in' })
    if (c.askLink) rows.push({ key: 'connect:link', kind: 'action', text: 'Paste the channel link' })
  }
  return rows
}

// The board's automatic pull: a toast only for news - messages pulled, or a reason not said yet.
export function autoPullToast(out: string, last: string | null): { toast: string | null; why: string | null } {
  const p = parsePull(out)
  if (p.result === 'pulled' && !p.why) return { toast: p.pulled > 0 ? `✓ Teams: pulled ${p.pulled}` : null, why: null }
  if (p.result === 'fresh' || p.result === 'off' || p.result === 'wait') return { toast: null, why: last }   // r3: a backoff wait is not news
  const why = p.why || p.result || 'no answer'
  return { toast: why === last ? null : `✗ Teams auto-pull: ${why}`, why }
}
// r3/r4: the backfill saved in app mode refuses a sign-in ('mode: …'); Connect asks before switching it to delegated
export const appModeRefusal = (code: string, why: string) => code === 'mode' && /^mode:/.test(why)
export const APP_MODE_ASK = 'Graph backfill is in app mode. Connect switches it to your own sign-in: this removes the saved app secret / certificate path and replaces the client id in teams.json.'
export const APP_TO_DELEGATED = 'Graph backfill switched to your own sign-in - the app secret / certificate path removed from teams.json, the client id replaced'
export const APP_MODE_KEPT = 'cancelled - nothing changed: the Graph backfill stays in app mode (its secret / certificate path and client id kept in teams.json)'
export const appSwitchFailed = (why: string) => `not switched to your own sign-in: ${why} - nothing removed from teams.json, the client id kept`
export const autoPulls = (v: GraphView | null, timer: boolean) => !!v && v.configured && (v.inbound === 'poll' || (!timer && v.inbound === 'view'))
