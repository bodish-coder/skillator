import type { Color } from 'claude-code'
import type { Board, Box, Filter, Priority, Ticket } from '../../types'
import { GROUPS, HEADING, HEX, insightMatch, OPEN, paint, PRIORITIES, STATE_NAME } from './board'
import { cells, prefix } from './cells'

// F215: the Dashboard's ticket insights - totals and counts by status, priority, owner and app.
// Pure; pane.tsx and the ops app draw it. Every count is insightMatch (board.ts), the predicate
// the Tickets filter uses for Filter.only, so a row's link opens exactly the tickets it counted.
// insightPriority (tag, else a Pn; body word) sits beside insightMatch in board.ts - an import
// from here would be a cycle - and is re-exported for the model's callers.
export { insightPriority } from './board'
// note: a group heading or a sum line - drawn dim, never a link (F223)
// F227: strong - a Sum or Total note, drawn bold rather than dim
// F235: archived - how many of count are TICKETS-archive.md rows (not on the Tickets tab); a row is a link
// only while it counts a ticket on the board (insightLinkable)
export type InsightRow = { key: string; label: string; count: number; color?: Color; note?: true; strong?: true; archived?: number }
// F235: Status and App - Priority (open) and Owner (open) are gone; the Open + closed grid covers owners x priorities
export type InsightSection = { id: 'status' | 'app'; title: string; color: Color; rows: InsightRow[]; more: number }
// F223: Owner priority - one line per owner (every named one, then Unowned), a cell per priority
// (P1..P5, then '' for Unranked), the line's total, and a Total line of the column sums (notes).
// F234: Open + closed - after Total, the owner's closed tickets that carry a Done date (closed) and those
// closed in the last 7 days (recent); since is the earliest Done date on the board (null: none dated),
// from the first day of the Last 7d window
export type InsightGridLine = { owner: InsightRow; cells: InsightRow[]; total: InsightRow; closed: InsightRow; recent: InsightRow }
export type InsightGrid = { title: string; color: Color; pris: string[]; lines: InsightGridLine[]; sums: InsightGridLine; since: string | null; from: string }
export type Insights = { totals: InsightRow[]; sections: InsightSection[]; grid: InsightGrid }

export const INSIGHT_OPEN: string[] = GROUPS.map(g => g.box)          // the groups a link opens on Tickets: all of them
export const RECENT_DAYS = 7                                          // F234: the grid's Last 7d window

