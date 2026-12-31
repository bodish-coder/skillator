import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, TextProps } from 'claude-code'
import { clean } from './lib/bandlines'
import { gitBin } from './lib/host'
import {
  abortConflictArgs, ACTION_ENV, ACTION_TIMEOUT_MS, appendActionOutput, beginActionRun, BRANCH_ARGS, BRANCHES_ARGS, buildConflictResolutionPlan, canRunSwitch, changeArgs, CHANGES,
  COUNT_ARGS, DIFF_CACHED_ARGS, EMPTY, explorerLines, explorerOffset, finishActionRun, GIT_DIR_ARGS, GIT_LOCK_ARGS, HEAD_ARGS,
  IN_PROGRESS, INCOMING_ARGS, isActionRunning, LOCK_TODO, LOG_ARGS, logFailed, logSlow, LS_ARGS, MAX_INSTRUCTIONS, modelDelegate, moveSel, NO_GIT, OUTGOING_ARGS,
  OUTGOING_LOG_ARGS, outputTail, parseCount, parseFiles, parseLog, parseStatus, pendingReview, pickBranch, planAction, pushToArgs, reviewStagedCommit,
  reviewStagedCommitAsync, reviewSyncChanges, reviewSyncChangesAsync, selectedOf, STAGE_ENV, stagedSignature, stageEnded, stagePress, staleAction,
  STATUS_ARGS, syncDiffArgs, toggle, UPSTREAM_ARGS, verifyCommitPreconditions, withChanges, withError,
  withFiles, withIncoming, withLockTodo, withLog, withReview, withUpstream, withWorktree, xwItem,
  observeGitActivity,
} from './lib/explorer'
import type { Action, ActionKind, AiReviewResult, Commit, Explorer, GitActivity, Here, ModelAnswer, ModelAsk, Need, StagePress } from './lib/explorer'
import type { Member } from '../types'
import { once, say } from './logtab'
import { tint } from './paint'

// F75: the Explorer tab - the git-tracked files as a tree, the newest commits each
// opening to what it changed (lib/explorer.ts). git ls-files and git log, run by the
// mod's absolute git (A150, host.ts gitBin) in the repo. $.state holds only what is
// drawn (B4); the file list itself stays in this module, read again on entering the
// tab and on r. F103: fetch/pull/push/revert/merge/switch, each only after a confirm drawn in
// place of the tab that names the exact argv run (ACTION_ARGS).

const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const explorerA = atom({ plugin: 'ops-board', key: 'explorer' } as const, EMPTY)
const actionA = atom({ plugin: 'ops-board', key: 'explorer-action' } as const, null)
const tabA = atom({ plugin: 'ops-board', key: 'tab' } as const, 'tickets')
const activityA = atom({ plugin: 'ops-board', key: 'gitActivity' } as const, { root: null, branch: null, head: null, lastFetchAt: null, fetchError: null, readError: null, headNotice: null, autoFetch: false } as GitActivity)
const seenA = atom({ plugin: 'ops-board', key: 'gitSeen' } as const, null as { root: string; branch: string; head: string } | null)
const autoFetchA = atom({ plugin: 'ops-board', key: 'autoFetch' } as const, false)
const commitViewA = atom({ plugin: 'ops-board', key: 'commitView' } as const, 'local' as 'local' | 'incoming')
const runsOpenA = atom({ plugin: 'ops-board', key: 'runsOpen' } as const, ['runs', 'workflows', 'commits'])
const PANE = 'ops-board'          // pane.tsx's PANE_ID (it imports this file)
const PANE_NAME = 'ops board'     // pane.tsx's PANE_TITLE

let files: string[] | null = null          // the last git ls-files, this load
let staging: StagePress[] = []             // A195: the presses on Changes rows: the first runs, the others wait
let presses = 0
let conflictPlan: Action | null = null     // F153: last conflicted action for /skillator:merge-smith handoff or abort
let reading: Promise<void> | null = null
let requested = false
let generation = 0
let autoRunning = false
let autoAttemptAt = -Infinity
const cacheKey = (root: string) => 'git-activity:' + root

// The stamp belongs to the checkout that was fetched. A newer checkout on screen
// keeps its own row; turning auto-fetch off during the fetch is the flag we save.
async function saveFetchStamp($: EngineInterface, root: string, at: number): Promise<void> {
  const activity = await read($, activityA)
  const same = activity.root === root
  let seen: { branch: string; head: string } | null = null
  let auto = false
  if (same) {
    const current = await read($, seenA)
    seen = current?.root === root ? { branch: current.branch, head: current.head } : null
    auto = activity.autoFetch
  } else {
    const stored = await $.store.get(cacheKey(root)).catch(() => undefined) as
      { seen?: { branch: string; head: string } | null; autoFetch?: boolean } | null | undefined
    if (stored === undefined) return
    seen = stored?.seen ?? null
    auto = stored?.autoFetch === true
  }
  await $.store.set(cacheKey(root), { seen, lastFetchAt: at, autoFetch: auto }).catch(() => {
    if (same) void update($, activityA, x => x.root === root ? { ...x, fetchError: 'Fetch succeeded; last fetch time not saved' } : x)
  })
}

export async function readGitActivity($: EngineInterface): Promise<GitActivity> { return read($, activityA) }
export async function readCommitView($: EngineInterface): Promise<'local' | 'incoming'> { return read($, commitViewA) }

