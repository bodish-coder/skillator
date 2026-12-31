// The ops board's loop without a terminal (design D5): the polls, the effects, a key in.
// state.ts decides, this runs what it asks through the Host; whoever draws is told on
// every change (onChange) and reads `state`. The standalone app (app.ts) and the Pi
// extension (../pi) both run this one loop - neither re-implements a poll.
import type { Board, Member, RunLifecycle, RunView } from '../types'
import type { Host, RunResult } from './nodehost'
import { errorText, readSkillDoc } from './nodehost'
import { MUTE_FILE, muteKv } from '../hooks/lib/facts'
import type { Effect, Key, PointerAction, State, Step } from './state'
import { onBoard, onInbox, onPeers, onShift, onMachine, onRuns, onUsage, reduce, afterRun, point, openHelp, onSkillDoc, readProfiles, loadRulesEffect, dashboardArm, releaseCheck, showCfg, showGraph, autoPull } from './state'
import { INBOX_FILE, READ_FILE } from '../hooks/lib/inbox'
import { liveFileCode, ownerShown, parsePeerBus, parsePeerConfig, parsePeerLive, peersPaths, peersView, PEERS_READ_MAX } from '../hooks/lib/peers'
import type { PeerLive, PeerMsg } from '../types'
import { ARCHIVE_FILE, parseArchive, parseBoard, withWorkingStates } from '../hooks/lib/board'
import { meOf, parseTeam } from '../hooks/lib/team'
import { isSettled, keptText, needsRead, parseRuns, resolveRunLifecycles, runAt, scriptPathOf, textsOf } from '../hooks/lib/runs'
import type { RunText } from '../hooks/lib/runs'
import { isFinished } from '../hooks/lib/runlines'
import { NO_SCRIPTS } from '../hooks/lib/calls'
import { readShift } from '../hooks/lib/shift'
import { parseRunFile, RUN_FILE } from '../hooks/lib/runentries'
import type { Bins } from '../hooks/lib/runentries'
import { enterRunEffect, onJobEnd, onJobOut, onRunFile, rescan } from './runtab'
import { NO_GIT } from '../hooks/lib/explorer'
import { backgroundFetchStep, enterExplorer, gitStillReading, isNetworkGit, pollGitActivity } from './explorer'
import type { CodexSessions } from './codex-sessions'
import { onCodexSessions } from './codex-session-ui'

export type Engine = {
  readonly state: State
  resize(cols: number, rows: number): void
  key(k: Key): Promise<void>
  point(action: PointerAction): Promise<void>
  readAll(): Promise<void>        // one read of each poll: the --once frame's facts
  start(): Promise<void>          // the first board read, then every poll on its timer
  stop(): void | Promise<void>    // stop drawing and polling immediately, then finish owned Codex shutdown
}

export type EngineOpts = {
  host: Host
  state: State                    // the first state (size, tab, repo)
  email: string | null            // git's user.email: who "me" is on the team
  envMe?: string | null           // F80: SKILLATOR_ME, overriding the email as ticket-meta whoami does
  once: boolean                   // read only: of the effects the polls ask for, relay's decision (a read) and nothing else
  onChange(): void                // the state moved: draw it
  onQuit(): void                  // the reducer asked to quit
}

const MAX_READ = 4 * 1024 * 1024
const BOARD_MS = 2000
const SLOW_MS = 60_000
const RUNS_MS = 30_000
const ARM_MS = 60_000   // F229: the Dashboard's listener read
const failed = (path: string, error: string): Board => ({ path, mtimeMs: 0, size: 0, tickets: [], error })
const isScriptsNote = (n: string) => n.startsWith(`▲ ${NO_SCRIPTS}`)
const isRelayNote = (n: string) => n.startsWith('▲ relay-morpheus list failed')

