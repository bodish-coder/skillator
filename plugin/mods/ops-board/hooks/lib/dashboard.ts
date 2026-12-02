import type { AgentRow, RunView, WorkflowRow } from '../../types'
import { ageText, classify, DISK, figure, isStale, MEM } from './facts'
import type { HealthView } from './healthlines'
import { runStatus } from './runlines'
import { workflowStatus } from './agents'
import { norm, up } from './calls'

type DashboardView = {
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
  // F226: when set, the panel's body in order instead of summary + details - a line is plain, dim or amber
  // a pair keeps its two halves, so a row too narrow for the lined-up form draws them as `left · right` (fitLine)
  lines?: DashboardLine[]
}
export type DashboardLine = { text: string; pair?: [string, string]; dim?: boolean; warning?: boolean }

// F226: two columns, the right one lined up five cells past the longest left that has a right
const pairs = (rows: [string, string][]): DashboardLine[] => {
  const w = Math.max(0, ...rows.filter(r => r[1]).map(r => r[0].length)) + 5
  return rows.map(([l, r]) => (r ? { text: l.padEnd(w) + r, pair: [l, r] } : { text: l }))
}
// F226 review: the lined-up form when it fits the room, else the pair joined by ' · ' (cut by the caller)
export const fitLine = (l: DashboardLine, room: number): string =>
  l.pair && l.text.length > room ? l.pair.join(' · ') : l.text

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

export function dashboardPanels({ health, runs, unread, workflow, versions }: DashboardView): DashboardPanel[] {
  // F224: no Tickets panel - its counts are the ticket insights' Status rows (insights.ts), drawn under these
  const { machine, usage, now, relay } = health
  const usageText = (w: NonNullable<HealthView['usage']>['five']) =>
    w ? `${w.pct}%${isStale(w, now) ? ' stale' : w.source === 'watch-cortana' ? ` cached (${ageText(w, now)})` : ''}` : 'unavailable'
  const mem = figure(machine?.memFree ?? null, MEM)
  const disk = figure(machine?.diskFree ?? null, DISK)
  const hold = machine?.hold ? 'Watchdog hold' : usage?.decision?.startsWith('HOLD ') ? 'Relay hold' : null
  const watchdog = machine?.watchdogOff ? 'Watchdog off' : machine?.mute ? 'Watchdog muted' : null
  // F226: the title alone, then pairs - versions, RAM | Disk, 5h | 7d - a hold or watchdog word first, amber
  const machineAmber = !!machine && classify(machine).level !== 'green'
  const rows: [string, string][] = [
    ...(versions ? [[versions.split(' · ')[0] ?? versions, versions.split(' · ').slice(1).join(' · ')] as [string, string]] : []),
    machine ? [`RAM ${mem.text} free`, `Disk ${disk.text} free`] : ['Machine facts unavailable', ''],
    [`5h ${usageText(usage?.five ?? null)}`, `7d ${usageText(usage?.seven ?? null)}`],
  ]
  const [ver, mach, use] = versions ? pairs(rows) : [null, ...pairs(rows)]
  // summary: the one line a cramped board keeps (draw.ts overviewBody) - the hold or watchdog word, else RAM | Disk
  const healthPanel: DashboardPanel = {
    title: 'Health',
    summary: hold ?? watchdog ?? (mach!.pair ? mach!.pair.join(' · ') : mach!.text),
    warning: !!hold || machineAmber,
    lines: [
      ...(hold || watchdog ? [{ text: (hold ?? watchdog)!, warning: !!hold || machineAmber }] : []),
      ...(ver ? [{ ...ver, dim: true }] : []),
      { ...mach!, warning: machineAmber },
      { ...use!, dim: true },
    ],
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

  return [healthPanel, runPanel, {
    title: 'Messages',
    summary: `${unread} unread`,
  }]
}
