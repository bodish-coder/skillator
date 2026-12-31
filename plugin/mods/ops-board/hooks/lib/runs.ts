import type { Flight, PlanItem, RunLifecycle, RunView, SeatUsage, Stage } from '../../types'

// Pure: `relay-morpheus list` plus, per run, `relay-morpheus resume <id>` (F85: the run
// file whole - before it, `chain status`, its `## Chain` and `## Decisions` only). A text
// holding the run's `## Stages` table gives exact stage states. Otherwise a stage is `open`
// when the list row names it open, `pending` while the run is planned, and `-` (not known) else.

// cmd_list: printf 'RUN-%s  %-42s  %s/%s done' [ '  (stage %s open)' ]
const ROW = /^(RUN-\S+)  (.*?)\s+(\d+)\/(\d+) done(?:  \(stage ([\d,]+) open\))?\s*$/
const BLOCK = /^### (\S+) - stage (\d+) - (.*)$/
const TABLE_ROW = /^\|\s*(\d+)\s*\|([^|]*)\|([^|]*)\|/

// F273: the stage code a `## Stages` cell leads with, before its ticket id: `AA01 F81 reconcile`
const CODE_LEAD = /^(?![BFAD]\d+[a-z]?\s)(?:[A-Z0-9]{4}|[A-Z]{1,2}\d{1,3})\s+(?=[BFAD]\d+[a-z]?(?:\s|$))/

type Parsed = { stages: Stage[]; hasChain: boolean; states: Map<number, string>; landed: Map<number, string>; decisions: string[]
  mode: string | null; driver: string | null; flights: Flight[]; branch: string | null }

// F85: the Chain header is
// `driver: <cell>     hold: <cell>     mode: <mode>` (relay-morpheus.sh chain_hdr); an
// In-flight block `### stage <n> - <name>  (dispatched <time>, @tag)` then `run: <id>`.
const HDR = /^driver: (.*?)     hold: .*?     mode: (\S*)\s*$/
const FLIGHT = /^### stage (\d+) - .*?(@[^\s)]+)?\)?\s*$/

// A `### Q<k> <state> <time>` block of `## Decisions` (relay-morpheus.sh park). Only
// `open` and `asked` ones still wait on an answer; answered, ruled, moot... do not.
type Q = { k: string; state: string; fields: Map<string, string> }
const Q_HEAD = /^### (Q\d+) (\S+)/

function decisionText(q: Q): string | null {
  if (q.state !== 'open' && q.state !== 'asked') return null
  const f = (name: string) => (q.fields.get(name) ?? '').trim()
  const ticket = f('ticket').split(/\s+/)[0] || '-'
  const what = f('question') || f('reason') || f('header') || 'a decision'
  const parked = f('parked') || 'the run'
  return `${q.k} ${ticket} ${what} - ${parked} waits on it`
}

