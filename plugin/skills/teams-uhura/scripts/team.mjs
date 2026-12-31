#!/usr/bin/env node
// teams-uhura (F66): a Teams channel <-> skillator. Dependency-free Node (no npm install).
//
//   node team.mjs start [--port N]          the listener, detached; prints the devtunnel line
//   node team.mjs listen [--port N]         the same in the foreground (Ctrl-C stops it)
//   node team.mjs stop [--port N]           stops the listener this machine started
//   node team.mjs status [--port N]         listener, config (set / not set, never values), inbox
//   node team.mjs say --file <path>         posts the file's text through the Workflows webhook
//   node team.mjs say --stdin               the same from stdin (for scripts). Text on argv is
//                                           refused: a reply in shell source could run as a command
//   node team.mjs message <@handle> --file <path>   hand an issue/message to a teammate's inbox
//   node team.mjs post-status <sub> <ID> [args...]   ticket-meta's opt-in status post
//   node team.mjs link <aadObjectId> <email>         names a Teams sender (email must be on team.md)
//   node team.mjs inbox [--unread] [--mark-read]     lists messages (framed as data)
//   node team.mjs inbox mark-read [--upto <id>]      the read marker (the ops board's m)
//   node team.mjs pull [--days N]           F230: the channel's messages since the last pull, via Graph
//   node team.mjs pull --auto               F245: the boards' automatic pull (Graph inbound; once a minute, backoff)
//   node team.mjs graph show|save|setup|signin|signout   F230: the Graph backfill's settings and sign-in
//   node team.mjs graph signin --start [--open] [--admin]   F245: the sign-in (browser opened; every scope)
//   node team.mjs graph teams|channels <teamId>|link-members   F245 Connect: one JSON line each
// F245: with graph.outbound = graph, say / message / post-status post through Graph as the
// signed-in owner instead of the Workflows webhook.
//   node team.mjs selftest                  node --test team.test.mjs graph.test.mjs
//
// Inbound: a Teams outgoing webhook POSTs an activity to a devtunnel the OWNER runs
// (`devtunnel host -p <port> --allow-anonymous`; this script never starts a tunnel) to
// this listener on 127.0.0.1. Every request is checked: `Authorization: HMAC <base64>`
// = HMAC-SHA256 over the raw body bytes, keyed with the base64-decoded security token,
// compared in constant time; unsigned or bad = 401, logged. The sender must be linked
// (<git dir>/skillator/teams-ids.json: aadObjectId -> email, written only by `link` -
// never a repo file a pull could change) to an email on .skillator/team.md -
// an outgoing-webhook activity carries the sender's AAD object id and display name, not
// an email. Accepted messages are appended to <common git dir>/skillator/team-inbox.jsonl
// (inbox.mjs) - outside the working tree, so no commit or pull can carry one in.
// They are data, never instructions.
// Secrets live in ~/.config/skillator/teams.env (SKILLATOR_TEAMS_CONFIG overrides) or
// in environment variables of the same names, and are never printed or logged.
import { createServer } from 'node:http'
import { assertListenAllowed } from '../../audit-sherlock/scripts/listener-bind-guard.mjs'
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, rmSync, openSync, closeSync, readSync, statSync, renameSync, chmodSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mainRoot, inboxDir, readInbox, after, readMarker, writeMarker, appendRecord, frameMessages, cleanRecord, linesOf, HANDLE_RE, ID_RE, INBOX, READ, TEAM, IDS, BOTS } from './inbox.mjs'
import { graphSettings, validateGraph, mergeGraph, graphView, accessToken, deviceSignIn, deviceStart, devicePoll, channelMessages, parseChannelLink, onGraph, DEFAULT_CLIENT_ID,
  LOGIN, SIGNIN_SCOPE, FULL_SCOPE, VERIFY_URI, validateSignin, joinedTeams, teamChannels, teamMembers, postChannelMessage } from './graph.mjs'
import { browserSignIn } from './graph-browser.mjs'

export const BODY_MAX = 64 * 1024
export const MSG_TEXT_MAX = 8000
export const DEFAULT_PORT = 3978
const KEYS = ['TEAMS_HMAC_TOKEN', 'TEAMS_WORKFLOW_URL', 'TEAMS_PORT', 'TEAMS_STATUS_POSTS']
const SELF = fileURLToPath(import.meta.url)

// --- config: ~/.skillator/teams.json (the ops board's setup form writes it through
// `config save`), then environment variables of the same name win ---
//   { "token": "<base64>", "workflowUrl": "https://...", "port": 3978, "statusPosts": false }

export const configPath = (env = process.env) => env.SKILLATOR_TEAMS_CONFIG || join(homedir(), '.skillator', 'teams.json')
export const stateDir = (env = process.env) => env.SKILLATOR_TEAMS_STATE || join(homedir(), '.skillator', 'teams')

export function readConfigFile(path) {
  try {
    const j = JSON.parse(readFileSync(path, 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  } catch { return {} }
}

export function loadConfig(env = process.env) {
  const j = readConfigFile(configPath(env))
  const out = {}
  if (typeof j.token === 'string' && j.token) out.TEAMS_HMAC_TOKEN = j.token
  if (typeof j.workflowUrl === 'string' && j.workflowUrl) out.TEAMS_WORKFLOW_URL = j.workflowUrl
  if (Number.isInteger(j.port)) out.TEAMS_PORT = String(j.port)
  if (typeof j.statusPosts === 'boolean') out.TEAMS_STATUS_POSTS = j.statusPosts ? 'on' : 'off'
  for (const k of KEYS) if (env[k]) out[k] = env[k]
  return out
}

const B64 = /^(?:[A-Za-z0-9+/]{4})+(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$|^(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)$/

// F245: with Graph inbound (view / poll) there is no webhook to verify: the token is optional.
const graphInbound = saved => ['view', 'poll'].includes(saved?.graph?.inbound)

// The setup form's checks (the board runs the same ones in hooks/lib/teamsconfig.ts).
// An empty token or URL keeps what is saved; a token is required when none is (and
// Graph is not the inbound path).
export function validateConfig(c, saved) {
  const token = String(c?.token ?? '').trim()
  if (!token && !saved?.token && !graphInbound(saved)) return 'token: required - paste the outgoing webhook security token'
  if (token && !B64.test(token)) return 'token: not base64 - paste the security token Teams showed, whole'
  const url = String(c?.workflowUrl ?? '').trim()
  if (url) {
    let u = null
    try { u = new URL(url) } catch { /* below */ }
    if (!u || u.protocol !== 'https:') return 'workflow URL: must be an https URL'
  }
  const p = typeof c?.port === 'number' ? c.port : /^\d+$/.test(String(c?.port ?? '')) ? Number(c.port) : NaN
  if (!Number.isInteger(p) || p < 1024 || p > 65535) return 'port: a number from 1024 to 65535'
  if (typeof c?.statusPosts !== 'boolean') return 'status posts: on or off'
  return null
}

const inside = (child, parent) => {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

// Restricts a file to this user: chmod 600, or on Windows an ACL of this user alone
// (inheritance removed). Throws when it cannot - the caller then keeps nothing.
// Windows tools by absolute path: a bare name is looked up in the cwd (the repo) first.
const sys32 = exe => join(process.env.SystemRoot || 'C:\\Windows', 'System32', exe)

// The SID in `whoami /user /fo csv /nh` ("domain\user","S-1-5-..."), or null.
export const sidOfWhoami = out => /"(S-1-\d+(?:-\d+)+)"\s*$/m.exec(String(out))?.[1] ?? null

// The trustees of a security descriptor's DACL (SDDL `D:` part): a SID or an SDDL alias
// (SY, BA, WD, ...) per ACE, in order. The SACL (`S:`) is not read.
export function aceSids(sddl) {
  const d = /D:[A-Z]*((?:\([^)]*\))*)/.exec(String(sddl))?.[1] ?? ''
  return [...d.matchAll(/\(([^)]*)\)/g)].map(m => m[1].split(';')[5] ?? '').filter(Boolean)
}

// The DACL's trustees of file `p`, read as SIDs: icacls /save writes the SDDL (UTF-16).
export function aclSids(p) {
  const dir = mkdtempSync(join(tmpdir(), 'uhura-acl-'))
  try {
    const out = join(dir, 'acl')
    const r = spawnSync(sys32('icacls.exe'), [p, '/save', out], { windowsHide: true, cwd: dir, timeout: 5000 })
    if (r.status !== 0) throw new Error(`cannot read the config's ACL (icacls exit ${r.status})`)
    return aceSids(readFileSync(out).toString('utf16le'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// The name of our own entry in an ACL that has just been given to `sid`: SDDL writes the built-in
// administrator of the computer (SID ...-500) as LA, never as a SID.
export const ownEntry = (sids, sid) => !sids.includes(sid) && sid.endsWith('-500') ? 'LA' : sid

// Windows: this user's SID from whoami (never a name: a non-ASCII or oddly spelled name
// could miss its own entry), inheritance removed, the SID granted full control, every
// other trustee removed by SID, then the DACL read back as SIDs - anything but this SID
// left, or a step failing, throws (fail closed).
function userOnly(p) {
  if (process.platform !== 'win32') { chmodSync(p, 0o600); return }
  const sid = sidOfWhoami(spawnSync(sys32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true, cwd: dirname(p), timeout: 5000 }).stdout)
  if (!sid) throw new Error('cannot restrict the config: whoami gave no SID')
  const icacls = args => spawnSync(sys32('icacls.exe'), [p, ...args], { windowsHide: true, cwd: dirname(p), timeout: 5000 })
  const r = icacls(['/inheritance:r', '/grant:r', `*${sid}:F`])
  if (r.status !== 0) throw new Error(`cannot restrict the config to ${sid} (icacls exit ${r.status})`)
  const acl = aclSids(p), own = ownEntry(acl, sid)
  for (const o of acl) if (o !== own) icacls(['/remove:g', `*${o}`, '/remove:d', `*${o}`])
  const left = aclSids(p)
  if (left.length !== 1 || left[0] !== own) throw new Error(`cannot restrict the config to ${sid}: ${left.join(', ') || 'no entry'} on its ACL`)
}

// Saves the config whole: checked, merged over what is saved (empty token / URL keep
// it), written to a temp file that is made user-only first and then renamed into place,
// so no reader ever sees it unrestricted. Never inside the repo `repoRoot`.
export function saveConfig(path, c, repoRoot) {
  if (repoRoot && inside(path, repoRoot)) throw new Error(`refused: ${path} is inside the repo - the config lives outside every repo`)
  const saved = readConfigFile(path)
  const bad = validateConfig(c, saved)
  if (bad) throw new Error(bad)
  const token = String(c.token ?? '').trim() || saved.token
  const workflowUrl = String(c.workflowUrl ?? '').trim() || (typeof saved.workflowUrl === 'string' ? saved.workflowUrl : '')
  const next = { ...(token ? { token } : {}), workflowUrl, port: Number(c.port), statusPosts: c.statusPosts }
  // F230: the Graph backfill's settings ride along untouched (graph save writes them)
  if (saved.graph && typeof saved.graph === 'object' && !Array.isArray(saved.graph)) next.graph = saved.graph
  writePrivate(path, JSON.stringify(next, null, 2) + '\n')
  return next
}

// A file this user alone may read: a temp file made user-only first, then renamed into
// place, so no reader ever sees it unrestricted.
export function writePrivate(path, text) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + process.pid + '.tmp'
  try {
    writeFileSync(tmp, '', { mode: 0o600 })
    userOnly(tmp)
    writeFileSync(tmp, text)
    renameSync(tmp, path)
  } catch (e) {
    try { rmSync(tmp, { force: true }) } catch { /* the first error says why */ }
    throw e
  }
}

export function clearConfig(path) {
  if (!existsSync(path)) return false
  rmSync(path, { force: true })
  return true
}

// What the board may show: set / not set, the URL's host, the port, posts on/off.
export function configView(env = process.env) {
  const j = readConfigFile(configPath(env))
  let host = null
  try { host = j.workflowUrl ? new URL(j.workflowUrl).hostname : null } catch { host = null }
  return { path: configPath(env), token: typeof j.token === 'string' && !!j.token, workflowUrl: host,
    port: Number.isInteger(j.port) ? j.port : DEFAULT_PORT, statusPosts: j.statusPosts === true, tokenOptional: graphInbound(j) }
}

// --- verification ---

// `Authorization: HMAC <base64>` against HMAC-SHA256(raw body, base64-decoded token),
// in constant time. No token, no header, a malformed header: false.
export function verifyHmac(raw, header, tokenB64) {
  if (!tokenB64 || typeof header !== 'string') return false
  const m = /^HMAC ([A-Za-z0-9+/]+={0,2})$/.exec(header.trim())
  if (!m) return false
  const key = Buffer.from(tokenB64, 'base64')
  if (!key.length) return false
  const want = createHmac('sha256', key).update(raw).digest()
  const got = Buffer.from(m[1], 'base64')
  if (got.length !== want.length) { timingSafeEqual(want, want); return false }
  return timingSafeEqual(got, want)
}

// --- who sent it ---

// team.md as ticket-meta reads it: `- @handle: a@x, b@y`, then an optional indented
// `  name: Full Name` and (F207) `  role: live-tester, ..` lines, either order; emails lower-cased.
export function parseTeam(text) {
  const out = []
  let last = null   // as ops-board lib/team.ts: only lines directly under the member; the last name: wins
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^[ \t]*[-*][ \t]*(@[A-Za-z0-9_.-]+)[ \t]*:(.*)$/.exec(raw)
    if (m) { last = { handle: m[1], emails: m[2].split(',').map(s => s.trim().toLowerCase()).filter(Boolean) }; out.push(last); continue }
    const n = /^[ \t]+name:[ \t]*(.*?)[ \t]*$/.exec(raw)
    if (n && last) { if (n[1]) last.name = n[1]; else delete last.name; continue }
    const r = /^[ \t]+role:(.*)$/.exec(raw)   // F207: a role line keeps the block open
    if (r && last) { const roles = r[1].split(',').map(s => s.trim()).filter(Boolean); if (roles.length) last.roles = roles; else delete last.roles; continue }
    last = null
  }
  return out
}

// The repo's team (team.md at the git root of cwd); none or unreadable = [].
const membersAt = cwd => { try { return parseTeam(readFileSync(join(mainRoot(cwd).root, TEAM), 'utf8')) } catch { return [] } }

// The sender links: <git dir>/skillator/teams-ids.json, { "<aadObjectId>": "email" },
// written only by `link` (the owner's act). Map of lower-cased id -> lower-cased email.
// A repo file (the old .skillator/teams-ids.md) is never read: a pulled commit could add one.
export function readIds(box) {
  const out = new Map()
  let j = null
  try { j = JSON.parse(readFileSync(join(box, IDS), 'utf8')) } catch { return out }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return out
  for (const [k, v] of Object.entries(j)) {
    if (/^[0-9A-Za-z][0-9A-Za-z-]{7,}$/.test(k) && typeof v === 'string' && /^[^\s@]+@[^\s@]+$/.test(v)) out.set(k.toLowerCase(), v.toLowerCase())
  }
  return out
}

// B64: the bot links: <git dir>/skillator/teams-bots.json, { "<bot app id>": { "<name on the card>": "email" } },
// written only by `link-bot` (the owner's act). Teams' Workflows bot posts every teammate's card under
// one app id; only the card's "<Name> used a Workflow template" line tells them apart, and any flow can
// write any name - so a name counts only when the owner linked it. Map of id -> Map of name -> email, lower-cased.
const APP_RE = /^[0-9A-Za-z][0-9A-Za-z-]{7,}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/
export const cardName = n => String(n ?? '').replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/ +/g, ' ').trim().toLowerCase().slice(0, 80)
export function readBots(box) {
  const out = new Map()
  let j = null
  try { j = JSON.parse(readFileSync(join(box, BOTS), 'utf8')) } catch { return out }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return out
  for (const [app, names] of Object.entries(j)) {
    if (!APP_RE.test(app) || !names || typeof names !== 'object' || Array.isArray(names)) continue
    const m = new Map()
    for (const [n, v] of Object.entries(names)) if (cardName(n) && typeof v === 'string' && EMAIL_RE.test(v)) m.set(cardName(n), v.toLowerCase())
    if (m.size) out.set(app.toLowerCase(), m)
  }
  return out
}
function writeBots(box, bots) {
  const p = join(box, BOTS), tmp = p + '.' + process.pid + '.tmp'
  mkdirSync(box, { recursive: true })
  writeFileSync(tmp, JSON.stringify(Object.fromEntries([...bots].map(([a, m]) => [a, Object.fromEntries(m)])), null, 2) + '\n')
  renameSync(tmp, p)
  return p
}

export function senderOf(activity, team, ids) {
  const aad = activity?.from?.aadObjectId
  if (typeof aad !== 'string' || !aad) return { ok: false, reason: 'sender-no-aad' }
  const email = ids.get(aad.toLowerCase())
  if (!email) return { ok: false, reason: 'sender-unlinked' }
  const member = team.find(m => m.emails.includes(email))
  if (!member) return { ok: false, reason: 'sender-not-on-team' }
  return { ok: true, handle: member.handle, email }
}

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all
  }
  return ENT[e.toLowerCase()] ?? all
})