async function snapshot($: EngineInterface, retry = false): Promise<void> {
  const gen = ++generation
  const repo = await $.session.repo()
  const root = repo?.root ?? ''
  // no read: nothing of an older one stays on the screen as if it were now
  const failRead = async (why: string) => {
    await update($, activityA, a => ({ ...a, readError: why }))
    await update($, explorerA, x => logFailed({ ...x, upstream: null, incoming: null, worktree: null }, why))
  }
  if (!root) return failRead('Not checked: not a git repo')
  const previous = await read($, activityA)
  let seen = await read($, seenA)
  if (previous.root !== root) {
    const stored = await $.store.get(cacheKey(root)).catch(() => null) as { seen?: { branch: string; head: string }; lastFetchAt?: number; autoFetch?: boolean } | null
    seen = stored?.seen ? { root, ...stored.seen } : null
    await update($, seenA, () => seen)
    await update($, autoFetchA, () => stored?.autoFetch === true)
    await update($, activityA, a => ({ ...a, root, branch: null, head: null, headNotice: null,
      lastFetchAt: stored?.lastFetchAt ?? null, autoFetch: stored?.autoFetch === true, fetchError: null }))
    await update($, explorerA, x => ({ ...x, selected: null, commits: null, logNote: null, incoming: null, upstream: null, worktree: null, refused: [], changes: {},
      open: x.open.filter(k => !k.startsWith('xc:') && !k.startsWith('xi:')) }))
  }
  const branch = await git($, 'branch', BRANCH_ARGS)
  const head = await git($, 'rev-parse', HEAD_ARGS)
  const b = branch.ok ? branch.out.trim() || 'HEAD' : null
  const h = head.ok ? head.out.trim() : head.code === 128 ? '' : null
  if (!branch.ok || h === null) {
    if (gen === generation) await failRead(!branch.ok ? branch.err : (head as { err: string }).err)
    return
  }
  const log = await git($, 'log', LOG_ARGS)
  const mark = staging.length ? -1 : presses   // A195: a status read that a stage ran beside may be from before it
  const st = await git($, 'status', STATUS_ARGS)
  const up = await git($, 'rev-parse', UPSTREAM_ARGS)
  const count = up.ok ? await git($, 'rev-list', COUNT_ARGS) : null
  const inc = up.ok ? await git($, 'log', INCOMING_ARGS) : null
  const branchAgain = await git($, 'branch', BRANCH_ARGS)
  const headAgain = await git($, 'rev-parse', HEAD_ARGS)
  if (gen !== generation) return
  if ((await $.session.repo())?.root !== root) { requested = true; return }
  const againHead = headAgain.ok ? headAgain.out.trim() : headAgain.code === 128 ? '' : null
  if (!branchAgain.ok || againHead === null || (branchAgain.out.trim() || 'HEAD') !== b || againHead !== h) {
    if (!retry) return snapshot($, true)
    return failRead('Not checked (checkout moved during read)')
  }
  // Mark seen can land during the reads above. The seen value from the start of
  // this snapshot would put the notice back; use whatever is stored now.
  const ancestryOf = async (basis: { branch: string; head: string } | null): Promise<boolean | null> => {
    if (!basis || basis.branch !== b || basis.head === h) return null
    const ancestry = await git($, 'merge-base', ['merge-base', '--is-ancestor', basis.head, 'HEAD'])
    return ancestry.ok ? true : ancestry.code === 1 ? false : null
  }
  let live = await read($, seenA)
  if (live?.root !== root) live = null
  let descendsFromSeen = await ancestryOf(live)
  if (gen !== generation || (await $.session.repo())?.root !== root) { requested = true; return }
  const latest = await read($, seenA)
  if (!latest || latest.root !== root) { live = null; descendsFromSeen = null }
  else if (!live || latest.branch !== live.branch || latest.head !== live.head) {
    live = latest
    descendsFromSeen = await ancestryOf(live)
  } else live = latest
  if (gen !== generation || (await $.session.repo())?.root !== root) { requested = true; return }
  seen = live
  const a = await read($, activityA)
  const observed = observeGitActivity(a, { root, branch: b, head: h, descendsFromSeen, error: null }, seen)
  const emptyLog = !log.ok && h === '' && log.code === 128
  await update($, activityA, () => ({ ...observed, readError: [!log.ok && !emptyLog && log.err, log.ok && log.cut && 'git log output truncated', !st.ok && st.err, st.ok && st.cut && 'git status output truncated', !up.ok && up.code !== 128 && up.err,
    count && (!count.ok ? count.err : count.cut || !parseCount(count.out) ? 'git counts not checked' : null),
    inc && (!inc.ok ? inc.err : inc.cut && 'incoming log truncated')].filter(Boolean).join('; ') || null }))
  await update($, explorerA, x => {
    let y = log.ok && !log.cut || emptyLog ? withLog(x, log.ok ? log.out : '') : logFailed({ ...x, changes: {} }, log.ok ? 'its output was truncated' : log.err)
    if (mark === presses) y = st.ok && !st.cut ? withWorktree(y, parseStatus(st.out)) : { ...y, worktree: null }
    y = up.ok ? withUpstream(y, up.out.trim(), count?.ok && !count.cut ? count.out : null)
      : up.code === 128 ? withUpstream(y, null, null) : { ...y, upstream: null, incoming: null }
    y = inc?.ok && !inc.cut ? withIncoming(y, inc.out) : { ...y, incoming: null }
    return y
  })
  if (!seen && b && h) {
    const baseline = { root, branch: b, head: h }
    try {
      await $.store.set(cacheKey(root), { seen: { branch: b, head: h }, lastFetchAt: observed.lastFetchAt, autoFetch: observed.autoFetch })
      await update($, seenA, () => baseline)
    } catch { await update($, activityA, a => ({ ...a, readError: 'Seen state not saved' })) }
  }
}

const SLOW_MS = 5000
// A304: the timer (isTimer) asks for no second read behind one under way: with a slow git those who wait
// for the read (Commits opening) would wait for that one too. A slow or failed read says so in Commits.
export async function pollGitActivity($: EngineInterface, isTimer = false): Promise<void> {
  if (reading) { if (!isTimer) requested = true; return reading }
  const ended = new AbortController()
  void $.clock.sleep(SLOW_MS, { signal: ended.signal }).then(() => update($, explorerA, logSlow)).catch(() => {})
  reading = (async () => { do { requested = false; await snapshot($) } while (requested) })()
  try { await reading }
  catch (e) {
    await update($, explorerA, x => (x.commits ? x : logFailed(x, errText(e)))).catch(() => {})
    throw e
  } finally { ended.abort(); reading = null }
}

export async function markGitSeen($: EngineInterface): Promise<void> {
  const a = await read($, activityA)
  if (!a.root || !a.branch || !a.head) return
  const began = Date.now()
  try {
    await $.store.set(cacheKey(a.root), { seen: { branch: a.branch, head: a.head }, lastFetchAt: a.lastFetchAt, autoFetch: a.autoFetch })
    await update($, seenA, () => ({ root: a.root!, branch: a.branch!, head: a.head! }))
    await update($, activityA, x => ({ ...x, headNotice: null, readError: x.readError === 'Seen state not saved' ? null : x.readError }))
    $.ui.log(`git.seen mark outcome=ok ms=${Date.now() - began}`)
  } catch {
    await update($, activityA, x => ({ ...x, readError: 'Seen state not saved' }))
    $.ui.log(`git.seen mark outcome=error ms=${Date.now() - began}`)
  }
}

