import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SiteScroll } from 'claude-code'
import type { Board, Machine, Member, Ticket, Usage, Watch } from '../types'
import { ARCHIVE_FILE, listView, parseArchive, parseBoard, withWorkingStates } from './lib/board'
import { meOf, parseGitConfigEmail, parseTeam, sessionTag } from './lib/team'
import { clean, yodaOf } from './lib/bandlines'
import type { Yoda } from './lib/bandlines'
import { classify, levelLine, releaseDue, MUTE_FILE, MUTED_HOW, muteKv, mutedWords, muteText, parseMachine, unmuteDue, usageFrom } from './lib/facts'
import { gitBin, NO_SCRIPTS, readUsage, runCall } from './lib/host'
import { parseRuns } from './lib/runs'
import { RELEASE_ARGS, releaseReady } from './lib/dashboard'
import { continuePrompt } from './lib/runlines'

import { HIDDEN, restoreClaudeMd, RESTORE_NOTE } from './lib/restore'
import { countsOf, pollShift, renderBand, statusText } from './band'
import { hearCommand, noteEffort, syncModel } from './health'
import { arrowRecent, buildModel, closeRecentList, collapseTickets, countDashboard, dropRecentList, isRecentUp, lineKey, PANE_ID, PANE_TITLE, readView, renderPane } from './pane'
import type { Tab } from './pane'
import { ASCII, UNI, chromeRows, windowOf } from './lib/ticketsmodel'
import { boardMoved, boardWritten, cancelPerson, clearForm, isFormUp, runAutoPriority } from './assign'
import { applyStatus } from './status'
import { applyReconcile, notePaneClosed } from './reconcile'
import { closeEngage, dropEngage, isEngageUp, pollRuns, RUNS_POLL_MS } from './runstab'
import { AGENTS_POLL_MS, noteActivity, noteSpawn, noteTurnEnd, noteTurnStart, noteWorkflowCall, pollAgents } from './agentstab'
import { agePeers, arrowMessages, boardPull, closeSetup, enterSetup, enterMessages, isSetupUp, forgetMessages, minutePull, pollInbox, pollOrch, pollPeers, unreadOf } from './messagestab'
import { pendingHandoffOf } from './lib/inbox'
import { closeRunForm, dropRunForm, enterRun, isRunFormUp, restoreJob } from './runtab'
import { arrowExplorer, backgroundFetch, cancelAction, dropAction, enterExplorer, focusExplorer, isActionBusy, isActionUp, isExplorerItem, pollGitActivity } from './explorertab'
import { arrowHelp, enterHelp, focusHelp, isHelpItem } from './helptab'
import { once, readLog, say } from './logtab'
import { closeRulePicker, loadRules, runRulesPreview } from './rules'
import { honoured } from './lib/abort'

// Wiring only (design §4): /ops, the 2 s TICKETS.md poll, team and me, the pane
// and its keys; the 60 s machine / relay / usage poll, the band, the watchdog hold on
// red, /ops resume, the status line and the CLAUDE.md restore (F48).

// The engine lists what a module reads and writes from consts of the file itself,
// so each file names its own atoms (same literal refs as pane.tsx).
const statusA = atom({ plugin: 'ops-board', key: 'status' } as const, null)
const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const boardA = atom({ plugin: 'ops-board', key: 'board' } as const, null)
const teamA = atom({ plugin: 'ops-board', key: 'team' } as const, [])
const meA = atom({ plugin: 'ops-board', key: 'me' } as const, null)
const asciiA = atom({ plugin: 'ops-board', key: 'ascii' } as const, false)
const sessionA = atom({ plugin: 'ops-board', key: 'session' } as const, null)
const sessionIdA = atom({ plugin: 'ops-board', key: 'sessionId' } as const, null)
const tabA = atom({ plugin: 'ops-board', key: 'tab' } as const, 'tickets')
const selectedA = atom({ plugin: 'ops-board', key: 'selected' } as const, null)
const ticketOffsetA = atom({ plugin: 'ops-board', key: 'ticketOffset' } as const, null)
const teamViewA = atom({ plugin: 'ops-board', key: 'teamView' } as const, null)
const narrowA = atom({ plugin: 'ops-board', key: 'narrow' } as const, false)
const machineA = atom({ plugin: 'ops-board', key: 'machine' } as const, null)
const usageA = atom({ plugin: 'ops-board', key: 'usage' } as const, null)
const profilesA = atom({ plugin: 'ops-board', key: 'profiles' } as const, null as { text: string | null; busy: boolean; at?: number } | null)   // F176, as health.tsx
const watchA = atom({ plugin: 'ops-board', key: 'watch' } as const, { level: 'green', reasons: [] })
const notesA = atom({ plugin: 'ops-board', key: 'notes' } as const, [])
const relayA = atom({ plugin: 'ops-board', key: 'relay' } as const, null)
const releaseA = atom({ plugin: 'ops-board', key: 'release' } as const, false)
const runsA = atom({ plugin: 'ops-board', key: 'runs' } as const, [])
const runsOpenA = atom({ plugin: 'ops-board', key: 'runsOpen' } as const, ['runs', 'workflows', 'commits'])
const messagesA = atom({ plugin: 'ops-board', key: 'messages' } as const, [])
const msgReadA = atom({ plugin: 'ops-board', key: 'msgRead' } as const, null)
const yodaA = atom({ plugin: 'ops-board', key: 'yoda' } as const, null)
// F235: TICKETS-archive.md's closed rows, in a state value of their own - a big archive never pushes the
// board's value over the host's cap (B4); pane.tsx joins them to the board for the Dashboard
const archiveA = atom({ plugin: 'ops-board', key: 'archive' } as const, [] as Ticket[])

const MAX_READ = 4 * 1024 * 1024
const POLL_MS = 2000
const SLOW_MS = 60_000                 // machine facts, relay, usage
const norm = (p: string) => p.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')

// Module state is per load: a hot reload starts a fresh module, so it re-arms.
let armed = false
let email: string | null = null
let envMe: string | null = null            // F80: SKILLATOR_ME, as ticket-meta whoami reads it
let teamSeen = ''
let heartbeat: { path: string; sid: string; at: number } | null = null
let ownerSeen = 'none'                      // F97: the session owner file's mtime:size, 'none' when absent
let lastScroll: SiteScroll = { offset: 0, bodyRows: 0 }
let lastCols = 54
let lastStatus: string | null = null
let lockSig = ''
let scriptsNoted = false
let asciiDue = false                        // A291: after a /clear or a failed read, until the ASCII choice is in the state
let asciiNow: boolean | null = null         // A291: the ASCII choice in use, kept over a /clear; null = not read yet
let decidedLine: string | null = null      // the level line relay-morpheus last decided on
let holdOutcome: string | null = null      // while red: '' held, else why the hold failed; null = not red
let yodaSeen = ''                           // F219: grayskull.md's path|mtime:size last read
let archiveSeen = ''                        // F235: TICKETS-archive.md's path|mtime:size last read
let escCloses = false                       // A302: a form is up, so Esc closes the pane; as last drawn, kept over a /clear
let escDue = false                          // A302: a /clear took that form: Esc is to be the board's own again
const mainRoots: Record<string, string> = {} // F219: repo root -> its main checkout, resolved once

// B73: what a poll needs of the board in $.state - its stamp, its worked tickets, its counts - so an
// unchanged tick never reads the whole board (3 MB of tickets) back.
type Light = Board & { counts: ReturnType<typeof countsOf> }   // tickets: the worked ones only
let light: Light | null = null
let lightAt = 0                             // boardWritten() as `light` was made
const lightOf = (b: Board): Light => ({ ...b, tickets: b.tickets.filter(t => t.box === '~' && t.workingSession), counts: countsOf(b) })
async function boardSeen($: EngineInterface): Promise<Light | null> {
  if (lightAt !== boardWritten()) { lightAt = boardWritten(); light = null }   // an assign wrote the board itself
  if (!light) { const b = await read($, boardA); light = b && lightOf(b) }   // a hot reload: the state outlived the module
  return light
}

