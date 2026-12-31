import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, Color, ElementConstructor, EngineInterface, RenderElement, RenderInput,
  SelectProps, TextProps } from 'claude-code'
import type { Board, Filter, FilterPicker, Ticket } from '../types'
import { canCompleteDocumentation, DOCUMENTATION_FILTER, filterChoices, HEADING, holderChips, isDocumentationId, PRIORITIES, STATE_COLOR, testerOf } from './lib/board'
import { buildModel, chipsShown, expandedDescription, isTestingBox, groupKey, headKey, isDecidable, isPriorityOuterKey, isPrioritySubgroup, viewIsDefault, toggleGroup, toggleUserSection, UNI, ASCII, cutTo, headText, userHeadText, rowText, chromeRows, windowOf, paneTabs, nextGroupMode, wrapDescription } from './lib/ticketsmodel'
import type { GroupMode, Model, PANE_TABS, UserSection, View } from './lib/ticketsmodel'
export { buildModel, lineKey, offsetFor } from './lib/ticketsmodel'
export type { View, Model } from './lib/ticketsmodel'
import { clearForm, openAssign, openAutoPriority, openPriority, renderAutoPriority, renderForm, runDecided } from './assign'
import { decideQuestionsPrompt } from './lib/calls'
import { documentationEntries } from './lib/ticketsmodel'
import { documentationText } from './lib/documents'
import { runCall } from './lib/host'
import { openDecide, openStatus, renderStatus } from './status'
import { openReconcile, renderReconcile } from './reconcile'
import { openIntake, renderIntake } from './intake'
import { BUTTON_BG, BUTTON_FG, paint, tabTint, tint } from './paint'
import { TeamTab } from './teamview'
import { HealthTab, readHealth } from './health'
import { hostingProfileName, sessionRow } from './lib/healthlines'
import { closeRunPicker, DiagnoseView, EngageConfirm, hasReadKey, openRuns, readOpenedRun, pollRuns, readDiagnose, readRuns, RunsTab, RunsTopBar, StartRunForm } from './runstab'
import { runStatus, RUNS_SECTIONS, sectionHead, sectionStatus, statusColor } from './lib/runlines'
import type { RunsSection } from './lib/runlines'
import { treeLines, workflowStatus } from './lib/agents'
import { AgentsTab, pollAgents, readAgents, WorkflowsTab } from './agentstab'
import { TeamsControls, enterSetup, enterMessages, MessagesTab, readArm, readPeers, refreshArm, renderSetup, unreadOf } from './messagestab'
import { clearHandover, PeersTab } from './peerstab'
import { OrchestratorTab } from './orchestratortab'
import { peersPanel } from './lib/peers'
import { enterRun, isRunFormUp, RunTab } from './runtab'
import { ACTION_KEYS, ActionConfirm, ConflictBanner, enterExplorer, ExplorerTab, isActionBusy, markGitSeen, openAction, openCommitView, pollGitActivity, readCommitView, readExplorer, readExplorerAction, readGitActivity, setAutoFetch, toggleExplorer } from './explorertab'
import { commitLines, selectedOf } from './lib/explorer'
import { enterHelp, HelpTab } from './helptab'
import { LogTab, once, readLog, say } from './logtab'
import { DASHBOARD_WIDE, dashboardPanels, fitParts, gitSummary, pluginVersions, quickText, quickWords } from './lib/dashboard'
import { sendQuick } from './band'
import { dayText, failNote, hueOf, INSIGHT_OPEN, insightClosedOnly, insightCols, insightLinkable, insightFilter, insightGridCell, insightGridLabel, insightGridLayout, insightGridRow, insightLabel, insightText, insightWidth, isoDay, nextTesterView, RECENT_WINDOWS, recentlyClosed, recentNote, recentTitle, sinceNote, TESTER_HINT, TESTER_VIEW, ticketInsights } from './lib/insights'
import type { InsightGrid, InsightRow, Insights, TesterView } from './lib/insights'
import { cells } from './lib/cells'

const DASHBOARD_TABS = ['health', 'runs', 'messages'] as const   // F195: the panels' tabs, in dashboardPanels order (F224: no Tickets panel)
import { loadRules, renderRuleForm, renderRules } from './rules'
let versions: Promise<string | null> | null = null   // F220: read once per load
// the plugin versions line - on the Health tab since 2026-12-03 (was the Dashboard's Health panel)
function readVersions($: EngineInterface): Promise<string | null> {
  versions ??= pluginVersions($.plugin.root, p => $.fs.read(p), d => $.fs.list(d).then(es => es.map(x => x.name))).catch(() => null)
  return versions
}
let armReadAt = -Infinity                     // F229: the last listener status read the Dashboard started
const ARM_READ_MS = 60_000

// The ops board pane (design §5): tab bar, the Tickets tab with its filter row,
// status rails, a yielding list, and wrapping footer keys.

export const PANE_ID = 'ops-board'
export const PANE_TITLE = 'ops board'

// F76: one tab, id 'runs', labelled Workflows (owner: relay runs and workflows are one thing):
// a Runs section and a Workflows section. /ops workflows opens it; /ops runs is an alias.
// F93: its Agents section is the old Agents tab; tab 'run' is labelled Build.
export type Tab = typeof PANE_TABS[number]['id']
// Each file names the atoms it reads or writes as its own consts: the engine's scan
// lists state access from those, not from an import (register.tsx repeats them).
const boardA = atom({ plugin: 'ops-board', key: 'board' } as const, null)
const boardAtA = atom({ plugin: 'ops-board', key: 'boardAt' } as const, 0)
const teamA = atom({ plugin: 'ops-board', key: 'team' } as const, [])
const meA = atom({ plugin: 'ops-board', key: 'me' } as const, null)
const tabA = atom({ plugin: 'ops-board', key: 'tab' } as const, 'tickets')
const releaseA = atom({ plugin: 'ops-board', key: 'release' } as const, false)   // F206: push in the quick row
const asciiA = atom({ plugin: 'ops-board', key: 'ascii' } as const, false)
const selectedA = atom({ plugin: 'ops-board', key: 'selected' } as const, null)
const ticketOffsetA = atom({ plugin: 'ops-board', key: 'ticketOffset' } as const, null)
const expandedA = atom({ plugin: 'ops-board', key: 'expanded' } as const, null)
const filterA = atom({ plugin: 'ops-board', key: 'filter' } as const, { app: null, who: null, mine: false, showDone: false })
const filterOpenA = atom({ plugin: 'ops-board', key: 'filterOpen' } as const, false)
const filterPickerA = atom({ plugin: 'ops-board', key: 'filterPicker' } as const, null)   // B35
const teamViewA = atom({ plugin: 'ops-board', key: 'teamView' } as const, null)
// F61: the boxes of the open groups, this session; empty = every group collapsed. Only
// the set is held, never rows: the board's own value stays within $.state's cap (B4).
const openA = atom({ plugin: 'ops-board', key: 'openGroups' } as const, [])
const groupModeA = atom({ plugin: 'ops-board', key: 'ticketsGroupMode' } as const, 'state' as GroupMode)   // F271
const recentA = atom({ plugin: 'ops-board', key: 'recentClosed' } as const, null as number | null)   // F234: the Recently closed list's window in days; null - not up
const archiveA = atom({ plugin: 'ops-board', key: 'archive' } as const, [] as Ticket[])   // F235: register.tsx reads TICKETS-archive.md into it
const RECENT_PANE_MAX = 40   // F234: Recently closed rows the pane draws when its height is unknown; the rest are "… n more"
const recentSelA = atom({ plugin: 'ops-board', key: 'recentSel' } as const, 0)   // B56: the list's selected row (index)
const testerViewA = atom({ plugin: 'ops-board', key: 'testerView' } as const, 'p12' as TesterView)   // F243: the Testers grid's view
const RECENT_CHROME = 5   // B56: rows above and below the list's own rows - the tab bar (it may wrap to two), a gap, the heading, the more line

