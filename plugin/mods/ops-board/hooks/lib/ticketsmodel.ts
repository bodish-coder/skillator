import type { Board, Box as State, CloseChoice, Filter, FilterPicker, Member, Proposal, RunView, Ticket } from '../../types'
import { cells, prefix } from './cells'
import type { Call } from './calls'
import type { Color } from 'claude-code'
import { canCompleteDocumentation, GROUPS, isDocumentationId, isMissing, isOpen, lineTags, MISSING_FIELDS, PRIORITIES, STATE_NAME, testerOf, visible } from './board'
import type { MissingField } from './board'
import { documentationArtifacts } from './documents'
import { sameHandle } from './team'
import { insightNotOpen } from './insights'
import { isFinished, runStatus, stageTickets, statusColor } from './runlines'
import type { RunStatus } from './runlines'

// F128: dedicated collapsible sections personalized to the active user;
// F178: a third, 'This session (<code>)', when the board knows its own session code
// F207: 'Mine to test' - my [%] tester rows and my [^] live-tester rows, drawn only when there are some
export type UserSection = 'assigned' | 'decide' | 'test' | 'session'
export const USER_SECTIONS: UserSection[] = ['assigned', 'decide', 'test', 'session']
export type UserGroup = { id: UserSection; title: string; color: 'suggestion' | 'autoAccept' | 'warning' | 'success'; tickets: Ticket[]; open: boolean }

export const assignedTickets = (tickets: readonly Ticket[], user: string | null): Ticket[] =>
  user ? tickets.filter(t => isOpen(t) && sameHandle(t.owner, user)) : []

export const decideTickets = (tickets: readonly Ticket[], user: string | null): Ticket[] =>
  user ? tickets.filter(t => t.box === '?' && (sameHandle(t.decide, user) || !t.decide)) : []

// F207: what waits on my test - a [%] ticket I am the tester of, a [^] ticket I am the live tester of
export const testTickets = (tickets: readonly Ticket[], user: string | null): Ticket[] =>
  user ? tickets.filter(t => !isDocumentationId(t.id) && ((t.box === '%' && sameHandle(t.tester, user)) || (t.box === 'b' && sameHandle(t.benchTester ?? null, user)) || (t.box === '^' && sameHandle(t.liveTester ?? null, user)))) : []

export const sessionTickets = (tickets: readonly Ticket[], code: string | null | undefined): Ticket[] =>
  code ? tickets.filter(t => isOpen(t) && sameHandle(t.workingSession ? (t.box === '~' ? t.workingSession : null) : t.assignedSession, code)) : []

// F180: a personal section starts collapsed; 'unfold:<sec>' in `open` is the owner's choice this session
export const isUserSectionOpen = (open: readonly string[], sec: UserSection): boolean =>
  open.includes('unfold:' + sec)

export const toggleUserSection = (open: readonly string[], sec: UserSection): string[] =>
  toggleGroup(open, 'unfold:' + sec)

export const isUserHead = (item: string | null): item is `head:${UserSection}` =>
  !!item && USER_SECTIONS.some(sec => item === 'head:' + sec)

export const rawTicketId = (item: string | null): string | null =>
  item ? item.replace(/^(assigned|decide|test|session):/, '') : null

export function personalGroups(
  tickets: readonly Ticket[],
  user: string | null,
  opts?: { open?: readonly string[]; session?: string | null },
): UserGroup[] {
  const open = opts?.open ?? []
  const out: UserGroup[] = []
  if (user) {
    out.push({ id: 'assigned', title: 'Assigned', color: 'suggestion', tickets: assignedTickets(tickets, user), open: isUserSectionOpen(open, 'assigned') })
    out.push({ id: 'decide', title: 'Mine to decide', color: 'autoAccept', tickets: decideTickets(tickets, user), open: isUserSectionOpen(open, 'decide') })
    const mine = testTickets(tickets, user)   // F207: drawn only when something waits on my test
    if (mine.length) out.push({ id: 'test', title: 'Mine to test', color: 'success', tickets: mine, open: isUserSectionOpen(open, 'test') })
  }
  if (opts?.session) {
    out.push({ id: 'session', title: `This session (${opts.session})`, color: 'warning', tickets: sessionTickets(tickets, opts.session), open: isUserSectionOpen(open, 'session') })
  }
  return out
}

export function userHeadText(g: UserGroup, glyphs: Glyphs, _ascii = false): string {
  return `${g.open ? glyphs.open : glyphs.closed} ${g.title} (${g.tickets.length})`
}

// The Tickets tab's model (design §5): groups, drawn rows, line keys for keeping a
// row in view, the count line. Pure; pane.tsx draws it, the ops app frames it.
// F61: every group is a header with its count that opens and closes; `open` holds the
// boxes of the open groups (empty: every group collapsed). The cursor walks `items`:
// each header ('head:<box>') and the rows of open groups (their ticket ids).