export async function openCommitView($: EngineInterface, side: 'local' | 'incoming'): Promise<void> {
  await update($, tabA, () => 'runs')
  await update($, runsOpenA, xs => xs.includes('commits') ? xs : [...xs, 'commits' as const])
  await update($, commitViewA, () => side)
  await pollGitActivity($)
  if (side === 'local') await markGitSeen($)
  await update($, explorerA, x => ({ ...x, selected: side === 'local' ? 'xs:commits' : 'xs:incoming',
    open: x.open.includes(side === 'local' ? 'xs:commits' : 'xs:incoming') ? x.open : [...x.open, side === 'local' ? 'xs:commits' : 'xs:incoming'] }))
  void $.ui.focus({ requestId: PANE, key: side === 'local' ? 'xs:commits' : 'xs:incoming' }).catch(() => {})
}

export async function setAutoFetch($: EngineInterface, enabled: boolean): Promise<void> {
  const a = await read($, activityA)
  if (!a.root) return
  const seen = await read($, seenA)
  const began = Date.now()
  try {
    await $.store.set(cacheKey(a.root), { seen: seen?.root === a.root ? { branch: seen.branch, head: seen.head } : null,
      lastFetchAt: a.lastFetchAt, autoFetch: enabled })
    await update($, autoFetchA, () => enabled)
    await update($, activityA, x => ({ ...x, autoFetch: enabled, fetchError: null }))
    $.ui.log(`git.auto-fetch set outcome=ok ms=${Date.now() - began} enabled=${enabled}`)
  } catch {
    await update($, activityA, x => ({ ...x, fetchError: 'Auto-fetch setting not saved' }))
    $.ui.log(`git.auto-fetch set outcome=error ms=${Date.now() - began} enabled=${enabled}`)
  }
}

export async function backgroundFetch($: EngineInterface): Promise<void> {
  const a = await read($, activityA)
  const now = await $.clock.now()
  if (!a.autoFetch || !a.root || autoRunning || running || await read($, actionA)
    || now - Math.max(a.lastFetchAt ?? -Infinity, autoAttemptAt) < 300_000) return
  if ((await $.session.repo())?.root !== a.root) return
  autoRunning = true
  autoAttemptAt = now
  const began = Date.now()
  try {
    const r = await gitStream($, 'fetch --prune', ['fetch', '--prune'], ACTION_TIMEOUT_MS, ACTION_ENV, async () => {}, a.root)
    const at = await $.clock.now()
    if (r.ok) {
      await update($, activityA, x => x.root === a.root ? { ...x, lastFetchAt: at, fetchError: null } : x)
      await saveFetchStamp($, a.root, at)
    } else await update($, activityA, x => x.root === a.root ? { ...x, fetchError: r.err } : x)
    $.ui.log(`git.action fetch outcome=${r.ok ? 'ok' : 'error'} ms=${Date.now() - began} mode=auto`)
    await pollGitActivity($)
  } finally { autoRunning = false }
}

type Git = { ok: true; out: string; said: string; cut: boolean } | { ok: false; err: string; code: number | null; out?: string; said?: string; timedOut?: boolean }

async function git($: EngineInterface, name: string, args: string[], timeoutMs = 15000, env?: Record<string, string>): Promise<Git> {
  const repo = await $.session.repo()
  if (!repo) return { ok: false, err: 'not a git repo - nothing to explore', code: null }
  const bin = await gitBin($)
  if (!bin) return { ok: false, err: NO_GIT, code: null }
  const t0 = Date.now()
  try {
    const r = await $.process.run([bin, ...args], { cwd: repo.root, timeoutMs, env })
    // both streams: git says CONFLICT on stdout, hints and fatals on stderr
    const said = [r.stderr.trim(), r.stdout.trim()].filter(Boolean).join('\n') || 'exit ' + r.exitCode
    if (r.exitCode !== 0) return { ok: false, err: `git ${name} failed: ${withLockTodo(said)}`, code: r.exitCode, out: r.stdout, said: r.stderr }
    return { ok: true, out: r.stdout, said: r.stderr, cut: r.isStdoutTruncated }
  } catch (e) {
    const said = errText(e)
    if (Date.now() - t0 >= timeoutMs || /timed? ?out/i.test(said))
      return { ok: false, err: await timeoutText($, bin, repo.root, name, timeoutMs), code: null, timedOut: true }
    return { ok: false, err: `git ${name} failed: ${said}`, code: null }
  }
}

