import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, ProcessRunResult, RenderElement, SelectProps, TextProps } from 'claude-code'
import type { Board, Diagnose, Engage, RunView, Stage, StartRunDraft } from '../types'
import type { AgentsView } from './agentstab'
import { gitBin, runCall } from './lib/host'
import { parseBoard } from './lib/board'
import { norm } from './lib/calls'
import { isSettled, needsRead, keptText, noStagesText, parseRuns, resolveRunLifecycles, runAt, scriptPathOf, textsOf } from './lib/runs'
import type { RunText } from './lib/runs'
import { continuePrompt, eligibleRunTickets, engageOf, isFinished, orderRuns, parseFollowupOut, runCollapseHead, stageDetailLines, stageSummaryParts, stageTickets as ticketsOf, startRunCmd } from './lib/runlines'
import type { RunLine } from './lib/runlines'
import { treeLines } from './lib/agents'
import { diagnose } from './lib/diagnose'
import type { ShaState } from './lib/diagnose'
export { continuePrompt, eligibleRunTickets, parseFollowupOut, runLines, stageModelLabel, startRunCmd, waves } from './lib/runlines'
import { once, say } from './logtab'
import { tint } from './paint'

// F50, design §8: the Runs tab (mock m-plan). relay-morpheus list, then resume (F85: the
// run file whole) for each run not all done; a planned run shows its stage table, what runs
// in parallel and its parked decisions. F85: a run's mode, its script's phases (the
// .workflow.js beside the run file, read as data, never run) and, under it, the Workflow
// runs and agents serving its stages. Engage asks first, in this pane (B5), then submits
// /skillator:gauntlet-run (a script) or queues the run and submits its continue prompt.
// Ticket state is a coloured dot from the board, never a bracket code.

const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const runsA = atom({ plugin: 'ops-board', key: 'runs' } as const, null as RunView[] | null)
const relayA = atom({ plugin: 'ops-board', key: 'relay' } as const, null)
const boardA = atom({ plugin: 'ops-board', key: 'board' } as const, null)
const engageA = atom({ plugin: 'ops-board', key: 'engage' } as const, null)
const diagnoseA = atom({ plugin: 'ops-board', key: 'diagnose' } as const, null)   // F99
export const startRunA = atom({ plugin: 'ops-board', key: 'startRun' } as const, null as StartRunDraft | null) // A196
const tabA = atom({ plugin: 'ops-board', key: 'tab' } as const, 'tickets')
const runsOpenA = atom({ plugin: 'ops-board', key: 'runsOpen' } as const, ['runs', 'workflows', 'commits'] as ('runs' | 'workflows' | 'norun' | 'agents' | 'commits')[])
const openRunIdsA = atom({ plugin: 'ops-board', key: 'openRunIds' } as const, [] as string[])
const stageDetailA = atom({ plugin: 'ops-board', key: 'stageDetail' } as const, null as { id: string; n: number } | null)
const pickedRunA = atom({ plugin: 'ops-board', key: 'pickedRun' } as const, null as string | null)
const runsPickerOpenA = atom({ plugin: 'ops-board', key: 'runsPickerOpen' } as const, false)
const runsPickerPageA = atom({ plugin: 'ops-board', key: 'runsPickerPage' } as const, 0)   // A278

const PANE = 'ops-board'          // pane.tsx's PANE_ID (it imports this file)
const PANE_NAME = 'ops board'     // pane.tsx's PANE_TITLE

export const RUNS_POLL_MS = 30_000
const CHAIN_STATUS_AT_ONCE = 2
let polling = false
// F275: the run the owner last chose (Enter / click on its row or a stage) - what the key row acts
// on while focus sits on the key row itself. Set only by that choice, never by focus passing a row,
// so Tab from run A over run B to "engage" still engages A. Module state, as `polling`.
let aimed: string | null = null
const RUN_KEYS = ['key:start-run', 'key:engage', 'key:diagnose', 'key:push-pending', 'key:read-run']

// F273: the run files read, the reads under way, those that failed, and the list they belong to.
// Module state, as `polling`: lost with the module, and then a poll reads the opened runs again.
const texts = new Map<string, RunText>()
const reading = new Set<string>(), unread = new Set<string>()
let runList = ''
const viewRuns = (list: string) => parseRuns(list, ...textsOf(texts, list)).map(r => !r.read && unread.has(r.id) ? { ...r, read: 'failed' as const } : r)

async function readRun($: EngineInterface, run: RunView, root: string): Promise<void> {
  if (reading.has(run.id)) return
  reading.add(run.id)
  try {
    const c = await runCall($, 'relay-resume', [run.id])
    if (c.code !== 0) { if (!isSettled(run)) texts.delete(run.id); unread.add(run.id); return }   // F273: a finished run keeps the stages it showed
    let js: string | undefined
    const path = scriptPathOf(c.out, root)
    if (path) { try { js = await $.fs.read(path) } catch { /* no script: an agents run */ } }
    texts.set(run.id, { at: runAt(run), text: c.out, js })
    unread.delete(run.id)
  } finally { reading.delete(run.id) }
}

// The runs of the last list, each with the lifecycle it had.
async function showRuns($: EngineInterface): Promise<void> {
  await update($, runsA, rs => viewRuns(runList).map(r => {
    const lifecycle = rs?.find(x => x.id === r.id)?.lifecycle
    return lifecycle ? { ...r, lifecycle } : r
  }))
}

// F273: the polls leave finished runs unread; opening one reads it, each time, without waiting for a poll. An open run's file is the poll's.
export async function readOpenedRun($: EngineInterface, id: string): Promise<void> {
  const run = (await read($, runsA))?.find(r => r.id === id)
  if (!run || !(isSettled(run) || run.read === 'failed') || reading.has(id)) return
  if (!runList) return pollRuns($)   // the module came back after the runs were listed
  unread.delete(id)
  await showRuns($)
  await readRun($, run, (await $.session.repo())?.root ?? '')
  await showRuns($)
  if (unread.has(id) && (await read($, runsA))?.some(r => r.id === id && r.read === 'ok')) say($, keptText(id))
}

