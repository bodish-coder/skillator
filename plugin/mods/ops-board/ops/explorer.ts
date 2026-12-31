// F75: the standalone app's Explorer tab - the pane's model (hooks/lib/explorer.ts) on
// the app's state: git ls-files and git log asked as `git` effects (engine.ts runs them
// through the host's absolute git, A150), folded back by their `then`. Pure, as state.ts.
import type { Seg } from './draw'
import { clean } from '../hooks/lib/bandlines'
import type { Action, ActionKind, Explorer, ExplorerAiDelegate, GitActivity, Here, StagePress, WorkTreeFile } from '../hooks/lib/explorer'
import type { Effect, Key, RunResult, State, Step, Then } from './state'
import {
  abortConflictArgs, ACTION_ARGS, ACTION_ENV, ACTION_TIMEOUT_MS, appendActionOutput, beginActionRun, outputTail, BRANCH_ARGS, BRANCHES_ARGS, buildConflictResolutionPlan, canRunSwitch,
  changeArgs, commitLines, COUNT_ARGS, DIFF_CACHED_ARGS, DIRTY_ARGS, EMPTY, explorerLines, explorerOffset, finishActionRun, HEAD_ARGS,
  INCOMING_ARGS, isActionRunning, isSha, LOG_ARGS, logFailed, logSlow, LS_ARGS, moveSel, NO_GIT, observeGitActivity, OUTGOING_ARGS, parseCount, parseFiles, parseStatus,
  pickBranch, planAction, pushToArgs, reviewStagedCommit, reviewSyncChanges, selectedOf, STAGE_ENV, stagedSignature, stageEnded, stagePress,
  staleAction, STATUS_ARGS, toggle, UPSTREAM_ARGS, verifyCommitPreconditions, withActionNotice, withChanges,
  withError, withFiles, withIncoming, withLockTodo, withLog, withUpstream, withWorktree,
} from '../hooks/lib/explorer'

// The model, the file list it was drawn from, and the active standalone git action (F154).
// A195: the presses on Changes rows waiting for git, and how many were made.
export type ExState = { x: Explorer; files: string[] | null; action?: Action | null; staging?: StagePress[]; presses?: number
  readingSince?: number | null }   // A304: the git read (gitGen) under way began then: the timer starts no other
export const EX0: ExState = { x: EMPTY, files: null, action: null }

const git = (args: string[], then: Then, o?: { env?: Record<string, string>; timeoutMs?: number }): Effect =>
  ({ kind: 'git', args, then, quiet: !o?.timeoutMs, ...o })
// F154: a write or remote action: no credential prompt waits unseen, and a remote has its time
const ACT = { env: ACTION_ENV, timeoutMs: ACTION_TIMEOUT_MS }
const setX = (s: State, f: (x: Explorer) => Explorer): State => ({ ...s, explorer: { ...s.explorer, x: f(s.explorer.x) } })
const why = (name: string, r: RunResult) =>
  (r.err === NO_GIT ? NO_GIT : `git ${name} failed: ${withLockTodo(r.err.trim()) || r.out.trim() || 'exit ' + r.code}`)
// A second failure joins the first, said once.
const addError = (x: Explorer, e: string) => withError(x, x.error && x.error !== e ? `${x.error}; ${e}` : e)

// F261: the terminal host's Git snapshot. Explorer keeps commits, incoming, upstream,
// worktree and the one confirm. This record is only identity, the head/branch notice,
// and fetch metadata. The read poll never fetches.
const ascii = (t: string) => t.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, 180)
const shortErr = (r: RunResult) => ascii(r.err.trim() || r.out.trim() || 'exit ' + r.code)
const cacheSkipped = (r: RunResult) => r.code === 0 || r.err === 'read only (--once)'
const liveGen = (gen: number, s: State) => s.gitGen === gen

export function gitVerb(args: string[]): string {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '-c') { i++; continue }
    if (a.startsWith('-')) continue
    return a
  }
  return ''
}
export const isNetworkGit = (args: string[]) => gitVerb(args) === 'fetch' || gitVerb(args) === 'pull' || gitVerb(args) === 'push'

type CacheRow = { seen: { branch: string; head: string } | null; lastFetchAt: number | null; autoFetch: boolean }
const cacheText = (s: State, patch?: Partial<Pick<CacheRow, 'lastFetchAt' | 'autoFetch'>>): string => JSON.stringify({
  seen: s.gitSeen ? { branch: s.gitSeen.branch, head: s.gitSeen.head } : null,
  lastFetchAt: patch && 'lastFetchAt' in patch ? patch.lastFetchAt ?? null : s.gitActivity.lastFetchAt,
  autoFetch: patch && 'autoFetch' in patch ? patch.autoFetch === true : s.gitActivity.autoFetch,
} satisfies CacheRow)
const cacheWrite = (body: string, then: Then): Effect => ({ kind: 'git-cache', op: 'write', body, then })
const cacheRead = (then: Then): Effect => ({ kind: 'git-cache', op: 'read', then })

function parseCache(out: string): CacheRow | null {
  if (!out.trim()) return null
  try {
    const v = JSON.parse(out) as Partial<CacheRow> & { seen?: { branch?: string; head?: string } | null }
    if (!v || typeof v !== 'object') return null
    const seen = v.seen && typeof v.seen.branch === 'string' && typeof v.seen.head === 'string'
      ? { branch: v.seen.branch, head: v.seen.head } : null
    return { seen, lastFetchAt: typeof v.lastFetchAt === 'number' ? v.lastFetchAt : null, autoFetch: v.autoFetch === true }
  } catch { return null }
}

function failRead(s: State, err: string): State {
  return {
    ...s,
    gitActivity: { ...s.gitActivity, readError: ascii(err) },
    explorer: { ...s.explorer, readingSince: null, x: logFailed({ ...s.explorer.x, upstream: null, incoming: null, worktree: null }, err) },
  }
}
// The timer came while a read was under way: it goes on, and Commits says why there is no list yet.
export const gitStillReading = (s: State, now: number): State => (now - (s.explorer.readingSince ?? now) < 5000 ? s : setX(s, logSlow))

// A195: a status read that a stage ran beside may be from before it: only the queue's own read then counts.
type StatusRead = RunResult & { mark?: number }
const stageMark = (s: State) => (s.explorer.staging?.length ? -1 : s.explorer.presses ?? 0)
const isBeforeStage = (s: State, mark: number | undefined) => mark !== (s.explorer.presses ?? 0)