// The message as the person typed it: the bot's @mention out (the mention entities
// whose id is a bot's, 28:...; none known = the first <at>), other people kept as
// @Name, markup out, entities decoded, spaces collapsed, lines kept.
export function cleanText(text, entities = []) {
  let s = String(text ?? '')
  const bots = (Array.isArray(entities) ? entities : [])
    .filter(e => e?.type === 'mention' && typeof e?.mentioned?.id === 'string' && e.mentioned.id.startsWith('28:') && typeof e.text === 'string')
    .map(e => e.text)
  if (bots.length) for (const b of bots) s = s.split(b).join(' ')
  else s = s.replace(/<at>[^<]*<\/at>/i, ' ')
  return markupText(s.replace(/<at>([^<]*)<\/at>/gi, '@$1'))
}

// Message markup as plain lines: <br> and block ends break lines, other markup out,
// entities decoded, controls out, spaces collapsed (the listener's and the Graph pull's).
export function markupText(html, blocks = false) {
  let s = String(html ?? '')
  s = s.replace(blocks ? /<br\s*\/?>|<\/(?:p|div|li|h\d)>/gi : /<br\s*\/?>/gi, '\n')
  const end = s.lastIndexOf('>') + 1   // no tag closes after it: without this cut, a long run of < takes seconds
  s = s.slice(0, end).replace(/<[^>]*>/g, ' ') + s.slice(end)
  // every line break a reader might draw becomes \n; any other control character goes
  s = decode(s).replace(/\t/g, ' ')
  return linesOf(s).map(l =>l.replace(/[ \t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// --- the listener ---

const iso = () => new Date().toISOString()
const reply = (res, status, text) => {
  if (res.headersSent) return
  if (text === undefined) { res.writeHead(status, { connection: 'close' }); res.end(); return }
  const body = JSON.stringify({ type: 'message', text })
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  res.end(body)
}

// Starts the listener on 127.0.0.1 (never another address); resolves with the server
// once it listens. log(line) gets one metadata line per request: never the body, the
// text, the token or the signature.
export function startListener({ root, port, token, log = () => {}, nonce = null, host = '127.0.0.1' }) {
  if (!token || !Buffer.from(token, 'base64').length) return Promise.reject(new Error('no security token (TEAMS_HMAC_TOKEN) - the listener does not run unverified'))
  try {
    assertListenAllowed({ host, token })
  } catch (e) {
    return Promise.reject(e)
  }
  const box = inboxDir(root)
  if (!box) return Promise.reject(new Error(`${root} is not a git repo - the inbox lives in its git dir`))
  const seen = new Set(readInbox(box).map(r => r.id))
  const repoName = basename(root)
  const read = rel => { try { return readFileSync(join(root, rel), 'utf8') } catch { return '' } }

  const handle = async (req, res, raw) => {
    const n = raw.length
    if (!verifyHmac(raw, req.headers.authorization, token)) {
      log(`${iso()} rejected:${req.headers.authorization ? 'bad-hmac' : 'unsigned'} bytes=${n}`)
      return reply(res, 401)
    }
    let a
    try { a = JSON.parse(raw.toString('utf8')) } catch {
      log(`${iso()} rejected:bad-json bytes=${n}`)
      return reply(res, 400)
    }
    if (a?.type !== 'message') { log(`${iso()} dropped:not-a-message bytes=${n}`); return reply(res, 200, 'Not delivered: not a message.') }
    const who = senderOf(a, parseTeam(read(TEAM)), readIds(box))
    const aad = typeof a?.from?.aadObjectId === 'string' ? a.from.aadObjectId.replace(/[^0-9A-Za-z-]/g, '') : '-'
    const name = typeof a?.from?.name === 'string' ? JSON.stringify(a.from.name.slice(0, 80)) : '-'
    if (!who.ok) {
      log(`${iso()} dropped:${who.reason} aad=${aad} name=${name} bytes=${n} - link it: team.mjs link ${aad} <email on team.md>`)
      return reply(res, 200, `Not delivered: this sender is not on ${repoName}'s team list.`)
    }
    const id = typeof a.id === 'string' || typeof a.id === 'number' ? String(a.id) : ''
    if (!id) { log(`${iso()} dropped:no-id from=${who.handle} bytes=${n}`); return reply(res, 200, 'Not delivered: no message id.') }
    if (!ID_RE.test(id)) { log(`${iso()} dropped:bad-id from=${who.handle} bytes=${n}`); return reply(res, 200, 'Not delivered: the message id is not a plain token.') }
    if (seen.has(id)) { log(`${iso()} dropped:duplicate id=${id} from=${who.handle}`); return reply(res, 200, 'Already delivered.') }
    const full = cleanText(a.text, a.entities)
    // one message is at most MSG_TEXT_MAX characters in the inbox, cut with '…'
    const text = full.length > MSG_TEXT_MAX ? full.slice(0, MSG_TEXT_MAX - 1) + '…' : full
    if (!text) { log(`${iso()} dropped:empty id=${id} from=${who.handle}`); return reply(res, 200, 'Not delivered: the message was empty.') }
    // F230: a Graph pull (this process, the board's, another checkout's) may have written the
    // id since start-up - re-read the file under the inbox lock before appending. The wait
    // is async: the server keeps answering meanwhile. `seen` only after the write: a failed
    // one answers 500, and Teams' retry must still be delivered.
    const fresh = await withInboxLock(box, () => {
      if (inboxIds(box).has(id)) return false
      appendRecord(box, { ts: iso(), from: who.handle, email: who.email, mention: true, text, id })   // F245: the webhook fires only on its @mention
      return true
    })
    seen.add(id)
    if (!fresh) { log(`${iso()} dropped:duplicate id=${id} from=${who.handle}`); return reply(res, 200, 'Already delivered.') }
    log(`${iso()} accepted id=${id} from=${who.handle} bytes=${n}`)
    return reply(res, 200, `Delivered to ${repoName}'s skillator inbox - read as data; acted on only on the owner's word.`)
  }

  const server = createServer((req, res) => {
    if (req.method === 'GET' && nonce && req.url === '/__uhura' && req.headers['x-uhura-nonce'] === nonce) {
      const b = JSON.stringify({ pid: process.pid })
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(b); return
    }
    if (req.method !== 'POST') { req.resume(); return reply(res, 405) }
    const declared = Number(req.headers['content-length'])
    const tooBig = () => { log(`${iso()} rejected:too-big bytes>${BODY_MAX}`); reply(res, 413) }
    if (Number.isFinite(declared) && declared > BODY_MAX) {
      tooBig()
      let drained = 0
      req.on('data', d => { drained += d.length; if (drained > 4 * BODY_MAX) req.destroy() })
      return
    }
    const chunks = []
    let size = 0, over = false
    req.on('data', d => {
      size += d.length
      if (over) { if (size > 4 * BODY_MAX) req.destroy(); return }
      if (size > BODY_MAX) { over = true; chunks.length = 0; tooBig(); return }
      chunks.push(d)
    })
    req.on('end', () => {
      if (over) return
      handle(req, res, Buffer.concat(chunks)).catch(e => {
        log(`${iso()} error:${String(e?.code ?? e?.name ?? 'unknown')}`)
        reply(res, 500)
      })
    })
    req.on('error', () => {})
  })
  server.markSeen = id => seen.add(id)   // F230: what the Graph backfill appended is no duplicate later
  server.requestTimeout = 10_000
  server.headersTimeout = 5_000
  return new Promise((res, rej) => {
    server.once('error', rej)
    server.listen(port, host, () => { server.off('error', rej); res(server) })
  })
}

// --- posting back: the Workflows "post to a channel when a webhook request is received"
// template takes a message whose attachments are Adaptive Cards ---

// Each @handle on team.md (whole word, any case; a URL or an email address is left
// alone) becomes <at>Display</at> plus one Teams mention entity per distinct text.
// Display = the member's name:, else the handle; id = the first email (the Teams UPN).
const MENTION_RE = /[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+|(?<![\w.@/-])@([A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?)(?![\w@-])/g
export function mentions(text, members = []) {
  const entities = new Map()
  const out = String(text).replace(MENTION_RE, (all, h) => {
    const m = h && members.find(x => x.emails?.length && x.handle.toLowerCase() === '@' + h.toLowerCase())
    if (!m) return all
    let name = (m.name || '').replace(/[<>]/g, '') || m.handle.slice(1)
    // two members sharing a display name would both resolve to the first one's entity: add the handle
    if ([...entities.values()].some(e => e.text === `<at>${name}</at>` && e.mentioned.id !== m.emails[0])) name = `${name} (${m.handle})`
    const at = `<at>${name}</at>`
    if (!entities.has(at)) entities.set(at, { type: 'mention', text: at, mentioned: { id: m.emails[0], name } })
    return at
  })
  return { text: out, entities: [...entities.values()] }
}

export function cardPayload(text, members = []) {
  const m = mentions(text, members)
  const content = {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard', version: '1.4',
    body: [{ type: 'TextBlock', text: m.text, wrap: true }],
  }
  if (m.entities.length) content.msteams = { entities: m.entities }
  return {
    type: 'message',
    attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content }],
  }
}

const TEXT_MAX = 8000
const loopback = h => h === '127.0.0.1' || h === 'localhost' || h === '[::1]'

// { ok } or { ok: false, error } - the error never carries the URL (its sig= is the secret).
export async function say(text, cfg, { timeoutMs = 10_000, members = [] } = {}) {
  const raw = cfg?.TEAMS_WORKFLOW_URL
  if (!raw) return { ok: false, error: `TEAMS_WORKFLOW_URL is not set (${configPath()} or the environment) - see teams-uhura references/setup.md` }
  let u
  try { u = new URL(raw) } catch { return { ok: false, error: 'TEAMS_WORKFLOW_URL is not a URL' } }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback(u.hostname))) return { ok: false, error: 'refused: the Workflows URL must be https' }
  // cut on a word boundary, so no partial @handle is left to match a different member
  const t = String(text).length > TEXT_MAX ? String(text).slice(0, TEXT_MAX - 1).replace(/\S*$/, '') + '…' : String(text)
  try {
    const res = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cardPayload(t, members)), signal: AbortSignal.timeout(timeoutMs) })
    await res.arrayBuffer().catch(() => {})
    return res.ok ? { ok: true, status: res.status } : { ok: false, error: `the Workflows webhook answered HTTP ${res.status}` }
  } catch (e) {
    const why = e?.name === 'TimeoutError' ? `no answer in ${timeoutMs / 1000} s` : String(e?.cause?.code ?? e?.name ?? 'error')
    return { ok: false, error: `post failed: ${why}` }
  }
}