const OPEN_STATES: State[] = ['~', 'c', '%', '^', '!', '?', ' ', '>']

// F201: a priority group carries its own key (P1..P5, unranked) and colour; a state group neither
// F271: `both` nests state subgroups under each open priority (`P1:~`, …).
export type GroupMode = 'state' | 'priority' | 'both'
export const GROUP_MODE_CYCLE: GroupMode[] = ['state', 'priority', 'both']
export const nextGroupMode = (mode: GroupMode): GroupMode =>
  GROUP_MODE_CYCLE[(GROUP_MODE_CYCLE.indexOf(mode) + 1) % GROUP_MODE_CYCLE.length]!
const PRIORITY_OUTER = new Set([...(Object.keys(PRIORITIES) as (keyof typeof PRIORITIES)[]), 'unranked'])
export const isPriorityOuterKey = (key: string) => PRIORITY_OUTER.has(key)
export type Group = { box: State; title: string; tickets: Ticket[]; open: boolean; key?: string; color?: Color }
export const groupKey = (g: Group): string => g.key ?? g.box
export const isPrioritySubgroup = (g: Group) => !!g.key?.includes(':')
export type TicketRun = {
  id: string
  label: string
  shortLabel: string
  status: RunStatus
  color: Color
}

// F282: map ticket ID (uppercase) -> its planned or active run (first open run wins).
export function ticketRunMap(runs: readonly RunView[] | null | undefined): Map<string, TicketRun> {
  const out = new Map<string, TicketRun>()
  if (!runs?.length) return out
  for (const r of runs) {
    if (isFinished(r)) continue
    const status = runStatus(r)
    const color = statusColor(status)
    const label = r.planned ? `${r.id} (planned)` : `${r.id} (${r.done}/${r.total})`
    const info: TicketRun = { id: r.id, label, shortLabel: r.id, status, color }
    for (const st of r.stages) {
      if (st.state === 'x') continue   // landed: another run can have the ticket in flight now
      for (const rawId of stageTickets(st)) {
        const key = rawId.toUpperCase()
        if (!out.has(key)) out.set(key, info)
      }
    }
  }
  return out
}

// F282: concise headline for collapsed ticket rows - stops at the first sentence `. `
// (tickets-zordon §The file), and caps at maxLen on a word boundary when no period exists.
export function shortTitle(title: string, maxLen = 60): string {
  const s = title.trim()
  if (!s) return ''
  const dot = s.indexOf('. ')
  const head = dot > 0 ? s.slice(0, dot).trim() : s
  if (head.length <= maxLen) return head
  const cut = head.slice(0, maxLen)
  const sp = cut.lastIndexOf(' ')
  return (sp >= Math.floor(maxLen * 0.5) ? cut.slice(0, sp) : cut).trimEnd()
}

const LINE_ID_DASH = /^[A-Z]{1,3}[0-9]+[a-z]?[ \t]*(?:\(was[ \t]+[A-Z]{1,3}[0-9]+[a-z]?\)[ \t]*)?(?:—|–|-)[ \t]*/
const LINE_SESSION_TAIL = /[ \t]+\(@[A-Za-z0-9_.:-]+\)[ \t]*$/

// F282: clean readable description for expanded ticket view - strips ID prefix and trailing tag area.
export function expandedDescription(t: Ticket): string {
  const raw = (t.line || '').replace(LINE_ID_DASH, '')
  if (!raw) return t.title
  const noSession = raw.replace(LINE_SESSION_TAIL, '')
  const tags = lineTags(noSession)
  const cut = tags[0]?.index ?? -1
  const clean = (cut >= 0 ? noSession.slice(0, cut) : noSession).trim()
  return clean || t.title
}

export function wrapDescription(text: string, width: number): string[] {
  const w = Math.max(10, width)
  const out: string[] = []
  for (const para of text.split(/\r?\n/)) {
    const s = para.trim()
    if (!s) continue
    let cur = ''
    for (const word of s.split(/\s+/)) {
      if (cur && cells(cur) + 1 + cells(word) <= w) { cur += ' ' + word; continue }
      if (cur) out.push(cur)
      cur = word
      while (cells(cur) > w) {   // F273: terminal cells, not characters - a wide one takes two
        const head = prefix(cur, w)
        out.push(head)
        cur = cur.slice(head.length)
      }
    }
    if (cur) out.push(cur)
  }
  return out.length ? out : ['']
}

