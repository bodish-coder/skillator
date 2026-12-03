import type { Color } from 'claude-code'
import type { Board, Box, Filter, Priority } from '../../types'
import { GROUPS, HEADING, insightMatch, OPEN, paint, PRIORITIES, STATE_NAME } from './board'
import { cells, prefix } from './cells'

// F215: the Dashboard's ticket insights - totals and counts by status, priority, owner and app.
// Pure; pane.tsx and the ops app draw it. Every count is insightMatch (board.ts), the predicate
// the Tickets filter uses for Filter.only, so a row's link opens exactly the tickets it counted.
// insightPriority (tag, else a Pn; body word) sits beside insightMatch in board.ts - an import
// from here would be a cycle - and is re-exported for the model's callers.
export { insightPriority } from './board'
// note: a group heading or a sum line - drawn dim, never a link (F223)
// F227: strong - a Sum or Total note, drawn bold rather than dim
export type InsightRow = { key: string; label: string; count: number; color?: Color; note?: true; strong?: true }
export type InsightSection = { id: 'status' | 'priority' | 'owner' | 'app'; title: string; color: Color; rows: InsightRow[]; more: number }
// F223: Owner priority - one line per owner (every named one, then Unowned), a cell per priority
// (P1..P5, then '' for Unranked), the line's total, and a Total line of the column sums (notes).
export type InsightGridLine = { owner: InsightRow; cells: InsightRow[]; total: InsightRow }
export type InsightGrid = { title: string; color: Color; pris: string[]; lines: InsightGridLine[]; sums: InsightGridLine }
export type Insights = { totals: InsightRow[]; sections: InsightSection[]; grid: InsightGrid }

export const INSIGHT_CAP = 5                                          // named owners drawn; the rest are "+n more" (B47: every app is drawn)
export const INSIGHT_OPEN: string[] = GROUPS.map(g => g.box)          // the groups a link opens on Tickets: all of them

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
  if (kind === 'op') {
    const slash = value.lastIndexOf('/')
    if (slash < 0) return value
    return `${value.slice(0, slash) || 'Unowned'} ${value.slice(slash + 1) || 'Unranked'}`
  }
  return capital(kind)   // open, deferred, closed, total
}

export function ticketInsights(board: Board | null, ownerCap = INSIGHT_CAP): Insights | null {
  if (!board || board.error) return null
  const tickets = board.tickets
  const row = (key: string, color?: Color): InsightRow =>
    ({ key, label: insightLabel(key), count: tickets.filter(t => insightMatch(t, key)).length, ...(color ? { color } : {}) })
  // a tag's named values over open tickets, most tickets first then by name; the unset row after them
  const ranked = (kind: 'owner' | 'app', values: string[], cap = Infinity) => {
    const named = [...new Set(values)].map(v => row(kind + ':' + v, hueOf(v))).filter(r => r.count > 0)
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, undefined, { numeric: true }))
    const unset = row(kind + ':', kind === 'owner' ? 'warning' : undefined)
    return { rows: [...named.slice(0, cap), ...(unset.count ? [unset] : [])], more: Math.max(0, named.length - cap), all: [...named, unset] }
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
  const owner = ranked('owner', tickets.flatMap(t => (t.owner ? [t.owner] : [])), ownerCap)
  const app = ranked('app', tickets.flatMap(t => t.apps))
  const gridLine = (o: InsightRow): InsightGridLine => {
    const handle = o.key.slice('owner:'.length)
    return { owner: { ...o, note: true }, total: strong(note('op-total:' + handle, 'Total', o.count)),
      cells: pris.map((p, i) => ({ ...row(`op:${handle}/${p}`), ...(priority[i]!.color ? { color: priority[i]!.color } : {}) })) }
  }
  return {
    totals: [row('open'), row('deferred'), row('closed'), row('total')],   // open + deferred + closed = total
    sections: [
      { id: 'status', title: 'Status', color: HEADING, more: 0,
        rows: [...state('Open', 'open', OPEN), ...state('Parked', 'deferred', ['>']), ...state('Closed', 'closed', ['x', '-'])] },
      { id: 'priority', title: 'Priority (open)', color: HEADING, more: 0, rows: [...priority, sum('priority', priority)] },
      { id: 'owner', title: 'Owner (open)', color: HEADING, more: owner.more, rows: [...owner.rows, sum('owner', owner.all)] },
      // a ticket can carry several apps, so this sum can pass Open
      { id: 'app', title: 'App (open)', color: HEADING, more: app.more, rows: [...app.rows, sum('app', app.all)] },
    ],
    grid: { title: 'Owner priority (open)', color: HEADING, pris,
      lines: owner.all.filter(o => o.count > 0).map(gridLine),
      sums: { owner: strong(note('op-sum', 'Total', 0)), cells: priority.map(p => strong(note('op-sum:' + p.key, p.label, p.count))),
        total: strong(note('op-sum:total', 'Total', row('open').count)) } },
  }
}