function parseChain(text: string): Parsed {
  const stages: Stage[] = []
  const states = new Map<number, string>()
  const landed = new Map<number, string>()
  const labels = new Map<number, string>()   // B68: the `## Stages` row's `stage` cell, for rows with no `## Chain` block
  const qs: Q[] = []
  const flights: Flight[] = []
  let section = '', cur: Stage | null = null, hasChain = false, q: Q | null = null
  let mode: string | null = null, driver: string | null = null, branch: string | null = null
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (line.startsWith('## ')) {
      section = line.slice(3).trim(); cur = null; q = null
      if (section === 'Chain') hasChain = true
      continue
    }
    if (!section) {
      const br = /^branch: (\S+)\s*$/.exec(line)
      if (br && !br[1]!.startsWith('-')) branch = br[1]!
      continue
    }
    if (section === 'Decisions') {
      if (line.startsWith('### ')) {
        const h = Q_HEAD.exec(line)
        q = h ? { k: h[1]!, state: h[2]!, fields: new Map() } : null
        if (q) qs.push(q)
        continue
      }
      // Unindented `name: value` lines only: options are indented.
      const fv = /^([a-z]+): (.*)$/.exec(line)
      if (q && fv && !q.fields.has(fv[1]!)) q.fields.set(fv[1]!, fv[2]!)
      continue
    }
    if (section === 'Stages') {
      const t = TABLE_ROW.exec(line)
      if (t) {
        states.set(Number(t[1]), t[3]!.trim() || 'pending')
        const lbl = t[2]!.trim()                        // B68: the `stage` cell, kept for a row with no chain block
        if (lbl) labels.set(Number(t[1]), lbl)
        const la = line.split('|')[6]?.trim()          // F99: the landed cell, 7th column
        if (la && la !== '-') landed.set(Number(t[1]), la)
      }
      continue
    }
    if (section === 'In flight') {
      const fl = FLIGHT.exec(line)
      if (fl) flights.push({ n: Number(fl[1]), by: fl[2] ?? null, run: null })
      const rn = /^run: (\S+)/.exec(line)
      if (rn && flights.length && rn[1] !== '-') flights.at(-1)!.run = rn[1]!
      continue
    }
    if (section !== 'Chain') continue
    const h: RegExpExecArray | null = !cur && mode === null ? HDR.exec(line) : null
    if (h) { mode = h[2] || null; driver = h[1]!.trim() === '-' ? null : h[1]!.trim(); continue }
    const b = BLOCK.exec(line)
    if (b) {
      const code = b[1]!
      let title = b[3]!.trim()
      if (title.startsWith(code + ' ')) title = title.slice(code.length + 1)
      cur = { n: Number(b[2]), code, ticket: '', title, after: '-', files: '-', state: '', model: null }
      stages.push(cur)
      continue
    }
    if (!cur) continue
    // Unindented fields only: a prompt's lines are indented two spaces.
    const f = /^(tickets|files|after|seat|triage|triage-scope|triage-why): (.*)$/.exec(line)
    if (!f) continue
    const val = f[2]!.trim()
    if (f[1] === 'tickets') {
      const parts = val.split(' . ').map(p => p.trim()).filter(Boolean)
      const parsed = parts.map(p => {
        const tok = p.split(/\s+/).filter(Boolean)
        return { id: tok[0] ?? '', model: tok.slice(1).join(' ') || null }
      }).filter(p => p.id)
      cur.ticket = parsed.map(p => p.id).join(' ')
      const withModel = parsed.find(p => p.model)
      cur.model = withModel?.model ?? parsed[0]?.model ?? null
    }
    else if (f[1] === 'files') cur.files = val || '-'
    else if (f[1] === 'after') cur.after = val || '-'
    else if (f[1] === 'triage') cur.triage = val
    else if (f[1] === 'triage-scope') cur.triageScope = val
    else if (f[1] === 'triage-why') cur.triageWhy = val
    else if (f[1] === 'seat') {
      try {
        const seat = JSON.parse(val) as SeatUsage
        const measured = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
        if (typeof seat.id === 'string' && typeof seat.seat === 'string' && !cur.seats?.some(s => s.id === seat.id) &&
            (seat.elapsedMs === null || measured(seat.elapsedMs)) &&
            (seat.usd === undefined || measured(seat.usd)) && (seat.tokens === undefined || measured(seat.tokens))) {
          (cur.seats ??= []).push(seat)
        }
      } catch { /* Skip malformed ledger rows. */ }
    }
  }
  // B68: in a chained run, a stage added mid-run with `relay-morpheus add` gets a
  // `## Stages` row but no `## Chain` block (so does a verify/main stage that never
  // gets one). List it too - flagged - so the Workflows pane never hides a real stage;
  // its state still comes from the table (via `states`). Without a `## Chain` nothing is
  // flagged. Each new row is spliced in by number without reordering the chain blocks.
  {
    const chainNs = new Set(stages.map(s => s.n))
    for (const n of [...states.keys()].filter(k => !chainNs.has(k)).sort((a, b) => a - b)) {
      const label = labels.get(n) ?? ''
      const ticket = label.split(/\s+/).filter(w => /^[BFAD]\d+[a-z]?$/.test(w)).join(' ')   // ids in the cell, never the stage code
      const stage: Stage = { n, code: '', ticket, title: label.replace(CODE_LEAD, ''), after: '-', files: '-', state: '', model: null, ...(hasChain ? { noChainBlock: true as const } : {}) }
      const at = stages.findIndex(s => s.n > n)
      if (at === -1) stages.push(stage); else stages.splice(at, 0, stage)
    }
  }
  const decisions = qs.map(decisionText).filter((d): d is string => d !== null)
  return { stages, hasChain, states, landed, decisions, mode, driver, flights, branch }
}

