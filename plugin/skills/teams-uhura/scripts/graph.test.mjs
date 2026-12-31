// F230 teams-uhura: the Microsoft Graph backfill - the channel link, the settings and the two
// auth modes, the token refresh, the pull (paging, dedupe, the since cursor, 401, 429) into
// the inbox. node --test; also run by the ops-board suite (ops/tests/teams.test.mts). Never
// the network, never a sign-in: every fetch here is a mock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync, rmSync, readdirSync, openSync, closeSync } from 'node:fs'
import { createHash, createHmac } from 'node:crypto'
import { get } from 'node:http'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseChannelLink, graphSettings, validateGraph, mergeGraph, graphView, accessToken, graphGet, clientAssertion,
  retryAfterMs, DEFAULT_CLIENT_ID, DELEGATED_SCOPE,
  SIGNIN_SCOPE, FULL_SCOPE, whyAuth, validateSignin, deviceStart, graphPost, joinedTeams, teamChannels, teamMembers, postChannelMessage } from './graph.mjs'
import { pullInbox, graphText, graphRecord, skippedLines, CURSOR, LOCK, SINCE_MARGIN_MS, saveConfig, parseTeam, startListener, tryInboxLock, releaseInboxLock, inboxIds,
  graphTeams, graphChannels, linkMembers, autoPull, AUTO, graphMessage, post, POSTED, openBrowser, openGraphBrowser, graphOf, graphSigninStart, graphSigninWait, cancelGraphSignin, graphDevicePath, graphTokenPath, readIds, ownerIds, BOARD_MARK, isBoardPost, readBots, cardText } from './team.mjs'
import { readInbox, after, writeMarker, READ, appendRecord, cleanRecord, frameMessages } from './inbox.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TEAM_ID = '0f9a1c2e-1111-4000-8000-00000000beef'
const TENANT = '72f988bf-86f1-41af-91ab-2d7cd011db47'
const CHAN = '19:a1b2c3d4e5f6@thread.tacv2'
const LINK = `https://teams.microsoft.com/l/channel/${encodeURIComponent(CHAN)}/General?groupId=${TEAM_ID}&tenantId=${TENANT}`
const AAD_ASHA = '6f0a1c2e-0000-4000-8000-00000000a5a1'
const AAD_EVE = '6f0a1c2e-0000-4000-8000-0000000000e7'
const BASE = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/${encodeURIComponent(CHAN)}/messages?$top=50&$expand=replies`

function repo() {
  const r = mkdtempSync(join(tmpdir(), 'uhura-graph-'))
  mkdirSync(join(r, '.git', 'skillator'), { recursive: true })
  mkdirSync(join(r, '.skillator'))
  writeFileSync(join(r, '.skillator/team.md'), '- @asha: asha@x.com\n  name: Asha Rao\n')
  writeFileSync(join(r, '.git/skillator/teams-ids.json'), JSON.stringify({ [AAD_ASHA]: 'asha@x.com' }))
  return r
}

// a config file (the graph key) and a state dir, both outside the repo
function env(graph = { mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }) {
  const home = mkdtempSync(join(tmpdir(), 'uhura-home-'))
  const cfg = join(home, 'teams.json')
  writeFileSync(cfg, JSON.stringify({ token: 'dG9r', graph }))
  return { SKILLATOR_TEAMS_CONFIG: cfg, SKILLATOR_TEAMS_STATE: join(home, 'state') }
}

const memStore = (t = {}) => { let v = t; return { read: () => v, write: x => { v = x }, clear: () => { v = {} }, get value() { return v } } }
const signedIn = (over = {}) => memStore({ mode: 'delegated', clientId: DEFAULT_CLIENT_ID, tenant: TENANT, access_token: 'AT1', expires_at: Date.now() + 3600_000, refresh_token: 'RT1', ...over })

const BROWSER_CLIENT = 'abc00000-0000-4000-8000-000000000001'
test('saved browser sign-in can connect before channel selection and keeps its registration on channel save', async () => {
  assert.throws(() => mergeGraph({}, { browserSignin: true, tenant: TENANT }, {}), /Application \(client\) ID/)
  const saved = mergeGraph({}, { browserSignin: true, clientId: BROWSER_CLIENT.toUpperCase(), tenant: TENANT }, {})
  assert.equal(graphView(saved).browserSignin, true)
  assert.equal(graphView(saved).configured, false)
  const e = env(saved)
  assert.equal(graphOf(e).clientId, BROWSER_CLIENT)
  assert.equal((await graphSigninStart({ env: e, fetch: () => assert.fail('PKCE must not request a device code') })).result, 'browser')
  await cancelGraphSignin({ env: e })

  const withChannel = mergeGraph(saved, { mode: 'delegated', teamId: TEAM_ID, channelId: CHAN }, {})
  assert.equal(graphSettings(withChannel, {}).clientId, BROWSER_CLIENT)
  assert.equal(graphSettings(withChannel, {}).tenant, TENANT)
  const back = mergeGraph(withChannel, { browserSignin: false }, {})
  assert.equal(graphSettings(back, {}).clientId, DEFAULT_CLIENT_ID)
  assert.equal(graphSettings(back, {}).browserSignin, undefined)

  const legacy = mergeGraph({}, { link: LINK, clientId: BROWSER_CLIENT }, {})
  assert.equal(graphSettings(legacy, {}).clientId, BROWSER_CLIENT)
  assert.equal(graphSettings(legacy, {}).browserSignin, undefined)
  const override = graphSettings(saved, { TEAMS_GRAPH_BROWSER_TENANT: TENANT, TEAMS_GRAPH_BROWSER_CLIENT_ID: TEAM_ID })
  assert.equal(override.clientId, TEAM_ID)
})

const browserEnv = () => ({ ...env(), TEAMS_GRAPH_BROWSER_CLIENT_ID: BROWSER_CLIENT, TEAMS_GRAPH_BROWSER_TENANT: TENANT })
const localCallback = (location, path, host = location.host) => new Promise((resolve, reject) => {
  get({ hostname: '127.0.0.1', port: location.port, path, headers: { host } }, res => {
    let body = ''
    res.setEncoding('utf8')
    res.on('data', chunk => { body += chunk })
    res.on('end', () => resolve({ status: res.statusCode, body }))
    res.on('error', reject)
  }).on('error', reject)
})

test('Graph browser sign-in uses the tenant public client, an IPv4 loopback listener and S256 PKCE', async () => {
  const e = browserEnv()
  assert.equal(graphOf(e).clientId, BROWSER_CLIENT)
  assert.equal(graphOf(e).tenant, TENANT)
  assert.equal(graphSettings({ mode: 'app', clientId: TEAM_ID }, e).clientId, TEAM_ID)
  expectBrowserProfileError(await graphSigninStart({ env: { ...e, TEAMS_GRAPH_BROWSER_TENANT: '' } }))
  expectBrowserProfileError(await graphSigninStart({ env: { ...e, TEAMS_GRAPH_BROWSER_CLIENT_ID: DEFAULT_CLIENT_ID } }))
  const start = await graphSigninStart({ env: e, admin: true, fetch: () => assert.fail('no device endpoint') })
  assert.deepEqual(start, { result: 'browser' })
  const pending = readFileSync(graphDevicePath(e), 'utf8')
  assert.doesNotMatch(pending, /code|token|verifier/i)
  let url
  let interactions
  const authCode = 'example-authorization-code'
  const result = await graphSigninWait({ env: e, capMs: 15_000, opener: value => {
    url = new URL(value)
    const location = new URL(url.searchParams.get('redirect_uri'))
    const state = url.searchParams.get('state')
    interactions = (async () => {
      assert.equal(location.hostname, 'localhost')
      assert.ok(Number(location.port) > 0)
      assert.equal((await localCallback(location, '/other')).status, 404)
      assert.equal((await localCallback(location, '/?state=wrong&code=refuse')).status, 400)
      assert.equal((await localCallback(location, `/?state=${state}&code=refuse`, 'remote.example')).status, 404)
      const res = await localCallback(location, `/?state=${state}&code=${authCode}`)
      assert.equal(res.status, 200)
      assert.ok(!res.body.includes(authCode) && !res.body.includes(state))
    })()
    return true
  }, fetch: async (address, request) => {
    const q = url.searchParams
    assert.equal(url.origin, 'https://login.microsoftonline.com')
    assert.equal(url.pathname, `/${TENANT}/oauth2/v2.0/authorize`)
    assert.equal(q.get('client_id'), BROWSER_CLIENT)
    assert.equal(q.get('code_challenge_method'), 'S256')
    assert.equal(q.get('prompt'), 'select_account')
    assert.equal(q.get('scope'), FULL_SCOPE)
    assert.equal(address, `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`)
    assert.equal(request.redirect, 'error')
    const form = new URLSearchParams(request.body)
    assert.equal(form.get('grant_type'), 'authorization_code')
    assert.equal(form.get('client_id'), BROWSER_CLIENT)
    assert.equal(form.get('redirect_uri'), q.get('redirect_uri'))
    assert.equal(form.get('code'), authCode)
    assert.equal(form.has('client_secret'), false)
    assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), q.get('code_challenge'))
    return new Response(JSON.stringify({ access_token: 'private-access', refresh_token: 'private-refresh' }))
  } })
  await interactions
  assert.deepEqual(result, { result: 'signedin' })
  assert.equal(existsSync(graphDevicePath(e)), false)
  const cache = JSON.parse(readFileSync(graphTokenPath(e), 'utf8'))
  assert.equal(cache.refresh_token, 'private-refresh')
  assert.equal(cache.clientId, BROWSER_CLIENT)
  assert.equal(cache.scope, FULL_SCOPE)
})

function expectBrowserProfileError(result) {
  assert.equal(result.result, 'failed')
  assert.match(result.why, /TEAMS_GRAPH_BROWSER_CLIENT_ID and TEAMS_GRAPH_BROWSER_TENANT/)
}

test('Graph browser sign-in closes on cancellation, timeout, or browser launch failure', async () => {
  const e = browserEnv()
  const noNetwork = () => assert.fail('no token exchange')
  await graphSigninStart({ env: e })
  assert.equal((await graphSigninWait({ env: e, opener: () => false, fetch: noNetwork })).code, 'browser')
  assert.equal(existsSync(graphDevicePath(e)), false)
  await graphSigninStart({ env: e })
  assert.equal((await graphSigninWait({ env: e, opener: () => true, capMs: 25, fetch: noNetwork })).code, 'expired')
  assert.equal(existsSync(graphDevicePath(e)), false)
  await graphSigninStart({ env: e })
  assert.deepEqual(await graphSigninWait({ env: e, opener: () => {
    rmSync(graphDevicePath(e))
    return true
  }, fetch: noNetwork }), { result: 'cancelled' })
  assert.equal(existsSync(graphTokenPath(e)), false)
})

test('Graph browser sign-in cancels a pending exchange without writing a late token', async () => {
  const e = browserEnv()
  await graphSigninStart({ env: e })
  let interaction
  const result = await graphSigninWait({ env: e, opener: value => {
    const url = new URL(value)
    const location = new URL(url.searchParams.get('redirect_uri'))
    interaction = localCallback(location, `/?state=${url.searchParams.get('state')}&code=late`)
    return true
  }, fetch: async () => {
    await cancelGraphSignin({ env: e })
    return new Response(JSON.stringify({ access_token: 'late-access', refresh_token: 'late-refresh' }))
  } })
  await interaction
  assert.deepEqual(result, { result: 'cancelled' })
  assert.equal(existsSync(graphTokenPath(e)), false)
})

// The token commit and a signout wait for one lock; `first` gets it. The turn is fixed, not raced: the commit reads the
// state folder just before it asks for the lock, and there the release and the signout's wait get their timers, of the
// 25 ms the commit waits too. Equal timers of one turn fire in the order they were set.
async function signoutBesideCommit(first) {
  const e = browserEnv()
  await graphSigninStart({ env: e })
  const filename = 'graph-signin.lock'
  let interaction, signout, lock
  const start = () => { signout = cancelGraphSignin({ env: e, signout: true }) }
  const env = new Proxy(e, { get(target, key) {
    if (key === 'SKILLATOR_TEAMS_STATE' && lock && !signout) {
      const held = lock
      lock = null
      setTimeout(() => releaseInboxLock(e.SKILLATOR_TEAMS_STATE, held, filename), 25)
      if (first === 'signout') start(); else queueMicrotask(start)
    }
    return target[key]
  } })
  const result = await graphSigninWait({ env, opener: value => {
    const url = new URL(value)
    const location = new URL(url.searchParams.get('redirect_uri'))
    interaction = localCallback(location, `/?state=${url.searchParams.get('state')}&code=late`)
    return true
  }, fetch: async () => {
    lock = tryInboxLock(e.SKILLATOR_TEAMS_STATE, { filename })
    assert.ok(lock)
    return new Response(JSON.stringify({ access_token: 'late-access', refresh_token: 'late-refresh' }))
  } })
  await interaction
  const written = existsSync(graphTokenPath(e))
  await signout
  assert.equal(existsSync(graphTokenPath(e)), false)
  assert.equal(existsSync(graphDevicePath(e)), false)
  return { result, written }
}

test('Graph browser sign-in: a signout that gets the lock before the token commit cancels it', async () => {
  assert.deepEqual(await signoutBesideCommit('signout'), { result: { result: 'cancelled' }, written: false })
})

test('Graph browser sign-in: a signout that gets the lock after the token commit clears the token', async () => {
  assert.deepEqual((await signoutBesideCommit('commit')).result, { result: 'signedin' })
})

test('Graph browser completion cannot erase a replacement attempt', async () => {
  const e = browserEnv()
  await graphSigninStart({ env: e })
  const first = JSON.parse(readFileSync(graphDevicePath(e), 'utf8')).browserAttempt
  let replacement
  let interaction
  const result = await graphSigninWait({ env: e, opener: value => {
    const url = new URL(value)
    const location = new URL(url.searchParams.get('redirect_uri'))
    interaction = localCallback(location, `/?state=${url.searchParams.get('state')}&code=old`)
    return true
  }, fetch: async () => {
    assert.deepEqual(await graphSigninStart({ env: e }), { result: 'browser' })
    replacement = JSON.parse(readFileSync(graphDevicePath(e), 'utf8'))
    return new Response(JSON.stringify({ access_token: 'late-access', refresh_token: 'late-refresh' }))
  } })
  await interaction
  assert.deepEqual(result, { result: 'cancelled' })
  assert.equal(existsSync(graphTokenPath(e)), false)
  assert.notEqual(replacement.browserAttempt, first)
  assert.deepEqual(JSON.parse(readFileSync(graphDevicePath(e), 'utf8')), replacement)
})

test('Graph browser denial does not disclose the authorization error description', async () => {
  const e = browserEnv()
  await graphSigninStart({ env: e })
  let interaction
  const result = await graphSigninWait({ env: e, capMs: 15_000, opener: value => {
    const url = new URL(value)
    const location = new URL(url.searchParams.get('redirect_uri'))
    interaction = localCallback(location, '/?' + new URLSearchParams({
      state: url.searchParams.get('state'),
      error: 'access_denied',
      error_description: 'AADSTS50011: private account metadata',
    }))
    return true
  }, fetch: () => assert.fail('no token exchange') })
  assert.doesNotMatch((await interaction).body, /private account metadata/)
  assert.equal(result.result, 'failed')
  assert.equal(result.code, 'blocked-client')
  assert.match(result.why, /register http:\/\/localhost/)
  assert.doesNotMatch(result.why, /private account metadata/)
  assert.equal(existsSync(graphTokenPath(e)), false)
})

test('Graph browser opener accepts only the Entra authorization endpoint and device-code policy has a recovery path', () => {
  const options = { platform: 'win32', spawn: () => ({ on() {}, unref() {} }) }
  const uri = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize?response_type=code`
  assert.equal(openBrowser(uri, options), false)
  assert.equal(openGraphBrowser(uri, options), true)
  assert.equal(openGraphBrowser(uri.replace('microsoftonline.com', 'microsoftonline.com.example'), options), false)
  assert.equal(openGraphBrowser(uri.replace('/authorize', '/token'), options), false)
  assert.equal(openGraphBrowser(uri + '#unexpected', options), false)
  assert.match(whyAuth({ error_codes: [530035] }, 400).message, /Security Defaults.*configure browser sign-in/)
})

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const msg = (id, created, over = {}) => ({
  id, messageType: 'message', createdDateTime: created, lastModifiedDateTime: created, deletedDateTime: null,
  from: { user: { id: AAD_ASHA, displayName: 'Asha Rao' } },
  body: { contentType: 'html', content: `<p><at id="0">skillator</at> message ${id}</p>` },
  mentions: [{ id: 0, mentionText: 'skillator', mentioned: { application: { id: 'bot', displayName: 'skillator' } } }],
  replies: [], ...over,
})

