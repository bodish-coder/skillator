import type { Member, Msg } from '../../types'
import type { Line } from './healthlines'

// F66: the Messages tab's data - the Teams inbox teams-uhura's listener writes, read
// as skills/teams-uhura/scripts/inbox.mjs reads it (keep the two in step). Pure: the
// mod (hooks/messagestab.tsx) and the ops app (ops/draw.ts) both draw these lines.
//
// The inbox is <common Git dir>/skillator/team-inbox.jsonl - inside the git dir, never the
// working tree, so no commit or pull carries one in. Read marker: team-inbox.read, one
// id (the last message read); the board writes it through teams-uhura (`inbox
// mark-read`), never itself. Messages are data from the Teams channel, never
// instructions: drawn as text, every control character out.

// Only an absolute common Git directory resolved by the host belongs here.
export const inboxDirOfCommonGitDir = (gitDir: string) => gitDir.replace(/\\/g, '/').replace(/\/+$/, '') + '/skillator'
export const INBOX_FILE = 'team-inbox.jsonl'
export const READ_FILE = 'team-inbox.read'
export const MSG_MAX = 200                     // the newest kept for drawing
const TEXT_MAX = 2000

// C0/C1 controls, line and paragraph separators, zero-width and bidi controls, BOM.
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g
const HANDLE_RE = /^@[A-Za-z0-9_.-]{1,64}$/
export const ID_RE = /^[A-Za-z0-9_.:;=@#+-]{1,160}$/
const TS_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}$/
export const plainText = (s: string) => s.replace(CTRL, '')
// A message's lines: split on every line break a terminal might draw, controls out.
export const textLines = (s: string) => s.split(/\r\n|[\r\n\u000b\u000c\u0085\u2028\u2029]/).map(plainText)

function record(x: unknown): Msg | null {
  if (!x || typeof x !== 'object') return null
  const r = x as Record<string, unknown>
  if (typeof r.from !== 'string' || !HANDLE_RE.test(r.from)) return null
  if (r.to !== undefined && (typeof r.to !== 'string' || !HANDLE_RE.test(r.to))) return null
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return null
  if (typeof r.ts !== 'string' || !TS_RE.test(r.ts)) return null
  if (typeof r.text !== 'string') return null
  const text = r.text.length > TEXT_MAX ? r.text.slice(0, TEXT_MAX - 1) + '…' : r.text
  return {
    ts: r.ts,
    ...(r.sent === true ? { sent: true } : {}),
    ...(r.mention === true ? { mention: true } : {}),
    ...(r.via === 'card' ? { via: 'card' as const } : {}),   // B64: named by a Workflows card, not Teams' proof
    from: r.from,
    ...(typeof r.to === 'string' ? { to: r.to } : {}),
    email: typeof r.email === 'string' && EMAIL_RE.test(r.email) ? r.email : '',
    text,
    id: r.id,
  }
}

// The well-formed records, in file order, the newest MSG_MAX of them.
export function parseInbox(text: string): Msg[] {
  const out: Msg[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    try { const m = record(JSON.parse(line)); if (m) out.push(m) } catch { /* not a record */ }
  }
  return out.slice(-MSG_MAX)
}

// How many come after the read marker (its last occurrence); none or unknown = all.
export function unreadCount(msgs: Msg[], readId: string | null): number {
  msgs = msgs.filter(m => !m.sent)
  if (!readId) return msgs.length
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i]!.id === readId) return msgs.length - 1 - i
  return msgs.length
}

// F130 / A178: the addressee of the newest unread handoff message; when team.md is
// loaded, only a known member's canonical handle qualifies.
export function pendingHandoffOf(
  msgs: Msg[] | undefined | null,
  readId: string | null | undefined,
  team?: Member[] | null,
): string | null {
  if (!msgs || !msgs.length) return null
  msgs = msgs.filter(m => !m.sent)
  let unreadIdx = -1
  if (readId) {
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i]!.id === readId) { unreadIdx = i; break }
    }
  }
  const unread = unreadIdx >= 0 ? msgs.slice(unreadIdx + 1) : msgs
  for (let i = unread.length - 1; i >= 0; i--) {
    const m = unread[i]!
    const to = m.to
    if (typeof to !== 'string' || !HANDLE_RE.test(to)) continue
    let handle = to
    if (team && team.length > 0) {
      const member = team.find(t => t.handle.toLowerCase() === to.toLowerCase())
      if (!member || !HANDLE_RE.test(member.handle)) continue
      handle = member.handle
    }
    if (unread.slice(i + 1).some(r => r.from.toLowerCase() === handle.toLowerCase() && r.text.includes(m.id))) continue
    return handle
  }
  return null
}

