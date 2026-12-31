// The ops app's frames (design D5 Drawing, laid out as the owner-approved mock). Pure:
// a State gives exactly `rows` lines, each at most `cols` cells - tab bar first, then a
// blank line, the body (tickets, runs, health, team or the assign box, with the toast
// and notes at its foot), a blank, the count line, the keys line and the band last
// (one line from 80 columns, two below). Nothing ever wraps: every line is cut, the cut
// segment ends in '…'. No Claude Code-only words: this runs beside any CLI. app.ts
// writes what frame() returns; tests read it as text.
import type { Color } from 'claude-code'
import type { Seg as BaseSeg } from '../hooks/lib/bandlines'
import { clean, NARROW_COLUMNS } from '../hooks/lib/bandlines'
import { shiftText } from '../hooks/lib/shift'
import { cells, cut, prefix } from '../hooks/lib/cells'
import { isSettled, noStagesText } from '../hooks/lib/runs'
import { isActionRunning } from '../hooks/lib/explorer'
import { sessionLines, sessionRow } from '../hooks/lib/healthlines'
import type { Model } from '../hooks/lib/ticketsmodel'
import type { Box, Level, Machine, RunView, Stage, Ticket, Usage, Window } from '../types'
import type { State, PointerAction, SkillGuide, HelpItem } from './state'
import { connectFields, connectWindow, graphFields, insightCursor, testerViewOf, pointerModal, decideLines, dialogLines, engageLines, filteredSkills, formLines, helpCommand, noLiveTester, peopleOf, reconcileLines, runsCursor, setupLines, SKILLS, COMMANDS, HELP_ITEMS, startRunLines, teamRow, viewIsDefault, viewOf } from './state'
import { cleanIntakeText, intakeDetails } from '../hooks/lib/intake'
import { documentationText } from '../hooks/lib/documents'
import { armLines, wrapWords } from '../hooks/lib/teamsarm'
import { messageLines, pendingHandoffOf, selectedOf, shownMsgs, unreadCount } from '../hooks/lib/inbox'
import { peerTabLines, peersPanel } from '../hooks/lib/peers'
import { buildModel, chipsShown, documentationRows, expandedDescription, headKey, HEAD, isDecidable, isHead, isUserHead, isUserSectionOpen, missingNotice, missingTags, offsetFor, rowPerson, isTestingBox, shortTitle, wrapDescription } from '../hooks/lib/ticketsmodel'
import type { UserSection } from '../hooks/lib/ticketsmodel'
import { engageOf, isFinished, modeOf, runCollapseHead, runDetails, runStatus, RUNS_SECTIONS, sectionHead, sectionStatus, stageDetailLines, stageStatus, stageSummaryParts, statusColor } from '../hooks/lib/runlines'
import { treeLines } from '../hooks/lib/agents'
import { canCompleteDocumentation, DOCUMENTATION_FILTER, HEADING, holderChips, isDocumentationId, isOpen, paint, PRIORITIES, STATE_COLOR, priorityFilterOptions, prioritySelectors, testerOf, visible } from '../hooks/lib/board'
import { ageText, DISK, figure, GiB, HOLD_UNKNOWN, isStale, MEM, MUTED_HOW, mutedWords } from '../hooks/lib/facts'
import type { Limits } from '../hooks/lib/facts'
import { ticketsOf } from '../hooks/lib/team'
import { FIVE_HOLD_PCT, resetsText, updateCommandLines, usageColor, WEEKLY_STOP_PCT } from '../hooks/lib/healthlines'
import { runLines as runTabLines } from './runtab'
import { actionConfirmSegs, commitBlock, explorerBody } from './explorer'
import { connectRows } from '../hooks/lib/teamsconnect'
import { DASHBOARD_WIDE, dashboardPanels, fitParts, gitSummary, quickWords } from '../hooks/lib/dashboard'
import { hasValue, orderedRules, ruleMatchLine, ruleOptions, ruleReads, ruleSummary } from '../hooks/lib/rules'
import { dayText, failNote, hueOf, insightCols, insightLinkable, insightGridCell, insightGridLabel, insightGridLayout, insightGridRow, insightLabel, insightText, insightWidth, recentlyClosed, recentNote, recentTitle, sinceNote, TESTER_HINT, TESTER_VIEW, ticketInsights } from '../hooks/lib/insights'
import type { InsightGrid, InsightGridLine, InsightRow } from '../hooks/lib/insights'
import { codexTarget } from './codex-session-ui'

export type Seg = BaseSeg & { action?: PointerAction }
const hot = (text: string, name: string, shift = false, isDim = false): Seg => ({
  text: text.startsWith('[') && text.endsWith(']') ? text : `[${text}]`,
  ...(isDim ? { dim: true } : { color: 'suggestion' as Color }),
  action: { kind: 'key', key: { name, shift } },
})
const actionLine = (line: Seg[], action: PointerAction): Seg[] => line.map(s => ({ ...s, action: s.action ?? action }))

// plain: text only, no SGR at all - for readers of text (--once without colour, a host's
// notification, tests). Colour off alone drops only the colours (F89: NO_COLOR asks no more).
export type Paint = { color: boolean; ascii: boolean; plain?: boolean }
// A seg whose meaning rides on its colour: `mono` is what it reads with colour off or --ascii.
type Mono = Seg & { mono?: string }

// Theme names → SGR (CONSTRAINTS); 'text' and any other name draw in the default colour.
const SGR: Record<string, string> = { warning: '33', error: '31', permission: '35', autoAccept: '95', claude: '38;5;208', success: '32', suggestion: '36', inactive: '2', ide: '94' }
// F232: a raw '#rrggbb' (board.ts HEX, HEADING) as the nearest xterm-256 cube colour - 256 colours
// draw everywhere (macOS Terminal, tmux without Tc), 24-bit does not; any other unknown name, the default
const CUBE = [0, 95, 135, 175, 215, 255]
const sgrOf = (c: string): string | undefined => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  if (!m) return SGR[c]
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map(h => {
    const v = parseInt(h, 16)
    return CUBE.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(CUBE[best]! - v) ? i : best), 0)
  }) as [number, number, number]
  return `38;5;${16 + 36 * r + 6 * g + b}`
}
const HIGHLIGHT = ['1', '97', '44']
export const BUTTON_BG = '48;5;237'
const ROW_ACTIONS = new Set<string>(['row', 'insight', 'recent', 'person', 'reconcile', 'rule-row', 'help-skill'])
export function isButtonAction(a?: PointerAction): boolean {
  return !!a && !ROW_ACTIONS.has(a.kind)
}

// --ascii: the design's map, plus the arrows, marks, dashes and box lines a raster console
// font lacks. Every glyph used maps to one cell except '…', which becomes three.
const ASCII: Record<string, string> = {
  '●': '*', '▲': '^', '■': '#', '█': '=', '░': '-', '…': '...', '▾': 'v', '▸': '>',
  '✓': '+', '✗': 'x', '→': '>', '←': '<', '↑': '^', '↓': 'v', '•': '*', '›': '>', '‹': '<', '—': '-', '–': '-',
  '┌': '+', '┐': '+', '└': '+', '┘': '+', '─': '-', '│': '|', '·': '.', '↻': 'r',
}
const ASCII_RE = new RegExp('[' + Object.keys(ASCII).join('') + ']', 'g')

export function glyph(s: string, ascii: boolean): string {
  return ascii ? s.replace(ASCII_RE, c => ASCII[c] ?? c) : s
}

// F215 review: the cell measure lives in hooks/lib/cells.ts so the pane's insight model shares it
export { cells }

export function fit(s: string, cols: number): string {
  return cells(s) <= cols ? s : cols <= 0 ? '' : prefix(s, cols - 1) + '…'
}

export function plain(segs: Seg[]): string {
  return segs.map(s => s.text).join('')
}

export function ansi(segs: Seg[], p: Paint): string {
  return segs.map(s => {
    const text = glyph(!p.color ? (s as Mono).mono ?? s.text : s.text, p.ascii)
    if (p.plain || !text) return text
    const codes: string[] = []
    const add = (c: string | undefined) => { if (c && !codes.includes(c)) codes.push(c) }
    // F89: a highlight (selected row, focused field, active tab) is bold bright white on
    // blue - plain inverse reads poorly on coloured text and some themes; colour off keeps inverse
    if (p.color && s.inverse) HIGHLIGHT.forEach(add)
    else {
      add(p.color && s.color ? sgrOf(s.color) : undefined)
      add(s.dim ? '2' : undefined)
      add(s.bold ? '1' : undefined)
      add(s.underline ? '4' : undefined)
      add(s.inverse ? '7' : undefined)
      add(p.color && isButtonAction(s.action) ? BUTTON_BG : undefined)
    }
    return codes.length ? `\x1b[${codes.join(';')}m${text}\x1b[0m` : text
  }).join('')
}


export function paintScreen(lines: string[]): string {
  return '\x1b[H' + lines.join('\x1b[K\r\n') + '\x1b[K'
}

// One line cut to `cols` cells: the segment that crosses the limit is cut and ends in
// `ell`, the rest dropped.
function fitSegs(line: Seg[], cols: number, ell = '…'): Seg[] {
  const segs = line.map(s => ({ ...s, text: clean(s.text) }))
  if (segs.reduce((n, s) => n + cells(s.text), 0) <= cols) return segs
  let room = cols - cells(ell)
  if (room < 0) return [{ text: prefix(ell, Math.max(0, cols)) }]
  const out: Seg[] = []
  for (const s of segs) {
    const n = cells(s.text)
    if (n < room) { out.push(s); room -= n; continue }
    out.push({ ...s, text: prefix(s.text, room) }, { text: ell })
    return out
  }
  return out
}

const width = (line: Seg[]) => line.reduce((n, s) => n + cells(s.text), 0)
const dim = (text: string): Seg => ({ text, dim: true })
const join = (parts: Seg[][], sep: string): Seg[] => parts.flatMap((p, i) => (i ? [{ text: sep }, ...p] : p))
const LEVEL_COLOR: Record<Level, Color> = { green: 'success', amber: 'warning', red: 'error' }

// `right` against the right edge when both fit with two cells between, else `left` alone.
function spread(left: Seg[], right: Seg[], cols: number): Seg[] {
  const gap = cols - width(left) - width(right)
  return right.length && gap >= 2 ? [...left, { text: ' '.repeat(gap) }, ...right] : left
}

type Keyed = { key: string; segs: Seg[] }

// The window of `h` lines that keeps item `id` (line 'row:'+id and its chips, or a header) in view;
// when lines are left below it, the last line says so. `from`: the first line to show while
// `id` is in view there; a row's action carries it, so a click does not move the list (F273).
function windowOf(lines: Keyed[], id: string | null, h: number, area?: 'tickets' | 'runs' | 'messages' | 'run' | 'docs', from = 0): Seg[][] {
  const last = Math.max(0, lines.length - h)
  const m = { lines: lines.map(l => ({ key: l.key, rows: 1 })) } as Pick<Model, 'lines'> as Model
  const at = Math.min(from, last)
  const top = last && h > 1 && id ? Math.min(offsetFor(m, id, at, h - 1) ?? at, last) : 0
  if (area) lines = lines.map(l => ({ ...l, segs: /^(row:|head:)/.test(l.key) ? actionLine(l.segs, { kind: 'row', area, id: l.key.startsWith('row:') ? l.key.slice(4) : l.key, ...(area === 'runs' ? { top } : {}) }) : l.segs }))
  if (!last) return lines.map(l => l.segs)
  if (h <= 1) return h ? [lines[0]!.segs] : []
  return top < last ? [...lines.slice(top, top + h - 1).map(l => l.segs), [dim('  …')]] : lines.slice(last).map(l => l.segs)
}

// --- the fixed lines ---

const TABS: [State['tab'], string][] = [['dashboard', '1 Dashboard'], ['tickets', '2 Tickets'], ['health', '3 Health'], ['messages', '4 Messages'], ['explorer', '5 Explorer'], ['run', '6 Build'], ['help', '7 Help'], ['runs', '8 Workflows'], ['priorities', '9 Setup'], ['docs', '0 Docs'], ['peers', 'Peers']]

function tabsLines(s: State): Seg[][] {
  // F66: the unread count rides on the Messages label
  const unread = unreadCount(s.messages, s.msgRead)
  const label = (id: State['tab'], l: string) => {
    if (id === 'messages') {
      const word = s.cols < 48 ? '4 Msgs' : l
      return unread ? `${word} (${unread})` : word
    }
    if (s.cols <= 40) {
      if (id === 'dashboard') return '1 Dash'
      if (id === 'explorer') return '5 Exp'
      if (id === 'runs') return '8 Flows'
      if (id === 'priorities') return '9 Setup'
    }
    return l
  }
  const tabs = TABS.map(([id, l]): Seg[] => {
    const full = label(id, l)
    if (id === s.tab) return actionLine([{ text: full, inverse: true, bold: true }], { kind: 'tab', tab: id })
    if (id === 'messages' && unread) return actionLine([{ text: full, color: 'suggestion', bold: true }], { kind: 'tab', tab: id })
    if (id === 'peers') return actionLine([{ text: full }], { kind: 'tab', tab: id })   // F277: no digit key, so no 2-cell highlight
    return actionLine([{ text: full.slice(0, 2), color: 'suggestion' }, { text: full.slice(2) }], { kind: 'tab', tab: id })
  })
  const right: Seg[] = s.repo ? [{ text: 'ops', color: 'permission', bold: true }, dim(' · '), { text: s.repo, color: 'suggestion' }] : [{ text: 'ops', color: 'permission', bold: true }]
  const rows: Seg[][] = []
  const requestedGap = s.cols < 48 ? 1 : s.cols < 60 ? 2 : 3
  const tabsAndBadge = tabs.reduce((n, tab) => n + width(tab), width(right) + 3)
  const compact = requestedGap === 3 && tabsAndBadge + 3 * (tabs.length - 1) > s.cols
    && tabsAndBadge + 2 * (tabs.length - 1) <= s.cols
  const gap = ' '.repeat(compact ? 2 : requestedGap)
  let row: Seg[] = [{ text: ' ' }]
  for (const [i, tab] of tabs.entries()) {
    const separator = row.length > 1 ? gap : ''
    // F277: the last tab (Peers) keeps the badge's room beside it, or wraps - the badge is never dropped
    const badge = i === tabs.length - 1 ? 2 + width(right) : 0
    if (row.length > 1 && width(row) + separator.length + width(tab) + badge > s.cols) {
      rows.push(row)
      row = [{ text: ' ' }, ...tab]
    } else {
      row.push({ text: separator }, ...tab)
    }
  }
  rows.push(spread(row, right, s.cols))
  return rows
}

// "7 open (6 pending · 1 in progress · 0 blocked · 0 decision) · 2 deferred", over the
// tickets the filter shows; a filter in force says what it hides instead.
function countLine(s: State, m: Model): Seg[] {
  if (!s.board || s.board.error) return []
  if (m.filterActive) return [{ text: m.count.text, color: 'suggestion' }]
  const pool = visible(s.board, { ...s.filter, showDone: true }, s.me)
  const n = (b: Box) => pool.filter(t => t.box === b).length
  const open = pool.filter(isOpen).length
  // Name coded, testing and live only when present to conserve columns.
  const head = `${open} open (${n(' ')} pending · ${n('~')} in progress` + (n('c') ? ` · ${n('c')} coded` : '') + (n('%') ? ` · ${n('%')} testing` : '')
    + (n('^') ? ` · ${n('^')} live` : '')
    + ` · ${n('!')} blocked · ${n('?')} decide)`
    + (n('>') ? ` · ${n('>')} deferred` : '')
  // Done shown: the closed count too when it fits (the Done and Cancelled heads carry it anyway).
  const closed = ` · ${n('x') + n('-')} closed`
  const withClosed = !!(s.filter.showDone && n('x') + n('-') && cells(head + closed) <= s.cols)
  const segs: Seg[] = [
    { text: `${open} open`, bold: true },
    dim(' ('),
    { text: `${n(' ')} pending`, color: n(' ') ? paint(' ') : undefined },
    dim(' · '),
    { text: `${n('~')} in progress`, color: n('~') ? paint('~') : undefined, dim: !n('~') },
  ]
  if (n('c')) segs.push(dim(' · '), { text: `${n('c')} coded`, color: paint('c') })
  if (n('%')) segs.push(dim(' · '), { text: `${n('%')} testing`, color: paint('%') })
  if (n('^')) segs.push(dim(' · '), { text: `${n('^')} live`, color: paint('^') })
  segs.push(dim(' · '), { text: `${n('!')} blocked`, color: n('!') ? paint('!') : undefined, dim: !n('!') })
  segs.push(dim(' · '), { text: `${n('?')} decide`, color: n('?') ? paint('?') : undefined, dim: !n('?') })
  segs.push(dim(')'))
  if (n('>')) segs.push(dim(' · '), dim(`${n('>')} deferred`))
  if (withClosed) segs.push(dim(' · '), { text: `${n('x') + n('-')} closed`, color: paint('x') })
  return segs
}

