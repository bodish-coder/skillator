import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, TextProps } from 'claude-code'
import { clean } from './lib/bandlines'
import { gitBin } from './lib/host'
import {
  abortConflictArgs, ACTION_ENV, ACTION_TIMEOUT_MS, appendActionOutput, beginActionRun, BRANCH_ARGS, BRANCHES_ARGS, buildConflictResolutionPlan, canRunSwitch, changeArgs, CHANGES,
  COUNT_ARGS, DIFF_CACHED_ARGS, DIRTY_ARGS, EMPTY, explorerLines, explorerOffset, finishActionRun, GIT_DIR_ARGS, HEAD_ARGS,
  IN_PROGRESS, INCOMING_ARGS, isActionRunning, LOG_ARGS, LS_ARGS, MAX_INSTRUCTIONS, modelDelegate, moveSel, NO_GIT, OUTGOING_ARGS,
  OUTGOING_LOG_ARGS, outputTail, parseFiles, parseLog, parseStatus, pendingReview, pickBranch, planAction, pushToArgs, reviewStagedCommit,
  reviewStagedCommitAsync, reviewSyncChanges, reviewSyncChangesAsync, selectedOf, stageArgs, stagedSignature, staleAction,
  STATUS_ARGS, syncDiffArgs, toggle, unstageArgs, UPSTREAM_ARGS, verifyCommitPreconditions, withActionNotice, withChanges, withError,
  withFiles, withIncoming, withLog, withReview, withUpstream, withWorktree, xwItem,
} from './lib/explorer'
import type { Action, ActionKind, AiReviewResult, Commit, Explorer, Here, ModelAnswer, ModelAsk, Need } from './lib/explorer'
import type { Member } from '../types'
import { say } from './logtab'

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
const PANE = 'ops-board'          // pane.tsx's PANE_ID (it imports this file)
const PANE_NAME = 'ops board'     // pane.tsx's PANE_TITLE