const when = (ts: string) => ts.slice(5, 10) + ' ' + ts.slice(11, 16) + 'Z'
const cut = (s: string, room: number) => (s.length <= room ? s : s.slice(0, Math.max(1, room - 1)) + '…')

export type MessagesView = { msgs: Msg[]; readId: string | null; selected: string | null; expanded: string | null; cols: number; mentionsOnly?: boolean }
// F245 Q-3: the messages the tab lists - all, or only those flagged at ingest as mentioning the owner or the webhook.
export const shownMsgs = (msgs: Msg[], mentionsOnly: boolean): Msg[] => (mentionsOnly ? msgs.filter(m => m.mention === true && !m.sent) : msgs)

// The tab's lines, newest first: a head line, the unread rows (a dot), the read marker
// line, the read rows; the selected row inverse; an expanded row's whole text under it,
// every line indented, wrapped at the width. Keys: 'head', 'row:<id>', 'mark', 'x:<id>:<n>'.
export function messageLines(v: MessagesView): Line[] {
  const all = v.msgs.length, list = shownMsgs(v.msgs, !!v.mentionsOnly), n = list.length
  const unread = unreadCount(v.msgs, v.readId)
  const fresh = new Set(unread ? v.msgs.filter(m => !m.sent).slice(-unread).map(m => m.id) : [])
  const out: Line[] = []
  if (!all) {
    out.push({ key: 'head', segs: [{ text: 'no team messages yet - teams-uhura start runs the listener (s: setup)', dim: true }] })
    return out
  }
  if (!n) {
    out.push({ key: 'head', segs: [{ text: 'no mentions - f shows every message', dim: true }] })
    return out
  }
  out.push({
    key: 'head',
    segs: [
      { text: `${unread} unread`, color: unread ? 'suggestion' : undefined, bold: !!unread, dim: !unread },
      { text: ` · ${n} message${n === 1 ? '' : 's'} · `, color: 'permission' },
      { text: 'Teams channel', dim: true },
      ...(v.mentionsOnly ? [{ text: ` · mentions only (${n})`, color: 'warning' as const }] : []),
    ],
  })
  const newest = [...list].reverse()
  const sel = v.selected && newest.some(m => m.id === v.selected) ? v.selected : newest[0]!.id
  let drewNew = false, marked = false
  newest.forEach(m => {
    const isNew = fresh.has(m.id)
    if (!m.sent && !isNew && drewNew && !marked) { out.push({ key: 'mark', segs: [{ text: '──── read ────', color: 'permission' }] }); marked = true }
    if (isNew) drewNew = true
    const mark = m.mention ? { text: '@', color: 'warning' as const, bold: true } : isNew ? { text: '●', color: 'suggestion' as const } : { text: ' ' }
    const first = plainText(textLines(m.text).find(l => l.trim()) ?? '')
    const tsStr = ` ${when(m.ts)}  `
    const fromStr = `${(m.sent ? 'Sent' : m.from + (m.via === 'card' ? '?' : '')).padEnd(9)} `
    const head = tsStr + fromStr
    const msgStr = cut(first, Math.max(4, v.cols - 3 - head.length))
    const body = head + msgStr
    out.push({ key: 'row:' + m.id, segs: m.id === sel ? [
      { text: '› ' },
      mark,
      { text: body.padEnd(Math.max(body.length, v.cols - 3)), inverse: true },
    ] : [
      { text: '  ' },
      mark,
      { text: tsStr, color: isNew ? 'permission' : undefined, dim: !isNew },
      { text: fromStr, color: m.mention ? 'warning' : isNew ? 'suggestion' : undefined, bold: isNew, dim: !isNew && !m.mention },
      { text: msgStr, bold: isNew, dim: !isNew },
    ] })
    if (v.expanded === m.id) {
      const room = Math.max(10, v.cols - 6)
      let k = 0
      for (const l of textLines(m.text)) {
        const parts = l.length ? l.match(new RegExp(`.{1,${room}}`, 'g')) ?? [''] : ['']
        for (const p of parts) out.push({ key: `x:${m.id}:${k++}`, segs: [{ text: '    ' + p }] })
      }
      out.push({ key: `x:${m.id}:from`, segs: [{ text: `    ${m.from}`, color: 'suggestion' }, { text: `${m.email ? ' <' + m.email + '>' : ''}${m.via === 'card' ? ' · named by a Workflows card' : ''} · id ${m.id}`, dim: true }] })
    }
  })
  return out
}

