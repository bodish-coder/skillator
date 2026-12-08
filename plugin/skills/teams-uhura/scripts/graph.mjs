// teams-uhura F230: the Microsoft Graph backfill - the channel's messages that arrived while
// the listener or the tunnel was down. Dependency-free Node (fetch, crypto). Pure of the
// filesystem except reading a certificate: team.mjs hands in the token store and the clock.
//
// Two ways in, chosen at setup (`team.mjs graph setup` / `graph save`), saved under the
// "graph" key of ~/.skillator/teams.json (this user only):
//   delegated (default) - sign in as the owner through an Entra public client.
//     The default client uses device code; a tenant desktop client can use browser PKCE.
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
// F245: the sign-in asks only what a user may consent to alone; each Graph call then names
// the one scope it needs and redeems the refresh token for it (an admin-consent scope not
// yet approved fails that one call with code 'consent', the sign-in kept).
const scopes = names => names.map(n => `${GRAPH}/${n}`).join(' ') + ' offline_access'
const USER_SCOPES = ['Team.ReadBasic.All', 'Channel.ReadBasic.All', 'ChannelMessage.Send']        // a user consents alone
const ADMIN_SCOPES = ['ChannelMessage.Read.All', 'TeamMember.Read.All']                          // a tenant admin, once
export const SIGNIN_SCOPE = scopes(USER_SCOPES)
export const FULL_SCOPE = scopes([...USER_SCOPES, ...ADMIN_SCOPES])
export const DELEGATED_SCOPE = scopes(['ChannelMessage.Read.All'])
export const APP_SCOPE = `${GRAPH}/.default`
export const MODES = ['delegated', 'app']
export const VERIFY_URI = /^https:\/\/(microsoft\.com\/devicelogin|login\.microsoft\.com\/device|aka\.ms\/devicelogin)$/i
export const INBOUND = ['view', 'poll', 'webhook']
export const OUTBOUND = ['graph', 'workflow']
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TENANT = /^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/
// a channel id: 19:<hex or text>@thread.tacv2 (or .skype); no slash, no query
const CHANNEL = /^19:[A-Za-z0-9_.=-]{1,200}@thread\.[a-z0-9]{1,20}$/i
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g
const one = s => String(s ?? '').replace(CTRL, '').trim()

function browserSettings(mode, saved, env) {
  if (mode !== 'delegated') return {}
  const envClient = String(env.TEAMS_GRAPH_BROWSER_CLIENT_ID ?? '').trim()
  const envTenant = String(env.TEAMS_GRAPH_BROWSER_TENANT ?? '').trim()
  const override = !!(envClient || envTenant)
  if (!override && saved.browserSignin !== true) return {}
  const clientId = String(override ? envClient : saved.clientId ?? '').trim().toLowerCase()
  const tenant = String(override ? envTenant : saved.tenant ?? '').trim().toLowerCase()
  if (!GUID.test(clientId) || clientId === DEFAULT_CLIENT_ID || !GUID.test(tenant)) {
    return { browserSigninError: override
      ? 'browser sign-in needs TEAMS_GRAPH_BROWSER_CLIENT_ID and TEAMS_GRAPH_BROWSER_TENANT as GUIDs for your own public client'
      : 'browser sign-in needs the Application (client) ID and Directory (tenant) ID of your Entra desktop app' }
  }
  return { browserSignin: true, clientId, tenant }
}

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
    inbound: INBOUND.includes(g.inbound) ? g.inbound : 'webhook', outbound: OUTBOUND.includes(g.outbound) ? g.outbound : 'workflow',
    ...browserSettings(mode, g, env),
  }
}

// null when the settings can pull, else what is missing (one line, no value echoed).
export function validateGraph(g) {
  if (!g || !MODES.includes(g.mode)) return 'mode: delegated or app'
  if (g.browserSigninError) return g.browserSigninError
  if (!GUID.test(g.teamId ?? '')) return 'team id: a GUID (paste the channel link: it carries it)'
  if (!CHANNEL.test(g.channelId ?? '')) return 'channel id: 19:...@thread.tacv2 (paste the channel link: it carries it)'
  if (!TENANT.test(g.tenant ?? '')) return 'tenant: a tenant id or domain'
  if (!GUID.test(g.clientId ?? '')) return 'client id: a GUID'
  if (g.mode === 'app') {
    if (['common', 'organizations', 'consumers'].includes(g.tenant.toLowerCase())) return 'tenant: app mode needs your own tenant id'
    if (!g.clientSecret && !g.certPath) return 'app mode: a client secret or a certificate path'
  }
  if (g.mode === 'app' && g.outbound === 'graph') return 'Graph posting needs delegated mode (an app registration cannot post)'
  return null
}

