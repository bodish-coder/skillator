import type { Color } from 'claude-code'
import type { AgentRow, ArmView, Explorer, GitActivity, RunView, WorkflowRow } from '../../types'
import { HEADING } from './board'
import { ageText, classify, DISK, figure, isStale, MEM } from './facts'
import { FIVE_HOLD_PCT, sessionLines, usageColor, WEEKLY_STOP_PCT } from './healthlines'
import type { HealthView } from './healthlines'
import { cut } from './cells'
import { runStatus, statusColor } from './runlines'
import { workflowStatus } from './agents'
import { decideQuestionsPrompt, norm, up } from './calls'

type DashboardView = {
  health: HealthView
  runs: RunView[] | null
  unread: number
  workflow?: { agents: AgentRow[]; workflows: WorkflowRow[] }
  listener?: ArmView | null   // F229: what teams-uhura setup --status last said; null - not read yet
  cell?: number               // F233: the width Workflows is drawn in when beside Messages - the shared column keeps its pair inside
  room?: number               // F310: Health full width for sessionLines
}

export type DashboardPanel = {
  title: string
  color?: Color      // F227: the title's own hue (default suggestion)
  note?: string      // F220: drawn dim after the title
  summary: string
  details?: string[]
  warning?: boolean
  // F226: when set, the panel's body in order instead of summary + details - a line is plain, dim or amber
  // a pair keeps its two halves, so a row too narrow for the lined-up form draws them as `left · right` (fitLine)
  lines?: DashboardLine[]
}
// F227: a line is coloured parts; `text` is their plain form. A part with no colour of its own takes the line's
export type DashboardPart = { text: string; color?: Color; dim?: boolean; bold?: boolean }
export type DashboardLine = { text: string; parts?: DashboardPart[]; pair?: [DashboardPart[], DashboardPart[]]; dim?: boolean; warning?: boolean }
const plain = (ps: DashboardPart[]) => ps.map(p => p.text).join('')
export const line = (parts: DashboardPart[], extra: Omit<DashboardLine, 'text' | 'parts'> = {}): DashboardLine => ({ text: plain(parts), parts, ...extra })

// F226: two columns, the right one lined up five cells past the longest left that has a right;
// owner 2026-12-03: one column for every panel's pairs (Disk over Planned), so pass them all to pairCol
type Row = [DashboardPart[], DashboardPart[]]
const pairCol = (rows: Row[]): number => Math.max(0, ...rows.filter(r => r[1].length).map(r => plain(r[0]).length)) + 5
// a left cell wider than the column keeps two spaces before its right one
const pairs = (rows: Row[], w = pairCol(rows)): DashboardLine[] =>
  rows.map(([l, r]) => (r.length ? { text: plain(l).padEnd(Math.max(w, plain(l).length + 2)) + plain(r), pair: [l, r] } : line(l)))
// F226 review: the lined-up form when it fits the room, else the pair joined by ' · ' (cut by the caller)
export function fitParts(l: DashboardLine, room: number): DashboardPart[] {
  const base = l.pair
    ? [...l.pair[0], l.text.length > room ? { text: ' · ', dim: true } : { text: ' '.repeat(l.text.length - plain(l.pair[0]).length - plain(l.pair[1]).length) }, ...l.pair[1]]
    : l.parts ?? [{ text: l.text }]
  return base.map(p => (p.color || p.dim ? p : { ...p, ...(l.warning ? { color: 'warning' as Color } : {}), ...(l.dim ? { dim: true } : {}) }))
}
export const fitLine = (l: DashboardLine, room: number): string => plain(fitParts(l, room))

// F227: a figure in its level's colour; a usage figure by the Health tab's own thresholds (usageColor:
// amber near the relay's hold or stop, red at it), green below them
const LEVEL: Record<string, Color> = { green: 'success', amber: 'warning', red: 'error' }