// B56: the board the Dashboard draws - the archive's closed rows joined (F235)
// B73: kept until boardAt moves, so a redraw reads neither again (its workingStates may be old: not drawn here)
let joined: { at: number; board: Board | null } | null = null
async function dashboardBoard($: EngineInterface) {
  const at = await read($, boardAtA)
  if (joined?.at === at) return joined.board
  const [rawBoard, archived] = await Promise.all([read($, boardA), read($, archiveA)])
  // the draws of one press read side by side: the first one's copy serves them all, so they are counted once
  if (joined?.at !== at) joined = { at, board: rawBoard && !rawBoard.error && archived.length ? { ...rawBoard, archive: archived } : rawBoard }
  return joined.board
}
// B73: its insights likewise, until the board, the day or the view moves - one press draws the Dashboard several times
let counted: { board: Board | null; day: string; view: TesterView; insights: Insights | null } | null = null
function dashboardInsights(board: Board | null, now: number, view: TesterView): Insights | null {
  const day = isoDay(now)
  if (counted?.board !== board || counted.day !== day || counted.view !== view) counted = { board, day, view, insights: ticketInsights(board, now, view) }
  return counted.insights
}
// B73: a poll ends with it, so a press on Dashboard finds the board read and counted; nothing moved - nothing done.
// Not before the pane was drawn once: a session that only shows the band never pays for it.
let paneDrawn = false
export async function countDashboard($: EngineInterface) {
  if (!paneDrawn) return
  dashboardInsights(await dashboardBoard($), await $.clock.now(), await read($, testerViewA))
}
async function recentRows($: EngineInterface, days: number): Promise<Ticket[]> {
  return recentlyClosed(await dashboardBoard($), await $.clock.now(), days)
}
function recentFocus($: EngineInterface, t: Ticket | undefined) {
  if (t && !t.archived) void $.ui.focus({ requestId: PANE_ID, key: 'recent:' + t.id }).catch(() => {})
}
// B56: the list opens the pane closeOnEscape, as a form does, so Esc is its back (register.tsx's ui.close);
// the ring lands on the first row, so Enter opens it.
export async function openRecentList($: EngineInterface, days: number = RECENT_WINDOWS[0]) {
  await update($, recentA, () => days)
  await update($, recentSelA, () => 0)
  await $.ui.open({ id: PANE_ID, title: PANE_TITLE, closeOnEscape: true })
  recentFocus($, (await recentRows($, days))[0])
}
// Back, Esc and a row opened: the list goes and Esc is the board's own again. false: it was not up.
export async function closeRecentList($: EngineInterface): Promise<boolean> {
  if ((await read($, recentA)) === null) return false
  await update($, recentA, () => null)
  await update($, recentSelA, () => 0)
  await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
  return true
}
// An unload: the list just goes.
export async function dropRecentList($: EngineInterface) {
  if ((await read($, recentA)) !== null) await update($, recentA, () => null)
}
export async function isRecentUp($: EngineInterface): Promise<boolean> {
  return (await read($, tabA)) === 'dashboard' && (await read($, recentA)) !== null
}
// B56: an arrow (or wheel) on the list moves its selection, clamped; the ring follows. The drawing
// windows the rows round the selection, so the pane needs no scroll of its own.
export async function arrowRecent($: EngineInterface, by: number): Promise<void> {
  const days = await read($, recentA)
  if (days === null) return
  const rows = await recentRows($, days)
  const cur = await read($, recentSelA)
  const to = Math.max(0, Math.min(rows.length - 1, cur + by))
  if (!rows.length || to === cur) return
  await update($, recentSelA, () => to)
  recentFocus($, rows[to])
}

// F248: v - grouping, app/who/mine/done and the insight filter, the picker, the selection: all back to the default
export async function resetView($: EngineInterface) {
  await update($, filterA, () => ({ app: null, who: null, mine: false, showDone: false }))
  await update($, filterOpenA, () => false)
  await update($, groupModeA, () => 'state')
  await collapseTickets($)
}

// F202: coming back to Tickets from another tab: every group closed, the selection at the top
export async function collapseTickets($: EngineInterface, keepSections = false) {
  // keepSections (the g toggle): the personal sections' unfold: choices stay; grouping does not touch them
  await update($, openA, x => (keepSections ? x.filter(k => k.startsWith('unfold:')) : []))
  await update($, selectedA, () => null)
  await update($, ticketOffsetA, () => null)
  await update($, expandedA, () => null)
  await update($, filterPickerA, () => null)   // B35: a paged filter list does not outlive the tab
}
const sessionA = atom({ plugin: 'ops-board', key: 'session' } as const, null)   // F109: register.tsx sets it
// F76: the Workflows tab's open sections (Runs, Workflows, F93 Agents), this session; all start open.
const runsOpenA = atom({ plugin: 'ops-board', key: 'runsOpen' } as const, ['runs', 'workflows', 'commits'])
const runsA = atom({ plugin: 'ops-board', key: 'runs' } as const, null)
const openRunIdsA = atom({ plugin: 'ops-board', key: 'openRunIds' } as const, [] as string[])
const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null as string | null)
const autoPreviewA = atom({ plugin: 'ops-board', key: 'gitAutoPreview' } as const, false)

export async function toggleUserGroup($: EngineInterface, sec: UserSection) {
  await update($, ticketOffsetA, () => null)
  await update($, openA, x => toggleUserSection(x, sec))
}

const CHIP_KEY: Color = 'permission'
const CHIP_VALUE: Color = 'suggestion'

const cut = (s: string, room: number) => cutTo(s, room, UNI.cut)

type Els = {
  Box: ElementConstructor<BoxProps>
  Text: ElementConstructor<TextProps>
  Button: ElementConstructor<ButtonProps>
  Select: ElementConstructor<SelectProps> | null
  canType?: boolean       // the surface draws an Input (F77's typed Ticket field)
}