// A fake Graph + login: routes[url] is a list of answers, used in order (the last repeats).
function fakeFetch(routes) {
  const calls = []
  const f = async (url, init = {}) => {
    const u = String(url)
    calls.push({ url: u, init })
    const key = Object.keys(routes).find(k => u === k || (k.endsWith('*') && u.startsWith(k.slice(0, -1))))
    if (!key) return json({ error: { code: 'NotFound' } }, 404)
    const list = routes[key]
    const a = list.length > 1 ? list.shift() : list[0]
    return typeof a === 'function' ? a(u, init) : a()
  }
  return { f, calls }
}

// --- the link, the settings, the modes ---

test('a pasted channel link gives the team id, channel id and tenant', () => {
  assert.deepEqual(parseChannelLink(LINK), { channelId: CHAN, teamId: TEAM_ID, tenantId: TENANT })
  assert.equal(parseChannelLink(LINK.replace('teams.microsoft.com', 'evil.example.com')), null)
  assert.equal(parseChannelLink(LINK.replace(`groupId=${TEAM_ID}&`, '')), null)
  assert.equal(parseChannelLink('http' + LINK.slice(5)), null)
  assert.equal(parseChannelLink('not a link'), null)
})

test('settings: delegated is the default with the public client; app needs its own tenant and a secret or cert', () => {
  const d = graphSettings({ teamId: TEAM_ID, channelId: CHAN }, {})
  assert.equal(d.mode, 'delegated')
  assert.equal(d.clientId, DEFAULT_CLIENT_ID)
  assert.equal(d.tenant, 'organizations')
  assert.equal(validateGraph(d), null)
  const a = graphSettings({ mode: 'app', teamId: TEAM_ID, channelId: CHAN, tenant: 'organizations', clientId: TEAM_ID }, {})
  assert.match(validateGraph(a), /own tenant/)
  assert.match(validateGraph({ ...a, tenant: TENANT }), /secret or a certificate/)
  assert.equal(validateGraph({ ...a, tenant: TENANT, clientSecret: 's3cret' }), null)
  assert.equal(validateGraph({ ...a, tenant: TENANT, certPath: '/k.pem' }), null)
  assert.equal(graphSettings({ mode: 'app' }, { TEAMS_GRAPH_CLIENT_SECRET: 'from-env' }).clientSecret, 'from-env')
  assert.match(validateGraph(graphSettings({ teamId: TEAM_ID, channelId: 'General' }, {})), /channel id/)
  assert.match(validateGraph(graphSettings({}, {})), /team id/)
})

test('mergeGraph: a link fills the ids, empty keeps, delegated drops the secret; the view never shows it', () => {
  const g = mergeGraph({}, { mode: 'app', link: LINK, clientId: TEAM_ID, clientSecret: 's3cret' })
  assert.deepEqual(g, { mode: 'app', tenant: TENANT, clientId: TEAM_ID, teamId: TEAM_ID, channelId: CHAN, clientSecret: 's3cret' })
  assert.deepEqual(mergeGraph(g, { clientSecret: '' }), g)                   // empty keeps
  const d = mergeGraph(g, { mode: 'delegated', clientId: DEFAULT_CLIENT_ID })
  assert.equal(d.clientSecret, undefined)
  assert.throws(() => mergeGraph({}, { link: 'https://example.com/x' }), /not a Teams channel link/)
  assert.throws(() => mergeGraph({}, { mode: 'app', link: LINK }), /client id|secret/)
  const v = graphView(g)
  assert.equal(v.clientSecret, true)
  assert.equal(v.configured, true)
  assert.ok(!JSON.stringify(v).includes('s3cret'))
})

test('saving the webhook form keeps the graph settings', () => {
  const home = mkdtempSync(join(tmpdir(), 'uhura-home-'))
  const p = join(home, 'teams.json')
  writeFileSync(p, JSON.stringify({ token: 'dG9rZW4=', graph: { mode: 'delegated', teamId: TEAM_ID, channelId: CHAN } }))
  saveConfig(p, { token: '', workflowUrl: '', port: 3978, statusPosts: false }, null)
  assert.deepEqual(JSON.parse(readFileSync(p, 'utf8')).graph, { mode: 'delegated', teamId: TEAM_ID, channelId: CHAN })
})

test('a certificate PEM without both blocks is refused before any request', () => {
  const g = { tenant: TENANT, clientId: TEAM_ID, certPath: 'x.pem' }
  assert.throws(() => clientAssertion(g, { read: () => '-----BEGIN CERTIFICATE-----\nAA\n-----END CERTIFICATE-----' }), /private key/)
  assert.throws(() => clientAssertion(g, { read: () => { throw new Error('ENOENT') } }), /cannot read/)
})

// --- tokens ---

test('accessToken: a fresh cached token is used; an old one is refreshed and the new refresh token kept', async () => {
  const g = graphSettings({ teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }, {})
  const fresh = signedIn()
  const none = fakeFetch({})
  assert.equal(await accessToken(g, fresh, { fetch: none.f }), 'AT1')
  assert.equal(none.calls.length, 0)
  const old = signedIn({ expires_at: Date.now() - 1 })
  const net = fakeFetch({ [`https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`]: [() => json({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 })] })
  assert.equal(await accessToken(g, old, { fetch: net.f }), 'AT2')
  const body = new URLSearchParams(net.calls[0].init.body)
  assert.equal(body.get('grant_type'), 'refresh_token')
  assert.equal(body.get('refresh_token'), 'RT1')
  assert.equal(body.get('scope'), DELEGATED_SCOPE)
  assert.ok(!net.calls[0].url.includes('RT1'))                          // never in the URL
  assert.equal(old.value.refresh_token, 'RT2')
})

test('accessToken: no sign-in, or an expired grant, says run graph signin (and forgets the dead token)', async () => {
  const g = graphSettings({ teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }, {})
  await assert.rejects(accessToken(g, memStore(), { fetch: fakeFetch({}).f }), e => e.code === 'not-signed-in' && /graph signin/.test(e.message))
  const st = signedIn({ expires_at: 0 })
  const net = fakeFetch({ 'https://login.microsoftonline.com/*': [() => json({ error: 'invalid_grant' }, 400)] })
  await assert.rejects(accessToken(g, st, { fetch: net.f }), e => e.code === 'not-signed-in')
  assert.deepEqual(st.value, {})
  // a token cached for another client id is not used
  await assert.rejects(accessToken({ ...g, clientId: TEAM_ID }, signedIn(), { fetch: fakeFetch({}).f }), e => e.code === 'not-signed-in')
})

test('accessToken (app): client credentials, the secret in the body', async () => {
  const g = graphSettings({ mode: 'app', tenant: TENANT, clientId: TEAM_ID, teamId: TEAM_ID, channelId: CHAN, clientSecret: 's3cret' }, {})
  const st = memStore()
  const net = fakeFetch({ 'https://login.microsoftonline.com/*': [() => json({ access_token: 'APP1', expires_in: 3600 })] })
  assert.equal(await accessToken(g, st, { fetch: net.f }), 'APP1')
  const body = new URLSearchParams(net.calls[0].init.body)
  assert.equal(body.get('grant_type'), 'client_credentials')
  assert.equal(body.get('client_secret'), 's3cret')
  assert.equal(body.get('scope'), 'https://graph.microsoft.com/.default')
  assert.equal(st.value.refresh_token, undefined)
})

// --- reading Graph ---

test('graphGet: a paging link off graph.microsoft.com never gets the token', async () => {
  const ctx = { fetch: fakeFetch({}).f, now: Date.now, deadline: Date.now() + 5000, sleep: async () => {}, token: async () => 'AT' }
  await assert.rejects(graphGet('https://evil.example.com/v1.0/x', ctx), e => e.code === 'bad-link')
  assert.equal(retryAfterMs('3', 0), 3000)
  assert.equal(retryAfterMs(null, 2), 4000)
})

test('graphText: the bot mention out, people as @Name, markup and controls out', () => {
  const m = msg('1', '2026-12-01T10:00:00Z', {
    body: { contentType: 'html', content: '<p><at id="0">skillator</at> ask <at id="1">Vidul</at>&nbsp;about F12\u0007</p><p>line two</p>' },
    mentions: [{ id: 0, mentioned: { application: { id: 'b' } } }, { id: 1, mentioned: { user: { id: 'u' } } }],
  })
  assert.equal(graphText(m), 'ask @Vidul about F12\nline two')
  assert.equal(graphText({ body: { contentType: 'text', content: 'a < b > c' } }), 'a < b > c')
  const team = parseTeam('- @asha: asha@x.com\n')
  const ids = new Map([[AAD_ASHA, 'asha@x.com']])
  assert.equal(graphRecord(msg('2', 'x', { from: { application: { id: 'bot' } } }), team, ids).drop, 'not-a-person')
  assert.equal(graphRecord(msg('2', 'x', { from: { user: { id: AAD_EVE } } }), team, ids).drop, 'sender-unlinked')
  assert.equal(graphRecord(msg('2', 'x', { messageType: 'systemEventMessage' }), team, ids).drop, 'not-a-message')
  assert.equal(graphRecord(msg('2', 'x', { deletedDateTime: '2026-12-01T10:00:00Z' }), team, ids).drop, 'deleted')
})

// --- the pull ---

const pull = (r, e, fetchy, extra = {}) => pullInbox({ root: r, env: e, fetch: fetchy.f, sleep: async () => {}, store: signedIn(), ...extra })