// The host kills git at the timeout: a write it was making can leave the index lock behind. A303: the
// lock that is there, by its real path, and what to do; not known: that one may be. Never deleted here.
async function timeoutText($: EngineInterface, bin: string, root: string, name: string, timeoutMs: number): Promise<string> {
  const said = `git ${name} timed out after ${timeoutMs / 1000}s`
  try {
    const r = await $.process.run([bin, ...GIT_LOCK_ARGS], { cwd: root, timeoutMs: 5000 })
    const at = r.stdout.trim()
    if (r.exitCode === 0 && at) {
      const lock = /^([A-Za-z]:)?[\\/]/.test(at) ? at : root + '/' + at
      return await $.fs.exists(lock) ? `${said} - ${lock} is there: ${LOCK_TODO}` : said
    }
  } catch { /* not known */ }
  return `${said} - .git/index.lock may be left; remove it once no git runs`
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const OUT_KEEP = 65536                        // F156: an action's output held for its result line, at most

// F156: a git action, its output streamed piece by piece to `onOut` as git writes it (progress
// included), then how it ended - the same Git result `git` gives. The time limit is the clock's:
// past it the child is killed (leaving the loop kills it) and the outcome is a timeout.
async function gitStream($: EngineInterface, name: string, args: string[], timeoutMs: number, env: Record<string, string>,
  onOut: (stream: 'stdout' | 'stderr', text: string) => Promise<unknown>, expectedRoot?: string): Promise<Git> {
  const repo = await $.session.repo()
  if (!repo) return { ok: false, err: 'not a git repo - nothing to explore', code: null }
  if (expectedRoot !== undefined && repo.root !== expectedRoot) return { ok: false, err: 'checkout changed since the confirm opened', code: null }
  const bin = await gitBin($)
  if (!bin) return { ok: false, err: NO_GIT, code: null }
  const stop = new AbortController()
  let timedOut = false
  let out = '', err = ''
  const late = async (): Promise<Git> => ({ ok: false, err: await timeoutText($, bin, repo.root, name, timeoutMs), code: null, out, said: err, timedOut: true })
  try {
    const child = $.process.spawn({ argv: [bin, ...args], cwd: repo.root, env })
    void $.clock.sleep(timeoutMs, { signal: stop.signal }).then(() => { timedOut = true; void child.return(undefined as never).catch(() => {}) }, () => {})
    let step = await child.next()
    while (!step.done) {
      const c = step.value
      if (c.stream === 'stdout') out = (out + c.text).slice(0, OUT_KEEP)
      else err = (err + c.text).slice(-OUT_KEEP)
      await onOut(c.stream, c.text)
      step = await child.next()
    }
    if (timedOut || !step.value) return await late()
    const end = step.value
    const said = [err.trim(), out.trim()].filter(Boolean).join('\n') || 'exit ' + (end.code ?? end.signal)
    if (end.code !== 0) return { ok: false, err: `git ${name} failed: ${withLockTodo(said)}`, code: end.code, out, said: err }
    return { ok: true, out, said: err, cut: false }
  } catch (e) {
    const said = errText(e)
    if (timedOut || /timed? ?out/i.test(said)) return await late()
    return { ok: false, err: `git ${name} failed: ${said}`, code: null, out, said: err }   // it could not start: nothing ran
  } finally {
    stop.abort()
  }
}

// The file list; a list the host cut short loses its last (partial) name and says so.
async function readFiles($: EngineInterface): Promise<{ list: string[] | null; err: string | null }> {
  const r = await git($, 'ls-files', LS_ARGS)
  if (!r.ok) return { list: null, err: r.err }
  const list = parseFiles(r.out)
  if (r.cut) list.pop()
  files = list
  return { list, err: r.cut ? 'git ls-files: the list was cut by the host - the tree is partial' : null }
}

// Entering the tab, /ops explorer and r: the file list and the log read again; the
// open folders and commits stay, an open commit's files are read again.
export async function enterExplorer($: EngineInterface): Promise<void> {
  const f = await readFiles($)
  if (f.list) await update($, explorerA, x => withFiles(x, f.list!))
  await pollGitActivity($)
  if (f.err) await update($, explorerA, x => withError(x, f.err))
  const x = await read($, explorerA)
  for (const sha of Object.keys(x.changes)) await readChanges($, sha)
}

async function readChanges($: EngineInterface, sha: string) {
  const r = await git($, 'log', changeArgs(sha))
  await update($, explorerA, x => (r.ok ? withChanges(x, sha, r.out) : withError(x, r.err)))
}

// Enter or a click: a section, folder or commit opens or closes; what it then shows is read.
export async function toggleExplorer($: EngineInterface, item: string): Promise<void> {
  let need: Need = { files: false, sha: null }
  await update($, explorerA, x => { const t = toggle(x, item); need = t.need; return t.x })
  if (need.stagePath) await pressRow($, need.stagePath)
  if (need.files) {
    const list = files ?? (await readFiles($)).list
    if (list) await update($, explorerA, x => withFiles(x, list))
  }
  if (need.sha) await readChanges($, need.sha)
}

// A195: one stage or unstage at a time (git locks the index): run it, read the status, then the next press.
async function pressRow($: EngineInterface, row: string): Promise<void> {
  const { root } = await read($, activityA)
  const x = await read($, explorerA)
  if (running) { say($, `■ git ${running} is still running`); return }   // A303: after the reads, so nothing starts between this and the queue
  const n = Math.max(presses, ...(x.refused ?? []).map(r => r.before)) + 1   // the state outlives this module's count
  const isBusy = staging.length > 0, queue = stagePress(x, row, staging, n, root)
  if (queue === staging) return
  presses = n
  staging = queue
  if (isBusy) return
  // the session moved to another checkout: the presses were for the old one, and this tab shows the new one
  const hasMoved = async (at: string | null | undefined) => {
    const repo = await $.session.repo().catch(() => undefined)
    return !!at && repo !== undefined && repo?.root !== at
  }
  let left = -1                                  // the presses not run because it moved; -1: it did not
  try {
    for (let q = staging[0]; q; q = staging[0]) {
      if (await hasMoved(q.root)) { left = staging.length; break }
      const began = Date.now()
      const res = await git($, q.name, q.args, 15000, STAGE_ENV)
        .catch((e): Git => ({ ok: false, err: `git ${q!.name} failed: ${errText(e)}`, code: null }))   // the next press still runs
      $.ui.log(`git.action ${q.name} outcome=${res.ok ? 'ok' : 'error'} ms=${Date.now() - began}`)
      if (!res.ok) say($, stageEnded(EMPTY, staging, res.err, 0).x.refused![0]!.text)   // the line the tab draws: it names the file
      if (await hasMoved(q.root)) { left = staging.length - 1; break }
      const queue = staging, made = presses, error = res.ok ? null : res.err
      staging = stageEnded(EMPTY, queue, error, made).queue
      await update($, explorerA, x => stageEnded(x, queue, error, made).x)
      const st = await git($, 'status', STATUS_ARGS).catch((e): Git => ({ ok: false, err: `git status failed: ${errText(e)}`, code: null }))
      if (await hasMoved(q.root)) { left = staging.length - 1; break }
      if (st.ok && !st.cut) await update($, explorerA, x => withWorktree(x, parseStatus(st.out)))
      else say($, '■ ' + (st.ok ? 'git status output truncated' : st.err) + ' - Changes may be old')
      staging = staging.slice(1)
    }
  } catch (e) {                                  // A303: the board's own state refused an update: the presses that wait are not dropped in silence
    say($, `■ Changes not updated: ${errText(e)} - ${Math.max(0, staging.length - 1)} stage/unstage not run`)
  } finally { staging = [] }
  if (left > 0) say($, `■ checkout changed - ${left} stage/unstage not run`)
  if (left >= 0) await pollGitActivity($)        // after the reset: a press made meanwhile starts its own queue
}

export const isExplorerItem = (el: string) => /^x[sdfciw]:/.test(el)

// The focus ring landing on an item selects it (Tab / shift-Tab).
export async function focusExplorer($: EngineInterface, el: string): Promise<void> {
  await update($, explorerA, x => ({ ...x, selected: el }))
}

// An arrow on the pane: the selection moves one item; the window follows only when the
// item would leave it. undefined: no item that way (the engine scrolls); null: in view.
export async function arrowExplorer($: EngineInterface, by: number, top: number, bodyRows: number, cols: number): Promise<number | null | undefined> {
  const x = await read($, explorerA)
  const to = moveSel(x, by, 'files')
  if (!to) return undefined
  await update($, explorerA, y => ({ ...y, selected: to }))
  void $.ui.focus({ requestId: 'ops-board', key: to }).catch(() => {})   // the ring follows, as on Tickets
  return explorerOffset(explorerLines({ ...x, selected: to }, cols - 3, [], 'files'), to, top, bodyRows, ['tabs', 'gap'])
}

export async function readExplorer($: EngineInterface): Promise<Explorer> {
  return read($, explorerA)
}

// --- F103 / F151 / F152 / F153 / F155 / F156: the git actions, each behind its confirm ---

const lines = (r: Git | null) => (r?.ok ? r.out.split(/\r?\n/).filter(Boolean) : [])

// What a plan stands on: the branch ('HEAD': detached), HEAD's sha ('' before the first commit), tracked changes.
async function readHere($: EngineInterface): Promise<{ branch: string; head: string; dirty: number } | { err: string }> {
  const branch = await git($, 'branch', BRANCH_ARGS)
  const head = await git($, 'rev-parse', HEAD_ARGS)
  const dirty = await git($, 'status', STATUS_ARGS)
  const failed = [branch, dirty, ...(head.ok || head.code === 128 ? [] : [head])].find(r => !r.ok)
  if (failed && !failed.ok) return { err: failed.err }
  return { branch: lines(branch)[0] ?? 'HEAD', head: lines(head)[0] ?? '', dirty: dirty.ok ? parseStatus(dirty.out).length : 0 }
}

// A key: what the plan needs read now (branch, HEAD, tracked changes, branches, upstream,
// git-dir markers, root), then the plan - refused in a toast, or the confirm up, Esc its Cancel.
export async function openAction($: EngineInterface, kind: ActionKind): Promise<void> {
  const pressed = await read($, explorerA)       // F273: the marked commit at the press: the marker can move while git is read
  const curAction = await read($, actionA)
  if (running || isActionRunning(curAction)) { say($, `■ git ${running ?? curAction?.kind ?? 'action'} is still running`); return }
  if (staging.length) { say($, STAGES_RUN); return }
  const here = await readHere($)
  if ('err' in here) { say($, '■ ' + here.err); return }
  const branches = kind === 'merge' || kind === 'switch' ? await git($, 'branch', BRANCHES_ARGS) : null
  // push/pull/sync: the upstream read now, not as last drawn (one set by hand since counts)
  const up = kind === 'push' || kind === 'pull' || kind === 'sync' ? await git($, 'rev-parse', UPSTREAM_ARGS) : null
  const to = kind === 'push' && here.branch !== 'HEAD' ? await git($, 'for-each-ref', pushToArgs(here.branch)) : null
  const gitDir = kind !== 'fetch' ? await git($, 'rev-parse', GIT_DIR_ARGS) : null
  const outgoing = kind === 'push' ? await git($, 'log', OUTGOING_ARGS) : null
  // outgoing only feeds the review: its failure (no upstream, detached HEAD) must not mask the plan's own refusal
  const failed = [branches, to, gitDir].find(r => r && !r.ok)
  if (failed && !failed.ok) { say($, '■ ' + failed.err); return }
  let inProgress: string | null = null
  const dir = lines(gitDir)[0]
  for (const m of IN_PROGRESS) if (dir && !inProgress && await $.fs.exists(dir + '/' + m)) inProgress = m
  const [remote = '', ref = ''] = to?.ok ? to.out.trim().split('\t') : []
  let x = await read($, explorerA)
  if (kind === 'commit' && (!x.worktree || x.worktree.length === 0)) {
    const st = await git($, 'status', STATUS_ARGS)
    if (st.ok) {
      x = withWorktree(x, parseStatus(st.out))
      await update($, explorerA, () => x)
    }
  }
  const upstream = up && !up.ok && up.code === 128 ? 'none' as const : up && up.ok ? (x.upstream && x.upstream !== 'none' ? x.upstream : { name: up.out.trim(), ahead: 0, behind: 0 }) : up ? null : x.upstream
  const activeTicket = here.branch.match(/run\/RUN-\d+-([a-z0-9]+)/i)?.[1]?.toUpperCase()
  const p = planAction({ ...x, upstream, commits: pressed.commits, selected: selectedOf(pressed, 'commits') }, kind, {
    ...here, root: (await $.session.repo())?.root ?? '', branches: lines(branches), inProgress, pushTo: { remote, ref },
    activeTicket, outgoing: outgoing?.ok ? outgoing.out : undefined })
  if ('refused' in p) { say($, '■ ' + p.refused); return }

  let action: Action = { ...p.action, root: (await $.session.repo())?.root ?? '' }
  let review: Review | null = null
  if (kind === 'commit') {
    const diffRes = await git($, 'diff', DIFF_CACHED_ARGS)
    const diff = diffRes.ok ? diffRes.out : ''
    const local = reviewStagedCommit(x, { diff, ticketId: activeTicket })
    action = { ...action, stagedSig: stagedSignature(x.worktree, diff), aiReview: pendingReview(local, 'the session model') }
    review = { kind: 'commit', x, diff, ticketId: activeTicket, root: (await $.session.repo())?.root ?? '' }
  } else if (kind === 'pull' || kind === 'push' || kind === 'sync') {
    // F152: the actual commits and diff each way, read now; a read that fails leaves that side empty, said by the review
    const wantIn = kind !== 'push', wantOut = kind !== 'pull'
    const outLog = wantOut && up?.ok ? await git($, 'log', OUTGOING_LOG_ARGS) : null
    const inDiff = wantIn && up?.ok ? await git($, 'diff', syncDiffArgs('incoming')) : null
    const outDiff = wantOut && up?.ok ? await git($, 'diff', syncDiffArgs('outgoing')) : null
    const diff = [inDiff, outDiff].map(r => (r?.ok ? r.out : '')).filter(Boolean).join('\n')
    const sx: Explorer = { ...x, upstream }
    const opts = { outgoingRaw: outgoing?.ok ? outgoing.out : undefined, outgoingCommits: outLog?.ok ? parseLog(outLog.out) : undefined, diff }
    const local = reviewSyncChanges(sx, kind, opts)
    action = { ...action, aiReview: local.source === 'no-upstream' ? local : pendingReview(local, 'the session model') }
    if (local.source !== 'no-upstream') review = { kind, x: sx, ...opts }
  }

  await update($, actionA, () => action)
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  const first = action.pick?.[0]
  void $.ui.focus({ requestId: PANE, key: first ? 'xb:' + first : action.args.length ? 'xa:go' : 'xa:cancel' }).catch(() => {})
  if (review) void askReview($, action, review).catch(e => { say($, '■ ' + errText(e)) })
}

// --- F151 / F152: the session's own model reviews the real diff (the host delegate) ---

type Review = { kind: 'commit'; x: Explorer; diff: string; ticketId?: string; root: string }
  | { kind: 'pull' | 'push' | 'sync'; x: Explorer; outgoingRaw?: string; outgoingCommits?: Commit[]; diff: string }
let reviewStop: AbortController | null = null   // the review in flight; Cancel, Run or a new confirm cut it

function stopReview(): void {
  reviewStop?.abort()
  reviewStop = null
}

// One model call, as lib/explorer.ts's ModelAsk: $.model.complete through the session's own client.
async function askModel($: EngineInterface, model: string, signal: AbortSignal, req: Parameters<ModelAsk>[0]): Promise<ModelAnswer> {
  const r = await $.model.complete({ model, system: req.system, prompt: req.prompt, schema: req.schema, maxTokens: req.maxTokens, timeoutMs: req.timeoutMs }, { signal })
  if (r.isAnswered) return { isAnswered: true, text: r.text }
  return { isAnswered: false, reason: r.reason, ...('status' in r ? { status: r.status } : {}), ...('error' in r ? { error: String(r.error) } : {}) }
}

// The repo's instruction file, bounded; none read is no instructions.
async function repoInstructions($: EngineInterface, root: string): Promise<string | undefined> {
  if (!root) return undefined
  try { return (await $.fs.read(root + '/CLAUDE.md')).slice(0, MAX_INSTRUCTIONS) } catch { return undefined }
}

async function askReview($: EngineInterface, asked: Action, r: Review): Promise<void> {
  stopReview()
  const stop = new AbortController()
  reviewStop = stop
  let result: AiReviewResult
  try {
    const model = await $.session.model()
    const delegate = modelDelegate(req => askModel($, model, stop.signal, req), model)
    result = r.kind === 'commit'
      ? await reviewStagedCommitAsync(r.x, { diff: r.diff, ticketId: r.ticketId, delegate, repoInstructions: await repoInstructions($, r.root) })
      : await reviewSyncChangesAsync(r.x, r.kind, { outgoingRaw: r.outgoingRaw, outgoingCommits: r.outgoingCommits, diff: r.diff, delegate })
  } catch (e) {
    // no model to ask (the host refused the call): said, never a completed review
    result = { ...(asked.aiReview ?? { findings: [] }), status: 'unavailable', source: 'deterministic-local',
      findings: [...(asked.aiReview?.findings ?? []), `session model unavailable: ${errText(e)}`], error: errText(e) }
  }
  if (stop.signal.aborted) return                // cancelled, run or replaced meanwhile: nothing laid on
  if (reviewStop === stop) reviewStop = null
  // only on the confirm it was asked for, still open and not yet run
  await update($, actionA, a => (a && a.kind === asked.kind && a.head === asked.head && a.stagedSig === asked.stagedSig ? withReview(a, result) : a))
}

const STAGES_RUN = '■ stage/unstage is still running - one moment'
let running: string | null = null          // the action's argv while git runs: one at a time

async function pickAction($: EngineInterface, name: string): Promise<void> {
  await update($, actionA, a => (a ? pickBranch(a, name) : a))
  void $.ui.focus({ requestId: PANE, key: 'xa:go' }).catch(() => {})
}

export async function handoffConflict($: EngineInterface): Promise<void> {
  const a = (await read($, actionA)) ?? conflictPlan
  if (!a) return
  const x = await read($, explorerA)
  const plan = buildConflictResolutionPlan(x, a)
  conflictPlan = null
  await cancelAction($)
  try {
    // A282: run as a command - the host refuses a slash prompt, so this handoff never arrived (B48's rule)
    await $.command.run({ command: 'skillator:merge-smith', args: plan.prompt.replace(/^\S+ /, '') })
    say($, '✓ Sent conflict resolution handoff to /skillator:merge-smith')
  } catch (e) {
    conflictPlan ??= a                      // still to solve: abort and retry stay on the tab
    await update($, explorerA, y => ({ ...y }))
    say($, `■ merge-smith handoff not sent: ${errText(e)} - run in the CLI: ${plan.prompt}`, { timeoutMs: 10000 })
  }
}

// F115: one key never drops a half resolved merge: the banner's abort opens the confirm, its Run aborts
export async function askAbort($: EngineInterface): Promise<void> {
  const a = conflictPlan
  if (!a) return
  if (running) { say($, `■ git ${running} is still running`); return }
  if (staging.length) { say($, STAGES_RUN); return }
  await update($, actionA, () => ({ ...a, args: abortConflictArgs(a.kind), warn: ['The conflict resolutions made so far are lost.'], result: null, conflictAi: false, runState: null, aiReview: null }))
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  void $.ui.focus({ requestId: PANE, key: 'xa:cancel' }).catch(() => {})
}

async function abortConflict($: EngineInterface): Promise<void> {
  const a = (await read($, actionA)) ?? conflictPlan
  if (!a) return
  // A303: never beside a stage or an action; `running` keeps both out until it ended
  if (running) { say($, `■ git ${running} is still running`); return }
  if (staging.length) { say($, STAGES_RUN); return }
  const args = abortConflictArgs(a.kind)
  running = args.join(' ')
  try {
    conflictPlan = null
    await cancelAction($, true)
    const began = Date.now()
    const r = await git($, args.join(' '), args)
    $.ui.log(`git.action abort outcome=${r.ok ? 'ok' : 'error'} ms=${Date.now() - began}`)
    if (r.ok) say($, `✓ git ${args.join(' ')}: aborted`)
    else say($, `■ ${r.err}`)
  } finally { running = null }
  await enterExplorer($)
}

// Run: the argv shown is the argv run (bin aside); git's own words said, a conflict left as git left it.
export async function actionGo($: EngineInterface): Promise<void> {
  if ((await read($, actionA))?.args.at(-1) === '--abort') return once($, 'conflict', 'Aborting…', () => abortConflict($))
  if (running) return                       // a second Run press, or one while git runs
  if (staging.length) { say($, STAGES_RUN); return }
  running = '…'
  try {
    const a = await read($, actionA)
    if (!a || !a.args.length || isActionRunning(a)) return
    if (a.kind === 'switch') {
      const switchErr = canRunSwitch(a)
      if (switchErr) {
        await cancelAction($)
        say($, `■ ${switchErr} - nothing run`)
        return
      }
    }
    // F156: the confirm stays up as the action's lifecycle - running, its output as it comes - and goes when it ends
    stopReview()
    const started = beginActionRun(a)
    await update($, actionA, cur => (cur ? { ...cur, runState: started.runState } : cur))
    const refuse = async (why: string) => { await cancelAction($); say($, `■ ${why} - nothing run`) }
    // the plan as shown still stands: nothing moved while the confirm was up
    const here = await readHere($)
    const root = (await $.session.repo())?.root ?? ''
    const why = a.root !== undefined && root !== a.root ? 'checkout changed since the confirm opened' : 'err' in here ? here.err : staleAction(a, here)
    if (why || 'err' in here) { await refuse(why ?? ''); return }
    if (a.kind === 'commit' && a.stagedSig) {
      // F151: the stage as reviewed, read again; a read that fails is no proof it still stands
      const st = await git($, 'status', STATUS_ARGS)
      const diffRes = await git($, 'diff', DIFF_CACHED_ARGS)
      if (!st.ok || !diffRes.ok) { await refuse(!st.ok ? st.err : (diffRes as { err: string }).err); return }
      const commitErr = verifyCommitPreconditions(a, here.head, here.branch, parseStatus(st.out), diffRes.out)
      if (commitErr) { await refuse(commitErr); return }
    }
    const cmd = a.args.join(' ')
    running = cmd
    const began = Date.now()
    // fetch/pull/push talk to a remote; a credential prompt (terminal or GCM window) would wait unseen until the timeout.
    // Output lands only on this run's confirm (its start stamp): never on a later one, never after it was dropped.
    const r = await gitStream($, cmd, a.args, ACTION_TIMEOUT_MS, ACTION_ENV, (stream, text) =>
      update($, actionA, cur => (cur && cur.runState?.startedAt === started.runState?.startedAt ? appendActionOutput(cur, stream, text) : cur)), a.root)
    $.ui.log(`git.action ${a.kind} outcome=${r.ok ? 'ok' : 'error'} ms=${Date.now() - began}`)
    if (a.kind === 'fetch' && a.root) {
      const at = await $.clock.now()
      const fetched = a.root
      await update($, activityA, x => x.root === fetched ? { ...x, lastFetchAt: r.ok ? at : x.lastFetchAt, fetchError: r.ok ? null : r.err } : x)
      if (r.ok) await saveFetchStamp($, fetched, at)
    }
    await cancelAction($, true)
    if (r.ok) {
      conflictPlan = null
      say($, `✓ git ${cmd}: ${(r.out.trim() || r.said.trim()).split(/\r?\n/)[0] || 'done'}`)
    } else {
      const isConflict = (a.kind === 'merge' || a.kind === 'revert' || a.kind === 'pull' || a.kind === 'sync') && /CONFLICT/.test(r.err)
      const stopped = (a.kind === 'merge' || a.kind === 'revert') && /CONFLICT/.test(r.err)
        ? ` - ${a.kind} stopped on conflict: resolve by hand, or git ${a.kind} --abort` : ''
      if (isConflict) {
        conflictPlan = { ...finishActionRun(a, { code: r.code, out: r.out, err: r.err, timedOut: r.timedOut }), conflictAi: true, result: r.err }
      }
      say($, `■ ${r.err.split(/\r?\n/).slice(0, 3).join(' ')}${stopped}`)
    }
  } finally {
    running = null
    // a throw part way (the repo read refused) never leaves the confirm wedged as running
    if (isActionRunning(await read($, actionA))) await cancelAction($, true)
  }
  await enterExplorer($)
}

// Cancel, Esc: nothing run, the tab back and Esc the pane's own again.
export async function cancelAction($: EngineInterface, finished = false): Promise<void> {
  if (!finished && running && running !== '…') { say($, `■ git ${running} is still running`); return }
  stopReview()                                   // F151: a review still asked is cut; nothing written
  if ((await read($, actionA)) === null) return
  await update($, actionA, () => null)
  await $.ui.open({ id: PANE, title: PANE_NAME })
}

// /ops to another tab and an unload: the confirm just goes.
export async function dropAction($: EngineInterface): Promise<void> {
  if (running) return
  stopReview()
  if ((await read($, actionA)) !== null) await update($, actionA, () => null)
}

export async function isActionUp($: EngineInterface): Promise<boolean> {
  return (await read($, tabA)) === 'runs' && (await read($, actionA)) !== null
}

export async function isActionBusy($: EngineInterface): Promise<boolean> {
  return !!running || isActionRunning(await read($, actionA))
}

export async function readExplorerAction($: EngineInterface): Promise<Action | null> {
  return read($, actionA)
}

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>; Button: ElementConstructor<ButtonProps> }