function keysOf(s: State, m: Model): Seg[][] {
  const h = (text: string, key: string) => [hot(text, key)]
  const move: Seg[] = [
    { text: '[↑', color: 'suggestion', action: { kind: 'key', key: { name: 'up' } } },
    { text: '↓ move]', color: 'suggestion', action: { kind: 'key', key: { name: 'down' } } },
  ]
  const cancel = h('esc cancel', 'escape'), quit = h('q quit', 'q')
  const field: Seg[] = [
    { text: '[tab', color: 'suggestion', action: { kind: 'key', key: { name: 'tab' } } },
    dim(' / '),
    { text: 'shift-tab field]', color: 'suggestion', action: { kind: 'key', key: { name: 'tab', shift: true } } },
  ]
  const helpRun: Seg[] = [{ text: '[r run]', color: 'suggestion', action: { kind: 'help-run' } }]
  const helpCopy: Seg[] = [{ text: '[c copy ref]', color: 'suggestion', action: { kind: 'help-copy' } }]
  if (s.help?.runPrompt !== null && s.help?.runPrompt !== undefined) return [[dim('[type args (optional)]')], h('enter confirm', 'return'), cancel]
  if (s.help?.filtering) return [[dim('type filter')], h('enter apply', 'return'), cancel]
  if (s.help?.expanded) return [move, h('enter/esc back', 'return'), helpRun, h('/ filter', '/'), helpCopy, cancel]
  if (s.help || s.tab === 'help') return [move, h('enter doc', 'return'), helpRun, h('/ filter', '/'), helpCopy, cancel]
  if (s.setup?.confirmLogin) return [h('y sign in', 'y'), h('n cancel', 'n'), cancel]
  if (s.setup?.confirmClear) return [h('y clear', 'y'), h('n cancel', 'n')]
  if (s.setup?.page === 'connect') return [move, h('enter choose', 'return'), h('space change', 'space'), h('esc back', 'escape')]   // F245
  if (s.setup) return [field, h('space on/off', 'space'), h('enter activate/save', 'return'), cancel]
  if (s.person) return [field, h('enter add', 'return'), cancel]
  if (s.autoPriority) {
    if (s.autoPriority.busy) return []
    if (s.autoPriority.option !== undefined) return [move, h('enter select', 'return'), h('esc back', 'escape')]
    if (s.autoPriority.editing) return [move, h('enter choose', 'return'), h('p preview', 'p'), cancel]
    if (s.autoPriority.preview) return [move, h('enter save', 'return'), h('e edit scope', 'e'), cancel]
    return [h('a preview again', 'a'), h('e edit scope', 'e'), cancel]
  }
  if (s.ruleEdit) {
    if (s.ruleEdit.busy) return [[dim('Working…')]]
    if (s.ruleEdit.option !== undefined) return [move, h('space toggle', 'space'), h('esc back', 'escape')]
    return [move, [dim('1-5 level')], h('enter choose', 'return'), h('s save', 's'), cancel]
  }
  if (s.rulesPreview) {
    if (s.rulesPreview.busy) return []
    if (s.rulesPreview.preview) return [move, h('enter save', 'return'), h('p preview again', 'p'), cancel]
    return [h('p preview again', 'p'), cancel]
  }
  if (s.priorityEdit) {
    if (s.priorityEdit.busy) return [[dim('Working…')]]
    if (s.priorityEdit.preview) return [h('enter save', 'return'), cancel]
    return [...Object.keys(PRIORITIES).map(id => [hot(id, id.slice(1))]), cancel]
  }
  if (s.dialog) return s.dialogField === 'ticket' ? [[dim('type the ID')], h('tab person', 'tab'), h('enter confirm', 'return'), cancel]
    : [[{ text: '[↑', color: 'suggestion', action: { kind: 'key', key: { name: 'up' } } }, { text: '↓ person]', color: 'suggestion', action: { kind: 'key', key: { name: 'down' } } }], [{ text: '[a', color: 'suggestion', action: { kind: 'key', key: { name: 'a' } } }, dim(' / '), { text: 'd kind]', color: 'suggestion', action: { kind: 'key', key: { name: 'd' } } }], h('tab ticket', 'tab'), h('enter confirm', 'return'), cancel]
  if (s.decide) return s.decide.field === 'ticket'
    ? [[dim('type the ID')], h('tab choices', 'tab'), h('enter choose', 'return'), cancel]
    : [move, h('a assign decider', 'a'), h('h decision page', 'h'), h('q MCQ decision', 'q'), h('tab ticket', 'tab'), h('enter choose', 'return'), cancel]
  if (s.reconcile) return [move, h('space pick', 'space'), h('enter apply picked', 'return'), h('a accept all', 'a'), h('esc none', 'escape')]
  if (s.intake?.busy) return [[dim(s.intake.picking ? 'Select a path in the Windows dialog.' : 'Working…')]]
  if (s.intake?.paths) return [field, [{ text: '[F2 Browse]', color: 'suggestion', action: { kind: 'key', key: { name: 'f2' } } }],
    h(s.intake.field === 'folder' ? 'enter generate' : 'enter import', 'return'), cancel]
  if (s.intake?.edit) return [h('tab field', 'tab'), h('enter save edit', 'return'), cancel]
  if (s.intake?.draft) return [move, h('a accept', 'a'), ...(s.intake.draft.ticketId ? [] : [h('e edit', 'e'), h('x reject', 'x')]), h('i import files', 'i'), cancel]
  if (s.engage) return [h('enter engage', 'return'), cancel]
  if (s.startRun) return [field, h('space change', 'space'), h('enter confirm', 'return'), cancel]
  if (s.filterField) return [h('v reset view', 'v'), [{ text: '[←', color: 'suggestion', action: { kind: 'key', key: { name: 'left' } } }, { text: '→ field]', color: 'suggestion', action: { kind: 'key', key: { name: 'right' } } }], [{ text: '[↑', color: 'suggestion', action: { kind: 'key', key: { name: 'up' } } }, { text: '↓ value]', color: 'suggestion', action: { kind: 'key', key: { name: 'down' } } }], h('enter/esc leave', 'escape')]
  if (s.tab === 'run') {
    if (s.runForm?.mode === 'confirm') return [h('enter run', 'return'), h('n rename', 'n'), cancel]
    if (s.runForm) return [[dim('type the name')], h('enter save', 'return'), cancel]
    return [move, h('enter run', 'return'), h('n rename', 'n'), h('r rescan', 'r'), ...(s.runJob && s.runJob.ended === null ? [h('s stop', 's')] : []), quit]
  }
  if (s.explorer.action) {
    const a = s.explorer.action
    return a.conflictAi && a.result && !isActionRunning(a) ? [h('m merge-smith', 'm'), h('a abort', 'a'), h('esc close', 'escape')]
      : [...(a.args?.length ? [h('y run', 'y')] : [[dim('click a branch')]]), h('n/esc cancel', 'escape')]
  }
  if (s.tab === 'runs') {
    if (s.gitAutoAsk) return [h('y enable auto-fetch', 'y'), h('n cancel', 'n')]
    if (s.runPickerOpen) return [move, h('enter select', 'return'), h('e engage', 'e'), h('esc close', 'escape')]
    const cur = runsCursor(s)
    const enter = isHead(cur) ? (s.runsOpen.some(x => headKey(x) === cur) ? 'enter close' : 'enter open')
      : cur.startsWith('stage:') ? 'enter detail' : (s.openRunIds.includes(cur) ? 'enter collapse' : 'enter expand')
    // F275: the other tabs' "k label" badges; a key that does nothing for the row under the
    // cursor is not drawn (state.ts acts on the run at the cursor; m is the global run mode).
    // On a stage, i is the same toggle as Enter ("enter detail"): still a key, no second badge.
    const run = runAtCursor(s, cur)
    const live = !!run && !isFinished(run)
    const engage = live && !('refused' in engageOf(run, s.now)) ? [h('e engage', 'e')] : []
    const unread = !!run && s.openRunIds.includes(run.id) && (run.read !== 'ok' || isSettled(run))   // F273: r reads it again, it does not rerun it
    const rerun = !run || unread && !run.read ? [] : [h(unread ? 'r read again' : 'r rerun', 'r')]
    const push = live && run.stages.some(st => st.state === 'pending' || st.state === ' ') ? [h('p push pending', 'p')] : []
    const pickerLabel = s.cols <= 40 ? (run ? `[g ${run.id} ▾]` : '[g run ▾]') : (run ? `[g run: ${run.id} ▾]` : '[g select run ▾]')
    const picker: Seg[] = [{ text: pickerLabel, color: 'suggestion' as Color, action: { kind: 'run-picker-toggle' } }]
    return [move, h(enter, 'return'), picker, h('s start run', 's'), ...engage, ...rerun, ...push, h('m mode: ||/seq', 'm'), quit]
  }
  if (s.tab === 'health') return [[hot('r refresh', 'r')], [hot('R resume', 'R', true)], [hot('c resume CLI', 'c')], [hot('F force resume', 'F', true)], [hot('p re-read status', 'p')], quit]
  if (s.tab === 'priorities') {
    if (s.rules?.confirm) return [h('y delete', 'y'), h('n keep', 'n')]
    const usable = !!s.rules && !s.rules.loading && !s.rules.error
    const has = usable && s.rules!.list.length > 0
    const g = s.graphCfg
    return [h('s Teams setup', 's'), h('c connect', 'c'), h('x disconnect', 'x'), h('y copy URL', 'y'),
      ...(g?.configured && g.inbound !== 'webhook' ? [h(`t every minute: ${g.inbound === 'poll' ? 'on' : 'off'}`, 't')] : []),
      ...(has ? [move, h('enter edit', 'return'), h('d delete', 'd')] : []),
      ...(has && !s.rules!.invalid.length ? [h('p apply rules', 'p')] : []),
      ...(usable ? [h('n new rule', 'n')] : []), h('a Auto-assign', 'a'), h('tab switch', 'tab'), quit]
  }
  if (s.codex?.panel) {
    const selected = codexTarget(s)
    if (s.codex.busy) return [h('esc back', 'escape')]
    if (s.codex.panel.draft !== undefined) return [h('enter send', 'return'), h('esc back', 'escape')]
    return [h('n launch', 'n'), move, h('enter target', 'return'),
      ...(selected?.status === 'ready' || selected?.status === 'running' ? [h('m prompt', 'm')] : []),
      ...(s.codex.panel.cursor ? [h('x stop', 'x')] : []), h('esc back', 'escape')]
  }
  if (s.tab === 'dashboard' && s.recent) return [move, h('enter open', 'return'), h(`w ${s.recent.days === 7 ? 30 : 7} days`, 'w'), h('d back', 'd'), h('tab switch', 'tab'), quit]   // F234
  if (s.tab === 'dashboard') return [...(s.codex ? [h('j sessions', 'j')] : []), [dim(s.codex?.target ? `send to ${codexTarget(s)?.title ?? 'Codex'}` : 'copy')],
    ...quickWords(!!s.release).map(([word, k]) => h(`${k} ${word}`, k)),
    // F277: Force resume moved here from under HEALTH - the f key is live only off the insights view
    ...(s.dashInsights ? [] : [[{ text: '[f force resume]', color: 'suggestion' as Color, action: { kind: 'force-resume' } as PointerAction }]]),
    ...(s.dashInsights ? [move, h('enter open', 'return')] : []), h(s.dashInsights ? 'i overview' : 'i insights', 'i'), h('tab switch', 'tab'), quit]
  if (s.tab === 'messages') {
    return [move, h('enter open', 'return'), h(s.msgMentions ? 'f all messages' : 'f mentions', 'f'), h('m mark all read', 'm'), h('p pull', 'p'), quit]
  }
  if (s.tab === 'explorer') return [move, h('enter open/close', 'return'), h('r reload', 'r'), quit]
  if (s.tab === 'docs') return [move, h('enter open document', 'return'), h('X complete', 'X'), quit]
  if (s.tab === 'peers') return [h('tab switch', 'tab'), quit]   // F277: read-only
  if (s.showTeam) return [h('n add', 'n'), h('del remove (asks first)', 'delete'), h('l make lead', 'l'), h('esc back', 'escape'), quit]
  const sel = m.rows.find(t => t.id === m.ticket)
  const isUsrHead = isUserHead(s.selected)
  const userOpen = isUsrHead ? isUserSectionOpen(s.open as string[], s.selected!.slice(HEAD.length) as UserSection) : false
  const head = isHead(s.selected ?? m.selected) ? m.groups.find(g => headKey(g.box) === (s.selected ?? m.selected)) : undefined
  const enter = isUsrHead ? (userOpen ? 'enter close' : 'enter open') : head ? (head.open ? 'enter close' : 'enter open') : 'enter line'
  const intake = s.rows <= 12 && s.cols <= 40 ? [] : [h('i intake', 'i')]
  const priority = sel && (s.rows > 12 || s.cols > 40) ? [h('p priority', 'p')] : []
  const complete = sel && canCompleteDocumentation(sel) ? [h('X mark documented', 'X')] : []
  return [move, h(enter, 'return'), ...complete, h('a assign', 'a'), h('d decide', 'd'), ...(sel && isDecidable(sel) ? [h('D decided', 'D')] : []), h('t team', 't'), h('c reconcile', 'c'), ...intake, h('u ask', 'u'), h('r reload', 'r'), ...priority, ...(s.filter.only ? [h('e clear only', 'e')] : []), ...(viewIsDefault(s) ? [] : [h('v reset view', 'v')]), quit]
}

// F275: the run the Workflows keys act on - the run row, or a stage row's run (state.ts runIdAtCursor)
function runAtCursor(s: State, cur: string): RunView | undefined {
  const id = cur.startsWith('stage:') ? /^stage:(RUN-\S+):/.exec(cur)?.[1] : cur
  return id ? s.runs.find(r => r.id === id) : undefined
}

export function keysLines(s: State, m: Model): Seg[][] {
  if (s.teamConfirm && !s.person && !s.dialog) {
    // B25: the question is no button (a click on its "n" used to remove); y and n are their own
    return [[{ text: `remove ${s.teamConfirm} from .skillator/team.md? (y/n)`, color: 'warning' }],
      [hot('y remove', 'y'), dim(' · '), hot('n keep', 'n')]]
  }
  const ks = keysOf(s, m)
  if (!ks.length) return []
  const full = join(ks, ' · ')
  if (width(full) <= s.cols) return [full]

  // If terminal height is too constrained to permit wrapping without breaking body viewport
  if (s.rows < 8) return [fitSegs(full, s.cols)]

  // Try 2 lines: balanced split where both fit in s.cols
  let best2: Seg[][] | null = null
  for (let i = 1; i < ks.length; i++) {
    const l1 = join(ks.slice(0, i), ' · ')
    const l2 = join(ks.slice(i), ' · ')
    if (width(l1) <= s.cols && width(l2) <= s.cols) {
      if (!best2 || Math.abs(width(l1) - width(l2)) < Math.abs(width(best2[0]!) - width(best2[1]!))) {
        best2 = [l1, l2]
      }
    }
  }
  if (best2) return best2

  // Multiple lines (e.g. 3 lines on narrow viewports like 40 cols):
  const lines: Seg[][] = []
  let cur: Seg[][] = []
  let curWidth = 0
  for (const k of ks) {
    const kw = width(k)
    const sep = cur.length ? 3 : 0
    if (cur.length && curWidth + sep + kw > s.cols) {
      lines.push(join(cur, ' · '))
      cur = [k]
      curWidth = kw
    } else {
      cur.push(k)
      curWidth += sep + kw
    }
  }
  if (cur.length) lines.push(join(cur, ' · '))
  return lines
}

export function keysLine(s: State, m: Model): Seg[] {
  return keysLines(s, m)[0] ?? []
}

// --- the band: one line from 80 columns, as the mock ---

// "2026-10-20T03:29Z mem 0.5 GB free" → "mem 0.5 GB free at 03:29Z".
function holdShort(hold: string): string {
  if (hold === HOLD_UNKNOWN) return '(reason unknown)'
  const m = /^(\S+)\s+(.*)$/.exec(hold)
  const hm = m ? /T(\d\d:\d\d)/.exec(m[1]!)?.[1] : undefined
  return m && hm ? `${m[2]} at ${hm}Z` : hold
}

function figSeg(bytes: number | null | undefined, t: Limits, tail: string): Seg {
  const f = figure(bytes ?? null, t)
  return f.level === null ? dim('?') : { text: f.text + tail, color: LEVEL_COLOR[f.level] }
}

// A usage figure: its colour from relay's decision on it; a stale one dim with its age.
function usageSeg(w: Window | null, held: boolean, now: number): Seg {
  if (!w) return dim('?')
  if (isStale(w, now)) return dim(`${w.pct}% (${ageText(w, now)})`)
  return { text: `${w.pct}%`, color: held ? 'warning' : 'success' }
}

const heldOf = (u: Usage | null) => {
  const d = (u?.decision ?? '').trim()
  return { five: /^HOLD \S+$/.test(d), seven: /^HOLD \S+ 7d$/.test(d) }
}

// F279 (DESIGN 12b): shift-cortana's arm on its own band line - armed (warning) with [O] shift
// off after it (key O, pressable), expired dim with no key, off no line.
function shiftBand(s: State): Seg[][] {
  const t = shiftText(s.shift, s.cols < NARROW_COLUMNS, s.now)
  if (t === null) return []
  if (s.shift?.state !== 'armed') return [[dim(t)]]
  return [[{ text: t, color: 'warning' }, { text: ' ' }, { text: '[O] shift off', color: 'suggestion', action: { kind: 'key', key: { name: 'O', shift: true } } }]]
}

function bandSegs(s: State): Seg[][] {
  return [...shiftBand(s), ...bandLine(s)]
}

