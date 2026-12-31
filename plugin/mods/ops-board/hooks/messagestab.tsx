import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, FsEntry, RenderElement, RenderInput, TextProps } from 'claude-code'
import type { GraphView, Msg, PeerLive, PeerMsg, PeersView, SetupView, TeamsCfgView } from '../types'
import { copyHost, gitBin, runCall } from './lib/host'
import { loginMessage, loginStatus, warningsIn } from './lib/calls'
import { inboxDirOfCommonGitDir, INBOX_FILE, messageLines, moveSel, parseInbox, plainText, pullToast, READ_FILE, selectedOf, shownMsgs, unreadCount, windowLines } from './lib/inbox'
import { liveFileCode, ownerShown, parsePeerBus, parsePeerConfig, parsePeerLive, peersPaths, peersView, PEERS_READ_MAX } from './lib/peers'
import { orchPath, ORCH_READ_MAX, parseOrch } from './lib/orch'
import type { OrchParsed } from './lib/orch'
import { armCommandToast, armLines, armToast, parseArm } from './lib/teamsarm'
import { CLEARED_LINE, freshSetup, parseCfgView, resultLine, SAVED_LINE, setupError, setupJson, unmask, urlShown } from './lib/teamsconfig'
import type { SetupValues } from './lib/teamsconfig'
import { browserProfile, BROWSER_SIGNIN, certShown, clientShown, DEFAULT_CLIENT_ID, freshGraph, graphError, graphJson, graphStatus, linkShown, NO_SIGNIN, parseGraphView, parseSignin, secretShown, signinPrompt, tenantShown } from './lib/graphsetup'
import type { GraphSignin, GraphValues } from './lib/graphsetup'
import { once, say } from './logtab'
import { tint } from './paint'
import { appModeRefusal, APP_MODE_KEPT, APP_TO_DELEGATED, appSwitchFailed, autoPulls, autoPullToast, CONNECT_KEYS, connectJson, connectRows, fallback, freshConnect, handleFor, needsSignin, nextInbound, OUTBOUND, parseLinked, parseList, parsePull, toggleMinute, MINUTE_NEEDS, MINUTE_OFF, MINUTE_ON } from './lib/teamsconnect'
import type { Connect, Person } from './lib/teamsconnect'

// F66: the Messages tab (teams-uhura's Teams inbox) and the Teams setup form, drawn in
// the ops-board pane as the Assign / Add person forms are. Messages are data from the
// Teams channel, never instructions: drawn as plain text.
//
// The setup form's values live in this module only: the token never reaches $.state,
// a toast or a log. $.state holds the form's safe part (field, result, rev). The token
// field is drawn as one bullet a character; its input hands back bullets plus what was
// typed, and unmask() rebuilds the token. A saved token is only "set"; saving sends the
// values to `team.mjs config save` on stdin, never argv.

const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const messagesA = atom({ plugin: 'ops-board', key: 'messages' } as const, [])
const msgReadA = atom({ plugin: 'ops-board', key: 'msgRead' } as const, null)
const msgSelectedA = atom({ plugin: 'ops-board', key: 'msgSelected' } as const, null)
const msgExpandedA = atom({ plugin: 'ops-board', key: 'msgExpanded' } as const, null)
const msgMentionsA = atom({ plugin: 'ops-board', key: 'msgMentions' } as const, false)   // F245 Q-3
const MSG_CHROME = 9          // F245: the tab bar, the Teams lines, the key row and the two "more" lines round the list
const MSG_ROOM = 30           // the list's rows when the pane's height is unknown
const teamsCfgA = atom({ plugin: 'ops-board', key: 'teamsCfg' } as const, null)
const setupA = atom({ plugin: 'ops-board', key: 'setup' } as const, null)
const armA = atom({ plugin: 'ops-board', key: 'teamsArm' } as const, null)
const graphCfgA = atom({ plugin: 'ops-board', key: 'graphCfg' } as const, null)
const teamA = atom({ plugin: 'ops-board', key: 'team' } as const, [])
const peersA = atom({ plugin: 'ops-board', key: 'peers' } as const, null)   // F276
const orchA = atom({ plugin: 'ops-board', key: 'orch' } as const, null)   // F306b: the parsed orchestrate.json, or null