// The confirm, drawn in place of the tab (B5: never a second pane).
export async function ActionConfirm($: EngineInterface, els: Els, a: Action): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const focus = await read($, actionFocusA)
  const current = a.pick?.find(name => 'xb:' + name === focus) ?? a.pick?.[0]
  const pickPrompt = a.kind === 'switch'
    ? (a.pick?.length ? 'switch to which local branch?' : 'no other local branch to switch to')
    : (a.pick?.length ? 'merge which branch into this one?' : 'no other branch to merge')
  return [
    isActionRunning(a)
      ? <Box key="xa:title"><Text bold>{`git ${a.kind}`}</Text><Text color="warning">{'  running…'}</Text></Box>
      : <Box key="xa:title"><Text bold>{`git ${a.args.at(-1) === '--abort' ? a.args.join(' ') : a.kind}?`}</Text><Text dimColor>{'  Esc cancels'}</Text></Box>,
    // F156: what git is writing, as it writes it (its last lines)
    ...(isActionRunning(a) ? outputTail(a, 4).map((l, i) => <Box key={'xa:out:' + i}><Text dimColor wrap="truncate-end">{'  ' + clean(l)}</Text></Box>) : []),
    <Text> </Text>,
    a.args.length
      ? <Box key="xa:argv" flexDirection="row" flexWrap="wrap"><Text dimColor>{'runs    '}</Text><Text wrap="wrap">{'git ' + a.args.join(' ')}</Text></Box>
      : <Text key="xa:pickhead" dimColor>{pickPrompt}</Text>,
    ...(a.commit ? [<Box key="xa:commit" flexDirection="row" flexWrap="wrap"><Text dimColor>{'commit  '}</Text><Text bold>{clean(a.commit)}</Text></Box>] : []),
    <Box key="xa:on" flexDirection="row" flexWrap="wrap"><Text dimColor>{'on      '}</Text><Text>{clean(a.branch)}</Text></Box>,
    ...(a.message ? [<Box key="xa:msg" flexDirection="row" flexWrap="wrap"><Text dimColor>{'message '}</Text><Text bold>{clean(a.message)}</Text></Box>] : []),
    ...(a.files ? a.files.slice(0, 8).map((f, i) =>
      <Box key={'xa:staged:' + i}><Text color="success">{'  ● '}</Text><Text color={f.staged === 'A' ? 'success' : 'warning'}>{`[${f.staged}] `}</Text><Text>{clean(f.path)}</Text>{f.warning ? <Text color="warning">{' ⚠ ' + f.warning}</Text> : null}</Box>) : []),
    ...(a.digest ? [
      <Box key="xa:digest_head"><Text bold dimColor>{'AI Change Digest:'}</Text></Box>,
      ...a.digest.map((d, i) => <Box key={'xa:digest:' + i}><Text dimColor>{'  ' + clean(d)}</Text></Box>),
    ] : []),
    ...(a.aiReview ? [
      <Box key="xa:review_source"><Text dimColor>{`Review (${clean(a.aiReview.source)} · ${a.aiReview.status}):`}</Text></Box>,
      // F151/F152: what the model said the changes do (the refs line first), then its findings
      ...(a.aiReview.status === 'ready' ? (a.aiReview.summary ?? []).slice(0, 4) : []).map((s, i) => <Box key={'xa:summary:' + i}><Text wrap="wrap">{'  ' + clean(s)}</Text></Box>),
      ...(a.aiReview.findings ?? []).filter(f => !a.warn.includes(f)).slice(0, 6).map((f, i) => <Box key={'xa:finding:' + i}><Text dimColor wrap="wrap">{'  • ' + clean(f)}</Text></Box>),
    ] : []),
    ...(a.conflictAi && !a.args.length ? [<Box key="xa:ai_note"><Text dimColor>{'/skillator:merge-smith conflict handoff available if conflicts occur.'}</Text></Box>] : []),
    ...(a.result ? [<Box key="xa:result"><Text color="error" wrap="wrap">{clean(a.result)}</Text></Box>] : []),
    ...a.warn.map((w, i) => <Box key={'xa:warn:' + i}><Text color="warning" wrap="wrap">{clean(w)}</Text></Box>),
    ...(a.pick ?? []).map(name => <Button key={'xb:' + name} hotkey={name === current ? 'o' : undefined} plain onPress={() => { void pickAction($, name).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, '  ' + clean(name))}</Button>),
    <Text> </Text>,
    <Box flexDirection="row" flexWrap="wrap" gap={4}>
      {a.args.length && !a.result && !isActionRunning(a) ? <Button key="xa:go" plain hotkey={'y'} variant="primary" onPress={() => { void actionGo($).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'Run', { active: true })}</Button> : null}
      {a.conflictAi && a.result ? <Button key="xa:merge_smith" plain hotkey={'m'} variant="primary" onPress={() => { void once($, 'conflict', 'Handing the conflict off…', () => handoffConflict($)).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'hand off to /skillator:merge-smith', { active: true })}</Button> : null}
      {a.conflictAi && a.result ? <Button key="xa:abort" plain hotkey={'a'} onPress={() => { void askAbort($).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'abort')}</Button> : null}
      {isActionRunning(a) ? null : <Button key="xa:cancel" plain hotkey={'n'} onPress={() => { void cancelAction($).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'Cancel')}</Button>}
    </Box>,
  ]
}