function publishRead(
  s: State, gen: number, root: string, branch: string, head: string, descends: boolean | null,
  lg: RunResult, st: StatusRead, up: RunResult, ct: RunResult | null, inc: RunResult | null,
): State | Step {
  if (!liveGen(gen, s)) return s
  const seen = s.gitSeen
  const observed = observeGitActivity(s.gitActivity, { root, branch, head, descendsFromSeen: descends, error: null }, seen)
  const emptyLog = lg.code !== 0 && head === '' && lg.code === 128
  const bits = [
    lg.code !== 0 && !emptyLog ? shortErr(lg) : '',
    st.code !== 0 ? shortErr(st) : '',
    up.code !== 0 && up.code !== 128 ? shortErr(up) : '',
    ct && ct.code !== 0 ? shortErr(ct) : '',
    ct && ct.code === 0 && !parseCount(ct.out) ? 'git counts not checked' : '',
    inc && inc.code !== 0 ? shortErr(inc) : '',
  ].filter(Boolean)
  let x = s.explorer.x
  x = lg.code === 0 || emptyLog ? withLog(x, lg.code === 0 ? lg.out : '') : logFailed({ ...x, changes: {} }, shortErr(lg))
  if (!isBeforeStage(s, st.mark)) x = st.code === 0 ? withWorktree(x, parseStatus(st.out)) : { ...x, worktree: null }
  if (up.code === 128) x = withUpstream(x, null, null)
  else if (up.code !== 0) x = { ...x, upstream: null, incoming: null }
  else {
    x = withUpstream(x, up.out.trim(), ct && ct.code === 0 ? ct.out : null)
    x = inc && inc.code === 0 ? withIncoming(x, inc.out) : { ...x, incoming: null }
  }
  const activity: GitActivity = { ...observed, readError: bits.join('; ') || null }
  let next: State = { ...s, gitActivity: activity, explorer: { ...s.explorer, readingSince: null, x } }
  if (!seen && branch && head) {
    next = { ...next, gitSeen: { branch, head } }
    return {
      state: next,
      effects: [cacheWrite(cacheText(next), r => cur => {
        if (!liveGen(gen, cur)) return cur
        if (!cacheSkipped(r)) return { ...cur, gitActivity: { ...cur.gitActivity, readError: 'Seen state not saved' } }
        return cur
      })],
    }
  }
  return next
}

function finishRead(
  gen: number, retry: boolean, root: string, branch: string, head: string,
  lg: RunResult, st: StatusRead, up: RunResult, ct: RunResult | null, inc: RunResult | null,
): (s: State) => State | Step {
  return s => {
    if (!liveGen(gen, s)) return s
    return {
      state: s, effects: [git(BRANCH_ARGS, br2 => s8 => {
        if (!liveGen(gen, s8)) return s8
        return {
          state: s8, effects: [git(HEAD_ARGS, hd2 => s9 => {
            if (!liveGen(gen, s9)) return s9
            const b2 = br2.code === 0 ? (br2.out.trim() || 'HEAD') : null
            const h2 = hd2.code === 0 ? hd2.out.trim() : hd2.code === 128 ? '' : null
            if (b2 === null || h2 === null || b2 !== branch || h2 !== head) {
              if (!retry) return { state: s9, effects: [readLoop(gen, true)] }
              return failRead(s9, 'Not checked (checkout moved during read)')
            }
            const seen = s9.gitSeen
            if (!seen || !seen.head || (seen.branch === branch && seen.head === head)) return publishRead(s9, gen, root, branch, head, null, lg, st, up, ct, inc)
            return {
              state: s9, effects: [git(['merge-base', '--is-ancestor', seen.head, 'HEAD'], an => s10 => {
                if (!liveGen(gen, s10)) return s10
                const now = s10.gitSeen
                if (!now || (now.branch === branch && now.head === head)) return publishRead(s10, gen, root, branch, head, null, lg, st, up, ct, inc)
                const descends = now.branch === seen.branch && now.head === seen.head ? (an.code === 0 ? true : an.code === 1 ? false : null) : null
                return publishRead(s10, gen, root, branch, head, descends, lg, st, up, ct, inc)
              })],
            }
          })],
        }
      })],
    }
  }
}

function readLoop(gen: number, retry: boolean): Effect {
  return git(BRANCH_ARGS, br => s => {
    if (!liveGen(gen, s)) return s
    if (br.code !== 0) return failRead(s, why('branch', br))
    const branch = br.out.trim() || 'HEAD'
    const root = s.gitActivity.root ?? ''
    return {
      state: s, effects: [git(HEAD_ARGS, hd => s2 => {
        if (!liveGen(gen, s2)) return s2
        const head = hd.code === 0 ? hd.out.trim() : hd.code === 128 ? '' : null
        if (head === null) return failRead(s2, why('rev-parse', hd))
        return {
          state: s2, effects: [git(LOG_ARGS, lg => s3 => {
            if (!liveGen(gen, s3)) return s3
            const mark = stageMark(s3)
            return {
              state: s3, effects: [git(STATUS_ARGS, r => s4 => {
                if (!liveGen(gen, s4)) return s4
                const st: StatusRead = { ...r, mark }
                return {
                  state: s4, effects: [git(UPSTREAM_ARGS, up => s5 => {
                    if (!liveGen(gen, s5)) return s5
                    if (up.code !== 0) return finishRead(gen, retry, root, branch, head, lg, st, up, null, null)(s5)
                    return {
                      state: s5, effects: [git(COUNT_ARGS, ct => s6 => {
                        if (!liveGen(gen, s6)) return s6
                        return {
                          state: s6, effects: [git(INCOMING_ARGS, inc => s7 => {
                            if (!liveGen(gen, s7)) return s7
                            return finishRead(gen, retry, root, branch, head, lg, st, up, ct, inc)(s7)
                          })],
                        }
                      })],
                    }
                  })],
                }
              })],
            }
          })],
        }
      })],
    }
  })
}

function onCache(gen: number): Then {
  return r => s => {
    if (!liveGen(gen, s)) return s
    const root = (r.argv[0] || '').trim()
    if (!root) return failRead(s, 'Not checked: not a git repo')
    let next = s
    if (s.gitActivity.root !== root) {
      const stored = r.code === 0 ? parseCache(r.out) : null
      next = {
        ...s,
        gitSeen: stored?.seen ?? null,
        gitActivity: {
          root, branch: null, head: null, headNotice: null, readError: null, fetchError: null,
          lastFetchAt: stored?.lastFetchAt ?? null,
          autoFetch: stored?.autoFetch === true,
        },
        explorer: {
          ...s.explorer,
          x: {
            ...s.explorer.x,
            selected: null, commits: null, logNote: null, incoming: null, upstream: null, worktree: null, changes: {},
            open: s.explorer.x.open.filter(k => !k.startsWith('xc:') && !k.startsWith('xi:')),
          },
        },
      }
    }
    return { state: { ...next, explorer: { ...next.explorer, readingSince: s.now } }, effects: [readLoop(gen, false)] }
  }
}