// One read of relay: the list, then the files and scripts of open, metered and opened runs. A failed list keeps what was shown.
export async function pollRuns($: EngineInterface): Promise<void> {
  if (polling) return
  polling = true
  try {
    const r = await runCall($, 'relay-list', [])
    if (r.code !== 0) return
    const root = (await $.session.repo())?.root ?? ''
    const openIds = await read($, openRunIdsA)
    const open = needsRead(parseRuns(r.out, {}), texts, openIds)
    // The open runs' resume calls overlap, at most CHAIN_STATUS_AT_ONCE at a time.
    let next = 0
    const worker = async () => {
      while (next < open.length) await readRun($, open[next++]!, root)
    }
    await Promise.all(Array.from({ length: Math.min(CHAIN_STATUS_AT_ONCE, open.length) }, worker))
    let runs = viewRuns(r.out)
    runList = r.out
    if (runs.some(isFinished)) {
      await showRuns($)   // B62: the runs do not wait for git
      const g = await gitAsker($)
      // F273: the run files as they are now, not the texts kept since they were opened
      const lifecycles = await resolveRunLifecycles(parseRuns(r.out, {}), {
        repoRoot: norm(root),
        git: async args => {
          const res = await g.ask(args)
          return res ? { code: res.isStdoutTruncated ? 1 : res.exitCode, out: res.stdout } : null   // a cut list would call a commit merged
        },
        listDir: async dir => (await $.fs.list(dir)).map(e => e.name),
        readFile: path => $.fs.read(path),
      })
      runs = viewRuns(r.out)   // F273: with a run read while git was asked
      for (const run of runs) {
        const lc = lifecycles[run.id]
        if (lc) run.lifecycle = lc
      }
    }
    await update($, runsA, () => runs)
    const first = runs.find(x => x.done < x.total)
    const text = first ? `${first.id} ${first.done}/${first.total}` : null
    if (text !== await read($, relayA)) await update($, relayA, () => text)
    // F273: a finished run opened after this poll chose its reads
    const nowOpen = await read($, openRunIdsA)
    for (const x of runs) if (isSettled(x) && !x.read && nowOpen.includes(x.id)) await readOpenedRun($, x.id)
  } finally {
    polling = false
  }
}

// F85: the confirm is up while the Workflows tab is the one shown (as the Run tab's form); F99: the Diagnose view likewise; A196: StartRunForm too
export async function isEngageUp($: EngineInterface): Promise<boolean> {
  return (await read($, tabA)) === 'runs' && ((await read($, engageA)) !== null || (await read($, diagnoseA)) !== null || (await read($, startRunA)) !== null)
}
// Another tab: the open run list goes with this one.
export async function closeRunPicker($: EngineInterface) {
  if (await read($, runsPickerOpenA)) await update($, runsPickerOpenA, () => false)
}
// /ops to another tab and an unload: the confirm just goes.
export async function dropEngage($: EngineInterface) {
  if ((await read($, engageA)) !== null) await update($, engageA, () => null)
  if ((await read($, diagnoseA)) !== null) await update($, diagnoseA, () => null)   // F99
  if ((await read($, startRunA)) !== null) await update($, startRunA, () => null)   // A196
  await closeRunPicker($)
}
// Cancel, Esc and done: the tab back, Esc the pane's own again.
export async function closeEngage($: EngineInterface) {
  const up = (await read($, engageA)) !== null || (await read($, diagnoseA)) !== null || (await read($, startRunA)) !== null   // F99, A196
  if (!up) return
  await update($, engageA, () => null)
  await update($, diagnoseA, () => null)
  await update($, startRunA, () => null)
  await update($, runsPickerOpenA, () => false)
  await $.ui.open({ id: PANE, title: PANE_NAME })
}

// Engage: refused at once (a toast naming the driver) while another driver is live, else
// the confirm, Esc its Cancel.
export async function openEngage($: EngineInterface, id: string): Promise<void> {
  const run = (await read($, runsA))?.find(r => r.id === id)
  if (!run) return
  const e = engageOf(run, await $.clock.now())
  if ('refused' in e) { say($, e.refused); return }
  await update($, runsPickerOpenA, () => false)
  await update($, engageA, () => ({ id, ...e }))
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  void $.ui.focus({ requestId: PANE, key: 'engage:go' }).catch(() => {})
}

// Engage confirmed: checked again (a driver may have come since), then submitted - a run
// with no script after relay-morpheus queue-run add, said with what relay said and what ran.
export async function engageGo($: EngineInterface): Promise<void> {
  const g = await read($, engageA)
  await closeEngage($)
  if (!g) return
  const run = (await read($, runsA))?.find(r => r.id === g.id)
  const e = run ? engageOf(run, await $.clock.now()) : { refused: `■ ${g.id} is no longer an open run` }
  if ('refused' in e) { say($, e.refused); return }
  if (!e.queue) {
    // a slash command is run as one, never submitted as a prompt (the host refuses that)
    const [command, ...args] = e.text.slice(1).split(' ')
    void $.command.run({ command: command!, args: args.join(' ') })
      .then(() => { say($, `✓ ${g.id} engaged: ${e.text}`) }, err => { say($, `■ ${g.id} not engaged: ${e.text} - ${err instanceof Error ? err.message : String(err)}`) })
    return
  }
  const r = await runCall($, 'relay-queue-add', [g.id])
  const ran = r.argv.length ? `\nran: ${r.argv.join(' ')}` : ''
  const said = r.out.trim() || r.err.trim()
  if (r.code !== 0) {
    say($, `■ ${g.id} not queued: ${r.err.trim() || r.out.trim() || `exit ${r.code}`}${ran}`)
    return
  }
  say($, `✓ ${g.id} queued${said ? ` - ${said}` : ''}. Its continue prompt runs as the next turn.${ran}`)
  const unsent = (why: string) => say($, `■ ${g.id} stays queued, its continue prompt was not sent: ${why}`)   // A282
  void $.prompt.submit({ text: continuePrompt(g.id) }).then(r => { if (r.drop !== undefined) unsent(r.drop) }, err => { unsent(String(err)) })
  void pollRuns($).catch(() => {})
}

const IS_SHA = /^[0-9a-f]{4,40}$/i
type Ask = (args: string[]) => Promise<ProcessRunResult | null>