// F115: the letters on Workflows, free beside its other keys (s e d p r w g o x, i on a stage) and the quick row's (n c u s a)
export const ACTION_KEYS: [ActionKind, string, string][] = [
  ['commit', 'q', 'commit'],
  ['pull', 'l', 'pull/sync'],
  ['push', 'h', 'push'],
  ['merge', 'm', 'merge'],
  ['switch', 'b', 'switch'],
  ['fetch', 'f', 'fetch'],
  ['revert', 'v', 'revert'],
]

export function ConflictBanner($: EngineInterface, els: Els): RenderElement[] {
  const { Box, Text, Button } = els
  const out: RenderElement[] = []
  if (conflictPlan) {
    out.push(
      <Box key="xa:conflict_banner" flexDirection="row" flexWrap="wrap" gap={2}>
        <Text color="error">{clean(`Conflict in git ${conflictPlan.kind}:`)}</Text>
        <Button key="xa:merge_smith" plain hotkey="j" onPress={() => { void once($, 'conflict', 'Handing the conflict off…', () => handoffConflict($)).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'hand off to /skillator:merge-smith')}</Button>
        <Button key="xa:abort" plain hotkey="z" onPress={() => { void askAbort($).catch(e => { say($, '■ ' + errText(e)) }) }}>{tint(Text, 'abort')}</Button>
      </Box>,
    )
  }
  return out
}

