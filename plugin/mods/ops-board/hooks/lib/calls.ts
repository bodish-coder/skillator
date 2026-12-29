// The one call table (design D3): each skillator script call in both spellings, argv
// only, no shell. Pure: the mod's host.ts and the standalone ops app both build on it.
// Paths are relative to the *skills dir* - the directory that contains tickets-zordon/
// (<repo>/skills, <plugin cache>/skills, or an install.sh dest) - so no skills/ segment.

export type Call = 'pending' | 'pending-kv' | 'pending-machine' | 'meta-assign' | 'meta-assign-tester' | 'meta-assign-session' | 'meta-decide' | 'meta-decided'
  | 'meta-team-add' | 'meta-team-remove' | 'meta-team-lead'
  | 'meta-intake' | 'intake-files' | 'queue-priority' | 'documentation-open'
  | 'meta-status' | 'holo-ticket' | 'meta-reconcile' | 'meta-unblock' | 'meta-start' | 'meta-coded' | 'meta-bench' | 'meta-live' | 'meta-tested' | 'meta-block' | 'meta-done'
  | 'relay-list' | 'relay-resume' | 'relay-queue-add' | 'relay-push-pending' | 'relay-hold' | 'relay-release' | 'relay-hold-status' | 'relay-watchdog-mode' | 'relay-decide'
  | 'relay-stage-landed'
  | 'usage-level' | 'ops-status'
  | 'team-mark-read' | 'team-config-show' | 'team-config-save' | 'team-config-clear' | 'team-inbox-tail' | 'team-pull'
  | 'team-graph-show' | 'team-graph-save' | 'team-graph-signin' | 'team-graph-wait' | 'team-graph-cancel'
  | 'team-graph-teams' | 'team-graph-channels' | 'team-graph-link' | 'team-graph-signin-open' | 'team-graph-signin-admin' | 'team-graph-open-setup' | 'team-pull-auto'
  | 'team-setup-check' | 'team-setup-walk' | 'team-login' | 'team-login-status' | 'team-arm' | 'team-disarm' | 'team-arm-status' | 'team-url-ack'
  | 'run-scan' | 'run-rename'
  | 'shift-off'
  | 'orchestrate-lead' | 'orchestrate-switch' | 'orchestrate-clear' | 'orchestrate-off'

// A305: a board write that worked can still warn on stderr - board-fresh's `unchecked`,
// ticket-meta's `not committed`. The words after the ticket line are shown from `out`, so
// the warnings go there; an intake answer is data and stays as it is.
export const warningsIn = (text: string) => text.split(/\r?\n/).filter(l => /^board-fresh: .* unchecked |^ticket-meta: .* not committed /.test(l))
export const withWarnings = <R extends { code: number; out: string; err: string }>(call: Call, r: R): R => {
  if (r.code !== 0 || !call.startsWith('meta-') || call === 'meta-intake' || call === 'meta-reconcile') return r
  const warn = warningsIn(r.err)
  return warn.length ? { ...r, out: [r.out.trimEnd(), ...warn].join('\n') + '\n' } : r
}

// Exists under a skills dir: what marks a directory as one.
export const MARKER = 'tickets-zordon/scripts/ticket-meta.sh'
export const NO_SCRIPTS = 'skillator scripts not found - set SKILLATOR_ROOT'

const PENDING = 'tickets-zordon/scripts/pending'
const META = 'tickets-zordon/scripts/ticket-meta'
const RELAY = 'relay-morpheus/hooks/relay-morpheus'
const WATCH = 'watch-cortana/hooks/usage-watch'
const OPS = '../mods/ops-board/ops/ops'   // F176: the standalone app, beside skills/ in the plugin
const RUNS = 'live-friday/scripts/run-entries'   // F79: the one writer of .skillator/run.json
const SETUP = 'teams-uhura/scripts/setup'   // F98 / F98a: first-time setup (--check and interactive walk)

// Forward slashes, no trailing one: both hosts take them, and joins stay simple.
export const norm = (p: string) => p.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')
export const up = (p: string, n: number) => {
  let s = norm(p)
  for (let i = 0; i < n; i++) s = s.slice(0, Math.max(s.lastIndexOf('/'), 0)) || s
  return s
}

