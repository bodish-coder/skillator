import type { Color } from 'claude-code'
import type { Board, Level, Machine, Usage, Watch, Window } from '../../types'
import { isOpen, paint } from './board'
import { ageText, DISK, figure, HOLD_UNKNOWN, isStale, MEM, mutedWords } from './facts'
import { shiftText } from './shift'
import type { ShiftView } from './shift'

// F48, design §7: the band's lines - always on, green when fine - the narrow
// two-line fold and the status line's text. Pure; band.tsx draws them.

export const NARROW_COLUMNS = 110
const FACTS_OLD_MS = 3 * 60 * 1000          // a machine poll missed twice: its facts show their age

export type Counts = { open: number; progress: number; coded?: number; testing: number; live?: number; blocked: number; decision: number }
export type BandInput = {
  watch: Watch; machine: Machine | null; usage: Usage | null
  relay: string | null              // "RUN-0012 2/4": the first run not all done
  counts: Counts | null; narrow: boolean; cols: number; now: number
  me?: string | null                // F97: the session owner's @handle (team.ts meOf), none null
  session?: string | null           // F109: this session's sid (team.ts sessionTag), none null
  handoff?: string | null           // F130: pending handoff recipient handle (e.g. '@vidul'), none null
  yoda?: Yoda | null                // F219: code-yoda's level (yodaOf), not a repo null
  model?: string | null             // F222: the session's model id ($.session.model), none null
  effort?: string | number | null   // F312: the main loop's effort (turn.step), not known null
  shift?: ShiftView | null          // F279: shift-cortana's arm (hooks/lib/shift.ts readShift), none null
}
// One Seg for band, health and runs lines: bold is health's headings, drop the band's fold order.
export type Seg = { text: string; color?: Color; dim?: boolean; inverse?: boolean; bold?: boolean; underline?: boolean; drop?: 1 | 2 | 3 }
// Control bytes out of text a file or a program supplied (a tab is a space): no ESC reaches
// the pane or the terminal, no newline makes a row two. The pane, the ops app and git's parse.
export const clean = (t: string) => t.replace(/\t/g, ' ').replace(/[\x00-\x08\x0a-\x1f\x7f-\x9f]/g, '')

