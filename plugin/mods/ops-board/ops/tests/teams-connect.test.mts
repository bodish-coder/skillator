import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freshConnect, parseList, parseLinked, parsePull, needsSignin, fallback, connectJson, handleFor, connectRows, autoPullToast, nextInbound, toggleMinute } from '../../hooks/lib/teamsconnect'
import { parseGraphView, graphStatus } from '../../hooks/lib/graphsetup'
import { setupError, parseCfgView, SETUP_FIELDS } from '../../hooks/lib/teamsconfig'
import { argvFor, isNodeCall } from '../../hooks/lib/calls'

const TEAM = '0f9a1c2e-1111-4000-8000-00000000beef', CHAN = '19:a1b2c3d4e5f6@thread.tacv2'

test('F245: the lists are parsed strictly - ids checked, names cleaned, a refusal keeps its code', () => {
  const t = parseList(`{"result":"ok","teams":[{"id":"${TEAM}","name":"Skill\\u001b[2Jator"},{"id":"x","name":"bad"}],"more":0}\n`, 'teams')
  assert.deepEqual(t, { ok: true, items: [{ id: TEAM, name: 'Skill[2Jator' }], more: 0 })
  const c = parseList(`{"result":"ok","channels":[{"id":"${CHAN}","name":"General","kind":"private"}],"more":3}\n`, 'channels')
  assert.deepEqual(c, { ok: true, items: [{ id: CHAN, name: 'General', kind: 'private' }], more: 3 })
  assert.deepEqual(parseList('{"result":"failed","code":"consent","why":"Team.ReadBasic.All is not approved"}', 'teams'), { ok: false, code: 'consent', why: 'Team.ReadBasic.All is not approved' })
  assert.deepEqual(parseList('garbage', 'teams'), { ok: false, code: 'bad-output', why: 'unexpected output from teams-uhura' })
  assert.equal(needsSignin('not-signed-in') && needsSignin('consent') && needsSignin('policy') && !needsSignin('forbidden'), true)
})

test('F245: link-members output, the pull lines and the save JSON', () => {
  const l = parseLinked('{"result":"ok","linked":[{"handle":"@vidul","email":"vidul@x.com"}],"already":1,"kept":0,"noEmail":0,"others":[{"name":"Eve","email":"eve@x.com"},{"name":"x","email":"not an email"}],"more":0}')
  assert.deepEqual(l, { ok: true, linked: ['@vidul'], others: [{ name: 'Eve', email: 'eve@x.com' }], already: 1, kept: 0 })
  assert.deepEqual(parsePull('result=pulled\npulled=4\ndropped=1\npartial=0\n'), { result: 'pulled', pulled: 4, why: null })
  const c = { ...freshConnect(), team: { id: TEAM, name: 'T' }, channel: { id: CHAN, name: 'General' } }
  assert.deepEqual(JSON.parse(connectJson(c)), { mode: 'delegated', teamId: TEAM, channelId: CHAN, inbound: 'view', outbound: 'graph' })
  assert.equal(handleFor('Asha.Rao+x@contoso.com', ['@asha.rao']), '@asha.rao2')
  assert.equal(handleFor('üñï@x.com', []), '@member')   // nothing in the handle alphabet left
})

test('F245: every refusal names the fallback for its piece', () => {
  assert.match(fallback('list', 'consent', 'w'), /paste the channel link/i)
  assert.match(fallback('members', 'forbidden', 'w'), /team\.mjs link/)
  assert.match(fallback('pull', 'consent', 'w'), /Grant as admin.*outgoing webhook/s)
})