// args: meta-assign/meta-decide [id, @handle]; meta-decided / meta-unblock / meta-start / meta-coded [id];
// meta-block [id, text]; meta-reconcile [ids...]; meta-team-add
// [@handle, name, emails comma-joined]; meta-team-remove / meta-team-lead [@handle]; relay-resume and
// relay-queue-add [RUN-id]; relay-push-pending [RUN-id, mode?]; relay-hold [reason]; relay-decide [level line]; relay-stage-landed [RUN-id, n, sha];
// run-rename [id, name]; team-setup-check / team-setup-walk none; team-arm / team-disarm / team-arm-status none; team-url-ack [url copied] or none; others none.
type ScriptCall = Exclude<Call, 'holo-ticket' | 'intake-files' | 'queue-priority' | 'documentation-open' | 'team-mark-read' | 'team-config-show' | 'team-config-save' | 'team-config-clear' | 'team-inbox-tail' | 'team-pull' | 'team-graph-show' | 'team-graph-save' | 'team-graph-signin' | 'team-graph-wait' | 'team-graph-cancel' | 'team-login' | 'team-login-status'
  | 'team-graph-teams' | 'team-graph-channels' | 'team-graph-link' | 'team-graph-signin-open' | 'team-graph-signin-admin' | 'team-graph-open-setup' | 'team-pull-auto' | 'shift-off'
  | 'orchestrate-lead' | 'orchestrate-switch' | 'orchestrate-clear' | 'orchestrate-off'>