// F85: a /gauntlet-plan script's PLAN, read as data - never imported or run. The template
// writes `const PLAN = <JSON>` closed by a `}` at column 0; null when it is not that.
export function parsePlan(js: string): PlanItem[][] | null {
  const i = js.indexOf('const PLAN = ')
  const j = i < 0 ? -1 : js.indexOf('\n}', i)
  if (j < 0) return null
  try {
    const p = JSON.parse(js.slice(i + 'const PLAN = '.length, j + 2)) as { phases?: unknown }
    if (!Array.isArray(p.phases)) return null
    return p.phases.map(ph => (Array.isArray(ph) ? ph : []).map((it: { stage?: unknown; ticket?: unknown }) =>
      ({ n: Number(it.stage), ticket: String(it.ticket ?? '') })))
  } catch { return null }
}

// `resume` opens `# Resuming <run file>`; the script beside it (`run-0019-x.md` -> `run-0019-x.workflow.js`), joined to the
// repo root when resume named it relative; null when the text names no run file.
export function scriptPathOf(text: string, root: string): string | null {
  const m = /^# Resuming (.+\.md)\s*$/m.exec(text)
  if (!m) return null
  const f = m[1]!.trim().replace(/\\/g, '/')
  return (/^([A-Za-z]:)?\//.test(f) ? f : root.replace(/\/+$/, '') + '/' + f).replace(/\.md$/, '.workflow.js')
}

export function parseRuns(list: string, chains: Record<string, string>, scripts: Record<string, string> = {}): RunView[] {
  const out: RunView[] = []
  let cur: RunView | null = null
  const open = new Map<string, Set<number>>()
  for (const raw of list.split('\n')) {
    const line = raw.replace(/\r$/, '')
    const r = ROW.exec(line)
    if (r) {
      cur = { id: r[1]!, title: r[2]!.trim(), done: Number(r[3]), total: Number(r[4]), owner: null, stages: [], planned: false, decisions: [],
        mode: null, driver: null, flights: [], phases: null }
      open.set(cur.id, new Set((r[5] ?? '').split(',').filter(Boolean).map(Number)))
      out.push(cur)
      continue
    }
    const o = /^\s+owner: (\S+)\s*$/.exec(line)
    if (o && cur) cur.owner = o[1]!
    if (cur && /^\s+gauntlet-usage: yes\s*$/.test(line)) cur.metered = true
  }
  for (const run of out) {
    const text = chains[run.id]
    if (text === undefined) continue
    const p = parseChain(text)
    run.read = 'ok'
    const openSet = open.get(run.id) ?? new Set<number>()
    run.planned = p.hasChain && p.stages.length > 0 && run.done === 0 && openSet.size === 0 &&
      [...p.states.values()].every(s => s === 'pending')
    run.decisions = p.decisions
    Object.assign(run, { mode: p.mode, driver: p.driver, flights: p.flights, branch: p.branch })
    const js = scripts[run.id]
    if (js !== undefined) run.phases = parsePlan(js)
    run.stages = p.stages.map(s => ({
      ...s,
      state: p.states.get(s.n) === '-' ? 'rejected' : p.states.get(s.n) ?? (openSet.has(s.n) ? 'open' : run.planned ? 'pending' : '-'),
      ...(p.landed.has(s.n) ? { landed: p.landed.get(s.n)! } : {}),   // F99: only when the cell has a sha
    }))
  }
  return out
}

// F273: the run files read so far, by run id. `at` is the count the list gave then: a finished run's
// file is read when it is opened and on r; a poll reads an open one again only when that count is another.
export type RunText = { at: string; text: string; js?: string }
export const runAt = (r: RunView) => `${r.done}/${r.total}`
// No poll reads it by itself: done, or without stages in the list (0/0).
export const isSettled = (r: RunView) => r.done >= r.total
// Two run files can share an id (B63): a file kept at the count of either one serves both.
const isKept = (r: RunView, runs: readonly RunView[], texts: ReadonlyMap<string, RunText>) =>
  runs.some(x => x.id === r.id && runAt(x) === texts.get(r.id)?.at)
export const needsRead = (runs: readonly RunView[], texts: ReadonlyMap<string, RunText>, openIds: readonly string[]) => runs.filter(r =>
  r.done < r.total || r.metered || (openIds.includes(r.id) && !isKept(r, runs, texts)))
// The files kept for the runs of a list; a file read before its run finished is not that run's any more.
export function textsOf(texts: ReadonlyMap<string, RunText>, list: string): [Record<string, string>, Record<string, string>] {
  const chains: Record<string, string> = {}, scripts: Record<string, string> = {}
  const runs = parseRuns(list, {})
  for (const r of runs) {
    const t = texts.get(r.id)
    if (!t || r.done >= r.total && !isKept(r, runs, texts)) continue
    chains[r.id] = t.text
    if (t.js !== undefined) scripts[r.id] = t.js
  }
  return [chains, scripts]
}
// Said when a finished run's file cannot be read again: its stages stay as they were.
export const keptText = (id: string) => `■ ${id} not read again - its stages are from the last read`
// What an open run says while it has no stage to show.
export const noStagesText = (r: RunView) => r.read === 'ok' ? 'no stages in its run file'
  : r.read === 'failed' ? 'stages not read - r tries again' : 'reading its stages…'

// F281: git-derived lifecycle for finished runs ('complete' | 'merged' | 'pushed'). B62: a run that a failed
// git call leaves open has no entry: withLifecycle says what it shows then.
const IS_SHA = /^[0-9a-f]{4,40}$/i
const landedKey = (shas: readonly string[]) => shas.map(x => x.toLowerCase()).sort().join(' ')
const landedShas = (stages: RunView['stages']) => {
  const seen = new Map(stages.map(s => s.landed?.trim() ?? '').filter(x => IS_SHA.test(x)).map(x => [x.toLowerCase(), x]))
  return [...seen.values()]
}
// B75: the run with the state git gives it (`answers` and `landed`, both of one resolveRunLifecycles; none: git is not asked
// yet). Merged and pushed stay from the list before only until git answers, and only for the same finished run: the
// same count and, once its file is read, the same landed commits. When git did not answer they are not known.
export function withLifecycle(now: RunView, before: readonly RunView[], answers?: Record<string, RunLifecycle>, landed?: Record<string, string>): RunView {
  const said = answers?.[now.id]
  if (said) return { ...now, lifecycle: said, landedIds: landed?.[now.id] }
  const same = before.filter(r => r.id === now.id)   // two run files can share an id (B63)
  const old = same.find(r => runAt(r) === runAt(now)) ?? same[0]
  if (!old?.lifecycle || old.done < old.total) return now
  const kept = { ...now, lifecycle: old.lifecycle, landedIds: old.landedIds }
  if (old.lifecycle !== 'merged' && old.lifecycle !== 'pushed') return kept
  if (answers || runAt(old) !== runAt(now)) return now
  const ids = old.landedIds ?? (old.read === 'ok' ? landedKey(landedShas(old.stages)) : null)
  return now.read !== 'ok' || ids === landedKey(landedShas(now.stages)) ? kept : now
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function extractRunGitMeta(text: string): { branch: string | null; shas: string[] } {
  let branch: string | null = null
  const shas: string[] = []
  const seen = new Set<string>()
  let section = ''
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (line.startsWith('## ')) {
      section = line.slice(3).trim()
      continue
    }
    if (!section) {
      const br = /^branch: (\S+)\s*$/.exec(line)
      if (br && !br[1]!.startsWith('-')) branch = br[1]!
      continue
    }
    if (section === 'Stages' && TABLE_ROW.test(line)) {
      const la = line.split('|')[6]?.trim() ?? ''
      if (IS_SHA.test(la)) {
        const key = la.toLowerCase()
        if (!seen.has(key)) { seen.add(key); shas.push(la) }
      }
    }
  }
  return { branch, shas }
}

export type LifecycleIO = {
  repoRoot: string
  git(args: string[]): Promise<{ code: number; out: string } | null>
  listDir?(dir: string): Promise<string[]>
  readFile?(path: string): Promise<string>
  landed?: Record<string, string>   // B75: filled with the landed commits each answer stands on, by run id
}

function buildShaIndex(out: string): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const raw of out.split('\n')) {
    const sha = raw.trim().toLowerCase()
    if (!IS_SHA.test(sha)) continue
    const prefix = sha.slice(0, 4)
    const bucket = index.get(prefix)
    if (bucket) bucket.push(sha)
    else index.set(prefix, [sha])
  }
  return index
}