// The Tickets tab body: filter row, groups, count line and keys. Handlers write state.
export function TicketsTab($: EngineInterface, els: Els, v: View, m: Model): RenderElement[] {
  const { Box, Text, Button, Select } = els
  const out: RenderElement[] = []
  const glyphs = v.ascii ? ASCII : UNI
  const entries: RenderElement[] = []
  const list = m.lines.slice(m.lines.findIndex(l => l.key === 'gap') + 1, m.lines.findIndex(l => l.key === 'gap2'))
  const w = windowOf(m, v.rows ? Math.max(1, v.rows - chromeRows(v, m, glyphs).total) : null, v.offset)
  const f = v.filter
  const hasTeam = v.team.length > 0
  const setFilter = (fn: (f: Filter) => Filter) => { void update($, ticketOffsetA, () => null); void update($, filterA, fn) }

  // F271: peer grouping buttons; g cycles state → priority → both.
  const mode = v.groupMode ?? 'state'
  const setGroupMode = (next: GroupMode) => {
    void update($, groupModeA, () => next)
    void collapseTickets($, true)
  }
  const cycleGroupMode = () => setGroupMode(nextGroupMode(mode))
  const groupButtons = (
    <>
      <Button key="key:group-state" plain variant={mode === 'state' ? 'primary' : undefined}
        onPress={() => setGroupMode('state')}>{tint(Text, 'by state', { active: mode === 'state' })}</Button>
      <Button key="key:group-priority" plain variant={mode === 'priority' ? 'primary' : undefined}
        onPress={() => setGroupMode('priority')}>{tint(Text, 'by priority', { active: mode === 'priority' })}</Button>
      <Button key="key:group-both" hotkey="g" plain variant={mode === 'both' ? 'primary' : undefined}
        onPress={() => cycleGroupMode()}>{tint(Text, 'both', { active: mode === 'both' })}</Button>
    </>
  )
  const choices = filterChoices(v.board?.tickets ?? [], v.team)
  const pick = (key: 'app' | 'who', val: string) => setFilter(x => key === 'app'
    ? { ...x, app: val === 'all' ? null : val } : { ...x, who: val === 'all' ? null : val, mine: false })
  const setPicker = (p: FilterPicker) => { void update($, filterPickerA, () => p) }
  const reset = !viewIsDefault(v) && (
    <Button key="key:reset" plain hotkey="v" onPress={() => { void resetView($) }}>{tint(Text, 'reset view')}</Button>
  )
  // B35: past 64 choices the filter pages in place of the list, as B33's Auto-assign filters do
  const pk = v.filterOpen ? v.filterPicker : null
  if (pk) {
    // the tab bar stays; the title and the pages row are the picker's own chrome
    const pageSize = v.rows ? Math.max(3, v.rows - chromeRows(v, m, glyphs).tabs - 2) : 12, values = choices[pk.key]
    const page = Math.min(pk.page, Math.max(0, Math.ceil(values.length / pageSize) - 1)), start = page * pageSize   // the values can shrink under it
    return [
      <Box key="filter:title" flexDirection="row" gap={2}><Text bold>{pk.key}</Text>{reset}</Box>,
      ...values.slice(start, start + pageSize).map(value =>
        <Button key={'filter:option:' + value} plain variant={(pk.key === 'who' && f.mine ? v.me : (f[pk.key] ?? 'all')) === value ? 'primary' : undefined}
          onPress={() => { setPicker(null); pick(pk.key, value) }}>{tint(Text, value, { active: (pk.key === 'who' && f.mine ? v.me : (f[pk.key] ?? 'all')) === value })}</Button>),
      <Box key="filter:pages" flexDirection="row" flexWrap="wrap" gap={2}>
        {start > 0 && <Button key="filter:previous" plain hotkey="p" onPress={() => setPicker({ ...pk, page: page - 1 })}>{tint(Text, 'Previous')}</Button>}
        {start + pageSize < values.length && <Button key="filter:next" plain hotkey="n" onPress={() => setPicker({ ...pk, page: page + 1 })}>{tint(Text, 'Next')}</Button>}
        <Button key="filter:back" plain hotkey="b" onPress={() => setPicker(null)}>{tint(Text, 'Back')}</Button>
      </Box>,
    ]
  }
  const filterSelect = (key: 'app' | 'who') => Select && choices[key].length <= 64
    ? <Select key={'sel:' + key} label={key} value={f[key] ?? 'all'} options={choices[key].map(c => ({ value: c, label: c }))}
        onSelect={val => pick(key, val)} />
    : <Button key={'sel:' + key} plain onPress={() => setPicker({ key, page: 0 })}>{tint(Text, key + ' ' + (f[key] ?? 'all'))}</Button>
  const hasDocumentation = v.board?.tickets.some(t => isDocumentationId(t.id))
  const documentationOn = f.only === DOCUMENTATION_FILTER
  const toggleDocumentation = () => setFilter(x => ({ ...x, only: documentationOn ? null : DOCUMENTATION_FILTER }))
  // filter row (closed: the g button's label, its 'g: ' hotkey prefix and the gap come off the text width)
  if (v.filterOpen && Select) {
    out.push(
      <Box key="filters" flexDirection="row" gap={2}>
        {filterSelect('app')}
        {hasTeam && filterSelect('who')}
        {hasDocumentation && <Button key="filter:documentation" plain hotkey="l" onPress={toggleDocumentation}>{tint(Text, documentationOn ? '[x] Docs' : '[ ] Docs', { active: documentationOn })}</Button>}
        {hasTeam && v.me && <Button key="key:mine" hotkey="m" plain onPress={() => setFilter(x => ({ ...x, mine: !x.mine, who: null }))}>
          {tint(Text, (f.mine ? '[x]' : '[ ]') + ' mine', { active: f.mine })}</Button>}
      </Box>,
    )
  } else {
    // F215: the insight row the list is cut to, as a button that clears it; its width comes off the
    // text. It is cut to what the g button, the two hotkey prefixes and the gaps leave, so the row
    // stays the one row chromeRows budgets.
    const groupingRoom = v.filterOpen ? 0 : 'by state'.length + 2 + 'by priority'.length + 2 + 'both'.length + 3 + 2   // F271: three peers; g: on both
    const onlyRoom = Math.max(4, v.cols - groupingRoom - 3 - 2)   // e: hotkey on only
    const onlyPrefix = 'only '
    const only = f.only ? (onlyRoom >= onlyPrefix.length
      ? cutTo(onlyPrefix + cutTo(insightLabel(f.only), Math.min(16, onlyRoom - onlyPrefix.length), glyphs.cut), onlyRoom, glyphs.cut)
      : cutTo('only', onlyRoom, glyphs.cut)) : ''
    const textRoom = v.cols - groupingRoom - (only ? only.length + 3 + 2 : 0)   // none left: no text, no gap
    // B57: each part a button - app and who open the filter (the picker where there is no Select), mine and done
    // toggle as m and x do. Parts are laid left to right while they fit textRoom (each after a 2-cell gap but the
    // first); one that does not fit is left off, so the row stays one row.
    const openFilter = (key: 'app' | 'who') => {
      void update($, ticketOffsetA, () => null)
      void update($, filterOpenA, () => true)
      if (!Select) setPicker({ key, page: 0 })
    }
    const parts: { key: string; text: string; hotkey?: string; press: () => void }[] = [
      { key: 'filter:app', text: `app ${f.app ?? 'all'} ${glyphs.open}`, press: () => openFilter('app') },
      ...(hasDocumentation && !documentationOn ? [{ key: 'filter:documentation', text: 'Docs', hotkey: 'l', press: toggleDocumentation }] : []),
      ...(hasTeam ? [{ key: 'filter:who', text: `who ${f.mine ? 'me' : f.who ?? 'all'} ${glyphs.open}`, press: () => openFilter('who') }] : []),
      ...(hasTeam && v.me ? [{ key: 'filter:mine', text: `${f.mine ? '[x]' : '[ ]'} mine`, press: () => setFilter(x => ({ ...x, mine: !x.mine, who: null })) }] : []),
      { key: 'filter:done', text: `${f.showDone ? '[x]' : '[ ]'} done`, press: () => setFilter(x => ({ ...x, showDone: !x.showDone,
        ...(x.showDone && insightClosedOnly(x.only) ? { only: null } : {}) })) },
      ...(viewIsDefault(v) ? [] : [{ key: 'filter:reset', text: 'reset view', press: () => { void resetView($) } }]),   // F248
    ]
    let used = 0
    const shown = parts.filter(p => {
      const w = (used ? 2 : 0) + cells(p.text) + (p.hotkey ? 3 : 0)
      if (used + w > textRoom) return false
      used += w
      return true
    })
    out.push(
      <Box key="filters" flexDirection="row" flexWrap="wrap" gap={2}>{v.filterOpen ? null : groupButtons}
        {only ? <Button key="key:only" plain hotkey="e" onPress={() => setFilter(x => ({ ...x, only: null }))}>{tint(Text, only)}</Button> : null}
        {shown.map(p => <Button key={p.key} plain hotkey={p.hotkey} onPress={p.press}>{tint(Text, p.text)}</Button>)}</Box>,
    )
  }
  // F280: how many open tickets lack each tag; a count filters to them (the groups opened, the mode kept),
  // the active one again clears it. Drawn width is noticeWidth: gap 1 around each dim separator. It wraps
  // as every row of buttons does (F115); missingNotice keeps it inside v.cols, so it stays one row.
  if (m.notice) {
    const { lead, sep, parts } = m.notice
    const pressMissing = (key: string) => {
      if (f.only === key) return setFilter(x => ({ ...x, only: null }))
      void update($, openA, () => [...INSIGHT_OPEN, ...Object.keys(PRIORITIES), 'unranked'])
      setFilter(() => insightFilter(key))
    }
    out.push(
      <Box key="notice" flexDirection="row" flexWrap="wrap" gap={1}>
        {lead ? <Text key="notice:lead" dimColor>{lead.trim()}</Text> : null}
        {parts.flatMap((p, i) => [
          i ? <Text key={'notice:sep:' + i} dimColor>{sep}</Text> : null,
          <Button key={'notice:' + p.key} plain variant={f.only === p.key ? 'primary' : undefined} onPress={() => pressMissing(p.key)}>{tint(Text, p.text, { active: f.only === p.key })}</Button>,
        ])}
      </Box>,
    )
  }
  out.push(
    <Box key="keys" flexDirection="row" flexWrap="wrap" gap={v.cols <= 40 ? 0 : 1}>
      <Text dimColor>{glyphs.move + ' move'}</Text>
      <Button key="key:assign" plain hotkey="a" onPress={() => { void openAssign($, 'owner', m.ticket, els.canType) }}>{tint(Text, 'assign')}</Button>
      {m.ticket && <Button key="key:priority" plain hotkey="p" onPress={() => { void openPriority($, m.ticket) }}>{tint(Text, 'priority')}</Button>}
      <Button key="key:decide" plain hotkey="d" onPress={() => { void openDecide($, m.ticket, els.canType) }}>{tint(Text, 'decide')}</Button>
      <Button key="key:filter" plain hotkey="f" onPress={() => { void update($, filterOpenA, x => !x) }}>{tint(Text, 'filter')}</Button>
      {v.filterOpen && groupButtons}
      <Button key="key:done" plain hotkey="x" onPress={() => setFilter(x => ({ ...x, showDone: !x.showDone,
        ...(x.showDone && insightClosedOnly(x.only) ? { only: null } : {}) }))}>{tint(Text, 'done')}</Button>
      {reset}
      <Button key="key:team" plain hotkey="t" onPress={() => { void update($, teamViewA, () => ({ selected: null, confirm: false })) }}>{tint(Text, 'team')}</Button>
      <Button key="key:reconcile" plain hotkey="c" onPress={() => { void once($, 'reconcile', 'Checking the board against its evidence…', () => clearForm($).then(() => openReconcile($))) }}>{tint(Text, 'reconcile')}</Button>
      <Button key="key:intake" plain hotkey="i" onPress={() => { void clearForm($).then(() => openIntake($)) }}>{tint(Text, 'intake')}</Button>
      <Button key="key:questions" plain hotkey="u" onPress={() => sendQuick($, decideQuestionsPrompt(), 'ask')}>{tint(Text, 'ask')}</Button>
      <Button key="key:status" plain hotkey="s" onPress={() => { void openStatus($, m.ticket, els.canType, 'status') }}>{tint(Text, 'status')}</Button>
      <Button key="key:help" plain hotkey="h" onPress={() => { void openStatus($, m.ticket, els.canType, 'help') }}>{tint(Text, 'help')}</Button>
      {/* F78: register.tsx takes this press (ui.press) - the forced poll lives there */}
      <Button key="key:refresh" plain hotkey="r" onPress={() => {}}>{tint(Text, 'refresh')}</Button>
      {v.me && <Text key="key:me" color="suggestion">{v.me}</Text>}
    </Box>,
  )
  out.push(<Text key="gap"> </Text>)

  if (!v.board || v.board.error) {
    entries.push(<Text dimColor>{v.board?.error ?? `reading TICKETS.md${glyphs.more}`}</Text>)
  } else if (!m.groups.length && !m.userGroups.length) {   // F61: m.rows holds only open groups' rows; test the groups
    entries.push(<Text dimColor>{m.filterActive ? 'no ticket matches the filter' : 'no open tickets'}</Text>)
  }

  const jumpToRun = async (runId: string) => {
    await update($, runsOpenA, xs => xs.includes('runs') ? xs : ['runs' as const, ...xs])
    await update($, openRunIdsA, xs => xs.includes(runId) ? xs : [...xs, runId])
    await update($, tabA, () => 'runs')
    void readOpenedRun($, runId).catch(() => {})
    void pollRuns($).catch(() => {})
  }

  const pushTicketEntry = (t: Model['rows'][number], itemKey: string, nested: boolean) => {
    const isSel = itemKey === m.selected
    const run = m.ticketRuns.get(t.id.toUpperCase()) ?? null
    const priorityWidth = t.priority ? 3 : 0   // F201: 'P1 ' in place of the 2-cell rail
    // A251: the chip goes in the prefix so rowText's 56-column owner cut-off sees the pane width
    const row = rowText(t, v.cols, glyphs, !!v.ascii, nested, (isSel ? 3 : 0) + (t.priority && !v.ascii ? priorityWidth - 2 : priorityWidth), run)
    const body = v.ascii && isSel ? '> ' + row.text.slice(2) : row.text
    const renderBody = () => {
      if (isSel) return <Text inverse>{body.padEnd(v.cols - (t.priority ? priorityWidth : v.ascii ? 0 : 2) - 3)}</Text>
      const isDim = STATE_COLOR[t.box] === 'dim'
      if (row.runText || row.owner) {
        const right = [row.owner, row.runText].filter((x): x is string => !!x).join('  ')
        if (right && body.endsWith(right)) {
          const left = body.slice(0, -right.length)
          const testing = isTestingBox(t.box) && !!testerOf(t)   // F286: a tester is green
          return (
            <Text dimColor={isDim}>
              {left}
              {row.owner && (testing && !v.ascii && !isDim ? <Text color="success">{row.owner}</Text> : <Text dimColor>{row.owner}</Text>)}
              {row.runText && row.owner ? '  ' : null}
              {row.runText && <Text color={v.ascii || isDim ? undefined : run?.color}>{row.runText}</Text>}
            </Text>
          )
        }
      }
      return <Text dimColor={isDim}>{body}</Text>
    }
    entries.push(
      <Button key={'row:' + itemKey} hotkey={isSel ? 'o' : undefined} plain onPress={() => {
        void update($, ticketOffsetA, () => null)
        void update($, selectedA, () => itemKey)
        void update($, expandedA, x => (x === itemKey || x === t.id ? null : itemKey))
      }}>
        {t.priority ? <Text color={v.ascii ? undefined : PRIORITIES[t.priority].color}>{t.priority + ' '}</Text>
          : !v.ascii && <Text color={paint(t.box)}>{glyphs.rail}</Text>}
        {renderBody()}
      </Button>,
    )
    const expanded = v.expanded === itemKey || v.expanded === t.id
    // F286: the chip line shows only under an expanded row - the collapsed row is one line; a ticket
    // waiting on a decision keeps it, as it carries the Decided button
    if (chipsShown(t, expanded)) {
      const parts: (RenderElement | string)[] = ['    ']
      const groupCount = [t.apps.length, t.owner, ...holderChips(t), t.assignedSession, t.decide, t.tester, t.benchTester, t.liveTester, t.verified, t.by.length, t.rule, t.session].filter(Boolean).length
      let room = v.cols - 4 - (isDecidable(t) ? (isSel ? 13 : 10) : 0) - Math.max(0, groupCount - 1) * 2
      const take = (s: string) => { const text = cutTo(s, Math.max(0, room), glyphs.cut); room -= text.length; return text }
      const chip = (k: string, val: string) => [<Text color={k === 'decide' ? 'autoAccept' : CHIP_KEY}>{take(k + ':')}</Text>, <Text color={CHIP_VALUE}>{take(val)}</Text>]
      const groupsOf: (RenderElement | string)[][] = []
      if (t.apps.length) groupsOf.push(t.apps.flatMap((a, i) => [...(i ? [take(' ')] : []), ...chip('app', a)]))
      if (t.owner) groupsOf.push(chip('owner', t.owner))
      for (const [k, val] of holderChips(t)) groupsOf.push(chip(k, val))   // F238
      if (t.assignedSession) groupsOf.push(chip('session', t.assignedSession))
      if (t.decide) groupsOf.push(chip('decide', t.decide))
      if (t.tester) groupsOf.push(chip('tester', t.tester))
      if (t.benchTester) groupsOf.push(chip('bench-tester', t.benchTester))   // F262
      if (t.liveTester) groupsOf.push(chip('live-tester', t.liveTester))   // F207
      if (t.verified) groupsOf.push(chip('verified', t.verified))   // F218
      if (t.by.length) groupsOf.push(chip('by', t.by.join(' ')))
      if (t.rule) groupsOf.push(chip('rule', String(t.rule)))
      if (t.session) groupsOf.push([<Text dimColor>{take(t.session)}</Text>])
      groupsOf.forEach((gr, i) => { if (i) parts.push('  '); parts.push(...gr) })
      entries.push(
        <Box key={'chips:' + itemKey} flexDirection="row" gap={3}>
          <Text wrap="truncate-end">{parts}</Text>
          {isDecidable(t) && <Button key={'decided:' + itemKey} plain hotkey={isSel ? 'y' : undefined} onPress={() => { void once($, 'decided:' + t.id, `Marking ${t.id} decided…`, () => runDecided($, t.id)) }}>{tint(Text, 'Decided')}</Button>}
        </Box>,
      )
    }
    if (expanded) {   // B36 + F282: wrapped clean description + jump-to-run link
      const wrapped = wrapDescription(expandedDescription(t), Math.max(10, v.cols - 4))
      const at = list.slice(0, entries.length).reduce((n, l) => n + l.rows, 0)
      const totalRows = wrapped.length + (run ? 1 : 0)
      const from = Math.max(0, w.start - at), to = Math.min(totalRows, w.end - at)
      const descSlice = wrapped.slice(from, Math.min(wrapped.length, to))
      const showJump = !!run && to > wrapped.length
      entries.push(
        <Box key={'raw:' + itemKey} flexDirection="column">
          {descSlice.map((line, i) => <Text key={'d:' + i} dimColor>{'    ' + line}</Text>)}
          {showJump && run && (
            <Button key={'jump-run:' + itemKey} plain hotkey={isSel ? 'j' : undefined} onPress={() => jumpToRun(run.id)}>
              <Text backgroundColor={BUTTON_BG} color={BUTTON_FG}>{`    ${v.ascii ? '->' : '↗'} ${run.label}`}</Text>
            </Button>
          )}
        </Box>,
      )
    }
  }

  for (const ug of m.userGroups) {
    const hk = headKey(ug.id)
    const head = cutTo(userHeadText(ug, glyphs, !!v.ascii), v.cols - (v.ascii ? 0 : 2) - (hk === m.selected ? 3 : 0), glyphs.cut)
    entries.push(
      <Button key={hk} hotkey={hk === m.selected ? 'o' : undefined} plain onPress={() => {
        void update($, selectedA, x => (hk === m.selected && x && x.startsWith(ug.id + ':') && ug.tickets.some(t => `${ug.id}:${t.id}` === x) ? x : hk))
        void toggleUserGroup($, ug.id)
      }}>
        {!v.ascii && <Text color={ug.open ? ug.color : undefined} dimColor={!ug.open} inverse={hk === m.selected}>{ug.open ? glyphs.rail : glyphs.railDim}</Text>}
        <Text color={v.ascii ? undefined : ug.color} bold inverse={hk === m.selected}>{head}</Text>
      </Button>,
    )
    if (!ug.open) continue
    for (const t of ug.tickets) pushTicketEntry(t, `${ug.id}:${t.id}`, false)
  }

  const shownIds = new Set(m.rows.map(t => t.id))
  for (const g of m.groups) {
    // F61: a header is a Button - Enter under the focus or a click opens or closes it.
    const hk = headKey(groupKey(g))
    const color = g.color ?? paint(g.box)
    const head = cutTo(headText(g, glyphs, !!v.ascii), v.cols - (v.ascii ? 0 : 2) - (hk === m.selected ? 3 : 0), glyphs.cut)
    entries.push(
      <Button key={hk} hotkey={hk === m.selected ? 'o' : undefined} plain onPress={() => {
        void update($, ticketOffsetA, () => null)
        // the header stands for a ticket hidden in it (moved there by an edit): opening lands on it
        void update($, selectedA, x => (hk === m.selected && x && !x.startsWith('head:') && g.tickets.some(t => t.id === x) ? x : hk))
        void update($, openA, x => toggleGroup(x, groupKey(g)))
      }}>
        {!v.ascii && <Text color={g.open ? color : undefined} dimColor={!g.open} inverse={hk === m.selected}>{g.open ? glyphs.rail : glyphs.railDim}</Text>}
        <Text color={v.ascii ? undefined : color} bold inverse={hk === m.selected}>{head}</Text>
      </Button>,
    )
    if (!g.open) continue
    const skipTickets = (v.groupMode ?? 'state') === 'both' && isPriorityOuterKey(groupKey(g)) && !isPrioritySubgroup(g)
    if (skipTickets) continue
    for (const t of g.tickets) {
      const nested = !!t.parent && shownIds.has(t.parent) && g.tickets.some(p => p.id === t.parent)
      pushTicketEntry(t, t.id, nested || isPrioritySubgroup(g))
    }
  }

  if (w.above) out.push(<Box key="more:up"><Text dimColor>{`  ${glyphs.more} ${w.above} rows above ${glyphs.up}`}</Text></Box>)
  let at = 0
  out.push(...(m.groups.length || m.userGroups.length ? entries.filter((_, i) => {
    const start = at; at += list[i]?.rows ?? 1
    return start < w.end && at > w.start
  }) : entries))
  if (w.below) out.push(<Box key="more:down"><Text dimColor>{`  ${glyphs.more} ${w.below} more rows ${glyphs.down}`}</Text></Box>)
  out.push(<Text key="gap2"> </Text>)
  const c = m.count
  out.push(<Box key="count" flexDirection="row" flexWrap="wrap" gap={1}>{m.filterActive
    ? <Text dimColor>{c.text.replace(UNI.sep, glyphs.sep)}</Text>
    : [
        <Text dimColor>{`${c.open} open`}</Text>,
        ...c.dots.map(d => <Text color={paint(d.box)}>{glyphs.dot + d.n}</Text>),
        ...(f.showDone
          ? (c.closed.length ? [<Text dimColor>{glyphs.sep}</Text>, ...c.closed.map(d => <Text color={paint(d.box)}>{glyphs.dot + d.n}</Text>), <Text dimColor>closed</Text>] : [])
          : (c.closed.length ? [<Text dimColor>{`${glyphs.sep} ${c.closed.reduce((s, d) => s + d.n, 0)} done hidden`}</Text>] : []))
      ]}</Box>)
  return out
}

