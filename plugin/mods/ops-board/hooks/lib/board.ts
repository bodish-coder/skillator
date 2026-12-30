import type { Color } from 'claude-code'
import type { Board, Box, Filter, Priority, Ticket } from '../../types'
import { documentationArtifacts } from './documents'

// F232: raw colours, not theme keys - a theme may draw permission, suggestion and ide in one hue
// (owner 2026-12-03: coded, testing and live testing all read lavender). Mid tones; the terminal
// board draws them as 256-colour SGR - each is an exact xterm-256 cube colour (draw.ts sgrOf).
export const HEX = {
  orange: '#ff8700', yellow: '#d7af00', violet: '#af5fff', cyan: '#00afd7',
  blue: '#5f87ff', teal: '#5fd7af', red: '#ff5f5f', pink: '#ff5fd7', green: '#5faf5f', white: '#ffffff',
} as const
// F232: the Dashboard's one heading colour - no element is drawn in it
export const HEADING: Color = '#87afd7'   // owner 2026-12-03: a subtle steel blue, not white - reads on dark and light

export const PRIORITIES: Record<Priority, { color: Color; label: string }> = {
  P1: { color: HEX.red, label: 'Critical · address immediately' },
  P2: { color: HEX.yellow, label: 'High · address next' },
  P3: { color: HEX.cyan, label: 'Normal · schedule with planned work' },
  P4: { color: HEX.violet, label: 'Low · address as capacity allows' },
  P5: { color: 'inactive', label: 'Lowest · revisit when higher priorities are clear' },
}

export type StateColor = 'amber' | 'cyan' | 'teal' | 'red' | 'pink' | 'orange' | 'dim' | 'green' | 'purple' | 'blue'
// The pane shows state by colour; listView() keeps the bracket codes.
export const STATE_COLOR: Record<Box, StateColor> = {
  // F231: in progress amber, coded purple, testing cyan, live testing blue - each state its own
  '~': 'amber', c: 'purple', '%': 'cyan', b: 'teal', '^': 'blue', '!': 'red', '?': 'pink', ' ': 'orange', '>': 'dim', 'x': 'green', '-': 'dim',
}
// F232: each state its own raw colour (HEX); dim states stay the theme's inactive.
export const PAINT: Record<StateColor, Color> = {
  amber: HEX.yellow, cyan: HEX.cyan, teal: HEX.teal, red: HEX.red, pink: HEX.pink, orange: HEX.orange, dim: 'inactive', green: HEX.green, purple: HEX.violet, blue: HEX.blue,
}
export const paint = (b: Box): Color => PAINT[STATE_COLOR[b]]
// Open = [ ] [~] [c] [%] [^] [!] [?] (tickets-zordon, pending); deferred and closed are not.
// F62: [%] is testing - built, waiting on a test result. F207: [^] is live testing - with a live tester. F216: [c] is coded - landed, not yet verified.
export const OPEN: Box[] = [' ', '~', 'c', '%', 'b', '^', '!', '?']
export const isOpen = (t: Ticket) => OPEN.includes(t.box)
export const isDocumentationId = (id: string) => /^D\d+[a-z]?$/i.test(id)
export const DOCUMENTATION_FILTER = 'type:D'
export const canCompleteDocumentation = (ticket: Ticket | null): boolean =>
  !!ticket && isDocumentationId(ticket.id) && (ticket.box === ' ' || ticket.box === '~') && documentationArtifacts(ticket.line).length > 0

export const PRIORITY_FILTERS = [
  { key: 'app', label: 'App' },
  { key: 'src', label: 'Source' },
  { key: 'owner', label: 'Owner' },
  { key: 'id', label: 'Ticket ID' },
  { key: 'type', label: 'Ticket type' },
  { key: 'status', label: 'Status' },
  { key: 'severity', label: 'Severity' },
  { key: 'release', label: 'Release' },
  { key: 'depends-on', label: 'Depends on' },
] as const