// No team or channel is needed to sign in (Connect chooses them afterwards).
export function validateSignin(g) {
  if (!g || g.mode !== 'delegated') return 'mode: delegated (app mode has no sign-in)'
  if (g.browserSigninError) return g.browserSigninError
  if (!TENANT.test(g.tenant ?? '')) return 'tenant: a tenant id or domain'
  if (!GUID.test(g.clientId ?? '')) return 'client id: a GUID'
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
  if (c.browserSignin !== undefined && typeof c.browserSignin !== 'boolean') throw new Error('browser sign-in: use true or false')
  if (next.mode === 'delegated' && (c.browserSignin ?? s.browserSignin) === true) next.browserSignin = true
  if (next.mode === 'delegated' && s.browserSignin === true && c.browserSignin === false) {
    next.tenant = typeof c.tenant === 'string' && c.tenant.trim() ? c.tenant.trim() : next.teamId ? next.tenant : 'organizations'
    next.clientId = typeof c.clientId === 'string' && c.clientId.trim() ? c.clientId.trim() : DEFAULT_CLIENT_ID
  }
  if (typeof c.link === 'string' && c.link.trim()) {
    const l = parseChannelLink(c.link)
    if (!l) throw new Error('link: not a Teams channel link (Get link to channel: https://teams.microsoft.com/l/channel/...)')
    next.teamId = l.teamId; next.channelId = l.channelId
    if (l.tenantId && !next.browserSignin && !(typeof c.tenant === 'string' && c.tenant.trim())) next.tenant = l.tenantId
  }
  if (c.mode === 'delegated') { next.clientSecret = ''; next.certPath = '' }   // nothing secret kept that is not used
  if (c.clearSecret === true) next.clientSecret = ''
  if (c.clearCert === true) next.certPath = ''
  for (const [k, list] of [['inbound', INBOUND], ['outbound', OUTBOUND]]) {
    if (c[k] !== undefined && c[k] !== '' && !list.includes(c[k])) throw new Error(`${k}: ${list.slice(0, -1).join(', ')} or ${list.at(-1)}`)
    next[k] = list.includes(c[k]) ? c[k] : list.includes(s[k]) ? s[k] : ''
  }
  // F245 r3: app mode cannot post, so a Graph outbound carried over from Connect goes back to the
  // Workflows webhook when the backfill switches to app (asked for outright, it is still refused)
  if (next.mode === 'app' && next.outbound === 'graph' && !OUTBOUND.includes(c.outbound)) next.outbound = 'workflow'
  for (const k of Object.keys(next)) if (next[k] === '') delete next[k]
  const savedBrowser = browserSettings(next.mode, next, {})
  if (savedBrowser.browserSigninError) throw new Error(savedBrowser.browserSigninError)
  const settings = graphSettings(next, env ?? {})
  // Browser setup must be saved before Connect can discover the team and channel.
  const signInOnly = next.mode === 'delegated' && !settings.teamId && !settings.channelId &&
    (next.browserSignin || (s.browserSignin === true && c.browserSignin === false))
  const bad = signInOnly ? validateSignin(settings) : validateGraph(settings)
  if (bad) throw new Error(bad)
  return next
}