function inShaIndex(index: Map<string, string[]>, probe: string): boolean {
  const low = probe.toLowerCase()
  const bucket = index.get(low.slice(0, 4))
  return !!bucket && bucket.some(full => full.startsWith(low))
}

export async function resolveRunLifecycles(
  runs: readonly RunView[],
  io: LifecycleIO,
): Promise<Record<string, RunLifecycle>> {
  const finished = runs.filter(r => r.total > 0 && r.done >= r.total)
  if (!finished.length) return {}

  // Call 1: read all local and remote refs, and the commit of each annotated tag, in a single git invocation.
  const refs = '--format=%(refname)%09%(objectname)%09%(upstream)%09%(symref)'
  let refRes = await io.git(['for-each-ref', refs + '%09%(*objectname)', 'refs/heads', 'refs/remotes', 'refs/tags'])
  // B75: one ref whose object is lost fails the whole call; without the tags git reads no object
  const tagsRead = refRes?.code === 0
  if (!tagsRead) refRes = await io.git(['for-each-ref', refs, 'refs/heads', 'refs/remotes'])
  if (!refRes || refRes.code !== 0) return {}

  const localBranches = new Map<string, { sha: string; upstream: string }>()
  const remoteRefs = new Set<string>()
  const tagged: [tag: string, commit: string][] = []
  let originHeadSymref: string | null = null
  for (const raw of refRes.out.split('\n')) {
    const line = raw.replace(/\r$/, '')
    if (!line) continue
    const [refname = '', sha = '', upstream = '', symref = '', commit = ''] = line.split('\t')
    if (refname.startsWith('refs/heads/')) {
      localBranches.set(refname.slice('refs/heads/'.length), { sha, upstream })
    } else if (refname.startsWith('refs/remotes/')) {
      remoteRefs.add(refname)
      if (refname === 'refs/remotes/origin/HEAD' && symref) originHeadSymref = symref
    } else if (commit) tagged.push([sha, commit])
  }

  // Determine main working branch and its remote tracking ref.
  let mainName: string | null = null
  let mainRef = 'HEAD'
  const originMatch = originHeadSymref ? /^refs\/remotes\/[^/]+\/(.+)$/.exec(originHeadSymref) : null
  if (originMatch && localBranches.has(originMatch[1]!)) {
    mainName = originMatch[1]!
    mainRef = 'refs/heads/' + mainName
  } else if (localBranches.has('main')) {
    mainName = 'main'
    mainRef = 'refs/heads/main'
  } else if (localBranches.has('master')) {
    mainName = 'master'
    mainRef = 'refs/heads/master'
  } else {
    const headRes = await io.git(['symbolic-ref', '--quiet', 'HEAD'])
    if (!headRes || (headRes.code !== 0 && headRes.code !== 1)) return {}   // 1: a detached HEAD
    const headRef = headRes.code === 0 ? headRes.out.trim() : ''
    if (headRef.startsWith('refs/heads/')) {
      const name = headRef.slice('refs/heads/'.length)
      if (localBranches.has(name)) {
        mainName = name
        mainRef = headRef
      }
    }
  }

  let remoteRef: string | null = null
  if (mainName) {
    const up = localBranches.get(mainName)?.upstream ?? ''
    if (up && remoteRefs.has(up)) remoteRef = up
    else if (remoteRefs.has('refs/remotes/origin/' + mainName)) remoteRef = 'refs/remotes/origin/' + mainName
  }

  // Calls 2 & 3: batch recent ancestry for mainRef and remoteRef. B62: 20000 ids are read in under a second,
  // and git takes long to look up hundreds of short ids.
  const mainListRes = await io.git(['rev-list', '-n', '20000', mainRef])
  const mainIndex = mainListRes && mainListRes.code === 0 ? buildShaIndex(mainListRes.out) : new Map<string, string[]>()
  const remListRes = remoteRef ? await io.git(['rev-list', '-n', '20000', remoteRef]) : null
  const remoteIndex = remListRes && remListRes.code === 0 ? buildShaIndex(remListRes.out) : new Map<string, string[]>()

  // Lazily list .skillator/ once only if at least one finished run needs file metadata.
  const skillatorDir = io.repoRoot.replace(/[\\/]+$/, '') + '/.skillator'
  let dirEntries: string[] | null = null
  const getDirEntries = async (): Promise<string[]> => {
    if (dirEntries !== null) return dirEntries
    if (!io.listDir) { dirEntries = []; return dirEntries }
    try { dirEntries = await io.listDir(skillatorDir) } catch { dirEntries = [] }
    return dirEntries
  }

  const out: Record<string, RunLifecycle> = {}
  const mainSha = mainName ? localBranches.get(mainName)?.sha ?? null : null
  const metas: { id: string; tip: string | null; shas: string[] }[] = []
  for (const r of finished) {
    let branch: string | null = null
    let shas: string[] = []
    if (r.branch !== undefined || r.stages.length > 0) {
      branch = r.branch && !r.branch.startsWith('-') ? r.branch : null
      shas = landedShas(r.stages)
    } else if (io.listDir && io.readFile) {
      const entries = await getDirEntries()
      const num = r.id.startsWith('RUN-') ? r.id.slice(4) : r.id
      const re = new RegExp(`^run-${escapeRe(num)}(?:-.*)?\\.md$`, 'i')
      const match = entries.find(name => re.test(name))
      if (match) {
        try {
          const text = await io.readFile(skillatorDir + '/' + match)
          const meta = extractRunGitMeta(text)
          branch = meta.branch
          shas = meta.shas
        } catch { /* unreadable run file falls through to Case C */ }
      }
    }

    if (io.landed) io.landed[r.id] = landedKey(shas)
    shas = shas.map(x => tagged.find(([tag]) => tag.startsWith(x.toLowerCase()))?.[1] ?? x)
    metas.push({ id: r.id, tip: branch ? localBranches.get(branch)?.sha ?? null : null, shas })
  }

  // B62: one question for all commits that the recent lists do not hold, never one git start per commit:
  // which of them git knows, and which of those are not on main / not on its remote.
  const old = [...new Set([...metas.flatMap(m => m.tip ? [m.tip] : m.shas), ...(mainSha ? [mainSha] : [])])]
    .filter(p => IS_SHA.test(p) && !(inShaIndex(mainIndex, p) && (!remoteRef || inShaIndex(remoteIndex, p))))
  const ask = async (flags: string[], not: string[]): Promise<Map<string, string[]> | null> => {
    let text = ''
    for (let i = 0; i < old.length; i += 500) {   // 500 full ids stay under Windows' 32k command line
      const res = await io.git(['rev-list', '--ignore-missing', ...flags, ...old.slice(i, i + 500), ...not, '--'])
      if (!res || res.code !== 0) return null
      text += res.out + '\n'
    }
    return buildShaIndex(text)
  }
  const known = await ask(['--no-walk=unsorted'], [])
  const offMain = known && await ask([], ['^' + mainRef])
  const offRemote = known && remoteRef ? await ask([], ['^' + remoteRef]) : null
  // 'unknown': git does not know the id. 'failed': git did not answer, or the id can be a tag's and the tags were not read.
  const isAncestor = (probe: string, target: 'main' | 'remote'): 'yes' | 'no' | 'unknown' | 'failed' => {
    if (!IS_SHA.test(probe)) return 'unknown'
    if (inShaIndex(target === 'main' ? mainIndex : remoteIndex, probe)) return 'yes'
    if (target === 'remote' && !remoteRef) return 'no'
    const off = target === 'main' ? offMain : offRemote
    if (!known) return 'failed'
    if (!inShaIndex(known, probe)) return tagsRead ? 'unknown' : 'failed'
    if (!off) return 'failed'
    return inShaIndex(off, probe) ? 'no' : 'yes'
  }
  // All of these commits are on main: is each on its remote too?
  const onMain = (id: string, shas: string[]) => {
    const st = shas.map(sha => isAncestor(sha, 'remote'))
    if (st.some(x => x === 'no' || x === 'unknown')) out[id] = 'merged'
    else if (!st.includes('failed')) out[id] = 'pushed'
  }

  for (const { id, tip, shas } of metas) {
    // Case A — Local run branch exists
    if (tip) {
      const st = isAncestor(tip, 'main')
      if (st === 'yes') onMain(id, [tip])
      else if (st !== 'failed') out[id] = 'complete'
      continue
    }

    // Case B — No local run branch, valid landed SHAs exist
    const st = shas.map(sha => isAncestor(sha, 'main'))
    if (st.includes('no')) { out[id] = 'complete'; continue }
    if (st.includes('failed')) continue
    const there = shas.filter((_, i) => st[i] === 'yes')

    // Case C — No local run branch and no resolvable SHAs: as main itself
    if (there.length) onMain(id, there)
    else if (mainSha) onMain(id, [mainSha])
    else out[id] = 'merged'
  }

  return out
}