export function pollGitActivity(s: State): Step {
  const gen = s.gitGen + 1
  // not begun yet: its effect can wait behind others (the runs poll), and the timer may then read first
  return { state: { ...s, gitGen: gen, explorer: { ...s.explorer, readingSince: null } }, effects: [cacheRead(onCache(gen))] }
}

export function markGitSeen(s: State): Step {
  const a = s.gitActivity
  if (!a.root || !a.branch || !a.head) return { state: s, effects: [] }
  const next: State = {
    ...s,
    gitSeen: { branch: a.branch, head: a.head },
    gitActivity: { ...a, headNotice: null, readError: a.readError === 'Seen state not saved' ? null : a.readError },
  }
  return {
    state: next,
    effects: [cacheWrite(cacheText(next), r => cur => cacheSkipped(r) ? cur : { ...cur, gitActivity: { ...cur.gitActivity, readError: 'Seen state not saved' } })],
  }
}

export function setAutoFetch(s: State, enabled: boolean): Step {
  const a = s.gitActivity
  if (!a.root) return { state: s, effects: [] }
  const next: State = { ...s, gitAutoAsk: false, gitActivity: { ...a, autoFetch: enabled, fetchError: null } }
  return {
    state: next,
    effects: [cacheWrite(cacheText(next, { autoFetch: enabled }), r => cur => {
      if (cacheSkipped(r)) return cur
      return { ...cur, gitActivity: { ...cur.gitActivity, autoFetch: !enabled, fetchError: 'Auto-fetch setting not saved' } }
    })],
  }
}

export function openCommitView(s: State, side: 'local' | 'incoming'): Step {
  const item = side === 'local' ? 'xs:commits' : 'xs:incoming'
  let next: State = {
    ...s,
    tab: 'runs',
    commitView: side,
    runsOpen: s.runsOpen.includes('commits') ? s.runsOpen : [...s.runsOpen, 'commits'],
    runsSelected: item,
    gitCursor: null,
    explorer: {
      ...s.explorer,
      x: {
        ...s.explorer.x,
        selected: item,
        open: s.explorer.x.open.includes(item) ? s.explorer.x.open : [...s.explorer.x.open, item],
      },
    },
  }
  const ack = side === 'local' && !!s.gitActivity.root && !!s.gitActivity.branch && !!s.gitActivity.head
  if (ack) {
    next = {
      ...next,
      gitSeen: { branch: s.gitActivity.branch!, head: s.gitActivity.head! },
      gitActivity: { ...s.gitActivity, headNotice: null, readError: s.gitActivity.readError === 'Seen state not saved' ? null : s.gitActivity.readError },
    }
  }
  const polled = pollGitActivity(next)
  const effects: Effect[] = []
  if (s.tab !== 'runs') effects.push({ kind: 'poll', what: 'runs' })
  effects.push(...polled.effects)
  if (ack) effects.push(cacheWrite(cacheText(polled.state), r => cur => cacheSkipped(r) ? cur : { ...cur, gitActivity: { ...cur.gitActivity, readError: 'Seen state not saved' } }))
  return { state: polled.state, effects }
}

const FETCH_GAP = 300_000
export function backgroundFetchStep(s: State, now: number, attemptAt: number): Effect | null {
  const a = s.gitActivity
  if (!a.autoFetch || !a.root || s.explorer.action || isActionRunning(s.explorer.action)) return null
  if (now - Math.max(a.lastFetchAt ?? -Infinity, attemptAt) < FETCH_GAP) return null
  const root = a.root
  return git(['fetch', '--prune'], r => cur => {
    if (cur.gitActivity.root !== root) return cur
    const ok = r.code === 0 && !/^timed out after /.test(r.err)
    const stamped: State = ok
      ? { ...cur, gitActivity: { ...cur.gitActivity, lastFetchAt: cur.now, fetchError: null } }
      : { ...cur, gitActivity: { ...cur.gitActivity, fetchError: shortErr(r) || 'fetch failed' } }
    const polled = pollGitActivity(stamped)
    const effects = [...polled.effects]
    if (ok) effects.push(cacheWrite(cacheText(polled.state, { lastFetchAt: stamped.gitActivity.lastFetchAt }), wr => wcur => {
      if (cacheSkipped(wr) || wcur.gitActivity.root !== root) return wcur
      return { ...wcur, gitActivity: { ...wcur.gitActivity, fetchError: 'Fetch succeeded; last fetch time not saved' } }
    }))
    return { state: polled.state, effects }
  }, ACT)
}

export function commitsFocused(s: State): boolean {
  if (s.tab !== 'runs') return false
  const cur = s.runsSelected ?? ''
  return cur === 'head:commits' || cur.startsWith('xs:') || cur.startsWith('xc:') || cur.startsWith('xi:')
}

export function commitCursorItems(s: State): string[] {
  if (!s.runsOpen.includes('commits')) return []
  const side = s.commitView
  const out: string[] = []
  for (const l of commitLines(s.explorer.x, Math.max(20, s.cols), s.team)) {
    if (!l.item) continue
    if (l.item === 'xs:commits' || l.item === 'xs:incoming') { out.push(l.item); continue }
    if (side === 'local' && l.item.startsWith('xc:')) out.push(l.item)
    if (side === 'incoming' && l.item.startsWith('xi:')) out.push(l.item)
  }
  return out
}

export function commitItemStep(s: State, id: string): Step {
  if (id === 'xs:commits' && s.commitView !== 'local') return openCommitView(s, 'local')
  if (id === 'xs:incoming' && s.commitView !== 'incoming') return openCommitView(s, 'incoming')
  const x0 = { ...s.explorer.x, selected: id }
  const t = toggle(x0, id)
  const state = setX({ ...s, runsSelected: id }, () => t.x)
  const effects: Effect[] = []
  if (t.need.sha) effects.push(git(changeArgs(t.need.sha), changesThen(t.need.sha)))
  if (t.need.files) {
    const files = s.explorer.files
    if (files) return { state: setX(state, y => withFiles(y, files)), effects }
    effects.push(git(LS_ARGS, filesThen))
  }
  return { state, effects }
}

const withStatus = (x: Explorer, r: RunResult): Explorer => (r.code !== 0 ? addError(x, why('status', r)) : withWorktree(x, parseStatus(r.out)))
const statusThen = (mark: number): Then => r => s => (isBeforeStage(s, mark) ? s : setX(s, x => withStatus(x, r)))