// What may be shown: never the secret, only set / not set.
export function graphView(j, signedIn = false) {
  const g = graphSettings(j)
  const missing = validateGraph(g)
  return { configured: !missing, missing, mode: g.mode, tenant: g.tenant, clientId: g.clientId,
    teamId: g.teamId || null, channelId: g.channelId || null, clientSecret: !!g.clientSecret,
    certPath: g.certPath || null, signedIn: !!signedIn, inbound: g.inbound, outbound: g.outbound,
    ...(g.mode === 'delegated' && j?.browserSignin === true ? { browserSignin: true } : {}) }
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
async function tokenPost(g, form, { fetch: f = fetch, timeoutMs = 10_000, signal } = {}) {
  let res
  const timer = AbortSignal.timeout(timeoutMs)
  try {
    res = await f(tokenUrl(g), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'error',
      body: new URLSearchParams(form).toString(), signal: signal ? AbortSignal.any([timer, signal]) : timer })
  } catch (e) { throw authErr('network', `sign-in service unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
  let j = {}
  try { j = await res.json() } catch { j = {} }
  return { status: res.status, j: j && typeof j === 'object' ? j : {} }
}

// What the sign-in service refused, in fixed words: the error word and codes only, never
// error_description (it can name accounts).
export function whyAuth(j, status) {
  const codes = Array.isArray(j?.error_codes) ? j.error_codes.map(Number) : []
  const e = one(j?.error || 'HTTP ' + status).slice(0, 60)
  const any = list => codes.some(n => list.includes(n))
  if (any([530035])) return { code: 'policy', message: 'Microsoft Entra Security Defaults blocked sign-in - for device code, configure browser sign-in with your tenant public client (Teams setup)' }
  if (any([50011])) return { code: 'blocked-client', message: 'Microsoft Entra refused the redirect URI - register http://localhost on the Mobile and desktop applications platform' }
  if (j?.suberror === 'consent_required' || e === 'consent_required' || any([65001, 65004, 90094])) return { code: 'consent', message: 'your organisation has not approved this permission (admin consent needed)' }
  if (e === 'unauthorized_client' || any([700016, 7000218, 50105, 500011])) return { code: 'blocked-client', message: 'your organisation does not allow this sign-in app - register your own public client app and put its id in Client id (setup.md section 7)' }
  if (any([53000, 53003, 50076, 50079])) return { code: 'policy', message: "blocked by your organisation's sign-in rules (Conditional Access / MFA) - sign in again, or ask your admin" }
  if (e === 'authorization_declined' || e === 'access_denied') return { code: 'declined', message: `the sign-in was declined (${e})` }
  if (e === 'expired_token' || e === 'code_expired') return { code: 'expired', message: 'the code expired - Connect again' }
  return { code: 'auth', message: `refused (${e})` }
}

// The scopes a cached token was granted; a cache from before F245 was asked for the pull's alone.
const short = s => String(s).toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, '')
const granted = t => (typeof t?.scope === 'string' && t.scope ? t.scope.split(/\s+/).map(short) : ['channelmessage.read.all'])

// A token from the answer: what the cache keeps (never printed). `scope`: what Microsoft
// says it granted (not a secret), else what was asked.
const cached = (g, j, now, keepRefresh, asked) => ({
  mode: g.mode, clientId: g.clientId, tenant: g.tenant, access_token: j.access_token,
  expires_at: now() + Math.max(60, Number(j.expires_in) || 3600) * 1000,
  ...(j.refresh_token || keepRefresh ? { refresh_token: j.refresh_token || keepRefresh } : {}),
  ...(typeof j.scope === 'string' && j.scope ? { scope: j.scope } : asked ? { scope: asked } : {}),
})

// Redeem the loopback authorization response with the same redirect URI and its PKCE verifier.
export async function redeemBrowserCode(g, { code, verifier, redirectUri, scope }, { fetch: f = fetch, now = Date.now, signal } = {}) {
  const { status, j } = await tokenPost(g, {
    grant_type: 'authorization_code', client_id: g.clientId, code, code_verifier: verifier, redirect_uri: redirectUri,
  }, { fetch: f, signal })
  if (status !== 200 || typeof j.access_token !== 'string' || !j.access_token || typeof j.refresh_token !== 'string' || !j.refresh_token) {
    const w = whyAuth(j, status)
    throw authErr(w.code, w.code === 'auth' ? 'Microsoft did not return usable browser sign-in credentials' : w.message)
  }
  return cached(g, j, now, undefined, scope)
}

// An access token for Graph: the cached one while it has a minute left and was granted
// `need` (unless `force`), else a refresh for `need` (delegated) or a new client-credentials
// token (app, which ignores `need`). Errors carry a code: not-signed-in (run `graph signin`),
// consent (that scope not approved - the sign-in kept), auth (refused), network, deadline
// (`deadline` bounds the token request too).
export async function accessToken(g, store, { fetch: f = fetch, now = Date.now, force = false, deadline, need = 'ChannelMessage.Read.All' } = {}) {
  const t = store.read()
  const has = g.mode === 'app' || granted(t).includes(need.toLowerCase())
  if (!force && has && sameApp(t, g) && typeof t.access_token === 'string' && Number(t.expires_at) - 60_000 > now()) return t.access_token
  if (g.mode === 'delegated') {
    if (!sameApp(t, g) || typeof t.refresh_token !== 'string' || !t.refresh_token) throw authErr('not-signed-in', 'not signed in - ops board: Messages, s, Graph: Sign in (or: node team.mjs graph signin)')
    const { status, j } = await tokenPost(g, { client_id: g.clientId, grant_type: 'refresh_token', refresh_token: t.refresh_token, scope: `${GRAPH}/${need} offline_access` }, { fetch: f, timeoutMs: budget(10_000, deadline, now) })
    if (status !== 200 || typeof j.access_token !== 'string') {
      // consent first: one unapproved scope says nothing about the sign-in, so the cache stays
      const w = whyAuth(j, status)
      if (w.code === 'consent') throw authErr('consent', `${need} is not approved for your account - ${ADMIN_SCOPES.includes(need) ? 'a tenant admin approves it once (Connect: Grant as admin)' : 'sign in again (Connect)'}`)
      if (w.code === 'policy') throw authErr('policy', w.message)   // not a plain invalid_grant: the cache stays
      if (j.error === 'invalid_grant') { store.clear(); throw authErr('not-signed-in', 'the sign-in expired - ops board: Messages, s, Graph: Sign in (or: node team.mjs graph signin)') }
      throw authErr('auth', `token refresh refused (${one(j.error || 'HTTP ' + status).slice(0, 60)})`)
    }
    const next = cached(g, j, now, t.refresh_token, need)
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
export async function deviceStart(g, { fetch: f = fetch, now = Date.now, scope = SIGNIN_SCOPE } = {}) {
  if (g.mode !== 'delegated') throw authErr('mode', 'sign-in is for delegated mode; app mode uses its secret or certificate')
  let res
  try {
    res = await f(`${LOGIN}/${encodeURIComponent(g.tenant)}/oauth2/v2.0/devicecode`, { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, redirect: 'error',
      body: new URLSearchParams({ client_id: g.clientId, scope }).toString(), signal: AbortSignal.timeout(10_000) })
  } catch (e) { throw authErr('network', `sign-in service unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
  const d = await res.json().catch(() => ({}))
  if (res.status !== 200 || typeof d.device_code !== 'string') { const w = whyAuth(d, res.status); throw authErr(w.code, `device sign-in: ${w.message}`) }
  const code = one(d.user_code)
  const uri = VERIFY_URI.test(one(d.verification_uri)) ? one(d.verification_uri) : 'https://microsoft.com/devicelogin'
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
    if (status === 200 && typeof j.access_token === 'string') {
      if (!keepGoing() || await store.write(cached(g, j, now, undefined, short(SIGNIN_SCOPE))) === false) return 'cancelled'
      return 'signed-in'
    }
    if (j.error === 'authorization_pending') continue
    if (j.error === 'slow_down') { wait += 5000; continue }
    const w = whyAuth(j, status)
    throw authErr(w.code, w.code === 'auth' ? `sign-in not finished (${one(j.error || 'HTTP ' + status).slice(0, 60)})` : w.message)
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

// One call (GET, or POST with a JSON body): a 401 refreshes the token once; 429 / 503 / 504
// wait Retry-After (up to 4 times) while the deadline allows - a POST only on 429 (a 5xx may
// have posted). Errors carry a code and never the body or the token.
async function graphCall(url, ctx, init) {
  if (!onGraph(url)) throw authErr('bad-link', 'refused: a paging link outside graph.microsoft.com')
  const post = init?.method === 'POST'
  let force = false, refreshed = false, tries = 0
  for (;;) {
    const left = ctx.deadline - ctx.now()
    if (left <= 0) throw authErr('deadline', 'took too long - pull again to continue')
    const token = await ctx.token(force)
    force = false
    let res
    const ms = budget(15_000, ctx.deadline, ctx.now)   // the token request may have used the time up
    try {
      res = await ctx.fetch(url, { ...(post ? { method: 'POST' } : {}),
        headers: { authorization: 'Bearer ' + token, accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
        ...(init?.body ? { body: init.body } : {}), redirect: 'error', signal: AbortSignal.timeout(ms) })
    } catch (e) { throw authErr('network', `Graph unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`) }
    if (res.status === 401 && !refreshed) { refreshed = true; force = true; await res.arrayBuffer?.().catch(() => {}); continue }
    if ((post ? [429] : [429, 503, 504]).includes(res.status) && tries < 4) {
      const wait = retryAfterMs(res.headers?.get?.('retry-after'), tries++)
      await res.arrayBuffer?.().catch(() => {})
      if (ctx.now() + wait >= ctx.deadline) throw Object.assign(authErr('throttled', 'Graph is throttling - pull again in a minute'), { retryAfterMs: wait })
      await ctx.sleep(wait)
      continue
    }
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      const code = one(j?.error?.code || '').slice(0, 60)
      if (res.status === 401) throw authErr('auth', 'Graph refused the token (401) - sign in again (graph signin) or check the app registration')
      if (res.status === 403) throw authErr('forbidden', `Graph said 403${code ? ' ' + code : ''} - ${ctx.need ?? 'ChannelMessage.Read.All'} not granted (admin consent) or not a member of the team`)
      if (res.status === 404) throw authErr('not-found', 'Graph said 404 - check the team id and channel id (paste the channel link again)')
      throw authErr(res.status >= 500 ? 'server' : 'http', `Graph answered HTTP ${res.status}${code ? ' ' + code : ''}`)
    }
    try { return await res.json() } catch (e) {
      if (e?.name === 'SyntaxError') throw authErr('bad-answer', 'Graph answered with something that is not JSON')
      throw authErr('network', `Graph unreachable (${one(e?.cause?.code ?? e?.name ?? 'error')})`)   // the body stalled or the link dropped
    }
  }
}
export const graphGet = (url, ctx) => graphCall(url, ctx)
export const graphPost = (url, body, ctx) => graphCall(url, ctx, { method: 'POST', body: JSON.stringify(body) })

// --- F245: listing for Connect, the team's members, posting to the saved channel ---
// Display names are untrusted directory text: controls out, cut to 80.
const label = s => one(s).slice(0, 80)
async function graphList(url, ctx, maxPages = 5) {
  const out = []
  for (let u = url, n = 0; u && n < maxPages; n++) {
    const page = await graphGet(u, ctx)
    if (Array.isArray(page?.value)) out.push(...page.value)
    u = typeof page?.['@odata.nextLink'] === 'string' ? page['@odata.nextLink'] : null
  }
  return out
}
const guidOrThrow = id => { if (!GUID.test(id ?? '')) throw authErr('bad-id', 'team id: a GUID'); return id }
// F245 r3: /me/joinedTeams takes no OData query options; /members pages through @odata.nextLink (no $top)
export const joinedTeams = async ctx => (await graphList(`${GRAPH}/v1.0/me/joinedTeams`, ctx))
  .filter(t => GUID.test(t?.id ?? '')).map(t => ({ id: t.id.toLowerCase(), name: label(t.displayName) || t.id.toLowerCase() }))
export const teamChannels = async (teamId, ctx) => (await graphList(`${GRAPH}/v1.0/teams/${guidOrThrow(teamId)}/channels?$select=id,displayName,membershipType`, ctx))
  .filter(c => CHANNEL.test(c?.id ?? '')).map(c => ({ id: c.id, name: label(c.displayName) || c.id, kind: label(c.membershipType) || 'standard' }))
export const teamMembers = async (teamId, ctx) => (await graphList(`${GRAPH}/v1.0/teams/${guidOrThrow(teamId)}/members`, ctx))
  .filter(m => GUID.test(m?.userId ?? '')).map(m => ({ id: m.userId.toLowerCase(), email: EMAIL.test(one(m.email)) ? one(m.email).toLowerCase() : '', name: label(m.displayName) }))
export async function postChannelMessage(g, payload, ctx) {
  const j = await graphPost(`${GRAPH}/v1.0/teams/${encodeURIComponent(g.teamId)}/channels/${encodeURIComponent(g.channelId)}/messages`, payload, ctx)
  return { id: typeof j?.id === 'string' || typeof j?.id === 'number' ? String(j.id) : '' }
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