// F203: with `ranked` true every open ticket is eligible (the rules editor), not only the unprioritized ones.
export function priorityFilterOptions(board: Board | null, ranked = false): { key: string; label: string; values: string[] }[] {
  const tagsOf = new Map((board?.tickets ?? []).map(ticket => [ticket, lineTags(ticket.line)] as const))   // B52: the tag area only
  const eligible = (board?.tickets ?? []).filter(ticket => isOpen(ticket) && (ranked || !tagsOf.get(ticket)!.some(t => t.key === 'priority')))
  const status = ['pending', 'in-progress', 'coded', 'dev', 'bench', 'live', 'blocked', 'decide']
  const types = ['bug', 'feature', 'agent-found']
  const severities = ['critical', 'high', 'medium', 'low', 'trivial']
  return PRIORITY_FILTERS.map(({ key, label }) => {
    if (key === 'type') return { key, label, values: types }
    if (key === 'status') return { key, label, values: status }
    const observed = new Set(key === 'severity' ? severities : [])
    for (const ticket of eligible) {
      const raw = key === 'id' ? ticket.id : tagIn(tagsOf.get(ticket)!, key) ?? ''
      for (const item of key === 'app' || key === 'depends-on' ? raw.split(',') : [raw]) {
        const value = item.trim()
        if (!value || value === '-' || /[\p{Cc}\p{Cf}]/u.test(value)) continue
        observed.add(key === 'id' ? value : key === 'depends-on' ? value.replace(/^[a-z]+/i, prefix => prefix.toUpperCase()).replace(/[A-Z]$/, suffix => suffix.toLowerCase()) : value.toLowerCase())
      }
    }
    const values = [...observed].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    return { key, label, values }
  })
}

export function prioritySelectors(selection: Record<string, string>): string[] {
  return PRIORITY_FILTERS.flatMap(({ key }) => {
    const value = selection[key]
    return value && value !== '-' ? [key + '=' + value] : []
  })
}
// F77: the ticket a typed ID names on the board - case-insensitive, blanks ignored
// (`f12` is F12); null when none does or nothing is typed.
export function ticketById(tickets: readonly Ticket[] | undefined, text: string): Ticket | null {
  const id = text.trim().toUpperCase()
  return id ? tickets?.find(t => t.id.toUpperCase() === id) ?? null : null
}
export const STATE_NAME: Record<Box, string> = {
  '~': 'in progress', c: 'coded', '%': 'dev testing', b: 'bench testing', '^': 'live testing', '!': 'blocked', '?': 'decide', ' ': 'pending', '>': 'deferred', 'x': 'done', '-': 'cancelled',
}
// F216: the boxes ticket-meta's `decide` flow rows start from (pinned to FLOW_TABLE by state.test.mts).
export const DECIDE_FROM = ' ~?'
// Why the assign dialog refuses up front, or null. O6 (owner ruling): an owner assignment does not reopen
// a done [x] ticket; F216: a decision only from a box the flow draws it from.
export const assignRefusal = (t: Ticket | null, kind: string): string | null =>
  !t ? null
    : isDocumentationId(t.id) && (kind === 'tester' || kind === 'bench' || kind === 'live') ? `${t.id} is a documentation ticket and does not enter testing.`
    : t.box === 'x' && (kind === 'owner' || kind === 'decide') ? `${t.id} is done - a failure after done is a new ticket with [src: ${t.id}]; ${kind === 'decide' ? 'decide does not reopen it' : 'assign reopens only a cancelled ticket'}`
    : kind === 'decide' && !DECIDE_FROM.includes(t.box) ? `${t.id} is [${t.box}] ${STATE_NAME[t.box]} - decide is allowed from: ${[...DECIDE_FROM].map(b => `[${b}] ${STATE_NAME[b as Box]}`).join(', ')}`
    : null
// The box on the first line ticket-meta prints back (the edited ticket line); null when there is none.
export const printedBox = (out: string): Box | null => {
  const b = /^\s*- \[([ ~cb%v^!?>x-])\]/.exec(out.split(/\r?\n/)[0] ?? '')?.[1]
  return b ? boxOf(b) : null
}
// F218: no verified status - a legacy [v] box (repos not yet migrated) reads as [%] testing.
const boxOf = (b: string): Box => (b === 'v' ? '%' : b as Box)
export const GROUPS: { box: Box; title: string }[] = [
  { box: '~', title: 'IN PROGRESS' }, { box: 'c', title: 'CODED' }, { box: '%', title: 'DEV TESTING' }, { box: 'b', title: 'BENCH TESTING' }, { box: '^', title: 'LIVE TESTING' }, { box: '!', title: 'BLOCKED' }, { box: '?', title: 'DECIDE' },
  { box: ' ', title: 'PENDING' }, { box: '>', title: 'DEFERRED' }, { box: 'x', title: 'DONE' }, { box: '-', title: 'CANCELLED' },
]