// A195: one stage or unstage at a time (git locks the index): run it, read the status, then the next press.
const runStage = (p: StagePress): Effect => git(p.args, r => s => {
  const { x, queue } = stageEnded(s.explorer.x, s.explorer.staging ?? [], r.code === 0 ? null : why(p.name, r), s.explorer.presses ?? 0)
  return {
    state: { ...s, explorer: { ...s.explorer, x: r.code === 0 ? withActionNotice(x, null) : x, staging: queue } },
    effects: [git(STATUS_ARGS, st => s2 => {
      const staging = (s2.explorer.staging ?? []).slice(1)
      const read = setX(s2, y => withStatus(y, st))
      const next: State = { ...read, explorer: { ...read.explorer, staging } }
      if (staging[0]) return { state: next, effects: [runStage(staging[0])] }
      return next.toast?.startsWith(NOT_CLOSED) ? { ...next, toast: null } : next
    })],
  }
}, { env: STAGE_ENV })

const NOT_CLOSED = '■ not closed:'
// Quit; while presses on Changes rows wait it only says so, as closing would drop them. A quit with that line on the screen closes.
export function quitBoard(s: State): Step {
  const n = s.explorer.staging?.length ?? 0
  if (!n || s.toast?.startsWith(NOT_CLOSED)) return { state: { ...s, quit: true }, effects: [{ kind: 'quit' }] }
  return { state: { ...s, toast: `${NOT_CLOSED} ${n} stage/unstage still to finish - again closes it now` }, effects: [] }
}

// A303: an abort is named as such, not as the merge it ends
const runningName = (a: Action) => (a.args.at(-1) === '--abort' ? a.args.join(' ') : a.kind)
const STAGES_RUN = '■ stage/unstage is still running - one moment'
function pressRow(s: State, row: string): Step {
  if (isActionRunning(s.explorer.action)) return { state: { ...s, toast: `■ git ${runningName(s.explorer.action!)} is still running` }, effects: [] }
  const queue = s.explorer.staging ?? [], presses = (s.explorer.presses ?? 0) + 1
  const staging = stagePress(s.explorer.x, row, queue, presses)
  if (staging === queue) return { state: s, effects: [] }
  return { state: { ...s, explorer: { ...s.explorer, presses, staging } }, effects: !queue.length && staging[0] ? [runStage(staging[0])] : [] }
}

const filesThen: Then = r => s => {
  if (r.code !== 0) return setX(s, x => withError(x, why('ls-files', r)))
  const files = parseFiles(r.out)
  return { ...s, explorer: { ...s.explorer, files, x: withError(withFiles(s.explorer.x, files), null) } }
}
const logThen: Then = r => s => setX(s, x => (r.code !== 0 ? addError(x, why('log', r)) : withLog(x, r.out)))
const changesThen = (sha: string): Then => r => s => setX(s, x => (r.code !== 0 ? addError(x, why('log', r)) : withChanges(x, sha, r.out)))

// F103: the upstream: exit 128 is none, another failure leaves it unread; known, its ahead/behind and incoming commits follow.
const countThen = (name: string): Then => r => s => setX(s, x => withUpstream(x, name, r.code === 0 ? r.out : null))
const incomingThen: Then = r => s => (r.code === 0 ? setX(s, x => withIncoming(x, r.out)) : s)
const upstreamThen: Then = r => s => {
  if (r.code === 128) return setX(s, x => withUpstream(x, null, null))
  if (r.code !== 0) return setX(s, x => ({ ...x, upstream: null, incoming: null }))   // unread: no stale arrows drawn
  return { state: s, effects: [git(COUNT_ARGS, countThen(r.out.trim())), git(INCOMING_ARGS, incomingThen)] }
}

// Entering the tab and r: the file list and the log read again; open commits' files too.
export function enterExplorer(s: State): Step {
  const shas = Object.keys(s.explorer.x.changes).filter(isSha)
  return { state: s, effects: [git(STATUS_ARGS, statusThen(stageMark(s))), git(LS_ARGS, filesThen), git(LOG_ARGS, logThen), git(UPSTREAM_ARGS, upstreamThen),
    ...shas.map(sha => git(changeArgs(sha), changesThen(sha)))] }
}

// --- F154 / F151 / F152 / F153 / F155 / F156: standalone Explorer action parity ---

// F273: on Workflows the commit under the marker is the one acted on (a revert's), with the list it was in.
// A row that is gone or folded away holds no marker.
type Marker = Pick<Explorer, 'selected' | 'commits'>
const markerOf = (s: State): Marker =>
  ({ selected: s.tab === 'runs' ? commitCursorItems(s).find(i => i === s.runsSelected) ?? null : selectedOf(s.explorer.x, 'commits'), commits: s.explorer.x.commits })

export function planExplorerAction(
  s: State,
  kind: ActionKind,
  here: Here,
  opts?: { delegate?: ExplorerAiDelegate | null; diff?: string; instructions?: string; marker?: Marker }
): State {
  if (isActionRunning(s.explorer.action)) {
    const msg = `■ git ${runningName(s.explorer.action!)} is still running`
    return { ...s, toast: msg, explorer: { ...s.explorer, x: withActionNotice(s.explorer.x, msg) } }
  }
  const x = { ...s.explorer.x, ...(opts?.marker ?? markerOf(s)) }
  const p = planAction(x, kind, here)
  if ('refused' in p) {
    const msg = '■ ' + p.refused
    return { ...s, toast: msg, explorer: { ...s.explorer, action: null, x: withActionNotice(s.explorer.x, msg) } }
  }
  let action: Action = p.action
  if (kind === 'commit') {
    const diff = opts?.diff ?? ''
    const aiReview = reviewStagedCommit(x, {
      diff,
      instructions: opts?.instructions,
      ticketId: here.activeTicket,
      delegate: opts?.delegate,
    })
    const message = aiReview.draftMessage ?? action.message ?? ''
    action = {
      ...action,
      message,
      args: ACTION_ARGS.commit(message),
      stagedSig: stagedSignature(x.worktree, diff),
      aiReview,
    }
  } else if (kind === 'pull' || kind === 'push' || kind === 'sync') {
    const aiReview = reviewSyncChanges(x, kind, {
      outgoingRaw: here.outgoing,
      diff: opts?.diff,
      delegate: opts?.delegate,
    })
    action = { ...action, aiReview }
  }
  return { ...s, toast: null, explorer: { ...s.explorer, action } }
}