const TABLE: Record<ScriptCall, { script: string; sh: (a: string[]) => string[]; ps: (a: string[]) => string[] }> = {
  'pending':            { script: PENDING, sh: a => a, ps: a => a },
  'pending-kv':         { script: PENDING, sh: a => ['--kv', ...a], ps: a => ['--kv', ...a] },
  'pending-machine':    { script: PENDING, sh: a => ['--machine', ...a], ps: a => ['--machine', ...a] },
  'meta-assign':        { script: META, sh: a => ['assign', ...a], ps: a => ['assign', ...a] },
  'meta-intake':        { script: META, sh: a => ['intake', ...a], ps: a => ['intake', ...a] },
  'meta-assign-tester': { script: META, sh: a => ['assign-tester', ...a], ps: a => ['assign-tester', ...a] },
  'meta-assign-session': { script: META, sh: a => ['assign-session', ...a], ps: a => ['assign-session', ...a] },   // F178 [id, code]
  'meta-decide':        { script: META, sh: a => ['decide', ...a], ps: a => ['decide', ...a] },
  'meta-decided':       { script: META, sh: a => ['decided', ...a], ps: a => ['decided', ...a] },
  'meta-team-add':      { script: META, sh: a => ['team', 'add', ...a], ps: a => ['team', 'add', ...a] },
  'meta-team-remove':   { script: META, sh: a => ['team', 'remove', ...a], ps: a => ['team', 'remove', ...a] },
  'meta-team-lead':     { script: META, sh: a => ['team', 'lead', ...a], ps: a => ['team', 'lead', ...a] },
  'meta-reconcile':     { script: META, sh: a => ['reconcile', ...a], ps: a => ['reconcile', ...a] },
  'meta-unblock':       { script: META, sh: a => ['unblock', ...a], ps: a => ['unblock', ...a] },
  'meta-start':         { script: META, sh: a => ['start', ...a], ps: a => ['start', ...a] },
  'meta-coded':         { script: META, sh: a => ['coded', ...a], ps: a => ['coded', ...a] },     // F216 [id]
  'meta-bench':         { script: META, sh: a => ['bench', ...a], ps: a => ['bench', ...a] },     // F262 [id, @handle]
  'meta-live':          { script: META, sh: a => ['live', ...a], ps: a => ['live', ...a] },       // F207 [id, @handle]
  'meta-tested':        { script: META, sh: a => ['tested', ...a], ps: a => ['tested', ...a] },   // F207 [id, pass|fail, --no-live?, reason?]
  'meta-done':          { script: META, sh: a => ['done', ...a], ps: a => ['done', ...a] },       // [documentation id]
  'meta-status':       { script: META, sh: a => ['status', ...a], ps: a => ['status', ...a] },
  'meta-block':         { script: META, sh: a => ['block', ...a], ps: a => ['block', ...a] },
  'relay-list':         { script: RELAY, sh: () => ['list'], ps: () => ['-Mode', 'list'] },
  // read-only: a poll must never recreate a run worktree its owner removed
  'relay-resume':       { script: RELAY, sh: a => ['resume', a[0] ?? '', '--read-only'], ps: a => ['-Mode', 'resume', '-Id', a[0] ?? '', '-ReadOnly'] },
  'relay-queue-add':    { script: RELAY, sh: a => ['queue-run', 'add', a[0] ?? ''], ps: a => ['-Mode', 'queue-run', '-Sub', 'add', '-Id', a[0] ?? ''] },
  'relay-push-pending': { script: RELAY, sh: a => ['queue-run', 'push-pending', a[0] ?? '', ...(a[1] ? ['--mode', a[1]] : [])],
                          ps: a => ['-Mode', 'queue-run', '-Sub', 'push-pending', '-Id', a[0] ?? '', ...(a[1] ? ['-ChainMode', a[1]] : [])] },
  'relay-hold':         { script: RELAY, sh: a => ['watchdog', 'hold', a[0] ?? ''], ps: a => ['-Mode', 'watchdog', '-Action', 'hold', '-Reason', a[0] ?? ''] },
  'relay-release':      { script: RELAY, sh: () => ['watchdog', 'release'], ps: () => ['-Mode', 'watchdog', '-Action', 'release'] },
  'relay-watchdog-mode': { script: RELAY, sh: a => ['watchdog', a[0]!], ps: a => ['-Mode', 'watchdog', '-Action', a[0]!] },
  'relay-hold-status':  { script: RELAY, sh: () => ['watchdog', 'status'], ps: () => ['-Mode', 'watchdog', '-Action', 'status'] },
  'relay-decide':       { script: RELAY, sh: a => ['chain', 'decide', '--level', a[0] ?? ''], ps: a => ['-Mode', 'chain', '-Action', 'decide', '-Text', a[0] ?? ''] },
  // F104: no owner ('' / no -Owner), so relay's set_row keeps the cell
  'relay-stage-landed': { script: RELAY, sh: a => [a[0] ?? '', 'stage', a[1] ?? '', 'x', '', a[2] ?? ''],
                          ps: a => ['-Mode', 'stage', '-Id', a[0] ?? '', '-N', a[1] ?? '', '-State', 'x', '-Landed', a[2] ?? ''] },
  'usage-level':        { script: WATCH, sh: () => ['level'], ps: () => ['-Mode', 'level'] },
  // F176: Health's p - every profile's row and model rows, a blank one read once (owner key press only)
  'ops-status':         { script: OPS, sh: () => ['--status', '--refresh'], ps: () => ['--status', '--refresh'] },
  'run-scan':           { script: RUNS, sh: () => ['scan'], ps: () => ['scan'] },
  'run-rename':         { script: RUNS, sh: a => ['rename', a[0] ?? '', a[1] ?? ''], ps: a => ['rename', a[0] ?? '', a[1] ?? ''] },
  'team-setup-check':   { script: SETUP, sh: () => ['--check'], ps: () => ['--check'] },
  'team-setup-walk':    { script: SETUP, sh: () => [], ps: () => [] },
  // F177: the Messages tab's connect / disconnect keys. team-arm and team-disarm act - they
  // are dispatched only from the owner's key press, never a poll, a tab entry or --once.
  'team-arm':           { script: SETUP, sh: () => ['--arm'], ps: () => ['--arm'] },
  'team-disarm':        { script: SETUP, sh: () => ['--disarm'], ps: () => ['--disarm'] },
  'team-arm-status':    { script: SETUP, sh: () => ['--status'], ps: () => ['--status'] },
  // A226 d: [the URL copied] - setup remembers the current URL only when it is that one
  'team-url-ack':       { script: SETUP, sh: a => ['--ack', ...a.slice(0, 1)], ps: a => ['--ack', ...a.slice(0, 1)] },
}