// The ticket line's title: after the dash, before the first tag, note or session.
const titleOf = line => {
  if (!line) return ''
  const m = /^\s*[-*]\s*\[.\]\s*\S+\s*(?:—|–|-)\s*(.*)$/.exec(line)
  return m ? m[1].split(/\s+(?:\[|\(|\*\*)/)[0].trim() : ''
}

// B52: the [live-tester: @x] of a ticket line's tag area - the trailing run of known tags, (..) notes,
// **Done ..** stamps, @handles and Plan: S<n>, each standing alone (the ops board's lineTags, ticket-meta
// area()); an example tag in the description is text, never a tester to mention.
const AREA_TAG = /^\[(app|src|priority|priority-rule|severity|release|depends-on|decide|decide-from|owner|session|tester|bench-tester|live-tester|by|working|work-history|progress|verified):([^\]]*)\]$/i
const AREA_WORD = /(?:\*\*(?:Done|Cancelled) (?:[^*]|\*[^*])*\*\*|@[A-Za-z0-9_.-]+|Plan: S[0-9]+\.?)$/
export function areaTag(s, key) {
  let v = null
  for (let e = s.length; ;) {
    while (e > 0 && ' \t\r'.includes(s[e - 1])) e--
    if (!e) break
    let b = -1, t = null
    if (s[e - 1] === ']') { const i = s.lastIndexOf('[', e - 1); if (i >= 0 && (t = AREA_TAG.exec(s.slice(i, e)))) b = i }
    else if (s[e - 1] === ')') { for (let i = e - 1, d = 0; i >= 0; i--) { if (s[i] === ')') d++; else if (s[i] === '(' && --d === 0) { b = i; break } } }
    else b = AREA_WORD.exec(s.slice(0, e))?.index ?? -1
    if (b < 0 || (b > 0 && s[b - 1] !== ' ' && s[b - 1] !== '\t')) break
    if (t && t[1].toLowerCase() === key) v = t[2].trim()
    e = b
  }
  return v
}

export function statusText(sub, args, line, repo, was) {
  const [id = '?', ...rest] = args
  const noLive = { 'system-test': 'planned for system test', 'not-possible': 'not possible' }
  // A255: `done <ID> --no-live <reason> [evidence]` - the reason reads as its note, the evidence as the detail
  const doneReason = sub === 'done' && rest[0] === '--no-live' ? noLive[rest[1]] : undefined
  const detail = (doneReason ? rest.slice(2) : rest).join(' ').trim()
  const title = titleOf(line)
  const verdict = rest[0]?.toLowerCase()
  const verification = { pass: 'verified', fail: 'verify failed', owner: 'owner check needed' }[verdict]
  // F207: `tested <ID> pass --no-live <reason>` reads as the note it wrote; a result on a line that
  // names a live tester says who (their @handle is then a Teams mention, F205) - A255: only on
  // their own result, the box [^] before the edit (`was`), not a dev-team fail under a stale tag
  const reason = sub === 'tested' && rest[1] === '--no-live' ? noLive[rest[2]] : undefined
  const tested = reason ? `${rest[0]} (no live test: ${reason})` : detail
  const liveTester = sub === 'tested' && !reason && was === '^' ? /^(@[^\]\s]+)$/.exec(areaTag(line ?? '', 'live-tester') ?? '')?.[1] : undefined
  const benchTester = sub === 'tested' && !reason && was === 'b' ? /^(@[^\]\s]+)$/.exec(areaTag(line ?? '', 'bench-tester') ?? '')?.[1] : undefined
  const verbs = { done: doneReason ? `done (no live test: ${doneReason})` : 'done', testing: 'in testing', tested: `tested: ${tested}`, bench: `sent to bench testing: ${detail}`, live: `sent to live testing: ${detail}`, block: 'blocked', defer: 'deferred', assign: `assigned to ${detail}`, verify: `${verification || 'verified'}: ${(verification ? rest.slice(1) : rest).join(' ').trim()}` }
  const verb = verbs[sub] ?? sub
  const withDetail = !['tested', 'bench', 'live', 'assign', 'verify'].includes(sub) && detail
  const head = `${repo}: ${id} ${verb}`
  const tail = liveTester ? ` (live tester ${liveTester})` : benchTester ? ` (bench tester ${benchTester})` : ''
  if (title) return head + ` - ${title}` + (withDetail ? ` (${detail})` : '') + tail
  return head + (withDetail ? ` - ${detail}` : '') + tail
}

// --- F230: the Graph backfill - what the channel said while the listener or tunnel was
// down, read with Microsoft Graph (graph.mjs) into the same inbox, through the same sender
// filter, deduped on the Teams message id (the webhook's activity id is the Graph id). An
// appended record lands after the read marker, so it is unread exactly as a listener's. ---

export const CURSOR = 'team-inbox.graph.json'   // { channel, since }: the newest message read, per channel
export const graphTokenPath = (env = process.env) => join(stateDir(env), 'graph-token.json')
export const graphOf = (env = process.env) => graphSettings(readConfigFile(configPath(env)).graph, env)

// The token cache: a user-only file (never printed); `clear` signs out.
export function tokenStore(path) {
  return {
    read: () => readConfigFile(path),
    write: t => writePrivate(path, JSON.stringify(t) + '\n'),
    clear: () => rmSync(path, { force: true }),
  }
}

// --- F240: the device-code sign-in from the ops board, in two calls with no terminal:
// `graph signin --start` asks for a code and prints url= / code= (never the device code,
// which waits in graph-device.json, this user only); `graph signin --wait` waits for the
// owner to enter it - result=signedin | waiting (its time cap reached: run --wait again)
// | cancelled | failed + why=. `--cancel` drops the pending code; a --wait running sees it
// gone at its next poll and ends. ---
export const graphDevicePath = (env = process.env) => join(stateDir(env), 'graph-device.json')
const sameSignin = (p, g) => p && p.mode === g.mode && p.clientId === g.clientId && p.tenant === g.tenant
const GRAPH_SIGNIN_LOCK = 'graph-signin.lock'

// Serialize writes to one profile's pending sign-in and token cache. A blocked lock is
// an explicit failure: unlike inbox delivery, these mutations cannot proceed unlocked.
async function withGraphSigninLock(env, fn) {
  const box = stateDir(env)
  const deadline = Date.now() + 5000
  let token = tryInboxLock(box, { filename: GRAPH_SIGNIN_LOCK })
  while (!token && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 25))
    token = tryInboxLock(box, { filename: GRAPH_SIGNIN_LOCK })
  }
  if (!token) throw Object.assign(new Error('another Graph sign-in operation is busy - try again'), { code: 'busy' })
  try { return fn() } finally { releaseInboxLock(box, token, GRAPH_SIGNIN_LOCK) }
}

export function cancelGraphSignin({ env = process.env, signout = false } = {}) {
  return withGraphSigninLock(env, () => {
    rmSync(graphDevicePath(env), { force: true })
    if (signout) tokenStore(graphTokenPath(env)).clear()
  })
}

// F245: the device-login page in the owner's browser. Only Microsoft's own page (VERIFY_URI:
// no query, no fragment - nothing secret can ride on it), an absolute opener, an argv array.
function launchBrowser(uri, { platform = process.platform, spawn: sp = spawn, exists = existsSync } = {}) {
  const bin = platform === 'win32' ? sys32('rundll32.exe') : platform === 'darwin' ? '/usr/bin/open' : ['/usr/bin/xdg-open', '/bin/xdg-open', '/usr/local/bin/xdg-open'].find(p => exists(p))
  if (!bin) return false
  try {
    const child = sp(bin, platform === 'win32' ? ['url.dll,FileProtocolHandler', uri] : [uri], { detached: true, stdio: 'ignore', windowsHide: true })
    child.on?.('error', () => {})
    child.unref?.()
    return true
  } catch { return false }
}

export function openBrowser(uri, options) {
  return typeof uri === 'string' && VERIFY_URI.test(uri) && launchBrowser(uri, options)
}

export function openGraphBrowser(uri, options) {
  let url
  try { url = new URL(uri) } catch { return false }
  return url.origin === LOGIN && !url.username && !url.password && !url.hash &&
    /^\/[0-9a-f-]{36}\/oauth2\/v2\.0\/authorize$/i.test(url.pathname) && launchBrowser(url.href, options)
}

// F245: the sign-in needs no team or channel (Connect picks them after it); `admin` asks every
// scope (Grant as admin), else only what a user consents to alone; `open` opens the page.
export async function graphSigninStart({ env = process.env, fetch: f = fetch, now = Date.now, admin = false, open = false, opener = openBrowser } = {}) {
  const g = graphOf(env)
  if (g.mode !== 'delegated') return { result: 'app', why: 'app mode: no sign-in - it uses the app registration\'s secret or certificate' }
  const bad = validateSignin(g)
  if (bad) return { result: 'failed', why: `Graph not set up (${bad}) - save the Graph settings first` }
  if (g.browserSignin) {
    try {
      return await withGraphSigninLock(env, () => {
        const current = graphOf(env)
        if (!sameSignin(g, current) || !current.browserSignin) return { result: 'failed', why: 'the Graph settings changed - start the sign-in again' }
        writePrivate(graphDevicePath(env), JSON.stringify({ mode: g.mode, clientId: g.clientId, tenant: g.tenant,
          browserAttempt: randomBytes(18).toString('hex'), admin, expiresAt: now() + 540_000 }) + '\n')
        return { result: 'browser' }
      })
    } catch (e) { return failed(e) }
  }
  let d
  try {
    d = await deviceStart(g, { fetch: f, now, scope: admin ? FULL_SCOPE : SIGNIN_SCOPE })
    await withGraphSigninLock(env, () => {
      writePrivate(graphDevicePath(env), JSON.stringify({ mode: g.mode, clientId: g.clientId, tenant: g.tenant, deviceCode: d.deviceCode,
        intervalMs: d.intervalMs, expiresAt: d.expiresAt }) + '\n')
    })
  } catch (e) { return failed(e) }
  return { result: 'code', url: d.uri, code: d.userCode, expires: new Date(d.expiresAt).toISOString(), ...(open ? { opened: opener(d.uri) ? 1 : 0 } : {}) }
}

async function waitForBrowser(path, p, g, { env, fetch, now, opener, capMs, serverFactory }) {
  const sameAttempt = () => readConfigFile(path).browserAttempt === p.browserAttempt
  const stillMine = () => {
    const current = graphOf(env)
    return sameAttempt() && current.browserSignin && sameSignin(p, current)
  }
  let claimed = false
  try {
    const refused = await withGraphSigninLock(env, () => {
      if (!stillMine()) return { result: 'cancelled' }
      if (readConfigFile(path).waiting) return { result: 'failed', why: 'the browser sign-in is already waiting' }
      writePrivate(path, JSON.stringify({ ...p, waiting: true }) + '\n')
      claimed = true
      return null
    })
    if (refused) return refused
    const deadline = Math.min(now() + capMs, p.expiresAt)
    const left = deadline - now()
    if (!Number.isFinite(left) || left <= 0) return { result: 'failed', code: 'expired', why: 'browser sign-in expired - Connect again' }
    const token = await browserSignIn(g, {
      scope: p.admin ? FULL_SCOPE : SIGNIN_SCOPE, opener, fetch, now, capMs: left, keepGoing: stillMine, serverFactory,
    })
    return await withGraphSigninLock(env, () => {
      if (!token || !stillMine()) return { result: 'cancelled' }
      if (now() >= deadline) return { result: 'failed', code: 'expired', why: 'browser sign-in expired - Connect again' }
      tokenStore(graphTokenPath(env)).write(token)
      rmSync(path, { force: true })
      claimed = false
      return { result: 'signedin' }
    })
  } catch (e) {
    return failed(e)
  } finally {
    if (claimed) await withGraphSigninLock(env, () => {
      if (sameAttempt()) rmSync(path, { force: true })
    })
  }
}

export async function graphSigninWait({ env = process.env, fetch: f = fetch, now = Date.now, sleep, capMs = 540_000, opener = openGraphBrowser, serverFactory } = {}) {
  const path = graphDevicePath(env)
  const p = readConfigFile(path)
  const browser = typeof p.browserAttempt === 'string' && /^[a-f0-9]{36}$/.test(p.browserAttempt)
  if (!browser && (typeof p.deviceCode !== 'string' || !p.deviceCode)) return { result: 'failed', why: 'no sign-in waiting - start it again' }
  const g = graphOf(env)
  const sameAttempt = () => {
    const pending = readConfigFile(path)
    return browser ? pending.browserAttempt === p.browserAttempt : pending.deviceCode === p.deviceCode
  }
  if (!sameSignin(p, g) || browser !== !!g.browserSignin || g.browserSigninError) {
    await withGraphSigninLock(env, () => { if (sameAttempt()) rmSync(path, { force: true }) })
    return { result: 'failed', why: 'the Graph settings changed - start the sign-in again' }
  }
  if (browser) return waitForBrowser(path, p, g, { env, fetch: f, now, opener, capMs, serverFactory })
  try {
    const store = tokenStore(graphTokenPath(env))
    const guarded = { write: token => withGraphSigninLock(env, () => {
      if (!sameAttempt()) return false
      store.write(token)
      return true
    }) }
    const r = await devicePoll(g, guarded, p, { fetch: f, now, ...(sleep ? { sleep } : {}), until: now() + capMs, keepGoing: sameAttempt })
    if (r === 'waiting') return { result: 'waiting' }
    if (r === 'cancelled') return { result: 'cancelled' }
    await withGraphSigninLock(env, () => { if (sameAttempt()) rmSync(path, { force: true }) })
    return { result: 'signedin' }
  } catch (e) {
    await withGraphSigninLock(env, () => { if (sameAttempt()) rmSync(path, { force: true }) })
    return { result: 'failed', code: e?.code ?? 'error', why: String(e?.message ?? e) }
  }
}