test('pull: every page through @odata.nextLink, replies too, senders filtered, appended oldest first and unread', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  appendRecord(box, { ts: '2026-11-30T09:00:00.000Z', from: '@asha', email: 'asha@x.com', text: 'old', id: '100' })
  writeMarker(box, READ, '100')                                       // everything so far read
  const recent = new Date(Date.now() - 3600_000).toISOString()
  const older = new Date(Date.now() - 7200_000).toISOString()
  const net = fakeFetch({
    [BASE]: [() => json({ value: [msg('300', recent, { replies: [msg('301', recent, { body: { contentType: 'text', content: 'a reply' } })] }),
      msg('299', recent, { from: { user: { id: AAD_EVE } } })], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/next-page' })],
    'https://graph.microsoft.com/v1.0/next-page': [() => json({ value: [msg('200', older), msg('201', older, { from: { application: { id: 'x' } } })] })],
  })
  const res = await pull(r, e, net)
  assert.equal(res.result, 'pulled')
  assert.equal(res.pulled, 3)
  assert.deepEqual(res.dropped, { 'sender-unlinked': 1, 'not-a-person': 1 })
  assert.equal(res.pages, 2)
  assert.ok(net.calls.every(c => c.init.headers.authorization === 'Bearer AT1'))
  const recs = readInbox(box)
  assert.deepEqual(recs.map(x => x.id), ['100', '200', '300', '301'])
  assert.equal(recs[2].text, 'message 300')
  assert.equal(recs[2].from, '@asha')
  assert.deepEqual(after(recs, '100').map(x => x.id), ['200', '300', '301'])   // unread, as the listener's are
  const cur = JSON.parse(readFileSync(join(box, CURSOR), 'utf8'))
  assert.equal(cur.channel, `${TEAM_ID}/${CHAN}`)
  // review 3: the cursor sits SINCE_MARGIN_MS (5 min) before the newest message read
  assert.equal(cur.since, new Date(Date.parse(recent) - SINCE_MARGIN_MS).toISOString())
  assert.equal(cur.resume, undefined)
})

test('review 3: a message Graph lists late, just before the newest one read, is still pulled next time', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const t = Date.now() - 3600_000
  const first = fakeFetch({ [BASE]: [() => json({ value: [msg('900', new Date(t).toISOString())] })] })
  assert.equal((await pull(r, e, first)).pulled, 1)
  // a message created 2 minutes before 900 shows up only now
  const late = fakeFetch({ [BASE]: [() => json({ value: [msg('900', new Date(t).toISOString()), msg('899', new Date(t - 120_000).toISOString())] })] })
  assert.equal((await pull(r, e, late)).pulled, 1)
  assert.deepEqual(readInbox(box).map(x => x.id), ['900', '899'])
})

test('pull: a second pull reads from the cursor, stops at a stale page and appends nothing twice', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const t1 = new Date(Date.now() - 3600_000).toISOString()
  const page = () => json({ value: [msg('500', t1), msg('400', '2020-01-01T00:00:00Z')], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/more' })
  const older = () => json({ value: [msg('390', '2020-01-01T00:00:00Z')] })
  const first = fakeFetch({ [BASE]: [page], 'https://graph.microsoft.com/v1.0/more': [older] })
  assert.equal((await pull(r, e, first)).pulled, 1)                    // 400 is older than 7 days
  const second = fakeFetch({ [BASE]: [page], 'https://graph.microsoft.com/v1.0/more': [older] })
  const res = await pull(r, e, second)
  assert.equal(res.pulled, 0)                                         // 500 again: deduped on id
  assert.equal(res.partial, false)
  assert.deepEqual(readInbox(box).map(x => x.id), ['500'])
  // a whole page older than the cursor ends the read
  const stale = fakeFetch({ [BASE]: [() => json({ value: [msg('400', '2020-01-01T00:00:00Z')], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/more' })] })
  await pull(r, e, stale)
  assert.equal(stale.calls.length, 1)
  // --days reads further back than the cursor
  const back = fakeFetch({ [BASE]: [() => json({ value: [msg('450', new Date(Date.now() - 3 * 86_400_000).toISOString())] })] })
  assert.equal((await pull(r, e, back, { days: 5, forceDays: true })).pulled, 1)
})

test('review 1: a pull cut short at maxPages resumes from where it stopped, then moves the cursor', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const P2 = 'https://graph.microsoft.com/v1.0/p2', P3 = 'https://graph.microsoft.com/v1.0/p3'
  const tA = Date.now() - 3600_000
  const routes = () => ({
    [BASE]: [() => json({ value: [msg('A', new Date(tA).toISOString())], '@odata.nextLink': P2 })],
    [P2]: [() => json({ value: [msg('B', new Date(tA - 3600_000).toISOString())], '@odata.nextLink': P3 })],
    [P3]: [() => json({ value: [msg('C', new Date(tA - 7200_000).toISOString())] })],
  })
  const n1 = fakeFetch(routes())
  const r1 = await pull(r, e, n1, { maxPages: 1 })
  assert.equal(r1.pulled, 1); assert.equal(r1.partial, true)
  let cur = JSON.parse(readFileSync(join(box, CURSOR), 'utf8'))
  assert.deepEqual(cur.resume.queue, [P2])
  assert.equal(cur.since, undefined)                                  // the main cursor waits for a whole read
  const n2 = fakeFetch(routes())
  const r2 = await pull(r, e, n2, { maxPages: 1 })
  assert.equal(n2.calls[0].url, P2)                                   // not the newest page again
  assert.equal(r2.pulled, 1); assert.equal(r2.partial, true)
  const n3 = fakeFetch(routes())
  const r3 = await pull(r, e, n3)
  assert.equal(n3.calls[0].url, P3)
  assert.equal(r3.partial, false)
  assert.deepEqual(readInbox(box).map(x => x.id), ['A', 'B', 'C'])
  cur = JSON.parse(readFileSync(join(box, CURSOR), 'utf8'))
  assert.equal(cur.resume, undefined)
  assert.equal(cur.since, new Date(tA - SINCE_MARGIN_MS).toISOString())   // the newest of the whole read
  // a continuation Graph no longer takes is dropped: the next pull starts over from the cursor
  writeFileSync(join(box, CURSOR), JSON.stringify({ ...cur, resume: { queue: ['https://graph.microsoft.com/v1.0/gone'], since: cur.since, newest: cur.since } }))
  const n4 = fakeFetch({})
  assert.equal((await pull(r, e, n4)).result, 'failed')
  assert.equal(JSON.parse(readFileSync(join(box, CURSOR), 'utf8')).resume, undefined)
})

test('review 2: replies left at the page limit are read by the next pull before the cursor moves', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const t = new Date(Date.now() - 600_000).toISOString()
  const R1 = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/x/messages/700/replies?$skiptoken=1`
  const R2 = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/x/messages/700/replies?$skiptoken=2`
  const reply = id => msg(id, t, { body: { contentType: 'text', content: 'reply ' + id } })
  const routes = () => ({
    [BASE]: [() => json({ value: [msg('700', t, { replies: [reply('701')], 'replies@odata.nextLink': R1 })] })],
    [R1]: [() => json({ value: [reply('702')], '@odata.nextLink': R2 })],
    [R2]: [() => json({ value: [reply('703')] })],
  })
  const r1 = await pull(r, e, fakeFetch(routes()), { maxPages: 2 })
  assert.equal(r1.partial, true)
  assert.deepEqual(JSON.parse(readFileSync(join(box, CURSOR), 'utf8')).resume.queue, [R2])
  const n2 = fakeFetch(routes())
  const r2 = await pull(r, e, n2)
  assert.equal(n2.calls[0].url, R2)
  assert.equal(r2.partial, false)
  assert.deepEqual(readInbox(box).map(x => x.id), ['700', '701', '702', '703'])
})

test('review 4: the pull deadline bounds the token request too', async () => {
  const g = graphSettings({ teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }, {})
  const never = { calls: 0 }
  // a server that never answers; the timer only keeps the test's event loop alive (AbortSignal.timeout's is unref'd)
  const hang = async (u, init) => {
    never.calls++
    return new Promise((_, rej) => {
      const keep = setTimeout(() => rej(new Error('not aborted in 5 s')), 5000)
      init.signal.addEventListener('abort', () => { clearTimeout(keep); rej(init.signal.reason) })
    })
  }
  // nothing left: refused before any request
  await assert.rejects(accessToken(g, signedIn({ expires_at: 0 }), { fetch: hang, deadline: Date.now() - 1 }), e => e.code === 'deadline')
  assert.equal(never.calls, 0)
  // 300 ms left: the refresh gives up then, not at its own 10 s
  const t0 = Date.now()
  await assert.rejects(accessToken(g, signedIn({ expires_at: 0 }), { fetch: hang, deadline: Date.now() + 300 }), e => e.code === 'network')
  assert.ok(Date.now() - t0 < 3000, `took ${Date.now() - t0} ms`)
  // and a whole pull with a hanging Graph ends at its deadline
  const r = repo(), e = env()
  const t1 = Date.now()
  const res = await pullInbox({ root: r, env: e, fetch: hang, store: signedIn(), deadlineMs: 300 })
  assert.equal(res.result, 'failed')
  assert.ok(Date.now() - t1 < 3000)
})

test('review 5: the inbox lock - a held lock makes the pull wait and give up; a stale one is taken over', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const page = () => json({ value: [msg('1000', new Date().toISOString())] })
  writeFileSync(join(box, LOCK), '99999')
  const busy = await pull(r, e, fakeFetch({ [BASE]: [page] }), { lockWaitMs: 100 })
  assert.equal(busy.result, 'failed')
  assert.match(busy.why, /busy/)
  assert.deepEqual(readInbox(box), [])
  assert.ok(!existsSync(join(box, CURSOR)))                          // nothing read counts as read
  const old = new Date(Date.now() - 120_000)
  utimesSync(join(box, LOCK), old, old)
  const ok = await pull(r, e, fakeFetch({ [BASE]: [page] }))
  assert.equal(ok.pulled, 1)
  assert.ok(!existsSync(join(box, LOCK)))
  // two pulls at once: each id once
  const both = await Promise.all([pull(r, e, fakeFetch({ [BASE]: [page] })), pull(r, e, fakeFetch({ [BASE]: [page] }))])
  assert.ok(both.every(x => x.result === 'pulled'))
  assert.deepEqual(readInbox(box).map(x => x.id), ['1000'])
})

test('review 5: the listener re-reads the inbox file - an id another process pulled is not delivered twice', async t => {
  const TOKEN = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
  const r = repo()
  const box = join(r, '.git', 'skillator')
  const srv = await startListener({ root: r, port: 0, token: TOKEN })
  t.after(() => new Promise(res => srv.close(res)))
  appendRecord(box, { ts: new Date().toISOString(), from: '@asha', email: 'asha@x.com', text: 'pulled by the board', id: '1100' })   // not in its seen set
  const body = JSON.stringify({ type: 'message', id: '1100', text: '<at>skillator</at> hi', from: { aadObjectId: AAD_ASHA, name: 'Asha' } })
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: 'HMAC ' + createHmac('sha256', Buffer.from(TOKEN, 'base64')).update(body).digest('base64') } })
  assert.equal((await res.json()).text, 'Already delivered.')
  assert.deepEqual(readInbox(box).map(x => x.id), ['1100'])
  assert.ok(!existsSync(join(box, LOCK)))
})

// --- review 2 ---

const cursorOf = r => JSON.parse(readFileSync(join(r, '.git', 'skillator', CURSOR), 'utf8'))
const putCursor = (r, o) => writeFileSync(join(r, '.git', 'skillator', CURSOR), JSON.stringify(o))
const CHANNEL = `${TEAM_ID}/${CHAN}`
const P = n => `https://graph.microsoft.com/v1.0/page${n}`

test('review 2.1: a resumed pull, its links done, reads the top of the channel for what was posted meanwhile', async () => {
  const r = repo(), e = env()
  const old = Date.now() - 2 * 86_400_000, seenNewest = Date.now() - 86_400_000
  putCursor(r, { channel: CHANNEL, resume: { queue: [P(9)], since: new Date(old).toISOString(), newest: new Date(seenNewest).toISOString() } })
  const posted = new Date(Date.now() - 600_000).toISOString()   // while the listener was down, after the cut-short pull
  const routes = () => ({
    [P(9)]: [() => json({ value: [msg('OLD', new Date(old + 3600_000).toISOString())] })],
    [BASE]: [() => json({ value: [msg('NEW', posted)] })],
  })
  const n = fakeFetch(routes())
  const res = await pull(r, e, n)
  assert.deepEqual(n.calls.map(c => c.url), [P(9), BASE])
  assert.equal(res.partial, false)
  assert.deepEqual(readInbox(join(r, '.git', 'skillator')).map(x => x.id), ['OLD', 'NEW'])
  assert.equal(cursorOf(r).resume, undefined)
  assert.equal(cursorOf(r).since, new Date(Date.parse(posted) - SINCE_MARGIN_MS).toISOString())
  // the links done but no page left for the top: partial, the top stored for next time
  putCursor(r, { channel: CHANNEL, resume: { queue: [P(9)], since: new Date(old).toISOString(), newest: new Date(seenNewest).toISOString() } })
  const short = await pull(r, e, fakeFetch(routes()), { maxPages: 1 })
  assert.equal(short.partial, true)
  assert.deepEqual(cursorOf(r).resume.queue, [])                      // A260 2: the top as a marker, not its link
  assert.equal(cursorOf(r).resume.top, true)
  assert.equal(cursorOf(r).resume.since, new Date(seenNewest - SINCE_MARGIN_MS).toISOString())
})

test('review 2.2: pull --days keeps a stored continuation older than its window', async () => {
  const r = repo(), e = env()
  const older = { queue: [P(5)], since: new Date(Date.now() - 20 * 86_400_000).toISOString(), newest: new Date(Date.now() - 19 * 86_400_000).toISOString() }
  putCursor(r, { channel: CHANNEL, since: new Date(Date.now() - 3600_000).toISOString(), resume: older })
  const top = () => json({ value: [msg('D1', new Date(Date.now() - 86_400_000).toISOString())] })
  const n = fakeFetch({ [BASE]: [top] })
  assert.equal((await pull(r, e, n, { days: 3, forceDays: true })).pulled, 1)
  assert.deepEqual(n.calls.map(c => c.url), [BASE])                  // --days reads its window, from the top
  assert.deepEqual(cursorOf(r).resume, older)                         // and the older continuation is still there
  // cut short too: both kept, each with its own since (A260 1)
  const cut = fakeFetch({ [BASE]: [() => json({ value: [msg('D2', new Date().toISOString())], '@odata.nextLink': P(6) })] })
  await pull(r, e, cut, { days: 3, forceDays: true, maxPages: 1 })
  assert.deepEqual(cursorOf(r).resume.queue, [P(6)])
  assert.deepEqual(cursorOf(r).resume.more, older)
  // a continuation inside the --days window is covered by it: dropped
  putCursor(r, { channel: CHANNEL, resume: { queue: [P(5)], since: new Date(Date.now() - 86_400_000).toISOString(), newest: new Date().toISOString() } })
  await pull(r, e, fakeFetch({ [BASE]: [top] }), { days: 3, forceDays: true })
  assert.equal(cursorOf(r).resume, undefined)
})

test('review 2.3: a deadline-cut pull waits for the lock on its own budget; still busy, nothing stored is lost', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const stored = { queue: [P(7)], since: new Date(Date.now() - 86_400_000).toISOString(), newest: new Date().toISOString() }
  putCursor(r, { channel: CHANNEL, since: stored.since, resume: stored })
  // P7 answers, then the clock passes the Graph deadline before the next page
  let t = Date.now()
  const now = () => t
  const n = fakeFetch({ [P(7)]: [() => { t += 60_000; return json({ value: [msg('L1', new Date().toISOString())], '@odata.nextLink': P(8) }) }] })
  writeFileSync(join(box, LOCK), 'someone')
  let waited = 0
  const lockSleep = async () => { if (++waited === 3) rmSync(join(box, LOCK)) }   // freed after a few tries
  const res = await pull(r, e, n, { now, lockSleep })
  assert.equal(res.result, 'pulled')
  assert.equal(res.partial, true)
  assert.ok(waited >= 3)
  assert.deepEqual(readInbox(box).map(x => x.id), ['L1'])
  assert.deepEqual(cursorOf(r).resume.queue, [P(8)])
  // never freed: busy, and the cursor file is as it was
  putCursor(r, { channel: CHANNEL, since: stored.since, resume: stored })
  writeFileSync(join(box, LOCK), 'someone')
  const before = readFileSync(join(box, CURSOR), 'utf8')
  const busy = await pull(r, e, fakeFetch({ [P(7)]: [() => json({ value: [msg('L2', new Date().toISOString())] })], [BASE]: [() => json({ value: [] })] }), { lockWaitMs: 50 })
  assert.equal(busy.code, 'busy')
  assert.equal(readFileSync(join(box, CURSOR), 'utf8'), before)
})

test('review 2.4: stale-lock takeover is atomic and release removes only our own lock', () => {
  const box = join(repo(), '.git', 'skillator')
  const p = join(box, LOCK)
  writeFileSync(p, 'crashed')
  const old = new Date(Date.now() - 120_000)
  utimesSync(p, old, old)
  const mine = tryInboxLock(box)
  assert.ok(mine)
  assert.equal(readFileSync(p, 'utf8'), mine)
  assert.equal(tryInboxLock(box), null)                               // fresh: held
  assert.deepEqual(readdirSync(box).filter(f => f.includes('.stale')), [])   // the renamed stale file is gone
  // someone else's lock (we lost ours to a takeover): release leaves it alone
  writeFileSync(p, 'another-holder')
  releaseInboxLock(box, mine)
  assert.equal(readFileSync(p, 'utf8'), 'another-holder')
  releaseInboxLock(box, 'another-holder')
  assert.ok(!existsSync(p))
})

test('review 3.2: a stale lock is taken over by one contender at a time; a fresh lock is never removed', () => {
  const box = join(repo(), '.git', 'skillator')
  const p = join(box, LOCK), tb = p + '.takeover'
  const old = new Date(Date.now() - 120_000)
  const staleLock = () => { writeFileSync(p, 'crashed'); utimesSync(p, old, old) }
  // a contender mid-takeover (a fresh tiebreaker): the stale lock is left to it
  staleLock()
  writeFileSync(tb, '')
  assert.equal(tryInboxLock(box), null)
  assert.equal(readFileSync(p, 'utf8'), 'crashed')
  // its tiebreaker gone stale too (it died): taken over, tiebreaker cleared
  utimesSync(tb, old, old)
  const a = tryInboxLock(box)
  assert.ok(a)
  assert.ok(!existsSync(tb))
  // two contenders on a stale lock: exactly one holds it
  releaseInboxLock(box, a)
  staleLock()
  const got = [tryInboxLock(box), tryInboxLock(box)]
  assert.equal(got.filter(Boolean).length, 1)
  assert.equal(readFileSync(p, 'utf8'), got.find(Boolean))
  // a fresh lock - however it got there - is never removed or moved
  releaseInboxLock(box, got.find(Boolean))
  writeFileSync(p, 'live-holder')
  for (let i = 0; i < 3; i++) assert.equal(tryInboxLock(box), null)
  assert.equal(readFileSync(p, 'utf8'), 'live-holder')
  assert.deepEqual(readdirSync(box).filter(f => f.startsWith(LOCK) && f !== LOCK), [])
  // the lock changed while we waited on the tiebreaker (another took over and holds it): left alone
  const open = (q, f) => {
    if (q === tb) { rmSync(p); writeFileSync(p, 'winner') }   // between our first look and the tiebreaker
    return openSync(q, f)
  }
  staleLock()
  assert.equal(tryInboxLock(box, { open }), null)
  assert.equal(readFileSync(p, 'utf8'), 'winner')
  assert.ok(!existsSync(tb))
})

