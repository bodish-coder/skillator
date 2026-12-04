// teams-uhura F230: the Microsoft Graph backfill - the channel's messages that arrived while
// the listener or the tunnel was down. Dependency-free Node (fetch, crypto). Pure of the
// filesystem except reading a certificate: team.mjs hands in the token store and the clock.
//
// Two ways in, chosen at setup (`team.mjs graph setup` / `graph save`), saved under the
// "graph" key of ~/.skillator/teams.json (this user only):
//   delegated (default) - a device-code sign-in as the owner: scope ChannelMessage.Read.All
//     + offline_access, a public client id (default: Microsoft Graph Command Line Tools).
//     The access and refresh tokens are cached in ~/.skillator/teams/graph-token.json.
//   app - an app registration: tenant, client id, a client secret or a certificate (PEM
//     with the private key and the certificate); application permission
//     ChannelMessage.Read.All, the client-credentials flow.
// No token, secret or refresh token is ever printed, logged or put on argv.
import { createHash, createSign, createPrivateKey, X509Certificate, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const GRAPH = 'https://graph.microsoft.com'
export const LOGIN = 'https://login.microsoftonline.com'
// Microsoft Graph Command Line Tools (the Graph PowerShell SDK's public client): it may ask
// any delegated Graph scope; the tenant's admin consents to ChannelMessage.Read.All once.
export const DEFAULT_CLIENT_ID = '14d82eec-204b-4c2f-b7e8-296a70dab67e'
export const DELEGATED_SCOPE = `${GRAPH}/ChannelMessage.Read.All offline_access`
export const APP_SCOPE = `${GRAPH}/.default`
export const MODES = ['delegated', 'app']

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TENANT = /^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/
// a channel id: 19:<hex or text>@thread.tacv2 (or .skype); no slash, no query
const CHANNEL = /^19:[A-Za-z0-9_.=-]{1,200}@thread\.[a-z0-9]{1,20}$/i
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g
const one = s => String(s ?? '').replace(CTRL, '').trim()

// --- the channel link a Teams user copies ("Get link to channel"):
// https://teams.microsoft.com/l/channel/19%3a...%40thread.tacv2/General?groupId=<team>&tenantId=<tenant>
export function parseChannelLink(link) {
  let u
  try { u = new URL(String(link ?? '').trim()) } catch { return null }
  if (u.protocol !== 'https:' || !/(^|\.)teams\.(microsoft|cloud\.microsoft)(\.com)?$/i.test(u.hostname)) return null
  const m = /^\/l\/channel\/([^/]+)(?:\/|$)/.exec(u.pathname)
  if (!m) return null
  let channelId
  try { channelId = decodeURIComponent(m[1]) } catch { return null }
  const teamId = u.searchParams.get('groupId') ?? ''
  const tenantId = u.searchParams.get('tenantId') ?? ''
  if (!CHANNEL.test(channelId) || !GUID.test(teamId)) return null
  return { channelId, teamId, ...(GUID.test(tenantId) ? { tenantId } : {}) }
}

// The saved "graph" object (+ environment) as settings; missing pieces stay empty.
// TEAMS_GRAPH_CLIENT_SECRET overrides the saved secret (for a machine with no file).
export function graphSettings(j, env = process.env) {
  const g = j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  const str = k => (typeof g[k] === 'string' ? g[k].trim() : '')
  const mode = MODES.includes(g.mode) ? g.mode : 'delegated'
  return {
    mode,
    tenant: str('tenant') || (mode === 'delegated' ? 'organizations' : ''),
    clientId: str('clientId') || (mode === 'delegated' ? DEFAULT_CLIENT_ID : ''),
    teamId: str('teamId'), channelId: str('channelId'),
    clientSecret: env.TEAMS_GRAPH_CLIENT_SECRET || str('clientSecret'),
    certPath: str('certPath'),
  }
}

// null when the settings can pull, else what is missing (one line, no value echoed).
export function validateGraph(g) {
  if (!g || !MODES.includes(g.mode)) return 'mode: delegated or app'
  if (!GUID.test(g.teamId ?? '')) return 'team id: a GUID (paste the channel link: it carries it)'
  if (!CHANNEL.test(g.channelId ?? '')) return 'channel id: 19:...@thread.tacv2 (paste the channel link: it carries it)'
  if (!TENANT.test(g.tenant ?? '')) return 'tenant: a tenant id or domain'
  if (!GUID.test(g.clientId ?? '')) return 'client id: a GUID'
  if (g.mode === 'app') {
    if (['common', 'organizations', 'consumers'].includes(g.tenant.toLowerCase())) return 'tenant: app mode needs your own tenant id'
    if (!g.clientSecret && !g.certPath) return 'app mode: a client secret or a certificate path'
  }
  return null
}

// Merges a form / stdin object over what is saved: empty keeps; `link` fills the ids.
// clearSecret / clearCert drop a saved one. Validated against `env` too, so app mode whose
// secret lives only in TEAMS_GRAPH_CLIENT_SECRET can be saved. Returns the object to store,
// or throws with the first problem.
export function mergeGraph(saved, input, env = process.env) {
  const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  const c = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const pick = k => (typeof c[k] === 'string' && c[k].trim() ? c[k].trim() : typeof s[k] === 'string' ? s[k] : '')
  const next = { mode: MODES.includes(c.mode) ? c.mode : MODES.includes(s.mode) ? s.mode : 'delegated' }
  for (const k of ['tenant', 'clientId', 'teamId', 'channelId', 'clientSecret', 'certPath']) next[k] = pick(k)
  if (typeof c.link === 'string' && c.link.trim()) {
    const l = parseChannelLink(c.link)
    if (!l) throw new Error('link: not a Teams channel link (Get link to channel: https://teams.microsoft.com/l/channel/...)')
    next.teamId = l.teamId; next.channelId = l.channelId
    if (l.tenantId && !(typeof c.tenant === 'string' && c.tenant.trim())) next.tenant = l.tenantId
  }
  if (c.mode === 'delegated') { next.clientSecret = ''; next.certPath = '' }   // nothing secret kept that is not used
  if (c.clearSecret === true) next.clientSecret = ''
  if (c.clearCert === true) next.certPath = ''
  for (const k of Object.keys(next)) if (next[k] === '') delete next[k]
  const bad = validateGraph(graphSettings(next, env ?? {}))
  if (bad) throw new Error(bad)
  return next
}

// What may be shown: never the secret, only set / not set.
export function graphView(j, signedIn = false) {
  const g = graphSettings(j, {})
  const missing = validateGraph(graphSettings(j))
  return { configured: !missing, missing, mode: g.mode, tenant: g.tenant, clientId: g.clientId,
    teamId: g.teamId || null, channelId: g.channelId || null, clientSecret: !!graphSettings(j).clientSecret,
    certPath: g.certPath || null, signedIn: !!signedIn }
}

// --- tokens ---

const tokenUrl = g => `${LOGIN}/${encodeURIComponent(g.tenant)}/oauth2/v2.0/token`
const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const sameApp = (t, g) => t && t.mode === g.mode && t.clientId === g.clientId && t.tenant === g.tenant

// A client assertion (RFC 7523) signed with the certificate's private key: RS256, x5t = the
// certificate's SHA-1 thumbprint. The PEM holds both blocks.
export function clientAssertion(g, { now = Date.now, read = p => readFileSync(p, 'utf8') } = {}) {
  let pem
  try { pem = read(g.certPath) } catch { throw new Error('certificate: cannot read the certificate file') }
  const certBlock = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(pem)?.[0]
  const keyBlock = /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/.exec(pem)?.[0]
  if (!certBlock || !keyBlock) throw new Error('certificate: the PEM needs the certificate and its unencrypted private key')
  const der = new X509Certificate(certBlock).raw
  const t = Math.floor(now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', x5t: b64url(createHash('sha1').update(der).digest()) }))
  const body = b64url(JSON.stringify({ aud: tokenUrl(g), iss: g.clientId, sub: g.clientId, jti: randomUUID(), nbf: t, iat: t, exp: t + 600 }))
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(createPrivateKey(keyBlock))
  return `${head}.${body}.${b64url(sig)}`
}

const authErr = (code, msg) => Object.assign(new Error(msg), { code })

// The time a call may take: its own cap, cut to what is left of a deadline (none: the cap).
// Nothing left: a 'deadline' error before any request.
const budget = (cap, deadline, now) => {
  if (!Number.isFinite(deadline)) return cap
  const left = deadline - now()
  if (left <= 0) throw authErr('deadline', 'took too long - pull again to continue')
  return Math.min(cap, left)
}

// redirect: 'error' on every call that carries a token, a secret or a code: a redirect
// would replay the request (and its Authorization header) to another host.
async function tokenPost(g, form, { fetch: f = fetch, timeoutMs = 10_000 } = {}) {
  let res
  try {
    res = await f(tokenUrl(g), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'error',
      body: new URLSearchParams(form).toString(), signal: AbortSignal.timeout(timeoutMs) })
  } catch (e) { throw authErr('network', `sign-in service unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
  let j = {}
  try { j = await res.json() } catch { j = {} }
  return { status: res.status, j: j && typeof j === 'object' ? j : {} }
}

// A token from the answer: what the cache keeps (never printed).
const cached = (g, j, now, keepRefresh) => ({
  mode: g.mode, clientId: g.clientId, tenant: g.tenant, access_token: j.access_token,
  expires_at: now() + Math.max(60, Number(j.expires_in) || 3600) * 1000,
  ...(j.refresh_token || keepRefresh ? { refresh_token: j.refresh_token || keepRefresh } : {}),
})

// An access token for Graph: the cached one while it has a minute left (unless `force`),
// else a refresh (delegated) or a new client-credentials token (app). Errors carry a code:
// not-signed-in (run `graph signin`), auth (refused), network, deadline (`deadline` bounds
// the token request too).
export async function accessToken(g, store, { fetch: f = fetch, now = Date.now, force = false, deadline } = {}) {
  const t = store.read()
  if (!force && sameApp(t, g) && typeof t.access_token === 'string' && Number(t.expires_at) - 60_000 > now()) return t.access_token
  if (g.mode === 'delegated') {
    if (!sameApp(t, g) || typeof t.refresh_token !== 'string' || !t.refresh_token) throw authErr('not-signed-in', 'not signed in - ops board: Messages, s, Graph: Sign in (or: node team.mjs graph signin)')
    const { status, j } = await tokenPost(g, { client_id: g.clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token, scope: DELEGATED_SCOPE }, { fetch: f, timeoutMs: budget(10_000, deadline, now) })
    if (status !== 200 || typeof j.access_token !== 'string') {
      if (j.error === 'invalid_grant') { store.clear(); throw authErr('not-signed-in', 'the sign-in expired - ops board: Messages, s, Graph: Sign in (or: node team.mjs graph signin)') }
      throw authErr('auth', `token refresh refused (${one(j.error || 'HTTP ' + status).slice(0, 60)})`)
    }
    const next = cached(g, j, now, t.refresh_token)
    store.write(next)
    return next.access_token
  }
  const form = { client_id: g.clientId, grant_type: 'client_credentials', scope: APP_SCOPE }
  if (g.clientSecret) form.client_secret = g.clientSecret
  else { form.client_assertion_type = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'; form.client_assertion = clientAssertion(g, { now }) }
  const { status, j } = await tokenPost(g, form, { fetch: f, timeoutMs: budget(10_000, deadline, now) })
  if (status !== 200 || typeof j.access_token !== 'string') throw authErr('auth', `app token refused (${one(j.error || 'HTTP ' + status).slice(0, 60)})`)
  const next = cached(g, j, now)
  store.write(next)
  return next.access_token
}

// The device-code sign-in (delegated), in two halves so a board can show the code and
// wait without a terminal (F240): deviceStart asks for a code - { deviceCode, userCode, uri,
// intervalMs, expiresAt }, the device code never shown; devicePoll waits for the owner to
// enter it - 'signed-in' (tokens to the store, never to say()), 'waiting' (`until` reached,
// the code still good), 'cancelled' (`keepGoing` said no); an expired or refused code throws.
export async function deviceStart(g, { fetch: f = fetch, now = Date.now } = {}) {
  if (g.mode !== 'delegated') throw authErr('mode', 'sign-in is for delegated mode; app mode uses its secret or certificate')
  let res
  try {
    res = await f(`${LOGIN}/${encodeURIComponent(g.tenant)}/oauth2/v2.0/devicecode`, { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'error',
      body: new URLSearchParams({ client_id: g.clientId, scope: DELEGATED_SCOPE }).toString(), signal: AbortSignal.timeout(10_000) })
  } catch (e) { throw authErr('network', `sign-in service unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
  const d = await res.json().catch(() => ({}))
  if (res.status !== 200 || typeof d.device_code !== 'string') throw authErr('auth', `device sign-in refused (${one(d.error || 'HTTP ' + res.status).slice(0, 60)})`)
  const code = one(d.user_code)
  const uri = /^https:\/\/(microsoft\.com\/devicelogin|login\.microsoft\.com\/device|aka\.ms\/devicelogin)$/i.test(one(d.verification_uri)) ? one(d.verification_uri) : 'https://microsoft.com/devicelogin'
  if (!/^[A-Za-z0-9-]{4,20}$/.test(code)) throw authErr('auth', 'device sign-in: an unexpected code')
  return { deviceCode: d.device_code, userCode: code, uri, intervalMs: Math.max(1, Number(d.interval) || 5) * 1000,
    expiresAt: now() + Math.max(60, Number(d.expires_in) || 900) * 1000 }
}

export async function devicePoll(g, store, d, { fetch: f = fetch, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), until = Infinity, keepGoing = () => true } = {}) {
  let wait = Math.max(1000, Number(d.intervalMs) || 5000)
  while (now() < d.expiresAt) {
    if (now() >= until) return 'waiting'
    await sleep(wait)
    if (!keepGoing()) return 'cancelled'
    const { status, j } = await tokenPost(g, { client_id: g.clientId, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.deviceCode }, { fetch: f })
    if (status === 200 && typeof j.access_token === 'string') { store.write(cached(g, j, now)); return 'signed-in' }
    if (j.error === 'authorization_pending') continue
    if (j.error === 'slow_down') { wait += 5000; continue }
    throw authErr('auth', `sign-in not finished (${one(j.error || 'HTTP ' + status).slice(0, 60)})`)
  }
  throw authErr('auth', 'sign-in not finished in time - run it again')
}

// Both halves in one go, for a terminal: say(line) shows where to go and the code.
export async function deviceSignIn(g, store, { fetch: f = fetch, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), say = () => {} } = {}) {
  const d = await deviceStart(g, { fetch: f, now })
  say(`open ${d.uri} and enter the code ${d.userCode} (signs in as you; read access to the channel's messages)`)
  await devicePoll(g, store, d, { fetch: f, now, sleep })
  return true
}

// --- reading the channel ---

// Only Graph's own origin gets the bearer token: a nextLink anywhere else is refused.
export const onGraph = u => { try { const x = new URL(u); return x.origin === GRAPH } catch { return false } }
export const retryAfterMs = (h, attempt) => {
  const n = h == null || String(h).trim() === '' ? NaN : Number(h)
  if (Number.isFinite(n) && n >= 0) return Math.min(n, 120) * 1000
  const d = Date.parse(h ?? '')
  return Number.isFinite(d) ? Math.min(Math.max(0, d - Date.now()), 120_000) : Math.min(2 ** attempt, 30) * 1000
}

// One GET: a 401 refreshes the token once; 429 / 503 / 504 wait Retry-After (up to 4
// times) while the deadline allows. Errors carry a code and never the body or the token.
export async function graphGet(url, ctx) {
  if (!onGraph(url)) throw authErr('bad-link', 'refused: a paging link outside graph.microsoft.com')
  let force = false, refreshed = false, tries = 0
  for (;;) {
    const left = ctx.deadline - ctx.now()
    if (left <= 0) throw authErr('deadline', 'took too long - pull again to continue')
    const token = await ctx.token(force)
    force = false
    let res
    const ms = budget(15_000, ctx.deadline, ctx.now)   // the token request may have used the time up
    try { res = await ctx.fetch(url, { headers: { authorization: 'Bearer ' + token, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(ms) }) }
    catch (e) { throw authErr('network', `Graph unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
    if (res.status === 401 && !refreshed) { refreshed = true; force = true; await res.arrayBuffer?.().catch(() => {}); continue }
    if ([429, 503, 504].includes(res.status) && tries < 4) {
      const wait = retryAfterMs(res.headers?.get?.('retry-after'), tries++)
      await res.arrayBuffer?.().catch(() => {})
      if (ctx.now() + wait >= ctx.deadline) throw authErr('throttled', 'Graph is throttling - pull again in a minute')
      await ctx.sleep(wait)
      continue
    }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      const code = one(j?.error?.code || '').slice(0, 60)
      if (res.status === 401) throw authErr('auth', 'Graph refused the token (401) - sign in again (graph signin) or check the app registration')
      if (res.status === 403) throw authErr('forbidden', `Graph said 403${code ? ' ' + code : ''} - ChannelMessage.Read.All not granted (admin consent) or not a member of the team`)
      if (res.status === 404) throw authErr('not-found', 'Graph said 404 - check the team id and channel id (paste the channel link again)')
      throw authErr(res.status >= 500 ? 'server' : 'http', `Graph answered HTTP ${res.status}${code ? ' ' + code : ''}`)
    }
    try { return await res.json() } catch (e) {
      if (e?.name === 'SyntaxError') throw authErr('bad-answer', 'Graph answered with something that is not JSON')
      throw authErr('network', `Graph unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`)   // the body stalled or the link dropped
    }
  }
}

const when = m => Date.parse(m?.createdDateTime ?? '') || 0
const touched = m => Math.max(Date.parse(m?.lastModifiedDateTime ?? '') || 0, when(m))

export const firstPage = g => `${GRAPH}/v1.0/teams/${encodeURIComponent(g.teamId)}/channels/${encodeURIComponent(g.channelId)}/messages?$top=50&$expand=replies`
// a thread's replies link (…/messages/{id}/replies?…) holds replies, not threads
const isRepliesLink = u => { try { return /\/replies$/.test(new URL(u).pathname) } catch { return false } }

// The channel's messages and their replies created at or after `sinceMs`, flat, plus how
// far it got. A work list of links - the channel's pages (50 threads, replies expanded)
// and each thread's further reply pages - read until empty, `maxPages` reads, or the
// deadline. A channel page with no thread touched since `sinceMs` adds no next page.
// `queue`: what is left to read (empty: the read is whole), for messages since
// `queueSince`; a later pull resumes from it (`start`). A resumed read whose links run out
// with budget left goes on from the channel's first page for messages since `thenSinceMs`
// (what was posted meanwhile); without budget left, that first page is what is left.
// The first page is never handed back as a link: `top` says it is still to read (and
// `top` in says so for a resumed read: read after `start`, for the same `sinceMs`).
// Cut short after reading something - any error - partial, with the error (the failing
// link heads the queue); before reading anything: the error is thrown. A thread's replies
// link found by this read answering 403/404 is skipped, not an error (`skipped` counts them).
export async function channelMessages(g, ctx, { sinceMs, maxPages = 20, start = null, top = false, thenSinceMs = sinceMs } = {}) {
  const out = []
  const TOP = firstPage(g)
  const given = Array.isArray(start) ? start.filter(onGraph) : []
  const topLeft = top || given.includes(TOP)   // older cursors stored the top's link itself
  const links = given.filter(u => u !== TOP)
  const resumed = links.length > 0 || topLeft
  let queue = resumed ? [...links, ...(topLeft ? [TOP] : [])] : [TOP]
  let since = sinceMs, fromTop = !links.length   // a stored top: from the top once it is reached
  let pages = 0, skipped = 0, error = null
  try {
    for (;;) {
      if (!queue.length && !fromTop) { queue = [firstPage(g)]; since = thenSinceMs; fromTop = true }
      if (!queue.length || pages + skipped >= maxPages) break
      const sinceMs = since
      const url = queue[0]
      if (url === TOP) fromTop = true
      let page
      try { page = await graphGet(url, ctx) } catch (e) {
        // A261: a thread's replies link this read found that Graph refuses (403/404) answers
        // the same every time - skipped (counted), so the read and the cursor go on. A stored
        // one (an expired $skiptoken?) stays an error: the range is read again for a fresh link.
        if (!isRepliesLink(url) || links.includes(url) || !['forbidden', 'not-found'].includes(e?.code)) throw e
        queue = queue.slice(1)
        skipped++
        continue
      }
      queue = queue.slice(1)
      pages++
      const items = Array.isArray(page?.value) ? page.value : []
      const next = typeof page?.['@odata.nextLink'] === 'string' ? page['@odata.nextLink'] : null
      if (isRepliesLink(url)) {
        for (const r of items) if (when(r) >= sinceMs) out.push({ ...r, isReply: true })
        if (next) queue = [next, ...queue]
        continue
      }
      const more = []
      let fresh = false
      for (const m of items) {
        if (touched(m) < sinceMs) continue
        fresh = true
        if (when(m) >= sinceMs) out.push({ ...m, replies: undefined })
        for (const r of Array.isArray(m.replies) ? m.replies : []) if (when(r) >= sinceMs) out.push({ ...r, isReply: true })
        if (typeof m['replies@odata.nextLink'] === 'string') more.push(m['replies@odata.nextLink'])
      }
      // a thread's remaining replies before the next channel page
      queue = [...more, ...(fresh && next ? [next] : []), ...queue]
    }
  } catch (e) {
    e.fromTop = fromTop   // the failing link: the channel's top (not a stored one)
    if (pages === 0) throw e
    error = e
  }
  if (!queue.length && !fromTop) { queue = [TOP]; since = thenSinceMs }   // the resumed links done, no budget for the top
  return { messages: out, pages, skipped, partial: queue.length > 0, queue: queue.filter(u => u !== TOP), top: queue.includes(TOP), queueSince: since, error }
}