// A ticket line as ticket-meta and pending read it: `- [b]`, blanks, the id
// ([A-Z]{1,3}[0-9]+[a-z]?), optional historical alias `(was <ID>)`, then an em dash, an en dash or a plain `-`.
const TICKET = /^([ \t]*)- \[([ ~cb%v^!?>x-])\][ \t]+([A-Z]{1,3}[0-9]+[a-z]?)(?:[ \t]+(\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\)))?[ \t]*(?:—|–|-)[ \t]*(.*)$/
// Anchored on the id, so `F3—re-run the GREEN` keeps "re-run the GREEN".
const ID_DASH = /^[A-Z]{1,3}[0-9]+[a-z]?[ \t]*(?:\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\)[ \t]*)?(?:—|–|-)[ \t]*/
const HIST_ALIAS = /^[A-Z]{1,3}[0-9]+[a-z]?[ \t]+(\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\))/
// A288: no control or invisible character - the host refuses a filter entry with one, and `all` must not come twice; each name once
const handles = (s: string) => [...new Set(s.replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]/gu, '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean))]
// The values of the app and who filters, for the pane and the terminal board. `all` comes first and is every
// ticket, also when an app has that name. A277: each value once - the host refuses a list naming one twice.
export const filterChoices = (tickets: readonly Ticket[], team: readonly { handle: string }[]) => ({
  app: [...new Set(['all', ...tickets.flatMap(t => t.apps).sort()])],
  who: ['all', ...team.map(p => p.handle)].filter((h, i, l) => l.findIndex(x => x.toLowerCase() === h.toLowerCase()) === i),   // tickets match in any case
})
// B52: a line's tag area - the trailing run of known [key: value] tags, (..) notes and the (@sid..) trailer,
// **Done ..** / **Cancelled ..** stamps, bare @handles and a "Plan: S<n>" pointer, each standing alone
// (blank or line start before it). Scanned from the line's end; the first token that is none of those ends
// it, so example tags in the description - backticked, or bare mid-text - are text. ticket-meta.sh
// (SETTAG_AWK area()), ticket-meta.ps1 (Get-AreaTags) and queue-jarvis keep this same rule.
const AREA_TAG = /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):([^\]]*)\]$/i
const AREA_WORD = /(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/
export type LineTag = { key: string; value: string; index: number }
export function lineTags(s: string): LineTag[] {
  const tags: LineTag[] = []
  for (let e = s.length; ;) {
    while (e > 0 && (s[e - 1] === ' ' || s[e - 1] === '\t' || s[e - 1] === '\r')) e--
    if (!e) break
    let b = -1, t: RegExpExecArray | null = null
    if (s[e - 1] === ']') { const i = s.lastIndexOf('[', e - 1); if (i >= 0 && (t = AREA_TAG.exec(s.slice(i, e)))) b = i }
    else if (s[e - 1] === ')') { for (let i = e - 1, d = 0; i >= 0; i--) { if (s[i] === ')') d++; else if (s[i] === '(' && --d === 0) { b = i; break } } }
    else b = AREA_WORD.exec(s.slice(0, e))?.index ?? -1
    if (b < 0 || (b > 0 && s[b - 1] !== ' ' && s[b - 1] !== '\t')) break
    if (t) tags.unshift({ key: t[1]!.toLowerCase(), value: t[2]!.trim(), index: b })
    e = b
  }
  return tags
}
const tagIn = (tags: LineTag[], name: string) => tags.find(t => t.key === name)?.value ?? null
const SESSION_TAIL = /\s\((@[\w.]+-[\w.:-]+)\)\s*$/      // (@cc-4ae496), F109 (@cc-k7q2:asha:run); a dashless (@asha) is title text

export function parseBoard(text: string, path: string, mtimeMs: number, size: number): Board {
  const tickets: Ticket[] = []
  const stack: Ticket[] = []
  let section = ''
  // B49: a lone CR left inside a row is part of the row, not a line end; U+2028 and U+2029 too
  for (const own of text.split(/\r?\n/).map(l => l.replace(/\r/g, ''))) {
    const raw = own.replace(/[\u2028\u2029]/g, ' ')
    const h = /^#{1,6}\s+(.*?)\s*$/.exec(raw)
    if (h) { section = h[1]!; stack.length = 0; continue }
    const m = TICKET.exec(raw)
    if (!m) continue
    const indent = m[1]!.length
    const line = own.slice(indent + 5).replace(/^[ \t]+/, '')   // text after "- [b] ", as in the file: ticket-meta compares it
    const al = m[4] ?? null
    let body = m[5]!
    let session: string | null = null
    const s = SESSION_TAIL.exec(body)
    if (s) { session = s[1]!; body = body.slice(0, s.index) }
    // B52: the title ends at the first tag of the tag area, else before a trailing (..) note
    const tags = lineTags(body)
    let cut = tags[0]?.index ?? -1
    if (cut < 0) cut = body.search(/ \([^()]*\)\s*$/)
    const baseTitle = (cut < 0 ? body : body.slice(0, cut)).trim()
    const title = al ? `${al} ${baseTitle}` : baseTitle
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()
    const priority = tagIn(tags, 'priority')?.toUpperCase()
    const ranked = !!priority && Object.hasOwn(PRIORITIES, priority)
    // A253/F217/F221: only beside a priority; any case; N, critical, depends-on or default - the markers queue.mjs writes
    const mark = /^(\d+|critical|depends-on|default)$/i.exec(tagIn(tags, 'priority-rule') ?? '')?.[1]?.toLowerCase()
    const rule = mark && /^\d+$/.test(mark) ? Number(mark) : mark as 'critical' | 'depends-on' | 'default' | undefined
    // F234: the closed date - the latest `**Done YYYY-MM-DD` (or a cancel's `**Cancelled YYYY-MM-DD`) stamp on
    // the line, so a reopened ticket dates by its last close; a bare "Done <date>" is prose
    const done = [...body.matchAll(/\*\*(?:Done|Cancelled) (\d{4}-\d{2}-\d{2})/g)].map(x => x[1]!).sort().at(-1)
    const t: Ticket = {
      ...(ranked ? { priority: priority as Priority } : {}),
      ...(done ? { done } : {}),
      ...(ranked && rule ? { rule } : {}),
      id: m[3]!, box: boxOf(m[2]!), title, line, parent: stack.length ? stack[stack.length - 1]!.id : null,
      indent, section,
      apps: handles(tagIn(tags, 'app') ?? ''), decide: tagIn(tags, 'decide')?.toLowerCase() ?? null,
      owner: tagIn(tags, 'owner')?.toLowerCase() ?? null, tester: tagIn(tags, 'tester')?.toLowerCase() ?? null,
      benchTester: tagIn(tags, 'bench-tester')?.toLowerCase() ?? null,
      liveTester: tagIn(tags, 'live-tester')?.toLowerCase() ?? null, by: handles(tagIn(tags, 'by') ?? ''), session,
      verified: tagIn(tags, 'verified'),
      workingSession: tagIn(tags, 'working')?.toLowerCase() ?? null,
      assignedSession: tagIn(tags, 'session')?.toLowerCase() ?? null,
      progress: tagIn(tags, 'progress') || null,
    }
    tickets.push(t)
    stack.push(t)
  }
  return { path, mtimeMs, size, tickets, error: null }
}

// F235: TICKETS-archive.md beside the board - /archive-zordon moves closed rows older than 14 days there.
// Its closed rows by the board's own parser, marked archived; only what the counts and the Recently closed
// list read is kept so long archives stay small (B4). Documentation retains its row for artifact links.
export const ARCHIVE_FILE = 'TICKETS-archive.md'
export const parseArchive = (text: string): Ticket[] =>
  parseBoard(text, '', 0, 0).tickets.filter(t => t.box === 'x' || t.box === '-')
    .map(t => ({ ...t, line: isDocumentationId(t.id) ? t.line : '', title: [...t.title].length > 200 ? [...t.title].slice(0, 199).join('') + '…' : t.title, archived: true as const }))

// The short code is a file name, not proof of identity. Only a heartbeat
// matching the full identity in the owner's record is evidence of liveness.
export const SESSION_HEARTBEAT_MS = 5 * 60_000

export async function withWorkingStates(
  board: Board, root: string, now: number,
  stat: (path: string) => Promise<{ mtimeMs: number } | null>,
  read: (path: string) => Promise<string>,
): Promise<Board> {
  const workers = new Set(board.tickets.flatMap(t => t.box === '~' && t.workingSession ? [t.workingSession] : []))
  const states = new Map<string, Ticket['workingState']>()
  await Promise.all([...workers].map(async code => {
    states.set(code, 'unknown')
    if (!/^[a-z0-9_]+-[a-z0-9_-]+$/.test(code)) return
    const path = root + '/.skillator/sessions/' + code
    try {
      const stamp = await stat(path + '.live')
      if (!stamp) return
      const [owner, pulse] = await Promise.all([read(path + '.owner'), read(path + '.live')])
      const identity = owner.split(/\r?\n/)[1]?.match(/^session: (.+)$/)?.[1]
      if (!identity) return
      if (pulse.trimEnd() === 'ended: ' + identity) states.set(code, 'ended')
      else if (pulse.trimEnd() === 'session: ' + identity) states.set(code, now - stamp.mtimeMs >= SESSION_HEARTBEAT_MS ? 'stale' : 'active')
    } catch { /* unavailable evidence leaves the worker unknown */ }
  }))
  let changed = false
  const tickets = board.tickets.map(t => {
    const workingState = t.box === '~' && t.workingSession ? states.get(t.workingSession) : undefined
    if (workingState === t.workingState) return t
    changed = true
    return { ...t, workingState }
  })
  return changed ? { ...board, tickets } : board
}

// F238: the holder chips both surfaces draw, [key, value]. In progress: `working: <code> (<state>)` - a stale
// or ended holder adds `take over` (ticket-meta takeover <ID> --from <code>) - and `partial: <progress>`.
// Ruling: out of [~] the [working:] tag stays on the line as the last worker (A143), drawn `last: <code>`.
export function holderChips(t: Ticket): [string, string][] {
  if (!t.workingSession) return []
  if (t.box !== '~') return [['last', t.workingSession]]
  const st = t.workingState
  const w = t.workingSession + (st ? ' (' + st + (st === 'stale' || st === 'ended' ? ', take over' : '') + ')' : '')
  return t.progress ? [['working', w], ['partial', t.progress]] : [['working', w]]
}

// B73: what reads a whole line is worked out once per ticket (never changed in place): the Dashboard asks it
// again for every cell of its grids, seconds of work on a 3 MB board.
function perTicket<T extends string | null>(f: (t: Ticket) => T): (t: Ticket) => T {
  const known = new WeakMap<Ticket, T>()
  return t => {
    let v = known.get(t)
    if (v === undefined) known.set(t, v = f(t))
    return v
  }
}

// F215 (orchestrator ruling): the priority an insight row counts - the [priority: Pn] tag, else the
// first Pn; / Pn, / Pn. word in the description, the rule F212 uses, since the board writes priority as
// prose ("P1; user report"). Bracketed tags are left out first ([depends-on: P1, F3] is no level).
// Ticket.priority (the Priorities tab) stays the tag only. Cost: prose naming another ticket's
// level that way ("see P2.") is counted at that level.
export const insightPriority = perTicket((t): Priority | null => {
  const prose = t.line.replace(/\[[^\]]*\]/g, ' ')
  return t.priority ?? (/(?:^|[^\w])(P[1-5])[;,.]/.exec(prose)?.[1] as Priority | undefined) ?? null
})