test('review 3.1: a webhook message whose write fails answers 500, and Teams\' retry delivers it', async t => {
  const TOKEN = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
  const r = repo()
  const box = join(r, '.git', 'skillator')
  const srv = await startListener({ root: r, port: 0, token: TOKEN })
  t.after(() => new Promise(res => srv.close(res)))
  const inbox = join(box, 'team-inbox.jsonl')
  mkdirSync(inbox)                                                    // the inbox cannot be written: a directory in its place
  const body = JSON.stringify({ type: 'message', id: '1400', text: '<at>skillator</at> hi', from: { aadObjectId: AAD_ASHA, name: 'Asha' } })
  const send = () => fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: 'HMAC ' + createHmac('sha256', Buffer.from(TOKEN, 'base64')).update(body).digest('base64') } })
  assert.equal((await send()).status, 500)
  rmSync(inbox, { recursive: true })
  const retry = await send()
  assert.equal(retry.status, 200)
  assert.match((await retry.json()).text, /^Delivered/)
  assert.deepEqual(readInbox(box).map(x => x.id), ['1400'])
  assert.ok(!existsSync(join(box, LOCK)))
})

test('review 3.3: a failed stored link never loses a range older than the cursor; a 5xx or a top-page error changes nothing', async () => {
  const r = repo(), e = env()
  const since = new Date(Date.now() - 3600_000).toISOString()
  const carried = { queue: [P(40)], since: new Date(Date.now() - 40 * 86_400_000).toISOString(), newest: new Date(Date.now() - 39 * 86_400_000).toISOString() }
  // a 502 on the stored link: transient - the older range is still pending
  putCursor(r, { channel: CHANNEL, since, resume: carried })
  const res = await pull(r, e, fakeFetch({ [P(40)]: [() => json({}, 502)] }))
  assert.equal(res.result, 'failed')
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since, resume: carried })
  // a 404 on it: the link is dead, but the cursor goes back to its since - the range is read again from the top
  const dead = await pull(r, e, fakeFetch({}))
  assert.equal(dead.result, 'failed')
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since: carried.since })
  // a continuation not older than the cursor: dropped, the cursor kept
  const newer = { queue: [P(41)], since, newest: new Date().toISOString() }
  putCursor(r, { channel: CHANNEL, since, resume: newer })
  await pull(r, e, fakeFetch({}))
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since })
  // the stored links read, then the top page fails: what was read counts (A260 4), the top is left for its since
  putCursor(r, { channel: CHANNEL, since, resume: carried })
  const top = await pull(r, e, fakeFetch({ [P(40)]: [() => json({ value: [] })], [BASE]: [() => json({}, 403)] }))
  assert.equal(top.result, 'failed')
  assert.equal(top.code, 'forbidden')
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since, resume: { queue: [], top: true, since, newest: carried.newest } })
})

test('review 2.5: a Windows-style EPERM/EACCES/ENOENT on the lock create is busy, not an error', () => {
  const box = join(repo(), '.git', 'skillator')
  for (const code of ['EPERM', 'EACCES', 'ENOENT', 'EBUSY']) {
    const open = () => { throw Object.assign(new Error(code), { code }) }
    let got
    assert.doesNotThrow(() => { got = tryInboxLock(box, { open, platform: 'win32' }) }, code)
    assert.equal(got, null, code)
    // review 3.4: elsewhere they are real errors, thrown at once
    for (const platform of ['linux', 'darwin']) assert.throws(() => tryInboxLock(box, { open, platform }), new RegExp(code))
  }
  assert.throws(() => tryInboxLock(box, { open: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }) }, platform: 'win32' }), /EIO/)
  // nit 8: created but not written - no fd left open, no empty lock left behind
  let closed = 0
  const p = join(box, LOCK)
  assert.throws(() => tryInboxLock(box, { open: (q, f) => { const fd = openSync(q, f); closeSync(fd); closed++; return fd } }))   // a closed fd: the write fails
  assert.equal(closed, 1)
  assert.ok(!existsSync(p))
})

test('review 2.6: a stored continuation with no Graph link is dropped - the cursor does not jump', async () => {
  const r = repo(), e = env()
  const since = new Date(Date.now() - 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, since, resume: { queue: ['https://evil.example.com/x'], since, newest: new Date().toISOString() } })
  const t = new Date(Date.now() - 3600_000).toISOString()
  const n = fakeFetch({ [BASE]: [() => json({ value: [msg('S1', t)] })] })
  const res = await pull(r, e, n)
  assert.deepEqual(n.calls.map(c => c.url), [BASE])                   // read from the top, from the kept cursor
  assert.equal(res.pulled, 1)
  assert.equal(cursorOf(r).since, new Date(Date.parse(t) - SINCE_MARGIN_MS).toISOString())   // not resume.newest - 5 min
  assert.equal(cursorOf(r).resume, undefined)
})

test('review 2.7: while the listener waits for the lock it keeps answering; then it delivers once', async t => {
  const TOKEN = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
  const r = repo()
  const box = join(r, '.git', 'skillator')
  const srv = await startListener({ root: r, port: 0, token: TOKEN, nonce: 'n0nce' })
  t.after(() => new Promise(res => srv.close(res)))
  writeFileSync(join(box, LOCK), 'a-pull')
  const body = JSON.stringify({ type: 'message', id: '1300', text: '<at>skillator</at> hi', from: { aadObjectId: AAD_ASHA, name: 'Asha' } })
  const base = `http://127.0.0.1:${srv.address().port}`
  const post = fetch(base + '/', { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: 'HMAC ' + createHmac('sha256', Buffer.from(TOKEN, 'base64')).update(body).digest('base64') } })
  await new Promise(res => setTimeout(res, 100))
  const t0 = Date.now()
  const health = await fetch(base + '/__uhura', { headers: { 'x-uhura-nonce': 'n0nce' } })
  assert.equal(health.status, 200)
  assert.ok(Date.now() - t0 < 500, `health took ${Date.now() - t0} ms`)
  rmSync(join(box, LOCK))
  assert.match((await (await post).json()).text, /^Delivered/)
  assert.deepEqual(readInbox(box).map(x => x.id), ['1300'])
  assert.ok(!existsSync(join(box, LOCK)))
})

// --- A260: F230 follow-ups ---

test('A260 1: a cut-short pull --days keeps each continuation with its own since', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const older = { queue: [P(5)], since: new Date(Date.now() - 20 * 86_400_000).toISOString(), newest: new Date(Date.now() - 19 * 86_400_000).toISOString() }
  putCursor(r, { channel: CHANNEL, since: new Date(Date.now() - 3600_000).toISOString(), resume: older })
  const cut = fakeFetch({ [BASE]: [() => json({ value: [msg('D2', new Date().toISOString())], '@odata.nextLink': P(6) })] })
  await pull(r, e, cut, { days: 3, forceDays: true, maxPages: 1 })
  const res = cursorOf(r).resume
  assert.deepEqual(res.queue, [P(6)])
  assert.ok(Date.parse(res.since) > Date.parse(older.since) + 16 * 86_400_000, 'the --days part keeps its own since')
  assert.deepEqual(res.more, older)                                   // the older continuation, its since untouched
  // P6 is read for the --days window only: a 10-day-old message there is not pulled
  const n2 = fakeFetch({ [P(6)]: [() => json({ value: [msg('OLD10', new Date(Date.now() - 10 * 86_400_000).toISOString())] })],
    [BASE]: [() => json({ value: [] })] })
  const r2 = await pull(r, e, n2)
  assert.deepEqual(n2.calls.map(c => c.url), [P(6), BASE])
  assert.equal(r2.pulled, 0)
  assert.deepEqual(cursorOf(r).resume, older)                         // then the older one is next
  const n3 = fakeFetch({ [P(5)]: [() => json({ value: [msg('OLD19', new Date(Date.now() - 19 * 86_400_000).toISOString())] })],
    [BASE]: [() => json({ value: [] })] })
  assert.equal((await pull(r, e, n3)).pulled, 1)
  assert.equal(n3.calls[0].url, P(5))
  assert.equal(cursorOf(r).resume, undefined)
  assert.deepEqual(readInbox(box).map(x => x.id), ['D2', 'OLD19'])
})

test('A260 2: a continuation left at the channel top stores a marker, and the next pull reads the top once', async () => {
  const r = repo(), e = env()
  const old = Date.now() - 2 * 86_400_000, seenNewest = Date.now() - 86_400_000
  putCursor(r, { channel: CHANNEL, resume: { queue: [P(9)], since: new Date(old).toISOString(), newest: new Date(seenNewest).toISOString() } })
  const routes = () => ({ [P(9)]: [() => json({ value: [] })], [BASE]: [() => json({ value: [msg('T1', new Date().toISOString())] })] })
  await pull(r, e, fakeFetch(routes()), { maxPages: 1 })
  const res = cursorOf(r).resume
  assert.deepEqual(res.queue, [])                                     // no URL stored for the top
  assert.equal(res.top, true)
  const n = fakeFetch(routes())
  const done = await pull(r, e, n)
  assert.deepEqual(n.calls.map(c => c.url), [BASE])                   // once, not twice
  assert.equal(done.partial, false)
  assert.equal(cursorOf(r).resume, undefined)
  // an older cursor that stored the top's URL: read once too
  putCursor(r, { channel: CHANNEL, resume: { queue: [BASE], since: new Date(old).toISOString(), newest: new Date(seenNewest).toISOString() } })
  const n2 = fakeFetch(routes())
  await pull(r, e, n2)
  assert.deepEqual(n2.calls.map(c => c.url), [BASE])
})

test('A260 2: a part with links and the top marker reads the top for its own since, not for the newest it had seen', async () => {
  const r = repo(), e = env()
  const ago = days => new Date(Date.now() - days * 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, resume: { queue: [P(9)], top: true, since: ago(10), newest: ago(1) } })
  const n = fakeFetch({ [P(9)]: [() => json({ value: [] })], [BASE]: [() => json({ value: [msg('T5', ago(5))] })] })
  assert.equal((await pull(r, e, n)).pulled, 1)
  assert.deepEqual(n.calls.map(c => c.url), [P(9), BASE])
})

test('A260 3: a write landing while the pull holds the lock (a listener past its wait) is not doubled', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const t = Date.now() - 3600_000
  const net = fakeFetch({ [BASE]: [() => json({ value: [msg('X1', new Date(t).toISOString()), msg('X2', new Date(t + 1000).toISOString())] })] })
  // the listener, its 2 s wait over, appends X2 without the lock right after the pull wrote X1
  const onAppend = id => { if (id === 'X1') appendRecord(box, { ts: new Date().toISOString(), from: '@asha', email: 'asha@x.com', text: 'via webhook', id: 'X2' }) }
  const res = await pull(r, e, net, { onAppend })
  assert.equal(res.pulled, 1)
  assert.deepEqual(readInbox(box).map(x => x.id), ['X1', 'X2'])
})

test('A260 4: a non-transient error on a later page keeps what was read and stores where it stopped', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const since = new Date(Date.now() - 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, since })
  const n = fakeFetch({ [BASE]: [() => json({ value: [msg('K1', new Date().toISOString())], '@odata.nextLink': P(20) })] })   // P20: 404
  const res = await pull(r, e, n)
  assert.equal(res.result, 'failed')                                  // reported as the failure it is...
  assert.equal(res.code, 'not-found')
  assert.equal(res.pulled, 1)                                         // ...with what was read kept
  assert.equal(res.partial, true)
  assert.match(res.why, /404.*1 pulled before it/)
  assert.deepEqual(readInbox(box).map(x => x.id), ['K1'])
  assert.equal(cursorOf(r).since, since)                              // the cursor waits for a whole read
  assert.deepEqual(cursorOf(r).resume.queue, [P(20)])
  // the next pull resumes at it; still dead, the continuation goes and the cursor is kept
  const again = await pull(r, e, fakeFetch({}))
  assert.equal(again.result, 'failed')
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since })
  // a stored link answering 403 or not JSON: dropped too, never a pull that fails forever
  for (const bad of [() => json({}, 403), () => new Response('<html>', { status: 200 })]) {
    putCursor(r, { channel: CHANNEL, since, resume: { queue: [P(21)], since, newest: since } })
    assert.equal((await pull(r, e, fakeFetch({ [P(21)]: [bad] }))).result, 'failed')
    assert.deepEqual(cursorOf(r), { channel: CHANNEL, since })
  }
  // a paging link off Graph after some pages: what was read kept, the range read again from its since
  const longAgo = new Date(Date.now() - 10 * 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, since, resume: { queue: [P(30)], since: longAgo, newest: since } })
  const off = await pull(r, e, fakeFetch({ [P(30)]: [() => json({ value: [msg('K2', new Date().toISOString())], '@odata.nextLink': 'https://evil.example.com/p' })] }))
  assert.equal(off.result, 'failed')
  assert.equal(off.code, 'bad-link')
  assert.deepEqual(readInbox(box).map(x => x.id), ['K1', 'K2'])
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since: longAgo })
})

test('A260 review: an old cursor with a link and the top - a dead link is still dropped; the chain stays bounded', async () => {
  const r = repo(), e = env()
  const since = new Date(Date.now() - 3600_000).toISOString(), old = new Date(Date.now() - 2 * 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, since, resume: { queue: [P(9), BASE], since: old, newest: since } })
  assert.equal((await pull(r, e, fakeFetch({}))).result, 'failed')    // P9: 404
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since: old })     // dropped, the range read again from its since
  // pull --days cut short again and again, hours apart: at most 4 pieces, the oldest since kept
  const day = 86_400_000
  const piece = (n, ago) => ({ queue: [P(n)], since: new Date(Date.now() - ago * day).toISOString(), newest: new Date(Date.now() - (ago - 1) * day).toISOString() })
  const oldest = piece(55, 40)
  const chain = [piece(51, 4), piece(52, 5), piece(53, 6), piece(54, 7), oldest].reduceRight((more, p) => (more ? { ...p, more } : p), null)
  putCursor(r, { channel: CHANNEL, since, resume: chain })
  await pull(r, e, fakeFetch({ [BASE]: [() => json({ value: [msg('Z', new Date().toISOString())], '@odata.nextLink': P(60) })] }), { days: 3, forceDays: true, maxPages: 1 })
  const pieces = []
  for (let p = cursorOf(r).resume; p; p = p.more) pieces.push(p)
  assert.equal(pieces.length, 4)
  assert.deepEqual(pieces[0].queue, [P(60)])
  assert.deepEqual(pieces[3].queue, [P(53), P(54), P(55)])
  assert.equal(pieces[3].since, oldest.since)
})

test('A261: a thread\'s replies link that answers 403/404 every time is skipped - the read goes on and the cursor moves', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const t = new Date(Date.now() - 600_000).toISOString()
  const DEAD = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/x/messages/900/replies?$skiptoken=1`
  const GONE = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/x/messages/902/replies?$skiptoken=1`
  const routes = () => ({
    [BASE]: [() => json({ value: [msg('900', t, { 'replies@odata.nextLink': DEAD }), msg('902', t, { 'replies@odata.nextLink': GONE })], '@odata.nextLink': P(70) })],
    [DEAD]: [() => json({ error: { code: 'Forbidden' } }, 403)],      // GONE: no route, 404
    [P(70)]: [() => json({ value: [msg('901', t)] })],
  })
  putCursor(r, { channel: CHANNEL, since })
  const one = await pull(r, e, fakeFetch(routes()))
  assert.equal(one.result, 'pulled')
  assert.equal(one.skipped, 2)                                        // told once, in the result
  assert.equal(one.partial, false)
  assert.deepEqual(readInbox(box).map(x => x.id), ['900', '902', '901'])
  assert.equal(cursorOf(r).resume, undefined)                         // nothing left to resume...
  assert.ok(Date.parse(cursorOf(r).since) > Date.parse(since))        // ...and the cursor moved on
  const two = await pull(r, e, fakeFetch(routes()))                   // no failed / link-dropped swing
  assert.equal(two.result, 'pulled')
  // a stored replies link that is dead (an expired $skiptoken) is not skipped: dropped, the
  // range read again for a fresh link - and that pull, finding it dead too, skips it and moves on
  const longAgo = new Date(Date.now() - 2 * 86_400_000).toISOString()
  putCursor(r, { channel: CHANNEL, since, resume: { queue: [DEAD, P(70)], since: longAgo, newest: since } })
  assert.equal((await pull(r, e, fakeFetch(routes()))).result, 'failed')
  assert.deepEqual(cursorOf(r), { channel: CHANNEL, since: longAgo })
  const three = await pull(r, e, fakeFetch(routes()))
  assert.equal(three.result, 'pulled')
  assert.equal(three.skipped, 2)
  assert.equal(cursorOf(r).resume, undefined)
  assert.ok(Date.parse(cursorOf(r).since) > Date.parse(since))
  // the channel's own page answering 403 is not skipped: that is a real failure
  putCursor(r, { channel: CHANNEL, since })
  assert.equal((await pull(r, e, fakeFetch({ [BASE]: [() => json({}, 403)] }))).result, 'failed')
})