// F99: git asked read-only in the repo root; null once it cannot be asked, why() saying why.
async function gitAsker($: EngineInterface): Promise<{ ask: Ask; why: () => string }> {
  const repo = await $.session.repo()
  const git = repo ? await gitBin($) : null
  let gitWhy = ''
  const ask: Ask = async args => {
    if (!gitWhy && !repo) gitWhy = 'not in a git repo'
    if (!gitWhy && !git) gitWhy = 'no git found on PATH'
    if (gitWhy) return null
    try { return await $.process.run([git!, ...args], { cwd: repo!.root, timeoutMs: 10000 }) } catch (e) {
      gitWhy = `git ${args[0]}: ${e instanceof Error ? e.message : String(e)}`
      return null
    }
  }
  return { ask, why: () => gitWhy }
}

// F99: the run read fresh (list and resume, read-only), every landed sha asked of git (on HEAD /
// elsewhere / unknown), the board and the driver stamp; diagnose() judges.
async function readDiagnosis($: EngineInterface, id: string, fresh = false) {
  const l = await runCall($, 'relay-list', [])
  const c = l.code === 0 ? await runCall($, 'relay-resume', [id]) : l
  const run = c.code === 0 ? parseRuns(l.out, { [id]: c.out }).find(r => r.id === id) : undefined
  if (!run) return { refused: c.code === 0 ? 'not in relay-morpheus list' : c.err.trim() || c.out.trim() || `exit ${c.code}` }
  // fresh (Close's re-check): TICKETS.md read now, never the board as last polled
  let board = await read($, boardA)
  if (fresh) {
    const root = (await $.session.repo())?.root
    if (!root) return { refused: 'not in a git repo - no TICKETS.md to check' }
    const path = norm(root) + '/TICKETS.md'
    try { board = parseBoard(await $.fs.read(path), path, 0, 0) } catch (e) { return { refused: `TICKETS.md not read: ${e instanceof Error ? e.message : String(e)}` } }
  }
  const g = await gitAsker($)
  const shas = new Map<string, ShaState>()
  for (const s of run.stages) {
    // a sha only: relay also takes a path, and a > row's cell names a stage - neither is git's
    if (!s.landed || shas.has(s.landed) || !IS_SHA.test(s.landed)) continue
    const r = await g.ask(['merge-base', '--is-ancestor', s.landed, 'HEAD'])
    if (r) shas.set(s.landed, r.exitCode === 0 ? 'head' : r.exitCode === 1 ? 'off' : 'none')
  }
  const d = diagnose(run, board, shas, await $.clock.now())
  return { l, resume: c.out, run, shas, d, g }
}

// F104: the sha Close lands for stage s - its landed cell when HEAD has it, else the newest commit
// on the run branch's own range (fork point..branch, less what main merged in) naming one of its tickets, when HEAD has it.
// A git exit other than 0/1 (or git not askable) is `unchecked`, never a missing commit.
type ShaFor = { sha: string; why: string } | { none: string } | { unchecked: string }
async function shaFor(s: Stage, resume: string, g: { ask: Ask; why: () => string }): Promise<ShaFor> {
  const git = async (args: string[], judged = [0, 1]) => {
    const r = await g.ask(args)
    if (!r) throw g.why()
    if (!judged.includes(r.exitCode)) throw `git ${args[0]} exit ${r.exitCode}`
    return r
  }
  const onHead = async (sha: string) => (await git(['merge-base', '--is-ancestor', sha, 'HEAD'])).exitCode === 0
  try {
    if (s.landed && IS_SHA.test(s.landed) && await onHead(s.landed)) return { sha: s.landed, why: 'landed cell on HEAD' }
    const branch = /^branch: (\S+)$/m.exec(resume)?.[1]
    if (!branch) return { none: 'no run branch in the run file and no landed sha on HEAD' }
    if (branch.startsWith('-')) return { none: `run branch "${branch}" starts with - - not asked of git` }
    if ((await git(['rev-parse', '--verify', '--quiet', branch])).exitCode) return { none: `${branch} is gone (landed and removed?) and no landed sha on HEAD` }
    // the fork point: the branch's own oldest reflog entry (where it was created) that is not a main first-parent commit -
    // after a merge into HEAD, merge-base (even --fork-point) answers the branch tip, an empty range.
    // A run branch reset back to an older main commit excludes main commits from being taken as the fork.
    const ref = 'refs/heads/' + branch
    let fork = ''
    if ((await git(['reflog', 'exists', ref])).exitCode === 0) {
      const main = new Set((await git(['rev-list', '--first-parent', 'HEAD'], [0])).stdout.trim().split('\n').filter(Boolean))
      const r = (await git(['rev-list', '--walk-reflogs', ref], [0])).stdout.trim().split('\n').filter(Boolean)
      fork = r.filter(h => !main.has(h)).at(-1) ?? r.at(-1) ?? ''
    }
    if (!fork) {
      let base = await git(['merge-base', '--fork-point', 'HEAD', branch])
      if (base.exitCode) base = await git(['merge-base', 'HEAD', branch])
      if (base.exitCode) return { none: `${branch} shares no commit with HEAD` }
      fork = base.stdout.trim()
    }
    const ids = ticketsOf(s)
    // the subject leads with the id: never a stage merge or a "board: testing F1" naming it
    const words = ids.map(id => new RegExp('^\\s*' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9])', 'i'))
    // what main brought into the run is never the run's:
    // (1) a merge on the run's first-parent line whose second parent shares no commit with the run's own
    // first-parent line is main merged in;
    // (3) the same check applies to merges on a kept stage branch's own line.
    const fp = async (tip: string) => (await git(['rev-list', '--first-parent', '--parents', `${fork}..${tip}`], [0])).stdout.trim().split('\n').filter(Boolean).map(l => l.split(' '))
    const line = await fp(branch)
    const own = new Set(line.map(([h]) => h!))
    const hide: string[] = []
    for (const [, , p2] of line) {
      if (!p2) continue
      const sline = await fp(p2)
      if (!sline.some(([h]) => own.has(h!))) {
        hide.push('^' + p2)
      } else {
        const sown = new Set(sline.map(([h]) => h!))
        for (const [, , sp2] of sline) {
          if (sp2 && !(await fp(sp2)).some(([h]) => sown.has(h!))) hide.push('^' + sp2)
        }
      }
    }
    const hit = (await git(['log', '--no-merges', '--format=%H%x1f%s', `${fork}..${branch}`, ...hide], [0])).stdout.split('\n')
      .map(l => l.split('\x1f')).find(([h, subj]) => h && words.some(w => w.test(subj ?? '')))
    if (!hit) return { none: `no commit for ${ids.join(' ')} between ${fork.slice(0, 7)}..${branch}` }
    const [sha, subj] = [hit[0]!, hit[1] ?? '']
    const said = `${sha.slice(0, 7)} "${subj}"`
    if (!await onHead(sha)) return { none: `${said} is on ${branch} but not on HEAD - land the run first` }
    return { sha, why: `${said} on ${branch}` }
  } catch (e) {
    return { unchecked: String(e) }
  }
}