async function setBoard($: EngineInterface, next: Board, force = false) {
  const cur = await boardSeen($)
  if (!force && cur && cur.path === next.path && cur.error === next.error && cur.mtimeMs === next.mtimeMs && cur.size === next.size) return
  await update($, boardA, () => next)
  light = lightOf(next)
  await boardMoved($)
}

const failed = (path: string, error: string): Board => ({ path, mtimeMs: 0, size: 0, tickets: [], error })
const TOO_BIG = 'TICKETS.md is over 4 MiB - not read; /archive-zordon moves the closed rows out'
const notLoaded = (e: unknown) =>
  `TICKETS.md not loaded: ${String((e as Error)?.message ?? e)} - /archive-zordon moves the closed rows out`

// The board at path. Only a stat that fails is "no TICKETS.md"; a read the engine
// refuses or a parse that throws names its error (a big board read as missing, before).
async function loadBoard($: EngineInterface, path: string, st: { mtimeMs: number; size: number }): Promise<Board> {
  if (st.size > MAX_READ) return failed(path, TOO_BIG)
  try { return parseBoard(await $.fs.read(path), path, st.mtimeMs, st.size) } catch (e) { return failed(path, notLoaded(e)) }
}
// F235: TICKETS-archive.md beside the board, re-read when it moved. Missing, over MAX_READ, unreadable or
// too big for its state value: none - the board loads all the same.
async function loadArchive($: EngineInterface, root: string, force: boolean) {
  const path = root + '/' + ARCHIVE_FILE
  let st: { mtimeMs: number; size: number } | null = null
  try { st = await $.fs.stat(path) } catch { /* no archive */ }
  const sig = st ? `${path}|${st.mtimeMs}:${st.size}` : path + '|none'
  if (!force && sig === archiveSeen) return
  archiveSeen = sig
  let rows: Ticket[] = []
  if (st && st.size <= MAX_READ) { try { rows = parseArchive(await $.fs.read(path)) } catch { rows = [] } }
  if (!rows.length && !(await read($, archiveA)).length) return   // B73: none still - the Dashboard need not count again
  try { await update($, archiveA, () => rows) } catch { await update($, archiveA, () => []).catch(() => {}) }
  await boardMoved($)
}

// B4: the pane holds the board in one $.state value, which the host caps at 4194304
// characters of JSON. Title and line both carry a ticket's text, so a 3.8 MB board of
// long lines came to 7.7 M and never loaded. The pane draws a title on one row and a
// line wrapped under it, so it keeps the head of each; /list-tickets reads the file whole.
const TITLE_MAX = 200
const LINE_MAX = 2000
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const held = (b: Board): Board => (b.error ? b
  : { ...b, tickets: b.tickets.map(t => ({ ...t, title: clip(t.title, TITLE_MAX), line: clip(t.line, LINE_MAX) })) })

// F219: the main checkout of root - the parent of git's common dir; root itself when git
// cannot say (not cached, so the next poll asks again).
async function mainRoot($: EngineInterface, root: string): Promise<string> {
  if (mainRoots[root]) return mainRoots[root]!
  try {
    const bin = await gitBin($)
    const r = bin ? await $.process.run([bin, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: root, timeoutMs: 10000 }) : null
    if (r?.exitCode === 0 && r.stdout.trim()) return (mainRoots[root] = norm(r.stdout.trim()).replace(/\/[^/]*$/, '') || root)
  } catch { /* root */ }
  return root
}

// B73: one poll at a time. A tick while one runs is skipped; a forced poll waits for it, then reads
// again - every forced poll that waits shares that one.
let polling: Promise<void> | null = null
let forced: Promise<void> | null = null
async function poll($: EngineInterface, force = false): Promise<void> {
  if (polling && !force) return
  if (polling) return forced ??= polling.catch(() => {}).then(() => { forced = null; return poll($, true) })
  polling = pollOnce($, force).finally(() => { polling = null })
  return polling
}