// F237: the tester a ticket is counted under on the Testers grid - its [live-tester: @x] while in live testing
// [^] (closed: the last tester to hold it, live first), else its [tester: @x]; null is Unassigned
export const testerOf = (t: Ticket): string | null =>
  isDocumentationId(t.id) ? null
    : (t.box === 'b' ? t.benchTester || t.tester
      : t.box === '^' ? t.liveTester || t.tester
      : t.box === 'x' || t.box === '-' ? t.liveTester || t.benchTester || t.tester
      : t.tester) || null
// F237: a Testing row's verdict - the LATEST [verified: PASS|OWNER|FAIL] tag on the line (Ticket.verified is the
// first one); none is 'owner' - nothing has passed it, so a person has to look
export type TesterCol = 'coded' | 'pass' | 'owner' | 'fail' | 'bench' | 'live'
export const verdictOf = perTicket((t): 'pass' | 'owner' | 'fail' =>
  (lineTags(t.line).filter(x => x.key === 'verified').map(x => /^(PASS|OWNER|FAIL)\b/i.exec(x.value)?.[1]).filter(Boolean).at(-1)?.toLowerCase() as 'pass' | 'owner' | 'fail' | undefined) ?? 'owner')
// F237: the Testers column a ticket sits in - [c] coded, [%] by its verdict, [^] live; null outside testing
export const testerCol = (t: Ticket): TesterCol | null =>
  isDocumentationId(t.id) ? null : t.box === 'c' ? 'coded' : t.box === '%' ? verdictOf(t) : t.box === 'b' ? 'bench' : t.box === '^' ? 'live' : null