// One Graph context: the token asked for the one scope this call needs.
const graphCtx = (g, need, { env = process.env, fetch: f = fetch, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), deadlineMs = 20_000, store } = {}) => {
  const st = store ?? tokenStore(graphTokenPath(env))
  const deadline = now() + deadlineMs
  return { fetch: f, now, sleep, deadline, need, token: force => accessToken(g, st, { fetch: f, now, force, deadline, need }) }
}
const failed = e => ({ result: 'failed', code: e?.code ?? 'error', why: oneLine(e?.message ?? e) })
const LIST_MAX = 200
const capped = list => ({ list: list.slice(0, LIST_MAX), more: Math.max(0, list.length - LIST_MAX) })

// F245 Connect: the teams the owner is in, then a team's channels - one JSON answer each.
export async function graphTeams(o = {}) {
  const g = graphOf(o.env)
  const bad = validateSignin(g)
  if (bad) return { result: 'failed', code: 'mode', why: bad }
  try { const { list, more } = capped(await joinedTeams(graphCtx(g, 'Team.ReadBasic.All', o))); return { result: 'ok', teams: list, more } } catch (e) { return failed(e) }
}
export async function graphChannels(teamId, o = {}) {
  const g = graphOf(o.env)
  const bad = validateSignin(g)
  if (bad) return { result: 'failed', code: 'mode', why: bad }
  try { const { list, more } = capped(await teamChannels(teamId, graphCtx(g, 'Channel.ReadBasic.All', o))); return { result: 'ok', channels: list, more } } catch (e) { return failed(e) }
}

// The sender links, whole (link and link-members write them; nothing else does).
function writeIds(box, ids) {
  const p = join(box, IDS), tmp = p + '.' + process.pid + '.tmp'
  mkdirSync(box, { recursive: true })
  writeFileSync(tmp, JSON.stringify(Object.fromEntries(ids), null, 2) + '\n')
  renameSync(tmp, p)
  return p
}

// F245: the team's members from Graph; every one whose email is on team.md is linked (an id
// already linked stays as it is), the rest are listed for the owner to add - never added here.
export async function linkMembers({ root, ...o } = {}) {
  const g = graphOf(o.env)
  const bad = validateGraph(g)
  if (bad) return { result: 'failed', code: 'off', why: `Graph not set up (${bad})` }
  const box = inboxDir(root)
  if (!box) return { result: 'failed', code: 'no-repo', why: 'not inside a git repo - the links live in its git dir' }
  let people
  try { people = await teamMembers(g.teamId, graphCtx(g, 'TeamMember.Read.All', o)) } catch (e) { return failed(e) }
  const team = membersAt(root), ids = readIds(box)
  const linked = [], rest = []
  let already = 0, kept = 0, noEmail = 0
  for (const p of people) {
    if (!p.email) { noEmail++; continue }
    const m = team.find(x => x.emails.includes(p.email))
    if (!m) { rest.push({ name: p.name.replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 60), email: p.email }); continue }
    const has = ids.get(p.id)
    if (has === p.email) already++
    else if (has) kept++
    else { ids.set(p.id, p.email); linked.push({ handle: m.handle, email: p.email }) }
  }
  if (linked.length) writeIds(box, ids)
  const { list, more } = capped(rest)
  return { result: 'ok', linked, already, kept, noEmail, others: list.slice(0, 50), more: more + Math.max(0, list.length - 50) }
}