export async function readView($: EngineInterface, cols: number, rows: number | null = null, unread = 0, logCount = 0): Promise<View> {
  return {
    board: await read($, boardA), team: await read($, teamA), me: await read($, meA),
    runs: await read($, runsA),
    filter: await read($, filterA), filterOpen: await read($, filterOpenA), filterPicker: await read($, filterPickerA),
    selected: await read($, selectedA), expanded: await read($, expandedA), open: await read($, openA),
    session: await read($, sessionA), groupMode: await read($, groupModeA),
    cols, ascii: await read($, asciiA), rows, unread, logCount, offset: await read($, ticketOffsetA),
  }
}

// F76: the Workflows tab (id 'runs') - a Runs section (relay runs, F50) and a Workflows section (F53),
// each a header Button with its count that Enter or a click opens and closes, as F61's
// status groups; an open section draws its body as the old tab did.
async function RunsAndWorkflows($: EngineInterface, els: Els, cols: number, ascii = false): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const open = await read($, runsOpenA)
  const runs = await readRuns($, cols)
  const agents = await readAgents($, cols)
  const rReads = open.includes('runs') && await hasReadKey($, runs.runs)   // F273: r reads a run's file again
  const active = openRuns(runs.runs)   // agents tree matches active runs only
  const out: RenderElement[] = [...(await RunsTopBar($, els, runs, cols, ascii))]
  for (const sec of [...RUNS_SECTIONS, 'norun', 'agents', 'commits'] as RunsSection[]) {
    const on = open.includes(sec)
    const looseN = treeLines(null, runs.runs, agents.agents, agents.workflows, runs.board).length
    const n = sec === 'runs' ? runs.runs.length : sec === 'workflows' ? agents.workflows.length : sec === 'norun' ? (looseN || null) : sec === 'agents' ? agents.agents.length : null
    // F76: the header in the colour of the most pressing status under it, as a ticket group's
    // (F93: Agents uncoloured - each agent row carries its own status colour)
    const st = sec === 'agents' || sec === 'commits' ? null
      : sectionStatus(sec === 'runs' ? runs.runs.map(runStatus) : agents.workflows.map(r => workflowStatus(agents.agents, r)))
    if (sec !== RUNS_SECTIONS[0]) out.push(<Text> </Text>)
    out.push(
      <Button key={'sect:' + sec} hotkey={sec === 'runs' ? (rReads ? undefined : 'r') : sec === 'workflows' ? 'w' : sec === 'agents' ? 'g' : undefined} plain onPress={() => { void update($, runsOpenA, x => toggleGroup(x, sec)) }}>
        <Text bold color={st ? statusColor(st) : undefined}>{cut(sectionHead(sec, on, n), cols - 4)}</Text>
      </Button>,
    )
    if (on) out.push(...(sec === 'runs' ? await RunsTab($, els, runs, agents) : sec === 'workflows' ? await WorkflowsTab($, els, agents)
      : sec === 'norun' ? treeLines(null, runs.runs, agents.agents, agents.workflows, runs.board).map(l =>
        <Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim}>{s.text}</Text>)}</Text></Box>)
      : sec === 'agents' ? AgentsTab(els, { ...agents, runs: active, board: runs.board }) : await CommitsTab($, els, cols)))
  }
  return out
}