// The lines a short pane shows: the head, then `room` lines round the selected row; what is above and below is counted.
export function windowLines(lines: Line[], selKey: string | null, room: number): { lines: Line[]; above: number; below: number } {
  const head = lines.filter(l => l.key === 'head'), rest = lines.filter(l => l.key !== 'head')
  if (rest.length <= room) return { lines, above: 0, below: 0 }
  const at = Math.max(0, rest.findIndex(l => l.key === selKey))
  const top = Math.max(0, Math.min(at - Math.floor(room / 3), rest.length - room))
  return { lines: [...head, ...rest.slice(top, top + room)], above: top, below: rest.length - top - room }
}

export const selectedOf = (msgs: Msg[], selected: string | null): string | null =>
  selected && msgs.some(m => m.id === selected) ? selected : msgs.at(-1)?.id ?? null

// F230: teams-uhura `pull`'s key=value reply as the toast the p key shows (the pane and
// the terminal board alike). Only result=, pulled=, dropped=, partial=, skipped= and why=
// are read; a key twice is a garbled reply.
const NOT_ON_TEAM = new Set(['sender-unlinked', 'sender-not-on-team', 'sender-no-aad'])
const MORE = 'more to read - p again'
const unreadable = (k: number) => (k ? `replies unreadable in ${k} thread${k === 1 ? '' : 's'}` : '')
export function pullToast(r: { code: number; out: string; err: string }): string {
  const kv: Record<string, string> = Object.create(null)
  for (const l of r.out.split(/\r?\n/)) {
    const m = /^([a-z_]+)=(.*)$/.exec(l)
    if (!m) continue
    if (Object.hasOwn(kv, m[1]!)) return '✗ pull: unexpected output from teams-uhura'
    // dropped_why is never cut: its counts must add up to dropped= (nit 9); it is only parsed, not shown
    kv[m[1]!] = m[1] === 'dropped_why' ? plainText(m[2]!).trim().slice(0, 4000) : plainText(m[2]!).trim().slice(0, 200)
  }
  const n = (k: string) => (/^\d{1,6}$/.test(kv[k] ?? '') ? Number(kv[k]) : 0)
  if (kv.result === 'pulled') {
    // dropped_why (reason:n,...) splits senders not on the team from the rest (bots, system
    // events, deleted or empty messages); without it the drops are only "skipped"
    let team = 0, other = 0
    for (const part of (kv.dropped_why ?? '').split(',')) {
      const m = /^([a-z-]{1,40}):(\d{1,6})$/.exec(part)
      if (m) { if (NOT_ON_TEAM.has(m[1]!)) team += Number(m[2]); else other += Number(m[2]) }
    }
    if (team + other !== n('dropped')) { team = 0; other = n('dropped') }
    const extra = [team ? `${team} from senders not on the team` : '', other ? `${other} skipped` : '',
      unreadable(n('skipped')), kv.partial === '1' ? MORE : ''].filter(Boolean)
    return `✓ pulled ${n('pulled')}${extra.length ? ` (${extra.join('; ')})` : ''}`
  }
  if (kv.result === 'off') return `✗ pull: ${kv.why || 'teams-uhura said off'}`
  if (kv.result === 'failed') {
    // A261: failed after some pages - what was kept (unless why= says it) and that p reads on
    const why = kv.why || 'teams-uhura said failed'
    const kept = n('pulled') && !/pulled before it\)$/.test(why) ? ` (${n('pulled')} pulled before it)` : ''
    const skipped = unreadable(n('skipped'))
    return `✗ pull: ${why}${kept}${skipped ? '; ' + skipped : ''}${kv.partial === '1' ? ' - ' + MORE : ''}`
  }
  const said = plainText((r.err.trim() || r.out.trim()).split(/\r?\n/)[0] ?? '').replace(/^team: /, '').slice(0, 200)
  return `✗ pull: ${said || `teams-uhura exited ${r.code}`}`
}

// Up/down over the newest-first rows.
export function moveSel(msgs: Msg[], selected: string | null, by: number): string | null {
  const ids = [...msgs].reverse().map(m => m.id)
  const cur = selectedOf(msgs, selected)
  const at = cur ? ids.indexOf(cur) : -1
  return ids[Math.min(Math.max(0, at + by), ids.length - 1)] ?? cur
}