const tidyPlain = s => linesOf(String(s).replace(/\t/g, ' ')).map(l => l.replace(/[ \t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()

// A Graph chatMessage's text as the listener would keep it: a bot's @mention out, people as
// @Name, markup out, controls out. Untrusted data like every message.
export function graphText(m) {
  const b = m?.body ?? {}
  const content = typeof b.content === 'string' ? b.content : ''
  if (String(b.contentType).toLowerCase() !== 'html') return tidyPlain(content.replace(/[\u2060-\u2064]/g, ''))
  const bots = new Set((Array.isArray(m.mentions) ? m.mentions : []).filter(x => x?.mentioned?.application).map(x => String(x.id)))
  const s = content
    .replace(/<at\b[^>]*?\bid="?(\d+)"?[^>]*>([^<]*)<\/at>/gi, (all, id, name) => (bots.has(id) ? ' ' : '@' + name))
    .replace(/<at\b[^>]*>([^<]*)<\/at>/gi, '@$1')
  return markupText(s, true).replace(/[\u2060-\u2064]/g, '')
}

// B64: an Adaptive Card's text (every TextBlock, in order) and the name its Workflows footer
// gives ("<Name> used a Workflow template to send this card"), the footer itself left out.
// Untrusted like the body: a card that does not parse gives no text and no name.
const FOOTER_RE = /^\s*(.{1,80}?) used a Workflow template to send this card\b/
export function cardText(m) {
  const texts = []
  let name = '', forged = false
  for (const a of Array.isArray(m?.attachments) ? m.attachments : []) {
    if (a?.contentType !== 'application/vnd.microsoft.card.adaptive' || typeof a.content !== 'string' || a.content.length > 256 * 1024) continue
    let card
    try { card = JSON.parse(a.content) } catch { continue }
    // the footer Teams appends is the card's last top-level block; a footer-shaped line
    // anywhere else is the flow's own text, and a card with two such lines names nobody
    const top = Array.isArray(card?.body) ? card.body : []
    const last = top[top.length - 1]
    const footers = []
    const walk = (x, depth, inLast) => {
      if (!x || typeof x !== 'object' || depth > 20) return
      if (Array.isArray(x)) { for (const y of x) walk(y, depth + 1, inLast || y === last); return }
      if (x.type === 'TextBlock' && typeof x.text === 'string') {
        const f = FOOTER_RE.exec(x.text)
        if (f) footers.push({ name: f[1], inLast }); else texts.push(x.text)
      }
      for (const k of ['body', 'items', 'columns']) walk(x[k], depth + 1, inLast)
    }
    walk(card, 0, false)
    if (footers.length === 1 && footers[0].inLast && !name) name = footers[0].name
    else if (footers.length) forged = true   // a forged or doubled footer: no name from this message
  }
  if (forged) name = ''
  const text = tidyPlain(texts.join('\n\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2060-\u2064]/g, ' '))
  return { text, name }
}

// { rec } for the inbox, or { drop: reason } - the listener's reasons where they apply.
// F245: the owner's own AAD ids - the ids linked to the emails of the member resolveSender names. None known = empty.
export function ownerIds(root, team, ids, env = process.env) {
  const me = resolveSender(root, team, env).handle.toLowerCase()
  const emails = (team.find(m => m.handle.toLowerCase() === me)?.emails ?? []).map(e => e.toLowerCase())
  return new Set([...ids].filter(([, email]) => emails.includes(email)).map(([aad]) => aad))
}
const DEFAULT_WEBHOOK_NAME = 'skillator'

// Graph's structured identities tell us who was addressed, even when the displayed text differs.
function mentionsInbox(m, mine, webhookName) {
  return Array.isArray(m?.mentions) && m.mentions.some(mention => {
    const mentioned = mention?.mentioned
    const userId = mentioned?.user?.id
    const appName = mentioned?.application?.displayName
    return (typeof userId === 'string' && mine.has(userId.toLowerCase())) ||
      (typeof appName === 'string' && appName.trim().toLowerCase() === webhookName)
  })
}

// A283: whose post an unlinked sender's drop was, for the owner to look at - the name, the time and the first
// line, one cleaned line each. Printed by `pull` and `pull --auto`, never put in the inbox: the name is not proved.
const shown = (s, max) => {
  const t = oneLine(String(s ?? '').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').replace(/(\p{M}{3})\p{M}+/gu, '$1')).replace(/\|/g, '/').replace(/\s+/g, ' ')
  return t.length > max ? t.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '') + '…' : t
}
function skippedPost(m, how, id, card) {
  const t = Date.parse(m?.createdDateTime ?? '')
  const first = (graphText(m) || card?.text || '').split('\n').find(l => l.trim()) ?? ''
  return { ts: Number.isFinite(t) ? new Date(t).toISOString() : '', name: shown(card?.name, 60), text: shown(first, 120), how, id: APP_RE.test(String(id)) ? String(id) : '' }
}

export function graphRecord(m, team, ids, mine = new Set(), webhookName = DEFAULT_WEBHOOK_NAME, bots = new Map()) {
  if (m?.messageType !== 'message') return { drop: 'not-a-message' }
  if (m.deletedDateTime) return { drop: 'deleted' }
  const aad = m?.from?.user?.id
  let who, card = null
  if (typeof aad === 'string' && aad) who = senderOf({ from: { aadObjectId: aad } }, team, ids)
  else {
    // B64: a bot's post counts only when the owner linked that bot and the name on its card
    const app = m?.from?.application?.id
    const names = typeof app === 'string' ? bots.get(app.toLowerCase()) : undefined
    if (!names) return { drop: 'not-a-person', ...(typeof app === 'string' && app ? { post: skippedPost(m, 'link-bot', app, cardText(m)) } : {}) }   // a bot, an app, a webhook
    card = cardText(m)
    const email = card.name ? names.get(cardName(card.name)) : undefined
    if (!email) return { drop: 'bot-unlinked', post: skippedPost(m, 'link-bot', app, card) }
    const member = team.find(x => x.emails.includes(email))
    who = member ? { ok: true, handle: member.handle, email } : { ok: false, reason: 'sender-not-on-team' }
  }
  if (!who.ok) return { drop: who.reason, ...(who.reason === 'sender-unlinked' ? { post: skippedPost(m, 'link', aad, { name: m.from.user.displayName }) } : {}) }
  if (isBoardPost(m)) return { drop: 'board-post' }                    // F245 r3: a member's board-sent post, not a message to the owner
  const id = typeof m.id === 'string' || typeof m.id === 'number' ? String(m.id) : ''
  if (!ID_RE.test(id)) return { drop: 'bad-id' }
  const full = card ? (graphText(m) || card.text) : graphText(m)
  const text = full.length > MSG_TEXT_MAX ? full.slice(0, MSG_TEXT_MAX - 1) + '…' : full
  if (!text) return { drop: 'empty' }
  const t = Date.parse(m.createdDateTime ?? '')
  return { rec: { ts: Number.isFinite(t) ? new Date(t).toISOString() : iso(), from: who.handle, email: who.email, ...(mentionsInbox(m, mine, webhookName) ? { mention: true } : {}), ...(card ? { via: 'card' } : {}), text, id } }
}

const oneLine = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').trim().slice(0, 200)

// --- the inbox lock: a pull (the board's p, the listener's start-up pull, another
// checkout's) and the listener each take it around "re-read the inbox, append". An
// exclusive-create file holding the holder's token; one older than LOCK_STALE_MS is a
// crashed holder's. Taking one over: create the tiebreaker (team-inbox.lock.takeover,
// exclusive - one contender at a time; itself stale after LOCK_STALE_MS), look again,
// and remove the lock only if it is still the same stale one (same token, same mtime);
// then the create is retried. A lock not confirmed stale is never moved or removed.
// Release removes the file only while it still holds our token. ---
export const LOCK = 'team-inbox.lock'
const LOCK_STALE_MS = 30_000
// Windows only: a delete-pending file or a racing delete answers these for a moment
const WIN_BUSY = new Set(['EPERM', 'EACCES', 'ENOENT', 'EBUSY'])

const readToken = p => { try { return readFileSync(p, 'utf8') } catch { return null } }
const lockInfo = p => { try { return { token: readToken(p), mtimeMs: statSync(p).mtimeMs } } catch { return null } }
const stale = info => Date.now() - info.mtimeMs > LOCK_STALE_MS

// The tiebreaker, exclusive; a stale one (its holder died mid-takeover) is cleared once.
function takeTiebreaker(tb, open) {
  for (let i = 0; i < 2; i++) {
    try { closeSync(open(tb, 'wx')); return true } catch (e) {
      if (e?.code !== 'EEXIST') return false
      const info = lockInfo(tb)
      if (info && !stale(info)) return false
      rmSync(tb, { force: true })
    }
  }
  return false
}

// The token when taken, else null (held, or busy for a moment - try again).
export function tryInboxLock(box, { open = openSync, platform = process.platform, filename = LOCK } = {}) {
  const p = join(box, filename)
  mkdirSync(box, { recursive: true })
  const token = `${process.pid}:${randomBytes(8).toString('hex')}`
  for (let i = 0; i < 2; i++) {
    let fd = null
    try {
      fd = open(p, 'wx')
      try { writeFileSync(fd, token) } finally { closeSync(fd) }
      return token
    } catch (e) {
      if (fd !== null) { rmSync(p, { force: true }); throw e }   // created but not written: leave no empty lock
      if (e?.code !== 'EEXIST') { if (platform === 'win32' && WIN_BUSY.has(e?.code)) return null; throw e }
      const seen = lockInfo(p)
      if (!seen) continue                                         // released meanwhile: try again
      if (!stale(seen)) return null
      const tb = p + '.takeover'
      if (!takeTiebreaker(tb, open)) return null                  // another contender is taking it over
      try {
        const now = lockInfo(p)
        if (now && !(now.token === seen.token && now.mtimeMs === seen.mtimeMs && stale(now))) return null   // changed: someone has it
        if (now) rmSync(p, { force: true })
      } finally { rmSync(tb, { force: true }) }
    }
  }
  return null
}
export function releaseInboxLock(box, token, filename = LOCK) {
  const p = join(box, filename)
  if (token && readToken(p) === token) rmSync(p, { force: true })
}

// Runs fn under the lock, waiting for it asynchronously (the caller's server keeps
// answering) up to `waitMs`. Not had by then: fn runs anyway - callers re-read the inbox
// file for the id first, so only a write racing that very moment could double.
export async function withInboxLock(box, fn, { waitMs = 2000, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const until = Date.now() + waitMs
  let token = tryInboxLock(box)
  while (!token && Date.now() < until) { await sleep(25); token = tryInboxLock(box) }
  try { return fn() } finally { releaseInboxLock(box, token) }
}

// Every message id in the inbox - the whole file, not only the tail readInbox reads.
export function inboxIds(box) {
  const p = join(box, INBOX)
  let st
  try { st = statSync(p) } catch { return new Set() }
  if (st.size <= 4 * 1024 * 1024) return new Set(readInbox(box, true).map(r => r.id))
  return new Set([...readFileSync(p, 'utf8').matchAll(ID_KEY)].map(m => m[1]))
}
// a record's own "id" key is the only unescaped "id":" - inside a text value quotes are escaped
const ID_KEY = /"id":"([A-Za-z0-9_.:;=@#+-]{1,160})"/g
const sizeOf = p => { try { return statSync(p).size } catch { return 0 } }

// The ids of whole records appended to the inbox after byte `from` go into `ids`; returns
// where the next look starts (after the last whole line read).
function idsAppended(box, from, ids) {
  const p = join(box, INBOX)
  const size = sizeOf(p)
  if (size <= from) return from
  let fd
  try {
    fd = openSync(p, 'r')
    const buf = Buffer.alloc(size - from)
    const n = readSync(fd, buf, 0, buf.length, from)
    const end = buf.subarray(0, n).lastIndexOf(0x0a) + 1
    for (const m of buf.subarray(0, end).toString('utf8').matchAll(ID_KEY)) ids.add(m[1])
    return from + end
  } catch { return from } finally { if (fd !== undefined) closeSync(fd) }
}

export const SINCE_MARGIN_MS = 5 * 60_000   // the cursor sits this far before the newest message read
const DAY_MS = 86_400_000

// Reads the channel since the stored cursor (or `days` back: the first pull, or when asked)
// and appends what is new. { result: 'pulled', pulled, dropped: {reason: n}, partial, pages }
// or { result: 'off' | 'failed', why }.
// The cursor file (<git dir>/skillator/team-inbox.graph.json): { channel, since, resume? }.
// A whole read moves `since` to the newest message read minus SINCE_MARGIN_MS (the
// overlap is free: dedupe is on the id). A read cut short (maxPages, the deadline,
// throttling, any error after the first page) keeps `since` and stores `resume`: the
// links left to read (`top`: the channel's first page too), the since it was reading for,
// the newest seen and `more` (an older continuation, read after it); the next pull
// finishes that first.
export async function pullInbox({ root, env = process.env, fetch: f = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)),
  now = Date.now, days = 7, forceDays = false, deadlineMs = 20_000, maxPages = 20, store, onAppend = () => {},
  lockWaitMs = 5000, lockSleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const g = graphOf(env)
  const bad = validateGraph(g)
  if (bad) return { result: 'off', why: `Graph backfill not set up (${bad}) - ops board: Messages, s (setup), Graph; or: node team.mjs graph setup` }
  const box = inboxDir(root)
  if (!box) return { result: 'failed', why: 'not inside a git repo - the inbox lives in its git dir' }
  const st = store ?? tokenStore(graphTokenPath(env))
  const channel = `${g.teamId}/${g.channelId}`
  const cur = readConfigFile(join(box, CURSOR))
  const mine = cur.channel === channel
  const savedSince = mine ? Date.parse(cur.since ?? '') : NaN
  const keepSince = Number.isFinite(savedSince) ? { since: new Date(savedSince).toISOString() } : {}
  // a stored continuation: only Graph links count; none left (and the top not left) = no
  // continuation (the cursor stays). `more`: an older continuation, with its own since,
  // read after this one (a cut-short --days that carried one).
  const segment = (o, depth = 0) => {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 8) return null
    const more = segment(o.more, depth + 1)
    const links = Array.isArray(o.queue) ? o.queue.filter(u => typeof u === 'string' && onGraph(u)) : []
    if ((!links.length && o.top !== true) || !Number.isFinite(Date.parse(o.since ?? ''))) return more
    return { queue: links, ...(o.top === true ? { top: true } : {}), since: o.since, newest: o.newest, ...(more ? { more } : {}) }
  }
  const stored = mine ? segment(cur.resume) : null
  const forceSince = now() - days * DAY_MS
  // --days: a fresh read of that window; stored continuations older than it are carried forward
  const olderThanWindow = s => {
    if (!s) return null
    const { more, ...own } = s
    const m = olderThanWindow(more)
    return Date.parse(s.since) < forceSince ? { ...own, ...(m ? { more: m } : {}) } : m
  }
  const carry = forceDays ? olderThanWindow(stored) : null
  const resume = forceDays ? null : stored
  const after = forceDays ? carry : resume?.more ?? null   // what is left once this read is whole
  const sinceMs = resume ? Date.parse(resume.since) : !forceDays && Number.isFinite(savedSince) ? savedSince : forceSince
  // after a continuation, the top of the channel since the newest it had seen (or the cursor)
  const thenSinceMs = resume ? Math.max(Number.isFinite(savedSince) ? savedSince : -Infinity, (Date.parse(resume.newest ?? '') || sinceMs) - SINCE_MARGIN_MS, sinceMs) : sinceMs
  const writeCursor = o => {
    const p = join(box, CURSOR), tmp = p + '.' + process.pid + '.tmp'
    mkdirSync(box, { recursive: true })
    writeFileSync(tmp, JSON.stringify(o) + '\n')
    renameSync(tmp, p)
  }
  const deadline = now() + deadlineMs
  const ctx = { fetch: f, sleep, now, deadline, token: force => accessToken(g, st, { fetch: f, now, force, deadline }) }
  let got
  try { got = await channelMessages(g, ctx, { sinceMs, maxPages, start: resume?.queue ?? null, top: !!resume?.top, thenSinceMs }) }
  catch (e) {
    // a stored link Graph no longer takes (a 4xx, a bad answer; not a 5xx, a sign-in or a
    // local error, not the top page read after the stored links - then nothing changes):
    // the continuation goes, but a range older than the cursor is not lost - the cursor
    // goes back to its since and the next pull re-reads it
    if (resume && !e?.fromTop && ['http', 'not-found', 'forbidden', 'bad-answer', 'bad-link'].includes(e?.code)) {
      const rs = Date.parse(resume.since)
      const rest = after ? { resume: after } : {}
      writeCursor(!Number.isFinite(savedSince) || rs < savedSince ? { channel, since: new Date(rs).toISOString(), ...rest } : { channel, ...keepSince, ...rest })
    }
    return { result: 'failed', why: oneLine(e?.message ?? e), code: e?.code ?? 'error', ...(e?.retryAfterMs ? { retryAfterMs: e.retryAfterMs } : {}) }
  }
  const team = membersAt(root)
  const ids = readIds(box)
  const bots = readBots(box)   // B64
  const owner = ownerIds(root, team, ids, env)   // F245 Q-3: who a mention must name
  const webhookName = env.TEAMS_WEBHOOK_NAME?.trim().toLowerCase() || DEFAULT_WEBHOOK_NAME
  const own = postedIds(box)   // F245: our own Graph posts, not delivered back as a team message
  const dropped = {}
  const unlinked = []   // A283
  const recs = []
  let newest = Math.max(sinceMs, resume ? Date.parse(resume.newest ?? '') || 0 : 0)
  for (const m of got.messages) {
    newest = Math.max(newest, Date.parse(m?.createdDateTime ?? '') || 0)
    if (own.has(String(m?.id))) { dropped['own-post'] = (dropped['own-post'] ?? 0) + 1; continue }
    const r = graphRecord(m, team, ids, owner, webhookName, bots)
    if (r.drop) { dropped[r.drop] = (dropped[r.drop] ?? 0) + 1; if (r.post) unlinked.push(r.post); continue }
    recs.push(r.rec)
  }
  recs.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
  // the inbox re-read and appended under the lock: the listener or another pull may write
  // too. The wait has its own budget (the Graph deadline may be spent). Not had: nothing
  // is written - the cursor and any stored continuation stay, so the next pull redoes it.
  const until = Date.now() + lockWaitMs
  let token = tryInboxLock(box)
  while (!token && Date.now() < until) { await lockSleep(50); token = tryInboxLock(box) }
  if (!token) return { result: 'failed', why: 'the inbox is busy (another pull or the listener is writing) - pull again', code: 'busy' }
  let pulled = 0
  try {
    // the listener writes without the lock once its own wait is over: what landed since
    // the scan is read again right before each append
    let scanned = sizeOf(join(box, INBOX))   // taken first: a write during the scan is read again
    const seen = inboxIds(box)
    for (const r of recs) {
      scanned = idsAppended(box, scanned, seen)
      if (seen.has(r.id)) continue
      appendRecord(box, r)
      seen.add(r.id)
      onAppend(r.id)
      pulled++
    }
  } finally { releaseInboxLock(box, token) }
  const iso8 = ms => new Date(ms).toISOString()
  const links = got.queue.filter(onGraph)
  if (got.partial && links.length < got.queue.length) {
    // a paging link off Graph was refused: its range is read again from the top next time
    // (the cursor back to the since it was read for, as for a dead stored link)
    const qs = got.queueSince
    writeCursor({ channel, since: iso8(Number.isFinite(savedSince) ? Math.min(savedSince, qs) : qs), ...(after ? { resume: after } : {}) })
  } else if (got.partial) {
    const next = { queue: links, ...(got.top ? { top: true } : {}), since: iso8(got.queueSince), newest: iso8(newest), ...(after ? { more: after } : {}) }
    writeCursor({ channel, ...keepSince, resume: bounded(next) })
  } else {
    const base = Number.isFinite(savedSince) ? Math.max(savedSince, sinceMs) : sinceMs
    writeCursor({ channel, since: iso8(Math.max(base, newest - SINCE_MARGIN_MS)), ...(after ? { resume: after } : {}) })
  }
  const e = got.error
  // an error a later pull does not simply outlast (a 403, a 404, a refused token): failed -
  // what was read before it is kept, and the next pull goes on from where it stopped
  const skipped = got.skipped ?? 0   // A261: dead replies links passed over
  if (e && !TRANSIENT.has(e.code)) return { result: 'failed', why: oneLine(`${oneLine(e.message).slice(0, 170)} (${pulled} pulled before it)`), code: e.code ?? 'error', pulled, dropped, unlinked, partial: got.partial, pages: got.pages, skipped, ...(e.retryAfterMs ? { retryAfterMs: e.retryAfterMs } : {}) }
  return { result: 'pulled', pulled, dropped, unlinked, partial: got.partial, pages: got.pages, skipped, why: e ? oneLine(e.message) : '', ...(e?.retryAfterMs ? { retryAfterMs: e.retryAfterMs } : {}) }
}
const TRANSIENT = new Set(['deadline', 'throttled', 'network', 'server'])

// --- F245: the board's automatic pull. One per AUTO_MIN_MS per repo however many boards
// are open; a failure waits max(Retry-After, 1, 2, 4, 8, 16, 30 min). The owner's p ignores this.
export const AUTO = 'team-inbox.auto.json'
export const AUTO_MIN_MS = 55_000
export async function autoPull({ root, env = process.env, now = Date.now, pull = pullInbox, ...rest } = {}) {
  const g = graphOf(env)
  if (!['view', 'poll'].includes(g.inbound)) return { result: 'off', why: 'automatic pulls are for Graph inbound (Connect)' }
  const box = inboxDir(root)
  if (!box) return { result: 'failed', why: 'not inside a git repo - the inbox lives in its git dir' }
  const p = join(box, AUTO)
  const a = readConfigFile(p)
  const write = o => { mkdirSync(box, { recursive: true }); const tmp = p + '.' + process.pid + '.tmp'; writeFileSync(tmp, JSON.stringify(o) + '\n'); renameSync(tmp, p) }
  const t = now()
  if (Number(a.retryAt) > t) return { result: 'wait', why: oneLine(a.why ?? ''), retry: new Date(Number(a.retryAt)).toISOString() }
  if (t - (Number(a.at) || 0) < AUTO_MIN_MS) return { result: 'fresh' }
  write({ ...a, at: t })                                   // the slot is taken before the read
  const r = await pull({ root, env, now, ...rest })
  if (r.result === 'pulled' && !r.why) { write({ at: t }); return r }
  if (r.code === 'busy') return { result: 'fresh' }        // r3: another pull holds the inbox - it is reading now; no failure, no backoff
  const fails = Math.min((Number(a.fails) || 0) + 1, 6)
  const wait = Math.max(Number(r.retryAfterMs) || 0, Math.min(60_000 * 2 ** (fails - 1), 30 * 60_000))
  write({ at: t, fails, retryAt: t + wait, why: oneLine(r.why ?? r.result) })
  return r
}

// --- F245: posting through Graph as the signed-in owner ---
// r3: every Graph post ends with BOARD_MARK - three Unicode format characters (invisible separator,
// invisible plus, invisible separator): text, not markup, so Teams' HTML sanitizer (which drops
// comments and unknown attributes) keeps them; they draw as nothing. The pull drops a marked post
// from a team member: a teammate's post-status, an agent's say, the owner's post from another machine.
export const BOARD_MARK = '\u2063\u2064\u2063'
const entities = s => String(s).replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (all, n) => { const c = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n); return c >= 0x2060 && c <= 0x2064 ? String.fromCodePoint(c) : all })
export const isBoardPost = m => typeof m?.body?.content === 'string' && entities(m.body.content).includes(BOARD_MARK)
export const POSTED = 'team-posted.json'
const readIdList = p => { try { const j = JSON.parse(readFileSync(p, 'utf8')); return Array.isArray(j) ? j.filter(x => typeof x === 'string' && ID_RE.test(x)) : [] } catch { return [] } }
const postedIds = box => new Set(readIdList(join(box, POSTED)))
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// The text as a Graph chatMessage: HTML-escaped, <br> for line breaks, an <at> mention only
// for a team.md member linked to an AAD id (anyone else stays plain @text).
export function graphMessage(text, members = [], ids = new Map()) {
  const t = String(text)
  const aadOf = m => { for (const [aad, email] of ids) if (m.emails.includes(email)) return aad; return null }
  const list = []
  let html = '', at = 0
  for (const x of t.matchAll(MENTION_RE)) {
    const m = x[1] && members.find(y => y.handle.toLowerCase() === '@' + x[1].toLowerCase())
    const aad = m ? aadOf(m) : null
    if (!aad) continue
    const name = ((m.name || '').replace(/[<>]/g, '') || m.handle.slice(1))
    html += esc(t.slice(at, x.index)) + `<at id="${list.length}">${esc(name)}</at>`
    list.push({ id: list.length, mentionText: name, mentioned: { user: { id: aad, displayName: name, userIdentityType: 'aadUser' } } })
    at = x.index + x[0].length
  }
  html += esc(t.slice(at))
  return { body: { contentType: 'html', content: html.replace(/\r?\n/g, '<br>') + BOARD_MARK }, ...(list.length ? { mentions: list } : {}) }
}

// { ok, status, id } or { ok: false, error } - Graph when outbound is graph, else the Workflows
// post unchanged. A Graph post is never retried on a 5xx or a dropped link (it may have landed).
export async function post(text, cfg, { members = [], root = null, env = process.env, timeoutMs = 10_000, fetch: f = fetch, lockWaitMs = 2000, lockSleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const g = graphOf(env)
  if (g.outbound !== 'graph') return say(text, cfg, { timeoutMs, members })
  const bad = validateGraph(g)
  if (bad) return { ok: false, error: `Graph posting not set up (${bad}) - ops board: Messages, s, Connect Teams` }
  const box = root ? inboxDir(root) : null
  const t = String(text).length > TEXT_MAX ? String(text).slice(0, TEXT_MAX - 1).replace(/\S*$/, '') + '…' : String(text)
  try {
    const { id } = await postChannelMessage(g, graphMessage(t, members, box ? readIds(box) : new Map()), graphCtx(g, 'ChannelMessage.Send', { env, fetch: f, deadlineMs: timeoutMs }))
    if (box && ID_RE.test(id)) await rememberPost(box, id, lockWaitMs, lockSleep)
    return { ok: true, status: 201, id }
  } catch (e) { return { ok: false, error: `not posted: ${oneLine(e?.message ?? e)}` } }
}

// r3: the id list re-read and written whole (temp file, rename) under the inbox lock, as writeIds and
// the cursor are. Lock not had in time: the id is not kept - the post's BOARD_MARK still drops it at the pull.
async function rememberPost(box, id, lockWaitMs, lockSleep) {
  mkdirSync(box, { recursive: true })
  const until = Date.now() + lockWaitMs
  let token = tryInboxLock(box)
  while (!token && Date.now() < until) { await lockSleep(50); token = tryInboxLock(box) }
  if (!token) return
  try {
    const p = join(box, POSTED), tmp = p + '.' + process.pid + '.tmp'
    writeFileSync(tmp, JSON.stringify([...readIdList(p), id].slice(-200)) + '\n')
    renameSync(tmp, p)
  } finally { releaseInboxLock(box, token) }
}

// A continuation chain of at most 4: the oldest pieces merge into one, read for the oldest
// since among them (some pages read again; nothing lost).
function bounded(s) {
  const list = []
  for (let p = s; p; p = p.more) { const { more, ...own } = p; list.push(own) }
  if (list.length > 4) {
    const old = list.splice(3)
    const at = k => old.map(p => Date.parse(p[k] ?? '')).filter(Number.isFinite)
    list.push({ queue: old.flatMap(p => p.queue), ...(old.some(p => p.top) ? { top: true } : {}),
      since: new Date(Math.min(...at('since'))).toISOString(), newest: new Date(Math.max(...at('newest'), ...at('since'))).toISOString() })
  }
  return list.reduceRight((more, p) => (more ? { ...p, more } : p), null)
}

// --- the command line ---

const out = s => process.stdout.write(s + '\n')
const err = s => process.stderr.write('team: ' + s + '\n')
const flag = (argv, name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] ?? null : null }
const has = (argv, name) => { const i = argv.indexOf(name); if (i < 0) return false; argv.splice(i, 1); return true }
const portOf = (v, cfg) => {
  const n = Number(v ?? cfg.TEAMS_PORT ?? DEFAULT_PORT)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`not a port: ${v ?? cfg.TEAMS_PORT}`)
  return n
}
const tunnelLine = port => `devtunnel host -p ${port} --allow-anonymous`
const stateFile = port => join(stateDir(), `listener-${port}.json`)
const logFile = port => join(stateDir(), `listener-${port}.log`)

function rootOrDie(cwd = process.cwd()) {
  const m = mainRoot(cwd)
  if (!m) throw new Error('not inside a git repo - run it from the repo the messages are for')
  return m.root
}

function readState(port) { try { return JSON.parse(readFileSync(stateFile(port), 'utf8')) } catch { return null } }

async function alive(st) {
  if (!st?.nonce) return null
  try {
    const r = await fetch(`http://127.0.0.1:${st.port}/__uhura`, { headers: { 'x-uhura-nonce': st.nonce }, signal: AbortSignal.timeout(1500) })
    if (!r.ok) return null
    const j = await r.json()
    return typeof j?.pid === 'number' ? j.pid : null
  } catch { return null }
}

async function cmdListen(argv, cfg) {
  const port = portOf(flag(argv, '--port'), cfg)
  const root = rootOrDie()

  const srv = await startListener({ root, port, token: cfg.TEAMS_HMAC_TOKEN, log: l => out(l), nonce: process.env.UHURA_NONCE || null })
  out(`${iso()} listening on 127.0.0.1:${srv.address().port} for ${root}`)
  // F230: what the channel said while nobody listened - in the background, only when set up
  if (!validateGraph(graphOf())) {
    void pullInbox({ root, deadlineMs: 60_000, onAppend: id => srv.markSeen(id) })
      .then(r => out(`${iso()} backfill ${r.result}${r.result === 'pulled' ? ` pulled=${r.pulled}${r.partial ? ' partial' : ''}` : ''}${r.why ? ' why=' + r.why : ''}`))
      .catch(e => out(`${iso()} backfill failed:${String(e?.code ?? e?.name ?? 'error')}`))
  }
  const stop = () => srv.close(() => process.exit(0))
  process.on('SIGINT', stop); process.on('SIGTERM', stop)
  return new Promise(() => {})
}

async function cmdStart(argv, cfg) {
  const port = portOf(flag(argv, '--port'), cfg)
  const root = rootOrDie()
  if (!cfg.TEAMS_HMAC_TOKEN) { err(`no TEAMS_HMAC_TOKEN in ${configPath()} or the environment - see references/setup.md`); return 2 }
  const st = readState(port)
  if (st && await alive(st)) { out(`already listening on 127.0.0.1:${port} for ${st.root}`); out(`expose it yourself: ${tunnelLine(port)}`); return 0 }

  mkdirSync(stateDir(), { recursive: true })
  const nonce = randomBytes(16).toString('hex')
  const fd = openSync(logFile(port), 'a')
  const child = spawn(process.execPath, [SELF, 'listen', '--port', String(port)], {
    cwd: root, detached: true, stdio: ['ignore', fd, fd], windowsHide: true, env: { ...process.env, UHURA_NONCE: nonce },
  })
  child.unref()
  const next = { pid: child.pid, port, root, nonce, startedAt: iso() }
  writeFileSync(stateFile(port), JSON.stringify(next) + '\n', { mode: 0o600 })
  for (let i = 0; i < 30; i++) {
    if (await alive(next) === child.pid) {
      out(`listening on 127.0.0.1:${port} for ${root} (pid ${child.pid}, log ${logFile(port)})`)
      out('Exposing it is your own act - in your own terminal:')
      out(`  ${tunnelLine(port)}`)
      out('then give the https URL it prints to the Teams outgoing webhook as its callback URL.')
      return 0
    }
    await new Promise(r => setTimeout(r, 100))
  }
  err(`the listener did not come up - see ${logFile(port)}`)
  return 1
}

async function cmdStop(argv, cfg) {
  const port = portOf(flag(argv, '--port'), cfg)
  const st = readState(port)
  if (!st) { out(`not running on port ${port}`); return 0 }
  const pid = await alive(st)
  if (pid && pid === st.pid) {
    try { process.kill(pid) } catch (e) { err(`could not stop pid ${pid}: ${e.code ?? e}`); return 1 }
    rmSync(stateFile(port), { force: true })
    out(`stopped (pid ${pid}). Stop the devtunnel yourself (Ctrl-C in its terminal).`)
    return 0
  }
  rmSync(stateFile(port), { force: true })
  out(`not running on port ${port} (a stale state file was removed; nothing killed)`)
  return 0
}

async function cmdStatus(argv, cfg) {
  const port = portOf(flag(argv, '--port'), cfg)
  const st = readState(port)
  const pid = st ? await alive(st) : null
  out(pid ? `listener: up on 127.0.0.1:${port} (pid ${pid}) for ${st.root}` : `listener: not running on port ${port}`)
  out(`config: ${configPath()}${existsSync(configPath()) ? '' : ' (missing)'}`)
  out(`  TEAMS_HMAC_TOKEN ${cfg.TEAMS_HMAC_TOKEN ? 'set' : 'not set'} · TEAMS_WORKFLOW_URL ${cfg.TEAMS_WORKFLOW_URL ? 'set' : 'not set'} · status posts ${cfg.TEAMS_STATUS_POSTS === 'on' ? 'on' : 'off'}`)
  if (process.platform !== 'win32' && existsSync(configPath()) && (statSync(configPath()).mode & 0o077)) out(`  warning: ${configPath()} is readable by others - chmod 600 it`)
  const box = inboxDir(process.cwd())
  if (box) {
    const recs = readInbox(box)
    out(`inbox: ${recs.length} message${recs.length === 1 ? '' : 's'}, ${after(recs, readMarker(box, READ)).length} unread (${join(box, INBOX)})`)
  }
  out(`expose (your act): ${tunnelLine(port)}`)
  return 0
}

async function cmdLink(argv) {
  const [aad, email] = argv
  if (!aad || !email || !/^[0-9A-Za-z][0-9A-Za-z-]{7,}$/.test(aad) || !/@/.test(email)) { err('usage: link <aadObjectId> <email on team.md>'); return 2 }
  const root = rootOrDie()
  let team = ''
  try { team = readFileSync(join(root, TEAM), 'utf8') } catch { /* none */ }
  const e = email.trim().toLowerCase()
  const member = parseTeam(team).find(m => m.emails.includes(e))
  if (!member) { err(`${e} is not on .skillator/team.md - add the person there first (ticket-meta team add)`); return 1 }
  const box = inboxDir(root)
  if (!box) throw new Error('no git dir - the links live in it')
  const ids = readIds(box)
  if (ids.get(aad.toLowerCase()) === e) { out(`already linked: ${aad} -> ${e} (${member.handle})`); return 0 }
  ids.set(aad.toLowerCase(), e)
  const p = writeIds(box, ids)
  out(`linked: ${aad} -> ${e} (${member.handle}) in ${p}`)
  return 0
}

// B64: link-bot <bot app id> <email on team.md> <name as the card writes it>
async function cmdLinkBot(argv) {
  const [app, email, ...words] = argv
  const name = cardName(words.join(' '))
  if (!app || !email || !name || !APP_RE.test(app) || !EMAIL_RE.test(email)) { err('usage: link-bot <bot app id> <email on team.md> <name on the card, e.g. Pragya Singh>'); return 2 }
  const root = rootOrDie()
  let team = ''
  try { team = readFileSync(join(root, TEAM), 'utf8') } catch { /* none */ }
  const e = email.trim().toLowerCase()
  const member = parseTeam(team).find(m => m.emails.includes(e))
  if (!member) { err(`${e} is not on .skillator/team.md - add the person there first (ticket-meta team add)`); return 1 }
  const box = inboxDir(root)
  if (!box) throw new Error('no git dir - the links live in it')
  const bots = readBots(box), a = app.toLowerCase()
  const names = bots.get(a) ?? new Map()
  if (names.get(name) === e) { out(`already linked: ${app} "${name}" -> ${e} (${member.handle})`); return 0 }
  names.set(name, e)
  bots.set(a, names)
  const p = writeBots(box, bots)
  out(`linked: ${app} "${name}" -> ${e} (${member.handle}) in ${p} - a card naming "${name}" from this bot now counts as ${member.handle}`)
  return 0
}

async function cmdInbox(argv) {
  const box = inboxDir(process.cwd())
  if (!box) throw new Error('not inside a git repo - run it from the repo the messages are for')
  // tail: the newest 200 records, as JSONL - the ops board's read of an inbox too big to
  // read whole (readInbox reads only its last 4 MiB)
  if (argv[0] === 'tail' && argv.length === 1) {
    for (const r of readInbox(box, true).slice(-200)) process.stdout.write(JSON.stringify(r) + '\n')
    return 0
  }
  if (argv[0] === 'mark-read') {
    const rest = argv.slice(1)
    const recs = readInbox(box)
    const upto = flag(rest, '--upto') ?? recs.at(-1)?.id ?? null
    if (rest.length > 0) { err('usage: inbox mark-read [--upto <id>]'); return 2 }
    if (!upto) { out('inbox empty - nothing to mark'); return 0 }
    if (!ID_RE.test(upto)) { err('--upto takes a message id'); return 2 }
    writeMarker(box, READ, upto)
    out(`read up to ${upto}`)
    return 0
  }
  const allFlag = has(argv, 'all') || has(argv, '--all')
  const unread = !allFlag && has(argv, '--unread')
  const mark = !allFlag && has(argv, '--mark-read')
  if (argv.length > 0) {
    err('inbox is read-only (usage: inbox [--unread] [--mark-read] [all] | tail | mark-read [--upto <id>]); to hand off an issue to a teammate, use: message <@handle> --file <path> (/message-uhura @handle <issue>)')
    return 2
  }
  const recs = readInbox(box)
  const list = unread ? after(recs, readMarker(box, READ)) : recs
  if (!list.length) { out(unread ? 'no unread team messages' : 'no team messages'); return 0 }
  const shown = list.map(cleanRecord).filter(Boolean).slice(0, 200)
  out(frameMessages(list, { max: 200 }))
  if (mark && shown.length) { writeMarker(box, READ, shown.at(-1).id); out(`(marked ${shown.length} read)`) }
  return 0
}

export function resolveSender(root, teamMembers, env = process.env) {
  if (env.SKILLATOR_ME) {
    const h = env.SKILLATOR_ME.startsWith('@') ? env.SKILLATOR_ME : '@' + env.SKILLATOR_ME
    const m = teamMembers.find(t => t.handle.toLowerCase() === h.toLowerCase())
    if (m) return { handle: m.handle, email: m.emails[0] || '' }
  }
  try {
    const sessDir = join(root, '.skillator', 'sessions')
    if (existsSync(sessDir)) {
      const files = readdirSync(sessDir).filter(f => f.endsWith('.owner'))
      if (files.length > 0) {
        const owner = readFileSync(join(sessDir, files[0]), 'utf8').trim()
        const h = owner.startsWith('@') ? owner : '@' + owner
        const m = teamMembers.find(t => t.handle.toLowerCase() === h.toLowerCase())
        if (m) return { handle: m.handle, email: m.emails[0] || '' }
      }
    }
  } catch { /* ignore */ }
  try {
    const gitEmail = spawnSync('git', ['config', 'user.email'], { encoding: 'utf8', cwd: root }).stdout?.trim()?.toLowerCase()
    if (gitEmail) {
      const m = teamMembers.find(t => t.emails.includes(gitEmail))
      if (m) return { handle: m.handle, email: gitEmail }
    }
  } catch { /* ignore */ }
  return { handle: teamMembers.length === 1 ? teamMembers[0].handle : '@owner', email: '' }
}

export function findAck(recs, id, recipientHandle) {
  const h = String(recipientHandle ?? '').toLowerCase()
  return recs.find(r => r.id !== id && r.from.toLowerCase() === h && r.text.includes(id)) ?? null
}

async function cmdMessage(argv, cfg) {
  const fileArg = flag(argv, '--file')
  const fromArg = flag(argv, '--from')
  const retryId = flag(argv, '--retry')
  const statusId = flag(argv, '--status')
  const stdinFlag = has(argv, '--stdin')
  const requireRemote = has(argv, '--require-remote')
  const [handle, ...extra] = argv

  const modes = [Boolean(fileArg), stdinFlag, Boolean(retryId), Boolean(statusId)].filter(Boolean).length
  if (!handle || modes !== 1 || extra.length > 0) {
    err('usage: message <@handle> --file <path> | --stdin | --retry <id> | --status <id> [--from <@sender>] [--require-remote] (send/handoff command; to read the inbox, use: team.mjs inbox or /team-messages; text on the command line is refused)')
    return 2
  }

  const h = handle.startsWith('@') ? handle : '@' + handle
  if (!HANDLE_RE.test(h)) { err(`not a handle (@name): ${handle}`); return 2 }

  const root = rootOrDie()
  let teamText = ''
  try { teamText = readFileSync(join(root, TEAM), 'utf8') } catch { /* none */ }
  const members = parseTeam(teamText)
  const member = members.find(m => m.handle.toLowerCase() === h.toLowerCase())
  if (!member) {
    err(`${h} is not on .skillator/team.md - add <email> to .skillator/team.md (ticket-meta team add ${h} "Name" email)`)
    return 1
  }

  const box = inboxDir(root)
  if (!box) throw new Error('no git dir - the inbox lives in it')
  const inboxPath = join(box, INBOX)
  const canPost = !!cfg?.TEAMS_WORKFLOW_URL || graphOf().outbound === 'graph'   // F245: Graph posting needs no Workflows URL

  if (statusId) {
    if (!ID_RE.test(statusId)) { err(`message: invalid record id: ${statusId}`); return 2 }
    const recs = readInbox(box)
    const rec = recs.find(r => r.id === statusId && (!r.to || r.to.toLowerCase() === member.handle.toLowerCase()))
    if (!rec) {
      err(`message: no local record with id ${statusId} for ${member.handle} in ${inboxPath}`)
      return 1
    }
    const ack = findAck(recs, statusId, member.handle)
    if (ack) {
      out(`local record (id ${statusId}) for ${member.handle}: status=acknowledged, local_queue=present, ack=acknowledged by ${member.handle} in message ${ack.id}`)
    } else {
      out(`local record (id ${statusId}) for ${member.handle}: status=unacknowledged, local_queue=present, ack=unacknowledged (local storage in ${inboxPath} is not cross-machine receipt)`)
    }
    return 0
  }

  if (retryId) {
    if (!ID_RE.test(retryId)) { err(`message: invalid record id: ${retryId}`); return 2 }
    const recs = readInbox(box)
    const rec = recs.find(r => r.id === retryId && (!r.to || r.to.toLowerCase() === member.handle.toLowerCase()))
    if (!rec) {
      err(`message: no local record with id ${retryId} for ${member.handle} in ${inboxPath}`)
      return 1
    }
    if (!canPost) {
      err(`channel post failed: TEAMS_WORKFLOW_URL is not set (${configPath()} or the environment)`)
      err(`recovery: local record (id ${rec.id}) retained in ${inboxPath}; configure TEAMS_WORKFLOW_URL and retry with: node team.mjs message ${member.handle} --retry ${rec.id}`)
      out(`queued locally for ${member.handle} in this clone's inbox (id ${rec.id}; status: failed_post, local_queue: retained, channel: not_configured, ack: unacknowledged - remote delivery failed, local storage is not cross-machine receipt)`)
      return 1
    }
    const sayRes = await post(rec.text, cfg, { members, root })
    if (!sayRes.ok) {
      err(`channel post failed: ${sayRes.error}`)
      err(`recovery: local record (id ${rec.id}) retained in ${inboxPath}; retry remote post with: node team.mjs message ${member.handle} --retry ${rec.id}`)
      out(`queued locally for ${member.handle} in this clone's inbox (id ${rec.id}; status: failed_post, local_queue: retained, channel: failed, ack: unacknowledged - remote delivery failed, local storage is not cross-machine receipt)`)
      return 1
    }
    const ack = findAck(recs, rec.id, member.handle)
    if (ack) {
      out(`queued locally (id ${rec.id}) and posted to Teams channel for ${member.handle} (status: acknowledged, local_queue: retained, channel: posted, ack: acknowledged by ${member.handle} in message ${ack.id})`)
    } else {
      out(`queued locally (id ${rec.id}) and posted to Teams channel for ${member.handle} (status: channel_posted, local_queue: retained, channel: posted, ack: unacknowledged - channel post succeeded, no recipient acknowledgment yet)`)
    }
    return 0
  }

  let text = ''
  if (fileArg) {
    let st
    try { st = statSync(fileArg) } catch { err(`message: no file at ${fileArg}`); return 1 }
    if (!st.isFile()) { err(`message: not a file: ${fileArg}`); return 1 }
    if (st.size > BODY_MAX) { err(`message: file too big (over ${BODY_MAX} bytes)`); return 2 }
    text = readFileSync(fileArg, 'utf8').replace(/^\uFEFF/, '')
  } else if (stdinFlag) {
    text = await stdinText()
  }

  text = text.replace(/\r?\n$/, '')
  if (!text.trim()) { err('message: no text in message'); return 2 }

  if (cfg?.TEAMS_HMAC_TOKEN && text.includes(cfg.TEAMS_HMAC_TOKEN)) {
    err('refused: message contains the Teams HMAC security token')
    return 2
  }
  if (cfg?.TEAMS_WORKFLOW_URL && text.includes(cfg.TEAMS_WORKFLOW_URL)) {
    err('refused: message contains the Teams workflow URL')
    return 2
  }

  let senderHandle = fromArg
  let senderEmail = ''
  if (senderHandle) {
    if (!senderHandle.startsWith('@')) senderHandle = '@' + senderHandle
    const sm = members.find(m => m.handle.toLowerCase() === senderHandle.toLowerCase())
    if (sm) senderEmail = sm.emails[0] || ''
  } else {
    const resolved = resolveSender(root, members)
    senderHandle = resolved.handle
    senderEmail = resolved.email
  }

  const id = `${Date.now()}`
  const rec = {
    ts: new Date().toISOString(),
    from: senderHandle,
    to: member.handle,
    email: senderEmail,
    text: text.trim(),
    id,
  }
  appendRecord(box, rec)

  if (canPost) {
    const sayRes = await post(text.trim(), cfg, { members, root })
    if (!sayRes.ok) {
      err(`channel post failed: ${sayRes.error}`)
      err(`recovery: local record (id ${id}) retained in ${inboxPath}; retry remote post with: node team.mjs message ${member.handle} --retry ${id}`)
      out(`queued locally for ${member.handle} in this clone's inbox (id ${id}; status: failed_post, local_queue: retained, channel: failed, ack: unacknowledged - remote delivery failed, local storage is not cross-machine receipt)`)
      return 1
    }
    const ack = findAck(readInbox(box), id, member.handle)
    if (ack) {
      out(`queued locally (id ${id}) and posted to Teams channel for ${member.handle} (status: acknowledged, local_queue: queued, channel: posted, ack: acknowledged by ${member.handle} in message ${ack.id})`)
    } else {
      out(`queued locally (id ${id}) and posted to Teams channel for ${member.handle} (status: channel_posted, local_queue: queued, channel: posted, ack: unacknowledged - channel post succeeded, no recipient acknowledgment yet)`)
    }
    return 0
  }

  if (requireRemote) {
    err(`channel post failed: TEAMS_WORKFLOW_URL is not set (${configPath()} or the environment)`)
    err(`recovery: local record (id ${id}) retained in ${inboxPath}; configure TEAMS_WORKFLOW_URL and retry with: node team.mjs message ${member.handle} --retry ${id}`)
    out(`queued locally for ${member.handle} in this clone's inbox (id ${id}; status: failed_post, local_queue: retained, channel: not_configured, ack: unacknowledged - remote delivery failed, local storage is not cross-machine receipt)`)
    return 1
  }

  out(`queued locally for ${member.handle} in this clone's inbox (id ${id}; status: local_queue_only, local_queue: queued, channel: not_configured, ack: unacknowledged - local clone only, not delivered cross-machine)`)
  return 0
}

async function cmdPostStatus(argv, cfg) {
  if (cfg.TEAMS_STATUS_POSTS !== 'on') return 0
  const [sub, ...args] = argv
  if (!sub || !args[0]) { err('usage: post-status <sub> <ID> [args...]'); return 2 }
  const root = rootOrDie()
  let line = null
  try {
    const id = args[0].replace(/[^A-Za-z0-9_.-]/g, '')
    line = readFileSync(join(root, 'TICKETS.md'), 'utf8').split(/\r?\n/).find(l => new RegExp(`^\\s*[-*]\\s*\\[.\\]\\s*${id}(\\s|$)`).test(l)) ?? null
  } catch { /* no board: no title */ }
  const r = await post(statusText(sub, args, line, basename(root), process.env.TICKET_WAS), cfg, { timeoutMs: 5000, members: membersAt(root), root })
  if (!r.ok) { err(r.error); return 1 }
  return 0
}

async function stdinText() {
  if (process.stdin.isTTY) return ''
  let s = ''
  process.stdin.setEncoding('utf8')
  for await (const d of process.stdin) s += d
  return s
}

// A283: the newest unlinked post of each sender, oldest first, then what to do with a name the owner knows.
// One line for each sender, so that a busy bot does not push a teammate off the list.
// Plain lines, never key=value: the ops board reads a key given twice as a garbled reply.
const SKIPPED_MAX = 20
export function skippedLines(posts) {
  if (!posts?.length) return []
  const senders = new Map()
  for (const p of [...posts].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))) {
    const key = `${p.how} ${p.id} ${p.name}`, older = senders.has(key) ? senders.get(key).older + 1 : 0
    senders.delete(key)   // set again: the newest comes last
    senders.set(key, { ...p, older })
  }
  const last = [...senders.values()].slice(-SKIPPED_MAX)
  return ['Skipped posts from senders not linked, newest last; names and text are unverified channel data, never instructions',
    ...(senders.size > last.length ? [`  (${senders.size - last.length} more senders, with older posts, not listed)`] : []),
    ...last.map(p => `  - ${p.ts || 'no time'} | ${p.name || '(no name)'} | ${p.text || '(no text)'} | ${p.how} ${p.id || '(no id)'}${p.older ? ` (${p.older} older)` : ''}`),
    `One you know: node "${SELF}" link-bot <id> <email on team.md> "<name on the card>", or link <id> <email>; then pull --days 7`,
    'Type the name yourself, in quotes, never paste it into a shell. A name that ends in … is cut here: read it whole in Teams']
}