// F234: a day as YYYY-MM-DD in local time, `back` days before `now`'s
export const isoDay = (now: number, back = 0): string => {
  const d = new Date(now), x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
// The first day of a `days`-day window ending today: 7 days, to and with today, start at today - 6.
export const windowFrom = (now: number, days: number): string => isoDay(now, days - 1)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// '2026-12-03' as '3 Dec', or '3 Dec 2026' with the year
export const dayText = (iso: string, year = false): string => {
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m}${year ? ' ' + y : ''}`
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// F227: an owner or app keeps one theme hue by its name - the same in Owner, App and Owner priority;
// never a status hue (success, warning, error), so a name never reads as done or in trouble
// F232: soft raw tints spread round the wheel - teal, peach, mauve, lavender grey (xterm 73, 216, 139, 146) -
// apart from each other, the saturated state colours (board.ts HEX) and the steel-blue HEADING (110)
export const HUES: Color[] = ['#5fafaf', '#ffaf87', '#af87af', '#afafd7']
export const hueOf = (name: string): Color => {
  let h = 0
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return HUES[h % HUES.length]!
}

export function insightLabel(key: string): string {
  const at = key.indexOf(':')
  const kind = at < 0 ? key : key.slice(0, at), value = at < 0 ? '' : key.slice(at + 1)
  if (kind === 'box') return capital(STATE_NAME[value as Box] ?? value)
  if (kind === 'priority') return value || 'Unranked'
  if (kind === 'owner') return value || 'Unowned'
  if (kind === 'app') return value || 'No app'
  if (kind === 'id') return value
  if (kind === 'cl') {   // F234
    const slash = value.lastIndexOf('/'), from = value.slice(slash + 1).split('..')[0]
    return `${value.slice(0, slash) || 'Unowned'} closed${from ? ' since ' + dayText(from) : ''}`
  }
  if (kind === 'op') {
    const slash = value.lastIndexOf('/')
    if (slash < 0) return value
    return `${value.slice(0, slash) || 'Unowned'} ${value.slice(slash + 1) || 'Unranked'}`
  }
  return capital(kind)   // open, deferred, closed, total
}

// `now` dates the grid's Last 7d column (the pane's $.clock.now(), the TUI's s.now).
// F235: the board's archive (TICKETS-archive.md, its closed rows) counts too - in Status's Closed, Done and
// Cancelled, the totals' Closed and Total, and the grid's Closed and Last 7d.
export function ticketInsights(board: Board | null, now: number): Insights | null {
  if (!board || board.error) return null
  // an ID still on the board is counted from the board only (an archive run stopped half way, a re-close)
  const onBoard = new Set(board.tickets.map(t => t.id))
  const tickets = board.tickets, archive = (board.archive ?? []).filter(t => !onBoard.has(t.id))
  const row = (key: string, color?: Color): InsightRow => {
    const archived = archive.filter(t => insightMatch(t, key)).length
    return { key, label: insightLabel(key), count: tickets.filter(t => insightMatch(t, key)).length + archived,
      ...(color ? { color } : {}), ...(archived ? { archived } : {}) }
  }
  // a tag's named values over open tickets, most tickets first then by name; the unset row after them
  const ranked = (kind: 'owner' | 'app', values: string[]) => {
    const named = [...new Set(values)].map(v => row(kind + ':' + v, hueOf(v))).filter(r => r.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, undefined, { numeric: true }))
    const unset = row(kind + ':', kind === 'owner' ? 'warning' : undefined)
    return { rows: [...named, ...(unset.count ? [unset] : [])], all: [...named, unset] }
  }
  const note = (key: string, label: string, count: number): InsightRow => ({ key: 'note:' + key, label, count, note: true })
  const strong = (r: InsightRow): InsightRow => ({ ...r, strong: true })
  const sum = (id: string, rows: InsightRow[]) => strong(note('sum:' + id, 'Sum', rows.reduce((n, r) => n + r.count, 0)))
  // F223: every state, zeros too, under the heading of the total it adds to; Open is board.ts's own
  // OPEN set (what isOpen counts), so a new open state lands under its heading by itself.
  // F224: in OPEN's order, the order work moves (pending .. live testing, then blocked, decide).
  // Each row keeps its state colour (blocked red, decide pink, as on Tickets); a zero row is drawn dim,
  // so a blocked or decide count above 0 stands out by itself
  const state = (title: string, total: string, boxes: readonly Box[]) =>
    [note('status:' + total, title, row(total).count), ...boxes.map(b => row('box:' + b, paint(b)))]
  const pris = [...(Object.keys(PRIORITIES) as string[]), '']
  const priority = pris.map(p => row('priority:' + p, p ? PRIORITIES[p as Priority].color : undefined))
  const owner = ranked('owner', tickets.flatMap(t => (t.owner ? [t.owner] : [])))
  const app = ranked('app', tickets.flatMap(t => t.apps))
  const from = windowFrom(now, RECENT_DAYS)
  const gridLine = (o: InsightRow): InsightGridLine => {
    const handle = o.key.slice('owner:'.length)
    return { owner: { ...o, note: true }, total: strong(note('op-total:' + handle, 'Total', o.count)),
      cells: pris.map((p, i) => ({ ...row(`op:${handle}/${p}`), ...(priority[i]!.color ? { color: priority[i]!.color } : {}) })),
      closed: row(`cl:${handle}/`, HEX.green), recent: row(`cl:${handle}/${from}..${isoDay(now)}`, HEX.green) }
  }
  // F234: a line per owner with an open ticket or a dated close - named owners by open count, then the
  // ones with closes only (by name), Unowned last
  const dated = [...tickets, ...archive].filter(t => (t.box === 'x' || t.box === '-') && t.done)
  const openers = owner.all.filter(o => o.key !== 'owner:' && o.count > 0)
  const closers = [...new Set(dated.flatMap(t => (t.owner ? [t.owner] : [])))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .filter(h => !openers.some(o => o.key === 'owner:' + h)).map(h => row('owner:' + h, hueOf(h)))
  const lines = [...openers, ...closers, owner.all.find(o => o.key === 'owner:')!].map(gridLine)
    .filter(l => l.owner.count > 0 || l.closed.count > 0)
  const sumOf = (key: string, label: string, pick: (l: InsightGridLine) => InsightRow) =>
    strong(note(key, label, lines.reduce((n, l) => n + pick(l).count, 0)))
  return {
    totals: [row('open'), row('deferred'), row('closed'), row('total')],   // open + deferred + closed = total
    sections: [
      { id: 'status', title: 'Status', color: HEADING, more: 0,
        rows: [...state('Open', 'open', OPEN), ...state('Parked', 'deferred', ['>']), ...state('Closed', 'closed', ['x', '-'])] },
      // a ticket can carry several apps, so this sum can pass Open
      { id: 'app', title: 'App (open)', color: HEADING, more: 0, rows: [...app.rows, sum('app', app.all)] },
    ],
    grid: { title: 'Open + closed', color: HEADING, pris, lines, from,
      since: dated.reduce<string | null>((a, t) => (a === null || t.done! < a ? t.done! : a), null),
      sums: { owner: strong(note('op-sum', 'Total', 0)), cells: priority.map(p => strong(note('op-sum:' + p.key, p.label, p.count))),
        total: strong(note('op-sum:total', 'Total', row('open').count)),
        closed: sumOf('op-sum:closed', 'Closed', l => l.closed), recent: sumOf('op-sum:recent', 'Last 7d', l => l.recent) } },
  }
}

// The rows that are links, in the order a cursor walks them: totals, each section, then the Owner
// priority cells line by line. A zero row and a note are text. Given `cols`, the grid's cells count
// only when the grid is drawn at that width (insightGridLayout), so the cursor never lands off screen.
export const insightLinks = (m: Insights, cols?: number): InsightRow[] =>
  [...m.totals, ...m.sections.flatMap(s => s.rows),
    ...gridLinks(m.grid, cols)].filter(insightLinkable)
// F235: a row is a link when it counts a ticket on the board - archived rows are not on the Tickets tab,
// so a count made only of them is text (a mixed one opens the board's part)
export const insightLinkable = (r: InsightRow): boolean => !r.note && r.count - (r.archived ?? 0) > 0
// F234: the grid's cells line by line, Closed and Last 7d after the priorities - those only while drawn at `cols`
const gridLinks = (g: InsightGrid, cols?: number): InsightRow[] => {
  const lay = cols === undefined ? null : insightGridLayout(g, cols)
  if (cols !== undefined && !lay) return []
  const closed = !lay || lay.cols.some(c => c.pri === 'closed')
  return g.lines.flatMap(l => [...l.cells, ...(closed ? [l.closed, l.recent] : [])])
}
// The row a grid column draws on a line; null for the separator.
export const insightGridRow = (g: InsightGrid, l: InsightGridLine, pri: string): InsightRow | null =>
  pri === 'total' ? l.total : pri === 'closed' ? l.closed : pri === 'recent' ? l.recent : pri === 'sep' ? null : l.cells[g.pris.indexOf(pri)]!

// F223: the Owner priority columns in `cols` cells - the owner label, then one per priority, Unranked
// and Total, one cell apart. Too wide: P4/P5 go when every line has 0 there, then the headings
// shorten, then the label narrows (to 4 at least). Still too wide: null, and the grid is not drawn.
// F234: then a '│' (pri 'sep'), Closed ('closed') and Last 7d ('recent'). Those three go first on a
// narrow board, right after an all-zero P4/P5 - Unranked and Total keep their place.
export type InsightGridCol = { pri: string; head: string; w: number }   // pri 'total' is the Total column
export function insightGridLayout(g: InsightGrid, cols: number): { lw: number; cols: InsightGridCol[] } | null {
  const zero = (i: number) => g.sums.cells[i]!.count === 0
  const fit = (short: boolean, drop: boolean, closed: boolean): InsightGridCol[] => [
    ...g.pris.map((p, i) => ({ pri: p, head: p || (short ? 'Unr' : 'Unranked'), w: p ? 4 : short ? 5 : 9, i }))
      .filter(c => !(drop && (c.pri === 'P4' || c.pri === 'P5') && zero(c.i))).map(({ i: _i, ...c }) => c),
    { pri: 'total', head: short ? 'Tot' : 'Total', w: short ? 5 : 6 },
    ...(closed ? [{ pri: 'sep', head: '│', w: 1 }, { pri: 'closed', head: 'Closed', w: 6 }, { pri: 'recent', head: 'Last 7d', w: 8 }] : []),
  ]
  const lw0 = Math.max(...[...g.lines, g.sums].map(l => cells(l.owner.label)), 6)
  for (const [short, drop, closed] of [[false, false, true], [false, true, true], [false, false, false], [false, true, false], [true, true, false]] as const) {
    const c = fit(short, drop, closed), need = c.reduce((n, x) => n + x.w + 1, 0)
    if (lw0 + need <= cols) return { lw: lw0, cols: c }
    if (short && drop && 4 + need <= cols) return { lw: cols - need, cols: c }
  }
  return null
}
// A count right-aligned in `w` cells; a zero is `zero` (the pane passes its ASCII glyph).
export const insightGridCell = (count: number, w: number, zero = '·'): string => (count ? String(count) : zero).padStart(w)
// A label cut and padded to exactly `w` terminal cells.
export const insightGridLabel = (label: string, w: number, cut = '…'): string => {
  const t = cells(label) <= w ? label : prefix(label, Math.max(0, w - cells(cut))) + prefix(cut, w)
  return t + ' '.repeat(Math.max(0, w - cells(t)))
}

// The rows only closed tickets match: hiding done empties their list, so hiding done drops them.
export const insightClosedOnly = (key: string | null | undefined): boolean =>
  key === 'closed' || key === 'box:x' || key === 'box:-' || !!key?.startsWith('cl:') || !!key?.startsWith('id:')   // F234: cl:<owner>/<from>..<to>; id: a Recently closed row
// The rows no open ticket matches: their count line counts the tickets shown, not the open ones.
export const insightNotOpen = (key: string | null | undefined): boolean => insightClosedOnly(key) || key === 'deferred' || key === 'box:>'

// The Tickets filter a row opens: nothing but the row, closed tickets shown when the row counts them.
export const insightFilter = (key: string): Filter => ({
  app: null, who: null, mine: false,
  showDone: key === 'total' || insightClosedOnly(key),
  only: key === 'total' ? null : key,
})

// Layout both surfaces share: 2 columns from 36, else 1; two cells between columns (F235: two sections left).
export const insightCols = (cols: number): number => (cols >= 36 ? 2 : 1)
export const insightWidth = (cols: number): number => {
  const n = insightCols(cols)
  return Math.floor((cols - (n - 1) * 2) / n)
}

// One row as `width` cells: the label left, the count against the right edge. The count is placed
// first and never cut; a label too long for what is left ends in `cut`. Measured in terminal cells.
export function insightText(r: InsightRow, width: number, cut = '…'): string {
  const n = String(r.count), room = Math.max(0, width - n.length - 1)
  const label = cells(r.label) <= room ? r.label : prefix(r.label, Math.max(0, room - cells(cut))) + prefix(cut, room)
  return label + ' '.repeat(Math.max(0, room - cells(label))) + ' ' + n
}

// F234: the Recently closed list - closed tickets dated within the last `days` days (to and with today),
// newest first; a day's closes by ID number, highest first.
export const RECENT_WINDOWS = [7, 30] as const
// F235: the archive's closes too (Ticket.archived), unless the same ID is still on the board.
export function recentlyClosed(board: Board | null, now: number, days: number): Ticket[] {
  if (!board || board.error) return []
  const from = windowFrom(now, days), today = isoDay(now)   // a stamp dated after today is a typo, not a close
  const num = (id: string) => Number(/\d+/.exec(id)?.[0] ?? 0)
  const onBoard = new Set(board.tickets.map(t => t.id))
  return [...board.tickets, ...(board.archive ?? []).filter(t => !onBoard.has(t.id))].filter(t => (t.box === 'x' || t.box === '-') && !!t.done && t.done >= from && t.done <= today)
    .sort((a, b) => b.done!.localeCompare(a.done!) || num(b.id) - num(a.id) || a.id.localeCompare(b.id))
}
// A row's title without its closing note (the `**Done ..**` stamp onward), so the words that name it show
export const recentTitle = (t: Ticket): string => t.title.replace(/\s*\*\*Done \d{4}-\d{2}-\d{2}[\s\S]*$/, '') || t.title
// The heading's dim half: 'last 7 days · 18'
export const recentNote = (days: number, n: number): string => `last ${days} days · ${n}`
// The Open + closed title's dim note: 'closed since 1 Dec 2026'; '' when no closed line is dated
export const sinceNote = (g: InsightGrid): string => (g.since ? 'closed since ' + dayText(g.since, true) : '')