test('F245: the rows per step - the code shown, never a token; picks; modes; done with one add row a person', () => {
  const code = connectRows({ ...freshConnect(), step: 'signin', url: 'https://microsoft.com/devicelogin', code: 'ABCD-1234', copied: true, opened: true })
  assert.deepEqual(code.map(r => r.key), ['connect:step', 'connect:code', 'connect:copy', 'connect:open', 'connect:note'])
  assert.match(code[1]!.text, /ABCD-1234.*copied/)
  const pick = connectRows({ ...freshConnect(), step: 'team', teams: [{ id: TEAM, name: 'Skillator' }] })
  assert.ok(pick.some(r => r.key === 'connect:pick:' + TEAM && r.kind === 'pick'))
  const modes = connectRows({ ...freshConnect(), step: 'modes' }).map(r => r.key)
  assert.deepEqual(modes, ['connect:step', 'connect:inbound', 'connect:minute', 'connect:outbound', 'connect:go'])
  // Q-1: every minute is a toggle, off by default, labelled with the terms when on; the webhook has none
  assert.match(connectRows({ ...freshConnect(), step: 'modes' })[2]!.text, /Every minute {2}\[ \] off/)
  const on = connectRows({ ...freshConnect(), step: 'modes', inbound: toggleMinute('view') })
  assert.match(on[2]!.text, /\[x\] on/); assert.ok(on.some(r => r.kind === 'note' && /once a day/.test(r.text)))
  assert.ok(!connectRows({ ...freshConnect(), step: 'modes', inbound: nextInbound('view') }).some(r => r.key === 'connect:minute'))
  assert.deepEqual([nextInbound('poll'), nextInbound('webhook'), toggleMinute('poll'), toggleMinute('webhook')], ['webhook', 'view', 'view', 'webhook'])
  const done = connectRows({ ...freshConnect(), step: 'done', linked: ['@vidul'], others: [{ name: 'Eve', email: 'eve@x.com' }], pulled: 3, askAdmin: true })
  assert.ok(done.some(r => r.key === 'connect:add:eve@x.com'))
  assert.ok(done.some(r => r.key === 'connect:admin'))
  assert.ok(done.some(r => /pulled 3/.test(r.text)))
  const failed = connectRows({ ...freshConnect(), step: 'failed', error: 'x', askLink: true }).map(r => r.key)
  assert.deepEqual(failed, ['connect:step', 'connect:error', 'connect:link'])
})

test('F245: graph show / config show carry the new fields; the token is optional with Graph inbound; the calls map', () => {
  const v = parseGraphView('{"configured":true,"missing":null,"mode":"delegated","tenant":"organizations","clientId":"c","teamId":"t","channelId":"c","clientSecret":false,"certPath":null,"signedIn":true,"inbound":"poll","outbound":"graph"}')
  assert.deepEqual([v?.inbound, v?.outbound], ['poll', 'graph'])
  assert.equal(parseGraphView('{"configured":false,"mode":"delegated"}')?.inbound, 'webhook')
  assert.match(graphStatus(v), /in: every minute · out: Graph$/)
  const cfg = parseCfgView('{"path":"/h/t.json","token":false,"workflowUrl":null,"port":3978,"statusPosts":false,"tokenOptional":true}')
  assert.equal(setupError({ token: '', url: '', port: '3978', posts: false }, cfg), null)
  assert.equal(SETUP_FIELDS[0], 'connect')
  assert.equal(SETUP_FIELDS.at(-1), 'setupWalk')
  for (const c of ['team-graph-teams', 'team-graph-link', 'team-graph-signin-open', 'team-graph-signin-admin', 'team-pull-auto', 'team-graph-channels'] as const) assert.ok(isNodeCall(c))
  assert.deepEqual(argvFor('team-graph-channels', false, '/s/skills', [TEAM], '/usr/bin/node').slice(2), ['graph', 'channels', TEAM])
  assert.deepEqual(argvFor('team-graph-signin-admin', false, '/s/skills', [], '/usr/bin/node').slice(2), ['graph', 'signin', '--start', '--open', '--admin'])
  assert.deepEqual(argvFor('team-pull-auto', false, '/s/skills', [], '/usr/bin/node').slice(2), ['pull', '--auto'])
})

test('F245: the automatic pull toasts only news', () => {
  assert.deepEqual(autoPullToast('result=pulled\npulled=0\n', null), { toast: null, why: null })
  assert.deepEqual(autoPullToast('result=pulled\npulled=2\n', null), { toast: '✓ Teams: pulled 2', why: null })
  assert.deepEqual(autoPullToast('result=fresh\n', 'x'), { toast: null, why: 'x' })
  const f = autoPullToast('result=failed\nwhy=not signed in\n', null)
  assert.match(f.toast!, /^✗ Teams auto-pull: not signed in/)
  assert.equal(autoPullToast('result=wait\nwhy=not signed in\n', f.why).toast, null)   // said once
  // r3: a backoff wait is not news (every board start would re-say it); an empty why is never toasted
  assert.deepEqual(autoPullToast('result=wait\nwhy=Graph is throttling\n', null), { toast: null, why: null })
  assert.equal(autoPullToast('result=wait\nwhy=\n', null).toast, null)
  assert.equal(autoPullToast('result=failed\nwhy=\n', null).toast, '✗ Teams auto-pull: failed')
  assert.equal(autoPullToast('', null).toast, '✗ Teams auto-pull: no answer')
})