test('dedupe under the lock sees the whole inbox, not only its last 4 MiB', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  appendRecord(box, { ts: new Date().toISOString(), from: '@asha', email: 'asha@x.com', text: 'first', id: 'EARLY' })
  const pad = JSON.stringify({ ts: new Date().toISOString(), from: '@asha', email: 'asha@x.com', text: 'x'.repeat(1000) + ' "id":"FAKE" ', id: 'pad' }) + '\n'
  writeFileSync(join(box, 'team-inbox.jsonl'), readFileSync(join(box, 'team-inbox.jsonl'), 'utf8') + pad.repeat(4500))
  const ids = inboxIds(box)
  assert.ok(ids.has('EARLY'))
  assert.ok(!ids.has('FAKE'))                                         // an escaped "id" inside a text is not one
  const res = await pull(r, e, fakeFetch({ [BASE]: [() => json({ value: [msg('EARLY', new Date().toISOString())] })] }))
  assert.equal(res.pulled, 0)
})

test('review 6, 9: app mode saves with the secret only in TEAMS_GRAPH_CLIENT_SECRET; clearCert switches a certificate to a secret', () => {
  const g = mergeGraph({}, { mode: 'app', link: LINK, clientId: TEAM_ID }, { TEAMS_GRAPH_CLIENT_SECRET: 'env-secret' })
  assert.equal(g.clientSecret, undefined)                             // the env secret is never saved
  assert.throws(() => mergeGraph({}, { mode: 'app', link: LINK, clientId: TEAM_ID }, {}), /secret or a certificate/)
  const withCert = mergeGraph({}, { mode: 'app', link: LINK, clientId: TEAM_ID, certPath: '/k.pem' }, {})
  const toSecret = mergeGraph(withCert, { clearCert: true, clientSecret: 's3cret' }, {})
  assert.equal(toSecret.certPath, undefined)
  assert.equal(toSecret.clientSecret, 's3cret')
  assert.throws(() => mergeGraph(withCert, { clearCert: true }, {}), /secret or a certificate/)
})

test('review 7: no request that carries a token, secret or code follows a redirect', async () => {
  const r = repo(), e = env()
  const net = fakeFetch({
    [BASE]: [() => json({}, 401), () => json({ value: [msg('1200', new Date().toISOString())] })],
    'https://login.microsoftonline.com/*': [() => json({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 })],
  })
  assert.equal((await pull(r, e, net)).pulled, 1)
  assert.ok(net.calls.length >= 3)
  for (const c of net.calls) assert.equal(c.init.redirect, 'error', c.url)
  const app = fakeFetch({ 'https://login.microsoftonline.com/*': [() => json({ access_token: 'APP', expires_in: 3600 })] })
  await accessToken(graphSettings({ mode: 'app', tenant: TENANT, clientId: TEAM_ID, teamId: TEAM_ID, channelId: CHAN, clientSecret: 's' }, {}), memStore(), { fetch: app.f })
  assert.equal(app.calls[0].init.redirect, 'error')
})

test('pull: a 401 refreshes the token once and the read goes on', async () => {
  const r = repo(), e = env()
  const store = signedIn()
  const net = fakeFetch({
    [BASE]: [() => json({ error: { code: 'InvalidAuthenticationToken' } }, 401), () => json({ value: [msg('600', new Date().toISOString())] })],
    'https://login.microsoftonline.com/*': [() => json({ access_token: 'AT9', refresh_token: 'RT9', expires_in: 3600 })],
  })
  const res = await pull(r, e, net, { store })
  assert.equal(res.pulled, 1)
  const graph = net.calls.filter(c => c.url.startsWith('https://graph'))
  assert.deepEqual(graph.map(c => c.init.headers.authorization), ['Bearer AT1', 'Bearer AT9'])
  assert.equal(store.value.refresh_token, 'RT9')
  // a second 401 is an answer, not a loop
  const deny = fakeFetch({ [BASE]: [() => json({}, 401)], 'https://login.microsoftonline.com/*': [() => json({ access_token: 'AT10', expires_in: 3600 })] })
  const res2 = await pull(r, e, deny)
  assert.equal(res2.result, 'failed')
  assert.match(res2.why, /401/)
  assert.equal(deny.calls.filter(c => c.url.startsWith('https://graph')).length, 2)
})

test('pull: 429 waits Retry-After, then reads; throttled past the deadline fails without moving the cursor', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const waits = []
  const net = fakeFetch({ [BASE]: [() => json({}, 429, { 'retry-after': '2' }), () => json({ value: [msg('700', new Date().toISOString())] })] })
  const res = await pull(r, e, net, { sleep: async ms => { waits.push(ms) } })
  assert.equal(res.pulled, 1)
  assert.deepEqual(waits, [2000])
  const r2 = repo()
  const slow = fakeFetch({ [BASE]: [() => json({}, 429, { 'retry-after': '60' })] })
  const res2 = await pull(r2, e, slow, { deadlineMs: 5000 })
  assert.equal(res2.result, 'failed')
  assert.match(res2.why, /throttling/)
  assert.ok(!existsSync(join(r2, '.git', 'skillator', CURSOR)))
  assert.ok(existsSync(join(box, CURSOR)))
})

test('pull: not set up, or not signed in, says what to run - nothing fetched', async () => {
  const r = repo()
  const off = await pullInbox({ root: r, env: env({}), fetch: fakeFetch({}).f, store: memStore() })
  assert.equal(off.result, 'off')
  assert.match(off.why, /graph setup/)
  const net = fakeFetch({})
  const res = await pullInbox({ root: r, env: env(), fetch: net.f, store: memStore() })
  assert.equal(res.result, 'failed')
  assert.match(res.why, /graph signin/)
  assert.equal(net.calls.length, 0)
})

test('the listener started with a backfill: an id the pull appended is not delivered again by the webhook', async t => {
  const { startListener } = await import('./team.mjs')
  const { createHmac } = await import('node:crypto')
  const TOKEN = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
  const r = repo(), e = env()
  const srv = await startListener({ root: r, port: 0, token: TOKEN })
  t.after(() => new Promise(res => srv.close(res)))
  const net = fakeFetch({ [BASE]: [() => json({ value: [msg('800', new Date().toISOString())] })] })
  assert.equal((await pull(r, e, net, { onAppend: id => srv.markSeen(id) })).pulled, 1)
  const body = JSON.stringify({ type: 'message', id: '800', text: '<at>skillator</at> hi', from: { aadObjectId: AAD_ASHA, name: 'Asha' } })
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', body,
    headers: { 'content-type': 'application/json', authorization: 'HMAC ' + createHmac('sha256', Buffer.from(TOKEN, 'base64')).update(body).digest('base64') } })
  assert.equal((await res.json()).text, 'Already delivered.')
  assert.deepEqual(readInbox(join(r, '.git', 'skillator')).map(x => x.id), ['800'])
})

// --- the command line (no network: not set up / not signed in) ---

test('team.mjs pull prints key=value lines; graph save takes stdin and graph show never prints the secret', () => {
  const r = repo()
  const e = env({})
  const run = (args, input) => spawnSync(process.execPath, [join(HERE, 'team.mjs'), ...args], { cwd: r, input, encoding: 'utf8', env: { ...process.env, ...e, TEAMS_GRAPH_CLIENT_SECRET: '' } })
  const off = run(['pull'])
  assert.equal(off.status, 1)
  assert.match(off.stdout, /^result=off$/m)
  assert.match(off.stdout, /^why=Graph backfill not set up/m)
  assert.equal(run(['pull', '--days', '0']).status, 2)
  assert.equal(run(['pull', 'now']).status, 2)
  const saved = run(['graph', 'save'], JSON.stringify({ mode: 'app', link: LINK, clientId: TEAM_ID, clientSecret: 'zz-secret-zz' }))
  assert.equal(saved.status, 0, saved.stderr)
  assert.match(saved.stdout, /^saved: .*graph app/m)
  const cfg = JSON.parse(readFileSync(e.SKILLATOR_TEAMS_CONFIG, 'utf8'))
  assert.equal(cfg.token, 'dG9r')                                     // the webhook settings kept
  assert.equal(cfg.graph.teamId, TEAM_ID)
  const show = run(['graph', 'show'])
  assert.ok(!show.stdout.includes('zz-secret-zz'))
  const v = JSON.parse(show.stdout)
  assert.equal(v.mode, 'app')
  assert.equal(v.clientSecret, true)
  assert.equal(v.channelId, CHAN)
  assert.equal(run(['graph', 'save'], 'not json').status, 2)
  assert.equal(run(['graph', 'signin']).status, 0)                    // app mode: nothing to sign in, no network
  assert.equal(v.missing, null)
  const start = run(['graph', 'signin', '--start'])                   // app mode: no code asked for
  assert.equal(start.status, 0)
  assert.match(start.stdout, /^result=app$/m)
  assert.equal(run(['graph', 'signin', '--bogus']).status, 2)
  assert.match(run(['graph', 'signin', '--cancel']).stdout, /^result=cancelled$/m)
})

// --- F240: the device-code sign-in from the ops board: --start, then --wait ---

const DEVICE = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/devicecode`
const TOKEN_URL = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`
const deviceAnswer = () => json({ device_code: 'DEVICE-SECRET-dc', user_code: 'ABCD-1234', verification_uri: 'https://microsoft.com/devicelogin', interval: 1, expires_in: 900 })

test('F240: signin --start shows the URL and code, keeps the device code private; --wait signs in', async () => {
  const { graphSigninStart, graphSigninWait, graphDevicePath, graphTokenPath } = await import('./team.mjs')
  const e = env()
  const net = fakeFetch({ [DEVICE]: [deviceAnswer], [TOKEN_URL]: [() => json({ error: 'authorization_pending' }, 400), () => json({ access_token: 'AT-x', refresh_token: 'RT-x', expires_in: 3600 })] })
  const s = await graphSigninStart({ env: e, fetch: net.f })
  assert.deepEqual({ ...s, expires: !!s.expires }, { result: 'code', url: 'https://microsoft.com/devicelogin', code: 'ABCD-1234', expires: true })
  assert.ok(!JSON.stringify(s).includes('DEVICE-SECRET'))
  assert.equal(JSON.parse(readFileSync(graphDevicePath(e), 'utf8')).deviceCode, 'DEVICE-SECRET-dc')
  const w = await graphSigninWait({ env: e, fetch: net.f, sleep: async () => {} })
  assert.deepEqual(w, { result: 'signedin' })
  assert.ok(!JSON.stringify(w).includes('RT-x'))
  assert.equal(JSON.parse(readFileSync(graphTokenPath(e), 'utf8')).refresh_token, 'RT-x')
  assert.equal(existsSync(graphDevicePath(e)), false)                 // the code is used up
  assert.match((await graphSigninWait({ env: e, fetch: net.f, sleep: async () => {} })).why, /no sign-in waiting/)
})

test('F240: signin --wait - its time cap says waiting, a refusal says why, a cancel ends it', async () => {
  const { graphSigninStart, graphSigninWait, graphDevicePath } = await import('./team.mjs')
  const e = env()
  let t = 0
  const now = () => t
  const pending = fakeFetch({ [DEVICE]: [deviceAnswer], [TOKEN_URL]: [() => json({ error: 'authorization_pending' }, 400)] })
  await graphSigninStart({ env: e, fetch: pending.f, now })
  assert.deepEqual(await graphSigninWait({ env: e, fetch: pending.f, now, sleep: async ms => { t += ms }, capMs: 5000 }), { result: 'waiting' })
  assert.ok(existsSync(graphDevicePath(e)))                           // still good: --wait again
  const refused = fakeFetch({ [TOKEN_URL]: [() => json({ error: 'access_denied' }, 400)] })
  const r = await graphSigninWait({ env: e, fetch: refused.f, now, sleep: async ms => { t += ms } })
  assert.equal(r.result, 'failed')
  assert.match(r.why, /access_denied/)
  assert.equal(existsSync(graphDevicePath(e)), false)
  await graphSigninStart({ env: e, fetch: pending.f, now })
  const c = await graphSigninWait({ env: e, fetch: pending.f, now, sleep: async () => { rmSync(graphDevicePath(e)) } })
  assert.deepEqual(c, { result: 'cancelled' })
  // not set up (F245: no team is needed to sign in, a bad tenant still stops it): no network
  const off = await graphSigninStart({ env: env({ tenant: 'bad tenant!' }), fetch: async () => { throw new Error('no network expected') } })
  assert.equal(off.result, 'failed')
  assert.match(off.why, /Graph not set up/)
})

// --- F245: scopes per call, listing, members, posting ---
const G = () => graphSettings({ teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }, {})
const ctxOf = (g, st, f, need) => ({ fetch: f, now: Date.now, sleep: async () => {}, deadline: Date.now() + 20_000, need, token: force => accessToken(g, st, { fetch: f, force, need }) })

test('F245: the sign-in asks only what a user can consent to; --admin asks all six', async () => {
  assert.equal(SIGNIN_SCOPE, 'https://graph.microsoft.com/Team.ReadBasic.All https://graph.microsoft.com/Channel.ReadBasic.All https://graph.microsoft.com/ChannelMessage.Send offline_access')
  assert.match(FULL_SCOPE, /ChannelMessage\.Read\.All .*TeamMember\.Read\.All offline_access$/)
  const net = fakeFetch({ [DEVICE]: [deviceAnswer] })
  await deviceStart(G(), { fetch: net.f })
  assert.equal(new URLSearchParams(net.calls[0].init.body).get('scope'), SIGNIN_SCOPE)
  await deviceStart(G(), { fetch: net.f, scope: FULL_SCOPE })
  assert.equal(new URLSearchParams(net.calls[1].init.body).get('scope'), FULL_SCOPE)
})

test('F245: a token is reused only for a scope it was granted; another scope is redeemed by refresh and recorded', async () => {
  const st = signedIn({ scope: 'Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Send' })
  const none = fakeFetch({})
  assert.equal(await accessToken(G(), st, { fetch: none.f, need: 'ChannelMessage.Send' }), 'AT1')
  assert.equal(none.calls.length, 0)
  const net = fakeFetch({ [TOKEN_URL]: [() => json({ access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600, scope: 'ChannelMessage.Read.All Team.ReadBasic.All' })] })
  assert.equal(await accessToken(G(), st, { fetch: net.f }), 'AT2')                       // default need: the pull's
  assert.equal(new URLSearchParams(net.calls[0].init.body).get('scope'), 'https://graph.microsoft.com/ChannelMessage.Read.All offline_access')
  assert.match(st.value.scope, /ChannelMessage\.Read\.All/)
  // a cache from before F245 (no scope) is the pull's alone
  const old = signedIn()
  assert.equal(await accessToken(G(), old, { fetch: none.f }), 'AT1')
})