export function pickExplorerBranch(s: State, branch: string): State {
  const a = s.explorer.action
  if (!a) return s
  return { ...s, explorer: { ...s.explorer, action: pickBranch(a, branch) } }
}

export function editExplorerCommitMessage(s: State, message: string): State {
  const a = s.explorer.action
  if (!a || a.kind !== 'commit') return s
  const trimmed = message.trim()
  return {
    ...s,
    explorer: {
      ...s.explorer,
      action: { ...a, message, args: trimmed ? ACTION_ARGS.commit(trimmed) : [], result: null },
    },
  }
}

// F156: each piece of output on the running confirm it belongs to (its start stamp), as it comes
const outputTo = (plan: Action) => (stream: 'stdout' | 'stderr', text: string) => (cur: State): State => {
  const a = cur.explorer.action
  if (!a || a.runState?.startedAt !== plan.runState?.startedAt) return cur
  return { ...cur, explorer: { ...cur.explorer, action: appendActionOutput(a, stream, text) } }
}

const actionDoneThen = (plan: Action): Then => r => cur => {
  // only the host's own time limit is a timeout; a spawn that failed (-1 with its reason) ran nothing
  const timedOut = /^timed out after /.test(r.err)
  const finished = finishActionRun(plan, { code: r.code, out: r.out, err: r.err, timedOut }, cur.now)
  if (r.code === 0 && !timedOut) {
    const firstLine = (r.out.trim() || r.err.trim()).split(/\r?\n/)[0] || 'done'
    const msg = `✓ git ${plan.args.join(' ')}: ${firstLine}`
    let next: State = {
      ...cur,
      toast: msg,
      explorer: { ...cur.explorer, action: null, x: withActionNotice(cur.explorer.x, msg) },
    }
    const extra: Effect[] = []
    if (plan.kind === 'fetch') {
      next = { ...next, gitActivity: { ...next.gitActivity, lastFetchAt: cur.now, fetchError: null } }
      extra.push(cacheWrite(cacheText(next), r2 => wcur => cacheSkipped(r2) || wcur.gitActivity.root !== next.gitActivity.root ? wcur
        : { ...wcur, gitActivity: { ...wcur.gitActivity, fetchError: 'Fetch succeeded; last fetch time not saved' } }))
    }
    const reload = enterExplorer(next)
    const polled = pollGitActivity(reload.state)
    return { state: polled.state, effects: [...reload.effects, ...polled.effects, ...extra] }
  }
  const combined = [r.err, r.out].filter(Boolean).join('\n')
  const isConflict = (plan.kind === 'merge' || plan.kind === 'revert' || plan.kind === 'pull' || plan.kind === 'sync') && /CONFLICT/i.test(combined)
  const errMsg = finished.result ?? why(plan.kind, r)
  const updatedAction: Action = isConflict ? { ...finished, conflictAi: true } : finished
  let next: State = {
    ...cur,
    toast: '■ ' + errMsg,
    explorer: {
      ...cur.explorer,
      action: updatedAction,
      x: addError(withActionNotice(cur.explorer.x, errMsg), errMsg),
    },
  }
  if (plan.kind === 'fetch') next = { ...next, gitActivity: { ...next.gitActivity, fetchError: shortErr(r) || 'fetch failed' } }
  const reload = enterExplorer(next)
  const polled = pollGitActivity(reload.state)
  return { state: polled.state, effects: [...reload.effects, ...polled.effects] }
}

export function executeExplorerAction(
  s: State,
  currentHead: { branch: string; sha?: string; head?: string; dirty?: number | boolean } | null,
  opts?: { currentWorktree?: WorkTreeFile[] | null; currentDiff?: string }
): Step {
  const plan = s.explorer.action
  if (!plan) return { state: s, effects: [] }
  if (isActionRunning(plan)) {
    return { state: { ...s, toast: `■ git ${plan.kind} is already running` }, effects: [] }
  }
  if (plan.kind === 'switch') {
    const swErr = canRunSwitch(plan)
    if (swErr) {
      return {
        state: { ...s, toast: '■ ' + swErr, explorer: { ...s.explorer, action: { ...plan, result: swErr } } },
        effects: [],
      }
    }
  }
  if (plan.kind === 'commit') {
    if (!plan.message?.trim() || !plan.args.length) {
      const msgErr = 'commit message cannot be empty.'
      return {
        state: { ...s, toast: '■ ' + msgErr, explorer: { ...s.explorer, action: { ...plan, result: msgErr } } },
        effects: [],
      }
    }
    const headSha = currentHead ? (currentHead.sha ?? currentHead.head ?? '') : null
    const branchName = currentHead ? currentHead.branch : null
    const wt = opts?.currentWorktree !== undefined ? opts.currentWorktree : s.explorer.x.worktree
    const commitErr = verifyCommitPreconditions(plan, headSha, branchName, wt, opts?.currentDiff ?? '')
    if (commitErr) {
      return {
        state: { ...s, toast: `■ ${commitErr}`, explorer: { ...s.explorer, action: null, x: withActionNotice(s.explorer.x, '■ ' + commitErr) } },
        effects: [],
      }
    }
  }
  const stale = staleAction(plan, currentHead)
  if (stale) {
    return {
      state: { ...s, toast: `■ ${stale} - nothing run`, explorer: { ...s.explorer, action: null, x: withActionNotice(s.explorer.x, `■ ${stale} - nothing run`) } },
      effects: [],
    }
  }
  if (!plan.args.length) {
    return { state: { ...s, toast: '■ pick a branch first' }, effects: [] }
  }
  const runningPlan = beginActionRun(plan, s.now)
  const nextState: State = { ...s, explorer: { ...s.explorer, action: runningPlan } }
  return { state: nextState, effects: [{ ...git(runningPlan.args, actionDoneThen(runningPlan), ACT), stream: outputTo(runningPlan) } as Effect] }
}

export function abortExplorerConflict(s: State): Step {
  const plan = s.explorer.action
  // A303: never beside a stage; while it runs the confirm counts as running, so no press starts one
  if (s.explorer.staging?.length) return { state: { ...s, toast: STAGES_RUN }, effects: [] }
  const args = abortConflictArgs(plan?.kind ?? 'merge')
  const held: State = plan ? { ...s, explorer: { ...s.explorer, action: { ...plan, args, runState: { status: 'running', startedAt: s.now } } } } : s
  const then: Then = r => cur => {
    if (r.code !== 0) {
      const msg = why(args[0] ?? 'abort', r)
      return {
        ...cur,
        toast: '■ ' + msg,
        explorer: { ...cur.explorer, action: plan, x: addError(withActionNotice(cur.explorer.x, msg), msg) },
      }
    }
    const msg = `✓ git ${args.join(' ')}: aborted`
    const next: State = {
      ...cur,
      toast: msg,
      explorer: { ...cur.explorer, action: null, x: withActionNotice(withError(cur.explorer.x, null), msg) },
    }
    const reload = enterExplorer(next)
    return { state: reload.state, effects: reload.effects }
  }
  return { state: held, effects: [git(args, then, ACT)] }
}