// runnable as copied: the script and platform form runCall used for the list; no owner, so the cell is kept
const closeLine = (script: string, id: string, n: number, sha: string) => script.endsWith('.ps1')
  ? `powershell -NoProfile -ExecutionPolicy Bypass -File "${script}" -Mode stage -Id ${id} -N ${n} -State x -Landed ${sha}`
  : `sh "${script}" ${id} stage ${n} x '' ${sha}`

// F99: Diagnose. Each closable stage gets the by-hand close command - its landed cell's path, or
// its sha when on HEAD, else `<sha>`. F104: and Close, when shaFor finds its sha. Git that cannot be asked is said.
export async function openDiagnose($: EngineInterface, id: string): Promise<void> {
  const r = await readDiagnosis($, id)
  if (r.refused !== undefined) { say($, `■ ${id} not diagnosed: ${r.refused}`); return }
  const { l, resume, run, shas, d, g } = r
  const script = l.argv.find(a => /relay-morpheus\.(sh|ps1)$/.test(a))
  const byHand = !script ? [] : d.closable.map(cl => {   // no script in the argv: no line, never `sh "undefined"`
    const own = run.stages.find(s => s.n === cl.n)?.landed
    const isSha = own !== undefined && IS_SHA.test(own)
    const sha = own && (!isSha || shas.get(own) === 'head') ? (isSha ? own : `"${own}"`) : '<sha>'   // a path (quoted), or a sha on HEAD
    return closeLine(script, id, cl.n, sha)
  })
  const close: Diagnose['close'] = []
  for (const cl of script ? d.closable : []) {
    const f = await shaFor(run.stages.find(s => s.n === cl.n)!, resume, g)
    if ('sha' in f) close.push({ n: cl.n, sha: f.sha, why: f.why, runs: closeLine(script!, id, cl.n, f.sha) })
    else if ('unchecked' in f) d.lines.push(`stage ${cl.n}: close not checked - ${f.unchecked}`)
    else d.lines.push(`stage ${cl.n}: ${f.none} - close by hand`)
  }
  if (g.why()) d.lines.push(`git not asked: ${g.why()}`)
  if ((await read($, tabA)) !== 'runs') return              // the tab left while git answered: no stale view
  await update($, diagnoseA, () => ({ id, verdict: d.verdict, lines: d.lines, byHand, close, confirm: null }))
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  void $.ui.focus({ requestId: PANE, key: 'diag:back' }).catch(() => {})
}

async function closeConfirm($: EngineInterface, n: number | null) {
  await update($, diagnoseA, d => d && { ...d, confirm: n })
  if (n !== null) void $.ui.focus({ requestId: PANE, key: 'diag:close:go' }).catch(() => {})
}

// F104: Close confirmed - as engageGo, everything read again first: the stage must still be
// closable (open, its tickets built, no live driver since) and derive the same sha; then the one write.
let closing = false   // a second press while one Close runs is dropped: never two writes
export async function closeGo($: EngineInterface): Promise<void> {
  if (closing) return
  closing = true
  say($, 'Checking the stage again before the close…')
  try { await closeOnce($) } finally { closing = false }
}
async function closeOnce($: EngineInterface): Promise<void> {
  const v = await read($, diagnoseA)
  const want = v?.close?.find(c => c.n === v.confirm)
  if (!v || !want) return
  await closeConfirm($, null)
  const n = want.n
  const no = (why: string) => { say($, `■ stage ${n} of ${v.id} not closed: ${why}`) }
  const r = await readDiagnosis($, v.id, true)
  if (r.refused !== undefined) { no(r.refused); return }
  const s = r.run.stages.find(x => x.n === n)
  if (!s || !r.d.closable.some(c => c.n === n)) {
    no(r.d.lines.find(x => x.startsWith(`stage ${n} driven by`))
      ?? `stage ${n} is no longer ${s && ['pending', '~', 'open'].includes(s.state) ? 'closable' : 'open'}`)
    return
  }
  const f = await shaFor(s, r.resume, r.g)
  if (!('sha' in f)) { no('unchecked' in f ? `close not checked - ${f.unchecked}` : f.none); return }
  if (f.sha !== want.sha) { no('the commit changed since the confirm - look again'); return }
  const w = await runCall($, 'relay-stage-landed', [v.id, String(n), f.sha])
  const ran = w.argv.length ? `\nran: ${w.argv.join(' ')}` : ''
  if (w.code !== 0) { no(`${w.err.trim() || w.out.trim() || `exit ${w.code}`}${ran}`); return }
  say($, `✓ stage ${n} of ${v.id} landed ${f.sha.slice(0, 7)}${ran}`)
  await openDiagnose($, v.id)
  void pollRuns($).catch(() => {})
}

export async function readDiagnose($: EngineInterface): Promise<Diagnose | null> {
  return read($, diagnoseA)
}

export type RunsView = { runs: RunView[]; loaded?: boolean; board: Board | null; cols: number; engage: Engage | null; startRun?: StartRunDraft | null }

// Active runs (for agents tree attachment); finished runs draw in Runs with active ones (F273).
export const openRuns = (runs: RunView[]) => runs.filter(r => !isFinished(r))