// One poll: TICKETS.md re-read when its mtime or size moved; team.md likewise.
// force (F78's `r`): both re-read whatever their stat says.
async function pollOnce($: EngineInterface, force: boolean) {
  // F222: the band's model segment follows a /model switch on the next poll; a failed read keeps the last
  await syncModel($)
  const repo = await $.session.repo()
  if (!repo) {
    yodaSeen = ''
    if (await read($, yodaA) !== null) await update($, yodaA, () => null)       // F219: no repo, no yoda segment
    return setBoard($, failed('', 'not a git repo - no TICKETS.md board here'))
  }
  // F97: the F92 session owner file - ticket-meta iam writes it after the mod armed, so it
  // is stat'ed each poll; the tag follows a /clear (a new session id, no session.start).
  let tag: string | null = null, sid: string | null = null
  try {
    sid = await $.session.id()
    tag = sessionTag(await $.env.get('SKILLATOR_SESSION'), sid)
  } catch { sid = null; tag = null }
  if (sid !== null && sid !== await read($, sessionIdA)) {   // F310: full host id for HEALTH; A291: a failed read is no /clear
    light = null                               // B73: a /clear starts without the board: looked at again below
    archiveSeen = yodaSeen = teamSeen = ''     // A281: and without the archive, the yoda level and the team
    lockSig = ''                               // A291: and without the notes, the hold decision, the messages and ASCII
    scriptsNoted = false
    decidedLine = holdOutcome = null
    await forgetMessages($)
    await restoreJob($)                        // A295: and without the running Build job
    asciiDue = true
    void restoreClaudeMd($, 'report').then(add => addNotes($, add, isHiddenNote)).catch(() => {})
    if (escCloses) {                           // A302: and without the form, whose Esc still closes the pane
      escDue = true
      escCloses = false
      $.clock.after(0, () => { void freeEsc($).catch(() => {}) })   // on its own: a press that polls still reads the form
    }
    await update($, sessionIdA, () => sid)
  }
  if (asciiDue) asciiDue = !await loadAscii($)   // a failed read is tried again on the next poll
  const root = norm(repo.root)
  const path = root + '/TICKETS.md'
  let st: { mtimeMs: number; size: number } | null = null
  try { st = await $.fs.stat(path) } catch { /* no board */ }
  if (!st) await setBoard($, failed(path, `no TICKETS.md at ${root}`))
  else {
    const cur = await boardSeen($)
    if (force || !cur || cur.error || cur.path !== path || cur.mtimeMs !== st.mtimeMs || cur.size !== st.size) {
      // the engine can refuse to hold the parsed board too - say so, not "missing"
      try { await setBoard($, held(await loadBoard($, path, st)), force) } catch (e) { await setBoard($, failed(path, notLoaded(e))) }
    }
  }
  await loadArchive($, root, force)
  // F219: the band's yoda segment - the level is per repo, so the main checkout's grayskull.md
  // (a worktree shows it too); re-read when it moved; missing is off, a failed read keeps the last
  const gsPath = (await mainRoot($, root)) + '/.skillator/grayskull.md'
  let gst: { mtimeMs: number; size: number } | null = null
  try { gst = await $.fs.stat(gsPath) } catch { /* missing, or unreadable: below */ }
  const gsig = gst ? `${gsPath}|${gst.mtimeMs}:${gst.size}` : gsPath + '|none'
  if (force || gsig !== yodaSeen) {
    let yoda: Yoda | null = null
    if (!gst) yoda = await $.fs.exists(gsPath).catch(() => true) ? null : 'off'
    else { try { yoda = yodaOf(await $.fs.read(gsPath)) } catch { /* keep the last known */ } }
    if (yoda) {
      yodaSeen = gsig
      if (yoda !== await read($, yodaA)) await update($, yodaA, () => yoda)
    }
  }
  const teamPath = root + '/.skillator/team.md'
  let seen = 'none'
  try { const st = await $.fs.stat(teamPath); seen = `${st.mtimeMs}:${st.size}` } catch { /* no team file */ }
  if (tag !== await read($, sessionA)) await update($, sessionA, () => tag)        // F109: the band shows it
  const ownerPath = tag ? `${root}/.skillator/sessions/${tag}.owner` : null
  let oseen = 'none'
  if (ownerPath) { try { const st = await $.fs.stat(ownerPath); oseen = `${st.mtimeMs}:${st.size}` } catch { /* no owner */ } }
  const now = await $.clock.now()
  if (tag && sid && ownerPath && oseen !== 'none') {
    const path = ownerPath.replace(/\.owner$/, '.live')
    if (heartbeat?.path !== path || heartbeat.sid !== sid || now - heartbeat.at >= SLOW_MS) {
      try {
        const owner = await $.fs.read(ownerPath)
        if (owner.split(/\r?\n/)[1] === 'session: ' + sid) {
          await $.fs.write(path, 'session: ' + sid + '\n')
          heartbeat = { path, sid, at: now }
        }
      } catch { /* liveness remains unverified */ }
    }
  }
  const worked = await boardSeen($)
  if (worked?.path === path) {
    const next = await withWorkingStates(worked, root, now, p => $.fs.stat(p), p => $.fs.read(p))
    if (next !== worked) {
      const states = new Map(next.tickets.map(t => [t.workingSession, t.workingState]))
      let isSame = false
      await update($, boardA, board => {
        isSame = board?.path === worked.path && board.mtimeMs === worked.mtimeMs && board.size === worked.size && board.error === worked.error
        return isSame && board ? { ...board, tickets: board.tickets.map(t => (t.box === '~' && states.has(t.workingSession) ? { ...t, workingState: states.get(t.workingSession) } : t)) } : board
      })
      light = isSame ? { ...worked, tickets: next.tickets } : null   // the board moved meanwhile: looked at anew
    }
  }
  if (force || seen !== teamSeen || oseen !== ownerSeen) {
    teamSeen = seen
    ownerSeen = oseen
    let t: Member[] = []
    if (seen !== 'none') { try { t = parseTeam(await $.fs.read(teamPath)) } catch { t = [] } }
    let owner: string | null = null
    if (ownerPath && oseen !== 'none') {
      // F109: line 2 naming another session (a colliding code) makes the file nobody's
      try {
        const rows = (await $.fs.read(ownerPath)).split(/\r?\n/)
        owner = rows[1] && rows[1] !== `session: ${sid ?? tag}` ? null : clean(rows[0] ?? '')
      } catch { owner = null }
    }
    await update($, teamA, () => t)
    await update($, meA, () => meOf(t, email ?? '', envMe, owner))
  }
  await pollInbox($).catch(() => {})       // F66: the Teams inbox, re-read when it moved
  await pollPeers($, tag).catch(() => {})  // F276: the read-only peer channel, beside the inbox; F277: tag marks (you)
  await pollOrch($).catch(() => {})        // F306b: the orchestrator file, beside the peer channel (read-only)
  await updateStatus($)
  await countDashboard($).catch(() => {})
}

// F78: the Tickets tab's `r` - a forced poll, then a toast with what loaded.
async function refresh($: EngineInterface) {
  await poll($, true)
  const b = await read($, boardA)
  say($, b?.error ? `ops board: ${b.error}`
    : `ops board: refreshed - ${b?.tickets.length ?? 0} tickets, ${(await read($, teamA)).length} people`)
}

// ---- F48: machine facts, the watchdog, relay, usage, status line, notes ----

async function addNotes($: EngineInterface, add: string[], drop: (n: string) => boolean = () => false) {
  await update($, notesA, xs => [...xs.filter(n => !drop(n)), ...add.filter(n => !xs.includes(n) || drop(n))])
}

// The status line (F95: pending | in progress | total · 5h), set only when its text changes.
async function updateStatus($: EngineInterface) {
  const board = await boardSeen($)
  if (!board) return
  const handoff = pendingHandoffOf(await read($, messagesA), await read($, msgReadA), await read($, teamA))
  const text = statusText(board.counts, await read($, usageA), await $.clock.now(), await read($, meA), handoff)
  if (text === lastStatus) return
  lastStatus = text
  $.ui.status(text)
}

function redFix(w: Watch): string {
  const disk = w.reasons.some(r => r.startsWith('disk')), mem = w.reasons.some(r => r.startsWith('mem'))
  return disk && mem ? 'Free disk space and memory' : mem ? 'Free memory' : 'Free space'
}
const isLockNote = (n: string) => /^▲ \d+ stale locks?, not deleted:/.test(n)
const isHiddenNote = (n: string) => n.startsWith('▲ ') && n.includes(HIDDEN)

function lockNote(m: Machine): string {
  const w = Math.max(30, ...m.locks.map(l => l.path.length + 2))
  const n = m.locks.length
  return [`▲ ${n} stale lock${n === 1 ? '' : 's'}, not deleted:`,
    ...m.locks.map(l => `    ${l.path.padEnd(w)}${`${l.ageMin} min`.padEnd(9)}${l.holder}`.trimEnd()),
    '  remove them yourself, or ask Claude to check and clear them'].join('\n')
}

// New facts: classify; while red, every reading checks the hold (its HOLD fact) and,
// when it is not set, holds through relay-morpheus - so a failed hold is tried again
// and a release from outside is held again. A toast says why and how to clear it only
// when the outcome changes. Stale locks are listed in a note, never deleted.
// B45: held and green (releaseDue) - released; the answer is returned for the caller to show.
async function applyMachine($: EngineInterface, m: Machine): Promise<string | null> {
  if (unmuteDue(m)) {
    try {
      await writeMute($, '')
      const { mute: _, ...rest } = m
      m = rest
      say($, 'watchdog unmuted - memory reads green; memory red holds again')
    } catch { /* the next reading tries again */ }
  }
  const w = classify(m)
  await update($, machineA, () => m)
  await update($, watchA, () => w)
  let released: string | null = null
  if (w.level !== 'red') {
    holdOutcome = null
    if (releaseDue(m, w)) {
      const said = await release($, ' - the reading is green')
      // a failure stays quiet: still "held", /ops resume says why; "not held" has nothing to say
      released = (await read($, machineA))?.hold || said.startsWith('watchdog: not held') ? null : said
    }
  } else if (m.hold === null) {
    const r = await runCall($, 'relay-hold', [w.reasons.join('; ')])
    if (r.code === 0 && r.out.trim() === 'watchdog: off') return null
    const ran = r.argv.length ? `\nran: ${r.argv.join(' ')}` : ''
    const why = r.code === 0 ? '' : r.err.trim() || r.out.trim() || `exit ${r.code}`
    if (why !== holdOutcome) {
      if (!why) {
        say($, `■ HOLD - ${w.reasons.join('. ')}. New relay stages and GREEN runs are held. ${redFix(w)}, then /ops resume.${ran}`)
      } else {
        say($, `■ ${w.reasons.join('. ')} - the watchdog hold could not be set: ${why}${ran}`)
        await addNotes($, [`■ watchdog hold not set: ${why}${ran.replace('\n', ' - ')}`])
      }
    }
    holdOutcome = why
  } else if (holdOutcome === null) holdOutcome = ''          // red and already held: nothing to do
  const sig = m.locks.map(l => l.path).sort().join('|')
  if (sig !== lockSig) {
    lockSig = sig
    await addNotes($, m.locks.length ? [lockNote(m)] : [], isLockNote)
  }
  return released
}