async function CommitsTab($: EngineInterface, els: Els, cols: number): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const [a, x, side, preview] = await Promise.all([readGitActivity($), readExplorer($), readCommitView($), read($, autoPreviewA)])
  const g = gitSummary(a, x)
  const lines = commitLines(x, cols - 3, await read($, teamA))
  const selected = selectedOf(x, 'commits')
  const shown = lines.filter(l => l.key === 'xerr' || l.key === 'xnotice' || l.key === 'xs:commits' || l.key === 'xs:incoming'
    || l.key === (side === 'local' ? 'xlog:none' : 'xin:none') || l.key.startsWith(side === 'local' ? 'xc:' : 'xi:')
    || l.key.startsWith('xch:') && x.open.includes((side === 'local' ? 'xc:' : 'xi:') + l.key.split(':')[1]))
  const out: RenderElement[] = [
    ...ConflictBanner($, els),
    <Text key="git:context" wrap="truncate-end">{g.identity}</Text>,
    <Text key="git:provenance" wrap="truncate-end" dimColor>{`Local HEAD ${a.head?.slice(0, 10) ?? 'Not checked'} · Seen ${g.notice ?? 'current'}`}</Text>,
    <Text key="git:upstream" wrap="truncate-end" dimColor>{`Upstream ${x.upstream === 'none' ? 'No upstream' : x.upstream?.name ?? 'Not checked'} · ${g.fetchAge}`}</Text>,
    ...(g.error ? [<Text key="git:error" color="warning" wrap="truncate-end">{g.error}</Text>] : []),
    ...(g.stale ? [<Text key="git:stale" color="warning">Stale tracking data</Text>] : []),
    <Box key="git:views" flexDirection="row" flexWrap="wrap" gap={2}>
      <Button key="git:view:local" plain variant={side === 'local' ? 'primary' : undefined} onPress={() => { void openCommitView($, 'local') }}>{tint(Text, 'Local', { active: side === 'local' })}</Button>
      <Button key="git:view:incoming" plain variant={side === 'incoming' ? 'primary' : undefined} onPress={() => { void openCommitView($, 'incoming') }}>{tint(Text, 'Incoming', { active: side === 'incoming' })}</Button>
    </Box>,
    ...shown.map(l => {
      const body = <Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold} inverse={s.inverse}>{s.text}</Text>)}</Text>
      return l.item ? <Button key={l.item} hotkey={l.item === selected ? 'o' : undefined} plain onPress={() => {
        if (l.item === 'xs:commits' && side !== 'local') return openCommitView($, 'local')
        if (l.item === 'xs:incoming' && side !== 'incoming') return openCommitView($, 'incoming')
        return toggleExplorer($, l.item!)
      }}>{body}</Button>
        : <Box key={l.key}>{body}</Box>
    }),
    <Button key="git:refresh" plain hotkey="k" onPress={() => { void once($, 'git-refresh', 'Reading git…', () => pollGitActivity($)) }}>{tint(Text, 'Refresh checkout')}</Button>,
    ...(['fetch', 'commit', 'pull', 'push', 'merge', 'revert', 'switch'] as const)
      .filter(kind => kind !== 'revert' || selected.startsWith('xc:')).map(kind => ACTION_KEYS.find(([name]) => name === kind)!).map(([kind, hotkey, label]) =>
        <Button key={'key:' + kind} plain hotkey={hotkey} onPress={() => { void once($, 'git-action', `Reading git for ${kind}…`, () => openAction($, kind)).catch(e => { say($, '■ ' + (e instanceof Error ? e.message : String(e))) }) }}>{tint(Text, label)}</Button>),
    ...(x.worktree?.some(f => f.staged !== null) ? [] : [<Text key="git:stage" dimColor>Stage files in Explorer before Commit</Text>]),
    ...(preview ? [] : [<Button key="git:auto" plain hotkey="t" onPress={() => { if (a.autoFetch) void setAutoFetch($, false); else void update($, autoPreviewA, () => true) }}>{tint(Text, `Auto-fetch ${a.autoFetch ? 'on' : 'off'}`, { active: a.autoFetch })}</Button>]),   // F115: t is Cancel while the question is open
    ...(preview ? [
      <Text key="git:auto:preview" wrap="wrap">{`Fetch only · git fetch --prune · ${x.upstream && x.upstream !== 'none' ? x.upstream.name : 'remote not checked'} · every 5 min. No pull.`}</Text>,
      <Button key="git:auto:confirm" plain hotkey="y" onPress={() => { void setAutoFetch($, true).then(() => update($, autoPreviewA, () => false)) }}>{tint(Text, 'Enable auto-fetch', { active: true })}</Button>,
      <Button key="git:auto:cancel" plain hotkey="t" onPress={() => { void update($, autoPreviewA, () => false) }}>{tint(Text, 'Cancel')}</Button>,
    ] : []),
  ]
  return out
}