// F273: r reads again the opened runs whose file could not be read; with none, the opened finished run the key row acts on
const unreadOpen = (runs: RunView[], openIds: string[]) => runs.filter(r => r.read === 'failed' && openIds.includes(r.id))
async function rereadRun($: EngineInterface, runs: RunView[], current: RunView | undefined): Promise<RunView | undefined> {
  const openIds = await read($, openRunIdsA)
  if (!(await read($, runsOpenA)).includes('runs')) return undefined   // the section is folded: r is its header's
  return current && current.read === 'ok' && isSettled(current) && openIds.includes(current.id) && !unreadOpen(runs, openIds).length ? current : undefined
}
export async function hasReadKey($: EngineInterface, runs: RunView[]): Promise<boolean> {
  return unreadOpen(runs, await read($, openRunIdsA)).length > 0 || !!(await rereadRun($, runs, await currentRun($, runs)))
}
// The run the key row acts on: the one in focus, else the one picked, else, with focus on the key row, the one last chosen.
async function currentRun($: EngineInterface, runs: RunView[]): Promise<RunView | undefined> {
  const [focus, picked] = await Promise.all([read($, actionFocusA), read($, pickedRunA)])
  const focusRun = focus?.startsWith('run:') ? focus.slice(4) : focus?.startsWith('stage:') ? /^stage:(.+):\d+$/.exec(focus)?.[1] : undefined
  const onKeys = !!focus && (RUN_KEYS.includes(focus) || focus === 'runs:picker' || focus === 'runs:picker-btn')
  if (focusRun) return runs.find(r => r.id === focusRun)
  return runs.find(r => r.id === picked) ?? (onKeys ? runs.find(r => r.id === aimed) : undefined)
}

async function toggleRunOpen($: EngineInterface, id: string) {
  aimed = id
  await update($, openRunIdsA, xs => xs.includes(id) ? xs.filter(x => x !== id) : [...xs, id])
  if ((await read($, openRunIdsA)).includes(id)) await readOpenedRun($, id)
}

async function toggleStageDetail($: EngineInterface, id: string, n: number) {
  aimed = id
  await update($, stageDetailA, d => d?.id === id && d.n === n ? null : { id, n })
}

export async function readRuns($: EngineInterface, cols: number): Promise<RunsView> {
  const runs = await read($, runsA)
  return { runs: runs ?? [], loaded: runs !== null, board: await read($, boardA), cols, engage: await read($, engageA), startRun: await read($, startRunA) }
}

// A196: native Start Run form state + guarded session prompt submission
export async function openStartRun($: EngineInterface): Promise<void> {
  const board = await read($, boardA)
  const tickets = eligibleRunTickets(board).map(t => t.id)
  await update($, runsPickerOpenA, () => false)
  await update($, startRunA, (): StartRunDraft => ({ runner: 'gauntlet-run', mode: 'sequential', tickets, result: null }))
  const open = await read($, runsOpenA)
  if (!open.includes('runs')) await update($, runsOpenA, xs => ['runs' as const, ...xs])
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  void $.ui.focus({ requestId: PANE, key: 'start:go' }).catch(() => {})
}

export async function closeStartRun($: EngineInterface): Promise<void> {
  if ((await read($, startRunA)) === null) return
  await update($, startRunA, () => null)
  await $.ui.open({ id: PANE, title: PANE_NAME })
}

export async function toggleStartRunRunner($: EngineInterface, next?: StartRunDraft['runner']): Promise<void> {
  await update($, startRunA, sr => sr && {
    ...sr,
    runner: next ?? (sr.runner === 'gauntlet-run' ? 'pending-sentinel' : 'gauntlet-run'),
    result: null,
  })
}

export async function toggleStartRunMode($: EngineInterface, next?: StartRunDraft['mode']): Promise<void> {
  await update($, startRunA, sr => sr && {
    ...sr,
    mode: next ?? (sr.mode === 'sequential' ? 'parallel' : 'sequential'),
    result: null,
  })
}

export async function toggleStartRunTicket($: EngineInterface, id?: string): Promise<void> {
  const board = await read($, boardA)
  const eligible = eligibleRunTickets(board)
  const focus = await read($, actionFocusA)
  const target = id ?? eligible.find(t => focus === 'start:ticket:' + t.id)?.id ?? eligible[0]?.id
  if (!target) return
  await update($, startRunA, sr => {
    if (!sr) return null
    const has = sr.tickets.includes(target)
    const next = has ? sr.tickets.filter(x => x !== target) : eligible.map(t => t.id).filter(x => x === target || sr.tickets.includes(x))
    return { ...sr, tickets: next, result: null }
  })
}

export async function setAllStartRunTickets($: EngineInterface, all: boolean): Promise<void> {
  const board = await read($, boardA)
  const ids = all ? eligibleRunTickets(board).map(t => t.id) : []
  await update($, startRunA, sr => sr && { ...sr, tickets: ids, result: null })
}

export async function startRunGo($: EngineInterface): Promise<void> {
  const sr = await read($, startRunA)
  if (!sr) return
  if (sr.tickets.length === 0) {
    const msg = '■ Select at least 1 ticket before starting a run'
    await update($, startRunA, cur => cur && { ...cur, result: msg })
    say($, msg)
    return
  }
  const cmd = startRunCmd(sr.runner, sr.mode, sr.tickets)
  try {
    // A258: a slash command is run as one, as engageGo does - the host refuses it as a prompt
    const [command, ...args] = cmd.slice(1).split(' ')
    // B60: the host registers plugin commands only as skillator:<name>; the bare /gauntlet-run is the paste form
    await $.command.run({ command: command!.includes(':') ? command! : 'skillator:' + command!, args: args.join(' ') })
    await closeStartRun($)
    say($, `✓ Sent to session: ${cmd}`)
  } catch (err) {
    const msg = `■ Start Run not submitted: ${err instanceof Error ? err.message : String(err)}`
    await update($, startRunA, cur => cur && { ...cur, result: msg })
    say($, msg)
  }
}

// A197: Push Pending creates a distinct follow-up run via relay-push-pending and derives toast from FOLLOWUP result
export async function pushPendingRunNative($: EngineInterface, id?: string): Promise<void> {
  const runs = (await read($, runsA)) ?? []
  const focus = await read($, actionFocusA)
  const target = id ?? /^(?:run:|engage:|diagnose:|push-pending:)(RUN-\d+)/.exec(focus ?? '')?.[1]
  const r0 = target ? runs.find(r => r.id === target) : null
  if (!r0) { say($, 'no run available to push pending stages'); return }
  const pending = r0.stages.filter(s => s.state !== 'x' && s.state !== '~' && s.state !== '>' && s.state !== 'rejected')
  if (pending.length === 0) { say($, `${r0.id}: no eligible pending stages (all completed or in-flight)`); return }
  const mode = r0.mode === 'parallel' ? 'parallel' : 'sequential'
  const r = await runCall($, 'relay-push-pending', [r0.id, mode])
  const parsed = r.code === 0 ? parseFollowupOut(r.out) : null
  if (r.code !== 0 || !parsed) {
    say($, `■ push pending failed: ${(r.err || r.out).trim() || `exit ${r.code}`}`)
    return
  }
  say($, `✓ pushed ${parsed.moved} pending stage(s) from ${parsed.from} → ${parsed.id} (${parsed.mode})`)
  void pollRuns($).catch(() => {})
}