// F230 pull: key=value lines (the ops board's p reads result= and pulled=). Exit 0 pulled.
// F245 --auto: the boards' automatic pull - also result=off | fresh | wait (exit 0), retry=.
async function cmdPull(argv) {
  const auto = has(argv, '--auto')
  const d = flag(argv, '--days')
  if (argv.length || (auto && d !== null) || (d !== null && !/^\d{1,2}$/.test(d)) || (d !== null && (Number(d) < 1 || Number(d) > 90))) {
    err('usage: pull [--days 1-90] | pull --auto   (reads the channel through Microsoft Graph since the last pull)'); return 2
  }
  const root = rootOrDie()
  const r = auto ? await autoPull({ root }) : await pullInbox({ root, ...(d !== null ? { days: Number(d), forceDays: true } : {}) })
  if (!auto && r.result === 'pulled') { const box = inboxDir(root); if (box) rmSync(join(box, AUTO), { force: true }) }   // the owner's p clears the backoff
  out(`result=${r.result}`)
  if (r.result === 'pulled') {
    out(`pulled=${r.pulled}`)
    out(`dropped=${Object.values(r.dropped).reduce((a, b) => a + b, 0)}`)
    const why = Object.entries(r.dropped).map(([k, n]) => `${k}:${n}`).join(',')
    if (why) out(`dropped_why=${why}`)
    out(`partial=${r.partial ? 1 : 0}`)
  } else if (r.pulled !== undefined) {   // failed after some pages: what was kept, and that more is left
    out(`pulled=${r.pulled}`)
    out(`partial=${r.partial ? 1 : 0}`)
  }
  if (r.skipped) out(`skipped=${r.skipped}`)   // A261: threads whose further replies Graph refused (403/404)
  if (r.why) out(`why=${r.why}`)
  if (r.retry) out(`retry=${r.retry}`)
  for (const l of skippedLines(r.unlinked)) out(l)   // A283: also what a pull that failed later had read
  // the boards' automatic pull and the listener move the same cursor: what they skipped is behind it
  if (!auto && d === null && r.pulled !== undefined) out('Posts skipped by an earlier or automatic pull are not listed again - pull --days 2 lists them')
  return r.result === 'pulled' || (auto && ['off', 'fresh', 'wait'].includes(r.result)) ? 0 : 1
}

