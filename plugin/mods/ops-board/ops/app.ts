// The ops app's entry (design D5): flags, the terminal, the main loop. The only file of
// ops/ that touches the terminal: state.ts decides, draw.ts draws, engine.ts runs the
// polls and effects (through nodehost's run), this wires them to the terminal.
//   node --import ./loader.mjs app.ts [--once] [--cols N] [--rows N] [--no-color] [--ascii]
//                                     [--skills <dir>] [--tab tickets|workflows|health|messages|explorer|build|help|dashboard|setup|docs|peers]
// F76: --tab workflows is the Workflows tab (state id 'runs'); --tab runs stays an alias.
// F93: --tab build is the Build tab (state id 'run'); --tab run stays an alias, --tab agents opens Workflows.
// --once draws one frame to stdout and exits 0, without raw mode - the smoke test and the
// screenshot helper. It reads only: of the effects the polls ask for it runs relay's
// decision (a read) and nothing else, so it never sets or releases the watchdog hold.
import { emitKeypressEvents, type Interface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { readdirSync, readFileSync, realpathSync, writeSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import type { Host } from './nodehost'
import type { Key, State, Tab } from './state'
import type { Paint } from './draw'
import { makeHost } from './nodehost'
import { initial, openHelp } from './state'
import { frame, paintScreen, screen } from './draw'
import type { Hit } from './draw'
import { mouseInput, mouseTarget, MOUSE_ON, MOUSE_OFF, type Mouse } from './mouse'
import { makeEngine } from './engine'
import { ownProfile, status } from './status'
import { reset } from './reset'
import { sessionTag } from '../hooks/lib/team'
import { pluginVersions } from '../hooks/lib/dashboard'

export type Opts = {
  once: boolean; cols: number | null; rows: number | null; color: boolean; ascii: boolean
  skills: string | null; tab: Tab; error: string | null
}

export const USAGE = 'usage: ops [repo-dir] [--once] [--cols N] [--rows N] [--no-color] [--ascii] [--skills <dir>] [--tab tickets|workflows|health|messages|explorer|build|help|dashboard|setup|docs|peers]'
// F89: --help prints this and exits 0. --open is the launchers' (ops.sh / ops.ps1), never the app's.
export const HELP = USAGE + '\n'
  + '  launcher: ops [repo-dir] --open   (ops.ps1: -Open) the board in a new tab of the current\n'
  + '            Windows Terminal window when wt.exe is on PATH, else here as without it\n'
  + '  ops --status   one row per CLI profile (5h / 7d % used, or why not) and its model rows, then exits\n'
  + '  ops --status --refresh   the same, a blank logged-in claude/agy/muse row read once first (not at >= 90% 7d)\n'
  + '  ops --reset    reset terminal state, clear stale locks and kill hung refresh processes, then exits\n'
  + "  ops --font-size N   sets the 'skillator ops' Windows Terminal profile font (install.ps1 -OpsFontSize N too; skillator-update keeps it)\n"
  + "  zoom: Ctrl+minus / Ctrl+plus / Ctrl+scroll resizes any Windows Terminal or herdr tab live; the in-session pane draws in the host terminal's font\n"
  + '  NO_COLOR or --no-color drops the colours only; bold, inverse and the › marker stay\n'
  + '  Tickets: every section and group opens collapsed (▸ header, its count); Enter or a click on a header opens or closes it'
const TAB_WORDS: Record<string, Tab> = { tickets: 'tickets', workflows: 'runs', runs: 'runs', agents: 'runs', health: 'health', messages: 'messages', explorer: 'explorer', build: 'run', run: 'run', help: 'help', guide: 'help', skills: 'help', dashboard: 'dashboard', setup: 'priorities', priorities: 'priorities', docs: 'docs', peers: 'peers' }

// The flags; the first wrong one is `error` (the launcher has taken the repo dir already).
// NO_COLOR (any non-empty value) turns colour off as --no-color does.
// F178: this app's session code, as the pane's (team.ts sessionTag); none when it cannot tell
function ownSession(): string | null {
  try { return sessionTag(process.env.SKILLATOR_SESSION, process.env.CLAUDE_CODE_SESSION_ID) } catch { return null }
}

export function parseArgs(argv: string[], env: Record<string, string | undefined> = process.env): Opts {
  const o: Opts = { once: false, cols: null, rows: null, color: !env.NO_COLOR, ascii: false, skills: null, tab: 'tickets', error: null }
  for (let i = 0; i < argv.length && !o.error; i++) {
    const a = argv[i]!
    const value = () => argv[++i]
    const size = (name: string) => {
      const v = value()
      const n = Number(v)
      if (!v || !Number.isInteger(n) || n < 1) { o.error = `ops: ${name} needs a whole number, got ${v ?? 'nothing'}`; return null }
      return n
    }
    switch (a) {
      case '--once': o.once = true; break
      case '--no-color': o.color = false; break
      case '--ascii': o.ascii = true; break
      case '--cols': o.cols = size('--cols'); break
      case '--rows': o.rows = size('--rows'); break
      case '--skills': {
        const v = value()
        if (!v) o.error = 'ops: --skills needs a directory'
        else o.skills = v
        break
      }
      case '--tab': {
        const v = value()
        const tab = v && Object.hasOwn(TAB_WORDS, v) ? TAB_WORDS[v] : undefined
        if (tab) o.tab = tab
        else o.error = `ops: --tab is one of tickets, workflows, health, messages, explorer, build, help, dashboard, setup, docs, peers, got ${v ?? 'nothing'}`
        break
      }
      default: o.error = `ops: unknown flag ${a}`
    }
  }
  return o
}

type RawKey = { name?: string; shift?: boolean; ctrl?: boolean; meta?: boolean } | undefined

// A readline keypress as the reducer's Key: readline names 'D' as d + shift, the reducer
// wants 'D' (and 'R'); a character readline does not name is its own name. A printable
// character rides along as `sequence` (the Add person form types it); 'backspace' and
// 'delete' keep readline's names.
export function keyOf(str: string | undefined, key: RawKey): Key | null {
  const one = str !== undefined && [...str].length === 1 ? str : null
  const name = one && /^[A-Z]$/.test(one) ? one : key?.name ?? (one && one >= ' ' ? one : null)
  const printable = one && !key?.ctrl && one >= ' ' && one !== '\x7f' ? one : null
  if (!name) return null
  const k: Key = printable ? { name, sequence: printable, shift: !!key?.shift, ctrl: !!key?.ctrl } : { name, shift: !!key?.shift, ctrl: !!key?.ctrl }
  return key?.meta ? { ...k, meta: true } : k   // alt+<key>: readline's meta
}

// A289: how long readline holds an Esc for the rest of a key sequence, after mouse.ts held it for 40 ms. Its own
// 500 ms made a key that came soon after Esc into alt+key. 100 ms still joins an arrow key that comes in parts.
const ESC_MS = 100

// The bytes of the terminal as keys and mouse reports.
export function terminalInput(onKey: (key: Key) => void, onMouse: (event: Mouse) => void) {
  const keyboard = new PassThrough()
  // readline reads only this field of its second parameter here; the types want a whole Interface
  emitKeypressEvents(keyboard, { escapeCodeTimeout: ESC_MS } as unknown as Interface)
  keyboard.on('keypress', (str: string | undefined, key: RawKey) => {
    const k = keyOf(str, key)
    if (k) onKey(k)
  })
  const input = mouseInput(text => keyboard.write(text), onMouse)
  return { write: input.write, close() { input.close(); keyboard.destroy() } }
}

// The tab bar's "ops · <repo>": the repo root's basename.
export const repoName = (root: string): string | null => root.split('/').filter(Boolean).pop() ?? null

export async function main(argv: string[]): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) { process.stdout.write(HELP + '\n'); return 0 }
  if (argv.includes('--status')) {
    const progress = process.stdout.isTTY && process.stderr.isTTY
      ? (completed: number, total: number) => {
        process.stderr.write(`\rReading quota profiles ${completed}/${total}${completed === total ? '\n' : ''}`)
      }
      : undefined
    process.stdout.write(await status(process.env, import.meta.dirname, argv.includes('--refresh'), progress))
    return 0
  }
  if (argv.includes('--reset')) { process.stdout.write(await reset(process.env, import.meta.dirname)); return 0 }
  const opts = parseArgs(argv)
  if (opts.error) { process.stderr.write(`${opts.error}\n${USAGE}\n`); return 2 }
  const out = process.stdout
  const once = opts.once
  // Touched only when live: --once never opens stdin.
  const stdin = once ? null : process.stdin
  if (stdin && (!stdin.isTTY || typeof stdin.setRawMode !== 'function')) {
    const msys = !!process.env.MSYSTEM
    process.stderr.write('ops needs an interactive terminal (raw keys) - stdin is not one.\n'
      + (msys ? 'In Git Bash (mintty) run it through winpty (ops.sh does when winpty is on PATH), or use Windows Terminal.\n' : '')
      + 'One frame to stdout: --once\n')
    return 2
  }

  const host: Host = await makeHost({ appDir: import.meta.dirname, cwd: process.cwd(), managedCodex: !once, ...(opts.skills ? { skills: opts.skills } : {}) })
  host.status = async refresh => ({ code: 0, out: await status(process.env, import.meta.dirname, refresh), err: '', argv: ['ops', '--status', ...(refresh ? ['--refresh'] : [])] })
  // --once without colour is read as text (pipes, tests, screenshots): no SGR at all
  const paint: Paint = { color: opts.color, ascii: opts.ascii, plain: once && !opts.color }
  const size = () => ({ cols: opts.cols ?? (out.isTTY && out.columns ? out.columns : 80), rows: opts.rows ?? (out.isTTY && out.rows ? out.rows : 24) })
  const sz = size()
  const baseState: State = { ...initial(sz.cols, sz.rows, Date.now()), tab: opts.tab, repo: repoName(host.repoRoot), profile: ownProfile(process.env)?.name ?? null,
    sessionId: (process.env.CLAUDE_CODE_SESSION_ID ?? '').trim() || null, session: ownSession(),
    versions: await pluginVersions(resolve(import.meta.dirname, '..'), async p => readFileSync(p, 'utf8'), async d => readdirSync(d)) }
  const state: State = opts.tab === 'help' ? openHelp(baseState).state : baseState
  const email = await host.gitEmail()

  let live = false
  let hits: Hit[] = []
  const draw = () => {
    if (!live) return
    const next = screen({ ...engine.state, now: Date.now() }, paint)
    hits = next.hits
    out.write(paintScreen(next.lines))
  }
  const engine = makeEngine({ host, email, envMe: process.env.SKILLATOR_ME ?? null, once, state, onChange: draw, onQuit: () => quit(0) })

  if (!stdin) {
    await engine.readAll()
    out.write(frame({ ...engine.state, now: Date.now() }, paint).join('\n') + '\n')
    return 0
  }

  // --- the terminal: alt screen, hidden cursor, raw keys; restored on every way out ---
  let restored = false
  let shutdown: void | Promise<void>
  const input = terminalInput(k => { void engine.key(k) }, event => {
    const action = mouseTarget(event, hits, engine.state.cols, engine.state.rows)
    if (action) void engine.point(action)
  })
  const restore = () => {
    if (restored) return
    restored = true
    live = false
    input.close()
    shutdown = engine.stop()
    stdin.pause()
    try { stdin.setRawMode(false) } catch { /* already gone */ }
    // Sync: a TTY write is asynchronous on Windows and would be lost at exit.
    try { writeSync(out.fd, MOUSE_OFF + '\x1b[0m\x1b[?25h\x1b[?1049l') } catch { /* no terminal left */ }
  }
  const quit = (code: number): void => {
    restore()
    if (shutdown) { void shutdown.finally(() => process.exit(code)); return }
    process.exit(code)
  }
  process.on('exit', restore)
  process.on('uncaughtException', e => { restore(); process.stderr.write(`ops: ${(e as Error)?.stack ?? e}\n`); quit(1) })
  process.on('unhandledRejection', e => { restore(); process.stderr.write(`ops: ${(e as Error)?.stack ?? e}\n`); quit(1) })
  process.on('SIGINT', () => quit(130))
  process.on('SIGTERM', () => quit(143))
  process.on('SIGHUP', () => quit(129))

  writeSync(out.fd, '\x1b[?1049h\x1b[?25l\x1b[2J' + MOUSE_ON)
  live = true
  stdin.setRawMode(true)
  stdin.setEncoding('utf8')
  stdin.resume()
  stdin.on('data', (text: string) => input.write(text))
  out.on('resize', () => {
    if (!live) return
    const z = size()
    engine.resize(z.cols, z.rows)
    writeSync(out.fd, '\x1b[2J')
    draw()
  })

  await engine.start()
  return new Promise<number>(() => { /* runs until quit */ })
}

// Run when started as the entry (node ... app.ts), not when a test imports it.
// Windows paths compare without case (c:\ and C:\ are one file). B30: argv[1] keeps a
// link's spelling, import.meta.url is the real path - compare real paths.
const entryKey = (p: string) => { p = resolve(p); try { p = realpathSync(p) } catch { /* as given */ } return process.platform === 'win32' ? p.toLowerCase() : p }
if (process.argv[1] && entryKey(process.argv[1]) === entryKey(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code }, e => {
    process.stderr.write(`ops: ${(e as Error)?.stack ?? e}\n`)
    process.exitCode = 1
  })
}