// F87: the mute file beside the hold - repo.root is the main checkout's for a worktree.
async function mutePath($: EngineInterface): Promise<string> {
  const repo = await $.session.repo()
  if (!repo) throw new Error('not a git repo')
  return norm(repo.root) + '/' + MUTE_FILE
}
async function readMute($: EngineInterface): Promise<string> {
  try { return muteKv(await $.fs.read(await mutePath($))) } catch { return '' }   // none: not muted
}
async function writeMute($: EngineInterface, text: string) {
  await $.fs.write(await mutePath($), text ? text + '\n' : '')
}

async function pollMachine($: EngineInterface) {
  const r = await runCall($, 'pending-machine', [])
  if (r.code === 0 && r.out.trim()) {
    const released = await applyMachine($, parseMachine(r.out + await readMute($), await $.clock.now()))
    if (released) say($, released)
    return
  }
  // Failed: the last facts stay (the band shows their age).
  if (r.err === NO_SCRIPTS && !scriptsNoted) {
    scriptsNoted = true
    await addNotes($, [`▲ ${NO_SCRIPTS} - no disk, memory or lock facts`])
  }
}

// relay: the first run of `relay-morpheus list` not all done, "RUN-0012 2/4". On the
// Runs tab its own 30 s poll lists relay and sets this too: one relay list per cycle.
async function pollRelay($: EngineInterface) {
  const tab = await read($, tabA)
  if (tab === 'runs' || tab === 'dashboard') return
  const r = await runCall($, 'relay-list', [])
  if (r.code !== 0) return
  const run = parseRuns(r.out, {}).find(x => x.done < x.total)
  const text = run ? `${run.id} ${run.done}/${run.total}` : null
  if (text !== await read($, relayA)) await update($, relayA, () => text)
}

// A reading with no window keeps the last one's: it then shows its age, never as live.
async function setUsage($: EngineInterface, u: Usage) {
  await update($, usageA, prev => ({
    ...u,
    five: u.five ?? prev?.five ?? null,
    seven: u.seven ?? prev?.seven ?? null,
    decision: prev?.decision ?? null,
  }))
  await updateStatus($)
  await decide($).catch(() => {})
}

// F49: the hold decision is relay-morpheus's own (`chain decide --level`), on this
// session's line - stale figures left out, never empty. Asked again only when the line
// changes (a new figure, or one going stale); a failed ask leaves the decision unknown.
async function decide($: EngineInterface) {
  const u = await read($, usageA)
  if (!u) return
  const line = levelLine(u, await $.clock.now())
  if (line === decidedLine) return
  decidedLine = line
  const r = await runCall($, 'relay-decide', [line])
  const word = r.code === 0
    ? r.out.split('\n').map(s => s.trim()).find(s => /^(RELEASE|HOLD) \S+( 7d)?$|^UNOBSERVABLE$/.test(s)) ?? null
    : null
  if (!word) decidedLine = null
  await update($, usageA, cur => (cur ? { ...cur, decision: word } : cur))
}

async function pollUsage($: EngineInterface) {
  let u: Usage
  try { u = await readUsage($, await $.clock.now()) } catch { return }
  await setUsage($, u)
}

// F206: a release commit not yet on the upstream adds push to the quick rows (Dashboard and band).
// A failed or absent read is not ready - the word only shows on a reading that says so.
async function pollRelease($: EngineInterface) {
  const repo = await $.session.repo()
  const bin = repo ? await gitBin($) : null
  let ready = false
  if (repo && bin) {
    const r = await $.process.run([bin, ...RELEASE_ARGS], { cwd: repo.root, timeoutMs: 10000 })
    ready = releaseReady(r.exitCode, r.stdout)
  }
  if (ready !== await read($, releaseA)) await update($, releaseA, () => ready)
}

let slow = false                          // B73: one at a time, as poll
async function slowPoll($: EngineInterface) {
  if (slow) return
  slow = true
  try {
    await pollMachine($).catch(() => {})
    await pollRelay($).catch(() => {})
    await pollUsage($).catch(() => {})
    await pollRelease($).catch(() => {})
    await pollShift($).catch(() => {})      // F279: shift-cortana's arm - the band's line and its toast
  } finally { slow = false }
}

// B73: a timer whose tick is skipped while the last one still runs.
function every($: EngineInterface, ms: number, run: () => Promise<unknown>) {
  let busy = false
  $.clock.every(ms, () => {
    if (busy) return
    busy = true
    void run().catch(() => {}).finally(() => { busy = false })
  })
}

// /ops resume: re-read the facts; only a fresh reading that is not red releases (a
// failed or empty reading refuses - an earlier poll's facts never release a hold);
// relay-morpheus releases it, and the answer shows what it said and the command that ran.
async function resume($: EngineInterface): Promise<string> {
  const r = await runCall($, 'pending-machine', [])
  if (r.code !== 0 || !r.out.trim()) return 'could not read the machine facts - not released'
  const m = parseMachine(r.out + await readMute($), await $.clock.now())
  const released = await applyMachine($, m)     // B45: held and not red - released there
  const w = await read($, watchA)          // as applied: an unmute there counts
  if (w.level === 'red') return `still red: ${w.reasons.join('; ')} - not released`
  return released ?? release($)
}

// relay-morpheus releases the hold; the answer shows what it said and the command that ran.
async function release($: EngineInterface, after = ''): Promise<string> {
  const rel = await runCall($, 'relay-release', [])
  if (!rel.argv.length) return rel.err || NO_SCRIPTS
  const said = rel.out.trim() || rel.err.trim()
  const ran = `ran: ${rel.argv.join(' ')}`
  if (rel.code !== 0) return `release failed (exit ${rel.code}): ${said || 'no output'}\n${ran}`
  const cur = await read($, machineA)
  if (cur) {
    const freed: Machine = { ...cur, hold: null }
    await update($, machineA, () => freed)
    await update($, watchA, () => classify(freed))
  }
  return `${said}${after}\n${ran}`
}

// The Health tab's `c`: usage and machine read, a green hold released, the open run's continue prompt sent.
async function resumeCli($: EngineInterface) {
  await pollUsage($).catch(() => {})
  await pollMachine($).catch(() => {})
  const m = await read($, machineA)
  const w = await read($, watchA)
  if (m?.hold && w.level !== 'red') {
    await release($).catch(() => {})
  }
  const relay = await read($, relayA)
  const runs = await read($, runsA)
  const run = runs?.find(r => r.done < r.total)
  const runId = relay ? relay.split(' ')[0] : run?.id ?? null
  const cmd = runId ? continuePrompt(runId) : '/skillator:relay-morpheus resume'
  if (runId) {
    await runCall($, 'relay-queue-add', [runId]).catch(() => {})
  }
  const redNote = m?.hold && w.level === 'red' ? ` (still red: ${w.reasons.join('; ')} - not released)` : ''
  // B48: the slash fallback is run as a command (the host refuses it as a prompt); the press awaits neither,
  // as engageGo does - the sent toast follows the host's acceptance, a refusal says so instead
  const sent = runId ? $.prompt.submit({ text: cmd }) : $.command.run({ command: 'skillator:relay-morpheus', args: 'resume' })
  await Promise.resolve(sent).then(
    r => { say($, r && 'drop' in r && r.drop !== undefined ? `■ Resume not sent: ${cmd} - ${r.drop}` : `✓ Resume sent to CLI: ${cmd}${redNote}`) },   // A282
    err => { say($, `■ Resume not sent: ${cmd} - ${err instanceof Error ? err.message : String(err)}`) })
}