// F154: Run - what the plan stands on read again from git (branch, HEAD, tracked changes; a
// commit's stage and diff too), then the plan run only if it still stands. While the reads run
// the confirm counts as running: a second press dispatches nothing.
export function confirmExplorerAction(s: State): Step {
  const plan = s.explorer.action
  if (!plan || isActionRunning(plan)) return { state: s, effects: [] }
  if (s.explorer.staging?.length) return { state: { ...s, toast: STAGES_RUN }, effects: [] }
  if (plan.args.at(-1) === '--abort') return abortExplorerConflict(s)
  if (!plan.args.length) return { state: { ...s, toast: '■ pick a branch first' }, effects: [] }
  // F156: a confirm whose action already ran (failed or uncertain) is never run again as it stands:
  // the repository is read again by opening the action anew
  if (plan.runState) return { state: { ...s, toast: `■ git ${plan.kind} already ran - Esc, then open it again to read the repository afresh` }, effects: [] }
  const asked = plan
  const held: State = { ...s, explorer: { ...s.explorer, action: { ...plan, runState: { status: 'running', startedAt: s.now } } } }
  // the plan as it was, back for the decision (or refused with why a read failed)
  const back = (cur: State): State => ({ ...cur, explorer: { ...cur.explorer, action: cur.explorer.action ? asked : null } })
  const failed = (name: string, r: RunResult) => (cur: State): State => {
    const msg = `■ ${why(name, r)} - nothing run`
    return { ...cur, toast: msg, explorer: { ...cur.explorer, action: null, x: withActionNotice(cur.explorer.x, msg) } }
  }
  const then: Then = br => s1 => {
    if (br.code !== 0) return failed('branch', br)(s1)
    const branch = br.out.trim() || 'HEAD'
    return { state: s1, effects: [git(HEAD_ARGS, hd => s2 => {
      const sha = hd.code === 0 ? hd.out.trim() : ''
      return { state: s2, effects: [git(DIRTY_ARGS, dt => s3 => {
        if (dt.code !== 0) return failed('status', dt)(s3)
        const here = { branch, sha, dirty: dt.out.split(/\r?\n/).filter(Boolean).length }
        if (asked.kind !== 'commit') return executeExplorerAction(back(s3), here)
        return { state: s3, effects: [git(STATUS_ARGS, st => s4 => {
          if (st.code !== 0) return failed('status', st)(s4)
          return { state: s4, effects: [git(DIFF_CACHED_ARGS, df => s5 => {
            if (df.code !== 0) return failed('diff', df)(s5)
            return executeExplorerAction(back(s5), here, { currentWorktree: parseStatus(st.out), currentDiff: df.out })
          })] }
        })] }
      })] }
    })] }
  }
  return { state: held, effects: [git(BRANCH_ARGS, then)] }
}

// F154: a merge, revert, cherry-pick or rebase stopped part way - the pane finds its marker in the
// git dir; here (no file reads in the model) git says whether the marker ref exists, one at a time.
export const IN_PROGRESS_REFS = ['MERGE_HEAD', 'REVERT_HEAD', 'CHERRY_PICK_HEAD', 'REBASE_HEAD']
function readInProgress(i: number, done: (marker: string | null) => (s: State) => State | Step): Effect {
  const ref = IN_PROGRESS_REFS[i]!
  return git(['rev-parse', '-q', '--verify', ref], r => s => (r.code === 0 ? done(ref)(s)
    : i + 1 < IN_PROGRESS_REFS.length ? { state: s, effects: [readInProgress(i + 1, done)] } : done(null)(s)))
}

// A key: what the plan needs read now (branch, HEAD, tracked changes, an operation in progress,
// branches, the push target and outgoing log, the staged diff), then the plan or its refusal.
function openActionByKey(s: State, kind: ActionKind): Step {
  if (isActionRunning(s.explorer.action)) {
    return { state: { ...s, toast: `■ git ${runningName(s.explorer.action!)} is still running` }, effects: [] }
  }
  if (s.explorer.staging?.length) return { state: { ...s, toast: STAGES_RUN }, effects: [] }
  const marker = markerOf(s)   // at the key press: the marker can move while git is read
  const plan = (here: Here) => (s4: State): State | Step => {
    if (kind === 'merge' || kind === 'switch') {
      return { state: s4, effects: [git(BRANCHES_ARGS, bl => s5 =>
        planExplorerAction(s5, kind, { ...here, branches: bl.code === 0 ? bl.out.split(/\r?\n/).filter(Boolean) : [] }))] }
    }
    if (kind === 'push' && here.branch !== 'HEAD') {
      return { state: s4, effects: [git(pushToArgs(String(here.branch)), pt => s5 => {
        const [remote = '', ref = ''] = pt.code === 0 ? pt.out.trim().split('\t') : []
        return { state: s5, effects: [git(OUTGOING_ARGS, out => s6 =>
          planExplorerAction(s6, kind, { ...here, pushTo: { remote, ref }, outgoing: out.code === 0 ? out.out : undefined }))] }
      })] }
    }
    if (kind === 'commit') {
      return { state: s4, effects: [git(DIFF_CACHED_ARGS, df => s5 => planExplorerAction(s5, kind, here, { diff: df.code === 0 ? df.out : '' }))] }
    }
    return planExplorerAction(s4, kind, here, { marker })
  }
  const thenBranch: Then = brRes => s1 => {
    if (brRes.code !== 0) return setX(s1, x => addError(x, why('branch', brRes)))
    const branch = brRes.out.trim() || 'HEAD'
    return { state: s1, effects: [git(HEAD_ARGS, hdRes => s2 => {
      const head = hdRes.code === 0 ? hdRes.out.trim() : ''
      return { state: s2, effects: [git(DIRTY_ARGS, dtRes => s3 => {
        if (dtRes.code !== 0) return setX(s3, x => addError(x, why('status', dtRes)))
        const here: Here = { branch, head, dirty: dtRes.out.split(/\r?\n/).filter(Boolean).length }
        if (kind === 'fetch') return plan(here)(s3)
        return { state: s3, effects: [readInProgress(0, inProgress => plan({ ...here, inProgress }))] }
      })] }
    })] }
  }
  return { state: s, effects: [git(BRANCH_ARGS, thenBranch)] }
}