// F243: the Testers view a key carries - '' every ticket; 'p12' the P1 and P2 ones; '<from>..<to>' the tickets
// touched in those days: any YYYY-MM-DD on the line (its log date, a verify, a Done or Cancelled stamp), both ends kept.
// An archived row has no line, so it dates by its close. Anything else matches nothing.
export const testerInView = (t: Ticket, view: string): boolean => {
  if (!view) return true
  if (view === 'p12') return /^P[12]$/.test(insightPriority(t) ?? '')
  const [from = '', to = ''] = view.split('..')
  return [...(t.line.match(/\d{4}-\d{2}-\d{2}/g) ?? []), ...(t.done ? [t.done] : [])].some(d => d >= from && d <= to)
}

// F280: the four tags every open ticket should carry, in the order the notice shows them. The one
// predicate both the Tickets notice's counts (missingTags) and its filter (missing:<field>) use.
// tester: a D ticket never enters testing, so it never lacks one. priority: the ranked tag only, not
// insightPriority's prose fallback. backfill-tags.mjs (tickets-zordon) mirrors these rules.
export type MissingField = 'app' | 'owner' | 'tester' | 'priority'
export const MISSING_FIELDS: MissingField[] = ['app', 'owner', 'tester', 'priority']
export const isMissing = (t: Ticket, f: MissingField): boolean => isOpen(t) && (
  f === 'app' ? t.apps.length === 0
    : f === 'owner' ? !t.owner
    : f === 'tester' ? !isDocumentationId(t.id) && !t.tester
    : !t.priority)

