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
//   node team.mjs selftest                  node --test team.test.mjs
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
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync, rmSync, openSync, statSync, renameSync, chmodSync, mkdtempSync, readdirSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, isAbsolute } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mainRoot, inboxDir, readInbox, after, readMarker, writeMarker, appendRecord, frameMessages, cleanRecord, linesOf, HANDLE_RE, ID_RE, INBOX, READ, TEAM, IDS } from './inbox.mjs'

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

// The setup form's checks (the board runs the same ones in hooks/lib/teamsconfig.ts).
// An empty token or URL keeps what is saved; a token is required when none is.
export function validateConfig(c, saved) {
  const token = String(c?.token ?? '').trim()
  if (!token && !saved?.token) return 'token: required - paste the outgoing webhook security token'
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
    const r = spawnSync(sys32('icacls.exe'), [p, '/save', out], { windowsHide: true, cwd: dir })
    if (r.status !== 0) throw new Error(`cannot read the config's ACL (icacls exit ${r.status})`)
    return aceSids(readFileSync(out).toString('utf16le'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

// Windows: this user's SID from whoami (never a name: a non-ASCII or oddly spelled name
// could miss its own entry), inheritance removed, the SID granted full control, every
// other trustee removed by SID, then the DACL read back as SIDs - anything but this SID
// left, or a step failing, throws (fail closed).
function userOnly(p) {
  if (process.platform !== 'win32') { chmodSync(p, 0o600); return }
  const sid = sidOfWhoami(spawnSync(sys32('whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true, cwd: dirname(p) }).stdout)
  if (!sid) throw new Error('cannot restrict the config: whoami gave no SID')
  const icacls = args => spawnSync(sys32('icacls.exe'), [p, ...args], { windowsHide: true, cwd: dirname(p) })
  const r = icacls(['/inheritance:r', '/grant:r', `*${sid}:F`])
  if (r.status !== 0) throw new Error(`cannot restrict the config to ${sid} (icacls exit ${r.status})`)
  for (const o of aclSids(p)) if (o !== sid) icacls(['/remove:g', `*${o}`, '/remove:d', `*${o}`])
  const left = aclSids(p)
  if (left.length !== 1 || left[0] !== sid) throw new Error(`cannot restrict the config to ${sid}: ${left.join(', ') || 'no entry'} on its ACL`)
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
  const next = { token, workflowUrl, port: Number(c.port), statusPosts: c.statusPosts }
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + process.pid + '.tmp'
  try {
    writeFileSync(tmp, '', { mode: 0o600 })
    userOnly(tmp)
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n')
    renameSync(tmp, path)
  } catch (e) { rmSync(tmp, { force: true }); throw e }
  return next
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
    port: Number.isInteger(j.port) ? j.port : DEFAULT_PORT, statusPosts: j.statusPosts === true }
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
  s = s.replace(/<at>([^<]*)<\/at>/gi, '@$1')
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')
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
export function startListener({ root, port, token, log = () => {}, nonce = null }) {
  if (!token || !Buffer.from(token, 'base64').length) return Promise.reject(new Error('no security token (TEAMS_HMAC_TOKEN) - the listener does not run unverified'))
  const box = inboxDir(root)
  if (!box) return Promise.reject(new Error(`${root} is not a git repo - the inbox lives in its git dir`))
  const seen = new Set(readInbox(box).map(r => r.id))
  const repoName = basename(root)
  const read = rel => { try { return readFileSync(join(root, rel), 'utf8') } catch { return '' } }

  const handle = (req, res, raw) => {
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
    appendRecord(box, { ts: iso(), from: who.handle, email: who.email, text, id })
    seen.add(id)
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
      try { handle(req, res, Buffer.concat(chunks)) } catch (e) {
        log(`${iso()} error:${String(e?.code ?? e?.name ?? 'unknown')}`)
        reply(res, 500)
      }
    })
    req.on('error', () => {})
  })
  server.requestTimeout = 10_000
  server.headersTimeout = 5_000
  return new Promise((res, rej) => {
    server.once('error', rej)
    server.listen(port, '127.0.0.1', () => { server.off('error', rej); res(server) })
  })
}

// --- posting back: the Workflows "post to a channel when a webhook request is received"
// template takes a message whose attachments are Adaptive Cards ---

// Each @handle on team.md (whole word, any case; a URL or an email address is left
// alone) becomes <at>Display</at> plus one Teams mention entity per distinct text.
// Display = the member's name:, else the handle; id = the first email (the Teams UPN).
export function mentions(text, members = []) {
  const entities = new Map()
  const out = String(text).replace(/[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+|(?<![\w.@/-])@([A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_])?)(?![\w@-])/g, (all, h) => {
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
  const liveTester = sub === 'tested' && !reason && was === '^' ? /\[live-tester:\s*(@[^\]\s]+)\s*\]/.exec(line ?? '')?.[1] : undefined
  const verbs = { done: doneReason ? `done (no live test: ${doneReason})` : 'done', testing: 'in testing', tested: `tested: ${tested}`, live: `sent to live testing: ${detail}`, block: 'blocked', defer: 'deferred', assign: `assigned to ${detail}`, verify: `${verification || 'verified'}: ${(verification ? rest.slice(1) : rest).join(' ').trim()}` }
  const verb = verbs[sub] ?? sub
  const withDetail = !['tested', 'live', 'assign', 'verify'].includes(sub) && detail
  const head = `${repo}: ${id} ${verb}`
  const tail = liveTester ? ` (live tester ${liveTester})` : ''
  if (title) return head + ` - ${title}` + (withDetail ? ` (${detail})` : '') + tail
  return head + (withDetail ? ` - ${detail}` : '') + tail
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
  const p = join(box, IDS)
  mkdirSync(box, { recursive: true })
  const tmp = p + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify(Object.fromEntries(ids), null, 2) + '\n')
  renameSync(tmp, p)
  out(`linked: ${aad} -> ${e} (${member.handle}) in ${p}`)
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
    if (!cfg?.TEAMS_WORKFLOW_URL) {
      err(`channel post failed: TEAMS_WORKFLOW_URL is not set (${configPath()} or the environment)`)
      err(`recovery: local record (id ${rec.id}) retained in ${inboxPath}; configure TEAMS_WORKFLOW_URL and retry with: node team.mjs message ${member.handle} --retry ${rec.id}`)
      out(`queued locally for ${member.handle} in this clone's inbox (id ${rec.id}; status: failed_post, local_queue: retained, channel: not_configured, ack: unacknowledged - remote delivery failed, local storage is not cross-machine receipt)`)
      return 1
    }
    const sayRes = await say(rec.text, cfg, { members })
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

  if (cfg?.TEAMS_WORKFLOW_URL) {
    const sayRes = await say(text.trim(), cfg, { members })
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
  const r = await say(statusText(sub, args, line, basename(root), process.env.TICKET_WAS), cfg, { timeoutMs: 5000, members: membersAt(root) })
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

// config show: JSON the board reads (never a secret). config save: the form's JSON on
// stdin - never argv, where any process could read it. config clear: the file goes.
async function cmdConfig(argv) {
  const sub = argv[0] ?? 'show'
  const path = configPath()
  if (sub === 'show') { out(JSON.stringify(configView())); return 0 }
  if (sub === 'clear') { out(clearConfig(path) ? `cleared: ${path}` : `nothing saved at ${path}`); return 0 }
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
      case 'inbox': return await cmdInbox(rest)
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
        const r = await say(text, cfg, { members: membersAt(process.cwd()) })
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
        const r = spawnSync(process.execPath, ['--test', join(dirname(SELF), 'team.test.mjs')], { stdio: 'inherit' })
        return r.status ?? 1
      }
      default:
        err('usage: team.mjs start|listen|stop|status|say|message|post-status|link|inbox|selftest')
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