function bandLine(s: State): Seg[][] {
  const { machine: m, usage: u, watch: w, now, cols } = s
  const red = w.level === 'red'
  const right: Seg[] = m?.hold || red ? [hot('R resume', 'R', false, true)] : []
  const lead: Seg[] = m?.hold || red
    ? [{ text: `${red ? '■' : '▲'} HOLD ${m?.hold ? holdShort(m.hold) : w.reasons.join('; ')}`, color: red ? 'error' : 'warning' }]
    : [{ text: '●', color: LEVEL_COLOR[w.level] }, { text: ' ops', color: 'permission', bold: true }, ...(s.me ? [{ text: ' ' + s.me, color: 'suggestion' as Color, bold: true }] : [])]
  const held = heldOf(u)
  const facts: Seg[][] = [
    [{ text: 'mem ' }, figSeg(m?.memFree, MEM, '')],
    [{ text: `${m?.drive || 'disk'} ` }, figSeg(m?.diskFree, DISK, ' free')],
  ]
  const usage: Seg[][] = [
    [{ text: '5h ' }, usageSeg(u?.five ?? null, held.five, now)],
    [{ text: '7d ' }, usageSeg(u?.seven ?? null, held.seven, now)],
    ...(m?.locks.length ? [[{ text: `${m.locks.length} stale lock${m.locks.length === 1 ? '' : 's'}`, color: 'warning' as Color }]] : []),
    ...(m?.mute ? [[{ text: mutedWords(m.mute), color: 'warning' as Color }]] : []),     // F87
    ...(m && now - m.at > 3 * 60 * 1000 ? [[dim(`facts ${Math.floor((now - m.at) / 60000)}m old`)]] : []),
  ]
  const room = cols - (right.length ? width(right) + 2 : 0)
  const edge = (left: Seg[]) => spread(fitSegs(left, Math.max(0, room)), right, cols)
  // Too wide: the disk figure loses its ' free' (as the mock), then the line is cut.
  const tight = (line: () => Seg[], limit: number) => {
    if (width(line()) > limit) facts[1] = [facts[1]![0]!, figSeg(m?.diskFree, DISK, '')]
    return line()
  }
  const rawHo = (s as any).handoff
  const handoff = pendingHandoffOf(s.messages, s.msgRead, s.team)
    ?? (typeof rawHo === 'string' && /^@[A-Za-z0-9_.-]{1,64}$/.test(rawHo) ? rawHo : null)
  const ho: Seg[] = handoff ? [{ text: `→ ${handoff}`, color: 'suggestion' }] : []
  if (cols >= 80) {
    if (ho.length) {
      const withHo = () => join([lead, ...facts, ...usage, ho], ' · ')
      if (width(withHo()) <= room) return [edge(tight(withHo, room))]
    }
    return [edge(tight(() => join([lead, ...facts, ...usage], ' · '), room))]
  }
  if (ho.length) {
    const line2 = join([...usage, ho], ' · ')
    if (width(line2) <= cols) return [tight(() => join([lead, ...facts], ' · '), cols), edge(line2)]
  }
  return [tight(() => join([lead, ...facts], ' · '), cols), edge(join(usage, ' · '))]
}

// --- the Tickets tab, as the mock ---

const GROUP_WORD: Record<Box, string> = {
  '~': 'In progress', c: 'Coded', '%': 'Dev testing', b: 'Bench testing', '^': 'Live testing', '!': 'Blocked', '?': 'Decide', ' ': 'Pending', '>': 'Deferred', x: 'Done', '-': 'Cancelled',
}

function filterLine(s: State): Seg[] {
  const f = s.filter, ff = s.filterField
  const val = (field: State['filterField'] & string, text: string, active: boolean): Seg => ({
    text,
    color: active ? 'warning' : 'suggestion',
    bold: active,
    inverse: ff === field,
    action: { kind: 'filter-field', field },
  })
  const left: Seg[] = [dim('filter  '), { text: 'app: ', color: 'permission' }, val('app', f.app ?? 'all', !!f.app)]
  if (s.board?.tickets.some(t => isDocumentationId(t.id))) {
    const docs = f.only === DOCUMENTATION_FILTER
    left.push(dim(' · '), { text: 'docs: ', color: 'permission' }, val('documentation', docs ? 'on' : 'off', docs))
  }
  if (s.team.length) {
    left.push(dim(' · '), { text: 'who: ', color: 'permission' }, val('who', f.mine ? 'me' : f.who ?? 'all', !!(f.mine || f.who)), dim(' · '), { text: 'mine: ', color: 'permission' }, val('mine', f.mine ? 'on' : 'off', !!f.mine))
  }
  if (f.showDone) left.push(dim(' · '), { text: 'done: ', color: 'permission' }, { text: 'shown', color: 'success' })
  // F215: the insight row the list is cut to; the value and [e all] both clear it
  const right = [...(f.only ? [hot('e all', 'e'), dim(' · ')] : []), hot('f filter', 'f'), dim(' · '), hot(`x ${f.showDone ? 'hide' : 'show'} done`, 'x')]
  if (f.only && f.only !== DOCUMENTATION_FILTER) {
    left.push(dim(' · '), { text: 'only: ', color: 'permission' })
    // the label takes what the hints leave (cut with '..', which --ascii keeps two cells); with no
    // room for the hints at all, what the row has left
    const label = insightLabel(f.only)
    const hinted = s.cols - width(left) - width(right) - 2
    const room = hinted >= 4 ? hinted : Math.max(1, s.cols - width(left))
    left.push({ text: cells(label) <= room ? label : prefix(label, Math.max(0, room - 2)) + '..'.slice(0, room),
      color: 'warning', bold: true, action: { kind: 'key', key: { name: 'e' } } })
  }
  return spread(left, right, s.cols)
}

function chipLine(t: Ticket): Seg[] {
  const chip = (k: string, v: string): Seg[] => [{ text: k + ':', color: k === 'decide' ? 'autoAccept' : 'permission' }, { text: v, color: 'suggestion' }]
  const groups: Seg[][] = []
  if (t.apps.length) groups.push(t.apps.flatMap((a, i) => [...(i ? [{ text: ' ' }] : []), ...chip('app', a)]))
  if (t.owner) groups.push(chip('owner', t.owner))
  for (const [k, v] of holderChips(t)) groups.push(chip(k, v))   // F238
  if (t.assignedSession) groups.push(chip('session', t.assignedSession))
  if (t.decide) groups.push(chip('decide', t.decide))
  if (t.tester) groups.push(chip('tester', t.tester))
  if (t.benchTester) groups.push(chip('bench-tester', t.benchTester))   // F262
  if (t.liveTester) groups.push(chip('live-tester', t.liveTester))   // F207
  if (t.verified) groups.push(chip('verified', t.verified))   // F218
  if (t.by.length) groups.push(chip('by', t.by.join(' ')))
  if (t.rule) groups.push(chip('rule', String(t.rule)))
  if (t.session) groups.push([dim(t.session)])
  const out: Seg[] = [{ text: '      ' }]
  groups.forEach((g, i) => { if (i) out.push({ text: '  ' }); out.push(...g) })
  if (isDecidable(t)) out.push({ text: '   ' }, hot('D decided', 'D'))
  return out
}

// F286: the person a row names at its right - the tester while testing ([%] [b] [^]), else the owner
// (rowPerson, shared with the pane); a ticket with neither but a decider names the decider.
const tagOf = (t: Ticket) => rowPerson(t) ?? (t.decide ? 'decide ' + t.decide : null)
const tagColorOf = (tag: string | null): Color | undefined =>
  !tag ? undefined
  : tag.startsWith('decide ') ? 'autoAccept'
  : tag.startsWith('test ') ? 'success'
  : tag.startsWith('live ') ? 'success'
  : /^@(cc|cx|cu|ag|pi|oc|ge|mu)-/.test(tag) ? 'warning'
  : 'suggestion'

// F61: groups as headers `  ▸ In progress (1)` (open: `▾`) in the state's colour, every one
// collapsed at first; Enter on a header opens or closes it. The selected header or row is
// `› ` and inverse. Rows `  ● F52  title    @tag` under an open header; Enter shows the
// chips and the raw line under a row.
function ticketLines(s: State, m: Model): Keyed[] {
  const b = s.board
  if (!b || b.error) return [{ key: 'msg', segs: [dim(b?.error ?? 'reading TICKETS.md…')] }]
  const userSecs = m.userGroups
  if (!m.groups.length && !userSecs.length) return [{ key: 'msg', segs: [dim(m.filterActive ? 'no ticket matches the filter' : 'no open tickets')] }]
  const out: Keyed[] = []
  const shown = new Set(m.rows.map(t => t.id))
  const idW = Math.max(4, ...m.rows.map(t => t.id.length + 1), ...userSecs.flatMap(sec => sec.tickets.map(t => t.id.length + 1)))

  const renderTicket = (t: Ticket, itemKey: string, nested: boolean) => {
    const sel = itemKey === s.selected || t.id === s.selected
    const lead = (sel ? '› ' : '  ') + (nested ? '  ' : '')
    const tail = t.parent && !nested ? ` (${t.parent})` : ''
    const avail = s.cols - cells(lead) - 3   // F286: the priority column ('P2 ' / '●  ')
    const run = m.ticketRuns.get(t.id.toUpperCase()) ?? null
    let runText = run ? (s.cols >= 72 ? run.label : s.cols >= 56 ? run.shortLabel : null) : null
    let tag = tagOf(t)
    const rightLen = () => (runText ? cells(runText) + 2 : 0) + (tag ? cells(tag) + 2 : 0)
    // F286: priority | ID | short title | person | run - narrow widths drop the run first, then the person
    let room = avail - 1 - idW - cells(tail) - rightLen()
    if (runText && room < 12) { runText = null; room = avail - 1 - idW - cells(tail) - rightLen() }
    if (tag && room < 12) { tag = null; room = avail - 1 - idW - cells(tail) - rightLen() }
    const idStr = ` ${t.id.padEnd(idW)}`
    const titleStr = `${cut(shortTitle(clean(t.title)), Math.max(4, room))}${tail}`
    const body = idStr + titleStr
    const rightWidth = (runText ? cells(runText) : 0) + (runText && tag ? 2 : 0) + (tag ? cells(tag) : 0)
    const pad = rightWidth ? ' '.repeat(Math.max(2, avail - cells(body) - rightWidth)) : ''
    const dot: Seg = t.priority ? { text: t.priority + ' ', color: PRIORITIES[t.priority].color, bold: true }
      : { text: '●  ', color: paint(t.box) }   // F286: the priority column, three cells
    const isDimRow = STATE_COLOR[t.box] === 'dim'
    const idColor = isDimRow ? undefined : paint(t.box) ?? 'suggestion'
    const tagColor = tag && isTestingBox(t.box) && testerOf(t) ? 'success' : tagColorOf(tag)   // F286: a tester is green
    const rightSegs: Seg[] = []
    if (pad) rightSegs.push({ text: pad })
    if (tag) rightSegs.push({ text: tag, color: isDimRow ? undefined : tagColor, dim: isDimRow })
    if (runText && tag) rightSegs.push({ text: '  ' })
    if (runText) rightSegs.push({ text: runText, color: isDimRow ? undefined : run?.color, dim: isDimRow })
    const plainRight = pad + (tag ?? '') + (runText && tag ? '  ' : '') + (runText ?? '')
    out.push({ key: 'row:' + itemKey, segs: sel
      ? [{ text: lead }, dot, { text: (body + plainRight).padEnd(Math.max(0, avail)), inverse: true }]
      : [{ text: lead }, dot, { text: idStr, color: idColor, bold: !isDimRow, dim: isDimRow }, { text: titleStr, dim: isDimRow }, ...rightSegs] })
    const expanded = s.expanded === itemKey || s.expanded === t.id
    if (chipsShown(t, expanded)) out.push({ key: 'chips:' + itemKey, segs: chipLine(t) })   // F286: same rule as the pane
    if (expanded) {
      const wrapped = wrapDescription(clean(expandedDescription(t)), Math.max(10, s.cols - 6))
      wrapped.forEach((line, i) => out.push({ key: `raw:${itemKey}:${i}`, segs: [dim('      ' + line)] }))
      if (run) {
        out.push({ key: 'jump-run:' + itemKey, segs: [{ text: '      ' }, { text: `↗ ${run.label}`, color: run.color, action: { kind: 'jump-run', id: run.id } }] })
      }
    }
  }

  for (const sec of userSecs) {
    const hk = headKey(sec.id)
    const on = hk === s.selected
    const open = sec.open
    out.push({ key: hk, segs: [{ text: on ? '› ' : '  ' },
      { text: `${open ? '▾' : '▸'} ${sec.title} (${sec.tickets.length})`, color: sec.color, bold: true, inverse: on }] })
    if (!open) continue
    for (const t of sec.tickets) renderTicket(t, sec.id + ':' + t.id, false)
  }

  for (const g of m.groups) {
    const hk = headKey(g.box)
    const on = hk === s.selected
    out.push({ key: hk, segs: [{ text: on ? '› ' : '  ' },
      { text: `${g.open ? '▾' : '▸'} ${GROUP_WORD[g.box]} (${g.tickets.length})`, color: paint(g.box), bold: true, inverse: on }] })
    if (!g.open) continue
    for (const t of g.tickets) {
      const nested = !!t.parent && shown.has(t.parent) && g.tickets.some(p => p.id === t.parent)
      renderTicket(t, t.id, nested)
    }
  }
  return out
}

// The Team view, as the mock: the picked member marked '› ' at the left edge and inverse.
function teamLines(s: State): Seg[][] {
  const line = (hd: string, n: string, e: string, t: string) => `${hd.padEnd(9)}${n.padEnd(14)}${e.padEnd(22)}${t}`
  const n = s.team.length
  const out: Seg[][] = [[{ text: 'Team', color: 'suggestion', bold: true }, dim(`  .skillator/team.md · ${n} ${n === 1 ? 'person' : 'people'}${s.me ? ` · you: ${s.me}` : ''}`)]]
  if (!n) out.push([dim('  no .skillator/team.md yet - n adds the first person (ticket-meta creates the file)')])
  const sel = teamRow(s)
  for (const m of s.team) {
    const hd = (m.handle + ' ').padEnd(9)
    const nm = ((m.name ?? '') + ' ').padEnd(14)
    const em = (m.emails.join(', ') + ' ').padEnd(22)
    const tk = ticketsOf(m, s.board, s.me)
    const text = line(m.handle + ' ', (m.name ?? '') + ' ', m.emails.join(', ') + ' ', tk)
    out.push(actionLine(
      m.handle === sel
        ? [{ text: '› ' }, { text: text.padEnd(Math.max(0, s.cols - 2)), inverse: true }]
        : [{ text: '  ' }, { text: hd, color: 'suggestion', bold: true }, { text: nm }, { text: em, color: 'permission' }, { text: tk, dim: true }],
      { kind: 'row', area: 'team', id: m.handle }
    ))
  }
  return out
}

// F280: how many open tickets of the board lack each tag, under the filter row; each count is a
// target that filters to them (the insight action, allowed on Tickets for missing: keys), the active one
// in filterLine's active colours. No line when nothing is missing or there is no board.
function noticeLine(s: State): Seg[] | null {
  const n = s.board && !s.board.error ? missingNotice(missingTags(s.board.tickets), s.cols) : null
  if (!n) return null
  const out: Seg[] = n.lead ? [dim(n.lead)] : []
  n.parts.forEach((p, i) => {
    if (i) out.push(dim(' ' + n.sep + ' '))
    const on = s.filter.only === p.key
    out.push({ text: p.text, color: on ? 'warning' : 'suggestion', bold: on, action: { kind: 'insight', key: p.key } })
  })
  return out
}

function ticketsBody(s: State, m: Model, h: number): Seg[][] {
  if (s.showTeam) return teamLines(s)
  const nl = noticeLine(s)
  return [filterLine(s), ...(nl ? [nl] : []), [], ...windowOf(ticketLines(s, m), s.selected ?? m.selected, Math.max(0, h - 2 - (nl ? 1 : 0)), 'tickets')]
}

// --- the Runs tab, as the mock ---

const STAGE_MONO: Record<string, string> = { x: '✓', '~': '●', open: '●', '!': '✗', '?': '?' }


// F76: the Workflows tab (id 'runs') - a Runs section (relay runs) and a Workflows section, each a header
// with its count that Enter opens and closes, as F61's groups. The Workflow tool's runs
// are seen only by the host that runs it (the Claude Code pane), so here it says so.
function runPickerRows(s: State, h: number): Seg[][] {
  const maxRows = Math.min(h, 8)
  if (maxRows <= 0) return []
  const out: Seg[][] = [[dim('Select run (enter pick · e engage · esc close)')]]
  const cap = maxRows - 1
  if (cap <= 0) return out
  const opts = [
    { id: '__new__', label: '+ Start new run (s)' },
    ...s.runs.map(r => ({ id: r.id, label: `${r.id}  ${clean(r.title)}  ${r.done}/${r.total}` })),
  ]
  const idx = Math.max(0, Math.min(opts.length - 1, s.runPickerIndex ?? 0))
  const start = Math.max(0, Math.min(opts.length - cap, idx - cap + 1))
  for (let i = start; i < Math.min(opts.length, start + cap); i++) {
    const opt = opts[i]!
    const on = i === idx
    out.push([{
      text: `${on ? '› ' : '  '}${opt.label}`,
      color: on ? undefined : opt.id === '__new__' ? 'suggestion' as Color : undefined,
      inverse: on,
      bold: on,
      action: { kind: 'run-picker-pick', id: opt.id },
    }])
  }
  return out
}