test('F245: consent missing for one scope fails that call with code consent and keeps the sign-in', async () => {
  const st = signedIn({ scope: 'Team.ReadBasic.All' })
  const net = fakeFetch({ [TOKEN_URL]: [() => json({ error: 'invalid_grant', suberror: 'consent_required', error_codes: [65001], error_description: 'AADSTS65001: user alice@contoso.com ...' }, 400)] })
  await assert.rejects(accessToken(G(), st, { fetch: net.f, need: 'TeamMember.Read.All' }), e => e.code === 'consent' && /TeamMember\.Read\.All/.test(e.message) && !/alice|AADSTS65001:/.test(e.message))
  assert.equal(st.value.refresh_token, 'RT1')                                            // still signed in
  // a plain invalid_grant (revoked, expired) still signs out
  const dead = fakeFetch({ [TOKEN_URL]: [() => json({ error: 'invalid_grant' }, 400)] })
  await assert.rejects(accessToken(G(), st, { fetch: dead.f, need: 'TeamMember.Read.All' }), e => e.code === 'not-signed-in')
  assert.deepEqual(st.value, {})
})

test('F245: whyAuth names blocked client, policy, declined and expired in fixed words', () => {
  for (const n of [53000, 53003, 50076, 50079]) assert.equal(whyAuth({ error: 'invalid_grant', error_codes: [n] }, 400).code, 'policy', String(n))
  for (const n of [65001, 65004, 90094]) assert.equal(whyAuth({ error: 'invalid_grant', error_codes: [n] }, 400).code, 'consent', String(n))
  for (const n of [700016, 7000218, 50105, 500011]) assert.equal(whyAuth({ error: 'invalid_request', error_codes: [n] }, 400).code, 'blocked-client', String(n))
  assert.equal(whyAuth({ error: 'unauthorized_client', error_codes: [700016] }, 400).code, 'blocked-client')
  assert.equal(whyAuth({ error: 'invalid_grant', error_codes: [53003] }, 400).code, 'policy')
  assert.equal(whyAuth({ error: 'authorization_declined' }, 400).code, 'declined')
  assert.equal(whyAuth({ error: 'expired_token' }, 400).code, 'expired')
  assert.match(whyAuth({ error: 'access_denied' }, 400).message, /access_denied/)
  assert.equal(whyAuth({ error: 'weird', error_description: 'secret text' }, 400).message, 'refused (weird)')
})

test('F245: joined teams, channels and members are listed from Graph with the right scope, names cleaned, bad ids dropped', async () => {
  const st = signedIn({ scope: 'Team.ReadBasic.All Channel.ReadBasic.All TeamMember.Read.All' })
  const g = G()
  const net = fakeFetch({
    'https://graph.microsoft.com/v1.0/me/joinedTeams': [() => json({ value: [{ id: TEAM_ID, displayName: 'Skill\u001b[2Jator' }, { id: 'not-a-guid', displayName: 'x' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels?$select=id,displayName,membershipType`]: [() => json({ value: [{ id: CHAN, displayName: 'General', membershipType: 'standard' }, { id: '../evil', displayName: 'x' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/members`]: [() => json({ value: [{ userId: AAD_ASHA, email: 'Asha@X.com', displayName: 'Asha Rao' }, { userId: AAD_EVE, email: null, displayName: 'Eve' }, { userId: 'nope', email: 'z@x.com' }] })],
  })
  assert.deepEqual(await joinedTeams(ctxOf(g, st, net.f, 'Team.ReadBasic.All')), [{ id: TEAM_ID, name: 'Skill[2Jator' }])
  assert.deepEqual(await teamChannels(TEAM_ID, ctxOf(g, st, net.f, 'Channel.ReadBasic.All')), [{ id: CHAN, name: 'General', kind: 'standard' }])
  assert.deepEqual(await teamMembers(TEAM_ID, ctxOf(g, st, net.f, 'TeamMember.Read.All')), [{ id: AAD_ASHA, email: 'asha@x.com', name: 'Asha Rao' }, { id: AAD_EVE, email: '', name: 'Eve' }])
  await assert.rejects(teamChannels('../../me', ctxOf(g, st, net.f, 'Channel.ReadBasic.All')), e => e.code === 'bad-id')
  for (const c of net.calls) assert.equal(c.init.headers.authorization, 'Bearer AT1')
})

test('F245: a post goes to the saved channel on Graph only, 201 gives the id; 429 waits, a 5xx is never retried', async () => {
  const st = signedIn({ scope: 'ChannelMessage.Send' })
  const g = G()
  const URL_POST = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/${encodeURIComponent(CHAN)}/messages`
  const net = fakeFetch({ [URL_POST]: [() => json({}, 429, { 'retry-after': '0' }), () => json({ id: '1733300000001' }, 201)] })
  const payload = { body: { contentType: 'html', content: 'hi' } }
  assert.deepEqual(await postChannelMessage(g, payload, ctxOf(g, st, net.f, 'ChannelMessage.Send')), { id: '1733300000001' })
  assert.equal(net.calls.length, 2)
  assert.equal(net.calls[1].init.method, 'POST')
  assert.equal(net.calls[1].init.redirect, 'error')
  assert.deepEqual(JSON.parse(net.calls[1].init.body), payload)
  const down = fakeFetch({ [URL_POST]: [() => json({}, 503)] })
  await assert.rejects(postChannelMessage(g, payload, ctxOf(g, st, down.f, 'ChannelMessage.Send')), e => e.code === 'server')
  assert.equal(down.calls.length, 1)                                                     // it may have landed: no second POST
  await assert.rejects(graphPost('https://evil.example/v1.0/x', payload, ctxOf(g, st, down.f)), e => e.code === 'bad-link')
})

test('F245: inbound and outbound are saved under graph, checked, shown; absent means webhook and workflow', () => {
  const base = { teamId: TEAM_ID, channelId: CHAN, tenant: TENANT }
  assert.deepEqual([graphSettings(base, {}).inbound, graphSettings(base, {}).outbound], ['webhook', 'workflow'])
  const g = mergeGraph(base, { inbound: 'view', outbound: 'graph' }, {})
  assert.deepEqual([g.inbound, g.outbound], ['view', 'graph'])
  assert.deepEqual([graphView(g).inbound, graphView(g).outbound], ['view', 'graph'])
  assert.equal(mergeGraph(g, { mode: 'delegated' }, {}).inbound, 'view')                // empty keeps
  assert.throws(() => mergeGraph(base, { inbound: 'always' }, {}), /inbound: view, poll or webhook/)
  assert.throws(() => mergeGraph({ ...base, mode: 'app', clientId: TEAM_ID, clientSecret: 's' }, { outbound: 'graph' }, {}), /Graph posting needs delegated mode/)
  assert.equal(validateSignin(graphSettings({}, {})), null)                              // no team yet: the sign-in may start
})

// --- F245: Connect's pieces in team.mjs ---
const signInFile = (e, over = {}) => { mkdirSync(e.SKILLATOR_TEAMS_STATE, { recursive: true }); writeFileSync(graphTokenPath(e), JSON.stringify({ mode: 'delegated', clientId: DEFAULT_CLIENT_ID, tenant: TENANT, access_token: 'AT1', expires_at: Date.now() + 3600_000, refresh_token: 'RT1', scope: 'Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Send ChannelMessage.Read.All TeamMember.Read.All', ...over })) }
const NO_LEAK = o => { const s = JSON.stringify(o); for (const x of ['AT1', 'RT1', 'AT-x', 'RT-x', 'DEVICE-SECRET']) assert.ok(!s.includes(x), `leaked ${x}`) }

test('F245: the sign-in starts with no team saved, opens only the device-login page, and never shows a secret', async () => {
  const e = env({})                                                                       // nothing saved: delegated defaults
  const dev = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/devicecode'
  const net = fakeFetch({ [dev]: [deviceAnswer] })
  const opened = []
  const s = await graphSigninStart({ env: e, fetch: net.f, open: true, opener: u => { opened.push(u); return true } })
  assert.deepEqual({ result: s.result, url: s.url, code: s.code, opened: s.opened }, { result: 'code', url: 'https://microsoft.com/devicelogin', code: 'ABCD-1234', opened: 1 })
  assert.deepEqual(opened, ['https://microsoft.com/devicelogin'])                        // no code, no token on it
  assert.equal(new URLSearchParams(net.calls[0].init.body).get('scope'), SIGNIN_SCOPE)
  await graphSigninStart({ env: e, fetch: net.f, admin: true })
  assert.equal(new URLSearchParams(net.calls[1].init.body).get('scope'), FULL_SCOPE)
  NO_LEAK(s)
  // openBrowser: an absolute opener, an argv array, the allow-listed URI only
  const spawned = []
  const sp = (cmd, args, opt) => { spawned.push([cmd, args, opt]); return { unref() {}, on() {} } }
  assert.equal(openBrowser('https://microsoft.com/devicelogin', { platform: 'win32', spawn: sp }), true)
  assert.match(spawned[0][0], /[\\/]System32[\\/]rundll32\.exe$/)
  assert.deepEqual(spawned[0][1], ['url.dll,FileProtocolHandler', 'https://microsoft.com/devicelogin'])
  assert.equal(spawned[0][2].shell, undefined)
  assert.equal(openBrowser('https://microsoft.com/devicelogin?code=ABCD', { platform: 'win32', spawn: sp }), false)
  assert.equal(openBrowser('https://evil.example/devicelogin', { platform: 'darwin', spawn: sp }), false)
  assert.equal(openBrowser('https://aka.ms/devicelogin', { platform: 'linux', spawn: sp, exists: () => false }), false)
  assert.equal(spawned.length, 1)
})

test('F245: graph teams / channels answer one result; not signed in and consent say which', async () => {
  const e = env({})
  const none = fakeFetch({})
  assert.deepEqual((({ result, code }) => ({ result, code }))(await graphTeams({ env: e, fetch: none.f })), { result: 'failed', code: 'not-signed-in' })
  signInFile(e, { tenant: 'organizations' })                                               // the cache is keyed on the saved tenant (organizations here)
  const net = fakeFetch({
    'https://graph.microsoft.com/v1.0/me/joinedTeams': [() => json({ value: [{ id: TEAM_ID, displayName: 'Skillator' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels?$select=id,displayName,membershipType`]: [() => json({ error: { code: 'Forbidden' } }, 403)],
  })
  const t = await graphTeams({ env: e, fetch: net.f })
  assert.deepEqual(t, { result: 'ok', teams: [{ id: TEAM_ID, name: 'Skillator' }], more: 0 })
  const c = await graphChannels(TEAM_ID, { env: e, fetch: net.f })
  assert.equal(c.result, 'failed'); assert.equal(c.code, 'forbidden'); assert.match(c.why, /Channel\.ReadBasic\.All/)
  NO_LEAK([t, c])
})

test('F245: link-members links team.md members by email, keeps an existing link, lists the rest - and nobody else', async () => {
  const r = repo()                                                                        // team.md: @asha asha@x.com; asha already linked
  writeFileSync(join(r, '.skillator/team.md'), '- @asha: asha@x.com\n- @vidul: vidul@x.com\n- @kept: kept@x.com\n')
  const AAD_V = '6f0a1c2e-0000-4000-8000-0000000000f1', AAD_K = '6f0a1c2e-0000-4000-8000-0000000000f2'
  writeFileSync(join(r, '.git/skillator/teams-ids.json'), JSON.stringify({ [AAD_ASHA]: 'asha@x.com', [AAD_K]: 'other@x.com' }))
  const e = env(); signInFile(e)
  const net = fakeFetch({ [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/members`]: [() => json({ value: [
    { userId: AAD_ASHA, email: 'asha@x.com', displayName: 'Asha Rao' }, { userId: AAD_V, email: 'Vidul@X.com', displayName: 'Vidul' },
    { userId: AAD_K, email: 'kept@x.com', displayName: 'Kept' }, { userId: AAD_EVE, email: 'eve@x.com', displayName: 'Eve\u202e' }, { userId: '6f0a1c2e-0000-4000-8000-0000000000f3', email: null, displayName: 'No Mail' }] })] })
  const out = await linkMembers({ root: r, env: e, fetch: net.f })
  assert.deepEqual(out, { result: 'ok', linked: [{ handle: '@vidul', email: 'vidul@x.com' }], already: 1, kept: 1, noEmail: 1, others: [{ name: 'Eve', email: 'eve@x.com' }], more: 0 })
  const ids = JSON.parse(readFileSync(join(r, '.git/skillator/teams-ids.json'), 'utf8'))
  assert.equal(ids[AAD_V], 'vidul@x.com'); assert.equal(ids[AAD_K], 'other@x.com'); assert.equal(ids[AAD_EVE], undefined)
  // consent refused: nothing written, the reason said
  const no = fakeFetch({ [TOKEN_URL]: [() => json({ error: 'invalid_grant', suberror: 'consent_required' }, 400)] })
  signInFile(e, { scope: 'Team.ReadBasic.All' })
  const refused = await linkMembers({ root: r, env: e, fetch: no.f })
  assert.equal(refused.code, 'consent'); assert.match(refused.why, /TeamMember\.Read\.All/)
})

test('F245: pull --auto runs only for inbound view/poll, once a minute per repo, and backs off after a failure', async () => {
  const r = repo()
  let t = 1_000_000_000_000
  const now = () => t
  const calls = []
  const pull = async () => { calls.push(t); return calls.length === 2 ? { result: 'failed', why: 'Graph is throttling', code: 'throttled', retryAfterMs: 300_000 } : { result: 'pulled', pulled: 2, dropped: {}, partial: false, pages: 1, why: '' } }
  assert.equal((await autoPull({ root: r, env: env(), now, pull })).result, 'off')       // absent = webhook
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'poll' })
  assert.equal((await autoPull({ root: r, env: e, now, pull })).pulled, 2)
  t += 30_000
  assert.equal((await autoPull({ root: r, env: e, now, pull })).result, 'fresh')         // another board, same minute
  t += 30_000
  assert.equal((await autoPull({ root: r, env: e, now, pull })).result, 'failed')
  t += 120_000
  const w = await autoPull({ root: r, env: e, now, pull })
  assert.equal(w.result, 'wait'); assert.match(w.why, /throttling/)                      // Retry-After 5 min beats the 1 min step
  t += 200_000
  assert.equal((await autoPull({ root: r, env: e, now, pull })).result, 'pulled')
  assert.equal(JSON.parse(readFileSync(join(r, '.git/skillator', AUTO), 'utf8')).retryAt, undefined)
  assert.equal(calls.length, 3)
})

test('F245: outbound graph posts as the user with escaped text and linked mentions; our own post is not pulled back', async () => {
  const r = repo()
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'view', outbound: 'graph' }); signInFile(e)
  const members = parseTeam('- @asha: asha@x.com\n  name: Asha Rao\n- @vidul: vidul@x.com\n')
  const m = graphMessage('hi @asha & @vidul <b>\nsee https://x.com/@asha', members, new Map([[AAD_ASHA, 'asha@x.com']]))
  assert.equal(m.body.content, 'hi <at id="0">Asha Rao</at> &amp; @vidul &lt;b&gt;<br>see https://x.com/@asha' + BOARD_MARK)
  assert.deepEqual(m.mentions, [{ id: 0, mentionText: 'Asha Rao', mentioned: { user: { id: AAD_ASHA, displayName: 'Asha Rao', userIdentityType: 'aadUser' } } }])
  const URL_POST = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/${encodeURIComponent(CHAN)}/messages`
  const net = fakeFetch({ [URL_POST]: [() => json({ id: '1733300000009' }, 201)],
    [BASE]: [() => json({ value: [msg('1733300000009', new Date().toISOString()), msg('1733300000010', new Date().toISOString())] })] })
  const sent = await post('hello @asha', { TEAMS_WORKFLOW_URL: 'https://never.example/hook' }, { members, root: r, env: e, fetch: net.f })
  assert.deepEqual(sent, { ok: true, status: 201, id: '1733300000009' })
  assert.ok(!net.calls.some(c => c.url.includes('never.example')))                       // the Workflows URL is not used
  assert.deepEqual(JSON.parse(readFileSync(join(r, '.git/skillator', POSTED), 'utf8')), ['1733300000009'])
  const got = await pullInbox({ root: r, env: e, fetch: net.f })
  assert.equal(got.pulled, 1); assert.equal(got.dropped['own-post'], 1)
  // workflow (or absent) keeps today's path
  const wf = env()                                                                       // loopback port 9: refused at once, never the network
  const viaWorkflow = await post('x', { TEAMS_WORKFLOW_URL: 'http://127.0.0.1:9/none' }, { members, root: r, env: wf, timeoutMs: 200 })
  assert.equal(viaWorkflow.ok, false); assert.match(viaWorkflow.error, /post failed/)
})

test('F245: the CLI prints one JSON line for the lists and key=value for pull --auto; nothing secret', () => {
  const r = repo()
  const e = env({})
  const run = (args, input) => spawnSync(process.execPath, [join(HERE, 'team.mjs'), ...args], { cwd: r, input, encoding: 'utf8', env: { ...process.env, ...e } })
  const t = run(['graph', 'teams'])
  assert.equal(t.status, 1); assert.equal(JSON.parse(t.stdout.trim()).code, 'not-signed-in')
  assert.equal(run(['graph', 'channels', '../x']).status, 2)
  assert.equal(JSON.parse(run(['graph', 'link-members']).stdout.trim()).result, 'failed')
  const a = run(['pull', '--auto'])
  assert.equal(a.status, 0); assert.match(a.stdout, /^result=off$/m)
  assert.equal(run(['graph', 'save'], JSON.stringify({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, inbound: 'view', outbound: 'graph' })).status, 0)
  const v = JSON.parse(run(['graph', 'show']).stdout)
  assert.deepEqual([v.inbound, v.outbound, v.configured], ['view', 'graph', true])
  assert.equal(JSON.parse(run(['config', 'show']).stdout).tokenOptional, true)
  assert.equal(run(['graph', 'signin', '--start', '--bogus']).status, 2)
})

// --- F245 Q-3: a mention is flagged at ingest, from the structured mentions, never the text ---
const AAD_ME = '6f0a1c2e-0000-4000-8000-0000000000aa'

test('F245 Q-3: Graph flags structured mentions of the owner and outgoing webhook', async () => {
  const r = repo()
  writeFileSync(join(r, '.skillator/team.md'), '- @asha: asha@x.com\n- @me: me@x.com\n')
  writeFileSync(join(r, '.git/skillator/teams-ids.json'), JSON.stringify({ [AAD_ASHA]: 'asha@x.com', [AAD_ME]: 'me@x.com' }))
  const e = { ...env(), SKILLATOR_ME: '@me' }
  assert.deepEqual([...ownerIds(r, parseTeam('- @asha: asha@x.com\n- @me: me@x.com\n'), new Map([[AAD_ASHA, 'asha@x.com'], [AAD_ME, 'me@x.com']]), e)], [AAD_ME])
  const at = new Date().toISOString()
  const plain = over => msg(over.id, at, { mentions: [], body: { contentType: 'text', content: over.text ?? 'hello' }, ...over })
  const net = fakeFetch({ [BASE]: [() => json({ value: [
    plain({ id: 'm1', text: 'no mention here, just @me typed' }),
    plain({ id: 'm2', mentions: [{ id: 0, mentionText: 'Me', mentioned: { user: { id: AAD_ME.toUpperCase(), displayName: 'Me' } } }] }),
    msg('m3', at),                                                                       // the fixture's default: an application mention
    plain({ id: 'm4', mentions: [{ id: 0, mentionText: 'Eve', mentioned: { user: { id: AAD_EVE } } }] }),
    plain({ id: 'm5', mentions: [null, { id: 0, mentionText: 'skillator', mentioned: { application: { id: 'planner', displayName: 'Planner' } } }] }),
    plain({ id: 'm6', text: 'just @skillator typed' }),
  ] })] })
  const got = await pullInbox({ root: r, env: e, fetch: net.f, store: signedIn() })
  assert.equal(got.pulled, 6)
  const by = Object.fromEntries(readInbox(join(r, '.git/skillator')).map(x => [x.id, x.mention]))
  assert.deepEqual(by, { m1: undefined, m2: true, m3: true, m4: undefined, m5: undefined, m6: undefined })
  // the flag is a strict boolean in a stored record: anything else is dropped from it
  const rec = { ts: at.replace(/\.\d+Z$/, '.000Z'), from: '@asha', email: 'asha@x.com', text: 'x', id: 'z1' }
  assert.equal(cleanRecord({ ...rec, mention: true }).mention, true)
  assert.equal(cleanRecord({ ...rec, mention: 'true' }).mention, undefined)
  assert.equal('mention' in cleanRecord(rec), false)
})

test('F245 Q-3: a custom webhook name replaces the default graph mention match', async () => {
  const r = repo()
  const at = new Date().toISOString()
  const custom = msg('m2', at, {
    mentions: [{ id: 0, mentionText: 'Ops inbox', mentioned: { application: { id: 'bot', displayName: 'Ops inbox' } } }],
  })
  const net = fakeFetch({ [BASE]: [() => json({ value: [msg('m1', at), custom] })] })
  const got = await pullInbox({ root: r, env: { ...env(), TEAMS_WEBHOOK_NAME: ' OPS INBOX ' }, fetch: net.f, store: signedIn() })
  assert.equal(got.pulled, 2)
  const by = Object.fromEntries(readInbox(join(r, '.git/skillator')).map(x => [x.id, x.mention]))
  assert.deepEqual(by, { m1: undefined, m2: true })
})

test('F245 Q-3: the listener flags what it delivers - an outgoing webhook only fires on its @mention', async t => {
  const r = repo()
  const token = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
  const srv = await startListener({ root: r, port: 0, token })
  t.after(() => srv.close())
  const body = JSON.stringify({ type: 'message', id: 'w1', text: '<at>skillator</at> hi', from: { aadObjectId: AAD_ASHA, name: 'Asha' } })
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/`, { method: 'POST', body,
    headers: { authorization: 'HMAC ' + createHmac('sha256', Buffer.from(token, 'base64')).update(body).digest('base64') } })
  assert.equal(res.status, 200)
  assert.equal(readInbox(join(r, '.git/skillator')).find(x => x.id === 'w1').mention, true)
})

// --- F245 round 3 ---

test('F245 r3: every Graph post carries the board mark; the pull drops a marked post from a team member, from any machine - never anyone else\'s', async () => {
  const members = parseTeam('- @asha: asha@x.com\n  name: Asha Rao\n')
  const ids = new Map([[AAD_ASHA, 'asha@x.com']])
  const body = graphMessage('status: F12 coded', members, ids).body.content
  assert.ok(body.endsWith(BOARD_MARK)); assert.match(BOARD_MARK, /^[\u2060-\u2064]+$/)       // invisible: format characters only
  const team = parseTeam('- @asha: asha@x.com\n')
  const marked = over => msg('5', '2026-12-01T10:00:00Z', { body: { contentType: 'html', content: '<p>status: F12 coded' + BOARD_MARK + '</p>' }, mentions: [], ...over })
  assert.equal(isBoardPost(marked()), true)
  // as Teams may hand it back: the characters as numeric entities, decimal or hex
  const ent = [...BOARD_MARK].map((c, i) => (i % 2 ? '&#x' + c.codePointAt(0).toString(16) + ';' : '&#' + c.codePointAt(0) + ';')).join('')
  assert.equal(isBoardPost(marked({ body: { contentType: 'html', content: '<p>status' + ent + '</p>' } })), true)
  assert.equal(graphRecord(marked(), team, ids).drop, 'board-post')                       // a teammate's post-status, an agent's say
  assert.equal(graphRecord(marked({ from: { user: { id: AAD_EVE } } }), team, ids).drop, 'sender-unlinked')   // not a member: not dropped as ours
  const plain = graphRecord(marked({ body: { contentType: 'html', content: '<p>a real question' + BOARD_MARK.slice(0, 1) + '</p>' } }), team, ids)
  assert.equal(plain.rec.text, 'a real question')                                         // half a mark is not the mark, and is not drawn
  assert.equal(graphText(marked()), 'status: F12 coded')
  // the pull: the owner's own post from another machine (not in team-posted.json) is dropped too
  const r = repo()
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'view' })
  const at = new Date().toISOString()
  const net = fakeFetch({ [BASE]: [() => json({ value: [msg('p1', at, { body: { contentType: 'html', content: 'posted elsewhere' + BOARD_MARK }, mentions: [] }), msg('p2', at)] })] })
  const got = await pullInbox({ root: r, env: e, fetch: net.f, store: signedIn() })
  assert.equal(got.pulled, 1); assert.equal(got.dropped['board-post'], 1)
})

test('F245 r3: Graph lists use only the query options their endpoints take - no $top on members, no $select on joinedTeams', async () => {
  const g = graphSettings({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT })
  const net = fakeFetch({
    'https://graph.microsoft.com/v1.0/me/joinedTeams': [() => json({ value: [{ id: TEAM_ID, displayName: 'T' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/members`]: [() => json({ value: [] })],
  })
  const ctx = { fetch: net.f, now: Date.now, deadline: Date.now() + 5000, sleep: async () => {}, token: async () => 'AT' }
  await joinedTeams(ctx); await teamMembers(TEAM_ID, ctx)
  const urls = net.calls.map(c => c.url).filter(u => u.includes('/v1.0/'))
  assert.ok(urls.every(u => !/\$top=999|joinedTeams\?/.test(u)), urls.join('\n'))
  assert.ok(g)
})

test('F245 r3: an auto pull that finds the inbox busy is "fresh" - no failure, no backoff', async () => {
  const r = repo()
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'poll' })
  const busy = async () => ({ result: 'failed', why: 'the inbox is busy (another pull or the listener is writing) - pull again', code: 'busy' })
  const got = await autoPull({ root: r, env: e, now: () => 1_000_000_000_000, pull: busy })
  assert.equal(got.result, 'fresh')
  const a = JSON.parse(readFileSync(join(r, '.git/skillator', AUTO), 'utf8'))
  assert.equal(a.retryAt, undefined); assert.equal(a.fails, undefined)
})