// F215: the tickets one Dashboard insight row counts. The Dashboard counts with it and the Tickets
// filter (Filter.only) shows with it, so the two cannot disagree. Keys: open, deferred, closed, total,
// box:<b>, priority:<P1..P5>, owner:<handle>, app:<name>, op:<handle>/<Pn> (F223); an empty value is the unset row
// (unranked, unowned, no app). Priority, owner and app rows are of open tickets.
// F234: cl:<handle>/<from>..<to> - closed ([x] or [-]) tickets of that owner that carry a Done date, from <from>
// to <to> (YYYY-MM-DD, both kept; cl:<handle>/ is any date) - the Open + closed grid's Closed and Last 7d cells;
// id:<ID> - one ticket. F237/F243: ts:<tester>/<column>[/<view>] and tcl:<tester>/<from>..<to>[/<view>] - the Testers grid's cells;
// <view> is none (every ticket), p12, or <from>..<to> (testerInView).
// F280: missing:<field> - an open ticket without that tag (isMissing): app, owner, tester, priority.
export function insightMatch(t: Ticket, key: string): boolean {
  const at = key.indexOf(':')
  const kind = at < 0 ? key : key.slice(0, at), value = at < 0 ? '' : key.slice(at + 1)
  switch (kind) {
    case 'total': return true
    case 'open': return isOpen(t)
    case 'deferred': return t.box === '>'   // the totals row's Deferred (the Status row is box:>)
    case 'closed': return t.box === 'x' || t.box === '-'
    case 'box': return t.box === value
    case 'priority': return isOpen(t) && (value ? insightPriority(t) === value : !insightPriority(t))
    case 'owner': return isOpen(t) && (value ? t.owner === value : !t.owner)
    case 'app': return isOpen(t) && (value ? t.apps.includes(value) : t.apps.length === 0)
    case 'op': {   // F223: op:<owner>/<priority>, one Owner priority cell; either side empty is the unset one
      const slash = value.lastIndexOf('/'), owner = value.slice(0, slash), p = value.slice(slash + 1)
      return slash >= 0 && isOpen(t) && (owner ? t.owner === owner : !t.owner) && (p ? insightPriority(t) === p : !insightPriority(t))
    }
    case 'cl': {   // F234: the dates sit in the key, so a count and its link agree whatever the clock says later
      const slash = value.lastIndexOf('/'), owner = value.slice(0, slash), [from = '', to = ''] = value.slice(slash + 1).split('..')
      return slash >= 0 && (t.box === 'x' || t.box === '-') && !!t.done && (owner ? t.owner === owner : !t.owner)
        && (!from || t.done >= from) && (!to || t.done <= to)
    }
    case 'id': return t.id === value
    case 'type': return prefixOf(t.id) === value
    case 'missing': return (MISSING_FIELDS as string[]).includes(value) && isMissing(t, value as MissingField)   // F280
    case 'ts': {   // F237/F243: ts:<tester>/<column>[/<view>] - a Testers cell; column '' is the line's Total (in testing)
      if (isDocumentationId(t.id) || !value.includes('/')) return false
      const [who = '', col = '', view = ''] = value.split('/'), in_ = testerCol(t)
      const mine = who ? testerOf(t) === who : !testerOf(t)
      const hit = col === 'assigned' ? mine && isOpen(t)   // F241: every open ticket the tester holds, whatever its box
        // F243: closed by a live pass - the tag survives only that close; the note guards a hand edit
        : col === 'livepass' ? !!who && t.liveTester === who && t.box === 'x' && !t.line.includes('(no live test:')
        // F243: a live test failed - the tag is still on a row that is neither in live testing nor closed
        : col === 'livefail' ? !!who && t.liveTester === who && t.box !== '^' && t.box !== 'x' && t.box !== '-'
        // F262: closed after bench, no live tester, the no-live note still on the line
        : col === 'benchpass' ? !!who && t.benchTester === who && t.box === 'x' && t.line.includes('(no live test:') && !t.liveTester
        // F262: left bench without a live tester and without closing
        : col === 'benchfail' ? !!who && t.benchTester === who && t.box !== 'b' && t.box !== 'x' && t.box !== '-' && !t.liveTester
        : mine && in_ !== null && (!col || in_ === col)
      return hit && testerInView(t, view)
    }
    case 'tcl': {   // F237/F243: tcl:<tester>/<from>..<to>[/<view>] - that tester's dated closes, as cl: is an owner's
      if (isDocumentationId(t.id) || !value.includes('/')) return false
      const [who = '', range = '', view = ''] = value.split('/'), [from = '', to = ''] = range.split('..')
      return (t.box === 'x' || t.box === '-') && !!t.done && (who ? testerOf(t) === who : !testerOf(t))
        && (!from || t.done >= from) && (!to || t.done <= to) && testerInView(t, view)
    }
    default: return false
  }
}