function runsBody(s: State, h: number): Seg[][] {
  if (s.explorer.action) return actionConfirmSegs(s.explorer.action).slice(0, Math.max(0, h))
  const pickerRows = s.runPickerOpen ? runPickerRows(s, h) : []
  const bodyH = Math.max(0, h - pickerRows.length)
  const sel = runsCursor(s)
  const out: Keyed[] = []
  for (const sec of RUNS_SECTIONS) {
    const hk = headKey(sec)
    const on = s.runsOpen.includes(sec)
    const n = sec === 'runs' ? (s.runsRead || s.runs.length ? s.runs.length : null) : null
    const st = sec === 'runs' ? sectionStatus(s.runs.map(runStatus)) : null     // F76: the header's colour
    out.push({ key: hk, segs: [{ text: hk === sel ? '› ' : '  ' },
      { text: sectionHead(sec, on, n), bold: true, inverse: hk === sel, color: st ? statusColor(st) : 'permission' }] })
    if (!on) continue
    if (sec === 'workflows') out.push({ key: 'wf:none', segs: [dim('    not observable here - only the host that runs a workflow sees it')] })
    else out.push(...runRows(s, sel))
  }
  const hkNorun = headKey('norun')
  const norunN = treeLines(null, s.runs, [], [], s.board).length || null
  out.push({ key: hkNorun, segs: [{ text: hkNorun === sel ? '› ' : '  ' },
    { text: sectionHead('norun', s.runsOpen.includes('norun'), norunN), bold: true, inverse: hkNorun === sel }] })
  out.push(...norunRows(s))
  const hkAgents = headKey('agents')
  out.push({ key: hkAgents, segs: [{ text: hkAgents === sel ? '› ' : '  ' },
    { text: sectionHead('agents', s.runsOpen.includes('agents'), null), bold: true, inverse: hkAgents === sel, color: 'permission' }] })
  if (s.runsOpen.includes('agents')) out.push({ key: 'ag:none', segs: [dim('    not observable here - only the host that runs an agent sees it')] })
  out.push(...commitBlock(s, sel))
  return [...pickerRows, ...windowOf(out, sel, bodyH, 'runs', s.runsTop)]
}

function runRows(s: State, sel: string): Keyed[] {
  if (!s.runs.length) return [{ key: 'none', segs: [dim('    ' + (s.runsRead ? 'no open runs - plan one with relay-morpheus (plan-runs)' : 'reading runs…'))] }]
  const out: Keyed[] = []
  const open = s.openRunIds
  for (const run of s.runs) {
    const head = runCollapseHead(run, open.includes(run.id))
    const fin = isFinished(run)
    const runSel = run.id === sel || sel.startsWith(`stage:${run.id}:`)
    out.push({ key: 'row:' + run.id, segs: [{ text: runSel && run.id === sel ? '› ' : '  ' }, ...head.segs] })
    if (!open.includes(run.id)) continue
    if (!run.stages.length) out.push({ key: 'none:' + run.id, segs: [dim('      ' + noStagesText(run))] })
    for (const st of run.stages) {
      const sk = `stage:${run.id}:${st.n}`
      const sum = stageSummaryParts(run, st, s.board)
      const stSel = sk === sel
      const left = sum.left.map((seg, i) => i === 0 && seg.text.trimStart() === '●'
        ? { ...seg, text: '●', mono: STAGE_MONO[st.state] ?? '·', color: statusColor(stageStatus(st, run.planned)) }
        : seg)
      const lead = [{ text: stSel ? '›' : ' ', inverse: stSel }, ...left]
      const rightW = width(sum.right)
      const leftFit = fitSegs(lead, Math.max(0, s.cols - rightW - 2))
      out.push({ key: 'row:' + sk, segs: spread(leftFit, sum.right, s.cols) })
      if (s.stageDetail?.id === run.id && s.stageDetail.n === st.n) {
        for (const l of stageDetailLines(run, st, s.cols - 6)) out.push({ key: 'chips:' + sk, segs: [{ text: '      ' }, ...l.segs] })
      }
    }
    if (run.metered) out.push(...runDetails(run))
    // F275: the actions are the footer's key row; under the open run only why e would refuse
    const eligible = engageOf(run, s.now)
    if (!fin && 'refused' in eligible) out.push({ key: 'refused:' + run.id, segs: [{ text: '    ' }, { text: eligible.refused, color: 'warning' }] })
  }
  return out
}

function norunRows(s: State): Keyed[] {
  if (!s.runsOpen.includes('norun')) return []
  const lines = treeLines(null, s.runs, [], [], s.board)
  if (!lines.length) return [{ key: 'norun:none', segs: [dim('    no agents or workflows without a run')] }]
  return lines.map(l => ({ key: l.key, segs: [{ text: '    ' }, ...l.segs] }))
}

// --- the Health tab, as the mock: Usage and Machine, a label column ---

const BAR = 20
const row = (label: string, value: Seg[]): Seg[] => [{ text: '  ' + label.padEnd(14) }, ...value]

function usageRow(label: string, w: Window | null, limit: number, now: number): Seg[] {
  if (!w) return row(label, [dim('not observable here')])
  const stale = isStale(w, now)
  const filled = Math.round(Math.min(100, Math.max(0, w.pct)) / 100 * BAR)
  const c: Color | undefined = stale ? undefined : usageColor(w.pct, limit)
  return row(label, [{ text: '█'.repeat(filled), color: c, dim: stale }, dim('░'.repeat(BAR - filled)),
    { text: `  ${w.pct}%`, color: c, dim: stale }, dim(` (${ageText(w, now)}${stale ? ', stale' : ''})`)])
}

const fmtPct = (n: number) => String(Math.round(n * 10) / 10)

// F172: this CLI's own profile (state.profile, from status.ts ownProfile), its
// figures the same usage reading the bars draw; unreadable shows its reason.
function profileRow(s: State): Seg[] {
  const u = s.usage
  if (!u?.five && !u?.seven) {
    const reason = (u?.decision ?? '').trim() === 'UNOBSERVABLE' ? 'no usage reading' : u ? 'not available' : 'not read yet'
    return row('Profile', [s.profile ? { text: `${s.profile} · ${reason}` } : dim('none detected')])
  }
  const pct = (w: Window | null) => (w ? `${w.pct}%` : '-')
  const reset = resetsText(u.five?.resetsAt ?? null, s.now) ?? resetsText(u.seven?.resetsAt ?? null, s.now)
  return row('Profile', [{ text: `${s.profile ?? 'none detected'} · 5h ${pct(u.five)} · 7d ${pct(u.seven)}${reset ? ` · ${reset}` : ''}` }])
}

function relayRow(u: Usage | null, now: number): Seg[] {
  const d = (u?.decision ?? '').trim()
  const h = /^HOLD (\S+)( 7d)?$/.exec(d)
  if (h) return row('Relay', h[2]
    ? [{ text: `■ 7-day hold reached (${h[1]}%)`, color: 'error' }, dim(' - waits for the reset or your go')]
    : [{ text: `▲ 5-hour hold reached (${h[1]}%)`, color: 'warning' }, dim(' - new stages wait')])
  if (/^RELEASE /.test(d)) {
    const segs: Seg[] = [{ text: 'stages run' }, dim(` (${d})`)]
    const seven = u?.seven && !isStale(u.seven, now) ? u.seven : null
    if (seven) {
      const dist = seven.pct >= WEEKLY_STOP_PCT
        ? (seven.pct === WEEKLY_STOP_PCT ? 'at stop' : `${fmtPct(seven.pct - WEEKLY_STOP_PCT)}% past stop`)
        : `${fmtPct(WEEKLY_STOP_PCT - seven.pct)}% to stop`
      segs.push({ text: ` - 7-day ${seven.pct}% of ${WEEKLY_STOP_PCT}% stop (${dist})`, color: usageColor(seven.pct, WEEKLY_STOP_PCT) })
    }
    return row('Relay', segs)
  }
  if (d === 'UNOBSERVABLE') return row('Relay', [{ text: 'no usage reading', color: 'warning' }, dim(' (UNOBSERVABLE)')])
  if (!u?.five && !u?.seven) return row('Relay', [dim('no decision without a reading')])
  return row('Relay', [dim('decision not known yet')])
}

function factRow(label: string, bytes: number | null, t: Limits): Seg[] {
  const f = figure(bytes, t)
  const value: Seg = f.level === null ? dim('not known') : { text: `${f.text} free`, color: f.level === 'green' ? undefined : LEVEL_COLOR[f.level] }
  return row(label, [{ ...value, text: value.text.padEnd(19) }, dim(`amber < ${t.amber / GiB} GB · red < ${t.red / GiB} GB`)])
}

function machineRows(m: Machine | null, red: boolean, now: number): Seg[][] {
  if (!m) return [[dim('  machine facts not read yet')]]
  const n = m.locks.length
  const out: Seg[][] = [
    factRow('Memory', m.memFree, MEM),
    factRow(m.drive ? `Disk ${m.drive}` : 'Disk', m.diskFree, DISK),
    row('Hold', m.hold
      ? [{ text: m.hold === HOLD_UNKNOWN ? 'set (reason unknown)' : `set ${holdShort(m.hold).replace(/^(.*) at (\S+)$/, '$2: $1')}`, color: red ? 'error' : 'warning' }]
      : [dim('none')]),
    row('Stale locks', n ? [{ text: `${n} stale, not deleted`, color: 'warning' }] : [dim('none')]),
  ]
  // F87: muted by F / /ops resume force - when, the free memory then, how it ends
  if (m.mute) out.push(row('Muted', [{ text: `${mutedWords(m.mute)}, ${m.mute.slice(m.mute.indexOf(' ') + 1)} then`, color: 'warning' }]),
    row('', [dim(MUTED_HOW)]))
  // F82: a stale board amber, board-fresh's refusal red with its reason
  if (m.board) out.push(row('Board', [{ text: `stale: ${m.board.behind} behind ${m.board.up}`, color: 'warning' }]))
  if (m.board?.state === 'refused') out.push(row('', [{ text: `refused: ${m.board.reason}`, color: 'error' }]))
  if (now - m.at > 3 * 60 * 1000) out.push([dim(`  facts ${Math.floor((now - m.at) / 60000)}m old`)])
  return out
}

// F326: in a small window the line with the session code goes first. It stays only when every other row
// of the body still shows beside it; blank gaps do not count. One exception: a block of ticket counts
// that is cut anyway, so that it ends in '…', gives up one more row. Else the code would show in very tall windows only.
function codeLineLast(s: State, room: number, body: (s: State, room: number) => Seg[][]): Seg[][] {
  const rows = body(s, room)
  if (!s.sessionId || !s.session) return rows
  const without = body({ ...s, session: null }, room)
  const text = (all: Seg[][]) => all.slice(0, room).map(r => plain(r).trim()).filter(Boolean)
  const now = text(rows), before = text(without)
  // row by row and in order: two profiles can have rows with the same text
  const at = now.findIndex(t => /^code {4}/.test(t))   // the first one: a profile can have the name 'code'
  const rest = now.filter((_, i) => i !== at).join('\n')
  if (rest === before.join('\n')) return rows
  return before.at(-1) === '…' && rest === before.toSpliced(-2, 1).join('\n') ? rows : without
}

// B32: the profile table with the own profile first, then those with a reading near a limit, each with its model rows;
// own: how many rows the own profile has.
function cutOrder(table: string, own: string | undefined): { table: string; own: number } {
  const [head = '', ...rows] = table.trimEnd().split('\n')
  const blocks: string[][] = []
  for (const l of rows) if (l.startsWith(' ') && blocks.length) blocks.at(-1)!.push(l); else blocks.push([l])
  const rank = (b: string[]) => b[0]!.split(' ')[0] === own ? 0 : [...b.join('\n').matchAll(/([\d.]+)%/g)].some(m => Number(m[1]) >= FIVE_HOLD_PCT) ? 1 : 2
  const lead = blocks.toSorted((a, b) => rank(a) - rank(b))
  return { table: [head, ...lead.flat()].join('\n'), own: lead[0] && !rank(lead[0]) ? lead[0].length : 0 }
}

function healthBody(s: State, room: number): Seg[][] {
  const u = s.usage
  const credit = row('Credit', [dim('not available')])
  const out: Seg[][] = [
    [{ text: 'Usage'.padEnd(15), bold: true }, dim('from watch-cortana usage-watch level')],
    ...sessionLines(s.sessionId, s.session, s.cols - 2, cut).map((text): Seg[] => [{ text: '  ' + text }]),
    profileRow(s),
    ...(s.versions ? [row('Plugins', [dim(s.versions)])] : []),   // moved here from the Dashboard 2026-12-03
    usageRow('5-hour', u?.five ?? null, FIVE_HOLD_PCT, s.now),
    usageRow('7-day', u?.seven ?? null, WEEKLY_STOP_PCT, s.now),
    relayRow(u, s.now),
    credit,
  ]
  if (u?.spendLimitPct !== null && u?.spendLimitPct !== undefined) out.push(row('Spend limit', [{ text: `${u.spendLimitPct}% used` }]))
  if (u?.costUsd !== null && u?.costUsd !== undefined) out.push(row('Spent', [{ text: `$${u.costUsd.toFixed(2)} this session` }]))
  out.push(...updateCommandLines.map(l => l.segs))
  // F176: every profile with its model rows, as `ops --status` prints it
  const tableRows = (table: string): Seg[][] => [[{ text: 'Profiles', bold: true }], ...table.trimEnd().split('\n').map(l => [{ text: '  ' + l }])]
  let profiles: Seg[][] = s.profiles ? tableRows(s.profiles)
    : [row('Profiles', [dim(s.profilesBusy ? 'reading every profile...' : 'p reads every profile')])]
  // F172: no in-body Actions row - the footer keys (keysOf) are the one action row.
  const machine: Seg[][] = [[{ text: 'Machine', bold: true }], ...machineRows(s.machine, s.watch.level === 'red', s.now)]
  if (out.length + profiles.length + machine.length + 2 <= room) return [...out, [], ...profiles, [], ...machine]
  // B32: too tall (80x24) - the gaps and the constant Credit row go first, then the profile
  // table's tail behind a '+N more' line, so the Machine rows stay on screen. The own profile and
  // those near a limit lead the cut table; the constant update commands go when the own rows need the room.
  // The line of the own profile always shows: at 60x20 Machine rows go for it, then the last usage rows.
  let lean = out.filter(l => l !== credit)
  let left = room - lean.length - machine.length, own = 0
  if (s.profiles && profiles.length > left) {
    const cut = cutOrder(s.profiles, s.profile ?? u?.src?.replace('-code', ''))
    profiles = tableRows(cut.table)
    own = cut.own
  }
  // the title and the '+N more' line; with an own profile also the table's head and that profile's line
  const need = Math.min(own ? 4 : 2, profiles.length)
  if (left < (own ? own + 3 : need)) {
    lean = lean.filter(l => !updateCommandLines.some(c => c.segs === l))
    left = room - lean.length - machine.length
  }
  if (left < need) {
    lean = lean.slice(0, Math.max(0, room - need))
    left = room - lean.length - need < 2 ? room - lean.length : need   // no lone Machine title
    machine.splice(room - lean.length - left)
  }
  if (profiles.length > left) profiles = [...profiles.slice(0, left - 1), [dim(`  +${profiles.length - left + 1} more · ops --status lists every row`)]]
  return [...lean, ...profiles, ...machine]
}

// --- the assign box and the Add person form, as the mock ---

// A box as the mock draws it: `title` in the top edge, then `rows` (the line a script
// refused with drawn in red) inside, two cells in from the left edge when there is room.
type Boxed = { title: string; rows: { text: string; color?: Color; action?: PointerAction; segs?: Seg[] }[] }
const innerOf = (s: State) => Math.max(4, Math.min(s.cols - 2, 67)) - 2
function boxBody(s: State, b: Boxed): Seg[][] {
  const inner = innerOf(s)
  const pad = s.cols - inner - 2 >= 2 ? '  ' : ''
  const title = cut(clean(b.title), Math.max(1, inner - 4))
  const out: Seg[][] = [[{ text: pad + '┌─ ', color: 'suggestion' }, { text: title, color: 'suggestion', bold: true }, { text: ' ' + '─'.repeat(Math.max(0, inner - cells(title) - 3)) + '┐', color: 'suggestion' }]]
  for (const r of b.rows) {
    const content = r.segs ? fitSegs(r.segs, inner) : fitSegs([{ text: r.text, color: r.color, action: r.action }], inner)
    out.push([{ text: pad + '│', color: 'suggestion' }, ...content, { text: ' '.repeat(Math.max(0, inner - width(content))) + '│', color: 'suggestion' }])
  }
  out.push([{ text: pad + '└' + '─'.repeat(inner) + '┘', color: 'suggestion' }])
  return out
}

function autoPriorityBody(s: State, room: number): Seg[][] {
  const draft = s.autoPriority!
  const scope = prioritySelectors(draft.filters).join(' · ') || 'All open unranked tickets'
  if (draft.editing) {
    const fields = priorityFilterOptions(s.board)
    const field = fields[draft.field]!
    const choosing = draft.option !== undefined
    const title = choosing ? 'Choose ' + field.label : 'Auto-assign priorities'
    const rows: Boxed['rows'] = choosing
      ? ['-', ...field.values].map(value => ({ text: value, action: { kind: 'priority-option', value } }))
      : fields.map(({ key, label }, index) => ({
        text: label.padEnd(12) + (draft.filters[key] ?? '-') + ' ▾', action: { kind: 'priority-filter', index },
      }))
    const active = Math.min(rows.length - 1, draft.option ?? draft.field)
    const page = Math.max(1, room - (room >= 5 ? 3 : 2))
    const offset = Math.max(0, active - page + 1)
    const visible = rows.slice(offset, offset + page).map((row, index) => ({
      ...row, text: (offset + index === active ? '› ' : '  ') + row.text,
      color: offset + index === active ? 'suggestion' as const : undefined,
    }))
    if (room >= 5) visible.push({
      text: choosing ? '- clears this filter.' : '- means any value.',
      color: undefined, action: undefined,
    })
    return boxBody(s, { title, rows: visible })
  }
  const preview = draft.preview
  const rows: Boxed['rows'] = [{ text: draft.message ?? '' }]
  if (preview) {
    const counts = cells(preview.counts) <= innerOf(s)
      ? preview.counts : preview.counts.replace(/: /g, ':').replace(/ · /g, '  ')
    rows.push({ text: counts, color: 'suggestion' })
    if (room >= 6) rows.push({ text: 'Scope: ' + scope })
    const page = Math.max(1, room - 2 - rows.length)
    rows.push(...preview.rows.slice(preview.offset, preview.offset + page).map(text => ({ text })))
  } else {
    rows.push({ text: 'Scope: ' + scope })
  }
  return boxBody(s, { title: 'Auto-assign priorities', rows })
}