export async function runsKey($: EngineInterface, key: string | { name?: string; sequence?: string }): Promise<boolean> {
  const raw = typeof key === 'string' ? key : (key.name || key.sequence || '')
  const k = raw.toLowerCase()
  const sr = await read($, startRunA)
  if (sr) {
    if (k === 'escape' || k === 'esc' || k === 'c') { await closeStartRun($); return true }
    if (k === 'enter' || k === 'return' || k === 'y') { await startRunGo($); return true }
    if (k === 'r' || k === 't') { await toggleStartRunRunner($); return true }
    if (k === 'm') { await toggleStartRunMode($); return true }
    if (raw === ' ' || k === 'space' || k === 'o') { await toggleStartRunTicket($); return true }
    if (k === 'a') { await setAllStartRunTickets($, true); return true }
    if (k === 'x') { await setAllStartRunTickets($, false); return true }
    return false
  }
  if (k === 's' || k === 'n') { await openStartRun($); return true }
  if (k === 'p') { await pushPendingRunNative($); return true }
  if (k === 'i') {
    const focus = await read($, actionFocusA)
    const m = /^stage:(RUN-\S+):(\d+)$/.exec(focus ?? '')
    if (m) { await toggleStageDetail($, m[1]!, Number(m[2])); return true }
  }
  return false
}

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>; Button: ElementConstructor<ButtonProps>; Select?: ElementConstructor<SelectProps> | null }

function runPickerOptionLabel(r: RunView, cols: number): string {
  const tail = r.planned ? `planned (${r.stages.length})` : `${r.done}/${r.total}`
  const maxTitle = Math.max(8, Math.min(36, cols - r.id.length - tail.length - 8))
  const title = r.title.length <= maxTitle ? r.title : r.title.slice(0, Math.max(1, maxTitle - 1)) + '…'
  return `${r.id} · ${title} · ${tail}`
}

async function onPickRun($: EngineInterface, val: string): Promise<void> {
  await update($, runsPickerOpenA, () => false)
  if (val === '__none__') {
    aimed = null
    await update($, pickedRunA, () => null)
    return
  }
  if (val === '__new__') {
    await openStartRun($)
    return
  }
  aimed = val
  await update($, pickedRunA, () => val)
  const open = await read($, runsOpenA)
  if (!open.includes('runs')) await update($, runsOpenA, xs => ['runs' as const, ...xs])
  await update($, openRunIdsA, xs => xs.includes(val) ? xs : [...xs, val])
  await readOpenedRun($, val)
}

export async function RunsTopBar($: EngineInterface, els: Els, v: RunsView, cols: number, ascii = false): Promise<RenderElement[]> {
  const sr = v.startRun !== undefined ? v.startRun : await read($, startRunA)
  if (sr) return []
  const { Box, Text, Button, Select } = els
  const pickerOpen = await read($, runsPickerOpenA)
  // B63: two run files can share a number (run-0025-a.md, run-0025-b.md); the host refuses a Select
  // listing one value twice and then draws nothing, so the picker offers each id once.
  const runs = orderRuns(v.runs).filter((r, i, all) => all.findIndex(x => x.id === r.id) === i)
  const current = await currentRun($, runs)
  const again = await rereadRun($, runs, current)
  const now = await $.clock.now()
  const fin = current ? isFinished(current) : true
  const canEngage = !!current && !fin && !('refused' in engageOf(current, now))
  const hasPending = !!current && !fin && current.stages.some(s => s.state !== 'x' && s.state !== '~' && s.state !== '>' && s.state !== 'rejected')
  // Claude counts the placeholder and Start new run toward its 64-option limit.
  const useSelect = !!Select && runs.length + 2 <= 64
  // A278: the list pages, as the Tickets filter picker does (B35)
  const pageSize = 10, pages = Math.max(1, Math.ceil(runs.length / pageSize)), page = Math.min(await read($, runsPickerPageA), pages - 1), first = page * pageSize
  const turn = (by: number) => { void update($, runsPickerPageA, () => (page + by + pages) % pages) }
  const arrow = ascii ? 'v' : '▾'
  const chev = ascii ? '>' : '›'
  const picker = useSelect
    ? <Select key="runs:picker" label="Run" value={current?.id ?? '__none__'} options={[
        { value: '__none__', label: runs.length ? (ascii ? 'Select run...' : 'Select run…') : 'No runs' },
        { value: '__new__', label: ascii ? '+ Start new run...' : '+ Start new run…' },
        ...runs.map(r => ({ value: r.id, label: runPickerOptionLabel(r, cols) })),
      ]} onSelect={val => { void onPickRun($, val) }} />
    : <Button key="runs:picker-btn" plain onPress={() => { void update($, runsPickerPageA, () => 0); void update($, runsPickerOpenA, x => !x) }}>{tint(Text, `Run: ${current ? current.id : 'select'} ${arrow}`)}</Button>
  return [
    <Box key="runs:bar" flexDirection="column">
      <Box key="runs:bar-row" flexDirection="row" flexWrap="wrap" gap={2}>
        {picker}
        <Box key="runs:keys" flexDirection="row" flexWrap="wrap" gap={2}>
          {current && <Text key="key:target" dimColor>{`${current.id} ${chev}`}</Text>}
          <Button key="key:start-run" plain hotkey="s" onPress={() => { void openStartRun($) }}>{tint(Text, 'start run')}</Button>
          {canEngage && <Button key="key:engage" plain hotkey="e" onPress={() => { void openEngage($, current!.id) }}>{tint(Text, 'engage')}</Button>}
          {current && <Button key="key:diagnose" plain hotkey="d" onPress={() => { void once($, 'diagnose:' + current.id, `Diagnosing ${current.id}…`, () => openDiagnose($, current.id)) }}>{tint(Text, 'diagnose')}</Button>}
          {hasPending && <Button key="key:push-pending" plain hotkey="p" onPress={() => { void once($, 'push-pending:' + current!.id, `Pushing the pending stages of ${current!.id}…`, () => pushPendingRunNative($, current!.id)) }}>{tint(Text, 'push pending')}</Button>}
          {again && <Button key="key:read-run" plain hotkey="r" onPress={() => { void readOpenedRun($, again.id) }}>{tint(Text, 'read again')}</Button>}
        </Box>
      </Box>
      {!useSelect && pickerOpen && (
        <Box key="runs:picker-list" flexDirection="column">
          <Button key="runs:pick:__new__" plain onPress={() => { void onPickRun($, '__new__') }}>{tint(Text, ascii ? '+ Start new run...' : '+ Start new run…')}</Button>
          {runs.slice(first, first + pageSize).map(r => (
            <Button key={'runs:pick:' + r.id} plain onPress={() => { void onPickRun($, r.id) }}>{tint(Text, runPickerOptionLabel(r, cols), { active: current?.id === r.id })}</Button>
          ))}
          {pages > 1 && (   // both on every page, going round: focus keeps its place in the row, so Enter on Next pages on
            <Box key="runs:pages" flexDirection="row" flexWrap="wrap" gap={2}>
              <Button key="runs:pick-previous" plain onPress={() => turn(-1)}>{tint(Text, 'Previous')}</Button>
              <Button key="runs:pick-next" plain onPress={() => turn(1)}>{tint(Text, 'Next')}</Button>
              <Text dimColor>{`${page + 1}/${pages}`}</Text>
            </Box>
          )}
        </Box>
      )}
    </Box>,
    <Text> </Text>,
  ]
}

