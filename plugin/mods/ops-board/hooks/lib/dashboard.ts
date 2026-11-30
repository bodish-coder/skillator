import type { AgentRow, Board, RunView, WorkflowRow } from '../../types'
import { isOpen } from './board'
import { ageText, classify, DISK, figure, isStale, MEM } from './facts'
import type { HealthView } from './healthlines'
import { runStatus } from './runlines'
import { workflowStatus } from './agents'
import { norm, up } from './calls'

type DashboardView = {
  board: Board | null
  health: HealthView
  runs: RunView[] | null
  unread: number
  workflow?: { agents: AgentRow[]; workflows: WorkflowRow[] }
  versions?: string | null
}

export type DashboardPanel = {
  title: string
  note?: string      // F220: drawn dim after the title
  summary: string
  details?: string[]
  warning?: boolean
}

export const DASHBOARD_WIDE = 84
// F206: the words the owner types most, with their Dashboard hotkeys (free on that tab in pane and TUI)
export const QUICK_WORDS = [['next', 'n'], ['continue', 'c'], ['resume', 'u'], ['go', 'g'], ['status', 's']] as const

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

export function dashboardPanels({ board, health, runs, unread, workflow, versions }: DashboardView): DashboardPanel[] {
  const tickets = board && !board.error ? board.tickets : []
  const count = (box: Board['tickets'][number]['box']) => tickets.filter(t => t.box === box).length
  const blocked = count('!'), decide = count('?')
  const ticketPanel: DashboardPanel = {
    title: 'Tickets',
    summary: board?.error ? 'Board unavailable' : !board ? 'Reading TICKETS.md' :
      `${tickets.filter(isOpen).length} open / ${blocked} blocked / ${decide} to decide`,
    details: board?.error ? [board.error] : board ? [
      `${count(' ')} pending / ${count('~')} in progress`,
      `${count('c') ? `${count('c')} coded / ` : ''}${count('%')} testing / ${count('^') ? `${count('^')} live / ` : ''}${count('>')} deferred`,
    ] : undefined,
    warning: !!(board?.error || blocked || decide),
  }

  const { machine, usage, now, relay } = health
  const usageText = (w: NonNullable<HealthView['usage']>['five']) =>
    w ? `${w.pct}%${isStale(w, now) ? ' stale' : w.source === 'watch-cortana' ? ` cached (${ageText(w, now)})` : ''}` : 'unavailable'
  const mem = figure(machine?.memFree ?? null, MEM)
  const disk = figure(machine?.diskFree ?? null, DISK)
  const machineText = machine
    ? `RAM ${mem.text} free / Disk ${disk.text} free`
    : 'Machine facts unavailable'
  const hold = machine?.hold ? 'Watchdog hold' : usage?.decision?.startsWith('HOLD ') ? 'Relay hold' : null
  const watchdog = machine?.watchdogOff ? 'Watchdog off' : machine?.mute ? 'Watchdog muted' : null
  const healthPanel: DashboardPanel = {
    title: 'Health',
    ...(versions ? { note: versions } : {}),
    summary: hold ?? watchdog ?? machineText,
    details: [
      ...(hold || watchdog ? [machineText] : []),
      `5h ${usageText(usage?.five ?? null)} / 7d ${usageText(usage?.seven ?? null)}`,
    ],
    warning: !!hold || !!machine && classify(machine).level !== 'green',
  }

  const statuses = runs?.map(runStatus) ?? []
  const running = statuses.filter(s => s === 'running').length
  const planned = statuses.filter(s => s === 'pending').length
  const active = runs?.find(r => runStatus(r) !== 'completed')
  const workflowCount = workflow?.workflows.filter(w => workflowStatus(workflow.agents, w) === 'running').length
  const runPanel: DashboardPanel = {
    title: 'Workflows',
    summary: runs ? `${running} running / ${planned} planned / ${statuses.filter(s => s === 'completed').length} completed` : 'Relay runs unavailable',
    details: [
      ...(active ? [`${active.id} ${active.done}/${active.total} stages`] : relay ? [relay] : []),
      ...(workflowCount !== undefined && workflow?.workflows.length ? [`${workflowCount} live session workflows`] : []),
    ],
  }

  return [ticketPanel, healthPanel, runPanel, {
    title: 'Messages',
    summary: `${unread} unread`,
  }]
}