// The rows that are links, in the order a cursor walks them: totals, each section, then the Owner
// priority cells line by line. A zero row and a note are text. Given `cols`, the grid's cells count
// only when the grid is drawn at that width (insightGridLayout), so the cursor never lands off screen.
export const insightLinks = (m: Insights, cols?: number): InsightRow[] =>
  [...m.totals, ...m.sections.flatMap(s => s.rows),
    ...(cols === undefined || insightGridLayout(m.grid, cols) ? m.grid.lines.flatMap(l => l.cells) : [])]
    .filter(r => r.count > 0 && !r.note)

// F223: the Owner priority columns in `cols` cells - the owner label, then one per priority, Unranked
// and Total, one cell apart. Too wide: P4/P5 go when every line has 0 there, then the headings
// shorten, then the label narrows (to 4 at least). Still too wide: null, and the grid is not drawn.
export type InsightGridCol = { pri: string; head: string; w: number }   // pri 'total' is the Total column
export function insightGridLayout(g: InsightGrid, cols: number): { lw: number; cols: InsightGridCol[] } | null {
  const zero = (i: number) => g.sums.cells[i]!.count === 0
  const fit = (short: boolean, drop: boolean): InsightGridCol[] => [
    ...g.pris.map((p, i) => ({ pri: p, head: p || (short ? 'Unr' : 'Unranked'), w: p ? 4 : short ? 5 : 9, i }))
      .filter(c => !(drop && (c.pri === 'P4' || c.pri === 'P5') && zero(c.i))).map(({ i: _i, ...c }) => c),
    { pri: 'total', head: short ? 'Tot' : 'Total', w: short ? 5 : 6 },
  ]
  const lw0 = Math.max(...[...g.lines, g.sums].map(l => cells(l.owner.label)), 6)
  for (const [short, drop] of [[false, false], [false, true], [true, true]] as const) {
    const c = fit(short, drop), need = c.reduce((n, x) => n + x.w + 1, 0)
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
export const insightClosedOnly = (key: string | null | undefined): boolean => key === 'closed' || key === 'box:x' || key === 'box:-'
// The rows no open ticket matches: their count line counts the tickets shown, not the open ones.
export const insightNotOpen = (key: string | null | undefined): boolean => insightClosedOnly(key) || key === 'deferred' || key === 'box:>'

// The Tickets filter a row opens: nothing but the row, closed tickets shown when the row counts them.
export const insightFilter = (key: string): Filter => ({
  app: null, who: null, mine: false,
  showDone: key === 'total' || insightClosedOnly(key),
  only: key === 'total' ? null : key,
})

// Layout both surfaces share: 4 columns from 80, 2 from 36, else 1; two cells between columns.
export const insightCols = (cols: number): number => (cols >= 80 ? 4 : cols >= 36 ? 2 : 1)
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