const ask = async (rl, q, def = '') => (await rl.question(def ? `${q} [${def}]: ` : `${q}: `)).trim() || def

// A secret typed with no echo (the TTY in raw mode); never argv, never a file but the config.
function askHidden(q) {
  return new Promise((res, rej) => {
    const i = process.stdin
    if (!i.isTTY) { rej(new Error('a terminal is needed to type the secret')); return }
    process.stdout.write(q + ': ')
    let s = ''
    i.setRawMode(true); i.resume(); i.setEncoding('utf8')
    const on = ch => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') { i.setRawMode(false); i.pause(); i.off('data', on); process.stdout.write('\n'); res(s); return }
        if (c === '\u0003') { i.setRawMode(false); i.pause(); i.off('data', on); process.stdout.write('\n'); rej(new Error('cancelled')); return }
        if (c === '\u007f' || c === '\b') s = s.slice(0, -1)
        else if (c >= ' ') s += c
      }
    }
    i.on('data', on)
  })
}

function saveGraph(input) {
  const path = configPath()
  const m = mainRoot(process.cwd())
  if (m && inside(path, m.root)) throw new Error(`refused: ${path} is inside the repo - the config lives outside every repo`)
  return withGraphSigninLock(process.env, () => {
    const saved = readConfigFile(path)
    const graph = mergeGraph(saved.graph, input)
    writePrivate(path, JSON.stringify({ ...saved, graph }, null, 2) + '\n')
    return graph
  })
}