// F66: teams-uhura's script is Node (no sh / ps1 twin): `node <skills>/teams-uhura/
// scripts/team.mjs ...` on every platform. team-mark-read [id]; team-config-save takes
// the setup form's values on stdin (runCall / Host.run's stdin) - never argv, where
// another process could read them; the others no args.
const TEAM_JS = 'teams-uhura/scripts/team.mjs'
const SHIFT_JS = 'shift-cortana/scripts/shift.mjs'   // F279/F306b: the band's shift-off and the Orchestrator presses
const NODE: Partial<Record<Call, { script: string; args: (a: string[]) => string[] }>> = {
  'queue-priority': { script: 'queue-jarvis/scripts/queue.mjs', args: a => a },
  'intake-files': { script: 'tickets-zordon/scripts/intake-files.mjs', args: a => a },
  'team-mark-read': { script: TEAM_JS, args: a => ['inbox', 'mark-read', '--upto', a[0] ?? ''] },
  'team-config-show': { script: TEAM_JS, args: () => ['config', 'show'] },
  'team-config-save': { script: TEAM_JS, args: () => ['config', 'save'] },
  'team-config-clear': { script: TEAM_JS, args: () => ['config', 'clear'] },
  'team-inbox-tail': { script: TEAM_JS, args: () => ['inbox', 'tail'] },     // the newest 200 records of an inbox too big to read whole
  'team-pull': { script: TEAM_JS, args: () => ['pull'] },                    // F230: the Graph backfill (the Messages tab's p)
  // F240: the Graph part of the setup form - save takes its JSON on stdin (the client secret
  // never on argv); the sign-in is --start (the URL and code) then --wait (up to 9 min a run)
  'team-graph-show': { script: TEAM_JS, args: () => ['graph', 'show'] },
  'team-graph-save': { script: TEAM_JS, args: () => ['graph', 'save'] },
  'team-graph-signin': { script: TEAM_JS, args: () => ['graph', 'signin', '--start'] },
  'team-graph-wait': { script: TEAM_JS, args: () => ['graph', 'signin', '--wait'] },
  'team-graph-cancel': { script: TEAM_JS, args: () => ['graph', 'signin', '--cancel'] },
  // F245 Connect: the lists (one JSON line each), the members' links, the sign-in with the browser
  // opened (--admin: every scope, Grant as admin), and the boards' automatic pull
  'team-graph-teams': { script: TEAM_JS, args: () => ['graph', 'teams'] },
  'team-graph-channels': { script: TEAM_JS, args: a => ['graph', 'channels', a[0] ?? ''] },
  'team-graph-link': { script: TEAM_JS, args: () => ['graph', 'link-members'] },
  'team-graph-signin-open': { script: TEAM_JS, args: () => ['graph', 'signin', '--start', '--open'] },
  'team-graph-signin-admin': { script: TEAM_JS, args: () => ['graph', 'signin', '--start', '--open', '--admin'] },
  'team-graph-open-setup': { script: TEAM_JS, args: a => ['graph', 'open-setup', a[0] ?? ''] },
  'team-pull-auto': { script: TEAM_JS, args: () => ['pull', '--auto'] },
  'holo-ticket': { script: 'holo-r2d2/scripts/holo.mjs', args: a => ['--ticket', a[0] ?? '', '--html'] },
  'documentation-open': { script: 'tickets-zordon/scripts/open-document.mjs', args: a => a },
  // F279: the one shift-cortana command the board runs - disarm only, from the owner's press (band button, ops key O);
  // fixed args, never a poll, a tab entry or --once. The board never arms and never touches `on` itself.
  'shift-off': { script: SHIFT_JS, args: () => ['off', '--by', 'ops-board'] },
  // F306b: the Orchestrator pane's four fixed owner presses (shift.mjs re-validates every one
  // against the shift law). The code comes from a CODE_RE-validated peer row, re-checked with
  // isPeerCode at the press; the board never writes, arms or clears orchestrate.json itself.
  'orchestrate-lead': { script: SHIFT_JS, args: a => ['orchestrate', 'lead', '@' + (a[0] ?? '')] },
  'orchestrate-switch': { script: SHIFT_JS, args: a => ['orchestrate', 'switch', '@' + (a[0] ?? '')] },
  'orchestrate-clear': { script: SHIFT_JS, args: () => ['orchestrate', 'lead', '-'] },
  'orchestrate-off': { script: SHIFT_JS, args: () => ['orchestrate', 'off'] },
}

export const holoTicketCmd = (id: string) =>
  `node <skills>/holo-r2d2/scripts/holo.mjs --ticket ${id || '<ID>'} --html`