export type Model = {
  userGroups: UserGroup[]             // F128 / A199: Assigned and Decide when me is set; F178: This session with a session code
  groups: Group[]                     // tickets: every one the filter shows, open or not (the count)
  rows: Ticket[]                      // the rows drawn, in order: those of open groups
  items: string[]                     // what up/down walk: 'head:<box>' and ticket ids, drawn order
  selected: string | null             // the item in force (the first item when none is)
  ticket: string | null               // the selected ticket's id; null on a header
  lines: { key: string; rows: number }[]   // every drawn line in order, for keeping an item in view
  count: { open: number; dots: { box: State; n: number }[]; closed: { box: State; n: number }[]; text: string }
  filterActive: boolean
  notice: Notice | null               // F280: the missing-tag line under the filter row; null: not drawn
  ticketRuns: Map<string, TicketRun>  // F282: planned / active run per ticket ID (uppercase)
}

export type View = {
  board: Board | null; team: Member[]; me: string | null; filter: Filter; filterOpen: boolean
  selected: string | null; expanded: string | null; open: string[]; cols: number
  runs?: RunView[] | null             // F282: planned / active runs for ticket badges
  filterPicker?: FilterPicker         // B35: the pane's paged app / who list; omitted by the ops app
  personalUser?: string | null
  session?: string | null             // F178: the board's own session code (cc-1ir0), none null
  ascii?: boolean; rows?: number | null // omitted by the standalone ops app
  groupMode?: GroupMode               // F271: state | priority | both (default state)
  offset?: number | null              // list rows; null follows the selection
  unread?: number
  logCount?: number
}

export type Glyphs = { open: string; closed: string; rail: string; railDim: string; dot: string;
  more: string; down: string; up: string; move: string; sep: string; active: string; cut: string }
export const UNI: Glyphs = { open: '▾', closed: '▸', rail: '▌ ', railDim: '▏ ', dot: '●', more: '…', down: '↓', up: '↑', move: '↑↓', sep: '·', active: '● ', cut: '…' }
export const ASCII: Glyphs = { open: 'v', closed: '>', rail: '| ', railDim: ': ', dot: '*', more: '...', down: 'v', up: '^', move: '^v', sep: '-', active: '', cut: '...' }
export const STATE_WORD: Record<State, string> = { ' ': 'open', '~': 'wip ', c: 'code', '%': 'dev ', b: 'bnch', '^': 'live', '!': 'blkd', '?': 'dec ', '>': 'defr', x: 'done', '-': 'canc' }
export const PANE_TABS = [
  { id: 'dashboard', label: 'Dashboard' }, { id: 'tickets', label: 'Tickets' },
  { id: 'health', label: 'Health' }, { id: 'messages', label: 'Messages' },
  { id: 'explorer', label: 'Explorer' }, { id: 'run', label: 'Build' },
  { id: 'log', label: 'Log' }, { id: 'help', label: 'Help' }, { id: 'runs', label: 'Workflows' },
  { id: 'priorities', label: 'Setup' }, { id: 'docs', label: 'Docs' },
  { id: 'peers', label: 'Peers' },   // F277: appended last - every other tab keeps its place
  { id: 'orchestrator', label: 'Orchestrator' },   // F306b: the manual orchestrator pane
] as const
export const paneTabs = (cols: number) => PANE_TABS.map(tab =>
  cols <= 40 && tab.id === 'priorities' ? { ...tab, label: 'Prio' }
    : cols <= 40 && tab.id === 'runs' ? { ...tab, label: 'Flows' } : tab)

export function documentationEntries(board: Board | null) {
  const active = board?.tickets.filter(t => isDocumentationId(t.id)) ?? []
  const ids = new Set(active.map(t => t.id))
  const archived = board?.archive?.filter(t => isDocumentationId(t.id) && !ids.has(t.id)) ?? []
  return [...active, ...archived].map(ticket => ({ ticket, artifacts: documentationArtifacts(ticket.line) }))
}

export function documentationRows(board: Board | null) {
  return documentationEntries(board).flatMap(({ ticket, artifacts }) => [
    { id: ticket.id, ticket, artifact: null },
    ...artifacts.map((artifact, index) => ({ id: ticket.id + ':' + index, ticket, artifact })),
  ])
}
export const KEY_LABELS = ['move', 'a assign', 'd decide', 'f filter', 'x done', 't team', 'c reconcile', 'i intake', 'u ask', 's status', 'h help', 'r refresh']

export function packRows(widths: number[], cols: number, gap: number): number {
  let rows = 0, used = -1
  for (const w of widths) {
    if (used < 0 || used + gap + w > cols) { rows++; used = w }
    else used += gap + w
  }
  return rows
}

export function headText(g: Group, glyphs: Glyphs, ascii: boolean): string {
  if (ascii) return `${g.title} (${g.tickets.length})${g.open ? '' : ' +'}`
  return `${g.title}  ${g.tickets.length}${g.open ? '' : '  ' + glyphs.closed}`
}

export const cutTo = (s: string, room: number, cut: string) => s.length <= room ? s : s.slice(0, Math.max(0, room - cut.length)) + cut.slice(0, room)