// F87: /ops resume force - releases whatever the reading, after writing the mute (so no
// poll, here or in the ops app, holds again on memory red in between). The free memory at
// the time rides in the mute file; disk red still holds on the next reading.
async function forceResume($: EngineInterface): Promise<string> {
  const r = await runCall($, 'pending-machine', [])
  const now = await $.clock.now()
  const m = r.code === 0 && r.out.trim() ? parseMachine(r.out, now) : null
  const mute = muteText(now, m?.memFree ?? null)
  try { await writeMute($, mute) } catch (e) { return `could not write ${MUTE_FILE}: ${String((e as Error)?.message ?? e)} - not released` }
  if (m) await update($, machineA, () => ({ ...m, mute }))
  const out = await release($, `\n${mutedWords(mute)}, ${mute.slice(mute.indexOf(' ') + 1)} - ${MUTED_HOW}`)
  if (m) await applyMachine($, { ...m, hold: null, mute })      // disk red holds again here
  return out
}

// F87: /ops watchdog on - the mute ends; a red reading holds again now.
async function watchdogOn($: EngineInterface): Promise<string> {
  try { await writeMute($, '') } catch (e) { return `could not write ${MUTE_FILE}: ${String((e as Error)?.message ?? e)}` }
  await pollMachine($).catch(() => {})
  return 'watchdog on: memory red holds again'
}

// At start: a hidden CLAUDE.md is reported (never moved: a GREEN may be running), and
// what the last session's end restored is shown once.
async function startNotes($: EngineInterface) {
  const add: string[] = []
  try {
    const kept = await $.store.get(RESTORE_NOTE)
    if (Array.isArray(kept)) add.push(...kept.filter((x): x is string => typeof x === 'string'))
    if (kept !== undefined) await $.store.delete(RESTORE_NOTE)
  } catch { /* no store: nothing kept */ }
  try { add.push(...await restoreClaudeMd($, 'report')) } catch { /* reported next start */ }
  await addNotes($, add, isHiddenNote)
}

async function loadEmail($: EngineInterface) {
  try { envMe = (await $.env.get('SKILLATOR_ME')) || null } catch { envMe = null }
  const repo = await $.session.repo()
  email = null
  try {
    const git = await gitBin($)                    // A150: absolute on Windows; none: no email
    if (git) {
      const r = await $.process.run([git, 'config', 'user.email'], repo ? { cwd: repo.root, timeoutMs: 10000 } : { timeoutMs: 10000 })
      email = r.exitCode === 0 ? r.stdout.trim().toLowerCase() || null : null
    }
  } catch { email = null }
  if (!email) {
    const candidates: string[] = []
    if (repo) candidates.push(norm(repo.root) + '/.git/config')
    try { const h = await $.env.get('HOME'); if (h) candidates.push(norm(h) + '/.gitconfig') } catch { /* ignore */ }
    try { const h = await $.env.get('USERPROFILE'); if (h) candidates.push(norm(h) + '/.gitconfig') } catch { /* ignore */ }
    for (const c of candidates) {
      try {
        const parsed = parseGitConfigEmail(await $.fs.read(c))
        if (parsed) { email = parsed; break }
      } catch { /* ignore */ }
    }
  }
}

// ASCII glyphs: the choice in use, else SKILLATOR_ASCII or the stored /ops ascii choice. False = not read, nothing changed.
async function loadAscii($: EngineInterface): Promise<boolean> {
  try {
    if (asciiNow === null) {
      const env = ((await $.env.get('SKILLATOR_ASCII')) ?? '').toLowerCase()
      const stored = await $.store.get('ascii')
      asciiNow ??= ['1', 'true', 'yes'].includes(env) || stored === true   // an /ops ascii meanwhile wins
    }
    await update($, asciiA, () => asciiNow === true)
    return true
  } catch { return false }
}

// Arms the poll once per load: from session.start, or from the first draw or
// command when the module was reloaded mid-session (session.start does not re-fire).
async function arm($: EngineInterface) {
  if (armed) return
  armed = true
  await loadEmail($)
  await poll($)
  $.clock.every(POLL_MS, () => { void poll($).catch(() => {}) })
  // B73: nothing below waits for the first slow poll (it can take over a minute on a big repo)
  void slowPoll($).catch(() => {})
  $.clock.every(SLOW_MS, () => { void slowPoll($).catch(() => {}) })
  // F245: the automatic Teams pull - once as the board opens (inbound view / poll), then the minute
  // only with inbound poll (every minute on); team.mjs gates and backs off
  void boardPull($).catch(() => {})
  every($, 60_000, () => minutePull($))
  every($, 10_000, async () => { const tab = await read($, tabA); if (tab === 'peers' || tab === 'orchestrator') await agePeers($) })   // B73: the ages shown
  every($, 30_000, async () => { if (await read($, tabA) === 'dashboard') await agePeers($) })
  // F50 + F282: re-read relay every 30 s while Runs, Dashboard, or Tickets is shown.
  every($, RUNS_POLL_MS, async () => { const tab = await read($, tabA); if (tab === 'runs' || tab === 'dashboard' || tab === 'tickets') await pollRuns($) })
  // F53: the agents list is re-read every 5 s while Workflows (F93: its Agents section) is the tab shown.
  every($, AGENTS_POLL_MS, async () => { const tab = await read($, tabA); if (tab === 'runs' || tab === 'dashboard') await pollAgents($) })
  every($, 5000, async () => {
    const tab = await read($, tabA)
    if (tab === 'dashboard' || tab === 'runs') {
      await pollGitActivity($, true)
      await backgroundFetch($)
    }
  })
}

// A form (or the recent list) is up: Esc is its Cancel.
async function isEscTaken($: EngineInterface): Promise<boolean> {
  return (await isFormUp($)) || (await isRunFormUp($)) || (await isEngageUp($)) || (await isActionUp($)) || (await isRecentUp($))
}

// A302: after a /clear the board opened once more without closeOnEscape. No focus: the keys stay where they are.
// The two flags are read last: a board closed meanwhile stays closed, a form drawn meanwhile keeps its Esc.
async function freeEsc($: EngineInterface) {
  if (!(await isEscTaken($)) && !(await isSetupUp($)) && escDue && !escCloses) await $.ui.open({ id: PANE_ID, title: PANE_TITLE })
  escDue = false
}

// closeOnEscape is set anew by every ui.open: while a form is up it stays, so Esc is
// still the form's Cancel after a re-open.
async function openPane($: EngineInterface, asked: boolean) {
  const esc = await isEscTaken($) || await isSetupUp($) ? { closeOnEscape: true as const } : {}
  const r = await $.ui.open(asked ? { id: PANE_ID, title: PANE_TITLE, focus: true, ...esc } : { id: PANE_ID, title: PANE_TITLE, ...esc })
  await update($, narrowA, () => !r.isPlaced)
  if (r.isPlaced && ['dashboard', 'runs'].includes(await read($, tabA))) void pollGitActivity($).catch(() => {})
  return r
}