export const decideQuestionsPrompt = (id?: string | null) =>
  id?.trim()
    ? `Decide ticket ${id.trim()} by asking me multiple-choice questions one at a time (use AskUserQuestion where this host has it), then record my answers only through ticket-meta decided or ticket-meta decide afterwards.`
    : `Collect every [?] decide ticket on TICKETS.md, every open parked question from relay-morpheus queue --all, and every open question still unanswered in this chat or its context that only I can decide (skip engineering choices, build/test work, and settled rulings). Ask each question one at a time as multiple choice (2-4 options, the recommended one first, marked (Recommended) with one short reason and never pre-selected, plus custom and defer; use AskUserQuestion where this host has it). Record answers only through ticket-meta decided (or ticket-meta decide/assign if another decider), ticket-meta defer, or relay-morpheus answer (a chat question with no board home: apply my answer in this session and say so), then read the board back.`

export const isNodeCall = (call: Call) => NODE[call] !== undefined
export const NO_NODE = 'node not found on PATH (absolute entries only) - this script needs Node'

// The node binary for a node call, by absolute path. Never a bare `node`: on Windows
// libuv looks in the child's cwd (the repo) before PATH, so a node.exe committed to a
// repo would run. PATH entries that are empty, relative ('.', 'bin') or UNC are skipped;
// the first absolute one holding node (node.exe on Windows) wins. Quotes are stripped.
export const findNode = (pathEnv: string | undefined, win: boolean, exists: (p: string) => Promise<boolean>) =>
  findExe('node', pathEnv, win, exists)

// A150: any program by name, the same way - PATH only, absolute entries only, `<name>.exe`
// on Windows. null when no absolute entry holds it.
export async function findExe(name: string, pathEnv: string | undefined, win: boolean, exists: (p: string) => Promise<boolean>): Promise<string | null> {
  for (const raw of (pathEnv ?? '').split(win ? ';' : ':')) {
    const d = raw.trim().replace(/^"(.*)"$/, '$1')
    if (!(win ? /^[A-Za-z]:[\\/]/.test(d) : d.startsWith('/') && !d.startsWith('//'))) continue
    const c = norm(d) + '/' + (win ? name + '.exe' : name)
    try { if (await exists(c)) return c } catch { /* not there */ }
  }
  return null
}

// A150: Windows' own folder - %SystemRoot% when it is an absolute drive path, else
// C:/Windows (a relative or UNC SystemRoot would put the repo or a share back in reach).
export const systemRoot = (v: string | undefined) => {
  const s = (v ?? '').trim()
  return /^[A-Za-z]:[\\/]/.test(s) ? norm(s) : 'C:/Windows'
}
export const powershellExe = (sysRoot: string | undefined) => systemRoot(sysRoot) + '/System32/WindowsPowerShell/v1.0/powershell.exe'

type LoginCall = 'team-login' | 'team-login-status'
export const LOGIN_OPENED = 'Sign-in terminal opened. Finish there, then choose Refresh status.'
export const LOGIN_FAILED = 'Sign-in terminal launch could not be confirmed. Check for an existing console before retrying.'
const NO_DEVTUNNEL = 'Dev Tunnels was not found on absolute PATH entries. Install devtunnel, then retry.'
const NO_POWERSHELL = 'Windows PowerShell was not found. Restore system PowerShell, then retry.'
const LOGIN_UNSUPPORTED = 'Opening a sign-in terminal is unavailable on this platform. Run devtunnel user login in your terminal, then choose Refresh status.'
const STATUS_FAILED = 'Could not check Dev Tunnels sign-in status. Check devtunnel, then choose Refresh status.'
const SIGNED_IN = 'Signed in to Dev Tunnels.'
const SIGNED_OUT = 'Not signed in to Dev Tunnels.'
const STATUS_UNKNOWN = 'Could not determine Dev Tunnels sign-in status.'
const LOGIN_ERRORS = [NO_DEVTUNNEL, NO_POWERSHELL, LOGIN_UNSUPPORTED]