export function openGitAction(s: State, kind: ActionKind): Step {
  return openActionByKey(s, kind)
}

const KEY_TO_ACTION: Record<string, ActionKind> = {
  c: 'commit',
  p: 'pull',
  u: 'push',
  m: 'merge',
  b: 'switch',
  f: 'fetch',
  v: 'revert',
}

export function explorerConfirmKey(s: State, k: Key): Step | null {
  const activeAction = s.explorer.action
  if (!activeAction) return null
  const x = s.explorer.x
  if (isActionRunning(activeAction)) {
    return { state: { ...s, toast: `■ git ${runningName(activeAction)} is still running` }, effects: [] }
  }
  if (k.name === 'escape' || k.name === 'n') {
    return { state: { ...s, explorer: { ...s.explorer, action: null } }, effects: [] }
  }
  if (activeAction.conflictAi && activeAction.result) {
    if (k.name === 'a') {   // F115: asks first, as push and merge do
      const action: Action = { ...activeAction, args: abortConflictArgs(activeAction.kind), result: null, conflictAi: false, runState: null, aiReview: null,
        warn: ['The conflict resolutions made so far are lost.'] }
      return { state: { ...s, explorer: { ...s.explorer, action } }, effects: [] }
    }
    if (k.name === 'm') {
      // F153/F154: this app has no Claude session to hand off to - said as blocked, with the
      // prompt to run there; the conflict is left exactly as git left it
      const cp = buildConflictResolutionPlan(x, activeAction)
      const msg = `▲ merge-smith handoff is blocked here (no Claude session) - run in Claude Code: ${cp.prompt}`
      return {
        state: {
          ...s,
          toast: msg,
          explorer: { ...s.explorer, action: null, x: withActionNotice(x, msg) },
        },
        effects: [],
      }
    }
  }
  if (activeAction.pick && activeAction.pick.length > 0 && (k.name === 'return' || k.name === 'enter' || k.name === 'o')) {
    return { state: pickExplorerBranch(s, activeAction.pick[0]!), effects: [] }
  }
  if (k.name === 'y' || k.name === 'return' || k.name === 'enter') return confirmExplorerAction(s)
  return { state: s, effects: [] }
}

export function runsGitKey(s: State, k: Key): Step | null {
  if (!commitsFocused(s) || k.ctrl || k.meta) return null
  const kind = KEY_TO_ACTION[k.name]
  return kind ? openActionByKey(s, kind) : null
}

export function explorerKey(s: State, k: Key): Step {
  const confirmed = explorerConfirmKey(s, k)
  if (confirmed) return confirmed
  const x = s.explorer.x
  const move = (by: number): Step => {
    const to = moveSel(x, by, 'files')
    return { state: to ? setX(s, y => ({ ...y, selected: to })) : s, effects: [] }
  }
  switch (k.name) {
    case 'up': case 'k': return move(-1)
    case 'down': case 'j': return move(1)
    case 'space': {
      const sel = selectedOf(x, 'files')
      return sel.startsWith('xw:') ? pressRow(s, sel.slice(3)) : { state: s, effects: [] }
    }
    case 'return': case 'enter': {
      const t = toggle(x, selectedOf(x, 'files'))
      let state = setX(s, () => t.x)
      if (t.need.stagePath) return pressRow(state, t.need.stagePath)
      const effects: Effect[] = []
      const files = s.explorer.files
      if (t.need.files) {
        if (files) state = setX(state, y => withFiles(y, files))
        else effects.push(git(LS_ARGS, filesThen))
      }
      if (t.need.sha) effects.push(git(changeArgs(t.need.sha), changesThen(t.need.sha)))
      return { state, effects }
    }
    case 'r': {
      const again = enterExplorer(s)
      return { state: s, effects: [{ kind: 'poll', what: 'board' }, { kind: 'poll', what: 'slow' }, ...again.effects] }
    }
    case 'escape': return { state: { ...s, toast: null }, effects: [] }
    default: return { state: s, effects: [] }
  }
}

// B25: every bracketed control is a click target - the same key the keyboard presses.
const btn = (text: string, name: string): Seg => ({ text, color: 'suggestion', action: { kind: 'key', key: { name } } })
const sep: Seg = { text: ' · ', color: 'permission' }

export function actionConfirmSegs(a: Action): Seg[][] {
  const rows: Seg[][] = []
  const statusTag = a.runState?.status === 'running' ? ' (running…)'
    : a.runState?.status === 'uncertain' ? ' (outcome uncertain)' : a.runState?.status === 'failed' ? ` (failed, exit ${a.runState.code ?? '?'})` : ''
  rows.push([
    { text: `git ${a.kind}?${statusTag}`, color: 'suggestion', bold: true },
    { text: '  ' },
    ...(a.conflictAi && a.result && !isActionRunning(a)
      ? [btn('[m /skillator:merge-smith]', 'm'), sep, btn('[a abort]', 'a'), sep, btn('[esc close]', 'escape')]
      : isActionRunning(a) ? []
        : [...(a.args?.length && !a.runState ? [btn('[y run]', 'y'), sep] : []), btn('[n/esc cancel]', 'escape')]),
  ])
  // F156: what git is writing, as it writes it
  if (isActionRunning(a)) for (const l of outputTail(a, 4)) rows.push([{ text: '    ' + clean(l), dim: true }])
  if (a.args?.length) {
    rows.push([{ text: '  runs    ', color: 'permission' }, { text: 'git ' + clean(a.args.join(' ')), color: 'suggestion' }])
  } else if (a.pick?.length) {
    const pick: Seg[] = [{ text: '  pick    ', color: 'permission' }]
    a.pick.forEach((b, i) => {
      if (i) pick.push(sep)
      pick.push({ text: clean(b), color: 'suggestion', action: { kind: 'explorer-branch', branch: b } })
    })
    rows.push(pick)
  }
  if (a.commit) rows.push([{ text: '  commit  ', color: 'permission' }, { text: clean(a.commit), bold: true }])
  rows.push([{ text: '  on      ', color: 'permission' }, { text: clean(a.branch), color: 'warning', bold: true }])
  if (a.message) {
    rows.push([{ text: '  message ', color: 'permission' }, { text: clean(a.message), bold: true }])
  }
  if (a.aiReview) {
    rows.push([{ text: `  review  ${clean(a.aiReview.source)} (${a.aiReview.status})`, color: 'suggestion' }])
    // a warning already listed below is not said twice
    for (const f of (a.aiReview.findings ?? []).filter(f => !a.warn.includes(f)).slice(0, 2)) {
      rows.push([{ text: '    • ' + clean(f), color: 'warning' }])
    }
  }
  for (const w of a.warn) {
    rows.push([{ text: '  ! ' + clean(w), color: 'warning' }])
  }
  if (a.result) {
    rows.push([{ text: '  ■ ' + clean(a.result), color: 'error' }])
  }
  rows.push([])
  return rows
}