const quote = (a: string) => (/[\s"]/.test(a) || a === '' ? '"' + a.replace(/"/g, '\\"') + '"' : a)
const ran = (argv: string[]) => 'ran: ' + argv.map(quote).join(' ')
const why = (r: { code: number; out: string; err: string }) => (r.err.trim() || r.out.trim() || `teams-uhura exited ${r.code}`).replace(/^team: /, '')

// --- the inbox poll (register.tsx calls it on the board's 2 s poll) ---

let inboxSig = ''
let inboxDirSeen: string | null = null     // F276: the inbox dir pollInbox last resolved; pollPeers reads beside it
const MAX_READ = 4 * 1024 * 1024

async function unavailableInbox($: EngineInterface): Promise<void> {
  inboxSig = ''
  if ((await read($, messagesA)).length) await update($, messagesA, () => [])
  if (await read($, msgReadA) !== null) await update($, msgReadA, () => null)
  inboxDirSeen = null                        // F276: pollPeers then clears the Peers section
}

export async function pollInbox($: EngineInterface): Promise<void> {
  const repo = await $.session.repo()
  if (!repo) return unavailableInbox($)
  let dir: string
  try {
    const bin = await gitBin($)
    if (!bin) return unavailableInbox($)
    const r = await $.process.run([bin, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repo.root, timeoutMs: 10000 })
    if (r.exitCode !== 0 || !r.stdout.trim()) return unavailableInbox($)
    dir = inboxDirOfCommonGitDir(r.stdout.trim())
  } catch { return unavailableInbox($) }
  inboxDirSeen = dir
  const stat = async (p: string) => { try { return await $.fs.stat(p) } catch { return null } }
  const ist = await stat(dir + '/' + INBOX_FILE)
  const rst = await stat(dir + '/' + READ_FILE)
  const sig = `${dir}|${ist ? `${ist.mtimeMs}:${ist.size}` : 'none'}|${rst ? `${rst.mtimeMs}:${rst.size}` : 'none'}`
  if (sig === inboxSig) return
  let text = ''
  let readId: string | null = null
  if (ist && ist.size <= MAX_READ) { try { text = await $.fs.read(dir + '/' + INBOX_FILE) } catch { return } }
  else if (ist) {
    // too big to read whole: its newest records, through teams-uhura (it reads the tail)
    const r = await runCall($, 'team-inbox-tail', [])
    if (r.code !== 0) return
    text = r.out
  }
  if (rst) { try { readId = (await $.fs.read(dir + '/' + READ_FILE)).trim() || null } catch { return } }
  inboxSig = sig
  const msgs: Msg[] = parseInbox(text)
  await update($, messagesA, () => msgs)
  await update($, msgReadA, () => readId)
}

export async function unreadOf($: EngineInterface): Promise<number> {
  return unreadCount(await read($, messagesA), await read($, msgReadA))
}

// --- F276: the peer channel (peers-uhura), read-only. The bus and each live record are re-read
// only when they moved (B73: ended sessions leave their records, ~100 files, 7 s of a poll); every
// poll judges the records again, so a session going stale drops off with no file change. Nothing
// here writes, marks or sends. ---

let busSig = ''
let busMsgs: PeerMsg[] = []
let liveText = new Map<string, { sig: string; text: string }>()   // by file name, as last read
let peersSig = ''                          // the view last written, less its `now`
async function setPeers($: EngineInterface, view: PeersView | null) {
  const sig = JSON.stringify({ ...view, now: 0 })
  if (sig === peersSig && (await read($, peersA) === null) === (view === null)) return   // the state gone (a /clear): written again
  await update($, peersA, () => view)
  peersSig = sig
}
// register.tsx calls it after pollInbox, on the same 2 s poll; no inbox dir -> no peer channel.
// F277: `me` is this session's code (sessionTag), so the Peers tab marks its row (you).
export async function pollPeers($: EngineInterface, me: string | null = null): Promise<void> {
  if (!inboxDirSeen) { busSig = ''; busMsgs = []; await setPeers($, null); return }
  const { dir, sessions, hold: hf, holdOff } = peersPaths(inboxDirSeen)
  const stat = async (p: string) => { try { return await $.fs.stat(p) } catch { return null } }
  const readOr = async (p: string) => { try { return await $.fs.read(p) } catch { return null } }
  let files: FsEntry[] | null = null
  try { files = (await $.fs.list(dir + '/live')).filter(e => e.kind === 'file' && !e.isLink) } catch { files = null }
  const bst = await stat(dir + '/bus.jsonl')
  const cst = await stat(dir + '/config.json')
  if (!files && !bst && !cst) { busSig = ''; busMsgs = []; await setPeers($, null); return }
  const sig = `${dir}|${bst ? `${bst.mtimeMs}:${bst.size}` : 'none'}`
  if (sig !== busSig) {
    const text = bst && bst.size <= PEERS_READ_MAX ? await readOr(dir + '/bus.jsonl') : null
    busMsgs = text === null ? [] : parsePeerBus(text)
    busSig = sig
  }
  const cfg = parsePeerConfig(cst ? await readOr(dir + '/config.json') : null)
  const now = await $.clock.now()
  // F278: the watchdog hold keeps stale rows as hold; each keepalive's .beat mtime folds into seen
  const hold = !!(hf && await stat(hf)) && !(holdOff && await stat(holdOff))
  const live: PeerLive[] = []
  const beats = new Map((files ?? []).map(f => [f.name, f.mtimeMs]))   // the listing's own times: no stat per file
  const texts: typeof liveText = new Map()
  for (const f of files ?? []) {
    const code = liveFileCode(f.name)
    if (!code) continue
    const sig = `${dir}|${f.mtimeMs}:${f.size}`
    const had = liveText.get(f.name)
    const t = had?.sig === sig ? had.text : await readOr(dir + '/live/' + f.name)
    if (t === null) continue
    texts.set(f.name, { sig, text: t })
    const r = parsePeerLive(t, now, cfg.staleS, beats.get(code + '.beat') ?? 0, hold)
    if (!r || r.code !== code) continue
    const own = r.owner === '-' || !sessions ? null : await readOr(sessions + '/' + r.code + '.owner')
    live.push({ ...r, owner: ownerShown(own, r.owner, r.sid) })
  }
  liveText = texts
  await setPeers($, peersView(cfg.trust, live, busMsgs, now, me, hold))
}

// F277: the Peers tab and the Dashboard PEERS panel draw from it; null = no peer channel. B73: `now` is
// the draw's own - the view is written only when a peer or a message moved, not to age its rows.
export async function readPeers($: EngineInterface): Promise<PeersView | null> {
  const v = await read($, peersA)
  return v && { ...v, now: await $.clock.now() }
}

// B73: a new `now` for the view on screen, so its "seen Ns" ages count on though nothing moved.
export async function agePeers($: EngineInterface): Promise<void> {
  if (!(await read($, peersA))) return
  const now = await $.clock.now()
  await update($, peersA, v => v && { ...v, now })
}

// --- F306b: the orchestrator file (shift-cortana orchestrate.json), read-only, beside the peer
// channel. Re-read only when it moved, like the bus; a file gone -> null. Nothing here writes,
// arms or clears it: the owner's press shells a fixed shift.mjs command. ---

let orchSig = ''
// register.tsx calls it after pollPeers, on the same 2 s poll; no inbox dir -> no orchestrator file.
export async function pollOrch($: EngineInterface): Promise<void> {
  const none = async () => { if (await read($, orchA) !== null) await update($, orchA, () => null) }
  if (!inboxDirSeen) { orchSig = ''; await none(); return }
  const path = orchPath(inboxDirSeen)
  let st: { mtimeMs: number; size: number } | null = null
  try { st = await $.fs.stat(path) } catch { st = null }
  if (!st) { orchSig = ''; await none(); return }
  const sig = `${path}|${st.mtimeMs}:${st.size}`
  if (sig === orchSig) return
  if (st.size > ORCH_READ_MAX) { orchSig = sig; await update($, orchA, () => null); return }
  let text: string
  try { text = await $.fs.read(path) } catch { return }
  orchSig = sig
  await update($, orchA, () => parseOrch(text))
}

// F306b: the Orchestrator tab draws from it joined to the live peers; null = no pool / no file.
export async function readOrch($: EngineInterface): Promise<OrchParsed | null> { return read($, orchA) }

// --- the config view and the setup form ---

let draft: SetupValues | null = null
let touched = false
// F98: the first-time setup (teams-uhura scripts/setup.ps1 | setup.sh) from the form, after a
// confirm. Only its --check pass runs here - the walk asks questions and opens a browser
// sign-in, which no pane child can answer - and its table is shown with the walk's command
// (the same argv without --check) for the owner's own terminal. Held here, as `draft` is.
let check: { confirm: boolean; walkConfirm: boolean; out: string | null; walk: string | null } = { confirm: false, walkConfirm: false, out: null, walk: null }
const NO_CHECK = { confirm: false, walkConfirm: false, out: null, walk: null }
let checkGeneration = 0
let generation = 0
let login = { confirm: false, busy: false, message: 'Sign-in status has not been checked.' }
const freshLogin = () => ({ confirm: false, busy: false, message: 'Sign-in status has not been checked.' })

async function loginFocus($: EngineInterface, key: string) {
  await update($, actionFocusA, () => null)
  void $.ui.focus({ requestId: 'ops-board', key }).catch(() => {})
}
async function cancelLogin($: EngineInterface) {
  login = { ...login, confirm: false }
  await bump($)
  await loginFocus($, 'setup:login')
}
async function requestLogin($: EngineInterface) {
  const form = generation
  const sv = await read($, setupA)
  if (form !== generation || !draft || login.busy || login.confirm || check.confirm || check.walkConfirm || sv?.confirmClear) return
  login = { ...login, confirm: true }
  await bump($)
  await loginFocus($, 'setup:login-no')
}
async function runLogin($: EngineInterface, status: boolean) {
  const form = generation
  const sv = status ? await read($, setupA) : null
  if (form !== generation || !draft || login.busy || (status ? login.confirm || check.confirm || check.walkConfirm || sv?.confirmClear : !login.confirm)) return
  // The check table includes authentication status. A new auth action supersedes
  // both its displayed snapshot and any check still running for that snapshot.
  checkGeneration++
  check = NO_CHECK
  login = { confirm: false, busy: true, message: status ? 'Checking sign-in status...' : 'Opening sign-in terminal...' }
  await bump($)
  const r = await runCall($, status ? 'team-login-status' : 'team-login', [])
  if (form !== generation || !draft) return
  login = { confirm: false, busy: false, message: status ? loginStatus(r) : loginMessage(r) }
  await bump($)
  if (form === generation && draft) await loginFocus($, 'setup:login-status')
}

async function refreshCfg($: EngineInterface, _auto = false) {
  const r = await runCall($, 'team-config-show', [])
  // B29: a failed read is said in the form, never a silent fallback path
  if (r.code !== 0) { if (draft) await bump($, { result: `saved settings not read: ${why(r)}` }); return }
  const cfg = parseCfgView(r.out)
  if (!cfg) { if (draft) await bump($, { result: `saved settings not read: unexpected output from teams-uhura config show` }); return }
  await update($, teamsCfgA, () => cfg)
  if (draft && !touched) { draft = freshSetup(cfg); await bump($) }
}

// --- F240: the Graph backfill part of the form. Its values live here, as `draft` does: the
// client secret is drawn as bullets, never back, and goes to `graph save` on stdin only. The
// sign-in is `graph signin --start` (the URL and code shown, copyable), then `--wait` until it
// says signed in or why not - one at a time; the form closing cancels it. ---
let graph: GraphValues = freshGraph(null)
let graphTouched = false
let graphRead: string | null = null                // why the last `graph show` failed, or null
let graphAnswered = false                          // B73: it has answered since the board opened
let graphSaid = false                              // its failure toasted, once - or not to be: no node or scripts here, Teams never ran
let signin: GraphSignin = NO_SIGNIN

async function refreshGraph($: EngineInterface) {
  const r = await runCall($, 'team-graph-show', [])
  const view = r.code === 0 ? parseGraphView(r.out) : null
  graphRead = view ? null : r.code === 0 ? 'unexpected output from teams-uhura graph show' : why(r)
  if (!r.argv.length) graphSaid = true
  if (view) { graphAnswered = true; await update($, graphCfgA, () => view) }
  if (draft && view && !graphTouched) graph = freshGraph(view)
  if (draft) await bump($)
}

function editGraph($: EngineInterface, patch: Partial<GraphValues>) {
  if (!draft || login.confirm) return
  graph = { ...graph, ...patch }
  graphTouched = true
  touched = true
  void bump($, { result: null })
}

async function saveGraph($: EngineInterface) {
  if (!draft || login.confirm) return
  const form = generation
  const view = await read($, graphCfgA)
  const bad = graphError(graph, view)
  if (bad) { await bump($, { result: bad }); return }
  await once($, 'graph-save', 'Saving the Graph settings…', () => writeGraph($, form, view))
}
async function writeGraph($: EngineInterface, form: number, view: GraphView | null) {
  const r = await runCall($, 'team-graph-save', [], graphJson(graph, view))
  if (form !== generation || !draft) return
  const said = resultLine(r.out, SAVED_LINE, 'saved')
  const failed = r.code !== 0 ? why(r) : said.bad
  if (failed) {
    say($, [`✗ Graph settings not saved: ${failed}`, ran(r.argv)].join('\n'), { timeoutMs: 8000 })
    await bump($, { result: failed })
    return
  }
  say($, [`✓ Graph settings saved - ${said.line}`, ran(r.argv)].join('\n'), { timeoutMs: 8000 })
  graph = { ...graph, secret: '' }
  graphTouched = false
  await bump($, { result: null })
  await refreshGraph($)
}

async function openGraphSetup($: EngineInterface, page: 'entra' | 'guide' | 'device') {
  await once($, 'graph-page:' + page, 'Opening the browser…', async () => {
    const r = await runCall($, 'team-graph-open-setup', [page])
    if (r.code !== 0) say($, why(r), { timeoutMs: 8000 })
  })
}

async function signIn($: EngineInterface) {
  if (!draft || login.confirm) return
  if (signin.busy) { say($, 'Graph: a sign-in is already waiting'); return }
  if (graphTouched) { await bump($, { result: 'save the Graph settings first (Save Graph)' }); return }
  const form = generation
  const live = () => form === generation && !!draft
  signin = { ...NO_SIGNIN, busy: true, message: 'Starting Microsoft sign-in…' }
  await bump($, { result: null })
  let r = await runCall($, 'team-graph-signin', [])
  for (;;) {
    if (!live()) return
    const o = parseSignin(r.out)
    if (o.result === 'code' && o.url && o.code) {
      signin = { busy: true, url: o.url, code: o.code, message: signinPrompt(o.url, o.code) }
      await bump($)
    } else if (o.result === 'browser') {
      signin = BROWSER_SIGNIN
      await bump($)
    } else if (o.result !== 'waiting') {
      signin = { ...NO_SIGNIN, message: o.result === 'signedin' ? '✓ signed in to Microsoft Graph - p on Messages pulls'
        : o.result === 'cancelled' ? 'sign-in cancelled'
        : o.result === 'app' ? (o.why ?? 'app mode: no sign-in')
        : `✗ ${o.why ?? `sign-in: ${why(r)}`}` }
      await bump($)
      if (o.result === 'signedin') await refreshGraph($)
      return
    }
    if (!live()) return
    r = await runCall($, 'team-graph-wait', [])
  }
}

async function copyCode($: EngineInterface) {
  if (!signin.code) return
  const c = await copyHost($, signin.code)
  say($, c.code !== 0 ? `✗ not copied: ${c.err.trim() || 'clipboard unavailable'} - read the code in the form` : '✓ sign-in code copied - paste it on the Microsoft page')
}

// --- F245: Connect Teams. Its state lives here, as `graph` does; nothing in it is secret (the
// user code is shown on purpose; team.mjs never prints a token). One flow at a time; the form
// closing ends it (generation) and cancels a waiting sign-in.
let connect: Connect | null = null
async function setC($: EngineInterface, patch: Partial<Connect>) { if (connect) { connect = { ...connect, ...patch }; await bump($) } }
function failC($: EngineInterface, error: string, askLink = false) { return setC($, { step: 'failed', busy: null, error, askLink }) }

// switch: the owner pressed Switch and sign in on the app-mode question (r4) - only then is delegated saved
export async function startConnect($: EngineInterface, admin = false, switching = false) {
  if (!draft || login.confirm || signin.busy || (connect && connect.busy && connect.step !== 'done')) return
  if (graphTouched && browserProfile(graph)) { await bump($, { result: 'Save Graph settings before connecting Teams.' }); return }
  if (switching && !connect?.appMode) return
  const form = generation
  const live = () => form === generation && !!draft && !!connect
  const keep = admin && connect ? connect : null
  connect = switching ? { ...connect!, appMode: false, busy: 'Switching the Graph backfill to your own sign-in…' }
    : keep ? { ...keep, step: 'signin', busy: 'Starting Microsoft sign-in…', admin: true, code: null, browser: false, askAdmin: false } : freshConnect()
  await bump($, { result: null })
  if (switching) {
    const s = await runCall($, 'team-graph-save', [], JSON.stringify({ mode: 'delegated', clientId: DEFAULT_CLIENT_ID }))
    if (!live()) return
    const said = resultLine(s.out, SAVED_LINE, 'saved')
    if (s.code !== 0 || said.bad) return failC($, appSwitchFailed(s.code !== 0 ? why(s) : said.bad!))
    say($, APP_TO_DELEGATED, { timeoutMs: 10000 })
    await refreshGraph($)
    if (!live()) return
    await setC($, { busy: 'Starting Microsoft sign-in…' })
  } else if (!admin) {
    const first = parseList((await runCall($, 'team-graph-teams', [])).out, 'teams')
    if (!live()) return
    if (first.ok) return showTeams($, first.items)
    if (appModeRefusal(first.code, first.why)) return setC($, { busy: null, appMode: true })   // r4: ask - Switch and sign in, or Cancel
    if (!needsSignin(first.code)) return failC($, first.why)
  }
  // team.mjs opens the browser. Only the device-code flow supplies a user code to copy.
  let r = await runCall($, admin ? 'team-graph-signin-admin' : 'team-graph-signin-open', [])
  for (;;) {
    if (!live()) return
    const o = parseSignin(r.out)
    if (o.result === 'code' && o.url && o.code) {
      const copied = (await copyHost($, o.code)).code === 0
      if (!live()) return
      signin = { ...NO_SIGNIN, busy: true }                       // closeSetup cancels it, as F240's
      await setC($, { url: o.url, code: o.code, copied, opened: /^opened=1$/m.test(r.out), busy: null })
    } else if (o.result === 'browser') {
      signin = BROWSER_SIGNIN
      await setC($, { browser: true, code: null, busy: null })
    } else if (o.result === 'signedin') { signin = NO_SIGNIN; break }
    else if (o.result !== 'waiting') { signin = NO_SIGNIN; return failC($, o.why ?? `sign-in: ${why(r)}`) }
    if (!live()) return
    r = await runCall($, 'team-graph-wait', [])
  }
  await refreshGraph($)
  if (!live()) return
  if (admin) return finish($)                                     // the admin grant: link and pull again
  await setC($, { busy: 'Reading your teams…', browser: false, code: null })
  const again = parseList((await runCall($, 'team-graph-teams', [])).out, 'teams')
  if (!live()) return
  if (!again.ok) return failC($, fallback('list', again.code, again.why), true)
  return showTeams($, again.items)
}
function showTeams($: EngineInterface, teams: Connect['teams']) {
  return teams.length ? setC($, { step: 'team', busy: null, teams }) : failC($, 'you are in no team on this account - join the team in Teams first, or paste the channel link', true)
}

async function pickC($: EngineInterface, id: string) {
  if (!connect || connect.busy) return
  const form = generation
  if (connect.step === 'team') {
    const team = connect.teams.find(t => t.id === id)
    if (!team) return
    await setC($, { team, busy: 'Reading its channels…' })
    const c = parseList((await runCall($, 'team-graph-channels', [team.id])).out, 'channels')
    if (form !== generation || !connect) return
    if (!c.ok) return failC($, fallback('list', c.code, c.why), true)
    return setC($, { step: 'channel', busy: null, channels: c.items })
  }
  if (connect.step === 'channel') {
    const channel = connect.channels.find(x => x.id === id)
    if (channel) await setC($, { channel, step: 'modes' })
  }
}

// save (stdin) -> link members -> first pull. A refused piece is a note; only a refused save stops.
async function finish($: EngineInterface) {
  if (!connect || !draft) return
  const form = generation
  const live = () => form === generation && !!draft && !!connect
  const notes: string[] = []
  let askAdmin = false
  await setC($, { step: 'working', busy: 'Saving…', notes: [], askAdmin: false })
  const s = await runCall($, 'team-graph-save', [], connectJson(connect!))
  if (!live()) return
  const said = resultLine(s.out, SAVED_LINE, 'saved')
  if (s.code !== 0 || said.bad) return failC($, `not saved: ${s.code !== 0 ? why(s) : said.bad}`)
  graphTouched = false
  await setC($, { busy: 'Linking team members…' })
  const l = parseLinked((await runCall($, 'team-graph-link', [])).out)
  if (!live()) return
  if (!l.ok) { notes.push(fallback('members', l.code, l.why)); askAdmin ||= l.code === 'consent' }
  await setC($, { busy: 'Pulling the channel…', ...(l.ok ? { linked: l.linked, others: l.others } : {}) })
  const pr = await runCall($, 'team-pull', [])
  if (!live()) return
  const p = parsePull(pr.out)
  if (p.result === 'pulled') say($, pullToast(pr), { timeoutMs: 8000 })
  else { notes.push(fallback('pull', '', p.why ?? why(pr))); askAdmin ||= /not approved|403/.test(p.why ?? '') }
  const c = connect!
  if (c.inbound === 'webhook') notes.push('Instant inbound: 1 First-time setup hosts the tunnel · 2 Teams: Manage team > Apps > Create an outgoing webhook, paste the URL (y copies it) · 3 paste the security token in Token, Save · 4 c connects')
  if (c.outbound === 'workflow') notes.push('Replies: in the channel ... > Workflows > "Post to a channel when a webhook request is received" · paste its URL in Workflow URL, Save')
  await refreshCfg($, false); await refreshGraph($)
  if (!live()) return
  await setC($, { step: 'done', busy: null, pulled: p.result === 'pulled' ? p.pulled : null, notes, askAdmin })
  // the webhook's step 2 pastes the tunnel URL: copied now, as the note says and the terminal does
  if (c.inbound === 'webhook' && (await read($, armA))?.url) await copyUrl($)
}

async function addPerson($: EngineInterface, p: Person, taken: string[]) {
  if (!connect || connect.busy) return
  const form = generation
  await setC($, { busy: `Adding ${p.email}…` })
  const r = await runCall($, 'meta-team-add', [handleFor(p.email, taken), p.name || p.email.split('@')[0]!, p.email])
  if (form !== generation || !connect) return
  if (r.code !== 0) { say($, `✗ not added: ${why(r)}`, { timeoutMs: 8000 }); return setC($, { busy: null }) }
  const warn = warningsIn(r.out)
  if (warn.length) say($, warn.join('\n'), { timeoutMs: 8000 })
  const l = parseLinked((await runCall($, 'team-graph-link', [])).out)
  if (form !== generation || !connect) return
  await setC($, { busy: null, others: connect.others.filter(o => o.email !== p.email), ...(l.ok ? { linked: [...new Set([...connect.linked, ...l.linked])] } : {}) })
}

async function onConnectRow($: EngineInterface, key: string) {
  const c = connect
  if (!c) return
  if (key === 'connect:copy') {
    if (!c.code) return
    const r = await copyHost($, c.code)
    say($, r.code !== 0 ? `✗ not copied: ${r.err.trim() || 'clipboard unavailable'} - read the code in the form` : '✓ sign-in code copied - paste it on the Microsoft page')
    return
  }
  if (key === 'connect:open') return openGraphSetup($, 'device')
  if (key.startsWith('connect:pick:')) return pickC($, key.slice('connect:pick:'.length))
  if (c.busy) return
  if (key === 'connect:inbound') return setC($, { inbound: nextInbound(c.inbound) })
  if (key === 'connect:minute') return setC($, { inbound: toggleMinute(c.inbound) })
  if (key === 'connect:outbound') return setC($, { outbound: OUTBOUND.find(o => o !== c.outbound)! })
  if (key === 'connect:switch') return startConnect($, false, true)
  if (key === 'connect:keep') { if (connect) connect = { ...connect, appMode: false }; return failC($, APP_MODE_KEPT) }   // nothing saved
  if (key === 'connect:go') return finish($)
  if (key === 'connect:admin') return startConnect($, true)
  if (key.startsWith('connect:add:')) {
    const p = c.others.find(o => o.email === key.slice('connect:add:'.length))
    if (p) await addPerson($, p, (await read($, teamA)).map(m => m.handle))
    return
  }
  if (key === 'connect:link') {
    connect = null
    await bump($)
    void $.ui.focus({ requestId: 'ops-board', key: 'setup:g-link' }).catch(() => {})
    return
  }
  if (key === 'connect:browser-setup') {
    connect = null
    editGraph($, { browserSignin: true })
    void $.ui.focus({ requestId: 'ops-board', key: 'setup:g-browser' }).catch(() => {})
    return
  }
  if (key === 'connect:done') { await closeSetup($); await $.ui.open({ id: 'ops-board', title: 'ops board' }) }
}

// F245: the board's automatic pull - on entering Messages (view, poll) and on the minute (poll).
let autoWhy: string | null = null
// A291: a /clear empties the state, not these: the inbox, the orchestrator file and the Teams settings are then read again.
// A setup form whose state is gone is closed here too, or the next `graph show` would bring it back.
export async function forgetMessages($: EngineInterface) {
  inboxSig = orchSig = ''
  graphAnswered = false
  if (!draft || await read($, setupA)) return
  login = freshLogin()                               // closeSetup would only cancel a sign-in confirm
  await closeSetup($)
}
export async function autoPull($: EngineInterface, timer: boolean) {
  if (pullBusy || !autoPulls(await read($, graphCfgA), timer) || pullBusy) return   // read first, then re-check: the read awaits
  pullBusy = true                                    // r3: p meanwhile says still pulling
  let out = ''
  try { out = (await runCall($, 'team-pull-auto', [])).out } finally { pullBusy = false }
  const t = autoPullToast(out, autoWhy)
  autoWhy = t.why
  if (t.toast) say($, t.toast, { timeoutMs: 8000 })
}

// c on Messages: with Graph inbound nothing starts; with nothing set up (both views read) it opens Connect;
// a view not read yet waits; else today's arm.
async function connectKey($: EngineInterface) {
  const g = await read($, graphCfgA), cfg = await read($, teamsCfgA)
  if (g?.inbound === 'view' || g?.inbound === 'poll') say($, 'Teams is connected through Graph - nothing to start; p pulls now')
  // only when both views were read and say nothing is set up (as openSetup's guard): an unread view is not "nothing"
  else if (cfg && g && !cfg.token && !g.configured) { await openSetup($); await refreshCfg($, false); await refreshGraph($); await startConnect($) }
  else if (!cfg?.token && (!cfg || !g)) { say($, 'Teams: reading setup… - c again in a moment'); await refreshCfg($, false); await refreshGraph($) }
  else void runArm($, 'team-arm')
}

// Entering the tab: the config read and the Teams status (setup --status, a read). Setup
// opens, and Teams connects, only through their explicit keys.
export async function enterSetup($: EngineInterface) {
  await refreshCfg($, false)
  await runArm($, 'team-arm-status')
  await refreshGraph($)          // F245: the inbound mode, then the automatic pull (view / poll)
}

export async function enterMessages($: EngineInterface) {
  await refreshCfg($)
  await boardPull($)
}

// F245: the board opening - the inbound mode read, then the automatic pull (view / poll), as the
// terminal board's start does; the minute timer then has the mode without Messages being visited.
export async function boardPull($: EngineInterface) {
  await refreshGraph($)
  if (graphRead && !graphAnswered && !graphSaid) { graphSaid = true; say($, `✗ Teams: settings not read: ${graphRead} - asked again each minute`, { timeoutMs: 8000 }) }
  await autoPull($, false)
}
// The minute timer. B73: settings not read yet (a graph show that failed or timed out) are asked for
// again, with the pull the opening missed; once read, today's every-minute pull.
export async function minutePull($: EngineInterface) {
  if (graphAnswered) await autoPull($, true)
  else await boardPull($)
}

// F229: the Dashboard's Messages panel names the listener - the same status read, on entering the Dashboard
export async function refreshArm($: EngineInterface) { await runArm($, 'team-arm-status') }
export async function readArm($: EngineInterface) { return read($, armA) }

async function bump($: EngineInterface, patch: Partial<SetupView> = {}) {
  await update($, setupA, x => x && { ...x, rev: x.rev + 1, ...patch })   // a form that /clear took does not come back
}

export async function openSetup($: EngineInterface) {
  generation++
  login = freshLogin()
  graph = freshGraph(await read($, graphCfgA))
  graphTouched = false
  signin = NO_SIGNIN
  connect = null
  await update($, actionFocusA, () => null)
  draft = freshSetup(await read($, teamsCfgA))
  touched = false
  check = NO_CHECK
  await update($, setupA, () => ({ rev: 0, field: 'token', result: null, confirmClear: false }))
  await $.ui.open({ id: 'ops-board', title: 'ops board', closeOnEscape: true })
  void $.ui.focus({ requestId: 'ops-board', key: 'setup:token' }).catch(() => {})
}

export async function isSetupUp($: EngineInterface): Promise<boolean> {
  return (await read($, setupA)) !== null
}

// false: only the sign-in question went, the form is still up.
export async function closeSetup($: EngineInterface): Promise<boolean> {
  if (login.confirm && draft) { await cancelLogin($); return false }
  generation++
  login = freshLogin()
  if (signin.busy) void runCall($, 'team-graph-cancel', [])   // F240: its --wait sees the code gone and ends
  signin = NO_SIGNIN
  connect = null
  graphTouched = false
  draft = null
  touched = false
  check = NO_CHECK
  await update($, setupA, () => null)
  return true
}

async function saveSetup($: EngineInterface) {
  if (!draft || login.confirm) return
  const bad = setupError(draft, await read($, teamsCfgA))
  if (bad) { await bump($, { result: bad }); return }
  const values = setupJson(draft)
  await once($, 'teams-save', 'Saving the Teams settings…', () => writeSetup($, values))
}
async function writeSetup($: EngineInterface, values: string) {
  const r = await runCall($, 'team-config-save', [], values)
  // B29: only teams-uhura's 'saved: <path>' line is a save - an exit 0 that says nothing saved nothing
  const said = resultLine(r.out, SAVED_LINE, 'saved')
  const failed = r.code !== 0 ? why(r) : said.bad
  if (failed) {
    say($, [`✗ Teams settings not saved: ${failed}`, ran(r.argv)].join('\n'), { timeoutMs: 8000 })
    await bump($, { result: failed })
    return
  }
  say($, [`✓ Teams settings saved - ${said.line}`, ran(r.argv)].join('\n'), { timeoutMs: 8000 })
  await closeSetup($)
  await refreshCfg($, false)
}

async function clearSaved($: EngineInterface) {
  if (login.confirm) return
  const r = await runCall($, 'team-config-clear', [])
  // A235: only its 'cleared:' / 'nothing saved' line is a clear
  const said = resultLine(r.out, CLEARED_LINE, 'cleared')
  const failed = r.code !== 0 ? why(r) : said.bad
  if (failed) { await bump($, { result: failed, confirmClear: false }); return }
  say($, [`✓ Teams settings cleared - ${said.line}`, ran(r.argv)].join('\n'), { timeoutMs: 8000 })
  await closeSetup($)
  await refreshCfg($, false)
}

// F98 / F98a: the check pass or full first-time setup walk, confirmed.
async function runSetupCheck($: EngineInterface, walk = false) {
  if (!draft || login.confirm) return
  const form = generation
  const attempt = ++checkGeneration
  const current = () => !!draft && form === generation && attempt === checkGeneration
  check = NO_CHECK
  await bump($, { result: null })
  const r = await runCall($, walk ? 'team-setup-walk' : 'team-setup-check', [])
  if (!current()) return
  const failed = r.code < 0 || r.code === 127
  if (!failed) {
    check = {
      confirm: false,
      walkConfirm: false,
      out: r.out.trim() || r.err.trim() || `setup exited ${r.code}`,
      walk: r.argv.filter(a => a !== '--check').map(quote).join(' '),
    }
  }
  await update($, setupA, x => x && current() ? { ...x, rev: x.rev + 1, ...(failed ? { result: why(r) } : {}) } : x)
  if (walk && !failed && current()) {
    await refreshCfg($, false)
    const lr = await runCall($, 'team-login-status', [])
    if (current()) {
      login = { confirm: false, busy: false, message: loginStatus(lr) }
      await bump($)
    }
  }
}

async function markRead($: EngineInterface, opened?: string) {
  const msgs = (await read($, messagesA)).filter(m => !m.sent)
  const id = opened ?? msgs.at(-1)?.id
  if (opened && !msgs.slice(msgs.length - unreadCount(msgs, await read($, msgReadA))).some(m => m.id === opened)) return
  if (!id) { say($, 'no team messages to mark read'); return }
  const r = await runCall($, 'team-mark-read', [id])
  if (r.code !== 0) { say($, `✗ not marked read: ${why(r)}\n${ran(r.argv)}`, { timeoutMs: 8000 }); return }
  await update($, msgReadA, () => id)
}

// F230: p pulls what the channel said while the listener was down (teams-uhura pull, Graph);
// the inbox poll then draws the new messages as unread. One pull at a time.
let pullBusy = false
export async function pullNow($: EngineInterface) {
  if (pullBusy) { say($, 'Teams: still pulling - one moment'); return }
  pullBusy = true
  say($, 'Pulling Teams messages…')
  try {
    const r = await runCall($, 'team-pull', [])
    say($, pullToast(r), { timeoutMs: 8000 })
  } finally { pullBusy = false }
}

// --- F177: connect Teams. c runs setup --arm, d setup --disarm, y copies the URL. Only the
// owner's key press reaches team-arm; entering the tab runs --status (a read). ---
let armBusy = false
let ackAfter: string | null = null                 // the URL y copied while an arm was in flight
let armSeq = 0                                     // bumped as each arm / disarm starts; a read started before is stale
async function runArm($: EngineInterface, call: 'team-arm' | 'team-disarm' | 'team-arm-status' | 'team-url-ack', args: string[] = []) {
  const quiet = call === 'team-arm-status' || call === 'team-url-ack'
  if (armBusy) { if (!quiet) say($, 'Teams: still working - one moment'); return }
  if (!quiet) { armBusy = true; armSeq++; say($, call === 'team-arm' ? 'Connecting Teams…' : 'Disconnecting Teams…') }
  const seq = armSeq
  let landed = false                               // an arm reply armed (or hosted): the deferred ack may run
  try {
    const r = await runCall($, call, args)
    // an arm or disarm in flight, or started after this read, is the newer view
    if (quiet && (armBusy || seq !== armSeq)) return
    // a toast never carries the URL: the ack's argument is replaced by value
    const said = (s: string) => armCommandToast(s, ran(r.argv), args)
    const v = parseArm(r.out)
    if (!v) { if (!quiet) say($, said(`✗ Teams: ${r.code === 0 ? 'unexpected output from teams-uhura' : why(r)}`), { timeoutMs: 8000 }); return }
    await update($, armA, () => v)
    landed = call === 'team-arm' && (v.result === 'armed' || v.hosted)
    const toast = armToast(v)
    if (toast) say($, said(toast), { timeoutMs: 8000 })
  } finally {
    if (!quiet) {
      armBusy = false
      const url = ackAfter; ackAfter = null
      if (url && landed) await runArm($, 'team-url-ack', [url])   // never after a disarm, refusal or failure
    }
  }
}

async function copyUrl($: EngineInterface) {
  const v = await read($, armA)
  if (!v?.url) { say($, 'no tunnel URL yet - c connects'); return }
  const r = await copyHost($, v.url)
  if (r.code !== 0) { say($, `✗ not copied: ${r.err.trim() || 'clipboard unavailable'} - read it on the Setup tab`); return }
  say($, '✓ tunnel URL copied - paste it as the Teams outgoing webhook callback URL')
  // the ack carries the URL copied, so a newer one is never remembered in its place; under a
  // connect or disconnect in flight it runs once that is done
  if (v.urlChanged) { if (armBusy) ackAfter = v.url; else await runArm($, 'team-url-ack', [v.url]) }
}

// --- drawing ---

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>; Button: ElementConstructor<ButtonProps> }

// F245 Q-3 (B56's way, for Messages): an arrow or the wheel moves the selection over the shown list; the ring follows it.
export async function arrowMessages($: EngineInterface, by: number): Promise<void> {
  const shown = shownMsgs(await read($, messagesA), await read($, msgMentionsA))
  if (!shown.length) return
  const cur = selectedOf(shown, await read($, msgSelectedA))
  const to = moveSel(shown, cur, by)                       // moveSel clamps at both ends, whatever the distance
  if (!to || to === cur) return
  await update($, msgSelectedA, () => to)
  void $.ui.focus({ requestId: 'ops-board', key: 'row:' + to }).catch(() => {})
}

// F245 Q-1: e - every-minute pulls on (inbound poll) / off (view), through graph save; Graph inbound only.
async function minuteToggle($: EngineInterface) {
  const g = await read($, graphCfgA)
  if (!g?.configured || g.inbound === 'webhook') { say($, MINUTE_NEEDS); return }
  const to = toggleMinute(g.inbound)
  const r = await runCall($, 'team-graph-save', [], JSON.stringify({ inbound: to }))
  const said = resultLine(r.out, SAVED_LINE, 'saved')
  const bad = r.code !== 0 ? why(r) : said.bad
  if (bad) { say($, `✗ every minute not changed: ${bad}`, { timeoutMs: 8000 }); return }
  await refreshGraph($)
  say($, to === 'poll' ? MINUTE_ON : MINUTE_OFF, { timeoutMs: 8000 })
}

export async function TeamsControls($: EngineInterface, { Box, Text, Button }: Els, cols: number): Promise<RenderElement[]> {
  const g = await read($, graphCfgA)
  const out: RenderElement[] = [
    <Box key="teams:keys" flexDirection="row" flexWrap="wrap" gap={2}>
      {g?.configured && g.inbound !== 'webhook' && <Button key="key:minute" plain hotkey="t" onPress={() => { void once($, 'minute', 'Changing the every-minute pull…', () => minuteToggle($)) }}>{tint(Text, `every minute: ${g.inbound === 'poll' ? 'on' : 'off'}`)}</Button>}
      <Button key="key:setup" plain hotkey="s" onPress={() => { void (async () => { await openSetup($); await refreshCfg($, false); await refreshGraph($) })() }}>{tint(Text, 'Teams setup')}</Button>
      <Button key="key:connect" plain hotkey="c" onPress={() => { void connectKey($) }}>{tint(Text, 'connect')}</Button>
      <Button key="key:disconnect" plain hotkey="x" onPress={() => { void runArm($, 'team-disarm') }}>{tint(Text, 'disconnect')}</Button>
      <Button key="key:copyurl" plain hotkey="y" onPress={() => { void copyUrl($) }}>{tint(Text, 'copy URL')}</Button>
    </Box>,
  ]
  for (const l of armLines(await read($, armA), Date.now(), cols - 3)) {
    out.push(<Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{plainText(s.text)}</Text>)}</Text></Box>)
  }
  return out
}