// F286: the person a collapsed row names - its tester while the ticket is in testing ([%] dev, [b] bench,
// [^] live; testerOf picks bench-/live-tester first), else its owner
export const TESTING_BOXES: readonly State[] = ['%', 'b', '^']
export const isTestingBox = (box: State) => TESTING_BOXES.includes(box)
export const rowPerson = (t: Ticket): string | null =>
  (isTestingBox(t.box) ? testerOf(t) : null) ?? t.owner ?? null

// F286: one line - ID, short title, then person and run at the right (priority is the caller's prefix).
// `owner` in the result is the person shown (the tester while testing). Narrow widths drop the run first.
export function rowText(t: Ticket, cols: number, glyphs: Glyphs, ascii: boolean, nested: boolean, prefix = 0, run: TicketRun | null = null): { text: string; owner: string | null; runText: string | null } {
  const width = cols - (ascii ? 0 : 2) - prefix
  const owner = cols >= 44 ? rowPerson(t) : null
  const lead = ascii ? `  ${STATE_WORD[t.box]} ` : nested ? '   ' : ' '
  const tail = t.parent && !nested ? ` (${t.parent})` : ''
  const runText = run ? (cols >= 72 ? run.label : cols >= 56 ? run.shortLabel : null) : null
  const rightParts = [owner, runText].filter((x): x is string => !!x)
  const right = rightParts.length ? rightParts.join('  ') : null
  const fixed = lead.length + t.id.length + 2 + tail.length + (right ? right.length + 2 : 0)
  const title = cutTo(shortTitle(t.title), Math.max(0, width - fixed), glyphs.cut)
  let text = `${lead}${t.id}  ${title}${tail}`
  if (right && width - text.length >= right.length + 2) {
    text = text.padEnd(Math.max(0, width - right.length)) + right
  } else if (right) {
    // narrow fallback: drop the run first, keep the person (F286)
    const fallbackRight = owner ?? runText
    if (fallbackRight && width - (lead.length + t.id.length + 2) >= fallbackRight.length + 4) {
      const t2 = cutTo(shortTitle(t.title), Math.max(0, width - lead.length - t.id.length - 2 - tail.length - fallbackRight.length - 2), glyphs.cut)
      text = `${lead}${t.id}  ${t2}${tail}`.padEnd(Math.max(0, width - fallbackRight.length)) + fallbackRight
      return { text: cutTo(text, width, glyphs.cut), owner: fallbackRight === owner ? owner : null, runText: fallbackRight === runText ? runText : null }
    }
    return { text: cutTo(text, width, glyphs.cut), owner: null, runText: null }
  }
  return { text: cutTo(text, width, glyphs.cut), owner, runText }
}

// F248: grouping, filters and the filter picker all at their defaults - v (reset view) has nothing to put back
export function viewIsDefault(v: View): boolean {
  const f = v.filter
  const mode = v.groupMode ?? 'state'
  return !(f.app || f.who || f.mine || f.showDone || f.only || mode !== 'state' || v.filterOpen)
}

// F280: how many open tickets of the whole board lack each tag - field order, zeros left out. Counted
// with isMissing, the predicate the missing:<field> filter uses, so a count opens exactly its tickets.
export type MissingCount = { field: MissingField; n: number; key: string }
export function missingTags(tickets: readonly Ticket[]): MissingCount[] {
  return MISSING_FIELDS.map(field => ({ field, n: tickets.filter(t => isMissing(t, field)).length, key: 'missing:' + field }))
    .filter(c => c.n > 0)
}
// The notice line both surfaces draw: lead, then each part with ` <sep> ` between.
export type Notice = { lead: string; sep: string; parts: { key: string; field: MissingField; n: number; text: string }[] }
export const noticeWidth = (x: Notice) =>
  x.lead.length + x.parts.reduce((s, p) => s + p.text.length, 0) + Math.max(0, x.parts.length - 1) * (x.sep.length + 2)
const NOTICE_LONG: Record<MissingField, string> = { app: 'app', owner: 'owner', tester: 'tester', priority: 'priority' }
const NOTICE_SHORT: Record<MissingField, string> = { app: 'app', owner: 'own', tester: 'test', priority: 'prio' }
// Full labels when they fit `cols`; else `no: ` and short labels, dropping fields from the right
// (the first always stays) until the line fits.
export function missingNotice(counts: readonly MissingCount[], cols: number, sep = '·'): Notice | null {
  if (!counts.length) return null
  const full: Notice = { lead: '', sep, parts: counts.map(c => ({ key: c.key, field: c.field, n: c.n, text: `${c.n} no ${NOTICE_LONG[c.field]}` })) }
  if (noticeWidth(full) <= cols) return full
  const short: Notice = { lead: 'no: ', sep, parts: counts.map(c => ({ key: c.key, field: c.field, n: c.n, text: `${c.n} ${NOTICE_SHORT[c.field]}` })) }
  while (short.parts.length > 1 && noticeWidth(short) > cols) short.parts.pop()
  return short
}