export function makeEngine(o: EngineOpts): Engine {
  const { host, email, once } = o
  let state: State = !once && host.codexSessions ? { ...o.state, codex: { sessions: [], target: null } } : o.state
  let stopped = false
  let codex: CodexSessions | undefined
  let codexStop: Promise<void> | undefined
  const timers: ReturnType<typeof setInterval>[] = []
  let autoRunning = false
  let autoAttemptAt = -Infinity
  const draw = () => { if (!stopped) o.onChange() }
  const setNote = (drop: (n: string) => boolean, add: string | null) => {
    const kept = state.notes.filter(n => !drop(n))
    const notes = add ? [...kept, add] : kept
    if (notes.join('\n') !== state.notes.join('\n')) state = { ...state, notes }
  }
  const command = async (operation: string, run: () => Promise<RunResult>): Promise<RunResult> => {
    let r: RunResult
    try { r = await run() }
    catch (err) { r = { code: -1, out: '', err: errorText(err), argv: [operation] } }
    r = { ...r, err: errorText(r.err) }
    if (!stopped && operation !== 'relay-list') {
      const prefix = `▲ ${operation} failed:`
      setNote(n => n.startsWith(prefix), r.code !== 0 && r.err !== NO_SCRIPTS ? `${prefix} ${r.err || `exit ${r.code}`}` : null)
      draw()
    }
    return r
  }
  const run: Host['run'] = (call, args, stdin) => command(call, () => host.run(call, args, stdin))

  // --- effects: state.ts asks, this runs; a run's result is folded into the state as it
  // then is, and may ask for more ---
  const apply = async (step: Step): Promise<void> => {
    if (stopped) return
    state = step.state
    draw()
    for (const e of step.effects) await runEffect(e)
  }
  // F156: a piece of a git action's output, folded in and drawn as it comes; nothing after stop()
  const streamed = (fold: (stream: 'stdout' | 'stderr', text: string) => (s: State) => State) => (stream: 'stdout' | 'stderr', text: string) => {
    if (stopped) return
    state = fold(stream, text)(state)
    draw()
  }
  const runEffect = async (e: Effect): Promise<void> => {
    if (stopped) return
    if (e.kind === 'quit') { o.onQuit(); return }
    if (e.kind === 'poll') return e.what === 'board' ? guarded('board', () => pollBoard(true)) : guarded(e.what, e.what === 'slow' ? pollSlow : pollRuns)
    if (e.kind === 'run-read') return readOpenedRun(e.id)
    if (e.kind === 'runfile') return readRunFile(e.scanIfMissing && !once)
    if (e.kind === 'job') return startJob(e.argv, e.cwd)
    if (e.kind === 'stop') { job?.stop(); return }
    if (e.kind === 'codex-session') {
      let r: RunResult = { code: 0, out: '', err: '', argv: [] }
      try {
        if (once || !host.codexSessions) throw new Error('Managed Codex sessions require a live standalone board.')
        codex ??= host.codexSessions(sessions => {
          if (stopped) return
          state = onCodexSessions(state, sessions)
          draw()
        })
        if (e.action.kind === 'launch') r.out = (await codex.launch()).id
        else if (e.action.kind === 'send') await codex.send(e.action.id, e.action.text)
        else await codex.close(e.action.id)
      } catch (error) { r = { ...r, code: 1, err: errorText(error) } }
      if (!stopped) await apply(afterRun(e, r, state, Date.now()))
      return
    }
    if (e.kind === 'git-cache') {               // F261: seen/fetch cache. --once may read it and must not write it.
      const root = host.repoRoot
      let r: RunResult = { code: 0, out: '', err: '', argv: [root] }
      try {
        if (e.op === 'write') {
          if (once) r = { code: 1, out: '', err: 'read only (--once)', argv: [root] }
          else if (!host.writeGitActivity) r = { code: 1, out: '', err: 'seen state not saved', argv: [root] }
          else await host.writeGitActivity(root, e.body ?? '')
        } else if (host.readGitActivity) {
          r.out = await host.readGitActivity(root) ?? ''
        }
      } catch (err) { r = { code: 1, out: '', err: errorText(err), argv: [root] } }
      if (stopped) return
      return apply(afterRun(e, r, state, Date.now()))
    }
    if (e.kind === 'git') {                     // F75: read-only, so --once runs it too. F261: never fetch/pull/push in --once.
      if (once && isNetworkGit(e.args)) {
        if (stopped) return
        return apply(afterRun(e, { code: 1, out: '', err: 'read only (--once)', argv: e.args }, state, Date.now()))
      }
      const runGit = async () => host.git ? host.git(e.args, { env: e.env, timeoutMs: e.timeoutMs, ...(e.stream ? { onOut: streamed(e.stream) } : {}) }) : { code: 127, out: '', err: NO_GIT, argv: [] }
      const g = e.quiet
        ? await runGit().catch(err => ({ code: -1, out: '', err: errorText(err), argv: e.args }))
        : await command('git', runGit)
      if (stopped) return
      return apply(afterRun(e, g, state, Date.now()))
    }
    if (e.kind === 'skill-doc') {               // A198: read-only bounded SKILL.md load (--once runs it too)
      const d = await readSkillDoc(host, e.skillId)
      if (stopped) return
      return apply(afterRun(e, d, state, Date.now()))
    }
    if (e.kind === 'copy') {                    // A198 / F160: clipboard write
      let r: RunResult
      try {
        if (once) r = { code: 1, out: '', err: 'read only (--once)', argv: [] }
        else if (!host.copy) r = { code: 127, out: '', err: 'clipboard not supported on this host', argv: [] }
        else r = await host.copy(e.text)
      } catch (err) {
        r = { code: 1, out: '', err: errorText(err), argv: [] }
      }
      if (stopped) return
      if (e.then) await apply(afterRun({ then: e.then }, r, state, Date.now()))
      return
    }
    if (e.kind === 'status') {                  // F176: may start usage reads and write caches, so never in --once
      let r: RunResult
      try {
        if (once) r = { code: 1, out: '', err: 'read only (--once)', argv: [] }
        else if (!host.status) r = { code: 127, out: '', err: 'profile read not supported on this host', argv: [] }
        else r = await host.status(e.refresh)
      } catch (err) { r = { code: 1, out: '', err: errorText(err), argv: [] } }
      if (stopped) return
      return apply(afterRun(e, r, state, Date.now()))
    }
    if (e.kind === 'mute') {                    // F87: a write, so never in --once
      let r: RunResult = { code: 0, out: '', err: '', argv: [] }
      try {
        if (once) throw new Error('read only (--once)')
        if (!host.write) throw new Error('this host cannot write files')
        await host.write(host.repoRoot + '/' + MUTE_FILE, e.text ? e.text + '\n' : '')
      } catch (err) { r = { ...r, code: 1, err: errorText(err) } }
      if (stopped) return
      if (e.then) await apply(afterRun({ then: e.then }, r, state, Date.now()))
      return
    }
    // F203: `rules list` is a read, so --once runs it too; every other queue-priority run stays out
    const reads = e.call === 'relay-decide' || (e.call === 'queue-priority' && e.args.join(' ') === '--current-worktree rules list')
    if (once && !reads) return
    const r = await run(e.call, e.args, e.stdin)
    if (stopped) return
    const result = e.call === 'pending-machine' ? await withMute(r) : r
    if (stopped) return
    await apply(afterRun(e, result, state, Date.now()))
  }

  // F87: pending --machine's facts with the mute file's line appended (MUTE=), as the mod does.
  const withMute = async (r: RunResult): Promise<RunResult> => {
    if (stopped || r.code !== 0 || !r.out.trim()) return r
    const path = host.repoRoot + '/' + MUTE_FILE
    let text: string | null = null
    try { if (await host.stat(path) && !stopped) text = await host.read(path) } catch { text = null }
    return { ...r, out: r.out + muteKv(text) }
  }

  // --- F79: the Run tab - run.json read (scanned when absent, through run-entries), one job ---
  let bins: Bins | null = null
  let job: { stop(): void } | null = null
  let jobTick: ReturnType<typeof setInterval> | null = null
  const readRunFile = async (scanIfMissing: boolean): Promise<void> => {
    if (stopped) return
    const path = host.repoRoot + '/' + RUN_FILE
    let st: Awaited<ReturnType<typeof host.stat>>
    try { st = await host.stat(path) } catch (err) {   // an unreadable .skillator: said on the tab, never a dropped rejection
      if (stopped) return
      state = onRunFile(state, { path, entries: [], error: `${RUN_FILE} not read: ${String((err as Error)?.message ?? err)}` }, bins, host.repoRoot)
      draw()
      return
    }
    if (stopped) return
    if (!st && scanIfMissing) return apply(rescan(state))
    if (!bins && host.bins) { try { bins = await host.bins() } catch { bins = null } }
    if (stopped) return
    let f = { path, entries: [], error: `no ${RUN_FILE} - r scans the repo for its entry points` } as ReturnType<typeof parseRunFile>
    if (st && st.size > 1024 * 1024) f = { ...f, error: `${RUN_FILE} is over 1 MiB - not read` }
    else if (st) { try { f = parseRunFile(await host.read(path), path) } catch (err) { f = { ...f, error: `${RUN_FILE} not read: ${String((err as Error)?.message ?? err)}` } } }
    if (stopped) return
    state = onRunFile(state, f, bins, host.repoRoot)
    draw()
  }
  const startJob = async (argv: string[], cwd: string): Promise<void> => {
    if (stopped) return
    if (state.runJob) state = { ...state, runJob: { ...state.runJob, started: Date.now() } }
    if (!host.spawn) { state = onJobEnd(state, null, 'this host cannot run commands', Date.now()); draw(); return }
    jobTick = setInterval(draw, 1000)
    const end = (code: number | null, err: string | null) => {
      if (stopped) return
      if (jobTick !== null) clearInterval(jobTick)
      jobTick = null
      job = null
      state = onJobEnd(state, code, err, Date.now())
      draw()
    }
    try {
      const started = host.spawn(argv, cwd, text => { if (stopped) return; state = onJobOut(state, text); draw() }, end)
      // A host may finish synchronously before returning its handle.
      if (!stopped && state.runJob?.ended === null) job = started
    } catch (err) { end(-1, errorText(err)) }
    draw()
  }

  // --- polls (as the mod): the board every 2 s, the slow facts every 60 s, the runs
  // every 30 s while on Runs. A failed poll keeps the last facts. One of each at a time. ---
  const busy = new Set<string>()
  const guarded = async (what: string, f: () => Promise<void>) => {
    if (busy.has(what) || stopped) return
    busy.add(what)
    const prefix = `▲ ${what} poll failed:`
    try {
      await f()
      if (!stopped) { setNote(n => n.startsWith(prefix), null); draw() }
    } catch (err) {
      if (!stopped) { setNote(n => n.startsWith(prefix), `${prefix} ${errorText(err)}`); draw() }
    } finally { busy.delete(what) }
  }

  let boardSig = '', teamSig = ''
  let team: Member[] = []
  const pollBoard = async (force = false) => {
    if (stopped) return
    const root = host.repoRoot
    const path = root + '/TICKETS.md'
    const st = await host.stat(path)
    if (stopped) return
    // F235: the archive beside it - its closed rows count on the Dashboard; missing or over MAX_READ, none
    const archivePath = root + '/' + ARCHIVE_FILE
    const ast = st ? await host.stat(archivePath).catch(() => null) : null
    if (stopped) return
    const sig = (st ? `${st.mtimeMs}:${st.size}` : 'none') + '|' + (ast ? `${ast.mtimeMs}:${ast.size}` : 'none')
    let board = state.board
    let moved = false
    if (force || !board || sig !== boardSig) {
      boardSig = sig
      moved = true
      if (!st) board = failed(path, `no TICKETS.md at ${root}`)
      else if (st.size > MAX_READ) board = failed(path, 'TICKETS.md is over 4 MiB - not read; /archive-zordon moves the closed rows out')
      else {
        // there but unreadable is its own error, never "no TICKETS.md" (same as the mod's loadBoard)
        try { board = parseBoard(await host.read(path), path, st.mtimeMs, st.size) }
        catch (e) { board = failed(path, `TICKETS.md not loaded: ${String((e as Error)?.message ?? e)} - /archive-zordon moves the closed rows out`) }
        if (stopped) return
        if (!board.error && ast && ast.size <= MAX_READ) {
          try { board = { ...board, archive: parseArchive(await host.read(archivePath)) } } catch { /* an unreadable archive counts none */ }
        }
      }
    }
    if (stopped) return
    const teamPath = root + '/.skillator/team.md'
    const tst = await host.stat(teamPath)
    if (stopped) return
    const tsig = tst ? `${tst.mtimeMs}:${tst.size}` : 'none'
    if (force || tsig !== teamSig) {
      teamSig = tsig
      moved = true
      team = []
      if (tst) { try { team = parseTeam(await host.read(teamPath)) } catch { team = [] } }
    }
    if (stopped) return
    if (board) {
      const current = await withWorkingStates(board, root, Date.now(), p => host.stat(p), p => host.read(p))
      if (!stopped && (moved || current !== board)) state = onBoard(state, current, team, meOf(team, email ?? '', o.envMe))
    }
    await pollInbox()
    await pollPeers()
    draw()
  }

  // F66: teams-uhura's inbox and read marker (in the repo's git dir), re-read when either moved.
  let inboxSig = ''
  const pollInbox = async () => {
    const dir = host.inboxDir
    if (stopped || !dir) return
    const ist = await host.stat(dir + '/' + INBOX_FILE)
    if (stopped) return
    const rst = await host.stat(dir + '/' + READ_FILE)
    if (stopped) return
    const sig = `${ist ? `${ist.mtimeMs}:${ist.size}` : 'none'}|${rst ? `${rst.mtimeMs}:${rst.size}` : 'none'}`
    if (sig === inboxSig) return
    inboxSig = sig
    let text = '', readId: string | null = null
    if (ist && ist.size <= MAX_READ) { try { text = await host.read(dir + '/' + INBOX_FILE) } catch { text = '' } }
    else if (ist) {
      // too big to read whole: its newest records, through teams-uhura (it reads the tail)
      const r = await run('team-inbox-tail', [])
      text = r.code === 0 ? r.out : ''
    }
    if (stopped) return
    if (rst) { try { readId = (await host.read(dir + '/' + READ_FILE)).trim() || null } catch { readId = null } }
    if (stopped) return
    state = onInbox(state, text, readId)
  }

  // F276: the peer channel (peers-uhura), read-only. The bus is re-read when it moved; the
  // live records, config and owner files (a few small files) every poll, so a session going
  // stale drops off with no file change. Nothing here writes, marks or sends.
  let busSig = ''
  let busMsgs: PeerMsg[] = []
  const pollPeers = async () => {
    if (stopped || !host.inboxDir) return
    const { dir, sessions, hold: hf, holdOff } = peersPaths(host.inboxDir)
    const readOr = async (p: string) => { try { return await host.read(p) } catch { return null } }
    // A176: after stop, no new read starts - each await is followed by the check
    const names = host.list ? await host.list(dir + '/live') : []
    if (stopped) return
    const bst = await host.stat(dir + '/bus.jsonl')
    if (stopped) return
    const cst = await host.stat(dir + '/config.json')
    if (stopped) return
    if (!names.length && !bst && !cst) { busSig = ''; busMsgs = []; if (state.peers) state = onPeers(state, null); return }
    const sig = bst ? `${bst.mtimeMs}:${bst.size}` : 'none'
    if (sig !== busSig) {
      const text = bst && bst.size <= PEERS_READ_MAX ? await readOr(dir + '/bus.jsonl') : null
      if (stopped) return
      busMsgs = text === null ? [] : parsePeerBus(text)
      busSig = sig
    }
    const cfg = parsePeerConfig(cst ? await readOr(dir + '/config.json') : null)
    if (stopped) return
    const now = Date.now()
    // F278: the watchdog hold keeps stale rows as hold; each keepalive's .beat mtime folds into seen
    const hold = !!(hf && await host.stat(hf).catch(() => null)) && !(holdOff && await host.stat(holdOff).catch(() => null))
    if (stopped) return
    const live: PeerLive[] = []
    for (const n of names) {
      const code = liveFileCode(n)
      const t = code ? await readOr(dir + '/live/' + n) : null
      if (stopped) return
      const bst2 = t !== null ? await host.stat(dir + '/live/' + code + '.beat').catch(() => null) : null
      if (stopped) return
      const r = t === null ? null : parsePeerLive(t, now, cfg.staleS, bst2?.mtimeMs ?? 0, hold)
      if (!r || r.code !== code) continue
      const own = r.owner === '-' || !sessions ? null : await readOr(sessions + '/' + r.code + '.owner')
      if (stopped) return
      live.push({ ...r, owner: ownerShown(own, r.owner, r.sid) })
    }
    if (stopped) return
    state = onPeers(state, peersView(cfg.trust, live, busMsgs, now, null, hold))
  }

  const texts = new Map<string, RunText>()     // each run's file and (F85) .workflow.js, read as text
  const reading = new Set<string>(), unread = new Set<string>()   // F273: reads under way, and those that failed
  let runList = ''
  const relayFailed = (r: { code: number; err: string; out: string }) => {
    if (r.err === NO_SCRIPTS) return
    setNote(isRelayNote, `▲ relay-morpheus list failed: ${errorText(r.err.trim() || r.out.trim() || `exit ${r.code}`)}`)
  }

  const showRuns = (list: string, lc?: Record<string, RunLifecycle>, landed?: Record<string, string>) => {
    runList = list
    state = onRuns(state, list, ...textsOf(texts, list), lc, landed)
    state = { ...state, runs: state.runs.map(r => !r.read && unread.has(r.id) ? { ...r, read: 'failed' as const } : r) }
  }
  const readRun = async (run: RunView) => {
    if (stopped || reading.has(run.id)) return
    reading.add(run.id)
    try {
      const c = await command(`relay-resume ${run.id}`, () => host.run('relay-resume', [run.id]))
      if (stopped) return
      if (c.code !== 0) { if (!isSettled(run)) texts.delete(run.id); unread.add(run.id); return }   // F273: a finished run keeps the stages it showed
      let js: string | undefined
      const path = scriptPathOf(c.out, host.repoRoot)
      if (path) { try { js = await host.read(path) } catch { /* no script: an agents run */ } }
      texts.set(run.id, { at: runAt(run), text: c.out, js })
      unread.delete(run.id)
    } finally { reading.delete(run.id) }
  }
  // F273: the run the owner just opened, without waiting for a poll
  const readOpenedRun = async (id: string) => {
    const run = state.runs.find(r => r.id === id)
    if (!run || reading.has(id)) return
    unread.delete(id)
    showRuns(runList)
    draw()
    await readRun(run)
    if (stopped) return
    showRuns(runList)
    if (unread.has(id) && state.runs.some(r => r.id === id && r.read === 'ok')) state = { ...state, toast: keptText(id) }
    draw()
  }

  const pollRuns = async () => {
    if (stopped) return
    const r = await run('relay-list', [])
    if (stopped) return
    if (r.code !== 0) { relayFailed(r); draw(); return }
    setNote(isRelayNote, null)
    const open = needsRead(parseRuns(r.out, {}), texts, state.openRunIds)
    for (let i = 0; i < open.length; i += 2) {
      if (stopped) return
      await Promise.all(open.slice(i, i + 2).map(readRun))
    }
    if (stopped) return
    let nextLifecycles: Record<string, RunLifecycle> | undefined
    const landed: Record<string, string> = {}
    if (host.git) {
      showRuns(r.out)   // B62: the runs do not wait for git
      draw()
      // F273: the run files as they are now, not the texts kept since they were opened
      const preview = parseRuns(r.out, ...(host.list ? [{}] as const : textsOf(texts, r.out)))
      nextLifecycles = await resolveRunLifecycles(preview, {
        landed,
        repoRoot: host.repoRoot,
        git: async args => {
          if (stopped) return null
          try {
            const g = await host.git!(args)
            return { code: g.code, out: g.out }
          } catch { return null }
        },
        ...(host.list ? { listDir: async (dir: string) => (stopped ? [] : host.list!(dir)) } : {}),
        readFile: async (path: string) => (stopped ? '' : host.read(path)),
      })
    }
    if (stopped) return
    showRuns(r.out, nextLifecycles, landed)
    if (state.runs.some(x => state.toast === keptText(x.id) && !unread.has(x.id))) state = { ...state, toast: null }   // read again since
    draw()
    // F273: a finished run opened after this poll chose its reads
    for (const x of state.runs) if (isSettled(x) && !x.read && state.openRunIds.includes(x.id)) await readOpenedRun(x.id)
  }

  // Machine facts (and the red → hold rule), relay's first open run for the band, usage
  // (and relay's decision on it). On Runs its own poll reads relay.
  const pollSlow = async () => {
    if (stopped) return
    const m = await withMute(await run('pending-machine', []))
    if (stopped) return
    if (m.code === 0 && m.out.trim()) await apply(onMachine(state, m.out, Date.now()))
    else if (m.err === NO_SCRIPTS) { setNote(isScriptsNote, `▲ ${NO_SCRIPTS} - no disk, memory, lock, run or usage facts`); draw() }
    if (stopped) return
    if (state.tab !== 'runs') {
      const r = await run('relay-list', [])
      if (stopped) return
      if (r.code === 0) { setNote(isRelayNote, null); showRuns(r.out) } else relayFailed(r)
      draw()
    }
    if (stopped) return
    const u = await run('usage-level', [])
    if (stopped) return
    if (u.code === 0 && u.out.trim()) await apply(onUsage(state, u.out, Date.now()))
    await pollShift()
  }

  // F279: shift-cortana's arm (<common>/skillator/shift-cortana/on), read-only, on the slow poll -
  // the band's shift line and key O. No common dir: no line.
  const pollShift = async () => {
    if (stopped) return
    const common = host.inboxDir ? host.inboxDir.replace(/\/skillator$/, '') : null
    // A176: after stop no new read starts - each read checks first
    const io = { stat: (p: string) => (stopped ? Promise.resolve(null) : host.stat(p)), read: (p: string) => (stopped ? Promise.reject(new Error('stopped')) : host.read(p)) }
    const v = common ? await readShift(common, Date.now(), io) : null
    if (stopped) return
    state = onShift(state, v)
    draw()
  }

  // F261: the timer's local read; fetch is not part of it. A304: a read under way, the timer's own or a
  // key's, goes on to its end - only a newer read that a person asks for replaces it (gitGen) - or a slow
  // git would be cancelled at each tick and never show its commits.
  const refreshGit = async (allowFetch: boolean) => {
    if (stopped || autoRunning || (state.tab !== 'dashboard' && state.tab !== 'runs')) return
    if (state.explorer.readingSince != null) { state = gitStillReading(state, Date.now()); draw(); return }
    await apply(pollGitActivity(state))
    if (stopped || once || !allowFetch || autoRunning) return
    if (state.tab !== 'dashboard' && state.tab !== 'runs' || state.explorer.action) return
    const fx = backgroundFetchStep(state, Date.now(), autoAttemptAt)
    if (!fx) return
    autoRunning = true
    autoAttemptAt = Date.now()
    try { await apply({ state, effects: [fx] }) } finally { autoRunning = false }
  }

  return {
    get state() { return state },
    resize(cols, rows) { if (!stopped && (cols !== state.cols || rows !== state.rows)) state = { ...state, cols, rows } },
    async key(k) { if (!stopped) await apply(reduce(state, k)) },
    async point(action) { if (!stopped) await apply(point(state, action)) },
    async readAll() {
      if (stopped) return
      await guarded('board', () => pollBoard())
      if (stopped) return
      await guarded('slow', pollSlow)
      if (stopped) return
      if (state.tab === 'runs') await guarded('runs', pollRuns)
      if (stopped) return
      if (state.tab === 'explorer') await apply(enterExplorer(state))
      if (stopped) return
      if (state.tab === 'run') await runEffect(enterRunEffect())    // --tab run: read run.json (never scanned in --once)
      if (stopped) return
      if (state.tab === 'priorities') await runEffect(loadRulesEffect())   // F203: --tab priorities reads the rules list
      if (stopped) return
      if (state.tab === 'dashboard') { const e = dashboardArm(state); if (e) await runEffect(e) }   // F229: the listener line
      if (stopped) return
      if (state.tab === 'dashboard') await runEffect(releaseCheck)   // F206: push when a release is ready
      if (stopped) return
      if (state.tab === 'dashboard' || state.tab === 'runs') await apply(pollGitActivity(state))   // F261: local read, no fetch
      if (stopped) return
      if (state.tab === 'help') {
        if (!state.help) await apply(openHelp(state))
        else await runEffect({ kind: 'skill-doc', skillId: state.help.selected, then: onSkillDoc(state.help.selected) })
      }
    },
    async start() {
      draw()
      await guarded('board', () => pollBoard())
      if (stopped) return
      void guarded('slow', pollSlow)
      if (!once && host.status) void apply(readProfiles(state, false))   // B32: the profile table once at open, plainly
      // F245: the inbound mode, then the automatic Teams pull (Graph inbound) - never in --once (it writes the inbox)
      if (!once) void (async () => { await runEffect(showGraph); const a = autoPull(state, false); if (a) await apply(a) })().catch(() => {})
      if (state.tab === 'runs') void guarded('runs', pollRuns)
      if (state.tab === 'explorer') void apply(enterExplorer(state))
      if (state.tab === 'run') void runEffect(enterRunEffect())
      if (state.tab === 'priorities') void runEffect(loadRulesEffect())
      if (state.tab === 'priorities' || state.tab === 'messages') void runEffect(showCfg(false))
      if (state.tab === 'dashboard' || state.tab === 'priorities') { const e = dashboardArm(state); if (e) void runEffect(e) }   // F229
      if (state.tab === 'dashboard') void runEffect(releaseCheck)   // F206
      if (state.tab === 'dashboard' || state.tab === 'runs') void refreshGit(false)   // F261: read on open, never fetch here
      if (state.tab === 'help') {
        if (!state.help) void apply(openHelp(state))
        else void runEffect({ kind: 'skill-doc', skillId: state.help.selected, then: onSkillDoc(state.help.selected) })
      }
      if (stopped) return
      timers.push(setInterval(() => { void guarded('board', () => pollBoard()) }, BOARD_MS))
      timers.push(setInterval(() => { void guarded('slow', pollSlow) }, SLOW_MS))
      timers.push(setInterval(() => { if (state.tab === 'runs') void guarded('runs', pollRuns) }, RUNS_MS))
      // F229: a listener that died shows so within a minute while the Dashboard is up
      // F206: and whether a release is ready (push in the quick row)
      timers.push(setInterval(() => {
        if (state.tab !== 'dashboard') return
        const e = dashboardArm(state); if (e) void runEffect(e)
        void runEffect(releaseCheck)
      }, ARM_MS))
      // F245: every minute while the board is open, only with inbound poll (team.mjs gates and backs off)
      timers.push(setInterval(() => { const a = autoPull(state, true); if (a) void apply(a) }, 60_000))
      // F261: local git read while Dashboard or Workflows is up. Auto-fetch, when opted in,
      // rides this same timer and is fetch --prune only.
      timers.push(setInterval(() => { void refreshGit(true) }, 5000))
    },
    stop() {
      if (stopped) return codexStop
      stopped = true
      if (jobTick !== null) clearInterval(jobTick)
      jobTick = null
      for (const t of timers.splice(0)) clearInterval(t)
      const ownedJob = job
      job = null
      ownedJob?.stop()
      codexStop = codex?.dispose()
      return codexStop
    },
  }
}