export function ExplorerTab($: EngineInterface, els: Els, x: Explorer, cols: number, team: readonly Member[] = []): RenderElement[] {
  const { Box, Text, Button } = els
  const sel = selectedOf(x, 'files')
  const out: RenderElement[] = [
    <Box key="keys" flexDirection="row" flexWrap="wrap" gap={2}>
      <Text dimColor>{sel.startsWith('xf:') ? '↑↓ move' : sel.startsWith('xw:') ? '↑↓ move · enter/space stage/unstage' : '↑↓ move · enter open/close'}</Text>
      <Button key="key:reload" plain hotkey="r" onPress={() => { void once($, 'git-refresh', 'Reading git…', () => enterExplorer($)).catch(() => {}) }}>{tint(Text, 'reload')}</Button>
    </Box>,
    <Text> </Text>,
  ]
  for (const l of explorerLines(x, cols - 3, team, 'files')) {
    const body = <Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold} inverse={s.inverse}>{clean(s.text)}</Text>)}</Text>
    const item = l.item
    out.push(item
      ? <Button key={item} hotkey={item === sel ? 'o' : undefined} plain onPress={() => { void toggleExplorer($, item).catch(() => {}) }}>{body}</Button>
      : <Box key={l.key}>{body}</Box>)
  }
  return out
}