const TAB_NAME: Record<Tab, string> = { tickets: 'Tickets', runs: 'Workflows', health: 'Health', messages: 'Messages', explorer: 'Explorer', run: 'Build', help: 'Help', log: 'Log', dashboard: 'Dashboard', priorities: 'Setup', docs: 'Docs', peers: 'Peers', orchestrator: 'Orchestrator' }
// F76: /ops workflows opens the Workflows tab (id runs) with its Workflows section open; /ops runs is
// an alias that opens it with its Runs section open. F93: /ops agents opens it with its Agents section
// open; /ops build opens tab run, /ops run an alias. F160: /ops help and /ops guide open tab help.
const WORDS = ['tickets', 'workflows', 'runs', 'health', 'messages', 'agents', 'explorer', 'build', 'run', 'help', 'guide', 'log', 'dashboard', 'setup', 'priorities', 'docs', 'peers', 'orchestrator', 'orch']
const SECTION_OF: Record<string, 'runs' | 'workflows' | 'agents'> = { runs: 'runs', workflows: 'workflows', agents: 'agents' }
const OPS_ARGS = '[tickets|workflows|health|messages|peers|orchestrator|explorer|build|log|help|dashboard|setup|docs|resume [force]|watchdog on|watchdog off|watchdog status]'
const USAGE = `usage: /ops ${OPS_ARGS} - runs and agents open Workflows too, run opens Build, guide opens Help;`
  + ' resume force releases the hold whatever the reading and mutes memory red until it reads green once (watchdog on unmutes)'