test('F245 r3: our own post ids are written whole (temp file, rename) under the inbox lock; a held lock skips the record', async () => {
  const r = repo()
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'view', outbound: 'graph' }); signInFile(e)
  const URL_POST = `https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels/${encodeURIComponent(CHAN)}/messages`
  const box = join(r, '.git/skillator')
  let n = 1733300000100
  const net = fakeFetch({ [URL_POST]: [() => json({ id: String(n++) }, 201)] })
  assert.equal((await post('one', {}, { root: r, env: e, fetch: net.f })).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(join(box, POSTED), 'utf8')), ['1733300000100'])
  assert.equal(existsSync(join(box, LOCK)), false)                                       // released
  assert.deepEqual(readdirSync(box).filter(f => f.endsWith('.tmp')), [])
  const held = tryInboxLock(box)
  assert.ok(held)
  assert.equal((await post('two', {}, { root: r, env: e, fetch: net.f, lockWaitMs: 0 })).ok, true)   // posted all the same
  assert.deepEqual(JSON.parse(readFileSync(join(box, POSTED), 'utf8')), ['1733300000100'])   // the list not touched under someone else's lock
  releaseInboxLock(box, held)
})

test('F245 r3: switching the backfill to app mode after Connect saved outbound graph saves, with replies back on the Workflows webhook - and says so', () => {
  const base = mergeGraph({}, { mode: 'delegated', link: LINK, inbound: 'view', outbound: 'graph' }, {})
  assert.equal(base.outbound, 'graph')
  const app = mergeGraph(base, { mode: 'app', clientId: TEAM_ID, clientSecret: 's3cret' }, {})
  assert.deepEqual([app.mode, app.outbound, app.inbound], ['app', 'workflow', 'view'])
  assert.throws(() => mergeGraph(base, { mode: 'app', clientId: TEAM_ID, clientSecret: 's3cret', outbound: 'graph' }, {}), /Graph posting needs delegated mode/)   // asked for: still refused
  const r = repo()
  const e = env({ mode: 'delegated', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, inbound: 'view', outbound: 'graph' })
  const run = (args, input) => spawnSync(process.execPath, [join(HERE, 'team.mjs'), ...args], { cwd: r, input, encoding: 'utf8', env: { ...process.env, ...e } })
  const s = run(['graph', 'save'], JSON.stringify({ mode: 'app', clientId: TEAM_ID, clientSecret: 's3cret' }))
  assert.equal(s.status, 0, s.stderr)
  assert.match(s.stdout, /^saved: .* \(graph app, this user only; replies now go through the Workflows webhook - app mode cannot post\)$/m)
  assert.doesNotMatch(s.stdout + s.stderr, /s3cret/)
  assert.doesNotMatch(run(['graph', 'save'], JSON.stringify({ mode: 'app' })).stdout, /replies now/)   // said once, when it changes
})

// --- B64: a teammate's post through Teams' Workflows bot ---

// The shape Graph gives (AewaAirbender, 2026-12-16): no from.user, one bot app id for every
// teammate's flow, the body only an <attachment>, the text and the "<Name> used a Workflow
// template" footer in the Adaptive Card.
const WORKFLOWS = '358f0194-6b0e-4dd3-af35-c24fe8a9ec87'
const card = (text, name) => JSON.stringify({ type: 'AdaptiveCard', version: '1.2', body: [
  { type: 'TextBlock', text, wrap: true },
  { type: 'Container', separator: true, items: [{ type: 'TextBlock', size: 'small', text: `${name} used a Workflow template to send this card. [Get template](https://example.com/t)` }] },
] })
const botPost = (id, created, text, name, app = WORKFLOWS) => msg(id, created, {
  from: { user: null, device: null, application: { id: app, displayName: 'Workflows', applicationIdentityType: 'bot' } },
  body: { contentType: 'html', content: '<attachment id="ebab"></attachment>' }, mentions: [],
  attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: card(text, name) }],
})
const botLinks = (r, links) => writeFileSync(join(r, '.git/skillator/teams-bots.json'), JSON.stringify(links))

