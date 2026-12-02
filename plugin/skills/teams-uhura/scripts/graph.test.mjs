// F230 teams-uhura: the Microsoft Graph backfill - the channel link, the settings and the two
// auth modes, the token refresh, the pull (paging, dedupe, the since cursor, 401, 429) into
// the inbox. node --test; also run by the ops-board suite (ops/tests/teams.test.mts). Never
// the network, never a sign-in: every fetch here is a mock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseChannelLink, graphSettings, validateGraph, mergeGraph, graphView, accessToken, graphGet, clientAssertion,
  retryAfterMs, DEFAULT_CLIENT_ID, DELEGATED_SCOPE } from './graph.mjs'
import { pullInbox, graphText, graphRecord, CURSOR, saveConfig, parseTeam } from './team.mjs'
import { readInbox, after, writeMarker, READ, appendRecord } from './inbox.mjs'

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
  assert.equal(cur.since, new Date(Date.parse(recent)).toISOString())
})

test('pull: a second pull reads from the cursor, stops at a stale page and appends nothing twice', async () => {
  const r = repo(), e = env()
  const box = join(r, '.git', 'skillator')
  const t1 = new Date(Date.now() - 3600_000).toISOString()
  const page = () => json({ value: [msg('500', t1), msg('400', '2020-01-01T00:00:00Z')], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/more' })
  const first = fakeFetch({ [BASE]: [page], 'https://graph.microsoft.com/v1.0/more': [() => json({ value: [msg('390', '2020-01-01T00:00:00Z')] })] })
  assert.equal((await pull(r, e, first)).pulled, 1)                    // 400 is older than 7 days
  const second = fakeFetch({ [BASE]: [page], 'https://graph.microsoft.com/v1.0/more': [() => { throw new Error('read past the cursor') }] })
  const res = await pull(r, e, second)
  assert.equal(res.pulled, 0)                                         // 500 again: deduped on id
  assert.deepEqual(readInbox(box).map(x => x.id), ['500'])
  // a whole page older than the cursor ends the read
  const stale = fakeFetch({ [BASE]: [() => json({ value: [msg('400', '2020-01-01T00:00:00Z')], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/more' })] })
  await pull(r, e, stale)
  assert.equal(stale.calls.length, 1)
  // --days reads further back than the cursor
  const back = fakeFetch({ [BASE]: [() => json({ value: [msg('450', new Date(Date.now() - 3 * 86_400_000).toISOString())] })] })
  assert.equal((await pull(r, e, back, { days: 5, forceDays: true })).pulled, 1)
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
})