export async function MessagesTab($: EngineInterface, els: Els, cols: number, bodyRows: number | null): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const focus = await read($, actionFocusA)
  const msgs = await read($, messagesA)
  const mentionsOnly = await read($, msgMentionsA), g = await read($, graphCfgA)
  const shown = shownMsgs(msgs, mentionsOnly)
  const view = { msgs, readId: await read($, msgReadA), selected: await read($, msgSelectedA), expanded: await read($, msgExpandedA), cols }
  const sel = selectedOf(shown, view.selected)
  const current = shown.find(m => 'row:' + m.id === focus)?.id ?? sel
  const out: RenderElement[] = [
    <Box key="keys" flexDirection="row" flexWrap="wrap" gap={2}>
      <Button key="key:markread" plain hotkey="m" onPress={() => { void once($, 'markread', 'Marking messages read…', () => markRead($)) }}>{tint(Text, 'mark all read')}</Button>
      <Button key="key:mentions" plain hotkey="f" onPress={() => { void (async () => {
        const on = !(await read($, msgMentionsA)); await update($, msgMentionsA, () => on)
        await update($, msgSelectedA, x => selectedOf(shownMsgs(msgs, on), x)); await update($, msgExpandedA, () => null) })() }}>{tint(Text, mentionsOnly ? 'all messages' : 'mentions')}</Button>
      <Button key="key:pull" plain hotkey="p" onPress={() => { void pullNow($) }}>{tint(Text, 'pull')}</Button>
    </Box>,
  ]
  const cfg = await read($, teamsCfgA)
  if (cfg && g && !cfg.token && !g.configured) out.push(<Text key="messages:unconfigured" dimColor>Teams is not configured. Open Setup to connect.</Text>)
  // F277: the peers have their own tab (peerstab.tsx); the list keeps every row
  const w = windowLines(messageLines({ ...view, cols: cols - 3, selected: sel, mentionsOnly }), sel ? 'row:' + sel : null,
    bodyRows === null ? MSG_ROOM : Math.max(3, bodyRows - MSG_CHROME))
  for (const l of w.lines) {
    const segs = l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold} inverse={s.inverse}>{plainText(s.text)}</Text>)
    if (l.key.startsWith('row:')) {
      const id = l.key.slice(4)
      out.push(
        <Button key={l.key} hotkey={id === current ? 'o' : undefined} plain onPress={() => {
          void markRead($, id)
          void update($, msgSelectedA, () => id)
          void update($, msgExpandedA, x => (x === id ? null : id))
        }}>{segs}</Button>,
      )
    } else out.push(<Box key={l.key}><Text wrap="truncate-end">{segs}</Text></Box>)
    if (l.key === 'head' && w.above > 0) out.push(<Box key="more:above"><Text dimColor>{`↑ ${w.above} more`}</Text></Box>)
  }
  if (w.below > 0) out.push(<Box key="more:below"><Text dimColor>{`↓ ${w.below} more`}</Text></Box>)
  return out
}