export function chromeRows(v: View, m: Model, g: Glyphs) {
  const tabs = packRows(paneTabs(v.cols).map(({ id, label }) => {
    const badge = id === 'messages' ? v.unread : id === 'log' ? v.logCount : 0
    return label.length + (v.ascii ? 2 : id === 'tickets' ? g.active.length : 0)
      + (badge ? String(badge).length + 1 : 0)
  }), v.cols, 1)
  const c = m.count
  const countItems = m.filterActive ? [c.text.length] : [`${c.open} open`.length, ...c.dots.map(d => (g.dot + d.n).length),
    ...(c.closed.length ? v.filter.showDone ? [g.sep.length, ...c.closed.map(d => (g.dot + d.n).length), 6]
      : [`${g.sep} ${c.closed.reduce((s, d) => s + d.n, 0)} done hidden`.length] : [])]
  const count = packRows(countItems, v.cols, 1)
  const mode = v.groupMode ?? 'state'
  const gCycle = mode === 'state' ? 'g by priority' : mode === 'priority' ? 'g both' : 'g by state'
  const labels = [...KEY_LABELS.slice(1, 2), ...(m.ticket ? ['p priority'] : []), ...KEY_LABELS.slice(2, 4),
    ...(v.filterOpen ? [gCycle] : []), KEY_LABELS[4]!,
    ...(viewIsDefault(v) ? [] : ['v reset view']), ...KEY_LABELS.slice(5)]
  const keys = packRows([g.move.length + 5, ...labels.map(l => l.length + 1), ...(v.me ? [v.me.length] : [])], v.cols, v.cols <= 40 ? 0 : 1)
  const notice = m.notice ? 1 : 0   // F280
  return { tabs, notice, count, keys, total: tabs + 3 + notice + count + keys }
}

export function windowOf(m: Model, avail: number | null, offset: number | null = null) {
  const list = m.lines.slice(m.lines.findIndex(l => l.key === 'gap') + 1, m.lines.findIndex(l => l.key === 'gap2'))
  const heights = [0]
  for (const l of list) heights.push(heights[heights.length - 1]! + l.rows)
  const n = list.length, total = heights[n]!
  if (avail === null || total <= avail) return { start: 0, end: total, above: 0, below: 0 }
  const sel = Math.max(0, list.findIndex(l => l.key === lineKey(m.selected ?? '')))
  const a = Math.max(1, avail)
  let start = 0, end = 0
  // Include the selected row first, then spend the remaining height on its neighbours.
  while (end < n && heights[end + 1]! + (end + 1 < n ? 1 : 0) <= a) end++
  if (sel >= end) {
    start = sel; end = sel + 1
    while (start > 0 && heights[end]! - heights[start - 1]! + (start > 1 ? 1 : 0) + (end < n ? 1 : 0) <= a) start--
    while (start < sel && /^(chips|raw):/.test(list[start]!.key)) start++
    while (end < n && heights[end + 1]! - heights[start]! + (start > 0 ? 1 : 0) + (end + 1 < n ? 1 : 0) <= a) end++
  }
  // Window physical rows, including a slice of an expanded block taller than the list.
  const top = offset === null ? heights[start]! : Math.max(0, Math.min(offset, total - Math.max(1, a - 1)))
  const room = a - (top > 0 && a > 1 ? 1 : 0)
  const bottom = Math.min(total, top + room - (top + room < total && room > 1 ? 1 : 0))
  return { start: top, end: bottom, above: top, below: total - bottom }
}

export const HEAD = 'head:'
export const headKey = (b: string) => HEAD + b       // a group's box; F76: a Workflows tab section
export const isHead = (item: string | null): item is `head:${string}` => !!item && item.startsWith(HEAD)
// The drawn line an item sits on: a header's own key, a ticket's row.
export const lineKey = (item: string) => (isHead(item) ? item : 'row:' + item)
// F76: the Workflows tab's sections open and close by the same rule (their names, not boxes);
// F75: the Explorer's sections, folders and commits too - so it is generic.
export const toggleGroup = <T>(open: readonly T[], b: T): T[] =>
  open.includes(b) ? open.filter(x => x !== b) : [...open, b]

export const chipsOf = (t: Ticket) =>
  t.apps.length > 0 || !!t.rule || !!t.owner || !!t.decide || !!t.tester || !!t.benchTester || !!t.liveTester || !!t.verified || t.by.length > 0 || !!t.session || !!t.assignedSession || !!t.workingSession || isDecidable(t)
export const isDecidable = (t: Ticket) => t.box === '?' && !!t.decide
// F286: the chip line sits under an expanded row only - and always under a ticket waiting on a decision (its Decided button)
export const chipsShown = (t: Ticket, expanded: boolean) => chipsOf(t) && (expanded || isDecidable(t))