export async function renderPane($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement> {
  paneDrawn = true
  const t = $.ui.resolve(e)
  const els: Els = { Box: t.Box, Text: t.Text, Button: t.Button, Select: e.surface !== 'mobile' && 'Select' in t ? t.Select : null,
    canType: e.surface !== 'mobile' && 'Input' in t }
  const { Box, Text, Button } = els
  const cols = Math.max(20, e.props.bodyColumns)
  const tab = await read($, tabA)
  const ascii = await read($, asciiA)
  const glyphs = ascii ? ASCII : UNI
  const unread = await unreadOf($)          // F66: the unread count rides on the Messages tab
  const log = await readLog($)
  // One tab switch for the tab bar and the F195 Dashboard panel titles. The pressed tab's id is the
  // only drawing value it takes; the current tab is read at press time.
  const switchTab = async (id: Tab) => {
    if (await isActionBusy($)) { say($, '■ git action is still running; wait for its result'); return }
    // B44: the tab at press time, never the one this drawing captured (the host keeps a
    // drawing's handlers; a stale `tab` skipped F202's collapse). Collapse lands before the switch.
    const was = await read($, tabA).catch(() => tab)   // a failed read falls back, never blocks the switch
    if (id !== 'tickets') void clearForm($).catch(() => {})
    if (was === 'dashboard' && id !== 'dashboard') await closeRecentList($).catch(() => false)   // B56: the list never outlives its tab
    if (id === 'tickets' && was !== 'tickets') await collapseTickets($).catch(() => {})   // F202
    if (id !== 'runs') await closeRunPicker($).catch(() => {})
    if (was === 'peers' && id !== 'peers') await clearHandover($).catch(() => {})   // F279: the hand-over confirm never outlives its tab
    await update($, tabA, () => id)
    if (id === 'runs' || (id === 'dashboard' && was !== 'dashboard')) {
      void pollRuns($).catch(() => {})
      void pollAgents($).catch(() => {})
      void pollGitActivity($).catch(() => {})
    }
    if (id === 'messages' && was !== 'messages') void enterMessages($).catch(() => {})
    if (id === 'priorities') void Promise.all([loadRules($), enterSetup($)]).catch(() => {})            // F203: the rules list
    if (id === 'explorer') void enterExplorer($).catch(() => {})        // F75: read on entering the tab
    if (id === 'run') void enterRun($).catch(() => {})            // F79: first open scans
    if (id === 'help') void enterHelp($).catch(() => {})          // F160 / A198: load selected skill doc
  }
  const bar = (   // B14: whole tabs wrap to a second row in a narrow pane, never cut mid-word
    <Box key="tabs" flexDirection="row" flexWrap="wrap" gap={1}>
      {paneTabs(cols).map(x => {
        const label = `${ascii ? (x.id === tab ? '[' : ' ') : x.id === tab ? glyphs.active : ''}${x.id === 'messages' && unread ? `${x.label} ${unread}` : x.id === 'log' && log.length ? `${x.label} ${log.length}` : x.label}${ascii ? (x.id === tab ? ']' : ' ') : ''}`
        return (
          <Button key={'tab:' + x.id} variant={x.id === tab ? 'primary' : undefined}
            onPress={() => switchTab(x.id)}>{tabTint(Text, label, { active: x.id === tab })}</Button>
        )
      })}
    </Box>
  )
  if (tab === 'dashboard') {
    // F229: the listener line's status read - on drawing the Dashboard, at most once a minute (the tab's polls redraw it)
    const at = await $.clock.now()
    if (at - armReadAt >= ARM_READ_MS) { armReadAt = at; void refreshArm($).catch(() => {}) }
    const [board, health, runs, workflow, listener] = await Promise.all([
      dashboardBoard($), readHealth($), read($, runsA), readAgents($, cols), readArm($),   // B73: not readRuns - it reads the whole board again
    ])
    // owner 2026-12-03: Health takes the full width; Workflows | Messages share a row when wide
    // F235: the archive's closed rows join the board for the Dashboard's counts and Recently closed
    const wide = cols >= DASHBOARD_WIDE
    const half = wide ? Math.floor((cols - 4) / 2) : cols
    const git = gitSummary(await readGitActivity($), await readExplorer($))
    const panelSource = dashboardPanels({ health: { ...health, cols }, runs, unread, workflow, listener, room: cols, ...(wide ? { cell: half } : {}) })
    const healthHoldWide = /^(Watchdog hold|Relay hold|Watchdog off|Watchdog muted)$/
    const sessionHoldWide = sessionRow
    const lineRow = (l: (typeof panelSource)[number]['lines'] extends (infer U)[] | undefined ? U : never, room: number, j: number) =>
      <Text key={'line:' + j} wrap="truncate-end">{fitParts(l, room).map(p => <Text color={p.color} dimColor={p.dim} bold={p.bold}>{p.text}</Text>)}</Text>
    const gitHealth = (room: number) => (
      <Box key="git:health" flexDirection="column" width={room}>
        <Button key="git:identity" plain hotkey="g" onPress={() => openCommitView($, 'local')}><Text backgroundColor={BUTTON_BG} bold color={BUTTON_FG}>{'GIT  '}</Text><Text backgroundColor={BUTTON_BG} color={BUTTON_FG} wrap="truncate-end">{cut(git.identity, room - 8)}</Text></Button>
        {git.notice && <Text key="git:notice" color="warning">{`Local HEAD: ${git.notice}`}</Text>}
        {git.notice && <Button key="git:seen" plain hotkey="m" onPress={() => markGitSeen($)}>{tint(Text, 'Mark seen')}</Button>}
        <Button key="git:local" plain hotkey="l" onPress={() => openCommitView($, 'local')}>{tint(Text, git.local)}</Button>
        <Button key="git:incoming" plain hotkey="i" onPress={() => openCommitView($, 'incoming')}>{tint(Text, git.incoming)}</Button>
        <Button key="git:refresh" plain hotkey="k" onPress={() => { void once($, 'git-refresh', 'Reading git…', () => pollGitActivity($)) }}>{tint(Text, 'Refresh git')}</Button>
        <Text key="git:age" dimColor>{git.fetchAge}</Text>
        <Text key="git:dirty" dimColor>{git.dirty}</Text>
        {git.error && <Text key="git:failure" color="warning" wrap="truncate-end">{git.error}</Text>}
        {git.stale && <Text key="git:stale:health" color="warning">Stale tracking data</Text>}
      </Box>
    )
    const renderPanel = (panel: (typeof panelSource)[number], i: number) => {
      const room = i ? half : cols
      return (
      <Box key={panel.title} width={room} flexDirection="column">
        <Box key="title" flexDirection="row" gap={2}>
          <Button key={'panel:' + DASHBOARD_TABS[i]} plain onPress={() => switchTab(DASHBOARD_TABS[i]!)}>
            <Text backgroundColor={BUTTON_BG} bold underline color={BUTTON_FG}>{panel.title.toUpperCase()}</Text></Button>
          {panel.note && <Text key="note" wrap="truncate-end" dimColor>{panel.note}</Text>}
        </Box>
        {panel.lines
          ? panel.lines.map((l, j) => lineRow(l, room, j))
           : [<Text key="summary" wrap="truncate-end" color={panel.warning ? 'warning' : undefined}>{panel.summary}</Text>,
             ...(panel.details ?? []).map(text => <Text key={text} wrap="truncate-end" dimColor>{text}</Text>)]}
        {!wide && i === 0 && gitHealth(room)}
      </Box>
      )
    }
    const healthWide = () => {
      const panel = panelSource[0]!
      let body = panel.lines ?? []
      const fullWidth: typeof body = []
      while (body.length && (sessionHoldWide.test(body[0]!.text) || healthHoldWide.test(body[0]!.text))) { fullWidth.push(body[0]!); body = body.slice(1) }
      return (
        <Box key={panel.title} flexDirection="column" width={cols}>
          <Box key="title" flexDirection="row" gap={2}>
            <Button key={'panel:' + DASHBOARD_TABS[0]} plain onPress={() => switchTab('health')}>
              <Text backgroundColor={BUTTON_BG} bold underline color={BUTTON_FG}>{panel.title.toUpperCase()}</Text></Button>
            {panel.note && <Text key="note" wrap="truncate-end" dimColor>{panel.note}</Text>}
          </Box>
          {fullWidth.map((l, j) => lineRow(l, cols, j))}
          <Box key="health:split" flexDirection="row" gap={4}>
            <Box key="health:system" width={half} flexDirection="column">
              <Text bold color={HEADING}>SYSTEM</Text>
              {body.map((l, j) => lineRow(l, half, j))}
            </Box>
            {gitHealth(half)}
          </Box>
        </Box>
      )
    }
    // F277: PEERS directly under HEALTH (and its GIT block), at full width; its title opens the Peers tab.
    // Drawn beside dashboardPanels, not in it: DASHBOARD_TABS indexes and the wide pair stay as they are.
    const peersView0 = await readPeers($)
    const peersBlock = (room: number) => {
      const p = peersPanel(peersView0, room)
      return (
        <Box key="Peers" flexDirection="column" width={room}>
          <Box key="title" flexDirection="row" gap={2}>
            <Button key="panel:peers" plain onPress={() => switchTab('peers')}><Text backgroundColor={BUTTON_BG} bold underline color={BUTTON_FG}>PEERS</Text></Button>
            {p.note && <Text key="note" wrap="truncate-end" dimColor>{p.note}</Text>}
          </Box>
          {p.lines.map(l => <Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{s.text}</Text>)}</Text></Box>)}
        </Box>
      )
    }
    const panels = wide
      ? <Box key="dashboard:wide" flexDirection="column" gap={1}>
          {healthWide()}
          {peersBlock(cols)}
          <Box flexDirection="row" gap={4}>{panelSource.slice(1).map((p, i) => renderPanel(p, i + 1))}</Box>
        </Box>
      : <Box key="dashboard:narrow" flexDirection="column" gap={1}>{panelSource.flatMap((p, i) => i === 0 ? [renderPanel(p, 0), peersBlock(cols)] : [renderPanel(p, i)])}</Box>
    // F206: the words the owner types most, sent to the session as if typed
    const quick = (
      <Box key="quick" flexDirection="row" flexWrap="wrap" gap={1}>
        {quickWords(await read($, releaseA)).map(([word, hotkey]) => (
          <Button key={'quick:' + word} plain hotkey={hotkey} onPress={() => sendQuick($, quickText(word), word)}>{tint(Text, word)}</Button>
        ))}
        {/* F277: register.tsx answers dash:force by key; not a quick word - it sends no text */}
        <Button key="dash:force" plain hotkey="f" onPress={() => {}}>{tint(Text, 'Force resume')}</Button>
      </Box>
    )
    // F215: ticket insights under the panels. A press takes only the row's own key from this
    // drawing; every state value is written at press time (B44), the collapse before the switch (F202).
    // The handler returns its promise, as the tab buttons do, so the press settles after the switch.
    const testerView = await read($, testerViewA)
    const insights = dashboardInsights(board, at, testerView)
    const columns = insightCols(cols), colWidth = insightWidth(cols)
    const recentDays = await read($, recentA)
    const openInsight = async (key: string) => {
      const curMode = await read($, groupModeA)
      const keepPriority = key.startsWith('app:') && curMode !== 'state'
      await collapseTickets($).catch(() => {})
      await update($, filterOpenA, () => false)
      await update($, teamViewA, () => null)   // a Team view left open on Tickets would hide the list
      await update($, groupModeA, () => (keepPriority ? curMode : 'state'))
      await update($, filterA, () => insightFilter(key))
      await update($, openA, () => keepPriority ? [...INSIGHT_OPEN, ...Object.keys(PRIORITIES), 'unranked'] : INSIGHT_OPEN)
      await update($, tabA, () => 'tickets')
    }
    // F235: a count only of archived rows keeps its colour but is text (they are not on the Tickets tab)
    const insightRow = (r: InsightRow, text: string) => insightLinkable(r)
      ? <Button key={'insight:' + r.key} plain onPress={() => openInsight(r.key)}><Text color={r.color}>{text}</Text></Button>
      : r.count && !r.note ? <Box key={'insight:' + r.key}><Text color={r.color}>{text}</Text></Box>
      : <Box key={'insight:' + r.key}><Text dimColor={!(r.strong && r.count)} bold={!!(r.strong && r.count)}>{text}</Text></Box>   // the host keeps a Box's key, not a Text's; F227: a Sum or Total bold
    const bands = insights && insights.totals[3]!.count
      ? Array.from({ length: Math.ceil(insights.sections.length / columns) }, (_, i) => insights.sections.slice(i * columns, (i + 1) * columns))
      : []
    // F232: the board's numbers under their own panel heading, as Health, Workflows and Messages - a link to
    // the Tickets tab as theirs are (F195), kept over an unread or broken board too (as ops/draw.ts)
    const bar1 = ascii ? '|' : '│'
    const recentHint = <Button key="insight:recent" plain hotkey="d" onPress={() => openRecentList($)}>{tint(Text, 'recently closed')}</Button>
    // F223: the Owner priority grid under the bands, once there is an open ticket to place; F237: the Testers
    // grid below it. F234: the title with, dim beside it, the date its closed counts run from; `foot` under it
    const gridBlock = (g: InsightGrid, id: string, foot: RenderElement[]) => {
      const lay = insightGridLayout(g, cols), since = sinceNote(g)
      return (
        <Box key={'insight:' + id} flexDirection="column">
          <Box key={'insight:' + id + ':title'} flexDirection="row" flexWrap="wrap" gap={2}>
            <Text bold color={g.color}>{g.title}</Text>
            {since ? <Text dimColor>{since}</Text> : null}
          </Box>
          {!lay && <Box key={'insight:' + id + ':narrow'}><Text dimColor>needs a wider pane</Text></Box>}
          {lay && <Box key={'insight:' + id + ':head'}><Text dimColor>{' '.repeat(lay.lw) + lay.cols.map(c => ' ' + (c.pri === 'sep' ? bar1 : c.head).padStart(c.w)).join('')}</Text></Box>}
          {lay && [...g.lines, g.sums].map(l => (
            <Box key={'insight:' + id + ':' + l.owner.key} flexDirection="row">
              <Text color={l.owner.strong || l.owner.key === 'owner:' ? undefined : l.owner.color} dimColor={!l.owner.strong && (!l.owner.color || l.owner.key === 'owner:')} bold={l.owner.strong}>{insightGridLabel(l.owner.label, lay.lw, glyphs.cut)}</Text>
              {lay.cols.map(c => {
                const r = insightGridRow(g, l, c.pri)
                // F234: the '│' between Total and the closed counts
                if (!r) return <Box key={'sep:' + l.owner.key} flexDirection="row"><Text dimColor>{' ' + bar1}</Text></Box>
                return <Box key={r.key} flexDirection="row"><Text> </Text>{insightRow(r, insightGridCell(r.count, c.w, glyphs.sep))}</Box>
              })}
            </Box>
          ))}
          {foot}
        </Box>
      )
    }
    const fails = insights ? failNote(insights.testers) : ''
    const ticketsHeading = <Box key="insight:heading"><Button key="insight:tickets" plain onPress={() => switchTab('tickets')}><Text backgroundColor={BUTTON_BG} bold underline color={BUTTON_FG}>TICKETS</Text></Button></Box>
    const insightBlock = insights && (
      <Box key="insights" flexDirection="column" gap={1}>
        <Box key="insight:top" flexDirection="column">
          {ticketsHeading}
          <Box key="insight:totals" flexDirection="row" flexWrap="wrap" gap={2}>
            {insights.totals.map(r => insightRow(r, `${r.label} ${r.count}`))}
          </Box>
        </Box>
        {!insights.totals[3]!.count && <Box key="insight:empty"><Text dimColor>No tickets on the board</Text></Box>}
        {bands.map((band, i) => (
          <Box key={'insight:band:' + i} flexDirection="row" gap={2}>
            {band.map(sec => (
              <Box key={'insight:sec:' + sec.id} width={colWidth} flexDirection="column">
                <Text bold color={sec.color}>{sec.title}</Text>
                {sec.rows.map(r => insightRow(r, insightText(r, colWidth - 2, glyphs.cut)))}
                {sec.more > 0 && <Box key={'insight:more:' + sec.id}><Text dimColor>{`+${sec.more} more`}</Text></Box>}
                {!sec.rows.some(r => !r.note) && <Box key={'insight:none:' + sec.id}><Text dimColor>none</Text></Box>}
              </Box>
            ))}
          </Box>
        ))}
        {bands.length > 0 && insights.grid.lines.length > 0 && gridBlock(insights.grid, 'grid', [recentHint])}
        {/* F246: the view on its own line above the Testers title - 'View - <view>' and the t toggle */}
        {bands.length > 0 && <Box key="insight:testers:viewline" flexDirection="row" flexWrap="wrap" gap={2}>
          <Box key="insight:testers:viewname"><Text>{'View - ' + TESTER_VIEW[testerView]}</Text></Box>
          <Button key="insight:testers:view" plain hotkey="t" onPress={() => update($, testerViewA, v => nextTesterView(v))}>{tint(Text, 'toggle view')}</Button>
        </Box>}
        {bands.length > 0 && gridBlock(insights.testers, 'testers', [
          ...(fails ? [<Box key="insight:testers:fails"><Text dimColor>{fails}</Text></Box>] : []),
          <Box key="insight:testers:hint"><Text dimColor>{TESTER_HINT}</Text></Box>,
        ])}
      </Box>
    )
    // F234: the Recently closed list in place of the ticket numbers - newest first, a row opens its ticket
    // as the Tickets tab opens one (that ticket alone, closed shown, selected and expanded)
    const openRecent = async (id: string) => {
      await collapseTickets($).catch(() => {})
      await update($, filterOpenA, () => false)
      await update($, teamViewA, () => null)
      await update($, groupModeA, () => 'state')
      await update($, filterA, () => insightFilter('id:' + id))
      await update($, openA, () => INSIGHT_OPEN)
      await update($, selectedA, () => id)
      await update($, expandedA, () => id)
      await closeRecentList($)
      await update($, tabA, () => 'tickets')
    }
    const recent = recentDays === null ? [] : recentlyClosed(board, at, recentDays)
    const idW = Math.max(0, ...recent.map(t => t.id.length))
    // a broken or unread board keeps its own message below. B56: the list draws in place of the panels, windowed
    // to the pane's rows round the selection (as ops/draw.ts recentBody); its height unknown, the first RECENT_PANE_MAX
    const bodyRows = e.props.scroll?.bodyRows ?? null
    const sel = Math.max(0, Math.min(recent.length - 1, recentDays === null ? 0 : await read($, recentSelA)))
    const room = bodyRows === null ? RECENT_PANE_MAX : Math.max(3, bodyRows - RECENT_CHROME)
    const top = recent.length <= room ? 0 : Math.max(0, Math.min(sel - (room - 2), recent.length - room))
    const window = recent.slice(top, top + room)
    const below = recent.length - top - window.length
    const recentBlock = recentDays !== null && insights && (
      <Box key="recent" flexDirection="column">
        <Box key="recent:head" flexDirection="row" flexWrap="wrap" gap={2}>
          <Text bold color={HEADING}>Recently closed</Text>
          <Text dimColor>{recentNote(recentDays, recent.length)}</Text>
          <Button key="recent:back" plain hotkey="d" onPress={() => { void closeRecentList($) }}>{tint(Text, 'back')}</Button>
          <Button key="recent:window" plain hotkey="w" onPress={() => openRecentList($, RECENT_WINDOWS.find(x => x !== recentDays) ?? RECENT_WINDOWS[0])}>{tint(Text, `${recentDays === 7 ? 30 : 7} days`)}</Button>
        </Box>
        {!recent.length && <Box key="recent:none"><Text dimColor>{`Nothing closed with a Done date in the last ${recentDays} days`}</Text></Box>}
        {window.map((t, i) => {
          const owner = t.owner ?? ''
          const tag = t.archived ? '  archived' : ''   // F235: in TICKETS-archive.md - not on the Tickets tab, so text
          const titleRoom = Math.max(0, cols - 8 - idW - 2 - cells(tag) - (owner ? cells(owner) + 2 : 0) - 2)
          const title = cut(recentTitle(t), titleRoom)
          const day = <Text dimColor>{dayText(t.done!).padEnd(6) + '  '}</Text>
          const id = <Text bold inverse={top + i === sel}>{t.id.padEnd(idW)}</Text>
          const text = <Text>{'  ' + title + ' '.repeat(Math.max(0, titleRoom - cells(title)))}</Text>
          const who = owner ? <Text color={hueOf(owner)}>{'  ' + owner}</Text> : null
          return t.archived
            ? <Box key={'recent:' + t.id} flexDirection="row">{day}{id}{text}<Text dimColor>{tag}</Text>{who}</Box>
            : <Button key={'recent:' + t.id} plain onPress={() => openRecent(t.id)}>{day}{id}{text}{who}</Button>
        })}
        {below > 0 && <Box key="recent:more"><Text dimColor>{`${glyphs.more} ${below} more · ↓ to scroll · enter opens the ticket`}</Text></Box>}
      </Box>
    )
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {!recentBlock && quick}
        {!recentBlock && <Text> </Text>}
        {!recentBlock && panels}
        {!recentBlock && <Text> </Text>}
        {recentBlock || insightBlock || (
          // F224 review: no Tickets panel, so an unread or broken board says so here
          <Box key="insight:board" flexDirection="column">{ticketsHeading}<Text color={board?.error ? 'warning' : undefined} dimColor={!board?.error}>
            {board?.error ? 'Board unavailable: ' + board.error : 'Reading TICKETS.md'}</Text></Box>
        )}
      </Box>
    )
  }
  if (tab === 'priorities') {
    const form = (await renderSetup($, e)) ?? (await renderAutoPriority($, e)) ?? (await renderRuleForm($, e))
    if (form) return form
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await TeamsControls($, els, cols)}
        {await renderRules($, e, ascii, glyphs.dot)}
        <Button key="priority:auto-open" plain hotkey="a" onPress={() => { void openAutoPriority($) }}>{tint(Text, 'Auto-assign')}</Button>
      </Box>
    )
  }
  if (tab === 'help') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await HelpTab($, e, els, cols)}
      </Box>
    )
  }
  if (tab === 'log') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await LogTab($, els, cols, ascii, log)}
      </Box>
    )
  }
  if (tab === 'peers') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await PeersTab($, els, cols)}
      </Box>
    )
  }
  if (tab === 'orchestrator') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await OrchestratorTab($, els, cols)}
      </Box>
    )
  }
  if (tab === 'messages') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await MessagesTab($, els, cols, e.props.scroll?.bodyRows ?? null)}
      </Box>
    )
  }
  if (tab === 'health') {
    // F172: the USAGE block names the hosting CLI's own profile (env-named, else claude)
    let profile = 'claude'
    try {
      const dir = (await $.env.get('SKILLATOR_PROFILE_DIR')) || (await $.env.get('CLAUDE_CONFIG_DIR')) || (await $.env.get('CODEX_HOME')) || (await $.env.get('MUSE_CONFIG_DIR')) || (await $.env.get('AGY_CONFIG_DIR')) || null
      profile = hostingProfileName((await $.env.get('SKILLATOR_CLI')) || null, dir)
    } catch { /* the hosting CLI's name stands */ }
    return (
      <Box flexDirection="column">
        {bar}
        {/* F87: register.tsx takes this press (ui.press) - /ops resume force */}
        <Box key="keys" flexDirection="row" flexWrap="wrap" gap={2}>
          <Button key="key:health-refresh" plain hotkey="r" onPress={() => {}}>{tint(Text, 'refresh')}</Button>
          <Button key="key:resume" plain hotkey="u" onPress={() => {}}>{tint(Text, 'resume')}</Button>
          <Button key="key:resume-cli" plain hotkey="c" onPress={() => {}}>{tint(Text, 'resume CLI')}</Button>
          <Button key="key:force" plain hotkey="f" onPress={() => {}}>{tint(Text, 'force resume')}</Button>
          <Button key="key:health-profiles" plain hotkey="p" onPress={() => {}}>{tint(Text, 'profiles')}</Button>
        </Box>
        <Text> </Text>
        {await HealthTab($, els, { ...(await readHealth($, { models: true })), cols, profile: { name: profile }, versions: await readVersions($) })}
      </Box>
    )
  }
  // A Run form up draws without the tab bar, as the assign forms do: a tab press would
  // leave it up, and Esc on that tab (the pane still closeOnEscape) close the board.
  if (tab === 'run') {
    const formUp = await isRunFormUp($)
    return (
      <Box flexDirection="column">
        {!formUp && bar}
        {!formUp && <Text> </Text>}
        {await RunTab($, e, els, cols)}
      </Box>
    )
  }
  if (tab === 'explorer') {
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {ExplorerTab($, els, await readExplorer($), cols, await read($, teamA))}
      </Box>
    )
  }
  if (tab === 'runs') {
    const a = await readExplorerAction($)
    if (a) return <Box flexDirection="column">{await ActionConfirm($, els, a)}</Box>
    // F85: the engage confirm draws without the tab bar, as the Run tab's form does
    const { engage: g, startRun, board } = await readRuns($, cols)
    if (g) return <Box flexDirection="column">{EngageConfirm($, els, g)}</Box>
    if (startRun) return <Box flexDirection="column">{await StartRunForm($, els, startRun, board)}</Box>   // F115: as Engage - the sections below it have the same letters
    const d = await readDiagnose($)
    if (d) return <Box flexDirection="column">{await DiagnoseView($, els, d)}</Box>   // F99: the Diagnose view likewise
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {await RunsAndWorkflows($, els, cols, ascii)}
      </Box>
    )
  }
  // B5: an assign / decide / add person form up draws in place of the view it came
  // from (Tickets or Team); Esc or Cancel brings that view back.
  const form = (await renderStatus($, e)) ?? (await renderForm($, e)) ?? (await renderReconcile($, e)) ?? (await renderIntake($, e))
  if (form) return form
  if (tab === 'docs') {
    const board = await dashboardBoard($)
    const entries = documentationEntries(board)
    // F115: m is on the ticket under the focus, else on the first that can be completed
    const completable = entries.map(x => x.ticket).filter(t => !t.archived && canCompleteDocumentation(t)), docFocus = await read($, actionFocusA)
    const marked = completable.find(t => docFocus === 'doc:complete:' + t.id || docFocus?.startsWith('doc:open:' + t.id + ':')) ?? completable[0]
    return (
      <Box flexDirection="column">
        {bar}
        <Text> </Text>
        {(!board || board.error) && <Text dimColor>{board?.error ? 'Board unavailable: ' + board.error : 'Reading TICKETS.md'}</Text>}
        {!!board && !board.error && !entries.length && <Text dimColor>No documentation tickets.</Text>}
        {entries.map(({ ticket, artifacts }) => (
          <Box key={'doc:' + ticket.id} flexDirection="column">
            <Text bold wrap="wrap">{`[${ticket.box}] ${ticket.id} — ${documentationText(ticket.title)}`}</Text>
            {artifacts.map(artifact => (
              <Button key={'doc:open:' + ticket.id + ':' + artifact.path} plain onPress={async () => {
                const result = await runCall($, 'documentation-open', [artifact.path])
                if (result.code !== 0) await say($, result.err.trim() || 'Could not open the document.')
              }}>{tint(Text, '  Open ' + artifact.label)}</Button>
            ))}
            {completable.includes(ticket) &&
              <Button key={'doc:complete:' + ticket.id} plain hotkey={ticket === marked ? 'm' : undefined} onPress={() => openStatus($, ticket.id, els.canType)}>{tint(Text, 'Mark documentation complete')}</Button>}
          </Box>
        ))}
      </Box>
    )
  }
  const v = await readView($, cols, e.props.scroll?.bodyRows ?? null, unread, log.length)
  const tv = await read($, teamViewA)
  if (tv) {
    return (
      <Box flexDirection="column">
        {bar}
        {TeamTab($, els, tv, v.team, v.board, v.me, cols)}
      </Box>
    )
  }
  const m = buildModel(v)
  return (
    <Box flexDirection="column">
      {bar}
      {TicketsTab($, els, v, m)}
    </Box>
  )
}