export const register: Register = on => {
  on('session.start', ($, e, next) => honoured(next.signal, async () => {
    asciiNow = null
    asciiDue = !await loadAscii($)
    await $.command.register({
      name: 'ops',
      description: 'Open the ops board pane: dashboard, TICKETS.md board, workflows (relay runs, Workflow runs and agents), health, Teams messages, explorer, build entries, popup log and skills help',
      argumentHint: OPS_ARGS,
    })
    await $.command.register({
      name: 'list-tickets',
      description: 'List the TICKETS.md board (tickets-zordon text format), no model turn',
      argumentHint: '[status] [app:<a>] [@person] [prefix|ID] [all]',
    })
    await $.command.register({
      name: 'pending',
      description: 'What is pending: board counts, runs, sessions, machine (pending script), no model turn',
    })
    void startNotes($).catch(() => {})
    void arm($).catch(() => {})
    void openPane($, false).catch(() => {})
    return next(e)
  }))

  // F50: /list-tickets and /pending answer on their own - { text }, no next, no model turn.
  on('command.run', { command: 'list-tickets' }, ($, e, next) => honoured(next.signal, async () => {
    const repo = await $.session.repo()
    if (!repo) return { text: 'not a git repo - no TICKETS.md board here' }
    const path = norm(repo.root) + '/TICKETS.md'
    let st: { mtimeMs: number; size: number }
    try { st = await $.fs.stat(path) } catch { return { text: `no TICKETS.md at ${norm(repo.root)}` } }
    const board = await loadBoard($, path, st)
    return { text: board.error ?? listView(board, e.args) }
  }))

  on('command.run', { command: 'pending' }, ($, e, next) => honoured(next.signal, async () => {
    const r = await runCall($, 'pending', [])
    if (!r.argv.length) return { text: r.err || NO_SCRIPTS }
    if (r.code === 0) return { text: r.out }
    const why = r.err.trim() || r.out.trim() || `exit ${r.code}`
    return { text: `pending failed (exit ${r.code}): ${why}\nran: ${r.argv.join(' ')}` }
  }))

  on('command.run', { command: 'ops' }, ($, e, next) => honoured(next.signal, async () => {
    void arm($).catch(() => {})
    const word = e.args.trim().toLowerCase().split(/\s+/).join(' ')
    if (word === 'ascii') {
      const value = asciiNow = !(asciiNow ?? await read($, asciiA))
      await update($, asciiA, () => value)
      await $.store.set('ascii', value)
      const text = value ? 'ops board: ASCII glyphs on - /ops ascii again for Unicode' : 'ops board: Unicode glyphs on'
      await say($, text)
      return { text }
    }
    if (word === 'resume') return { text: await resume($) }
    if (word === 'resume force') return { text: await forceResume($) }       // F87
    if (word === 'watchdog off' || word === 'watchdog on' || word === 'watchdog status') {
      const mode = word.slice('watchdog '.length)
      const r = await runCall($, 'relay-watchdog-mode', [mode])
      if (r.code !== 0) return { text: r.err.trim() || r.out.trim() || 'watchdog command failed' }
      if (mode === 'on') return { text: await watchdogOn($) }
      if (mode === 'off') await pollMachine($).catch(() => {})
      return { text: r.out.trim() }
    }
    if (word === 'reset' || word === '--reset') {
      if (await isActionBusy($)) return { text: 'git action is still running; wait for its result' }
      await clearForm($)
      await closeSetup($)
      await dropRunForm($)
      await dropEngage($)
      await dropAction($)
      if ((await read($, tabA)) !== 'tickets') await collapseTickets($)   // F202: back to Tickets collapses
      await update($, tabA, () => 'tickets')
      decidedLine = null
      void poll($, true).catch(() => {})
      void slowPoll($).catch(() => {})
      await openPane($, true)
      const text = 'ops board reset - forms cleared and polls restarted.'
      await say($, text)
      return { text }
    }
    if (word && !WORDS.includes(word)) return { text: USAGE }
    if (await isActionBusy($)) return { text: 'git action is still running; wait for its result' }
    const tab: Tab | null = word ? (SECTION_OF[word] ? 'runs' : word === 'setup' ? 'priorities' : word === 'build' ? 'run' : word === 'guide' ? 'help' : word === 'orch' ? 'orchestrator' : word as Tab) : null
    const sec = SECTION_OF[word]
    // A form draws only on Tickets: leaving it drops the form, or a later Esc / close
    // on that tab would be taken as the hidden form's Cancel.
    if (tab && (tab !== 'tickets' || (await read($, tabA)) === 'priorities')) await clearForm($)
    if (tab && tab !== 'priorities' && await isSetupUp($)) await closeSetup($)
    if (tab && tab !== 'run') await dropRunForm($)
    if (tab && tab !== 'runs') await dropEngage($)        // F85: the engage confirm likewise
    if (tab && tab !== 'runs') await dropAction($)
    if (tab === 'tickets' && (await read($, tabA)) !== 'tickets') await collapseTickets($)   // F202
    if (tab) await update($, tabA, () => tab)
    if (tab === 'priorities') void Promise.all([loadRules($), enterSetup($)]).catch(() => {})   // F203: the rules list loads on /ops priorities
    if (sec) await update($, runsOpenA, x => (x.includes(sec) ? x : [...x, sec]))
    if (tab === 'runs' || tab === 'dashboard') void pollRuns($).catch(() => {})
    if (tab === 'runs' || tab === 'dashboard') void pollAgents($).catch(() => {})
    if (tab === 'runs' || tab === 'dashboard') void pollGitActivity($).catch(() => {})
    if (word === 'messages') void enterMessages($).catch(() => {})
    if (word === 'explorer') void enterExplorer($).catch(() => {})
    if (tab === 'run') void enterRun($).catch(() => {})     // F79: the Build tab, first open scans
    if (tab === 'help') void enterHelp($).catch(() => {})   // F160 / A198: the Help tab, loads skill doc
    const r = await openPane($, true)
    if (!r.isPlaced) return { text: `ops board is open but not drawn: ${r.reason}` }
    if (word === 'runs') return { text: 'ops board opened on Workflows, Runs open.' }
    if (word === 'agents') return { text: 'ops board opened on Workflows, Agents open.' }
    return { text: tab ? `ops board opened on ${TAB_NAME[tab]}.` : 'ops board opened.' }
  }))

  on('ui.render', { component: 'Pane', requestId: 'ops-board' }, ($, e, next) => honoured(next.signal, async () => {
    if (!armed) $.clock.after(0, () => { void arm($).catch(() => {}) })
    lastScroll = e.props.scroll
    lastCols = Math.max(20, e.props.bodyColumns)
    // A302: a mod's own ui.open raises no hook of its own, so the draw notes the form. No session id in the
    // state: a /clear took the form, and the poll has yet to look.
    const isUp = (await isEscTaken($)) || (await isSetupUp($))
    if (isUp || await read($, sessionIdA) !== null) escCloses = isUp
    return renderPane($, e)
  }))

  // F48: the band above the prompt, always drawn (green when fine); a survey has it.
  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => honoured(next.signal, async () => {
    if (e.props.hasSurvey) return next(e)
    if (!armed) $.clock.after(0, () => { void arm($).catch(() => {}) })
    return renderBand($, e)
  }))

  on('session.measure', ($, e, next) => honoured(next.signal, async () => {
    const now = await $.clock.now()
    if (e.rateLimits.length) await setUsage($, usageFrom(e.rateLimits, e.cost?.usd ?? null, now)).catch(() => {})
    else await pollUsage($).catch(() => {})
    return next(e)
  }))

  // Session end: a CLAUDE.md the baseline harness left hidden goes back, said in the
  // log and kept for the next session's band.
  on('session.end', ($, e, next) => honoured(next.signal, async () => {
    const last = heartbeat
    if (last && await $.session.id().catch(() => null) === last.sid) {
      try {
        if ((await $.fs.read(last.path)).trimEnd() === 'session: ' + last.sid) {
          await $.fs.write(last.path, 'ended: ' + last.sid + '\n')
        }
      } catch { /* the last heartbeat will expire */ }
    }
    try {
      const lines = await restoreClaudeMd($, 'restore', next.budget.remainingMs - 500)
      for (const l of lines) $.ui.log(l)
      if (lines.length) await addNotes($, lines, isHiddenNote)
    } catch { /* the next start reports it */ }
    return next(e)
  }))

  // F53: the Agents tab and the Workflows tab's Workflows section read the engine's own events; each passes its
  // event through as it came (the spawn, the turn, the tool call untouched).
  on('agent.spawn', ($, e, next) => honoured(next.signal, async () => {
    const r = await next(e)
    await noteSpawn($, e, r).catch(() => {})
    return r
  })).catch(($, e, next) => next(e))

  on('turn.start', ($, e, next) => honoured(next.signal, async () => {
    if (e.agentId !== undefined) await noteTurnStart($, e.agentId).catch(() => {})
    return next(e)
  })).catch(($, e, next) => next(e))

  // F312: how hard the main loop's request thinks - noted unawaited, so no request waits on it.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) void noteEffort($, e.effort ?? null).catch(() => {})
    return yield* next(e)
  })
  // The engine's answer to a /model or /effort, from the dropdowns or typed: the row passes untouched.
  on('session.append', { door: 'command' }, ($, e, next) => {
    if (e.agentId === undefined) void hearCommand($, e.message.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')).catch(() => {})
    return next(e)
  })

  on('turn.complete', ($, e, next) => honoured(next.signal, async () => {
    if (e.agentId !== undefined) await noteTurnEnd($, e.agentId, e.reason).catch(() => {})
    return next(e)
  })).catch(($, e, next) => next(e))

  // Every tool call in an agent's loop stamps its last activity, unawaited so no tool
  // waits on it; the Workflow tool's answer names its run.
  on('tool.call', ($, e, next) => honoured(next.signal, async () => {
    if (e.agentId !== undefined) void noteActivity($, e.agentId).catch(() => {})
    if (e.tool !== 'Workflow') return next(e)
    const r = await next(e)
    await noteWorkflowCall($, e.tool_use_id, r).catch(() => {})
    return r
  })).catch(($, e, next) => next(e))

  // B5: while an assign / add person form is up in the board, Esc (the form opens
  // the pane closeOnEscape) or the close mark is its Cancel: the form goes, the
  // view it came from is back, the board stays open. An unload passes, form cleared.
  on('ui.close', ($, e, next) => honoured(next.signal, async () => {
    if (e.id === PANE_ID && e.origin.kind === 'unload') escCloses = escDue = false   // A302: the board is gone
    // F66: the Teams setup form up - Esc is its Cancel (an unload just drops it)
    if (e.id === PANE_ID && (await isSetupUp($))) {
      const gone = await closeSetup($)
      if (e.origin.kind === 'unload') return next(e)
      if (gone) await $.ui.open({ id: PANE_ID, title: PANE_TITLE })   // Esc is the board's own again
      return { value: undefined }
    }
    // F79: the Run tab's confirm / rename form up - Esc is its Cancel
    if (e.id === PANE_ID && e.origin.kind === 'unload') await dropRunForm($)
    if (e.id === PANE_ID && (await isRunFormUp($))) {
      await closeRunForm($)
      return { value: undefined }
    }
    // F85: the engage confirm up - Esc is its Cancel
    if (e.id === PANE_ID && e.origin.kind === 'unload') await dropEngage($)
    if (e.id === PANE_ID && (await isEngageUp($))) {
      await closeEngage($)
      return { value: undefined }
    }
    // F103: the git action confirm up - Esc is its Cancel, nothing run
    if (e.id === PANE_ID && e.origin.kind === 'unload') await dropAction($)
    if (e.id === PANE_ID && (await isActionUp($))) {
      if (await isActionBusy($)) return { value: undefined }
      await cancelAction($)
      return { value: undefined }
    }
    // B56: the Dashboard's Recently closed list up - Esc is its back (an unload just drops it)
    if (e.id === PANE_ID && e.origin.kind === 'unload') await dropRecentList($)
    if (e.id === PANE_ID && (await isRecentUp($))) {
      await closeRecentList($)
      return { value: undefined }
    }
    if (e.id !== PANE_ID) return next(e)
    if (!(await isFormUp($))) { notePaneClosed(); escCloses = escDue = false; return next(e) }
    if (e.origin.kind === 'unload') { notePaneClosed(); await clearForm($); return next(e) }
    if (await closeRulePicker($)) return { value: undefined }        // F203: Esc closes the value picker first
    await cancelPerson($)                                   // what the form's Cancel does
    return { value: undefined }
  })).catch(($, e, next) => next(e))

  // Up/down: the arrows on a focused pane arrive as scrolls with no pointer. One
  // row moves the selection instead of the window; the window follows only when
  // the selection would leave it. Wheel/page input moves the pinned list's own window.
  // F61: the selection walks the group headers and the rows of open groups, and the
  // focus ring follows it, so Enter opens or closes the header shown selected.
  on('ui.scroll', { requestId: 'ops-board' }, ($, e, next) => honoured(next.signal, async () => {
    if ((await read($, tabA)) === 'tickets' && !(await isFormUp($)) && !(await isSetupUp($))) {
      const tv = await read($, teamViewA)
      if (tv) {
        if (e.pointer || e.origin.kind !== 'person' || Math.abs(e.by) !== 1 || tv.confirm) return next(e)
        const team = await read($, teamA)
        const hs = team.map(m => m.handle)
        const cur = team.find(m => m.handle === tv.selected)?.handle ?? hs[0] ?? null
        const to = cur ? hs[hs.indexOf(cur) + e.by] : undefined
        if (to) {
          await update($, teamViewA, x => (x ? { ...x, selected: to, confirm: false } : x))
          await update($, meA, () => to)
          void $.ui.focus({ requestId: PANE_ID, key: 'member:' + to }).catch(() => {})
        }
        return lastScroll.offset ? next({ ...e, offset: 0 }) : {}
      }
      if (e.origin.kind !== 'person') return next(e)
      const v = await readView($, lastCols, e.bodyRows, await unreadOf($), (await readLog($)).length)
      const m = buildModel(v)
      const room = Math.max(1, e.bodyRows - chromeRows(v, m, v.ascii ? ASCII : UNI).total)
      if (e.pointer || Math.abs(e.by) !== 1) {
        const w = windowOf(m, room, v.offset)
        // offset is already clamped to the rendered tree. by retains the input distance.
        const by = e.pointer ? e.by : Math.sign(e.by) * Math.min(Math.abs(e.by), Math.max(1, room - 2))
        await update($, ticketOffsetA, () => windowOf(m, room, w.start + by).start)
      } else {
        const at = m.selected === null ? -1 : m.items.indexOf(m.selected)
        const to = m.items[at + e.by]
        await update($, ticketOffsetA, () => null)
        if (to) {
          await update($, selectedA, () => to)
          void $.ui.focus({ requestId: PANE_ID, key: lineKey(to) }).catch(() => {})
        }
      }
      return lastScroll.offset ? next({ ...e, offset: 0 }) : {}
    }
    // B56: on the Recently closed list an arrow or the wheel moves its selection; the list windows itself
    if (e.origin.kind === 'person' && (await isRecentUp($))) {
      await arrowRecent($, e.by)
      return lastScroll.offset ? next({ ...e, offset: 0 }) : {}
    }
    // F245 Q-3: on Messages an arrow or the wheel moves the list's selection; the list windows itself (as B56's)
    if (e.origin.kind === 'person' && (await read($, tabA)) === 'messages' && !(await isSetupUp($))) {
      await arrowMessages($, e.by)
      return lastScroll.offset ? next({ ...e, offset: 0 }) : {}
    }
    if (e.pointer || e.origin.kind !== 'person' || Math.abs(e.by) !== 1) return next(e)
    if ((await read($, tabA)) === 'explorer') {           // F75: the Explorer's own items
      if (await isActionUp($)) return next(e)             // F103: the confirm scrolls as itself
      const o = await arrowExplorer($, e.by, lastScroll.offset, e.bodyRows, lastCols)
      return o === undefined ? next(e) : o === null || e.contentRows <= e.bodyRows ? {} : next({ ...e, offset: o })
    }
    if ((await read($, tabA)) === 'help') {
      const handled = await arrowHelp($, e.by)
      if (handled) return lastScroll.offset ? next({ ...e, offset: 0 }) : {}
    }
    return next(e)   // other tabs and forms keep the host's scrolling
  })).catch(($, e, next) => next(e))   // failing, the arrow scrolls as the engine would

  // F78: the Tickets tab's `r` - a forced poll here, where the poll lives.
  on('ui.press', { plugin: 'ops-board', element: 'key:refresh' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'refresh', 'ops board: reading TICKETS.md…', () => refresh($))
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'key:health-refresh' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'health-refresh', 'Refreshing usage & health…', async () => {
      decidedLine = null
      await pollUsage($).catch(() => {})
      await pollMachine($).catch(() => {})
      await pollRelay($).catch(() => {})
      await decide($).catch(() => {})
      const u = await read($, usageA)
      const toastMsg = (u?.five?.pct !== null && u?.five?.pct !== undefined) || (u?.seven?.pct !== null && u?.seven?.pct !== undefined)
        ? `↻ Usage & health refreshed: 5h ${u?.five?.pct ?? '-'}% · 7d ${u?.seven?.pct ?? '-'}%`
        : '↻ Usage & health refreshed (usage unobservable)'
      say($, toastMsg)
    })
    return { element: e.element }
  }))

  // F176: p on Health - every profile and its model rows (ops --status --refresh: a blank
  // logged-in profile read once, under usage-watch's lock and backoff). One in flight.
  on('ui.press', { plugin: 'ops-board', element: 'key:health-profiles' }, ($, e, next) => honoured(next.signal, async () => {
    // the callback may run again on a version conflict; a busy left by a reload expires with the call
    const now = await $.clock.now()
    let started = false
    await update($, profilesA, cur => {
      started = !(cur?.busy && now - (cur.at ?? 0) < 310_000)
      return started ? { text: cur?.text ?? null, busy: true, at: now } : cur
    })
    if (!started) { say($, 'profiles: a read is already running'); return { element: e.element } }
    const r = await runCall($, 'ops-status', [])
    const ok = r.code === 0 && r.out.trim() !== ''
    await update($, profilesA, cur => ({ text: ok ? r.out : (cur?.text ?? null), busy: false }))
    say($, ok ? '↻ profiles read' : `profiles not read: ${(r.err.trim() || `exit ${r.code}`).split(/\r?\n/)[0]}`)
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'key:resume' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'resume', 'Reading the machine facts…', async () => { say($, await resume($)) })
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'key:resume-cli' }, ($, e, next) => honoured(next.signal, async () => {
    void once($, 'resume-cli', 'Resuming in the CLI…', () => resumeCli($)).catch(() => {})   // its key is held until the host took the prompt
    return { element: e.element }
  }))

  // F87: the Health tab's `f` - /ops resume force, answered in a toast.
  on('ui.press', { plugin: 'ops-board', element: 'key:force' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'force', 'Force resume…', async () => { say($, await forceResume($)) })
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'dash:force' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'force', 'Force resume…', async () => { say($, await forceResume($)) })
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'status:apply' }, ($, e, next) => honoured(next.signal, async () => {
    const before = await read($, statusA)
    const changed = await applyStatus($)
    const after = await read($, statusA)
    if (changed || (before && !before.busy && after?.generation === before.generation && /board changed|check the board/i.test(after.result ?? ''))) await poll($, true)
    return { element: e.element }
  }))

  on('ui.press', { plugin: 'ops-board', element: 'priority:auto-save' }, ($, e, next) => honoured(next.signal, async () => {
    if (await runAutoPriority($, true)) await poll($, true)
    return { element: e.element }
  }))

  // F203: Save in the rules preview applies the previewed token, then the board is read again
  on('ui.press', { plugin: 'ops-board', element: 'rule:apply' }, ($, e, next) => honoured(next.signal, async () => {
    if (await runRulesPreview($, true)) await poll($, true)
    return { element: e.element }
  }))

  // F81: the reconcile form's Accept all / Apply picked - ticket-meta writes each row
  // (reconcile.tsx), then the board is re-read here, where the poll lives.
  on('ui.press', { plugin: 'ops-board', element: 'reconcile:all' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'reconcile', 'Applying the changes…', async () => { await applyReconcile($, true); await poll($, true) })
    return { element: e.element }
  }))
  on('ui.press', { plugin: 'ops-board', element: 'reconcile:picked' }, ($, e, next) => honoured(next.signal, async () => {
    await once($, 'reconcile', 'Applying the changes…', async () => { await applyReconcile($, false); await poll($, true) })
    return { element: e.element }
  }))

  // Tab and shift-Tab walk the row and header buttons: the ring landing on one selects it.
  on('ui.focus', { requestId: 'ops-board' }, ($, e, next) => honoured(next.signal, async () => {
    const el = e.element
    // F115: only the element key; form renderers validate membership and entries reset it.
    // Await this before the host continues focus, so Input focus disarms letters first.
    await update($, actionFocusA, () => el ?? null)
    void pollShift($, false).catch(() => {})   // F279: on focus too (DESIGN 12b) - no git run here
    if (el?.startsWith('row:') || el?.startsWith('head:')) await update($, ticketOffsetA, () => null)
    if (el?.startsWith('row:')) await update($, selectedA, () => el.slice(4))
    else if (el?.startsWith('head:')) await update($, selectedA, () => el)
    else if (el?.startsWith('member:')) {
      const h = el.slice('member:'.length)
      await update($, teamViewA, x => (x ? { ...x, selected: h, confirm: false } : x))
    }
    else if (el && isExplorerItem(el)) await focusExplorer($, el)          // F75
    else if (el && isHelpItem(el)) await focusHelp($, el)
    return next(e)
  })).catch(($, e, next) => next(e))
}