export function buildModel(v: View): Model {
  const shown = v.board ? visible(v.board, v.filter, v.me) : []
  const open = v.open ?? []
  const userGroups = personalGroups(shown, v.personalUser ?? v.me, { open, session: v.session })
  // F201: P1 first inside every group, unranked last; ties keep board order (sort is stable).
  // A family moves as one (a sub-ticket stays right under its parent), ranked by its best member.
  const rank = (t: Ticket) => (t.priority ? Number(t.priority[1]) : 6)
  const byId = new Map(shown.map(t => [t.id, t]))
  const rootOf = (t: Ticket) => { let r = t; const seen = new Set<string>(); while (r.parent && byId.has(r.parent) && !seen.has(r.id)) { seen.add(r.id); r = byId.get(r.parent)! } return r.id }
  const families = new Map<string, Ticket[]>()
  for (const t of shown) { const k = rootOf(t); families.set(k, [...(families.get(k) ?? []), t]) }
  const best = (f: Ticket[]) => Math.min(...f.map(rank))
  const ranked = [...families.values()].sort((a, b) => best(a) - best(b)).flat()
  const stateGroups: Group[] = GROUPS
    .filter(g => v.filter.showDone || (g.box !== 'x' && g.box !== '-'))
    .map(g => ({ ...g, tickets: ranked.filter(t => t.box === g.box), open: open.includes(g.box) }))
  const priorityGroups: Group[] = [
    ...(Object.keys(PRIORITIES) as (keyof typeof PRIORITIES)[]).map(p => ({ box: ' ' as State, key: p, color: PRIORITIES[p].color,
      title: `${p} ${PRIORITIES[p].label.split(' · ')[0]!.toUpperCase()}`, tickets: ranked.filter(t => isOpen(t) && t.priority === p), open: open.includes(p) })),
    { box: ' ' as State, key: 'unranked', title: 'UNRANKED', tickets: ranked.filter(t => isOpen(t) && !t.priority), open: open.includes('unranked') },
    ...stateGroups.filter(g => g.box === '>' || g.box === 'x' || g.box === '-'),   // deferred, done, cancelled keep their state groups
  ]
  const groupMode = v.groupMode ?? 'state'
  const openStateGroups = stateGroups.filter(g => v.filter.showDone || (g.box !== 'x' && g.box !== '-'))
  let groups: Group[]
  if (groupMode === 'both') {
    groups = []
    for (const g of priorityGroups.filter(pg => pg.tickets.length > 0)) {
      groups.push(g)
      const pk = groupKey(g)
      if (isPriorityOuterKey(pk) && g.open) {
        for (const sg of openStateGroups) {
          const subTickets = g.tickets.filter(t => t.box === sg.box)
          if (!subTickets.length) continue
          const subKey = `${pk}:${sg.box}`
          const subOpen = open.includes(subKey) || !open.some(k => k.startsWith(pk + ':'))
          groups.push({ box: sg.box, key: subKey, title: sg.title, tickets: subTickets, open: subOpen })
        }
      }
    }
  } else {
    groups = (groupMode === 'priority' ? priorityGroups : stateGroups).filter(g => g.tickets.length > 0)
  }
  const skipGroupTickets = (g: Group) =>
    groupMode === 'both' && isPriorityOuterKey(groupKey(g)) && !isPrioritySubgroup(g) && g.open
  const rows = groups.flatMap(g => (g.open && !skipGroupTickets(g) ? g.tickets : []))
  const userItems = userGroups.flatMap(ug => [headKey(ug.id), ...(ug.open ? ug.tickets.map(t => `${ug.id}:${t.id}`) : [])])
  const statusItems = groups.flatMap(g => [
    headKey(groupKey(g)),
    ...(g.open && !skipGroupTickets(g) ? g.tickets.map(t => t.id) : []),
  ])
  const items = [...userItems, ...statusItems]
  // A ticket whose group is collapsed shows as its header selected; it is still the one
  // stored, so opening the group lands back on it.
  const want = v.selected
  const userHome = want && /^(assigned|decide|test|session):/.test(want)
    ? userGroups.find(ug => ug.tickets.some(t => `${ug.id}:${t.id}` === want))
    : undefined
  const home = want && !isHead(want) ? groups.find(g => g.tickets.some(t => t.id === want)) : undefined
  const fallback = statusItems[0] ?? items[0] ?? null
  const selected = (want && items.includes(want)
    ? want
    : userHome
      ? headKey(userHome.id)
      : home
        ? headKey(groupKey(home))
        : null) ?? fallback
  const ticket = selected && !isHead(selected) ? rawTicketId(selected) : null

  // F280: counted over the whole board, so pressing a count leaves the numbers where they were
  const notice = v.board && !v.board.error ? missingNotice(missingTags(v.board.tickets), v.cols, v.ascii ? ASCII.sep : UNI.sep) : null
  const ticketRuns = ticketRunMap(v.runs)
  const lines: Model['lines'] = [{ key: 'tabs', rows: 1 }, { key: 'filters', rows: 1 }, ...(notice ? [{ key: 'notice', rows: 1 }] : []), { key: 'gap', rows: 1 }]
  const descRows = (t: Ticket) => wrapDescription(expandedDescription(t), Math.max(10, v.cols - 4)).length + (ticketRuns.has(t.id.toUpperCase()) ? 1 : 0)
  for (const ug of userGroups) {
    lines.push({ key: headKey(ug.id), rows: 1 })
    if (!ug.open) continue
    for (const t of ug.tickets) {
      const itemKey = `${ug.id}:${t.id}`
      lines.push({ key: 'row:' + itemKey, rows: 1 })
      const open = v.expanded === itemKey || v.expanded === t.id
      if (chipsShown(t, open)) lines.push({ key: 'chips:' + itemKey, rows: 1 })   // F286
      if (open) lines.push({ key: 'raw:' + itemKey, rows: descRows(t) })
    }
  }
  for (const g of groups) {
    lines.push({ key: headKey(groupKey(g)), rows: 1 })
    if (!g.open || skipGroupTickets(g)) continue
    for (const t of g.tickets) {
      lines.push({ key: 'row:' + t.id, rows: 1 })
      if (chipsShown(t, v.expanded === t.id)) lines.push({ key: 'chips:' + t.id, rows: 1 })   // F286
      if (v.expanded === t.id) lines.push({ key: 'raw:' + t.id, rows: descRows(t) })
    }
  }
  lines.push({ key: 'gap2', rows: 1 }, { key: 'count', rows: 1 }, { key: 'keys', rows: 1 })

  const filterActive = !!(v.filter.app || v.filter.who || v.filter.mine || v.filter.only)
  const all = v.board?.tickets ?? []
  const pool = v.board ? visible(v.board, { ...v.filter, showDone: true }, v.me) : []
  // Open = [ ] [~] [c] [%] [^] [!] [?] (tickets-zordon, countLine, pending.sh); deferred keeps
  // its own dot after the open ones. "hidden by filter" is the open ones the filter
  // leaves out, deferred not among them, so match + hidden = the unfiltered "n open".
  const openT = pool.filter(isOpen)
  const hidden = all.filter(isOpen).length - openT.length
  const n = (list: Ticket[], b: State) => list.filter(t => t.box === b).length
  const dots = OPEN_STATES.map(box => ({ box, n: n(pool, box) })).filter(d => d.n > 0)
  const closed = (['x', '-'] as State[]).map(box => ({ box, n: n(pool, box) })).filter(d => d.n > 0)
  const closedN = closed.reduce((s, d) => s + d.n, 0)
  // F215: an insight row no open ticket matches (Closed, Deferred, Done ..) counts the tickets it shows
  const text = filterActive && insightNotOpen(v.filter.only) && v.board
    ? `${visible(v.board, v.filter, v.me).length} match`
    : filterActive
    ? `${openT.length} open match · ${hidden} hidden by filter`
    : `${openT.length} open` + dots.map(d => ` ●${d.n}`).join('') +
      (v.filter.showDone ? (closedN ? ' ·' + closed.map(d => ` ●${d.n}`).join('') + ' closed' : '')
        : (closedN ? ` · ${closedN} done hidden` : ''))
  const model = { userGroups, groups, rows, items, selected, ticket, lines, count: { open: openT.length, dots, closed, text }, filterActive, notice, ticketRuns }
  if (v.ascii !== undefined) {
    const chrome = chromeRows(v, model, v.ascii ? ASCII : UNI)
    for (const key of ['tabs', 'count', 'keys'] as const) lines.find(l => l.key === key)!.rows = chrome[key]
  }
  return model
}