export async function StartRunForm($: EngineInterface, els: Els, sr: StartRunDraft, board: Board | null): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const eligible = eligibleRunTickets(board)
  const focus = await read($, actionFocusA)
  const focusedTicket = eligible.find(t => focus === 'start:ticket:' + t.id)?.id ?? eligible[0]?.id
  const cmd = startRunCmd(sr.runner, sr.mode, sr.tickets)
  return [
    <Box key="start:title"><Text bold>{'Start Run'}</Text><Text dimColor>{'  r/t runner · m mode · space toggle · Enter confirm · Esc cancel'}</Text></Box>,
    <Text> </Text>,
    <Box key="start:controls" flexDirection="row" flexWrap="wrap" gap={3}>
      <Button key="start:runner" plain hotkey={'t'} onPress={() => { void toggleStartRunRunner($) }}>{tint(Text, `Runner: ${sr.runner}`)}</Button>
      <Button key="start:mode" plain hotkey={'m'} onPress={() => { void toggleStartRunMode($) }}>{tint(Text, `Mode: ${sr.mode}`)}</Button>
      <Button key="start:all" plain hotkey={'a'} onPress={() => { void setAllStartRunTickets($, true) }}>{tint(Text, 'All')}</Button>
      <Button key="start:clear" plain hotkey={'x'} onPress={() => { void setAllStartRunTickets($, false) }}>{tint(Text, 'Clear')}</Button>
    </Box>,
    <Text> </Text>,
    <Box key="start:tickets-hdr"><Text dimColor>{`Eligible open tickets (${sr.tickets.length}/${eligible.length} selected):`}</Text></Box>,
    ...(eligible.length
      ? eligible.map(t => {
        const on = sr.tickets.includes(t.id)
        return (
          <Box key={`start:row:${t.id}`} flexDirection="row" flexWrap="wrap" gap={2}>
            <Button key={`start:ticket:${t.id}`} plain hotkey={t.id === focusedTicket ? 'o' : undefined} onPress={() => { void toggleStartRunTicket($, t.id) }}>{tint(Text, `${on ? '[x]' : '[ ]'} ${t.id}`, { active: on })}</Button>
            <Text dimColor wrap="truncate-end">{t.title}</Text>
          </Box>
        )
      })
      : [<Box key="start:no-tickets"><Text dimColor>{'no eligible open tickets on board'}</Text></Box>]),
    <Text> </Text>,
    <Box key="start:preview" flexDirection="row" flexWrap="wrap"><Text dimColor>{'Command  '}</Text><Text bold wrap="wrap">{cmd}</Text></Box>,
    ...(sr.result ? [<Box key="start:result"><Text color="error" wrap="wrap">{sr.result}</Text></Box>] : []),
    <Text> </Text>,
    <Box key="start:actions" flexDirection="row" flexWrap="wrap" gap={4}>
      <Button key="start:go" plain hotkey={'y'} variant="primary" onPress={() => { void once($, 'start-run:' + startRunCmd(sr.runner, sr.mode, sr.tickets), 'Starting the run…', () => startRunGo($)) }}>{tint(Text, 'Confirm', { active: true })}</Button>
      <Button key="start:cancel" plain hotkey={'c'} onPress={() => { void closeStartRun($) }}>{tint(Text, 'Cancel')}</Button>
    </Box>,
  ]
}

// F85: the engage confirm, drawn in place of the tab (B5: never a second pane).
export function EngageConfirm($: EngineInterface, els: Els, g: Engage): RenderElement[] {
  const { Box, Text, Button } = els
  return [
    <Box key="engage:title"><Text bold>{`Engage ${g.id}?`}</Text><Text dimColor>{'  Esc cancels'}</Text></Box>,
    <Text> </Text>,
    ...(g.queue ? [<Box key="engage:queue" flexDirection="row" flexWrap="wrap"><Text dimColor>{'First    '}</Text><Text wrap="wrap">{`relay-morpheus queue-run add ${g.id}`}</Text></Box>] : []),
    <Box key="engage:submits" flexDirection="row" flexWrap="wrap"><Text dimColor>{'Submits  '}</Text><Text wrap="wrap">{g.text}</Text></Box>,
    <Text> </Text>,
    <Box flexDirection="row" flexWrap="wrap" gap={4}>
      <Button key="engage:go" plain hotkey={'e'} variant="primary" onPress={() => { void once($, 'engage:' + g.text, 'Engaging the run…', () => engageGo($)) }}>{tint(Text, 'Engage', { active: true })}</Button>
      <Button key="engage:cancel" plain hotkey={'c'} onPress={() => { void closeEngage($) }}>{tint(Text, 'Cancel')}</Button>
    </Box>,
  ]
}