export function visible(b: Board, f: Filter, me: string | null): Ticket[] {
  const who = (f.mine ? me : f.who)?.toLowerCase() ?? null
  const app = f.app?.toLowerCase() ?? null
  return b.tickets.filter(t => {
    if (!f.showDone && (t.box === 'x' || t.box === '-')) return false
    if (f.only && !insightMatch(t, f.only)) return false   // F215
    if (app && !t.apps.includes(app)) return false
    if (f.mine && !me) return false
    if (who && t.owner !== who && t.decide !== who && t.tester !== who && t.benchTester !== who && t.liveTester !== who && !t.by.includes(who)) return false
    return true
  })
}

export function countLine(ts: Ticket[]): string {
  const n = (b: Box) => ts.filter(t => t.box === b).length
  const open = ts.filter(isOpen).length
  const closed = n('x') + n('-')
  return `${open} open (${n(' ')} pending · ${n('~')} in-progress${n('c') ? ` · ${n('c')} coded` : ''} · ${n('%')} dev${n('b') ? ` · ${n('b')} bench` : ''}${n('^') ? ` · ${n('^')} live` : ''} · ${n('!')} blocked · ${n('?')} decide)` +
    ` · ${n('>')} deferred · ${closed} closed (${n('x')} done · ${n('-')} cancelled) · ${ts.length} total`
}

const TYPE_NAME: Record<string, string> = { B: 'Bugs', F: 'Features', A: 'Agent-found', D: 'Documentation' }
const TYPE_ORDER = ['B', 'F', 'A', 'D']
const STATUS_RANK: Box[] = ['~', 'c', '%', 'b', '^', '!', '?', '>', ' ']
const STATUS_VIEW: { box: Box; title: string }[] = [
  { box: '~', title: 'In progress' }, { box: 'c', title: 'Coded' }, { box: '%', title: 'Dev testing' }, { box: 'b', title: 'Bench testing' }, { box: '^', title: 'Live testing' }, { box: '!', title: 'Blocked' }, { box: '?', title: 'Decide' },
  { box: '>', title: 'Deferred' }, { box: ' ', title: 'Pending' }, { box: 'x', title: 'Done' }, { box: '-', title: 'Cancelled' },
]
const prefixOf = (id: string) => (/^[A-Za-z]+/.exec(id)?.[0] ?? id).toUpperCase()
const numOf = (id: string) => Number(/\d+/.exec(id)?.[0] ?? 0)