let files: string[] | null = null          // the last git ls-files, this load
let conflictPlan: Action | null = null     // F153: last conflicted action for /skillator:merge-smith handoff or abort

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
    if (r.exitCode !== 0) return { ok: false, err: `git ${name} failed: ${said}`, code: r.exitCode, out: r.stdout, said: r.stderr }
    return { ok: true, out: r.stdout, said: r.stderr, cut: r.isStdoutTruncated }
  } catch (e) {
    const said = errText(e)
    // the host kills git at the timeout: a write it was making can leave the index lock behind
    if (Date.now() - t0 >= timeoutMs || /timed? ?out/i.test(said))
      return { ok: false, err: `git ${name} timed out after ${timeoutMs / 1000}s - .git/index.lock may be left; remove it once no git runs`, code: null, timedOut: true }
    return { ok: false, err: `git ${name} failed: ${said}`, code: null }
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const OUT_KEEP = 65536                        // F156: an action's output held for its result line, at most

// F156: a git action, its output streamed piece by piece to `onOut` as git writes it (progress
// included), then how it ended - the same Git result `git` gives. The time limit is the clock's:
// past it the child is killed (leaving the loop kills it) and the outcome is a timeout.
async function gitStream($: EngineInterface, name: string, args: string[], timeoutMs: number, env: Record<string, string>,
  onOut: (stream: 'stdout' | 'stderr', text: string) => Promise<unknown>): Promise<Git> {
  const repo = await $.session.repo()
  if (!repo) return { ok: false, err: 'not a git repo - nothing to explore', code: null }
  const bin = await gitBin($)
  if (!bin) return { ok: false, err: NO_GIT, code: null }
  const stop = new AbortController()
  let timedOut = false
  let out = '', err = ''
  const timeout = `git ${name} timed out after ${timeoutMs / 1000}s - .git/index.lock may be left; remove it once no git runs`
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
    if (timedOut || !step.value) return { ok: false, err: timeout, code: null, out, said: err, timedOut: true }
    const end = step.value
    const said = [err.trim(), out.trim()].filter(Boolean).join('\n') || 'exit ' + (end.code ?? end.signal)
    if (end.code !== 0) return { ok: false, err: `git ${name} failed: ${said}`, code: end.code, out, said: err }
    return { ok: true, out, said: err, cut: false }
  } catch (e) {
    const said = errText(e)
    if (timedOut || /timed? ?out/i.test(said)) return { ok: false, err: timeout, code: null, out, said: err, timedOut: true }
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
  const log = await git($, 'log', LOG_ARGS)
  const st = await git($, 'status', STATUS_ARGS)
  // F103: the upstream, read-only (no fetch): exit 128 is no upstream, any other failure leaves it unread
  const up = await git($, 'rev-parse', UPSTREAM_ARGS)
  const count = up.ok ? await git($, 'rev-list', COUNT_ARGS) : null
  const inc = up.ok ? await git($, 'log', INCOMING_ARGS) : null
  const errs = [f.err, log.ok ? null : log.err, st.ok ? null : st.err].filter((e): e is string => !!e)
  await update($, explorerA, x => {
    let y = f.list ? withFiles(x, f.list) : x
    if (log.ok) y = withLog(y, log.out)
    if (st.ok) y = withWorktree(y, parseStatus(st.out))
    if (up.ok) y = withUpstream(y, up.out.trim(), count?.ok ? count.out : null)
    else if (up.code === 128) y = withUpstream(y, null, null)
    else y = { ...y, upstream: null, incoming: null }             // unread: no stale arrows drawn
    if (inc?.ok) y = withIncoming(y, inc.out)
    return withError(y, [...new Set(errs)].join('; ') || null)   // git missing: said once
  })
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
  if (need.stagePath) {
    const x = await read($, explorerA)
    const f = (x.worktree ?? []).find(w => w.path === need.stagePath)
    const isStaged = f && f.staged !== null
    const target = f ?? need.stagePath
    const args = isStaged ? unstageArgs(target) : stageArgs(target)
    const res = await git($, isStaged ? 'reset' : 'add', args)
    if (!res.ok) {
      say($, '■ ' + res.err)
      await update($, explorerA, cur => withActionNotice(withError(cur, res.err), res.err))
    }
    const st = await git($, 'status', STATUS_ARGS)
    if (st.ok) {
      await update($, explorerA, cur => {
        const next = withWorktree(cur, parseStatus(st.out))
        return res.ok ? next : withError(next, res.err)
      })
    }
  }
  if (need.files) {
    const list = files ?? (await readFiles($)).list
    if (list) await update($, explorerA, x => withFiles(x, list))
  }
  if (need.sha) await readChanges($, need.sha)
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
  const to = moveSel(x, by)
  if (!to) return undefined
  await update($, explorerA, y => ({ ...y, selected: to }))
  void $.ui.focus({ requestId: 'ops-board', key: to }).catch(() => {})   // the ring follows, as on Tickets
  return explorerOffset(explorerLines({ ...x, selected: to }, cols), to, top, bodyRows, ['tabs', 'gap'])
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
  const dirty = await git($, 'status', DIRTY_ARGS)
  const failed = [branch, dirty].find(r => !r.ok)
  if (failed && !failed.ok) return { err: failed.err }
  return { branch: lines(branch)[0] ?? 'HEAD', head: lines(head)[0] ?? '', dirty: lines(dirty).length }
}

// A key: what the plan needs read now (branch, HEAD, tracked changes, branches, upstream,
// git-dir markers, root), then the plan - refused in a toast, or the confirm up, Esc its Cancel.
export async function openAction($: EngineInterface, kind: ActionKind): Promise<void> {
  const curAction = await read($, actionA)
  if (running || isActionRunning(curAction)) { say($, `■ git ${running ?? curAction?.kind ?? 'action'} is still running`); return }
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
  const p = planAction({ ...x, upstream, selected: selectedOf(x) }, kind, {
    ...here, root: (await $.session.repo())?.root ?? '', branches: lines(branches), inProgress, pushTo: { remote, ref },
    activeTicket, outgoing: outgoing?.ok ? outgoing.out : undefined })
  if ('refused' in p) { say($, '■ ' + p.refused); return }

  let action: Action = p.action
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
    await $.prompt.submit({ text: plan.prompt })
    say($, '✓ Sent conflict resolution handoff to /skillator:merge-smith')
    return
  } catch { /* fallback to toast */ }
  say($, `✓ Run in CLI: ${plan.prompt}`)
}

export async function abortConflict($: EngineInterface): Promise<void> {
  const a = (await read($, actionA)) ?? conflictPlan
  if (!a) return
  const args = abortConflictArgs(a.kind)
  conflictPlan = null
  await cancelAction($)
  const r = await git($, args.join(' '), args)
  if (r.ok) say($, `✓ git ${args.join(' ')}: aborted`)
  else say($, `■ ${r.err}`)
  await enterExplorer($)
}

// Run: the argv shown is the argv run (bin aside); git's own words said, a conflict left as git left it.
export async function actionGo($: EngineInterface): Promise<void> {
  if (running) return                       // a second Run press, or one while git runs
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
    const why = 'err' in here ? here.err : staleAction(a, here)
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
    // fetch/pull/push talk to a remote; a credential prompt (terminal or GCM window) would wait unseen until the timeout.
    // Output lands only on this run's confirm (its start stamp): never on a later one, never after it was dropped.
    const r = await gitStream($, cmd, a.args, ACTION_TIMEOUT_MS, ACTION_ENV, (stream, text) =>
      update($, actionA, cur => (cur && cur.runState?.startedAt === started.runState?.startedAt ? appendActionOutput(cur, stream, text) : cur)))
    await cancelAction($)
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
    if (isActionRunning(await read($, actionA))) await cancelAction($)
  }
  await enterExplorer($)
}

// Cancel, Esc: nothing run, the tab back and Esc the pane's own again.
export async function cancelAction($: EngineInterface): Promise<void> {
  stopReview()                                   // F151: a review still asked is cut; nothing written
  if ((await read($, actionA)) === null) return
  await update($, actionA, () => null)
  await $.ui.open({ id: PANE, title: PANE_NAME })
}