// F203: the legend with each level's rules under it; the status lines stay pinned below the list.
function prioritiesBody(s: State, room: number): Seg[][] {
  // F177: the Teams lines stay above the list; the list windows in what is left
  const arm = armLines(s.teamsArm, s.now, s.cols).slice(0, Math.max(0, room - 1))
    .map(l => fitSegs(l.segs.map(x => ({ ...x, text: clean(x.text) })), s.cols))
  room -= arm.length
  const rules = s.rules
  const shown = orderedRules(rules?.list ?? [])
  const lines: Seg[][] = []
  let cursor = 0, index = 0
  for (const [id, { color, label }] of Object.entries(PRIORITIES)) {
    lines.push([{ text: '● ' + id, color }, { text: '  ' + label }])
    for (const rule of shown.filter(r => r.level === id)) {
      const on = index === rules!.sel
      if (on) cursor = lines.length
      lines.push([{ text: (on ? '› ' : '  ') + String(rule.n).padStart(2) + '  ' + ruleSummary(rule),
        color: on ? 'suggestion' : undefined, action: { kind: 'rule-row', index } }])
      index++
    }
  }
  lines.push([dim('Unprioritized tickets follow P5 in Queue Jarvis.')])
  const status: Seg[][] = []
  const selected = shown[rules?.sel ?? 0]
  if (!rules || rules.loading) status.push([dim('Loading priority rules…')])
  else if (rules.error) status.push([{ text: rules.error, color: 'error' }])
  else if (rules.confirm && selected) status.push([{ text: `Delete rule ${selected.n}? ${selected.level}: ${ruleSummary(selected)}`, color: 'warning' }])
  else if (rules.busy) status.push([dim('Working…')])
  else if (!shown.length && !rules.invalid.length) status.push([dim('No priority rules yet. Press n to add one, e.g. P1 for bugs in an app.')])
  if (rules?.invalid.length && !rules.error) {
    status.push(...rules.invalid.slice(0, 3).map(text => [{ text, color: 'warning' as Color }]))
    if (rules.invalid.length > 3) status.push([{ text: `+${rules.invalid.length - 3} more`, color: 'warning' }])
    status.push([dim('Fix these in .skillator/priority-rules.md; rules cannot be applied until then.')])
  }
  const tail = status.slice(0, Math.max(0, room - 1))
  const space = Math.max(1, room - tail.length)
  const offset = Math.max(0, Math.min(cursor - Math.floor(space / 2), lines.length - space))
  return [...arm, ...lines.slice(offset, offset + space), ...tail]
}

// A253: at most max rows; the last one kept becomes … when some are cut
const capRows = (rows: Boxed['rows'], max: number): Boxed['rows'] =>
  rows.length <= max ? rows : max <= 0 ? [] : [...rows.slice(0, max - 1), { text: '…', color: rows[max - 1]!.color }]

export function ruleEditBody(s: State, room: number): Seg[][] {
  const edit = s.ruleEdit!
  const fields = priorityFilterOptions(s.board, true)
  const picking = edit.option !== undefined ? fields[edit.row - 1] : undefined
  const chosen = picking ? edit.values[picking.key] ?? [] : []
  const rows: Boxed['rows'] = picking
    ? ruleOptions(picking.values, chosen).map((value, index) => ({ text: (hasValue(chosen, value) ? '[x] ' : '[ ] ') + value, action: { kind: 'rule-option', index } }))
    : [{ text: 'Level'.padEnd(12) + edit.level, action: { kind: 'rule-field', row: 0 } },
      ...fields.map(({ key, label }, index) => ({
        text: label.padEnd(12) + (edit.values[key]?.length ? edit.values[key]!.join(', ') : 'any') + ' ▾', action: { kind: 'rule-field' as const, row: index + 1 },
      }))]
  if (picking && !rows.length) rows.push({ text: 'No open ticket has a value for this field.' })
  const active = Math.max(0, Math.min(rows.length - 1, picking ? edit.option! : edit.row))
  const note = edit.message ?? (picking ? 'Checked values: any of them matches.' : 'Every chosen field must match.')
  // A253: the rule in plain words and the tickets it matches now, under the fields when there is room
  const reads: Boxed['rows'] = picking || room < 8 ? [] : capRows([...wrapWords('Reads as: ' + ruleReads(edit.level, edit.values), innerOf(s)).map(text => ({ text })),
    ...(Object.values(edit.values).some(v => v.length) ? [{ text: ruleMatchLine(s.board?.tickets ?? [], edit.values), color: 'inactive' as const }] : [])], room - 4)
  const page = Math.max(1, room - (room >= 5 ? 3 : 2) - reads.length)
  const offset = Math.max(0, active - page + 1)
  const visible: Boxed['rows'] = rows.slice(offset, offset + page).map((row, index) => ({
    ...row, text: (offset + index === active ? '› ' : '  ') + row.text,
    color: offset + index === active ? 'suggestion' as const : undefined,
  }))
  visible.push(...reads)
  if (room >= 5) visible.push({ text: note, color: edit.message && !edit.busy ? 'warning' as const : undefined, action: undefined })
  return boxBody(s, { title: picking ? 'Choose ' + picking.label : edit.n === null ? 'New priority rule' : 'Edit rule ' + edit.n, rows: visible })
}

export function rulesPreviewBody(s: State, room: number): Seg[][] {
  const draft = s.rulesPreview!
  const rows: Boxed['rows'] = [{ text: draft.message ?? '' }]
  if (draft.preview) {
    const counts = cells(draft.preview.counts) <= innerOf(s) ? draft.preview.counts : draft.preview.counts.replace(/: /g, ':').replace(/ · /g, '  ')
    rows.push({ text: counts, color: 'suggestion' })
    // A253: at least one real warning row, its space taken from the change list
    const warn = draft.preview.warning ? wrapWords(draft.preview.warning, innerOf(s)) : []
    if (warn.length > 1 && room - 5 < 2) rows.push({ text: cut(warn[0]! + ' …', innerOf(s)), color: 'warning' })
    else rows.push(...capRows(warn.map(text => ({ text, color: 'warning' as const })), Math.max(1, room - 5)))
    const page = Math.max(warn.length ? 0 : 1, room - 2 - rows.length)
    rows.push(...draft.preview.rows.slice(draft.preview.offset, draft.preview.offset + page).map(text => ({ text })))
  }
  return boxBody(s, { title: 'Apply priority rules', rows })
}

function dialogBody(s: State): Seg[][] {
  const r = s.dialog?.result ? '  ' + s.dialog.result : null
  const ls = dialogLines(s)
  const rows: Boxed['rows'] = []
  ls.slice(1).forEach((l, i, all) => {
    const people = peopleOf(s)
    const start = 2 + (s.team.length ? 0 : 1) + (noLiveTester(s) ? 1 : 0)
    const action: PointerAction | undefined = i === 0 ? { kind: 'ticket-field' }
      : i >= start && i < start + people.length ? { kind: 'person', index: i - start }
      : i === start + people.length ? { kind: 'person', index: -1 } : undefined
    const last = i === all.length - 1
    if (last || /^ {2}Change /.test(l)) rows.push({ text: '' })
    for (const part of l.split(/\r?\n/)) rows.push({ text: part, color: l === r ? 'error' : undefined, action,
      segs: last ? [dim('  '), hot('Enter confirm', 'return'), dim(' · '), hot('Esc cancel', 'escape')]
        : i === 1 ? [
            { text: part.slice(0, 23), action: { kind: 'dialog-kind', value: 'owner' } },
            { text: part.slice(23, 38), action: { kind: 'dialog-kind', value: 'decide' } },
            { text: part.slice(38, 51), action: { kind: 'dialog-kind', value: 'tester' } },
            { text: part.slice(51), action: { kind: 'dialog-kind', value: 'live' } },
          ] : undefined })
    if (i === 1) rows.push({ text: '' })   // F77: after the Ticket line and the kind
  })
  return boxBody(s, { title: ls[0] ?? '', rows })
}

function decideBody(s: State): Seg[][] {
  const d = s.decide
  if (!d) return []
  const ls = decideLines(s)
  const r = d.result ? '  ' + d.result : null
  const isGood = !!d.result?.startsWith('Read-only')
  const choices: ('assign' | 'holo' | 'questions')[] = ['assign', 'holo', 'questions']
  const rows: Boxed['rows'] = ls.slice(1).map((l, i, all) => {
    const last = i === all.length - 1
    const action: PointerAction | undefined = i === 0 ? { kind: 'decide-ticket-field' }
      : i >= 1 && i <= 3 ? { kind: 'decide-choice', choice: choices[i - 1]! }
      : undefined
    const color: Color | undefined = l === r ? (isGood ? 'success' : 'error')
      : (i >= 1 && i <= 3 && d.field === 'choice' && d.choice === choices[i - 1]) ? 'suggestion'
      : undefined
    return {
      text: l,
      color,
      action,
      segs: last ? [dim('  '), hot('a assign', 'a'), dim(' · '), hot('h decision page', 'h'), dim(' · '), hot('q MCQ decision', 'q'), dim(' · '), hot('Esc cancel', 'escape')] : undefined,
    }
  })
  return boxBody(s, { title: ls[0] ?? '', rows })
}

// The Add person form, boxed as the mock: a Runs line too wide for the box puts its
// emails on the next line, under the command; ticket-meta's refusal (it names the team
// file's full path) wraps inside the box, in red, up to three lines.
function formBody(s: State): Seg[][] {
  const r = s.person?.result ? '  ' + s.person.result : null
  const ls = formLines(s)
  const inner = innerOf(s)
  const rows: Boxed['rows'] = []
  for (const [i, l] of ls.slice(1).entries()) {
    const runs = /^( {2}Runs {4})(.* )(\S+)$/.exec(l)
    if (runs && cells(l) > inner) {
      rows.push({ text: (runs[1]! + runs[2]!).trimEnd() }, { text: ' '.repeat(runs[1]!.length) + runs[3]! })
      continue
    }
    if (l !== r) { rows.push({ text: l, action: i < 3 ? { kind: 'person-field', field: (['handle', 'name', 'emails'] as const)[i]! } : undefined,
      segs: i === ls.length - 2 ? [dim('  '), hot('tab next field', 'tab'), dim(' · '), hot('enter add', 'return'), dim(' · '), hot('esc cancel', 'escape')] : undefined }); continue }
    const room = Math.max(1, inner - 2)
    const chars = [...clean(r.slice(2).replace(/\r?\n/g, ' '))]
    for (let i = 0; i < chars.length && i < room * 3; i += room) rows.push({ text: '  ' + chars.slice(i, i + room).join(''), color: 'error' })
  }
  return boxBody(s, { title: ls[0] ?? '', rows })
}

// --- F66: the Messages tab and the Teams setup form ---

function messagesBody(s: State, h: number): Seg[][] {
  const hint = s.teamsCfg && s.graphCfg && !s.teamsCfg.token && !s.graphCfg.configured && h > 1 ? [[dim('Connect Teams in 9 Setup')]] : []
  const lines = messageLines({ msgs: s.messages, readId: s.msgRead, selected: s.msgSelected, expanded: s.msgExpanded, cols: s.cols, mentionsOnly: s.msgMentions })
  const sel = selectedOf(shownMsgs(s.messages, s.msgMentions), s.msgSelected)
  // F277: the peers moved to their own tab (peersBody); the list windows in what is left
  const list = windowOf(lines.map(l => ({ key: l.key, segs: l.segs.map(x => ({ ...x, text: clean(x.text) })) })), sel, Math.max(1, h - hint.length), 'messages')
  return [...hint, ...list]
}

// F277: the Peers tab - read-only rows (no action, no selection), cut to the body.
// F279: the app is no session, so no hand-over button - one dim hint line under the list instead.
const HANDOVER_HINT = 'hand over: type "handover this session work to @<code>" in the session that gives up its work'
function peersBody(s: State, room: number): Seg[][] {
  const lines = peerTabLines(s.peers, s.cols).map(l => l.segs.map(x => ({ ...x, text: clean(x.text) })))
  if (s.peers) lines.push(fitSegs([{ text: HANDOVER_HINT, dim: true }], s.cols))
  return lines.slice(0, Math.max(0, room))
}

// The setup form, boxed like Add person; its result line (a check or teams-uhura's
// refusal) in red. The token is never in these lines (setupLines masks it).
function setupBody(s: State, room: number): Seg[][] {
  if (s.setup?.page === 'graph') return graphBody(s, room)
  if (s.setup?.page === 'connect' && s.setup.connect) return connectBody(s, room)   // F245
  const ls = setupLines(s)
  const res = s.setup?.result ? '  ' + s.setup.result : null
  const rows: Boxed['rows'] = []
  const inner = innerOf(s)
  const confirming = !!(s.setup?.confirmLogin || s.setup?.confirmClear || s.setup?.confirmCheck || s.setup?.confirmWalk)
  for (const [i, l] of ls.slice(1, -1).entries()) {
    const action: PointerAction | undefined = !confirming && i < 9
      ? { kind: 'setup-field', field: (['connect', 'graph', 'token', 'url', 'port', 'posts', 'clear', 'login', 'loginStatus'] as const)[i]! } : undefined
    if (i === 2) {
      if (res) rows.push({ text: res, color: 'error' })
      rows.push({ text: '' }, { text: '  Webhooks and Dev Tunnels' })
    }
    if (i < 9) { rows.push({ text: l, action }); continue }
    if (i === 9) {
      const splitAt = l.indexOf('  ', 17)
      const left = splitAt > 0 ? l.slice(0, splitAt + 2) : l
      const right = splitAt > 0 ? l.slice(splitAt + 2) : ''
      rows.push({
        text: l,
        segs: [
          { text: left, action: !confirming ? { kind: 'setup-field', field: 'setupCheck' } : undefined },
          ...(right ? [{ text: right, action: !confirming ? { kind: 'setup-field', field: 'setupWalk' } as const : undefined }] : []),
        ],
      })
      continue
    }
    if (l === res) continue
    // Prose wraps; fields and action labels keep a single stable hit row.
    let line = ' '
    for (const word of clean(l).trim().split(/\s+/)) {
      if (cells(line + ' ' + word) > inner && line.trim()) { rows.push({ text: line, color: l === res ? 'error' : undefined }); line = ' ' }
      line += ' ' + word
    }
    if (line.trim()) rows.push({ text: line, color: l === res ? 'error' : undefined })
  }
  const actions = s.setup?.confirmLogin ? [hot('y sign in', 'y'), hot('n cancel', 'n'), hot('esc cancel', 'escape')]
    : s.setup?.confirmClear ? [hot('y clear', 'y'), hot('n cancel', 'n'), hot('esc cancel', 'escape')]
    : (s.setup?.confirmCheck || s.setup?.confirmWalk) ? [hot('y run', 'y'), hot('n cancel', 'n'), hot('esc cancel', 'escape')]
    : [hot('tab next field', 'tab'), hot('space on/off', 'space'), hot('enter activate/save', 'return'), hot('esc cancel', 'escape')]
  let segs: Seg[] = [dim('  ')]
  for (const action of actions) {
    if (width(segs) + cells(action.text) + 3 > inner && segs.length > 1) { rows.push({ text: '', segs }); segs = [dim('  ')] }
    if (segs.length > 1) segs.push(dim(' · '))
    segs.push(action)
  }
  rows.push({ text: '', segs })
  return boxBody(s, { title: ls[0] ?? '', rows })
}