const gitBtn = (text: string, action: ActionKind): Seg => ({ text, color: 'suggestion', action: { kind: 'git-action', action } })

// B25: the git actions as buttons, on the Commits section. A click is the action, not the
// Workflows letter (p there still pushes a pending run).
function actionBar(cols: number): Seg[][] {
  const items: [string, ActionKind][] = [['c commit', 'commit'], ['p pull', 'pull'], ['u push', 'push'], ['m merge', 'merge'], ['b switch', 'switch'], ['f fetch', 'fetch'], ['v revert', 'revert']]
  const rows: Seg[][] = []
  let row: Seg[] = [], w = 0
  const push = (seg: Seg, n: number) => {
    const add = (row.length ? 1 : 0) + n
    if (row.length && w + add > cols - 1) { rows.push(row); row = []; w = 0 }
    if (row.length) { row.push({ text: ' ' }); w += 1 }
    row.push(seg); w += n
  }
  push({ text: '[Refresh]', color: 'suggestion', action: { kind: 'git-refresh' } }, 9)
  for (const [label, kind] of items) push(gitBtn(`[${label}]`, kind), label.length + 2)
  if (row.length) rows.push(row)
  return rows
}

export function commitBlock(s: State, sel: string): { key: string; segs: Seg[] }[] {
  const on = s.runsOpen.includes('commits')
  const hk = 'head:commits'
  const out: { key: string; segs: Seg[] }[] = [{
    key: hk,
    segs: [{ text: hk === sel ? '› ' : '  ' }, { text: (on ? '▾' : '▸') + ' Commits', bold: true, inverse: hk === sel, color: 'permission' }],
  }]
  if (!on) return out
  actionBar(s.cols).forEach((segs, i) => out.push({ key: 'git:bar:' + i, segs }))
  const side = s.commitView
  out.push({
    key: 'git:sides',
    segs: [
      { text: 'Local', color: 'suggestion', bold: side === 'local', inverse: side === 'local', action: { kind: 'git-open', side: 'local' } },
      { text: '  ' },
      { text: 'Incoming', color: 'suggestion', bold: side === 'incoming', inverse: side === 'incoming', action: { kind: 'git-open', side: 'incoming' } },
      { text: '  ' },
      { text: '[Auto-fetch ' + (s.gitActivity.autoFetch ? 'on' : 'off') + ']', color: 'suggestion', action: { kind: 'git-auto' } },
    ],
  })
  if (s.gitAutoAsk) {
    const remote = s.explorer.x.upstream && s.explorer.x.upstream !== 'none' ? s.explorer.x.upstream.name : 'remote not checked'
    out.push({ key: 'git:auto:preview', segs: [{ text: 'Fetch only. git fetch --prune. ' + remote + '. every 5 min. No pull.', dim: true }] })
    out.push({
      key: 'git:auto:yn',
      segs: [
        { text: '[Enable auto-fetch]', color: 'suggestion', action: { kind: 'git-auto-yes' } },
        { text: ' ' },
        { text: '[Cancel]', color: 'suggestion', action: { kind: 'key', key: { name: 'n' } } },
      ],
    })
  }
  const lines = commitLines({ ...s.explorer.x, selected: sel }, s.cols - 2, s.team)   // F273: the marker's two columns
  const shaOf = (key: string) => key.split(':')[1] ?? ''
  for (const l of lines) {
    const item = l.item
    const localChange = l.key.startsWith('xch:') && s.explorer.x.open.includes('xc:' + shaOf(l.key))
    const incomingChange = l.key.startsWith('xch:') && s.explorer.x.open.includes('xi:' + shaOf(l.key))
    const show = item === 'xs:commits' || item === 'xs:incoming'
      || (side === 'local' && (!!item?.startsWith('xc:') || localChange || l.key === 'xlog:none'))
      || (side === 'incoming' && (!!item?.startsWith('xi:') || incomingChange || l.key === 'xin:none'))
    if (!show || l.key === 'xerr' || l.key === 'xnotice') continue
    out.push({ key: item ? 'row:' + item : l.key, segs: [{ text: item === sel ? '› ' : '  ' }, ...l.segs.map(g => ({ ...g, text: clean(g.text) }))] })
  }
  if (!s.explorer.x.worktree?.some(f => f.staged !== null)) {
    out.push({ key: 'git:stage', segs: [{ text: '    Stage files in Explorer', dim: true }] })
  }
  return out
}

const stripLead = (t: string) => t.replace(/^[■✗✓▲]\s*/, '').trim()

// Control characters out (git's error text can hold them); the window keeps the selection
// in view and says when lines are left below it.
export function explorerBody(s: State, h: number): Seg[][] {
  // B25: what the toast or the confirm's result already says is not drawn again in the tab
  const said = [s.toast, s.explorer.action?.result].filter((t): t is string => !!t).map(stripLead)
  const isShown = (t: string | null | undefined) => !!t && said.some(x => x.includes(stripLead(t)))
  const x0 = s.explorer.x
  const x = { ...x0, actionNotice: isShown(x0.actionNotice) ? null : x0.actionNotice, error: isShown(x0.error) ? null : x0.error }
  const lines = explorerLines(x, s.cols, s.team, 'files').map(l => ({ ...l, segs: l.segs.map(g => ({ ...g, text: clean(g.text), ...(l.item ? { action: { kind: 'row' as const, area: 'explorer' as const, id: l.item } } : {}) })) }))
  if (lines.length <= h) return lines.map(l => l.segs)
  if (h <= 1) return h ? [lines[0]!.segs] : []
  // A195: what went wrong is drawn above the window, so a long list never scrolls it away
  const fixed = lines.slice(0, Math.min(lines.findIndex(l => l.item), h - 2)), list = lines.slice(fixed.length), room = h - fixed.length
  const top = explorerOffset(list, selectedOf(x, 'files'), 0, room - 1) ?? 0
  const shown = list.slice(top, top + room - 1)
  const segs = [...fixed, ...(top + room - 1 < list.length ? shown : list.slice(-room))].map(l => l.segs)
  return top + room - 1 < list.length ? [...segs, [{ text: '  …', dim: true }]] : segs
}