export async function devTunnelsArgv(call: LoginCall, win: boolean,
  env: { path?: string; systemRoot?: string }, exists: (path: string) => Promise<boolean>): Promise<{ argv: string[] } | { error: string }> {
  if (call === 'team-login' && !win) return { error: LOGIN_UNSUPPORTED }
  const bin = await findExe('devtunnel', env.path, win, exists)
  if (!bin) return { error: NO_DEVTUNNEL }
  if (call === 'team-login-status') return { argv: [bin, 'user', 'show'] }
  const ps = powershellExe(env.systemRoot)
  try { if (!await exists(ps)) return { error: NO_POWERSHELL } } catch { return { error: NO_POWERSHELL } }
  const literal = "'" + bin.replace(/'/g, "''") + "'"
  const script = "$ErrorActionPreference='Stop'; Start-Process -FilePath " + literal
    + " -ArgumentList @('user','login') -WindowStyle Normal -ErrorAction Stop | Out-Null"
  return { argv: [ps, '-NoProfile', '-NonInteractive', '-Command', script] }
}

// Normalize at the adapter boundary, then again at the UI boundary for other hosts.
// Only these fixed messages may survive; never retain account output or spawn errors.
export function loginStatus(r: { code: number; out: string; err: string }): string {
  if (LOGIN_ERRORS.includes(r.err)) return r.err
  if (/\bnot (?:logged|signed) in\b/i.test(r.out + '\n' + r.err)) return SIGNED_OUT
  if (r.code !== 0) return STATUS_FAILED
  if (r.out === SIGNED_IN || /\blogged in as\b/i.test(r.out)) return SIGNED_IN
  if (r.out === SIGNED_OUT) return SIGNED_OUT
  return STATUS_UNKNOWN
}
export function loginMessage(r: { code: number; out: string; err: string }): string {
  return r.code === 0 ? LOGIN_OPENED : LOGIN_ERRORS.includes(r.err) ? r.err : LOGIN_FAILED
}
export const tasklistExe = (sysRoot: string | undefined) => systemRoot(sysRoot) + '/System32/tasklist.exe'
// POSIX guarantees /bin/sh; naming it needs no PATH (Ruling A150: no lookup there).
export const BIN_SH = '/bin/sh'
export const NO_SH = 'sh not found on PATH (absolute entries only) - the .sh scripts need it'

// A150: the shell a script call runs, by absolute path - never a bare `sh` / `powershell`,
// which libuv on Windows looks up in the child's cwd (the repo) before PATH. `scriptsWin`:
// the .ps1 spelling (System32's Windows PowerShell); else the .sh one - on Windows (Git
// Bash) the first sh.exe in an absolute PATH entry, elsewhere /bin/sh. null: no sh found.
export async function shellFor(scriptsWin: boolean, platformWin: boolean, env: { path?: string; systemRoot?: string },
  exists: (p: string) => Promise<boolean>): Promise<string | null> {
  if (scriptsWin) return powershellExe(env.systemRoot)
  return platformWin ? findExe('sh', env.path, true, exists) : BIN_SH
}

// The process timeout for a call, on both boards. F176: ops-status may read several profiles, each up to 55 s.
// B62: relay-list reads every run file - 30 s was too short for a repo with ~40 runs under Git Bash.
// A280: reconcile takes 3 s alone, but passed 30 s six times while two boards polled a busy computer.
// A298: the writes of Reconcile (applyOf) - one Start took 67 s on a busy computer; stopped at 30 s, the board said
// refused though the ticket had changed.
const SLOW_WRITES: readonly Call[] = ['meta-start', 'meta-coded', 'meta-unblock', 'meta-block']
export const callTimeoutMs = (call: Call, args: readonly string[]): number =>
  call === 'pending-machine' ? 15000 : call === 'ops-status' || SLOW_WRITES.includes(call) ? 300000 : call === 'team-graph-wait' ? 600000
  : call === 'intake-files' && args[0] === 'pick' ? 130000 : call === 'relay-list' || call === 'meta-reconcile' ? 120000 : 30000

// `bin`: the absolute program the call runs - node for a node call (findNode, or the
// host's own node), else the shell (shellFor).
export function argvFor(call: Call, win: boolean, skillsDir: string, args: string[], bin: string): string[] {
  const n = NODE[call]
  if (n) return [bin, norm(skillsDir) + '/' + n.script, ...n.args(args)]
  const t = TABLE[call as ScriptCall]
  const base = norm(skillsDir) + '/' + t.script
  // Windows PowerShell's -File parser rejects the ticket-meta clear sentinel.
  const psArgs = win && (call === 'meta-assign-session' || call === 'meta-team-lead')
    ? args.map(a => a === '-' ? '-clear' : a)
    : args
  return win
    ? [bin, '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', base + '.ps1', ...t.ps(psArgs)]
    : [bin, base + '.sh', ...t.sh(args)]
}