// F99: the Diagnose view, in place of the tab (B5). F104: a Close per stage with a derived sha, and its confirm.
export async function DiagnoseView($: EngineInterface, els: Els, d: Diagnose): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const color = d.verdict === 'finished' ? 'success' : d.verdict === 'still running' ? 'warning' : 'error'
  const focus = await read($, actionFocusA)
  const close = d.close ?? []   // a view stored before F104 has none
  const current = close.find(x => `diag:close:${x.n}` === focus)?.n ?? close[0]?.n
  const c = close.find(x => x.n === d.confirm)
  return [
    <Box key="diag:title"><Text bold>{`Diagnose ${d.id}: `}</Text><Text bold color={color}>{d.verdict}</Text><Text dimColor>{'  Esc back'}</Text></Box>,
    <Text> </Text>,
    ...(c ? [
      <Box key="diag:confirm"><Text bold>{`Close stage ${c.n} of ${d.id}?`}</Text></Box>,
      <Box key="diag:confirm:runs" flexDirection="row" flexWrap="wrap"><Text dimColor>{'runs    '}</Text><Text wrap="wrap">{c.runs}</Text></Box>,
      <Box key="diag:confirm:landed" flexDirection="row" flexWrap="wrap"><Text dimColor>{'landed  '}</Text><Text wrap="wrap">{`${c.sha}  (${c.why})`}</Text></Box>,
      <Box flexDirection="row" flexWrap="wrap" gap={4}>
        <Button key="diag:close:go" plain hotkey={'y'} variant="primary" onPress={() => { void closeGo($) }}>{tint(Text, 'Close', { active: true })}</Button>
        <Button key="diag:close:cancel" plain hotkey={'n'} onPress={() => { void closeConfirm($, null) }}>{tint(Text, 'Cancel')}</Button>
      </Box>,
      <Text> </Text>,
    ] : []),
    ...(d.lines.length
      ? d.lines.map((l, i) => <Box key={`diag:line:${i}`}><Text wrap="wrap">{l}</Text></Box>)
      : [<Box key="diag:agree"><Text dimColor>run file, board, git and the driver stamp agree</Text></Box>]),
    <Text> </Text>,
    ...(d.byHand ?? []).map((l, i) => <Box key={`diag:byhand:${i}`}><Text dimColor wrap="wrap">{l}</Text></Box>),
    ...(c ? [] : close.map(x =>
      <Box key={`diag:closerow:${x.n}`} flexDirection="row" flexWrap="wrap" gap={2}>
        <Button key={`diag:close:${x.n}`} plain hotkey={x.n === current ? 'o' : undefined} onPress={() => { void closeConfirm($, x.n) }}>{tint(Text, `Close stage ${x.n} with ${x.sha.slice(0, 7)}`)}</Button>
        <Box key={`diag:close:why:${x.n}`}><Text dimColor wrap="wrap">{x.why}</Text></Box>
      </Box>)),
    <Button key="diag:back" plain hotkey={'b'} onPress={() => { void closeEngage($) }}>{tint(Text, 'Back')}</Button>,
  ]
}

export async function RunsTab($: EngineInterface, els: Els, v: RunsView, a: AgentsView): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const sr = v.startRun !== undefined ? v.startRun : await read($, startRunA)
  if (sr) return StartRunForm($, els, sr, v.board)
  const out: RenderElement[] = []
  const draw = (l: RunLine) =>
    <Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim}>{s.text}</Text>)}</Text></Box>
  const [focus, openRunIds, stageDetail] = await Promise.all([read($, actionFocusA), read($, openRunIdsA), read($, stageDetailA)])
  const runs = orderRuns(v.runs)
  const active = openRuns(runs)
  const again = unreadOpen(runs, openRunIds)
  const now = await $.clock.now()
  if (!runs.length) out.push(<Box key="none"><Text dimColor>{v.loaded ? 'No runs · /skillator:plan-runs <tickets> plans one' : 'reading runs…'}</Text></Box>)
  for (const run of runs) {
    const open = openRunIds.includes(run.id)
    const head = runCollapseHead(run, open)
    out.push(
      <Button key={head.key} plain onPress={() => { void toggleRunOpen($, run.id) }}>
        <Text wrap="truncate-end">{head.segs.map(s => <Text color={s.color} dimColor={s.dim}>{s.text}</Text>)}</Text>
      </Button>,
    )
    if (!open) continue
    if (run.read === 'failed') out.push(
      <Button key={'read:' + run.id} plain hotkey={run === again[0] ? 'r' : undefined} onPress={async () => { await Promise.all(again.map(r => readOpenedRun($, r.id))) }}>
        <Text color="warning" wrap="truncate-end">{'    stages not read - try again'}</Text>
      </Button>,
    )
    else if (!run.stages.length) out.push(<Box key={'none:' + run.id}><Text dimColor wrap="truncate-end">{'    ' + noStagesText(run)}</Text></Box>)
    for (const st of run.stages) {
      const sk = `stage:${run.id}:${st.n}`
      const sum = stageSummaryParts(run, st, v.board)
      const detailOpen = stageDetail?.id === run.id && stageDetail.n === st.n
      out.push(
        <Button key={sk} plain hotkey={focus === sk ? 'i' : undefined} onPress={async () => {
          if (focus === sk) await toggleStageDetail($, run.id, st.n)
          else void $.ui.focus({ requestId: PANE, key: sk }).catch(() => {})
        }}>
          <Box flexDirection="row" gap={1} width="100%">
            <Box flexGrow={1}>
              <Text wrap="truncate-end">{sum.left.map(s => <Text color={s.color} dimColor={s.dim}>{s.text}</Text>)}</Text>
            </Box>
            <Text>{sum.right.map(s => <Text color={s.color} dimColor={s.dim}>{s.text}</Text>)}</Text>
          </Box>
        </Button>,
      )
      if (detailOpen) {
        out.push(...stageDetailLines(run, st, v.cols - 4).map(draw))
        out.push(...treeLines(run, active, a.agents, a.workflows, v.board)
          .filter(l => l.segs.some(seg => seg.text.includes(`s${st.n} `)))
          .map(draw))
      }
    }
    // F275: under the open run only what it says - why it cannot be engaged, how to edit a plan
    const eligible = engageOf(run, now)
    if (!isFinished(run) && 'refused' in eligible) out.push(<Box key={'refused:' + run.id}><Text color="warning" wrap="truncate-end">{eligible.refused}</Text></Box>)
    if (run.planned) out.push(<Box key={'edit:' + run.id}><Text dimColor>{`Edit in chat: /skillator:plan-runs ${[...new Set(run.stages.flatMap(ticketsOf))].join(' ')}`}</Text></Box>)
  }
  return out
}