// F81: `ticket-meta reconcile`'s proposals, `<ID> [<now>] -> [<proposed>]  <reason>`; any
// other line ("no change: ..") is none. A row whose box stays is shown, never applied.
export function parseReconcile(out: string): Proposal[] {
  const rows: Proposal[] = []
  for (const l of out.split(/\r?\n/)) {
    const m = /^(\S+) \[(.)\] -> \[(.)\] {2}(.*)$/.exec(l)
    if (m) rows.push({ id: m[1]!, from: m[2] as State, to: m[3] as State, why: m[4]! })
  }
  return rows
}
// Only a box applyOf has a writer for; any other (a [x], a [>]) is shown, never applied.
export const canApply = (p: Proposal) => p.to !== p.from && ' ~c!'.includes(p.to)
// The ticket-meta subcommand that writes a proposal - the mod writes no file.
export const applyOf = (p: Proposal): { call: Call; args: string[] } =>
  p.to === ' ' ? { call: 'meta-unblock', args: [p.id] }
    : p.to === '~' ? { call: 'meta-start', args: [p.id] }
    : p.to === 'c' ? { call: 'meta-coded', args: [p.id] }
    : { call: 'meta-block', args: [p.id, p.why] }
// The apply toast's lines, the pane's and the ops app's: one per row (err null: written), the head over them.
export const appliedLine = (p: Proposal, err: string | null) => err === null ? `✓ ${p.id} now ${STATE_NAME[p.to]}` : `✗ ${p.id} refused: ${err}`
// A280: the answer came when the owner had gone on to another tab or form
export const reconcileReady = (n: number) => `reconcile: ${n} ticket${n === 1 ? '' : 's'} to change - press c on Tickets to see them`
// A290: a box that opens late can take an `a` meant for assign: then Accept all waits this long
export const LATE_MS = 1000
export const JUST_OPENED = 'reconcile opened just now - nothing written, press a again to accept all'
export const appliedHead = (ok: number, n: number) => `${ok === n ? '✓' : '✗'} reconcile: ${ok} of ${n} applied`