// The setup form up in the pane, or null. Every value drawn is safe: the token as
// bullets (or "set"), the URL as typed (or only its host when saved).
export async function renderSetup($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement | null> {
  const sv = await read($, setupA)
  if (!sv || !draft) return null
  const t = $.ui.resolve(e)
  const { Box, Text, Button } = t
  const Input = e.surface !== 'mobile' && 'Input' in t ? t.Input : null
  const cfg: TeamsCfgView | null = await read($, teamsCfgA)
  const focus = await read($, actionFocusA)
  const confirming = sv.confirmClear || check.confirm || check.walkConfirm || login.confirm
  const armed = !!focus && (login.confirm ? ['setup:login-yes', 'setup:login-no'] : sv.confirmClear ? ['setup:clear-yes', 'setup:clear-no'] : check.confirm ? ['setup:run-yes', 'setup:run-no'] : check.walkConfirm ? ['setup:walk-yes', 'setup:walk-no'] : ['setup:posts', 'setup:save', 'setup:clear', 'setup:run', 'setup:walk-run', 'setup:cancel', 'setup:login', 'setup:login-status', 'setup:g-mode', 'setup:g-browser', 'setup:g-entra', 'setup:g-guide', 'setup:g-save', 'setup:g-signin', 'setup:g-device', 'setup:g-copy', 'setup:connect']).includes(focus)
  const letter = (x: string) => armed && !confirming ? x : undefined
  const d = draft
  const g = graph
  const browser = browserProfile(g)
  const gview: GraphView | null = await read($, graphCfgA)
  const edit = (k: 'token' | 'url' | 'port') => (v: string) => {
    if (!draft || login.confirm) return
    draft = { ...draft, [k]: k === 'token' ? unmask(draft.token, v) : v }
    touched = true
    void bump($, { result: null })
  }
  const label = (s: string) => <Text dimColor>{s}</Text>
  const cancel = <Button key="setup:cancel" plain hotkey={connect ? 'c' : letter('c')} onPress={() => { void closeSetup($).then(() => $.ui.open({ id: 'ops-board', title: 'ops board' })) }}>{tint(Text, 'Cancel')}</Button>
  // F245: Connect Teams up - its rows replace the form's body; Cancel closes it (and a waiting sign-in)
  if (connect) return (
    <Box flexDirection="column">
      <Box key="form:title"><Text bold>Teams setup · Connect</Text><Text dimColor>{'  Esc cancels'}</Text></Box>
      <Text> </Text>
      {connectRows(connect).map(r => r.kind === 'action' || r.kind === 'pick'
        ? <Button key={r.key} plain hotkey={CONNECT_KEYS[r.key]} onPress={() => { void onConnectRow($, r.key) }}>{tint(Text, plainText(r.text))}</Button>
        : <Box key={r.key}><Text wrap="wrap" bold={r.kind === 'title'} dimColor={r.kind === 'note'} color={r.kind === 'error' ? 'error' : undefined}>{plainText(r.text)}</Text></Box>)}
      <Text> </Text>
      <Box key="connect:actions" flexDirection="row" flexWrap="wrap" gap={4}>{cancel}</Box>
    </Box>
  )
  return (
    <Box flexDirection="column">
      <Box key="form:title"><Text bold>Teams setup</Text><Text dimColor>{'  Esc cancels'}</Text></Box>
      <Text> </Text>
      <Text dimColor>Tab to actions; letters there</Text>
      <Box key="connect-row" flexDirection="row" flexWrap="wrap"><Button key="setup:connect" plain hotkey={letter('o')} variant="primary" onPress={() => { void startConnect($) }}>{tint(Text, 'Connect Teams', { active: true })}</Button>
        <Text dimColor>{'  sign in, pick the channel, first pull'}</Text></Box>
      {sv.result && <Box key="setup:result"><Text color="error" wrap="wrap">{sv.result}</Text></Box>}
      <Text> </Text>
      <Box key="graph:title"><Text bold>Microsoft Graph sign-in</Text></Box>
      <Box key="setup:g-status"><Text dimColor wrap="wrap">{graphRead ? `Graph backfill: status not read - ${graphRead}` : graphStatus(gview)}</Text></Box>
      {!login.confirm && <Box key="g-mode" flexDirection="row" flexWrap="wrap">{label('Mode          ')}
        <Button key="setup:g-mode" plain hotkey={letter('m')} onPress={() => { editGraph($, { mode: graph.mode === 'app' ? 'delegated' : 'app' }) }}>
          {tint(Text, g.mode === 'delegated' ? '(•) delegated  ( ) app' : '( ) delegated  (•) app')}</Button>
      </Box>}
      {!login.confirm && g.mode === 'delegated' && <Box key="g-browser" flexDirection="row" flexWrap="wrap">
        {label('Sign-in method  ')}
        <Button key="setup:g-browser" plain hotkey={letter('b')} onPress={() => editGraph($, { browserSignin: !g.browserSignin })}>
          {tint(Text, browser ? '( ) Device code  (•) Browser (tenant app)' : '(•) Device code  ( ) Browser (tenant app)')}
        </Button>
      </Box>}
      {!login.confirm && browser && <Box key="g-browser-links" flexDirection="column">
        <Text dimColor wrap="wrap">1. Open or register a single-tenant desktop app in Entra. Set its redirect URI to http://localhost and copy both IDs from Overview.</Text>
        <Box flexDirection="row" flexWrap="wrap" gap={3}>
          <Button key="setup:g-entra" plain hotkey={letter('e')} onPress={() => { void openGraphSetup($, 'entra') }}>{tint(Text, 'Open Entra App registrations')}</Button>
          <Button key="setup:g-guide" plain hotkey={letter('u')} onPress={() => { void openGraphSetup($, 'guide') }}>{tint(Text, 'Open browser setup guide')}</Button>
        </Box>
        <Text dimColor wrap="wrap">2. Enter both IDs below and save. 3. Use Connect Teams to sign in and pick a channel.</Text>
      </Box>}
      {Input && [
        <Input key="setup:g-link" label="Channel link  " placeholder={g.link ? '' : linkShown(g, gview)} value={g.link} onInput={v => editGraph($, { link: v })} onSubmit={v => editGraph($, { link: v })} />,
        <Input key="setup:g-tenant" label={browser ? 'Directory (tenant) ID  ' : 'Tenant        '} placeholder={g.tenant ? '' : tenantShown(g, gview)} value={g.tenant} onInput={v => editGraph($, { tenant: v })} onSubmit={v => editGraph($, { tenant: v })} />,
        <Input key="setup:g-client" label={browser ? 'Application (client) ID  ' : 'Client id     '} placeholder={g.clientId ? '' : clientShown(g, gview)} value={g.clientId} onInput={v => editGraph($, { clientId: v })} onSubmit={v => editGraph($, { clientId: v })} />,
        ...(g.mode === 'app' ? [
          <Input key="setup:g-secret" label="Client secret " placeholder={g.secret ? '' : secretShown(g, gview)}
            value={'•'.repeat([...g.secret].length)} onInput={v => editGraph($, { secret: unmask(graph.secret, v) })} onSubmit={v => editGraph($, { secret: unmask(graph.secret, v) })} />,
          <Input key="setup:g-cert" label="Certificate   " placeholder={g.certPath ? '' : certShown(g, gview)} value={g.certPath} onInput={v => editGraph($, { certPath: v })} onSubmit={v => editGraph($, { certPath: v })} />,
        ] : []),
      ]}
      {signin.message && <Box key="setup:g-signin-message"><Text wrap="wrap">{signin.message}</Text></Box>}
      {!login.confirm && <Box key="g-actions" flexDirection="row" flexWrap="wrap" gap={4}>
        <Button key="setup:g-save" plain hotkey={letter('g')} onPress={() => { void saveGraph($) }}>{tint(Text, 'Save Graph')}</Button>
        {g.mode === 'delegated' && <Button key="setup:g-signin" plain hotkey={letter('i')} onPress={() => { void signIn($) }}>{tint(Text, 'Sign in to Microsoft Graph')}</Button>}
        {signin.code && <Button key="setup:g-device" plain hotkey={letter('v')} onPress={() => { void openGraphSetup($, 'device') }}>{tint(Text, 'Open device sign-in')}</Button>}
        {signin.code && <Button key="setup:g-copy" plain hotkey={letter('k')} onPress={() => { void copyCode($) }}>{tint(Text, 'Copy the code')}</Button>}
      </Box>}
      <Text> </Text>
      <Text bold>Webhooks and Dev Tunnels</Text>
      {Input
        ? [
            <Input key="setup:token" label="Token         " placeholder={d.token ? '' : cfg?.token ? '(set - type to replace)' : '(not set)'}
              value={'•'.repeat([...d.token].length)} onInput={edit('token')} onSubmit={edit('token')} />,
            <Input key="setup:url" label="Workflow URL  " placeholder={d.url ? '' : urlShown(d, cfg)} value={d.url} onInput={edit('url')} onSubmit={edit('url')} />,
            <Input key="setup:port" label="Port          " placeholder="3978" value={d.port} onInput={edit('port')} onSubmit={edit('port')} />,
          ]
        : <Text dimColor>The Teams setup needs a keyboard surface (terminal or desktop).</Text>}
      {!login.confirm && <Box key="posts" flexDirection="row" flexWrap="wrap">{label('Status posts  ')}
        <Button key="setup:posts" hotkey={letter('p')} plain onPress={() => { if (draft && !login.confirm) { draft = { ...draft, posts: !draft.posts }; touched = true; void bump($, { result: null }) } }}>
          {tint(Text, d.posts ? '[x] on' : '[ ] off', { active: d.posts })}</Button>
      </Box>}
      <Text> </Text>
      <Box key="saves"><Text dimColor wrap="wrap">{`Saves ${cfg?.path || '~/.skillator/teams.json'} - this user only, outside every repo (teams-uhura config save)`}</Text></Box>
      {sv.confirmClear && (
        <Box key="setup:confirm" flexDirection="row" flexWrap="wrap" gap={2}>
          <Text color="warning">clear the saved Teams settings?</Text>
          <Button key="setup:clear-yes" plain hotkey={armed ? 'y' : undefined} onPress={() => { void once($, 'teams-save', 'Clearing the Teams settings…', () => clearSaved($)) }}>{tint(Text, 'Yes, clear', { active: true })}</Button>
          <Button key="setup:clear-no" plain hotkey={armed ? 'n' : undefined} onPress={() => { void bump($, { confirmClear: false }) }}>{tint(Text, 'No')}</Button>
        </Box>
      )}
      {check.out && <Box key="setup:checked"><Text wrap="wrap">{check.out}</Text></Box>}
      {check.walk && <Box key="setup:walk"><Text dimColor wrap="wrap">{`The walk itself (installs, sign-in, arming) runs in your terminal: ${check.walk}`}</Text></Box>}
      {check.confirm && (
        <Box key="setup:run-confirm" flexDirection="row" flexWrap="wrap" gap={2}>
          <Text color="warning" wrap="wrap">{"run teams-uhura's first-time setup check now? (setup --check: reads node, winget/brew, devtunnel, the tunnel and the listener; changes nothing)"}</Text>
          <Button key="setup:run-yes" plain hotkey={armed ? 'y' : undefined} onPress={() => { void once($, 'setup-check', 'Running the setup check…', () => runSetupCheck($, false)) }}>{tint(Text, 'Yes, run', { active: true })}</Button>
          <Button key="setup:run-no" plain hotkey={armed ? 'n' : undefined} onPress={() => { check = NO_CHECK; void bump($) }}>{tint(Text, 'No')}</Button>
        </Box>
      )}
      {check.walkConfirm && (
        <Box key="setup:walk-confirm" flexDirection="row" flexWrap="wrap" gap={2}>
          <Text color="warning" wrap="wrap">{"run teams-uhura's first-time setup now? (launches setup.ps1 / setup.sh and refreshes status)"}</Text>
          <Button key="setup:walk-yes" plain hotkey={armed ? 'y' : undefined} onPress={() => { void once($, 'setup-check', 'Running the first-time setup…', () => runSetupCheck($, true)) }}>{tint(Text, 'Yes, run setup', { active: true })}</Button>
          <Button key="setup:walk-no" plain hotkey={armed ? 'n' : undefined} onPress={() => { check = NO_CHECK; void bump($) }}>{tint(Text, 'No')}</Button>
        </Box>
      )}
      <Box key="setup:login-message"><Text wrap="wrap">{login.message}</Text></Box>
      {login.confirm && <Box key="setup:login-confirm" flexDirection="row" flexWrap="wrap" gap={2}>
        <Text color="warning" wrap="wrap">Sign in to Dev Tunnels? A terminal and browser may open. This signs in your local Dev Tunnels account.</Text>
        <Button key="setup:login-yes" plain hotkey={armed ? 'y' : undefined} onPress={() => { void runLogin($, false) }}>{tint(Text, 'Sign in', { active: true })}</Button>
        <Button key="setup:login-no" plain hotkey={armed ? 'n' : undefined} onPress={() => { void cancelLogin($) }}>{tint(Text, 'Cancel')}</Button>
      </Box>}
      <Text> </Text>
      {!login.confirm && <Box flexDirection="row" flexWrap="wrap" gap={4}>
        <Button key="setup:save" plain hotkey={letter('s')} variant="primary" onPress={() => { void saveSetup($) }}>{tint(Text, 'Save', { active: true })}</Button>
        <Button key="setup:clear" plain hotkey={letter('d')} onPress={() => { if (login.confirm) return; check = NO_CHECK; void bump($, { confirmClear: true, result: null }) }}>{tint(Text, 'Clear saved')}</Button>
        <Button key="setup:run" plain hotkey={letter('r')} onPress={() => { if (login.confirm) return; check = { confirm: true, walkConfirm: false, out: null, walk: null }; void bump($, { confirmClear: false, result: null }) }}>{tint(Text, 'Setup check')}</Button>
        <Button key="setup:walk-run" plain hotkey={letter('w')} onPress={() => { if (login.confirm) return; check = { confirm: false, walkConfirm: true, out: null, walk: null }; void bump($, { confirmClear: false, result: null }) }}>{tint(Text, 'First-time setup')}</Button>
        <Button key="setup:login" plain hotkey={letter('t')} onPress={() => { void requestLogin($) }}>{tint(Text, 'Sign in to Dev Tunnels')}</Button>
        <Button key="setup:login-status" plain hotkey={letter('f')} onPress={() => { void runLogin($, true) }}>{tint(Text, 'Refresh status')}</Button>
        {cancel}
      </Box>}
    </Box>
  )
}