// F219: code-yoda's level from .skillator/grayskull.md's `code-yoda: <level>` line - no file
// is off, a file without the line is full. The words carry the colour, nothing else does.
// Any case, a trailing `# comment`; lines inside ``` fences skipped; the last line wins
// (a hand-added override stays visible); a level word it does not know is `yoda ?`.
export type Yoda = 'ultra' | 'full' | 'lite' | 'off' | 'unknown'
export function yodaOf(grayskull: string | null): Yoda {
  if (grayskull === null) return 'off'
  let level: Yoda = 'full', fenced = false
  for (const line of grayskull.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fenced = !fenced; continue }
    const v = fenced ? null : /^\s*code-yoda\s*:\s*([^#]*?)\s*(?:#.*)?$/i.exec(line)?.[1]?.toLowerCase()
    if (v != null) level = /^(ultra|full|lite|off)$/.test(v) ? v as Yoda : 'unknown'
  }
  return level
}
const YODA: Record<Yoda, Seg> = {
  ultra: { text: 'yoda strong', color: 'autoAccept' }, full: { text: 'yoda wise', color: 'success' },
  lite: { text: 'yoda bright', color: 'warning' }, off: { text: 'yoda sad', color: 'error' },
  unknown: { text: 'yoda ?', color: 'warning' },
}
export const yodaSeg = (y: Yoda): Seg => YODA[y]

// F222: claude-opus-5-5[1m] -> `Opus 5.5 1M`, a date tail dropped; an id it cannot read shows as given.
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[([a-z0-9]+)\])?$/i.exec(id)
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}${m[4] ? ' ' + m[4].toUpperCase() : ''}` : clean(id)
}

// F312: the strength in the board's words - the engine's `medium` is `med`, a number is itself.
export const strengthName = (effort: string | number): string => (effort === 'medium' ? 'med' : clean(String(effort)))

const LEVEL_COLOR: Record<Level, Color> = { green: 'success', amber: 'warning', red: 'error' }
const GLYPH: Record<Level, string> = { green: '●', amber: '▲', red: '■' }

// Open = [ ] [~] [c] [%] [^] [!] [?]; deferred and closed are not open (tickets-zordon, pending).
export function countsOf(board: Board | null): Counts | null {
  if (!board || board.error) return null
  const n = (b: string) => board.tickets.filter(t => t.box === b).length
  return { open: board.tickets.filter(isOpen).length, progress: n('~'), coded: n('c'), testing: n('%'), live: n('^'), blocked: n('!'), decision: n('?') }
}

// F95: the status line: `ops [@me] <p> pending | <i> in progress | <t> total · 5h <pct>`, 7d
// after it only while the line stays within STATUS_MAX; F97: past that the handle goes too,
// and the handle-less line is shown whatever its length. A figure past 15 minutes says so;
// none is left out, never a stale one shown as live.
const STATUS_MAX = 60
export function statusText(c: Counts | null, u: Usage | null, now: number, me: string | null, handoff?: string | null): string {
  const counts = !c ? '-'
    : `${c.open - c.progress - (c.coded ?? 0) - c.testing - (c.live ?? 0) - c.blocked - c.decision} pending | ${c.progress} in progress | ${c.open} total`
  const part = (label: string, w: Window | null | undefined) => (w ? ` · ${label} ${w.pct}%${isStale(w, now) ? ' (stale)' : ''}` : '')
  const five = part('5h', u?.five), seven = part('7d', u?.seven)
  const head = (who: string | null) => `ops ${who ? who + ' ' : ''}${counts}`
  if (handoff) {
    const ho = ` → ${handoff}`
    const triesWithHandoff = [
      head(me) + five + seven + ho,
      head(null) + five + seven + ho,
      head(null) + five + ho,
      head(null) + ho,
    ]
    const found = triesWithHandoff.find(t => t.length <= 80)
    if (found) return found
  }
  const tries = [head(me) + five + seven, head(me) + five, head(null) + five]
  return tries.find(t => t.length <= STATUS_MAX) ?? tries[2]!
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const two = (n: number) => String(n).padStart(2, '0')
function resetsText(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `resets ${DAYS[d.getDay()]} ${two(d.getHours())}:${two(d.getMinutes())}`
}

// One usage window: fresh host figures bare; a stale one, or one from watch-cortana's
// file, dim with its age; none `-`. relay's decision, when known, colours a held window.
function windowSegs(label: string, w: Window | null, now: number, held: boolean): Seg[] {
  if (!w) return [{ text: label + ' ' }, { text: '-', dim: true }]
  if (isStale(w, now) || w.source === 'watch-cortana') return [{ text: label + ' ' }, { text: `${w.pct}% (${ageText(w, now)})`, dim: true }]
  return [{ text: label + ' ' }, { text: `${w.pct}%`, color: held ? 'warning' : 'success' }]
}

function figSegs(label: string, bytes: number | null | undefined, t: typeof DISK | typeof MEM): Seg[] {
  const f = figure(bytes ?? null, t)
  if (f.level === null) return [{ text: label + ' ' }, { text: '?', dim: true }]
  return [{ text: label + ' ' }, { text: f.level === 'amber' ? f.text + ' low' : f.text, color: LEVEL_COLOR[f.level] }]
}

const join = (parts: Seg[][], sep = '  '): Seg[] => parts.flatMap((p, i) => (i ? [{ text: sep, drop: p[0]?.drop }, ...p] : p))
const width = (line: Seg[]) => line.reduce((s, x) => s + x.text.length, 0)

// The red line: why, what is held, how to clear it (mock m-band).
function redLine(w: Watch): Seg[] {
  const disk = w.reasons.some(r => r.startsWith('disk')), mem = w.reasons.some(r => r.startsWith('mem'))
  const fix = disk && mem ? 'Free disk space and memory' : mem ? 'Free memory' : 'Free space'
  return [{ text: ` ■ HOLD  ${w.reasons.join('. ')}. New relay stages and GREEN runs are held. ${fix}, then /ops resume. `, color: 'error', inverse: true }]
}

// F279 (DESIGN 12b): shift-cortana's arm on a line of its own, under the band - armed in the
// warning colour (band.tsx puts the [ shift off ] button after it), expired dim, off no line.
export function shiftLine(v: BandInput): Seg[] | null {
  const t = shiftText(v.shift ?? null, v.narrow, v.now)
  return t === null ? null : [{ text: t, ...(v.shift?.state === 'armed' ? { color: 'warning' as Color } : { dim: true }) }]
}

export function bandSegs(v: BandInput): Seg[][] {
  const sl = shiftLine(v)
  const lines = bandBody(v)
  return sl ? [...lines, sl] : lines
}

function bandBody(v: BandInput): Seg[][] {
  const { watch: w, machine: m, usage: u, now } = v
  if (w.level === 'red') return [redLine(w)]
  const held = (u?.decision ?? '').startsWith('HOLD')
  const held7 = held && / 7d$/.test(u?.decision ?? '')
  const lead: Seg[] = [{ text: GLYPH[w.level], color: LEVEL_COLOR[w.level] }, { text: ' ops' + (v.me ? ' ' + v.me : '') + (v.session ? ' ' + v.session : '') }]
  const yoda: Seg[][] = [...(v.yoda ? [[yodaSeg(v.yoda)]] : []), ...(v.model ? [[{ text: modelName(v.model) + (v.effort != null ? ' ' + strengthName(v.effort) : '') }]] : [])]
  const disk = figSegs('disk', m?.diskFree, DISK), mem = figSegs('mem', m?.memFree, MEM)
  const five = windowSegs('5h', u?.five ?? null, now, held && !held7)
  const seven = windowSegs('7d', u?.seven ?? null, now, held7)
  const locks: Seg[] = !m ? [{ text: 'locks ' }, { text: '?', dim: true }]
    : m.locks.length ? [{ text: 'locks ' }, { text: `${m.locks.length} stale`, color: 'warning' }]
    : [{ text: 'locks ' }, { text: 'ok', color: 'success' }]
  const extra: Seg[][] = []
  if (m?.hold) extra.push([{ text: `${m.hold === HOLD_UNKNOWN ? 'held (reason unknown)' : 'held'} - /ops resume to release`, color: 'warning' }])
  if (m?.mute) extra.push([{ text: mutedWords(m.mute), color: 'warning' }])          // F87
  if (m && now - m.at > FACTS_OLD_MS) extra.push([{ text: `facts ${Math.floor((now - m.at) / 60000)}m old`, dim: true }])

  if (v.narrow) {
    const c = v.counts
    const counts: Seg[][] = c ? [[{ text: `${c.open} open` },
      ...([['~', c.progress], ['c', c.coded ?? 0], ['%', c.testing], ['^', c.live ?? 0], ['!', c.blocked], ['?', c.decision]] as const)
        .filter(([, n]) => n > 0).flatMap(([b, n]): Seg[] => [{ text: ' ' }, { text: '●' + n, color: paint(b) }])]] : []
    const one = join([lead, ...yoda, ...counts, ...(v.relay ? [[{ text: v.relay }]] : []), disk, mem])
    const amberWords: Seg[][] = m?.locks.length ? [[{ text: 'locks ' }, { text: `${m.locks.length} stale`, color: 'warning' }]] : []
    const ho: Seg[][] = v.handoff ? [[{ text: '→ ' + v.handoff, color: 'suggestion' }]] : []
    const second = join([[{ text: "" }], five, seven, ...amberWords, ...extra, ...ho,
      [{ text: '/pending  /list-tickets  /ops opens the pane', dim: true }]])
    return [one, second]
  }

  const resets = w.level === 'green' && u?.seven && !isStale(u.seven, now) && u.seven.source === 'host'
    ? resetsText(u.seven.resetsAt) : null
  const sevenR: Seg[] = resets ? [...seven, { text: ' ', drop: 1 }, { text: resets, dim: true, drop: 1 }] : seven
  const relay: Seg[][] = v.relay ? [[{ text: 'relay ' + v.relay, drop: 2 }]] : []
  const ho: Seg[][] = v.handoff ? [[{ text: '→ ' + v.handoff, color: 'suggestion', drop: 3 }]] : []
  let line = join([lead, ...yoda, disk, mem, five, sevenR, ...relay, locks, ...extra, ...ho])
  // Too wide: the reset time goes first, then the relay run, then handoff; past that the Text truncates.
  for (const level of [1, 2, 3] as const) {
    if (width(line) <= v.cols) break
    line = line.filter(s => s.drop !== level)
  }
  return [line]
}

export function bandLines(v: BandInput): string[] {
  return bandSegs(v).map(l => l.map(s => s.text).join(''))
}