// F240: the setup form's Graph backfill page - one hit row a field (graphFields' order),
// then the status, the sign-in line (the URL and code) and a refusal in red, wrapped.
function graphBody(s: State, room: number): Seg[][] {
  const ls = setupLines(s)
  const fields = graphFields(s.setup!)
  const res = s.setup?.result ? '  ' + s.setup.result : null
  const rows: Boxed['rows'] = []
  const inner = innerOf(s)
  const resultRows: Boxed['rows'] = []
  const addNote = (l: string, target = rows) => {
    let line = ' '
    for (const word of clean(l).trim().split(/\s+/)) {
      if (cells(line + ' ' + word) > inner && line.trim()) { target.push({ text: line, color: l === res ? 'error' : undefined }); line = ' ' }
      line += ' ' + word
    }
    if (line.trim()) target.push({ text: line, color: l === res ? 'error' : undefined })
  }
  let active = 0
  const devicePrompt = s.setup?.signin.code && s.setup.signin.message
  if (s.setup?.signin.code && room < 18) resultRows.push({ text: '  Microsoft device code  ' + s.setup.signin.code })
  for (const [i, l] of ls.slice(1, -1).entries()) {
    const field = fields[i]
    if (!field) {
      if (l === res) addNote(l, resultRows)
      else if (!devicePrompt || l.trim() !== devicePrompt) addNote(l)
      continue
    }
    if (field === 'gEntra') {
      rows.push({ text: '' })
      addNote('1. Open or register a single-tenant desktop app in Entra. Redirect URI: http://localhost.')
    }
    if (field === 'gTenant' && s.setup?.graph.browserSignin && s.setup.graph.mode === 'delegated') {
      rows.push({ text: '' })
      addNote('2. Copy both IDs from Overview and save them below.')
    }
    if (field === 'gSave' || field === 'gCopy') rows.push({ text: '' })
    if (field === 'gCopy' && devicePrompt) addNote(devicePrompt)
    if (field === 'gSignin' && s.setup?.graph.browserSignin) addNote('3. Sign in or connect directly to choose a channel.')
    if (field === s.setupField) active = rows.length
    rows.push({ text: l, action: { kind: 'setup-field', field } })
  }
  const actions = [hot('tab next field', 'tab'), hot('space mode', 'space'), hot('enter save/activate', 'return'), hot('esc back', 'escape')]
  let segs: Seg[] = [dim('  ')]
  for (const action of actions) {
    if (width(segs) + cells(action.text) + 3 > inner && segs.length > 1) { rows.push({ text: '', segs }); segs = [dim('  ')] }
    if (segs.length > 1) segs.push(dim(' · '))
    segs.push(action)
  }
  const visible = Math.max(1, room - 3 - resultRows.length)
  const offset = Math.max(0, active - visible + 1)
  return boxBody(s, { title: ls[0] ?? '', rows: [...rows.slice(offset, offset + visible), ...resultRows, { text: '', segs }] })
}

// F245: the Connect page - connectRows in order. A focusable row is one hit row, cut to the box (… / ... in ASCII);
// every other row is word-wrapped to the box as graphBody wraps its prose; an error row is red, a note dim.
// The page keeps to the room it is given: the step line (and the admin's "not you" line under it) stays
// on top and [ Done ] at the bottom; the body between windows round the cursor - or where PgUp / PgDn
// put it, since a note cannot take the cursor - the cut said by ↑ / ↓ N more.
type CLine = Boxed['rows'][number] & { cursor?: boolean }
type CLayout = { top: CLine[]; mid: CLine[]; last: CLine[]; keyRows: CLine[]; from: number; n: number; total: number }
const PINNED_TOP = new Set(['connect:step', 'connect:admin-note'])

// The window over `total` body lines in `fit` rows, starting near `want`: a marker row for each cut side.
function placeWindow(total: number, fit: number, want: number): { from: number; n: number } {
  if (total <= fit) return { from: 0, n: total }
  const atEnd = Math.max(1, fit - 1)                                                   // the bottom: only the ↑ marker
  const from = Math.max(0, Math.min(want, total - 1))
  if (from >= total - atEnd) return { from: total - atEnd, n: atEnd }
  return { from, n: Math.max(1, fit - (from > 0 ? 2 : 1)) }
}

function connectLayout(s: State, room: number): CLayout {
  const c = s.setup!.connect!
  const inner = innerOf(s)
  const keys = connectFields(c)
  const at = Math.min(c.index, Math.max(0, keys.length - 1))
  const wrapped = (t: string, color?: Boxed['rows'][number]['color'], dimmed = false): CLine[] => {
    const out: CLine[] = []
    let line = ' '
    for (const word of clean(t).trim().split(/\s+/)) {
      const w = cells(word) > inner - 2 ? cut(word, inner - 2) : word                     // one over-long word (an address) is cut, never spilled
      if (cells(line + ' ' + w) > inner && line.trim()) { out.push({ text: line, color, ...(dimmed ? { segs: [dim(line)] } : {}) }); line = ' ' }
      line += ' ' + w
    }
    if (line.trim()) out.push({ text: line, color, ...(dimmed ? { segs: [dim(line)] } : {}) })
    return out
  }
  const all = connectRows(c)
  const linesOf = (r: (typeof all)[number]): CLine[] => {
    const i = keys.indexOf(r.key)
    if (i < 0) return wrapped(r.text, r.kind === 'error' ? 'error' : undefined, r.kind === 'note')
    const label = r.kind === 'pick' || r.key === 'connect:inbound' || r.key === 'connect:outbound' ? r.text : `[ ${r.text} ]`
    return [{ text: cut((i === at ? '› ' : '  ') + clean(label), inner), action: { kind: 'setup-field', field: 'connect', index: i }, cursor: i === at }]
  }
  let pinned = 0
  while (pinned < all.length && PINNED_TOP.has(all[pinned]!.key)) pinned++
  const top = all.slice(0, pinned).flatMap(linesOf)
  const end = all.at(-1)?.key === 'connect:done' && all.length > pinned ? 1 : 0
  const last = end ? linesOf(all.at(-1)!) : []
  const mid = all.slice(pinned, all.length - end).flatMap(linesOf)
  // the key row: split across rows before it can spill (as graphBody's)
  const keyRows: CLine[] = []
  const actions = [hot('enter choose', 'return'), hot('space change', 'space'), hot('pgup/pgdn scroll', 'pagedown'), hot('esc back', 'escape')]
  let segs: Seg[] = [dim('  ')]
  for (const a of actions) {
    if (width(segs) + cells(a.text) + 3 > inner && segs.length > 1) { keyRows.push({ text: '', segs }); segs = [dim('  ')] }
    if (segs.length > 1) segs.push(dim(' · '))
    segs.push(a)
  }
  keyRows.push({ text: '', segs })
  // the body's room: the box edges, the pinned lines and the key rows come first
  const fit = Math.max(1, room - 2 - top.length - last.length - keyRows.length)
  const cur = mid.findIndex(l => l.cursor)
  const auto = cur >= 0 ? cur - Math.floor(Math.max(1, fit - 2) / 2) : last.some(l => l.cursor) ? mid.length : 0
  const want = c.scroll && c.scroll.step === c.step ? c.scroll.top : auto
  return { top, mid, last, keyRows, total: mid.length, ...placeWindow(mid.length, fit, want) }
}

function connectBody(s: State, room: number): Seg[][] {
  const L = connectLayout(s, room)
  const below = L.total - L.from - L.n
  const more = (arrow: string, k: number): CLine => { const t = `  ${arrow} ${k} more`; return { text: t, segs: [dim(t)] } }
  const rows: Boxed['rows'] = [...L.top, ...(L.from ? [more('↑', L.from)] : []), ...L.mid.slice(L.from, L.from + L.n), ...(below > 0 ? [more('↓', below)] : []), ...L.last, ...L.keyRows]
  return boxBody(s, { title: 'Teams setup · Connect', rows })
}

// The window drawn now, for the reducer's PgUp / PgDn (state.ts has no layout of its own): the room as frameSegs gives it.
export function connectView(s: State): { from: number; n: number; total: number } {
  const m = buildModel(viewOf(s))
  const fixed = tabsLines(s).length + (s.tab === 'dashboard' ? 1 : 2) + keysLines(s, m).length + bandSegs(s).length
  const h = Math.max(0, Math.max(0, s.rows) - fixed)
  const { from, n, total } = connectLayout(s, h - tailBlock(s, h).length)
  return { from, n, total }
}
connectWindow.of = connectView

// --- the frame ---

// The toast (what the last action said) and the notes (stale locks, a hold not set).
// B25: a note repeating the reason the toast already gives, or a line already drawn, is not drawn again.
function tailLines(s: State): Seg[][] {
  const out: Seg[][] = []
  const seen = new Set<string>()
  const lead = (t: string): Seg['color'] => (/^[✓]/.test(t) ? 'success' : /^[■✗]/.test(t) ? 'error' : /^▲/.test(t) ? 'warning' : undefined)
  const reasonOf = (n: string) => (n.split(/\r?\n/)[0] ?? '').split(': ').slice(1).join(': ').replace(/ - ran: .*$/, '').trim()
  const notes = s.notes.filter(n => { const r = reasonOf(n); return !(s.toast && r.length > 3 && s.toast.includes(r)) })
  for (const block of [...(s.toast ? [s.toast] : []), ...notes]) {
    block.split(/\r?\n/).forEach((l, i) => {
      if (l.trim() && seen.has(l)) return
      seen.add(l)
      out.push([/^ran: /.test(l) ? dim(l) : { text: l, color: i === 0 ? lead(l) : undefined }])
    })
  }
  return out
}

// --- F127: Help & Skills Guide Viewer ---

export function skillDocLines(sk: SkillGuide, inner: number, h?: State['help']): { text: string; segs?: Seg[] }[] {
  const lines: { text: string; segs?: Seg[] }[] = []
  const isCmd = sk.kind === 'command'
  if (isCmd) {
    lines.push({
      text: `Command: /${sk.id} [${sk.category}]`,
      segs: [{ text: 'Command: ', color: 'permission' }, { text: `/${sk.id}`, color: 'suggestion', bold: true }, { text: `  [${sk.category}]`, color: 'warning' }],
    })
    if (sk.hint) {
      lines.push({
        text: `Arguments: ${sk.hint}`,
        segs: [{ text: 'Arguments: ', color: 'permission' }, { text: sk.hint, color: 'suggestion' }],
      })
    }
  } else {
    lines.push({
      text: `Skill: ${sk.id} [${sk.category}]`,
      segs: [{ text: 'Skill: ', color: 'permission' }, { text: sk.id, color: 'suggestion', bold: true }, { text: `  [${sk.category}]`, color: 'warning' }],
    })
    if (sk.aliases.length) {
      lines.push({
        text: `Aliases: ${sk.aliases.join(', ')}`,
        segs: [{ text: 'Aliases: ', color: 'permission' }, { text: sk.aliases.join(', '), color: 'suggestion' }],
      })
    }
  }
  lines.push({ text: `Summary: ${sk.summary}`, segs: [{ text: 'Summary: ', color: 'permission' }, { text: sk.summary }] })
  lines.push({ text: '─'.repeat(Math.max(4, Math.min(inner, 48))), segs: [{ text: '─'.repeat(Math.max(4, Math.min(inner, 48))), color: 'suggestion' }] })
  lines.push({ text: 'Triggers (when to use):', segs: [{ text: 'Triggers:', color: 'suggestion', bold: true }] })
  for (const tr of sk.triggers) {
    lines.push({ text: `  • ${tr}`, segs: [{ text: '  • ', color: 'permission' }, { text: tr }] })
  }
  lines.push({ text: '' })
  lines.push({ text: 'Usage Guide:', segs: [{ text: 'Usage Guide:', color: 'suggestion', bold: true }] })
  for (const u of sk.usage.split('\n')) {
    lines.push({ text: `  ${u}` })
  }
  if (sk.examples.length) {
    lines.push({ text: '' })
    lines.push({ text: 'Examples & Invocations:', segs: [{ text: 'Examples & Invocations:', color: 'suggestion', bold: true }] })
    for (const ex of sk.examples) {
      lines.push({ text: `  ${ex}`, segs: [{ text: '  ', dim: true }, { text: ex, color: 'success' }] })
    }
  }
  if (h?.docContent) {
    lines.push({ text: '' })
    const label = h.docPath ?? (isCmd ? `plugin/commands/${sk.id}.md` : `${sk.id}/SKILL.md`)
    const titleText = isCmd ? `─── Command Documentation (${label}) ───` : `─── Installed SKILL.md (${label}) ───`
    lines.push({ text: titleText, segs: [{ text: titleText, color: 'permission' }] })
    for (const rawLine of h.docContent.split('\n')) {
      lines.push({ text: `  ${rawLine}` })
    }
  } else if (h?.docError) {
    lines.push({ text: '' })
    const label = isCmd ? 'Command documentation' : 'Installed SKILL.md'
    lines.push({ text: `─── ${label} unavailable: ${h.docError} ───`, segs: [{ text: `─── ${label} unavailable: ${h.docError} ───`, color: 'warning' }] })
  }
  return lines
}