// The ticket's own words with the bracket code; the session tag is bookkeeping and is left off.
// Any of the three dashes the file may hold is shown as the em dash.
const shown = (t: Ticket) => {
  const al = HIST_ALIAS.exec(t.line)?.[1]
  const mid = al ? ` ${al} — ` : ' — '
  return `[${t.box}] ${t.id}${mid}${t.line.replace(ID_DASH, '').replace(SESSION_TAIL, '')}`
}

// /list-tickets body: tickets-zordon "Showing the board". Args: status, all, app:<a>, @person, <prefix>, <ID>.
export function listView(b: Board, args: string): string {
  let status = false, all = false
  let app: string | null = null, person: string | null = null, prefix: string | null = null, id: string | null = null
  for (const w of args.split(/\s+/).filter(Boolean)) {
    const lw = w.toLowerCase()
    if (lw === 'status') status = true
    else if (lw === 'all') all = true
    else if (lw.startsWith('app:')) app = lw.slice(4)
    else if (w.startsWith('@')) person = lw
    else if (/^[A-Za-z]+$/.test(w)) prefix = w.toUpperCase()
    else if (/^[A-Za-z]+\d+[A-Za-z]*$/.test(w)) id = lw
  }
  const pool = b.tickets.filter(t =>
    (!app || t.apps.includes(app)) &&
    (!person || t.owner === person || t.by.includes(person)) &&
    (!prefix || (prefixOf(t.id) === prefix && /^\d/.test(t.id.slice(prefix.length)))) &&
    (!id || t.id.toLowerCase() === id))
  const list = pool.filter(t => all || (t.box !== 'x' && t.box !== '-'))
  const ids = new Set(list.map(t => t.id))
  const byId = new Map(b.tickets.map(t => [t.id, t] as const))
  const openCount = pool.filter(isOpen).length
  const big = openCount >= 30 && !prefix
  const out: string[] = []

  if (status) {
    for (const g of STATUS_VIEW) {
      const rows = list.filter(t => t.box === g.box)
      if (!rows.length) continue
      out.push(g.title)
      for (const t of rows) out.push('  ' + shown(t) + (t.parent ? ` (${t.parent})` : ''))
      out.push('')
    }
  } else {
    const types = [...new Set(list.map(t => prefixOf(t.id)))].sort((a, c) => {
      const ia = TYPE_ORDER.indexOf(a), ic = TYPE_ORDER.indexOf(c)
      return (ia < 0 ? 99 : ia) - (ic < 0 ? 99 : ic) || a.localeCompare(c)
    })
    for (const ty of types) {
      let rows = list.filter(t => prefixOf(t.id) === ty)
      let extra = 0
      if (big) {
        rows = [...rows].sort((p, q) => {
          const rp = STATUS_RANK.indexOf(p.box), rq = STATUS_RANK.indexOf(q.box)
          return (rp < 0 ? 9 : rp) - (rq < 0 ? 9 : rq) || numOf(p.id) - numOf(q.id)
        })
        const drop = new Set(rows.filter(t => t.box === ' ').slice(20))
        extra = drop.size
        rows = rows.filter(t => !drop.has(t))
      }
      out.push(TYPE_NAME[ty] ?? ty)
      for (const t of rows) {
        // Nest under a shown parent; a parent that is not shown is named in trailing parentheses.
        let depth = 0, gone: string | null = null
        for (let p = t.parent; p && !big; p = byId.get(p)?.parent ?? null) {
          if (ids.has(p)) depth++
          else { gone = p; break }
        }
        const hang = big ? (t.parent ? ` (${t.parent})` : '') : (gone ? ` (${gone})` : '')
        out.push('  '.repeat(1 + depth) + shown(t) + hang)
      }
      if (extra) out.push(`… ${extra} more pending in ${TYPE_NAME[ty] ?? ty} — \`list tickets ${ty}\` for all of them`)
      out.push('')
    }
  }
  out.push(countLine(pool))
  return out.join('\n')
}