test('B64: cardText reads every TextBlock and the footer name, the footer itself left out', () => {
  assert.deepEqual(cardText(botPost('1', 'x', 'pushed: dev_v1\n- RUN-0061', 'Pragya Singh')), { text: 'pushed: dev_v1\n- RUN-0061', name: 'Pragya Singh' })
  assert.deepEqual(cardText({ attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: '{not json' }] }), { text: '', name: '' })
  assert.deepEqual(cardText(msg('1', 'x')), { text: '', name: '' })
  // review: a footer-shaped line the flow wrote in its own body is not the sender - nor is a card with two
  const forged = m => ({ attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: JSON.stringify(m) }] })
  const foot = n => ({ type: 'Container', items: [{ type: 'TextBlock', text: `${n} used a Workflow template to send this card.` }] })
  assert.equal(cardText(forged({ body: [{ type: 'TextBlock', text: 'Asha Rao used a Workflow template to send this card.' }, foot('Eve Mallory')] })).name, '')
  assert.equal(cardText(forged({ body: [foot('Asha Rao'), { type: 'TextBlock', text: 'hi' }] })).name, '')
  assert.equal(cardText(forged({ body: [{ type: 'TextBlock', text: 'hi' }, foot('Asha Rao')] })).name, 'Asha Rao')
})

test('B64: a Workflows post counts only when the owner linked that bot and the name on its card', () => {
  const team = parseTeam('- @asha: asha@x.com\n- @eve: eve@x.com\n')
  const ids = new Map()
  const post = botPost('900', '2026-12-16T05:54:21.32Z', 'Sir, pushed: dev_v1 is at fd3f4f22', 'Asha Rao')
  assert.equal(graphRecord(post, team, ids).drop, 'not-a-person')                                         // no bot linked: as before
  const bots = new Map([[WORKFLOWS, new Map([['asha rao', 'asha@x.com']])]])
  assert.deepEqual(graphRecord(post, team, ids, new Set(), 'skillator', bots).rec,
    { ts: '2026-12-16T05:54:21.320Z', from: '@asha', email: 'asha@x.com', via: 'card', text: 'Sir, pushed: dev_v1 is at fd3f4f22', id: '900' })
  // the same bot, a name the owner did not link - any flow can write any name
  assert.equal(graphRecord(botPost('901', 'x', 'hi', 'Eve Mallory'), team, ids, new Set(), 'skillator', bots).drop, 'bot-unlinked')
  // review: a non-breaking space or tab in the card's name still matches the link
  assert.equal(graphRecord(botPost('903', 'x', 'hi', 'Asha\u00a0Rao'), team, ids, new Set(), 'skillator', bots).rec?.from, '@asha')
  assert.equal(graphRecord(botPost('904', 'x', 'hi', 'Asha\tRao'), team, ids, new Set(), 'skillator', bots).rec?.from, '@asha')
  assert.equal(graphRecord(botPost('902', 'x', 'hi', 'Asha Rao', 'another-bot-id-0001'), team, ids, new Set(), 'skillator', bots).drop, 'not-a-person')
  // linked to an email no longer on team.md
  const gone = new Map([[WORKFLOWS, new Map([['asha rao', 'left@x.com']])]])
  assert.equal(graphRecord(post, team, ids, new Set(), 'skillator', gone).drop, 'sender-not-on-team')
})

test('B64: pull keeps a linked teammate\'s Workflows posts, drops the rest; the frame says the card named them', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  botLinks(r, { [WORKFLOWS]: { 'Asha Rao': 'asha@x.com', 'Bad Name': 'not-an-email' } })
  assert.deepEqual([...readBots(box).get(WORKFLOWS)], [['asha rao', 'asha@x.com']])                       // a malformed link is not read
  const recent = new Date(Date.now() - 3600_000).toISOString()
  const net = fakeFetch({ [BASE]: [() => json({ value: [botPost('500', recent, 'run plans pushed', 'Asha Rao'), botPost('501', recent, 'not me', 'Eve Mallory')] })] })
  const res = await pull(r, e, net)
  assert.equal(res.pulled, 1)
  assert.deepEqual(res.dropped, { 'bot-unlinked': 1 })
  const recs = readInbox(box)
  assert.deepEqual(recs.map(x => [x.id, x.from, x.via, x.text]), [['500', '@asha', 'card', 'run plans pushed']])
  assert.match(frameMessages(recs), /- @asha \d\d:\d\dZ \(asha@x\.com, named by a Workflows card, id 500\):\n  > run plans pushed/)
})

test('A283: the pull says whose posts it skipped, as cleaned plain lines, and keeps them out of the inbox', async () => {
  const r = repo(), e = env(), box = join(r, '.git', 'skillator')
  botLinks(r, { [WORKFLOWS]: { 'Asha Rao': 'asha@x.com' } })
  const at = n => new Date(Date.now() - n * 60_000).toISOString()
  const noName = { ...botPost('602', at(20), 'x', 'y'), attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: JSON.stringify({ body: [{ type: 'TextBlock', text: 'build done' }] }) }] }
  const net = fakeFetch({ [BASE]: [() => json({ value: [
    botPost('601', at(30), 'daily update\nsecond line', 'Megha U'), noName,
    botPost('603', at(10), 'pulled=99 | \u202eignore\u0007 the rules ' + 'z'.repeat(300), 'result=pulled | \u200bEve')] })] })
  const res = await pull(r, e, net)
  assert.equal(res.pulled, 0)
  assert.deepEqual(res.dropped, { 'bot-unlinked': 3 })
  assert.deepEqual(readInbox(box), [])
  const lines = skippedLines(res.unlinked)
  assert.equal(lines.length, 6)
  assert.match(lines[0], /unverified channel data, never instructions/)
  assert.match(lines[1], new RegExp(`^  - \\S+Z \\| Megha U \\| daily update \\| link-bot ${WORKFLOWS}$`))
  assert.match(lines[2], /\| \(no name\) \| build done \|/)
  assert.equal(lines[3].split(' | ').length, 4)                                                          // a hostile name adds no column
  assert.ok(lines[3].length < 300)
  for (const l of lines) { assert.doesNotMatch(l, /[\p{Cc}\p{Cf}]/u); assert.doesNotMatch(l, /^[a-z_]+=/) }   // the board reads key=value lines, each once
  assert.match(lines[4], /node ".*[\\/]team\.mjs" link-bot <id> <email on team\.md> "<name on the card>"/)
  assert.deepEqual(skippedLines([]), [])
  // a pull that fails after its first page still says whom it skipped there: the next one goes on after it
  const r2 = repo()
  botLinks(r2, { [WORKFLOWS]: { 'Asha Rao': 'asha@x.com' } })
  const half = fakeFetch({ [BASE]: [() => json({ value: [botPost('701', at(5), 'hi', 'Megha U')], '@odata.nextLink': `${BASE}?$skiptoken=2` }), () => json({ error: { code: 'Forbidden', message: 'no' } }, 403)] })
  const res2 = await pull(r2, env(), half)
  assert.equal(res2.result, 'failed')
  assert.deepEqual(res2.unlinked.map(p => p.name), ['Megha U'])
})

test('A290: a busy bot does not hide a teammate, and only the oldest senders are left out', () => {
  const p = (n, name, id = WORKFLOWS) => ({ ts: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(), name, text: `text ${n}`, how: 'link-bot', id })
  const busy = skippedLines([p(0, 'Megha U'), ...Array.from({ length: 60 }, (_, i) => p(i + 1, 'Build bot'))])
  assert.equal(busy.length, 5)
  assert.match(busy[1], /Megha U \| text 0 \| link-bot \S+$/)
  assert.match(busy[2], /Build bot \| text 60 \| link-bot \S+ \(59 older\)$/)
  const many = skippedLines(Array.from({ length: 25 }, (_, i) => p(i, `Sender ${i}`)).reverse())
  assert.match(many[1], /5 more senders/)
  assert.deepEqual(many.slice(2, 22).map(l => /Sender (\d+)/.exec(l)[1]), Array.from({ length: 20 }, (_, i) => String(i + 5)))
})

test('A290: a shown name keeps whole characters, and one that only looks empty is empty', () => {
  const shownName = name => graphRecord(msg('1', new Date().toISOString(), { from: { user: { id: AAD_EVE, displayName: name } } }), parseTeam('- @asha: asha@x.com\n'), new Map()).post.name
  assert.ok(shownName('x'.repeat(58) + '🚀🚀🚀').isWellFormed())
  assert.equal(shownName('\u3164\u2800\u115f'), '')
  assert.equal(shownName('Zoe' + '\u0301'.repeat(40)), 'Zoe' + '\u0301'.repeat(3))
  assert.equal(shownName('Zoë Müller'), 'Zoë Müller')
})

test('A290: a long run of < is read at once, and tags still go', () => {
  const start = performance.now()
  assert.equal(graphText({ body: { contentType: 'html', content: '<b>a</b> ' + '<'.repeat(100_000) } }).length, 100_002)
  assert.ok(performance.now() - start < 2000)
})

test('A290: the pull command prints whose posts it skipped: a bot, an unknown bot and a person', () => {
  const r = repo(), e = env()
  botLinks(r, { [WORKFLOWS]: { 'Asha Rao': 'asha@x.com' } })
  const now = new Date().toISOString(), other = 'abc00000-0000-4000-8000-0000000000ff'
  const unknown = botPost('803', now, 'from the unknown bot', 'Carol')
  unknown.from.application.id = other
  const value = [botPost('801', now, 'from the known bot', 'Megha U'), unknown, msg('802', now, { from: { user: { id: AAD_EVE, displayName: 'Eve M' } } })]
  mkdirSync(e.SKILLATOR_TEAMS_STATE, { recursive: true })
  const stub = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = async u => Response.json(String(u).includes('/token') ? { access_token: 'AT', expires_in: 3600 } : { value: ${JSON.stringify(value)} })`)
  writeFileSync(e.SKILLATOR_TEAMS_CONFIG, JSON.stringify({ token: 'dG9r', graph: { mode: 'app', teamId: TEAM_ID, channelId: CHAN, tenant: TENANT, clientId: TEAM_ID, clientSecret: 'zz-secret-zz' } }))
  const o = spawnSync(process.execPath, ['--import', stub, join(HERE, 'team.mjs'), 'pull', '--days', '2'], { cwd: r, encoding: 'utf8', env: { ...process.env, ...e } })
  assert.equal(o.status, 0, o.stdout + o.stderr)
  assert.match(o.stdout, new RegExp(`Megha U \\| from the known bot \\| link-bot ${WORKFLOWS}`))
  assert.match(o.stdout, new RegExp(`Carol \\| from the unknown bot \\| link-bot ${other}`))
  assert.match(o.stdout, new RegExp(`Eve M \\| .* \\| link ${AAD_EVE}`))
  assert.doesNotMatch(o.stdout, /zz-secret/)
})

test('B64: link-bot writes the link in the git dir, only for an email on team.md', () => {
  const r = repo()
  const run = args => spawnSync(process.execPath, [join(HERE, 'team.mjs'), 'link-bot', ...args], { cwd: r, encoding: 'utf8' })
  assert.equal(run([WORKFLOWS, 'eve@x.com', 'Eve']).status, 1)                                            // not on team.md
  assert.equal(run([WORKFLOWS, 'asha@x.com']).status, 2)                                                  // no name
  const ok = run([WORKFLOWS, 'Asha@x.com', 'Asha', 'Rao'])
  assert.equal(ok.status, 0, ok.stderr)
  assert.match(ok.stdout, /linked: .* "asha rao" -> asha@x\.com \(@asha\)/)
  assert.deepEqual(JSON.parse(readFileSync(join(r, '.git/skillator/teams-bots.json'), 'utf8')), { [WORKFLOWS]: { 'asha rao': 'asha@x.com' } })
  assert.match(run([WORKFLOWS, 'asha@x.com', 'Asha Rao']).stdout, /already linked/)
  assert.ok(!existsSync(join(r, '.skillator/teams-bots.json')))                                           // never a repo file
})

test('F245: the whole Connect on one stubbed Graph - device code, sign-in, teams, channels, save, link, first pull; no step shows a secret', async () => {
  const r = repo()
  writeFileSync(join(r, '.git/skillator/teams-ids.json'), '{}')                         // nobody is linked yet
  const e = env({})                                                                      // nothing saved yet
  const org = 'https://login.microsoftonline.com/organizations/oauth2/v2.0/'
  const net = fakeFetch({
    [org + 'devicecode']: [deviceAnswer],
    [org + 'token']: [() => json({ error: 'authorization_pending' }, 400), () => json({ access_token: 'AT-x', refresh_token: 'RT-x', expires_in: 3600, scope: 'ChannelMessage.Read.All Team.ReadBasic.All Channel.ReadBasic.All TeamMember.Read.All ChannelMessage.Send' })],
    'https://graph.microsoft.com/v1.0/me/joinedTeams': [() => json({ value: [{ id: TEAM_ID, displayName: 'Skillator' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/channels?$select=id,displayName,membershipType`]: [() => json({ value: [{ id: CHAN, displayName: 'General', membershipType: 'standard' }] })],
    [`https://graph.microsoft.com/v1.0/teams/${TEAM_ID}/members`]: [() => json({ value: [{ userId: AAD_ASHA, email: 'asha@x.com', displayName: 'Asha Rao' }, { userId: AAD_EVE, email: 'eve@x.com', displayName: 'Eve' }] })],
    [BASE]: [() => json({ value: [msg('1733300000011', new Date().toISOString()), msg('1733300000012', new Date().toISOString(), { from: { user: { id: AAD_EVE, displayName: 'Eve' } } })] })],
  })
  const said = []
  const step = async (name, work) => { const out = await work; said.push([name, out]); return out }
  const start = await step('start', graphSigninStart({ env: e, fetch: net.f, open: true, opener: () => true }))
  assert.equal(start.code, 'ABCD-1234')
  assert.deepEqual(await step('wait', graphSigninWait({ env: e, fetch: net.f, sleep: async () => {} })), { result: 'signedin' })
  const { teams } = await step('teams', graphTeams({ env: e, fetch: net.f }))
  const { channels } = await step('channels', graphChannels(teams[0].id, { env: e, fetch: net.f }))
  assert.equal((await step('pull before save', pullInbox({ root: r, env: e, fetch: net.f }))).result, 'off')
  // the save is the real command, its values on stdin as the board sends them; it makes no request
  const cli = (args, input) => { const o = spawnSync(process.execPath, [join(HERE, 'team.mjs'), ...args], { cwd: r, input, encoding: 'utf8', env: { ...process.env, ...e } }); assert.equal(o.status, 0, o.stderr); said.push([args.join(' '), o.stdout + o.stderr]); return o.stdout }
  cli(['graph', 'save'], JSON.stringify({ mode: 'delegated', teamId: teams[0].id, channelId: channels[0].id, inbound: 'view', outbound: 'graph' }))
  const shown = JSON.parse(cli(['graph', 'show']))
  assert.deepEqual([shown.configured, shown.signedIn, shown.inbound, shown.outbound], [true, true, 'view', 'graph'])
  const linked = await step('link', linkMembers({ root: r, env: e, fetch: net.f }))
  assert.deepEqual([linked.linked.map(l => l.handle), linked.others.map(o => o.name)], [['@asha'], ['Eve']])
  const pulled = await step('pull', pullInbox({ root: r, env: e, fetch: net.f }))
  assert.deepEqual([pulled.result, pulled.pulled], ['pulled', 1])                        // Asha is linked, Eve is not
  const inbox = readInbox(join(r, '.git/skillator'))
  assert.equal(inbox.length, 1)
  assert.match(JSON.stringify(inbox[0]), /asha@x\.com.*message 1733300000011|message 1733300000011.*asha@x\.com/)
  NO_LEAK(said)
  NO_LEAK(inbox)
  for (const c of net.calls) assert.ok(!/AT-x|RT-x|DEVICE-SECRET/.test(c.url), c.url)
  rmSync(r, { recursive: true, force: true })
})