// /ops to another tab and an unload: the confirm just goes.
export async function dropAction($: EngineInterface): Promise<void> {
  stopReview()
  if ((await read($, actionA)) !== null) await update($, actionA, () => null)
}

export async function isActionUp($: EngineInterface): Promise<boolean> {
  return (await read($, tabA)) === 'explorer' && (await read($, actionA)) !== null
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
      : <Box key="xa:title"><Text bold>{`git ${a.kind}?`}</Text><Text dimColor>{'  Esc cancels'}</Text></Box>,
    // F156: what git is writing, as it writes it (its last lines)
    ...(isActionRunning(a) ? outputTail(a, 4).map((l, i) => <Box key={'xa:out:' + i}><Text dimColor wrap="truncate-end">{'  ' + clean(l)}</Text></Box>) : []),
    <Text> </Text>,
    a.args.length
      ? <Box key="xa:argv" flexDirection="row" flexWrap="wrap"><Text dimColor>{'runs    '}</Text><Text wrap="wrap">{'git ' + a.args.join(' ')}</Text></Box>
      : <Text key="xa:pickhead" dimColor>{pickPrompt}</Text>,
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
    ...(a.pick ?? []).map(name => <Button key={'xb:' + name} hotkey={name === current ? 'o' : undefined} plain onPress={() => { void pickAction($, name).catch(e => { say($, '■ ' + errText(e)) }) }}>{'  ' + clean(name)}</Button>),
    <Text> </Text>,
    <Box flexDirection="row" flexWrap="wrap" gap={4}>
      {a.args.length && !a.result && !isActionRunning(a) ? <Button key="xa:go" plain hotkey={'y'} variant="primary" onPress={() => { void actionGo($).catch(e => { say($, '■ ' + errText(e)) }) }}>Run</Button> : null}
      {a.conflictAi && a.result ? <Button key="xa:merge_smith" plain hotkey={'m'} variant="primary" onPress={() => { void handoffConflict($).catch(e => { say($, '■ ' + errText(e)) }) }}>hand off to /skillator:merge-smith</Button> : null}
      {a.conflictAi && a.result ? <Button key="xa:abort" plain hotkey={'a'} onPress={() => { void abortConflict($).catch(e => { say($, '■ ' + errText(e)) }) }}>abort</Button> : null}
      {isActionRunning(a) ? null : <Button key="xa:cancel" plain hotkey={'n'} onPress={() => { void cancelAction($).catch(e => { say($, '■ ' + errText(e)) }) }}>Cancel</Button>}
    </Box>,
  ]
}

const ACTION_KEYS: [ActionKind, string, string][] = [
  ['commit', 'c', 'commit'],
  ['pull', 'p', 'pull/sync'],
  ['push', 'u', 'push'],
  ['merge', 'm', 'merge'],
  ['switch', 'b', 'switch'],
  ['fetch', 'f', 'fetch'],
  ['revert', 'v', 'revert'],
]

export function ExplorerTab($: EngineInterface, els: Els, x: Explorer, cols: number, team: readonly Member[] = []): RenderElement[] {
  const { Box, Text, Button } = els
  const out: RenderElement[] = []
  if (conflictPlan) {
    out.push(
      <Box key="xa:conflict_banner" flexDirection="row" flexWrap="wrap" gap={2}>
        <Text color="error">{clean(`Conflict in git ${conflictPlan.kind}:`)}</Text>
        <Button key="xa:merge_smith" plain onPress={() => { void handoffConflict($).catch(e => { say($, '■ ' + errText(e)) }) }}>[m hand off to /skillator:merge-smith]</Button>
        <Button key="xa:abort" plain onPress={() => { void abortConflict($).catch(e => { say($, '■ ' + errText(e)) }) }}>[a abort]</Button>
      </Box>,
    )
  }
  for (const l of explorerLines(x, cols - 3, team)) {
    const body = <Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold} inverse={s.inverse}>{clean(s.text)}</Text>)}</Text>
    const item = l.item
    out.push(item
      ? <Button key={item} hotkey={item === selectedOf(x) ? 'o' : undefined} plain onPress={() => { void toggleExplorer($, item).catch(() => {}) }}>{body}</Button>
      : <Box key={l.key}>{body}</Box>)
  }
  const sel = selectedOf(x)
  out.push(<Text> </Text>)
  out.push(
    <Box key="keys" flexDirection="row" flexWrap="wrap" gap={2}>
      <Text dimColor>{sel.startsWith('xf:') ? '↑↓ move' : sel.startsWith('xw:') ? '↑↓ move · enter/space stage/unstage' : '↑↓ move · enter open/close'}</Text>
      {ACTION_KEYS.map(([kind, hotkey, label]) =>
        <Button key={'key:' + kind} plain dimColor hotkey={hotkey} onPress={() => { void openAction($, kind).catch(e => { say($, '■ ' + errText(e)) }) }}>{label}</Button>)}
      <Button key="key:reload" plain dimColor hotkey="r" onPress={() => { void enterExplorer($).catch(() => {}) }}>reload</Button>
    </Box>,
  )
  return out
}