// owner 2026-12-03: Health on its own row, then Workflows | Messages side by side from this width (as Status | Priority);
// a half (34+) holds the listener line ('● listener up :3978 · tunnel down', 33)
export const DASHBOARD_WIDE = 72
export function gitSummary(a: GitActivity, x: Explorer) {
  const fetchAge = a.lastFetchAt === null ? 'Last fetch unknown' : `Last fetch ${new Date(a.lastFetchAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
  const up = x.upstream
  return {
    identity: a.root ? `${a.root.replace(/\\/g, '/').split('/').pop()} · ${a.branch === 'HEAD' ? 'Detached HEAD' : a.branch ?? 'Checking checkout…'}${a.head === '' ? ' (unborn)' : ''}` : 'Checking checkout…',
    local: `↑ ${up && up !== 'none' ? up.ahead : 'Not checked'} local`,
    incoming: `↓ ${up === 'none' ? 'No upstream' : up ? up.behind : 'Not checked'} incoming`,
    fetchAge,
    dirty: x.worktree ? `${x.worktree.length} dirty files` : 'Dirty files not checked',
    notice: a.headNotice === 'new-local' ? 'New local commits' : a.headNotice === 'branch-changed' ? 'Branch changed' : a.headNotice === 'head-changed' ? 'HEAD changed' : null,
    error: a.fetchError ? /^(Fetch succeeded;|Auto-fetch setting)/.test(a.fetchError) ? a.fetchError : `Fetch failed: ${a.fetchError}`
      : a.readError ? `Git not checked: ${a.readError}` : null,
    stale: !!a.fetchError && !/^(Fetch succeeded;|Auto-fetch setting)/.test(a.fetchError) && !!up && up !== 'none',
  }
}
// F206: the words the owner types most, with their Dashboard hotkeys (free on that tab in pane and TUI)
export const QUICK_WORDS = [['next', 'n'], ['continue', 'c'], ['resume', 'u'], ['status', 's'], ['ask', 'a']] as const
// F313, F329: each word is sent as it stands, but `ask` sends the Tickets tab's `ask` text
export const quickText = (word: string) => word === 'ask' ? decideQuestionsPrompt() : word
// F206: `push` joins them when a release is ready - HEAD is ahead of its upstream and is a release
// commit (`release: ..`, as the release flow writes it). One read-only git call: it prints HEAD's subject
// only when HEAD is not yet on the upstream; no upstream (exit 128) or a failed read is not ready.
export const PUSH_WORD = ['push', 'p'] as const
export const RELEASE_ARGS = ['log', '-1', '--format=%s', '@{upstream}..HEAD']
export const releaseReady = (code: number | null, out: string): boolean => code === 0 && /^release\b/i.test(out.trim())
export const quickWords = (ready: boolean): ReadonlyArray<readonly [string, string]> =>
  (ready ? [...QUICK_WORDS, PUSH_WORD] : QUICK_WORDS)

// F220: `skillator <v> · ops-board <v>` from the manifests beside the ops-board plugin at `root`:
// skillator at root/../../.claude-plugin (repo checkout), else the highest root/../../skillator/<v>/ that has a manifest
// (plugin cache). Missing or unreadable: `?`. Read once per load - they change only on reload.
export async function pluginVersions(root: string, read: (path: string) => Promise<string>, list: (dir: string) => Promise<string[]>): Promise<string> {
  const version = async (dir: string) => {
    try { return String(JSON.parse(await read(dir + '/.claude-plugin/plugin.json')).version ?? '?') } catch { return '?' }
  }
  const base = up(root, 2)
  let skillator = await version(base)
  if (skillator === '?') {
    const num = (v: string) => v.split('.').map(Number) as [number, number, number]
    const older = (a: string, b: string) => { const x = num(a), y = num(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] }
    const dirs = await list(base + '/skillator').then(names => names.filter(n => /^\d+\.\d+\.\d+$/.test(n)), () => [])
    for (const d of dirs.sort(older).reverse()) {   // an empty version dir in the cache falls to the next
      skillator = await version(base + '/skillator/' + d)
      if (skillator !== '?') break
    }
  }
  return `skillator ${skillator} · ops-board ${await version(norm(root))}`
}

export function dashboardPanels({ health, runs, unread, workflow, listener, cell, room }: DashboardView): DashboardPanel[] {
  // F224: no Tickets panel - its counts are the ticket insights' Status rows (insights.ts), drawn under these
  const { machine, usage, now, relay } = health
  const usageText = (w: NonNullable<HealthView['usage']>['five']) =>
    w ? `${w.pct}%${isStale(w, now) ? ' stale' : w.source === 'watch-cortana' ? ` cached (${ageText(w, now)})` : ''}` : 'unavailable'
  // F227: the figure coloured by its level; stale or unavailable is dim
  const usageParts = (label: string, w: NonNullable<HealthView['usage']>['five'], limit: number): DashboardPart[] =>
    [{ text: label + ' ' }, w && !isStale(w, now) ? { text: usageText(w), color: usageColor(w.pct, limit) ?? 'success' } : { text: usageText(w), dim: true }]
  const mem = figure(machine?.memFree ?? null, MEM)
  const disk = figure(machine?.diskFree ?? null, DISK)
  const hold = machine?.hold ? 'Watchdog hold' : usage?.decision?.startsWith('HOLD ') ? 'Relay hold' : null
  const watchdog = machine?.watchdogOff ? 'Watchdog off' : machine?.mute ? 'Watchdog muted' : null
  // F226: the title alone, then pairs - RAM | Disk, 5h | 7d - a hold or watchdog word first, amber
  const machineAmber = !!machine && classify(machine).level !== 'green'
  // F87: while muted, memory red reads amber (classify) - the figure says the same
  const fig = (label: string, f: { level: string | null; text: string }, muted = false): DashboardPart[] =>
    [{ text: label + ' ' }, { text: f.text, ...(f.level ? { color: LEVEL[muted && f.level === 'red' ? 'amber' : f.level] } : { dim: true }) }, { text: ' free' }]
  const statuses = runs?.map(runStatus) ?? []
  const running = statuses.filter(s => s === 'running').length
  const planned = statuses.filter(s => s === 'pending').length
  const active = runs?.find(r => runStatus(r) !== 'completed')
  const workflowCount = workflow?.workflows.filter(w => workflowStatus(workflow.agents, w) === 'running').length
  const completed = statuses.filter(s => s === 'completed').length
  const details = [
    ...(active ? [`${active.id} ${active.done}/${active.total} stages`] : relay ? [relay] : []),
    ...(workflowCount !== undefined && workflow?.workflows.length ? [`${workflowCount} live session workflows`] : []),
  ]
  // F232: laid out as Health is - label then figure, in lined-up pairs: Running | Planned, then Completed;
  // each count in the colour the Runs tab gives a run of that status (statusColor), a zero dim; the
  // active run and any live workflows on their own dim lines under them, never cut by a narrow pair
  const count = (word: string, n: number, color: Color): DashboardPart[] => [{ text: word + ' ' }, { text: String(n), ...(n ? { color } : { dim: true }) }]
  const runRows: Row[] = [
    [count('Running', running, statusColor('running')), count('Planned', planned, statusColor('pending'))],
    [count('Completed', completed, statusColor('completed')), []],
  ]
  // owner 2026-12-03: the plugin versions and the per-model 7-day rows live on the Health tab, not here
  const rows: Row[] = [
    machine ? [fig('RAM', mem, !!machine.mute), fig('Disk', disk)] : [[{ text: 'Machine facts unavailable', dim: true }], []],
    [usageParts('5h', usage?.five ?? null, FIVE_HOLD_PCT), usageParts('7d', usage?.seven ?? null, WEEKLY_STOP_PCT)],
  ]
  // Health and Workflows share one right column (Disk over Planned) - capped so the Workflows pair fits its cell
  const runRight = Math.max(...runRows.map(r => plain(r[1]).length))
  const shared = pairCol([...rows, ...(runs ? runRows : [])])
  const col = cell ? Math.max(pairCol(runRows), Math.min(shared, cell - runRight)) : shared
  const [mach, use] = pairs(rows, col)
  // summary: the one line a cramped board keeps (draw.ts overviewBody) - the hold or watchdog word, else RAM | Disk
  const sessionRoom = room ?? health.cols ?? 1e9
  const healthPanel: DashboardPanel = {
    title: 'Health',
    color: HEADING,   // F232: one heading colour; the hold or reason line under it carries the amber
    summary: hold ?? watchdog ?? (mach!.pair ? mach!.pair.map(plain).join(' · ') : mach!.text),
    warning: !!hold || machineAmber,
    lines: [
      ...sessionLines(health.sessionId, health.session, sessionRoom, cut).map(text => line([{ text }])),
      ...(hold || watchdog ? [{ text: (hold ?? watchdog)!, warning: !!hold || machineAmber }] : []),
      mach!,
      // F227 review: amber for a reason no figure shows (a stale lock, a hold still set) - its words, amber
      ...(machineAmber && !hold && !watchdog && mem.level !== 'amber' && mem.level !== 'red' && disk.level !== 'amber' && disk.level !== 'red'
        ? [line([{ text: classify(machine!).reasons.join(' · ') }], { warning: true })] : []),
      use!,
    ],
  }

  const runPanel: DashboardPanel = {
    title: 'Workflows',
    color: HEADING,
    summary: runs ? `Running ${running} · Planned ${planned} · Completed ${completed}` : 'Relay runs unavailable',   // F232: as the pairs read
    details,
    lines: [
      ...(runs ? pairs(runRows, col) : [line([{ text: 'Relay runs unavailable' }])]),
      ...details.map(d => line([{ text: d }], { dim: true })),
    ],
  }

  return [healthPanel, runPanel, {
    title: 'Messages',
    color: HEADING,
    // F229 review: a tunnel hosted without its listener stays in view on a cramped board too
    summary: `${unread} unread${listener?.hosted && !listener.listener ? ' · listener down' : ''}`,
    warning: !!listener?.hosted && !listener.listener,
    lines: [line([{ text: `${unread} unread`, ...(unread ? { color: 'claude' as Color } : { dim: true }) }]), listenerLine(listener ?? null)],
  }]
}

// F229: the Teams listener under the unread count - up green with the tunnel beside it; down dim, amber when
// the tunnel is hosted without it (messages reach the tunnel and go nowhere); not read yet, dim
export function listenerLine(v: ArmView | null): DashboardLine {
  if (!v) return line([{ text: 'listener not checked', dim: true }])
  const tunnel: DashboardPart = v.hosted ? { text: ' · tunnel hosted', dim: true } : { text: ' · tunnel down', color: 'warning' }
  return v.listener
    ? line([{ text: `● listener up :${v.port}`, color: 'success' }, tunnel])
    : line([{ text: '○ listener down', ...(v.hosted ? { color: 'warning' as Color } : { dim: true }) }, ...(v.hosted ? [tunnel] : [])])
}