// The first line of the window that keeps `item` (a ticket's row and its chips, or a
// header) in view, or null when it shows.
export function offsetFor(m: Model, item: string, top: number, bodyRows: number): number | null {
  const key = lineKey(item)
  const chips = isHead(item) ? null : 'chips:' + item
  let at = 0, start = -1, end = -1
  for (const l of m.lines) {
    if (l.key === key) start = at
    if (start >= 0 && (l.key === key || l.key === chips)) end = at + l.rows - 1
    at += l.rows
  }
  if (start < 0) return null
  if (start < top) return Math.max(0, start - 1)        // the heading above a group's first row too
  if (end >= top + bodyRows) return Math.min(start, end - bodyRows + 1)   // a block taller than the window: its row first
  return null
}

// F216: the status dialog's targets the flow draws from this box (ticket-meta's `status ..` rows).
const STATUS_FROM = { pending: '!>', blocked: ' ~!', deferred: ' ~>' } as const
export const statusTargets = (t: Ticket | null): (keyof typeof STATUS_FROM)[] =>
  !t ? [] : (['pending', 'blocked', 'deferred'] as const).filter(x => STATUS_FROM[x].includes(t.box))

// F207: the status dialog's Close. A [%] ticket the dev team closes must say why there was
// no live test (owner P2) - or it fails; a [^] ticket closes or fails on the live tester's word.
// Each is one `ticket-meta tested` argv; nothing is typed.
export const closeChoices = (t: Ticket | null): CloseChoice[] =>
  !t ? [] : isDocumentationId(t.id) ? canCompleteDocumentation(t) ? ['documented'] : []
    : t.box === '%' ? ['close-system-test', 'close-not-possible', 'fail', 'bench']
    : t.box === 'b' ? ['close-system-test', 'close-not-possible', 'fail', 'to-live']
    : t.box === '^' ? ['close', 'fail'] : []
export const closeLabel = (t: Ticket, c: CloseChoice): string =>
  c === 'documented' ? 'Mark documentation complete'
    : c === 'bench' ? 'Send to bench'
    : c === 'to-live' ? 'Send to live'
    : c === 'close' ? (t.box === '^' ? 'Close: live test passed' : 'Close: tested')
    : c === 'fail' ? 'Failed: back to in progress'
    : t.box === '%'
      ? (c === 'close-system-test' ? 'Close: no bench or live test - planned for system test' : 'Close: no bench or live test - not possible')
      : (c === 'close-system-test' ? 'Close: no live test - planned for system test' : 'Close: no live test - not possible')
export const closeArgs = (id: string, c: CloseChoice, line = ''): string[] => {
  if (c === 'documented') {
    const path = documentationArtifacts(line)[0]?.path
    return path ? [id, `Documented in ${path}`] : [id]
  }
  return c === 'fail' ? [id, 'fail'] : c === 'close' ? [id, 'pass'] : [id, 'pass', '--no-live', c === 'close-system-test' ? 'system-test' : 'not-possible']
}
export const CLOSE_KEYS: Record<CloseChoice, string> = { close: 'x', 'close-system-test': 'y', 'close-not-possible': 'n', fail: 'f', bench: 'b', 'to-live': 'l', documented: 'x' }
// F207 (owner P4): who may be named a live tester - team.md members with `  role: live-tester`
export const liveTesters = (team: readonly Member[]): Member[] => team.filter(m => (m.roles ?? []).includes('live-tester'))
// F262: who may be named a bench tester - team.md members with `  role: bench-tester`
export const benchTesters = (team: readonly Member[]): Member[] => team.filter(m => (m.roles ?? []).includes('bench-tester'))