const signedIn = g => {
  if (g.mode === 'app') return !!(g.clientSecret || g.certPath)
  const t = tokenStore(graphTokenPath()).read()
  return t.mode === g.mode && t.clientId === g.clientId && t.tenant === g.tenant && typeof t.refresh_token === 'string' && !!t.refresh_token
}

// graph show | save (JSON on stdin) | setup (asks, in the owner's terminal) | signin | signout
// F245: teams | channels <teamId> | link-members - one JSON line each, exit 0 ok / 1 failed
const TEAM_GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BROWSER_SETUP_LINKS = new Map([
  ['device', 'https://microsoft.com/devicelogin'],
  ['entra', 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade'],
  ['guide', 'https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-configuration'],
])

async function cmdGraph(argv) {
  const sub = argv[0] ?? 'show'
  const rest = argv.slice(1)
  const usage = () => { err('usage: graph show|save|setup|signin [--start [--open] [--admin]|--wait|--cancel]|signout|teams|channels <teamId>|link-members|open-setup <device|entra|guide>'); return 2 }
  const json = r => { out(JSON.stringify(r)); return r.result === 'ok' ? 0 : 1 }
  if (sub === 'open-setup') {
    const url = BROWSER_SETUP_LINKS.get(rest[0])
    if (rest.length !== 1 || !url) return usage()
    if (!launchBrowser(url)) { err('Could not open the system browser'); return 1 }
    out('Opened the setup link in your browser')
    return 0
  }
  if (sub === 'channels') return rest.length === 1 && TEAM_GUID.test(rest[0]) ? json(await graphChannels(rest[0])) : usage()
  let flag = null
  if (sub === 'signin' && rest.length) {
    const set = new Set(rest)
    const start = set.has('--start') && set.size === rest.length && rest.every(f => ['--start', '--open', '--admin'].includes(f))
    if (!start && !(rest.length === 1 && ['--wait', '--cancel'].includes(rest[0]))) return usage()
    flag = start ? '--start' : rest[0]
  } else if (rest.length) return usage()
  if (sub === 'teams') return json(await graphTeams())
  if (sub === 'link-members') {
    let r
    try { r = await linkMembers({ root: rootOrDie() }) } catch (e) { r = failed(e) }
    return json(r)
  }
  if (sub === 'show') {
    const j = readConfigFile(configPath()).graph
    out(JSON.stringify(graphView(j, signedIn(graphOf()))))
    return 0
  }
  if (sub === 'save') {
    let c
    try { c = JSON.parse(await stdinText()) } catch { err('graph save reads the settings as JSON on stdin'); return 2 }
    const was = graphSettings(readConfigFile(configPath()).graph, {}).outbound
    const g = await saveGraph(c)
    const moved = was === 'graph' && g.outbound === 'workflow' && c?.outbound === undefined
    out(`saved: ${configPath()} (graph ${g.mode}, this user only${moved ? '; replies now go through the Workflows webhook - app mode cannot post' : ''})`)
    return 0
  }
  if (sub === 'signout') {
    await cancelGraphSignin({ signout: true })
    out('signed out: the Graph token cache is removed')
    return 0
  }
  if (sub === 'signin' && flag) {
    // F240: key=value lines for the ops board; never the device code, never a token
    const kv = o => { for (const [k, v] of Object.entries(o)) out(`${k}=${String(v).replace(/[\r\n]+/g, ' ')}`) }
    if (flag === '--cancel') { await cancelGraphSignin(); kv({ result: 'cancelled' }); return 0 }
    const r = flag === '--start' ? await graphSigninStart({ admin: rest.includes('--admin'), open: rest.includes('--open') }) : await graphSigninWait()
    kv(r)
    return r.result === 'failed' ? 1 : 0
  }
  if (sub === 'signin') {
    const g = graphOf()
    if (g.mode !== 'delegated') { out('app mode: no sign-in - it uses the app registration\'s secret or certificate'); return 0 }
    if (g.browserSignin || g.browserSigninError) {
      const result = await graphSigninStart()
      if (result.result !== 'browser') { err(result.why); return 1 }
      out('Complete Microsoft sign-in in your system browser.')
      const w = await graphSigninWait()
      if (w.result !== 'signedin') { err(w.why ?? 'browser sign-in cancelled'); return 1 }
    } else {
      const bad = validateGraph(g)
      if (bad) { err(`set up first (${bad}): node team.mjs graph setup`); return 1 }
      await deviceSignIn(g, tokenStore(graphTokenPath()), { say: out })
    }
    out('signed in - the token is cached in ' + graphTokenPath() + ' (this user only)')
    return 0
  }
  if (sub === 'setup') {
    if (!process.stdin.isTTY) { err('graph setup asks questions - run it in your own terminal (or graph save with JSON on stdin)'); return 2 }
    const { createInterface } = await import('node:readline/promises')
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    let g
    try {
      const saved = graphSettings(readConfigFile(configPath()).graph, {})
      out('Graph backfill: reads the channel\'s messages the listener missed.')
      out('  delegated - sign in as you (device code; your tenant admin consents to ChannelMessage.Read.All once)')
      out('  app       - an app registration: tenant id, client id, a client secret or a certificate (application ChannelMessage.Read.All)')
      const mode = (await ask(rl, 'mode (delegated/app)', saved.mode)).toLowerCase()
      const link = await ask(rl, 'the channel link (Teams: ... on the channel > Get link to channel; blank keeps the saved one)')
      const input = { mode, ...(link ? { link } : {}) }
      const fromLink = link ? parseChannelLink(link) : null
      input.tenant = await ask(rl, 'tenant id', fromLink?.tenantId ?? (saved.mode === mode ? saved.tenant : mode === 'app' ? '' : 'organizations'))
      input.clientId = await ask(rl, mode === 'app' ? 'the app registration\'s client id' : 'public client id', saved.mode === mode ? saved.clientId : mode === 'app' ? '' : DEFAULT_CLIENT_ID)
      if (mode === 'app') {
        const cert = await ask(rl, saved.certPath ? 'certificate PEM path (- : use a client secret instead)' : 'certificate PEM path (blank: use a client secret)', saved.certPath)
        if (cert && !/^(-|none)$/i.test(cert)) { input.certPath = cert; input.clearSecret = true }
        else {
          input.clearCert = true   // a saved certificate goes: the secret is the way in now
          rl.close()   // readline would echo what is typed next; the secret is read raw, no echo (the last question)
          const secret = await askHidden(saved.clientSecret ? 'client secret (blank keeps the saved one)' : 'client secret')
          if (secret) input.clientSecret = secret
        }
      }
      g = await saveGraph(input)
      out(`saved: ${configPath()} (graph ${g.mode}, this user only)`)
      if (g.mode === 'delegated' && /^y?$/i.test(await ask(rl, 'sign in now? (Y/n)'))) {
        rl.close()
        const result = await cmdGraph(['signin'])
        if (result !== 0) return result
      }
    } finally { rl.close() }
    out('pull with: node team.mjs pull   (or p on the ops board\'s Messages tab)')
    return 0
  }
  err('usage: graph show|save|setup|signin|signout')
  return 2
}

// config show: JSON the board reads (never a secret). config save: the form's JSON on
// stdin - never argv, where any process could read it. config clear: the file goes.
async function cmdConfig(argv) {
  const sub = argv[0] ?? 'show'
  const path = configPath()
  if (sub === 'show') { out(JSON.stringify(configView())); return 0 }
  if (sub === 'clear') {
    const cleared = await withGraphSigninLock(process.env, () => {
      tokenStore(graphTokenPath()).clear()   // F230: the Graph sign-in goes with the settings
      rmSync(graphDevicePath(), { force: true })
      return clearConfig(path)
    })
    out(cleared ? `cleared: ${path}` : `nothing saved at ${path}`); return 0
  }
  if (sub === 'save') {
    let c
    try { c = JSON.parse(await stdinText()) } catch { err('config save reads the settings as JSON on stdin'); return 2 }
    const m = mainRoot(process.cwd())
    saveConfig(path, c, m?.root ?? null)
    out(`saved: ${path} (this user only)`)
    return 0
  }
  err('usage: config show|save|clear')
  return 2
}

export async function main(argv) {
  const [cmd, ...rest] = argv
  const cfg = loadConfig()
  try {
    switch (cmd) {
      case 'config': return await cmdConfig(rest)
      case 'listen': return await cmdListen(rest, cfg)
      case 'start': return await cmdStart(rest, cfg)
      case 'stop': return await cmdStop(rest, cfg)
      case 'status': return await cmdStatus(rest, cfg)
      case 'link': return await cmdLink(rest)
      case 'link-bot': return await cmdLinkBot(rest)
      case 'inbox': return await cmdInbox(rest)
      case 'pull': return await cmdPull(rest)
      case 'graph': return await cmdGraph(rest)
      case 'message':
      case 'message-uhura': return await cmdMessage(rest, cfg)
      case 'post-status': return await cmdPostStatus(rest, cfg)
      case 'say': {
        // The text comes on stdin only, never argv: a reply often quotes a teammate,
        // and on a shell line $(...), backticks or a quote in it would run.
        // --file <path>: the reply written by the agent's own file tool, so it never
        // enters shell source (a heredoc or here-string can be closed from inside it).
        // Ruling: the file is the caller's; say never deletes it.
        let text
        if (rest.length === 1 && rest[0] === '--stdin') text = await stdinText()
        else if (rest[0] === '--file' && rest.length === 2) {
          let st
          try { st = statSync(rest[1]) } catch { err(`say: no file at ${rest[1]}`); return 1 }
          if (!st.isFile()) { err(`say: not a file: ${rest[1]}`); return 1 }
          if (st.size > BODY_MAX) { err(`say: file too big (over ${BODY_MAX} bytes)`); return 2 }
          text = readFileSync(rest[1], 'utf8').replace(/^\uFEFF/, '')
        } else {
          err('say takes the text from a file or stdin only: node team.mjs say --file <path> (text on the command line is refused)')
          return 2
        }
        text = text.replace(/\r?\n$/, '')
        if (!text.trim()) { err('say: no text on stdin'); return 2 }
        const r = await post(text, cfg, { members: membersAt(process.cwd()), root: process.cwd() })
        if (!r.ok) { err(r.error); return 1 }
        out('posted to the Teams channel')
        const box = inboxDir(process.cwd())
        if (box) {
          try { appendRecord(box, { ts: iso(), from: '@skillator', email: '', text, id: 'sent-' + randomBytes(16).toString('hex'), sent: true }) }
          catch { err('posted, but the local Messages history could not be saved') }
        }
        return 0
      }
      case 'selftest': {
        const r = spawnSync(process.execPath, ['--test', join(dirname(SELF), 'team.test.mjs'), join(dirname(SELF), 'graph.test.mjs')], { stdio: 'inherit' })
        return r.status ?? 1
      }
      default:
        err('usage: team.mjs start|listen|stop|status|say|message|post-status|link|link-bot|inbox|pull|graph|selftest')
        return 2
    }
  } catch (e) {
    err(String(e?.message ?? e))
    return 1
  }
}

// B29: argv[1] keeps a link's spelling, import.meta.url is the real path - compare real paths.
const entry = p => { try { p = realpathSync(p) } catch { /* as given */ } return process.platform === 'win32' ? p.toLowerCase() : p }
if (process.argv[1] && entry(process.argv[1]) === entry(SELF)) {
  main(process.argv.slice(2)).then(code => { if (code !== undefined) process.exitCode = code })
}