export function helpBody(s: State, room: number): Seg[][] {
  const h = s.help ?? (s.tab === 'help' ? { selected: HELP_ITEMS[0]!.id, filter: '', filtering: false, expanded: false, scroll: 0 } : null)
  if (!h || room <= 0) return []
  if (room <= 2) return [[{ text: 'Help & Skills Guide', color: 'suggestion', bold: true }]]
  const inner = Math.max(4, s.cols <= 40 ? s.cols - 2 : Math.min(s.cols - 4, 116))
  const pad = s.cols - inner - 2 >= 2 ? '  ' : s.cols - inner - 2 >= 1 ? ' ' : ''
  const skills = filteredSkills(h.filter)
  const avail = Math.max(0, room - 2)

  const topTitle = cut(h.expanded ? `Help · ${h.selected}` : `Help & Skills Guide (${skills.length} skills & commands)`, Math.max(1, inner - 4))
  const topSegs: Seg[] = [
    { text: pad + '┌─ ', color: 'suggestion' },
    { text: topTitle, color: 'suggestion', bold: true },
    { text: ' ' + '─'.repeat(Math.max(0, inner - cells(topTitle) - 3)) + '┐', color: 'suggestion' },
  ]
  const botSegs: Seg[] = [{ text: pad + '└' + '─'.repeat(inner) + '┘', color: 'suggestion' }]

  const contentRows: { segs: Seg[] }[] = []

  if (h.runPrompt !== null && h.runPrompt !== undefined) {
    const pInner = Math.max(4, inner - 2)
    const pTitle = cut(`Run /${helpCommand(h.selected)}`, Math.max(1, pInner - 4))
    const pTop = `┌─ ${pTitle} ${'─'.repeat(Math.max(0, pInner - cells(pTitle) - 3))}┐`
    const argStr = cut(` Args: ${h.runPrompt}_`, pInner)
    const pMid = `│${argStr}${' '.repeat(Math.max(0, pInner - cells(argStr)))}│`
    const pBot = `└${'─'.repeat(pInner)}┘`
    contentRows.push({ segs: [{ text: pTop, color: 'suggestion', bold: true }] })
    contentRows.push({ segs: [{ text: pMid, bold: true }] })
    contentRows.push({ segs: [{ text: pBot, color: 'suggestion' }] })
    contentRows.push({ segs: [dim('  '), hot('Enter confirm', 'return'), dim(' · '), hot('Esc cancel', 'escape')] })
  }

  if (h.expanded) {
    const sk = skills.find(x => x.id === h.selected) ?? HELP_ITEMS.find(x => x.id === h.selected)
    if (!sk) {
      contentRows.push({ segs: [{ text: `Item not found: ${h.selected}`, color: 'error' }] })
    } else {
      const docAvail = Math.max(0, avail - contentRows.length)
      const doc = skillDocLines(sk, inner, h)
      const maxScroll = Math.max(0, doc.length - docAvail)
      const scroll = Math.min(h.scroll, maxScroll)
      const windowed = doc.slice(scroll, scroll + docAvail)
      windowed.forEach((row, i) => {
        if (i === 0 && scroll > 0) {
          contentRows.push({ segs: [{ text: `▲ (${scroll} lines above)`, color: 'warning' }] })
        } else if (i === windowed.length - 1 && scroll + docAvail < doc.length) {
          contentRows.push({ segs: [{ text: `▼ (${doc.length - scroll - docAvail} lines below · use ↑/↓ to scroll)`, color: 'warning' }] })
        } else {
          contentRows.push({ segs: row.segs ?? [{ text: row.text }] })
        }
      })
    }
  } else {
    // List view
    const filterText = h.filtering
      ? `Filter: ${h.filter}_`
      : h.filter
      ? `Filter: "${h.filter}" (${skills.length})`
      : `Filter: all (${skills.length})`
    const hintText = h.filtering ? 'Enter apply · Esc cancel' : '/ filter · Enter doc'
    const filterSegs: Seg[] = spread(
      [{ text: filterText, bold: true, color: h.filtering ? 'warning' : 'suggestion', action: { kind: 'key', key: { name: h.filtering ? 'return' : '/' } } }],
      [{ text: hintText, dim: true, action: { kind: 'key', key: { name: h.filtering ? 'return' : '/' } } }],
      inner
    )
    contentRows.push({ segs: filterSegs })
    // F279: shift-cortana's band line and its one key, in one line
    contentRows.push({ segs: [dim(cut('Shift: the band line "shift armed by @<code>" - [O] shift off disarms it', inner))] })

    const listRoom = Math.max(0, avail - contentRows.length)
    if (!skills.length) {
      contentRows.push({ segs: [{ text: `  No items matching "${h.filter}"`, color: 'warning' }] })
    } else {
      const selIdx = Math.max(0, skills.findIndex(x => x.id === h.selected))
      const top = Math.max(0, Math.min(skills.length - listRoom, selIdx - Math.floor(listRoom / 2)))
      const slice = skills.slice(top, top + listRoom)
      slice.forEach(sk => {
        const isSel = sk.id === h.selected
        const isCmd = sk.kind === 'command'
        const tagStr = isCmd ? '[Cmd]' : '[Skill]'
        const rowSegs: Seg[] = []

        if (inner >= 70) {
          const lead = `${isSel ? '› ' : '  '}${tagStr.padEnd(8)}${sk.id.padEnd(18)} `
          const catStr = `[${sk.category}]`.padEnd(18)
          const aliasStr = sk.aliases.length ? `(${sk.aliases[0]})`.padEnd(12) : ' '.repeat(12)
          const rem = inner - cells(lead) - cells(catStr) - cells(aliasStr)
          const summary = rem > 5 ? cut(sk.summary, rem) : ''
          rowSegs.push(
            { text: lead, color: 'suggestion', bold: true, inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
            { text: catStr, color: 'permission', inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
            { text: aliasStr, color: 'warning', inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
            { text: summary.trimEnd(), inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
          )
        } else if (inner >= 55) {
          const lead = `${isSel ? '› ' : '  '}${isCmd ? '/' : ''}${sk.id.padEnd(17)} `
          const rem = inner - cells(lead)
          const summary = rem > 5 ? cut(sk.summary, rem) : ''
          rowSegs.push(
            { text: lead, color: 'suggestion', bold: true, inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
            { text: summary.trimEnd(), inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
          )
        } else {
          const lead = `${isSel ? '› ' : '  '}${isCmd ? '/' : ''}${cut(sk.id, 12).padEnd(13)} `
          const rem = inner - cells(lead)
          const summary = rem > 3 ? cut(sk.summary, rem) : ''
          rowSegs.push(
            { text: lead, color: 'suggestion', bold: true, inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
            { text: summary.trimEnd(), inverse: isSel, action: { kind: 'help-skill', id: sk.id } },
          )
        }
        contentRows.push({ segs: rowSegs })
      })
    }
  }

  const out: Seg[][] = [topSegs]
  for (let i = 0; i < avail; i++) {
    const row = contentRows[i]
    if (row) {
      const content = fitSegs(row.segs, inner)
      const w = width(content)
      out.push([{ text: pad + '│', color: 'suggestion' }, ...content, { text: ' '.repeat(Math.max(0, inner - w)) + '│', color: 'suggestion' }])
    } else {
      out.push([{ text: pad + '│' + ' '.repeat(inner) + '│', color: 'suggestion' }])
    }
  }
  out.push(botSegs)
  return out
}

const DASHBOARD_TABS = ['health', 'runs', 'messages'] as const   // F224: no Tickets panel - Status in the insights holds its counts

// F261: Git inside Health. Core rows (identity and both counts) stay when the pane is short.
function gitBadgeRows(s: State, cols = s.cols): { core: Seg[][]; extra: Seg[][] } {
  const g = gitSummary(s.gitActivity, s.explorer.x)
  const on = (id: 'identity' | 'seen' | 'local' | 'incoming') => s.tab === 'dashboard' && s.gitCursor === id
  const openLocal: PointerAction = { kind: 'git-open', side: 'local' }
  const openIn: PointerAction = { kind: 'git-open', side: 'incoming' }
  const core: Seg[][] = [[
    { text: 'GIT  ', color: HEADING, bold: true, inverse: on('identity'), action: openLocal },
    { text: g.identity, inverse: on('identity'), action: openLocal },
  ]]
  if (g.notice) core.push([
    { text: 'Local HEAD: ' + g.notice, color: 'warning', inverse: on('seen') },
    { text: '  ' },
    { text: 'Mark seen', color: 'suggestion', inverse: on('seen'), action: { kind: 'git-seen' } },
  ])
  const local: Seg = { text: '[' + g.local + ']', inverse: on('local'), action: openLocal }
  const incoming: Seg = { text: '[' + g.incoming + ']', inverse: on('incoming'), action: openIn }
  const pair = [local, { text: ' · ' }, incoming]
  if (cols >= 60 && width(pair) <= cols) core.push(pair)
  else { core.push([local]); core.push([incoming]) }
  const age: Seg = { text: g.fetchAge, dim: true }
  const dirty: Seg = { text: g.dirty, dim: true }
  const meta = [age, { text: ' · ' }, dirty]
  const extra: Seg[][] = [[{ text: 'Refresh git', color: 'suggestion', action: { kind: 'git-refresh' } }]]
  if (cols >= 60 && width(meta) <= cols) extra.push(meta)
  else { extra.push([age]); extra.push([dirty]) }
  if (g.error) extra.push([{ text: g.error, color: 'warning' }])
  if (g.stale) extra.push([{ text: 'Stale tracking data', color: 'warning' }])
  return { core, extra }
}

function placeGit(lines: Seg[][], at: number, git: { core: Seg[][]; extra: Seg[][] }, room: number, cols: number): Seg[][] {
  let body = lines
  let health = at
  const core = git.core
  const dropBlank = () => {
    const blank = body.findIndex((row, i) => i >= health && row.length === 0)
    if (blank < 0) return false
    body = body.filter((_, i) => i !== blank)
    return true
  }
  while (body.length + core.length > room && dropBlank()) { /* a gap before a panel row */ }
  // Keep the Health title and its first row (RAM | Disk). The 5h | 7d line goes before Messages does.
  while (body.length + core.length > room && health > 2) {
    body = [...body.slice(0, health - 1), ...body.slice(health)]
    health -= 1
  }
  const textOf = (row: Seg[]) => row.map(seg => seg.text).join('')
  const dropAt = (i: number) => {
    body = body.filter((_, j) => j !== i)
    if (i < health) health -= 1
  }
  while (body.length + core.length > room) {
    const i = body.findIndex(row => textOf(row).includes('listener not checked'))
    if (i < 0) break
    dropAt(i)
  }
  while (body.length + core.length > room) {
    const i = body.findIndex(row => /RUN-\d+/.test(textOf(row)))
    if (i <= 0 || width([...body[i - 1]!, { text: '  ' }, ...body[i]!]) > cols) break
    body = [...body.slice(0, i - 1), fitSegs([...body[i - 1]!, { text: '  ' }, ...body[i]!], cols), ...body.slice(i + 1)]
  }
  const withRows = (rows: Seg[][]) => [...body.slice(0, health), ...rows, ...body.slice(health)]
  if (withRows([...core, ...git.extra]).length <= room) return withRows([...core, ...git.extra])
  if (withRows(core).length <= room) return withRows(core)
  const rest = body.slice(health)
  const keep = Math.max(0, room - health - core.length)
  const shown = rest.slice(0, keep)
  const dropped = rest[keep]
  if (dropped && shown.length) {
    const last = shown[shown.length - 1]!
    const joined = [...last, { text: '  ' }, ...dropped]
    if (width(joined) <= cols) shown[shown.length - 1] = fitSegs(joined, cols)
  }
  return [...body.slice(0, health), ...core, ...shown]
}

const HOLD_WIDE = /^(Watchdog hold|Relay hold|Watchdog off|Watchdog muted)$/

function healthSystemGitSplit(health: Seg[][], git: { core: Seg[][]; extra: Seg[][] }, cols: number, half: number): { fullWidth: Seg[][]; split: Seg[][] } {
  const textOf = (row: Seg[]) => row.map(seg => seg.text).join('')
  let i = 1
  const fullWidth: Seg[][] = []
  while (i < health.length && (sessionRow.test(textOf(health[i]!)) || HOLD_WIDE.test(textOf(health[i]!)))) {
    fullWidth.push(fitSegs(health[i]!, cols))
    i++
  }
  const systemRows: Seg[][] = [[{ text: 'SYSTEM', color: HEADING, bold: true }], ...health.slice(i).map(r => fitSegs(r, half))]
  const gitRows = [...git.core, ...git.extra].map(r => fitSegs(r, half))
  const split = Array.from({ length: Math.max(systemRows.length, gitRows.length) }, (_, row) => {
    const left = fitSegs(systemRows[row] ?? [], half)
    return [...left, { text: ' '.repeat(half - width(left) + 4) }, ...fitSegs(gitRows[row] ?? [], half)]
  })
  return { fullWidth, split }
}

function trimWideOverview(prefixIn: Seg[][], split: Seg[][], tail: Seg[][], room: number, cols: number): Seg[][] {
  let prefix = prefixIn
  let body = [...prefix, ...split, ...tail]
  const textOf = (row: Seg[]) => row.map(seg => seg.text).join('')
  const dropBlank = () => {
    const blank = body.findIndex(row => row.length === 0)
    if (blank < 0) return false
    body = body.filter((_, i) => i !== blank)
    return true
  }
  while (body.length > room && dropBlank()) { /* gaps first */ }
  while (body.length > room) {
    const si = prefix.findIndex((row, i) => i > 0 && sessionRow.test(textOf(row)))
    if (si < 0) break
    prefix = prefix.filter((_, j) => j !== si)
    body = [...prefix, ...split, ...tail]
  }
  let bands = split
  while (body.length > room && bands.length > 2) {
    bands = bands.slice(0, -1)
    body = [...prefix, ...bands, ...tail]
  }
  while (body.length > room) {
    const i = body.findIndex(row => textOf(row).includes('listener not checked'))
    if (i < 0) break
    body = body.filter((_, j) => j !== i)
  }
  while (body.length > room) {
    const i = body.findIndex(row => /RUN-\d+/.test(textOf(row)))
    if (i <= 0 || width([...body[i - 1]!, { text: '  ' }, ...body[i]!]) > cols) break
    body = [...body.slice(0, i - 1), fitSegs([...body[i - 1]!, { text: '  ' }, ...body[i]!], cols), ...body.slice(i + 1)]
  }
  return body.slice(0, room)
}

function overviewBody(s: State, room: number): Seg[][] {
  // owner 2026-12-03: Health takes the full width; Workflows | Messages share a row when wide.
  // F261: Git sits under Health. Blank gaps go before a panel row does.
  const wide = s.cols >= DASHBOARD_WIDE, half = Math.floor((s.cols - 4) / 2)
  const cellRoom = (i: number) => (wide && i ? half : s.cols)
  const source = dashboardPanels({
    health: { usage: s.usage, machine: s.machine, relay: s.relay, now: s.now, sessionId: s.sessionId, session: s.session, cols: s.cols },
    runs: s.runsRead ? s.runs : null,
    unread: unreadCount(s.messages, s.msgRead),
    listener: s.teamsArm,
    room: s.cols,
    ...(wide ? { cell: half } : {}),
  })
  const titleRow = (panel: typeof source[number], i: number): Seg[] =>
    [...actionLine([{ text: panel.title.toUpperCase(), color: panel.color ?? HEADING, bold: true, underline: true }], { kind: 'tab', tab: DASHBOARD_TABS[i]! }), ...(panel.note ? [dim('  ' + panel.note)] : [])]
  const summaryRow = (panel: typeof source[number]): Seg[] => [{ text: panel.summary, color: panel.warning ? 'warning' as Color : undefined }]
  const panels = source.map((panel, i) => [
    titleRow(panel, i),
    ...(panel.lines
      ? panel.lines.map(l => fitParts(l, cellRoom(i)).map(p => ({ text: p.text, color: p.color, dim: p.dim, bold: p.bold })))
      : [summaryRow(panel), ...(panel.details ?? []).map(detail => [dim(detail)])]),
  ])
  const short = source.map((panel, i) => [titleRow(panel, i), summaryRow(panel)])
  // F277: PEERS directly under HEALTH (and GIT), full width; its title opens the Peers tab. Drawn
  // beside dashboardPanels, not in it: DASHBOARD_TABS indexes and the wide pair stay as they are.
  const pp = peersPanel(s.peers, s.cols)
  const peersTitle: Seg[] = [...actionLine([{ text: 'PEERS', color: HEADING, bold: true, underline: true }], { kind: 'tab', tab: 'peers' }), ...(pp.note ? [dim('  ' + pp.note)] : [])]
  const peersFull: Seg[][] = [peersTitle, ...pp.lines.map(l => fitSegs(l.segs.map(x => ({ ...x, text: clean(x.text) })), s.cols))]
  const peersShort: Seg[] = fitSegs([...peersTitle, ...(pp.note ? [] : [{ text: '  ' }, ...pp.lines[0]!.segs.map(x => ({ ...x, text: clean(x.text) }))])], s.cols)
  const git = gitBadgeRows(s)
  if (!wide) {
    const narrowPanels = [panels[0]!, peersFull, ...panels.slice(1)]
    const narrowShort = [short[0]!, [peersShort], ...short.slice(1)]
    if (room < 8) return placeGit(narrowShort.map(panel => fitSegs([...panel[0]!, ...(panel[1] ? [{ text: '  ' }, ...panel[1]] : [])], s.cols)), 1, git, room, s.cols)
    const contentRows = narrowPanels.reduce((sum, panel) => sum + panel.length, 0)
    const full = room < contentRows ? narrowShort.flat()
      : room < contentRows + narrowPanels.length - 1 ? narrowPanels.flat()
        : narrowPanels.flatMap((panel, i) => i ? [[], ...panel] : panel)
    const healthLen = room < contentRows ? 2 : narrowPanels[0]!.length
    return placeGit(full, healthLen, git, room, s.cols)
  }
  if (room < 4) return placeGit(short.map(panel => fitSegs([...panel[0]!, { text: '  ' }, ...panel[1]!], s.cols)), 1, git, room, s.cols)
  const gitWide = gitBadgeRows(s, half)
  const healthRows = panels[0]!.length - 1   // F310: cramped short form omits the session body line
  const cramped = room < healthRows + Math.max(panels[1]!.length, panels[2]!.length) + 1
  const shown = cramped ? short : panels
  const healthTitle = [fitSegs(shown[0]![0]!, s.cols)]
  const { fullWidth, split } = healthSystemGitSplit(shown[0]!, gitWide, s.cols, half)
  const left = shown[1]!, right = shown[2]!
  const pair = Array.from({ length: Math.max(left.length, right.length) }, (_, row) => {
    const l = fitSegs(left[row] ?? [], half)
    return [...l, { text: ' '.repeat(half - width(l) + 4) }, ...fitSegs(right[row] ?? [], half)]
  })
  const peersRows = cramped ? [peersShort] : peersFull
  const contentRows = healthTitle.length + fullWidth.length + split.length + peersRows.length + Math.max(left.length, right.length)
  const gap = room > contentRows + 1 ? [[]] as Seg[][] : []
  return trimWideOverview([...healthTitle, ...fullWidth], split, [[], ...peersRows, ...gap, ...pair], room, s.cols)
}

// F215: the ticket insights block - the totals line, then the breakdowns (F235: Status and App) in 2 or 1 columns.
// Each line names the insight keys drawn on it, so a window can keep the cursor's line in view.
function insightLines(s: State, sel: string | null): { segs: Seg[]; keys: string[] }[] {
  const m = ticketInsights(s.board, s.now, testerViewOf(s))
  // F232: the board's numbers under their own panel heading, as Health, Workflows and Messages - a link
  // to the Tickets tab as theirs are (F195), kept over an unread or broken board too
  const heading = { segs: actionLine([{ text: 'TICKETS', color: HEADING, bold: true, underline: true }], { kind: 'tab', tab: 'tickets' }), keys: [] }
  // an unreadable board says so in amber, as the pane and ticketLine do
  if (!m) return [heading, { segs: [s.board?.error ? { text: 'Board unavailable: ' + s.board.error, color: 'warning' } : dim('Reading TICKETS.md')], keys: [] }]
  // F235: a count only of archived rows keeps its colour but is no link (they are not on the Tickets tab)
  const link = (r: InsightRow, text: string): Seg => insightLinkable(r)
    ? { text, color: r.color, inverse: r.key === sel, action: { kind: 'insight', key: r.key } }
    : r.count && !r.note ? { text, color: r.color }
    : r.note && r.strong && r.count ? { text, bold: true } : dim(text)   // F227: a Sum or Total line bold
  // the totals, as many to a line as fit; a narrow terminal takes them on two lines
  const out: { segs: Seg[]; keys: string[] }[] = [heading]
  for (const [i, r] of m.totals.entries()) {
    // the first total starts its own line - never joined onto the heading
    const seg = link(r, `${r.label} ${r.count}`), last = i ? out[out.length - 1] : undefined
    if (last && width(last.segs) + 3 + cells(seg.text) <= s.cols) { last.segs.push({ text: ' · ' }, seg); last.keys.push(r.key) }
    else out.push({ segs: [seg], keys: [r.key] })
  }
  if (!m.totals[3]!.count) return [...out, { segs: [dim('No tickets on the board')], keys: [] }]
  const n = insightCols(s.cols), w = insightWidth(s.cols)
  // a cell is its text padded to the column plus the two-cell gap; the last column is left unpadded
  const cell = (segs: Seg[], last: boolean): Seg[] => (last ? segs : [...segs, { text: ' '.repeat(Math.max(0, w - width(segs)) + 2) }])
  for (let at = 0; at < m.sections.length; at += n) {
    const band = m.sections.slice(at, at + n)
    const body = band.map(sec => [
      ...sec.rows.map(r => ({ key: r.key, seg: link(r, insightText(r, w, '..')) })),
      ...(sec.more ? [{ key: '', seg: dim(`+${sec.more} more`) }] : []),
      ...(sec.rows.some(r => !r.note) ? [] : [{ key: '', seg: dim('none') }]),
    ])
    out.push({ segs: [], keys: [] })
    out.push({ segs: band.flatMap((sec, i) => cell([{ text: cut(sec.title, w), color: sec.color, bold: true }], i === band.length - 1)), keys: [] })
    for (let y = 0; y < Math.max(...body.map(b => b.length)); y++) {
      out.push({
        segs: band.flatMap((_, i) => cell(body[i]![y] ? [body[i]![y]!.seg] : [], i === band.length - 1)),
        keys: body.flatMap(b => (b[y]?.key ? [b[y]!.key] : [])),
      })
    }
  }
  // F223: Owner priority - a line per owner, a cell per priority column, the Total line last
  // too narrow for every column: the title says so, and insightLinks leaves the cells out of the walk
  // F237: the Open + closed grid, then the Testers grid below it, each with its own lines under it
  const block = (g: InsightGrid, foot: { segs: Seg[]; keys: string[] }[], view?: Seg[]) => {
    const lay = insightGridLayout(g, s.cols)
    out.push({ segs: [], keys: [] })
    // F246: the view on its own line above the title
    if (view) out.push({ segs: view, keys: [] })
    // F234: the title, and dim beside it the date the closed counts run from
    const since = sinceNote(g), title = cut(g.title, s.cols)
    const head: Seg[] = [{ text: title, color: g.color, bold: true }]
    out.push({ segs: [...head, ...(since && width(head) + 2 + cells(since) <= s.cols ? [{ text: '  ' }, dim(since)] : [])], keys: [] })
    if (!lay) { out.push({ segs: [dim(cut('needs a wider terminal', s.cols))], keys: [] }, ...foot); return }
    const gridLine = (l: InsightGridLine): { segs: Seg[]; keys: string[] } => {
      // F227: the owner (F237: tester) in its own hue, the Total line bold; Unowned and Unassigned stay dim
      const label = insightGridLabel(l.owner.label, lay.lw, '..')
      const segs: Seg[] = [l.owner.strong ? { text: label, bold: true } : l.owner.color && l.owner.key !== 'owner:' ? { text: label, color: l.owner.color } : dim(label)]
      const keys: string[] = []
      for (const c of lay.cols) {
        const r = insightGridRow(g, l, c.pri)
        segs.push({ text: ' ' }, r ? link(r, insightGridCell(r.count, c.w)) : dim('│'))
        if (r && insightLinkable(r)) keys.push(r.key)
      }
      return { segs, keys }
    }
    out.push({ segs: [dim(' '.repeat(lay.lw) + lay.cols.map(c => ' ' + c.head.padStart(c.w)).join(''))], keys: [] })
    for (const l of g.lines) out.push(gridLine(l))
    out.push(gridLine(g.sums), ...foot)
  }
  if (m.grid.lines.length) block(m.grid, [recentHint(s)])
  const fails = failNote(m.testers)
  block(m.testers, [...(fails ? [{ segs: [dim(cut(fails, s.cols))], keys: [] }] : []), { segs: [dim(cut(TESTER_HINT, s.cols))], keys: [] }],
    testerViewLine(s))   // F243, F246
  return out
}

// F246: 'View - <view>' and, while it fits, the 't: toggle view' key beside it (owner 2026-12-04)
function testerViewLine(s: State): Seg[] {
  const name = cut('View - ' + TESTER_VIEW[testerViewOf(s)], s.cols), key = 't: toggle view'
  const toggle: Seg = { text: key, dim: true, action: { kind: 'key', key: { name: 't' } } }
  return cells(name) + 2 + cells(key) <= s.cols ? [{ text: name }, { text: '  ' }, toggle] : [{ text: name, action: toggle.action }]
}

// F234: the key to the Recently closed list, under the grid
const recentHint = (s: State): { segs: Seg[]; keys: string[] } =>
  ({ segs: [{ text: cut('d recently closed', s.cols), dim: true, action: { kind: 'key', key: { name: 'd' } } }], keys: [] })

// F234: the Recently closed list - a heading with its window and count, then a line per close, newest first:
// the day, the ID, the title, the owner in its hue. The cursor row inverse; a window keeps it in view.
function recentBody(s: State, room: number): Seg[][] {
  const r = s.recent!
  const rows = recentlyClosed(s.board, s.now, r.days)
  const sel = Math.max(0, Math.min(rows.length - 1, r.sel))
  const keys: Seg[] = [hot('d back', 'd'), dim(' · '), hot(`w ${r.days === 7 ? 30 : 7} days`, 'w')]
  const head = spread([{ text: 'Recently closed', color: HEADING, bold: true }, { text: '  ' }, dim(recentNote(r.days, rows.length))], keys, s.cols)
  if (!rows.length) return [head, [dim(`Nothing closed with a Done date in the last ${r.days} days`)]].slice(0, Math.max(0, room))
  const idW = Math.max(...rows.map(t => cells(t.id)))
  const line = (t: Ticket, i: number): Seg[] => {
    const owner = t.owner ?? ''
    const left = `${dayText(t.done!).padEnd(6)}  `
    const tag = t.archived ? '  archived' : ''   // F235: in TICKETS-archive.md - not on the Tickets tab, so no link
    const titleRoom = Math.max(0, s.cols - cells(left) - idW - 2 - cells(tag) - (owner ? cells(owner) + 2 : 0))
    const title = cut(recentTitle(t), titleRoom)
    const segs: Seg[] = [dim(left), { text: t.id.padEnd(idW), inverse: i === sel, bold: i === sel }, { text: '  ' + title + ' '.repeat(Math.max(0, titleRoom - cells(title))) },
      ...(tag ? [dim(tag)] : []), ...(owner ? [{ text: '  ' }, { text: owner, color: hueOf(owner) }] : [])]
    return t.archived ? segs : segs.map(x => ({ ...x, action: { kind: 'recent' as const, id: t.id } }))
  }
  const body = room - 1
  if (body <= 0) return [head].slice(0, Math.max(0, room))
  if (rows.length <= body) return [head, ...rows.map(line)]
  const top = Math.max(0, Math.min(sel - (body - 2), rows.length - (body - 1)))
  const shown = rows.slice(top, top + body - 1).map((t, i) => line(t, top + i))
  const more = rows.length - top - shown.length
  return [head, ...shown, [dim(more ? `  … ${more} more · ↓ to scroll · enter opens the ticket` : '  enter opens the ticket')]]
}

// The block in `room` lines. Taller than that: the window keeps the cursor's line in view and the
// last line says more is below, so walking down reaches every row.
function insightBody(s: State, room: number, sel: string | null): Seg[][] {
  const lines = insightLines(s, sel)
  if (lines.length <= room) return lines.map(l => l.segs)
  // F232: one row keeps the numbers, not the TICKETS heading over them
  if (room <= 1) return lines.slice(1, 1 + Math.max(0, room)).map(l => l.segs)
  const at = Math.max(0, lines.findIndex(l => sel !== null && l.keys.includes(sel)))
  const top = Math.max(0, Math.min(at - (room - 2), lines.length - room))
  const shown = lines.slice(top, top + room).map(l => l.segs)
  return top + room < lines.length ? [...shown.slice(0, room - 1), [dim('  …')]] : shown
}

function codexBody(s: State, room: number): Seg[][] {
  const { sessions, target, busy, panel } = s.codex!
  if (!panel || room <= 0) return []
  const session = sessions.find(entry => entry.id === panel.cursor)
  const heading: Seg[] = [{ text: panel.draft === undefined ? 'Codex sessions' : `Prompt to ${session?.title ?? 'Codex'}`, color: HEADING, bold: true }]
  if (panel.draft !== undefined) {
    const tail = [...panel.draft].slice(-Math.max(1, s.cols - 5)).join('')
    return [heading, [{ text: `› ${tail.length < panel.draft.length ? '…' : ''}${tail || 'Type a prompt'}` }], ...(busy ? [[dim(busy)]] : [])].slice(0, room)
  }
  const entries = [{ id: null, title: 'Clipboard', status: '' }, ...sessions]
  const detail = busy || session?.detail
  const output = session?.output?.trim()
  const remaining = room - 1
  const listRoom = Math.max(1, Math.min(entries.length, remaining - (detail ? 1 : 0) - (output ? 1 : 0)))
  const index = Math.max(0, entries.findIndex(entry => entry.id === panel.cursor))
  const first = Math.max(0, Math.min(entries.length - listRoom, index - listRoom + 1))
  const rows = entries.slice(first, first + listRoom).map(({ id, title, status }) => [{
    text: `${id === panel.cursor ? '› ' : '  '}${title}${status ? ' · ' + status : ''}${id === target ? ' · target' : ''}`,
    color: id === panel.cursor ? 'suggestion' as Color : undefined,
    action: { kind: 'codex-target' as const, id },
  }])
  const remainingOutput = Math.max(0, remaining - rows.length - (detail ? 1 : 0))
  const outputRows = output && remainingOutput > 0
    ? output.split(/\r?\n/).flatMap(line => wrapWords(clean(line), s.cols)).slice(-remainingOutput).map(text => [{ text }]) : []
  return [heading, ...rows, ...(detail ? [[dim(detail)]] : []), ...outputRows].slice(0, room)
}

function dashboardBody(s: State, room: number): Seg[][] {
  if (s.codex?.panel) return codexBody(s, room)
  if (s.recent && s.board && !s.board.error) return recentBody(s, room)   // F234: a broken board keeps its message
  if (s.dashInsights) return insightBody(s, room, insightCursor(s))
  const base = overviewBody(s, room)
  const left = room - base.length - 1
  if (left >= 5 && ticketInsights(s.board, s.now)) return [...base, [], ...insightBody(s, left, null)]
  // F224 review: no Tickets panel, so when the insights do not fit (or the board is unread or broken)
  // one line keeps the board's state, blocked and decide in view - the panel's old summary, nothing more
  // only when it fits: below 8 rows the overview is one line a panel whatever the room
  const rest = room >= 2 ? overviewBody(s, room - 1) : []
  const keepsGit = (lines: Seg[][]) => {
    const t = lines.map(l => plain(l)).join('\n')
    return t.includes('local') && t.includes('incoming')
  }
  return room >= 2 && rest.length + 1 <= room && keepsGit(rest) ? [ticketLine(s), ...rest] : base
}

function ticketLine(s: State): Seg[] {
  const title = actionLine([{ text: 'TICKETS', color: HEADING, bold: true, underline: true }], { kind: 'tab', tab: 'tickets' })   // F232
  const b = s.board
  if (!b || b.error) return [...title, { text: '  ' }, { text: b ? 'Board unavailable: ' + b.error : 'Reading TICKETS.md', color: b ? 'warning' : undefined }]
  const n = (box: string) => b.tickets.filter(t => t.box === box).length
  const blocked = n('!'), decide = n('?')
  return [...title, { text: `  ${b.tickets.filter(isOpen).length} open · ` },
    { text: `${blocked} blocked`, color: blocked ? paint('!') : undefined, dim: !blocked }, { text: ' · ' },
    { text: `${decide} decide`, color: decide ? paint('?') : undefined, dim: !decide }]
}

// The toast and notes under the body: at most half of it, a blank line first when there is room.
function tailBlock(s: State, h: number): Seg[][] {
  const tail = tailLines(s).slice(0, Math.floor(h / 2))
  return tail.length && h - tail.length >= 2 ? [[], ...tail] : tail
}

function docsBody(s: State, room: number): Seg[][] {
  if (!s.board || s.board.error) return [[dim(s.board?.error ? 'Board unavailable: ' + s.board.error : 'Reading TICKETS.md')]]
  const rows = documentationRows(s.board)
  if (!rows.length) return [[dim('No documentation tickets.')]]
  const selected = rows.find(row => row.id === s.docsSelected)?.id ?? rows[0]!.id
  const lines = rows.map(({ id, ticket, artifact }) => ({
    key: 'row:' + id,
    segs: [
      { text: id === selected ? '› ' : '  ', color: 'suggestion' as const },
      artifact
        ? { text: '  Open ' + clean(artifact.label), color: 'suggestion' as const }
        : { text: `[${ticket.box}] ${ticket.id} — ${clean(documentationText(ticket.title))}`, bold: true },
    ],
  }))
  return windowOf(lines, selected, room, 'docs')
}

function bodyOf(s: State, m: Model, h: number): Seg[][] {
  const block = tailBlock(s, h)
  const room = h - block.length
  const [recTitle = '', ...recRows] = reconcileLines(s)    // F81: [] with no reconcile box up
  const [engTitle = '', ...engRows] = engageLines(s)       // F85: [] with no engage box up
  const [startTitle = '', ...startRows] = startRunLines(s) // F113: [] with no start run box up
  const main = s.help || s.tab === 'help' ? helpBody(s, room)
    : s.setup ? setupBody(s, room)
    : s.person ? formBody(s)
    : s.dialog ? dialogBody(s)
    : s.autoPriority ? autoPriorityBody(s, room)
    : s.ruleEdit ? ruleEditBody(s, room)
    : s.rulesPreview ? rulesPreviewBody(s, room)
    : s.priorityEdit ? boxBody(s, { title: `Priority · ${s.priorityEdit.id}`,
        rows: [{ text: s.priorityEdit.message ?? `Current priority: ${s.priorityEdit.current ?? 'Unranked'}` }] })
    : s.decide ? decideBody(s)
    : s.reconcile ? boxBody(s, { title: recTitle, rows: [...recRows.map((text, index) => ({ text, action: { kind: 'reconcile' as const, index } })), { text: '' },
        { text: '', segs: [dim('  '), hot('Enter apply picked', 'return'), dim(' · '), hot('a accept all', 'a'), dim(' · '), hot('Esc none', 'escape')] }] })   // F81
    : s.intake?.paths ? boxBody(s, { title: 'Intake files', rows: (['file', 'mapping', 'folder'] as const).map((field, i) => ({
        text: `${['File', 'Optional mapping', 'Sample folder'][i]}: ${cleanIntakeText(s.intake!.paths![field])}`,
        color: (s.intake!.field ?? 'file') === field ? 'suggestion' : undefined,
      })) })
    : s.intake?.draft ? boxBody(s, { title: 'Intake draft', rows: s.intake.edit
      ? (['title', 'description'] as const).map(field => ({
        text: `${field}: ${cleanIntakeText(s.intake!.edit![field])}`,
        color: s.intake!.edit!.field === field ? 'suggestion' : undefined,
      }))
      : [
        { text: (s.intake.draft.type === 'B' ? 'Bug: ' : 'Feature: ') + cleanIntakeText(s.intake.draft.title) },
        ...intakeDetails(s.intake.draft).slice(s.intake.offset, s.intake.offset + Math.max(1, room - 3)).map(text => ({ text })),
      ] })
    : s.engage ? boxBody(s, { title: engTitle, rows: [...engRows.map(text => ({ text })), { text: '' },
        { text: '', segs: [dim('  '), hot('Enter engage', 'return'), dim(' · '), hot('Esc cancel', 'escape')] }] })      // F85
    : s.startRun ? boxBody(s, {
        title: startTitle,
        rows: [
          ...startRows.map((text, i) => ({
            text,
            action: i < 3 ? { kind: 'start-run-field' as const, field: (['runner', 'mode', 'tickets'] as const)[i]! } : undefined,
            color: (i === 0 && s.startRun?.field === 'runner') || (i === 1 && s.startRun?.field === 'mode') || (i === 2 && s.startRun?.field === 'tickets') ? 'suggestion' as Color : undefined,
          })),
          { text: '' },
          { text: '', segs: [dim('  '), hot('Enter confirm', 'return'), dim(' · '), hot('Esc cancel', 'escape')] },
        ],
      })
    : s.tab === 'runs' ? runsBody(s, room)
    : s.tab === 'health' ? codeLineLast(s, room, healthBody)
    : s.tab === 'dashboard' ? codeLineLast(s, room, dashboardBody)
    : s.tab === 'priorities' ? prioritiesBody(s, room)
    : s.tab === 'docs' ? docsBody(s, room)
    : s.tab === 'peers' ? peersBody(s, room)
    : s.tab === 'messages' ? messagesBody(s, room)
    : s.tab === 'explorer' ? explorerBody(s, room)
    : s.tab === 'run' ? windowOf(runTabLines(s), s.runForm ? null : s.runSel, room, 'run')
    : ticketsBody(s, m, room)
  // B25: a modal box taller than the room keeps its last rows (the buttons, the bottom edge)
  const boxed = !!(s.setup || s.person || s.dialog || s.autoPriority || s.ruleEdit || s.rulesPreview || s.priorityEdit || s.decide || s.reconcile || s.intake || s.engage || s.startRun) && !(s.help || s.tab === 'help')
  const top = boxed && main.length > room && room >= 4
    ? [...main.slice(0, room - 2), ...main.slice(-2)]
    : main.slice(0, room)
  while (top.length < room) top.push([])
  return [...top, ...block]
}

export function frameSegs(s: State): Seg[][] {
  const cols = Math.max(0, s.cols), rows = Math.max(0, s.rows)
  const m = buildModel(viewOf(s))
  const band = bandSegs(s)
  const kLines = keysLines(s, m)
  const tabs = tabsLines(s)
  const footer: Seg[][] = s.tab === 'health' && s.rows <= 24 ? [] : s.tab === 'dashboard' ? [[]] : [[], countLine(s, m)]
  const sep: Seg[][] = tabs.length === 1 && rows > tabs.length + kLines.length + footer.length + band.length ? [[]] : []
  const fixed = tabs.length + kLines.length + sep.length + footer.length + band.length
  const body = bodyOf(s, m, Math.max(0, rows - fixed))
  let lines: Seg[][] = [...tabs, ...kLines, ...sep, ...body, ...footer, ...band]
  if (lines.length > rows) lines = rows ? [lines[0]!, ...lines.slice(lines.length - (rows - 1))] : []
  return lines.map(l => fitSegs(l, cols))
}

export type Hit = { x: number; y: number; width: number; action: PointerAction }
export function screen(s: State, p: Paint): { lines: string[]; hits: Hit[] } {
  const cols = Math.max(0, s.cols)
  const tabRows = tabsLines(s).length
  const segs = frameSegs(s).map(l => fitSegs(l.map((x: Mono & Seg) => ({ ...x, text: glyph((!p.color || p.ascii ? x.mono : undefined) ?? x.text, p.ascii), mono: undefined })), cols, p.ascii ? '...' : '…'))
  const hits: Hit[] = []
  segs.forEach((line, row) => {
    let x = 1
    for (const g of line) {
      const width = cells(g.text)
      if (g.action && width && !(pointerModal(s) && (row < tabRows || row >= s.rows - (s.cols < 80 ? 2 : 1)))) hits.push({ x, y: row + 1, width, action: g.action })
      x += width
    }
  })
  return { lines: segs.map(l => ansi(l, { ...p, ascii: false })), hits }
}
export const frame = (s: State, p: Paint): string[] => screen(s, p).lines
