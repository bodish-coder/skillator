// F66: the Messages tab and the Teams setup form, in the shared reducer and frames (the
// standalone app, pi and the Antigravity IDE all draw these).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, reduce, onInbox, afterRun, settle, point, autoPullEffect, autoPull, connectFields } from '../state'
import type { State, Effect } from '../state'
import { connectRows } from '../../hooks/lib/teamsconnect'
import { frame, cells } from '../draw'
import { parseInbox, unreadCount, messageLines, shownMsgs, windowLines, moveSel } from '../../hooks/lib/inbox'
import { setupError, unmask, freshSetup, parseCfgView } from '../../hooks/lib/teamsconfig'
import { parseGraphView } from '../../hooks/lib/graphsetup'
import { makeEngine } from '../engine'
import type { Host } from '../nodehost'

const P = { color: false, ascii: false, plain: true }
const text = (s: State) => frame(s, P).join('\n')
const rec = (id: string, from: string, text: string, min: number) =>
  JSON.stringify({ ts: `2026-10-23T09:${String(min).padStart(2, '0')}:00.000Z`, from, email: from.slice(1) + '@x.com', text, id })
const INBOX = [rec('1', '@asha', 'can you look at F12?', 10), rec('2', '@vidul', 'build is red\nsecond line', 11), rec('3', '@asha', 'never mind', 12)].join('\n') + '\n'
const TOKEN = Buffer.from('a-32-byte-security-token-for-tst').toString('base64')
const CFG_NONE = '{"path":"/h/.skillator/teams.json","token":false,"workflowUrl":null,"port":3978,"statusPosts":false}\n'
const CFG_SET = '{"path":"/h/.skillator/teams.json","token":true,"workflowUrl":"prod.example","port":4000,"statusPosts":true}\n'
const ok = (out: string, argv = ['node', 'team.mjs']) => ({ code: 0, out, err: '', argv })
const press = (s: State, ...keys: (string | { name: string; sequence?: string; shift?: boolean; ctrl?: boolean })[]) =>
  keys.reduce((x, k) => reduce(x, typeof k === 'string' ? { name: k } : k).state, s)
const type = (s: State, str: string) => [...str].reduce((x, c) => reduce(x, { name: c, sequence: c }).state, s)
const runs = (effs: Effect[]) => effs.filter((e): e is Extract<Effect, { kind: 'run' }> => e.kind === 'run')

const s0 = onInbox(initial(80, 24, 0), INBOX, '1')

test('inbox: parsed, unread after the read marker', () => {
  const m = parseInbox(INBOX)
  assert.deepEqual(m.map(x => x.id), ['1', '2', '3'])
  assert.equal(unreadCount(m, '1'), 2)
  assert.equal(unreadCount(m, null), 3)
  assert.equal(unreadCount(m, 'gone'), 3)
})

test('the tab bar says 4 Messages with the unread count; 4 opens it, newest first, a read marker line', () => {
  assert.match(frame(s0, P)[0]!, /^ 1 Dashboard   2 Tickets   3 Health   4 Messages \(2\)/)
  const st = reduce(s0, { name: '4' })
  assert.equal(st.state.tab, 'messages')
  assert.deepEqual(runs(st.effects).map(e => e.call), ['team-config-show', 'team-arm-status', 'team-graph-show'])   // F245: the inbound mode too
  const t = text(st.state)
  assert.match(t, /2 unread · 3 messages · Teams channel/)
  const rows = frame(st.state, P)
  const i3 = rows.findIndex(l => l.includes('never mind')), i2 = rows.findIndex(l => l.includes('build is red'))
  const mark = rows.findIndex(l => l.includes('──── read ────')), i1 = rows.findIndex(l => l.includes('can you look at F12?'))
  assert.ok(i3 < i2 && i2 < mark && mark < i1, `${i3} ${i2} ${mark} ${i1}`)
  assert.match(rows[i3]!, /^› ● 10-23 09:12Z  @asha/)
  assert.match(rows[i2]!, /^  ● 10-23 09:11Z  @vidul +build is red$/)
  assert.doesNotMatch(t, /second line/)                      // collapsed until Enter
  const foot = frame({ ...s0, tab: 'messages' }, P), at = foot.findIndex(l => l.includes('m mark'))   // F177: at 80 the keys wrap to two rows
  assert.match(foot.slice(at - 1, at + 1).join(' · '), /\[\u2191\u2193 move\] \u00b7 \[enter open\] \u00b7 \[f mentions\](?: \u00b7 |\n)\[m mark all read\] \u00b7 \[p pull\](?: \u00b7 |\n)\[q quit\]/)
  for (const l of frame(st.state, P)) assert.ok(cells(l) <= 80, l)
  assert.doesNotMatch(frame(onInbox(s0, INBOX, '3'), P)[0]!, /\(\d+\)/)  // all read: no count
})

test('F230: p pulls through teams-uhura and toasts pulled N; refusals, garbled replies and ctrl+p are handled', () => {
  const s = { ...s0, tab: 'messages' as const }
  assert.match(text(s), /p pull/)
  const st = reduce(s, { name: 'p' })
  assert.equal(st.state.toast, 'Pulling Teams messages…')
  const [e] = runs(st.effects)
  assert.equal(e!.call, 'team-pull')
  assert.deepEqual(e!.args, [])
  const done = afterRun(e!, ok('result=pulled\npulled=3\ndropped=1\npartial=1\n'), st.state, 0).state
  assert.equal(done.toast, '✓ pulled 3 (1 skipped; more to read - p again)')
  assert.equal(done.pullBusy, false)
  // review 8: dropped_why says which drops were senders not on the team
  const why = afterRun(e!, ok('result=pulled\npulled=1\ndropped=4\ndropped_why=sender-unlinked:2,not-a-person:1,deleted:1\npartial=0\n'), st.state, 0).state
  assert.equal(why.toast, '✓ pulled 1 (2 from senders not on the team; 2 skipped)')
  // nit 9: a long dropped_why (past 200 characters) still adds up
  const many = ['sender-unlinked:5', ...Array.from({ length: 20 }, (_, i) => `reason-${String.fromCharCode(97 + i)}:1`)].join(',')
  assert.ok(many.length > 200)
  assert.equal(afterRun(e!, ok(`result=pulled\npulled=0\ndropped=25\ndropped_why=${many}\n`), st.state, 0).state.toast, '✓ pulled 0 (5 from senders not on the team; 20 skipped)')
  // review 10: a key named like an Object.prototype member is not a duplicate
  assert.equal(afterRun(e!, ok('constructor=x\n__proto__=y\nresult=pulled\npulled=2\n'), st.state, 0).state.toast, '✓ pulled 2')
  // review 5: a second p while one is in flight runs nothing
  assert.equal(st.state.pullBusy, true)
  const again = reduce(st.state, { name: 'p' })
  assert.equal(runs(again.effects).length, 0)
  assert.equal(again.state.toast, 'Teams: still pulling - one moment')
  assert.equal(runs(reduce(done, { name: 'p' }).effects).length, 1)   // and once it is back, p pulls again
  const none = afterRun(e!, ok('result=pulled\npulled=0\ndropped=0\npartial=0\n'), st.state, 0).state
  assert.equal(none.toast, '✓ pulled 0')
  const off = afterRun(e!, { code: 1, out: 'result=off\nwhy=Graph backfill not set up (team id: a GUID) - run: node team.mjs graph setup\n', err: '', argv: ['node'] }, st.state, 0).state
  assert.match(off.toast ?? '', /^✗ pull: Graph backfill not set up/)
  const twice = afterRun(e!, ok('result=pulled\npulled=1\npulled=9\n'), st.state, 0).state
  assert.equal(twice.toast, '✗ pull: unexpected output from teams-uhura')
  const died = afterRun(e!, { code: 1, out: '', err: 'team: boom', argv: ['node'] }, st.state, 0).state
  assert.equal(died.toast, '✗ pull: boom')
  assert.equal(runs(reduce(s, { name: 'p', ctrl: true }).effects).length, 0)
})

test('A261: a pull that failed after some pages says what it kept and that p reads on; skipped replies are told', () => {
  const s = { ...s0, tab: 'messages' as const }
  const st = reduce(s, { name: 'p' })
  const [e] = runs(st.effects)
  const fail = (out: string) => afterRun(e!, { code: 1, out, err: '', argv: ['node'] }, st.state, 0).state.toast
  // the terminal board and the pane share pullToast (hooks/lib/inbox.ts): one text for both
  assert.equal(fail('result=failed\npulled=4\npartial=1\nwhy=Graph said 404 - check the team id (4 pulled before it)\n'),
    '✗ pull: Graph said 404 - check the team id (4 pulled before it) - more to read - p again')
  assert.equal(fail('result=failed\npulled=0\npartial=1\nwhy=Graph said 403\n'), '✗ pull: Graph said 403 - more to read - p again')
  assert.equal(fail('result=failed\npulled=2\npartial=0\nwhy=Graph said 403 (2 pulled before it)\n'), '✗ pull: Graph said 403 (2 pulled before it)')
  // a why without the count (an older teams-uhura): pulled= says it
  assert.equal(fail('result=failed\npulled=3\npartial=1\nwhy=Graph said 403\n'), '✗ pull: Graph said 403 (3 pulled before it) - more to read - p again')
  assert.equal(fail('result=failed\nwhy=Graph said 403\n'), '✗ pull: Graph said 403')
  assert.equal(afterRun(e!, ok('result=pulled\npulled=5\ndropped=0\npartial=0\nskipped=2\n'), st.state, 0).state.toast, '✓ pulled 5 (replies unreadable in 2 threads)')
  assert.equal(afterRun(e!, ok('result=pulled\npulled=5\nskipped=1\npartial=1\n'), st.state, 0).state.toast, '✓ pulled 5 (replies unreadable in 1 thread; more to read - p again)')
  assert.equal(fail('result=failed\npulled=3\npartial=1\nskipped=1\nwhy=Graph said 403 (3 pulled before it)\n'), '✗ pull: Graph said 403 (3 pulled before it); replies unreadable in 1 thread - more to read - p again')
})

test('Enter opens a message whole; m marks all read through teams-uhura, then the count goes', () => {
  let s = press({ ...s0, tab: 'messages' }, 'down', 'return')
  assert.match(text(s), /build is red\n    second line/)
  const st = reduce(s, { name: 'm' })
  const [e] = runs(st.effects)
  assert.equal(e!.call, 'team-mark-read')
  assert.deepEqual(e!.args, ['3'])
  s = afterRun(e!, ok('read up to 3\n'), st.state, 0).state
  assert.equal(s.msgRead, '3')
  assert.doesNotMatch(frame(s, P)[0]!, /Messages \(/)
  // a refusal is said, the marker stays
  const bad = afterRun(e!, { code: 1, out: '', err: 'team: nope', argv: ['node'] }, st.state, 0).state
  assert.equal(bad.msgRead, '1')
  assert.match(bad.toast ?? '', /nope/)
})

test('control characters in a message never reach the frame (no escape sequence, no fake line)', () => {
  const evil = rec('9', '@asha', 'x\u001b[2J\u001b]0;pwned\u0007 y\u2028fake line\rmore', 30) + '\n'
  const s = press(onInbox({ ...initial(80, 24, 0), tab: 'messages' }, evil, null), 'return')
  const f = frame(s, { color: true, ascii: false }).join('\n').replace(/\x1b\[[0-9;]*m/g, '')
  assert.doesNotMatch(f, /[\u0000-\u0009\u000b-\u001f\u007f\u2028]/)
  assert.match(f, /x\[2J\]0;pwned y/)
})

test('B21: entering Messages shows inbox or unconfigured state, not setup; setup opens only on explicit action', () => {
  const st = reduce(s0, { name: '4' })
  const [show] = runs(st.effects)
  const s = settle(show!.then(ok(CFG_NONE))(st.state)).state
  assert.equal(s.setup, null, 'setup must not open on its own when no token is saved')
  assert.doesNotMatch(text(s), /Teams setup/)
  assert.match(text(s), /2 unread · 3 messages/)

  // explicit s opens setup; escape cancels
  for (const key of ['s', 'c', 'x', 'y', 't']) {
    const ignored = reduce(s, { name: key })
    assert.equal(ignored.state.setup, null)
    assert.deepEqual(ignored.effects, [])
  }
  const withSetup = press(s, '9', 's')
  assert.ok(withSetup.setup, 'setup opens on explicit s action')
  assert.match(text(withSetup), /Teams setup/)
  const back = press(withSetup, 'escape')
  assert.equal(back.setup, null)
  assert.equal(back.tab, 'priorities')
  assert.match(text(back), /9 Setup/)

  // configured state (CFG_SET)
  const set = settle(show!.then(ok(CFG_SET))(st.state)).state
  assert.equal(set.setup, null)
  assert.ok(press(set, '9', 's').setup)
  assert.equal(press(press(set, '9', 's'), 'escape').setup, null)

  // unconfigured state when inbox is empty: shows empty inbox state, not setup
  const empty = onInbox(initial(80, 24, 0), '', null)
  const stEmpty = reduce(empty, { name: '4' })
  const [showEmpty] = runs(stEmpty.effects)
  const sEmpty = settle(showEmpty!.then(ok(CFG_NONE))(stEmpty.state)).state
  assert.equal(sEmpty.setup, null)
  assert.match(text(sEmpty), /no team messages yet/)
  assert.doesNotMatch(text(sEmpty), /Teams setup/)

  // pointer navigation: tab click and footer button click
  const ptrTab = point(s0, { kind: 'tab', tab: 'messages' })
  const [showPtr] = runs(ptrTab.effects)
  const sPtr = settle(showPtr!.then(ok(CFG_NONE))(ptrTab.state)).state
  assert.equal(sPtr.setup, null)
  const sPtrOpen = point(point(sPtr, { kind: 'tab', tab: 'priorities' }).state, { kind: 'key', key: { name: 's' } })
  assert.ok(sPtrOpen.state.setup)
  const sPtrCancel = point(sPtrOpen.state, { kind: 'key', key: { name: 'escape' } })
  assert.equal(sPtrCancel.state.setup, null)
})

const openSetup = (cfg: string) => {
  const st = reduce({ ...s0, tab: 'priorities' }, { name: 's' })
  const [show] = runs(st.effects)
  return show ? settle(show.then(ok(cfg))(st.state)).state : st.state
}

test('login selection confirms; escape cancels without saving', () => {
  const s = { ...openSetup(CFG_SET), setupField: 'login' as const }
  const ask = reduce(s, { name: 'return' })
  assert.equal(ask.state.setup?.confirmLogin, true)
  assert.deepEqual(ask.effects, [])
  const cancel = reduce(ask.state, { name: 'escape' })
  assert.ok(cancel.state.setup)
  assert.equal(cancel.state.setup.confirmLogin, false)
  assert.deepEqual(cancel.effects, [])
})

test('confirmed login runs once, preserves drafts, and ignores completion after close/reopen', () => {
  let s = type(openSetup(CFG_SET), 'ylr')
  assert.equal(s.setup?.token, 'ylr')
  s = { ...s, setupField: 'login' }
  const ask = reduce(s, { name: 'space' })
  assert.equal(ask.state.setup?.confirmLogin, true)
  assert.deepEqual(reduce(ask.state, { name: 'n' }).effects, [])
  assert.equal(point(ask.state, { kind: 'setup-field', field: 'clear' }).state, ask.state)
  const launched = reduce(ask.state, { name: 'y' })
  const [launch] = runs(launched.effects)
  assert.equal(launch?.call, 'team-login')
  assert.deepEqual(launch?.args, [])
  assert.equal(launch?.stdin, undefined)
  assert.equal(launched.state.setup?.loginBusy, true)
  assert.deepEqual(reduce(launched.state, { name: 'return' }).effects, [])
  assert.deepEqual(reduce({ ...launched.state, setupField: 'login' }, { name: 'space' }).effects, [])
  const done = afterRun(launch!, ok('private output'), launched.state, 0).state
  assert.equal(done.setup?.token, 'ylr')
  assert.equal(done.setup?.loginBusy, false)
  assert.match(done.setup?.loginMessage ?? '', /^Sign-in terminal opened/)
  assert.doesNotMatch(JSON.stringify(done), /private output/)
  const reopened = press(launched.state, 'escape', 's')
  assert.deepEqual(afterRun(launch!, ok(''), reopened, 0).state, reopened)
})

test('refresh is read-only, normalizes outcomes, suppresses duplicate refresh and ignores stale status', () => {
  const s = { ...openSetup(CFG_SET), setupField: 'loginStatus' as const }
  for (const [result, expected] of [
    [ok('Logged in as synthetic-test-identity'), 'Signed in to Dev Tunnels.'],
    [{ ...ok(''), code: 1, err: 'Not logged in' }, 'Not signed in to Dev Tunnels.'],
    [ok('unknown'), 'Could not determine Dev Tunnels sign-in status.'],
    [{ ...ok(''), code: -1, err: 'private error' }, 'Could not check'],
  ] as const) {
    const st = reduce(s, { name: 'return' })
    const [effect] = runs(st.effects)
    assert.equal(effect?.call, 'team-login-status')
    assert.deepEqual(reduce(st.state, { name: 'return' }).effects, [])
    const done = afterRun(effect!, result, st.state, 0).state
    assert.ok(done.setup?.loginMessage?.startsWith(expected))
    assert.equal(done.setup?.port, s.setup?.port)
    assert.doesNotMatch(JSON.stringify(done), /synthetic-test-identity|private error/)
    const reopened = press(st.state, 'escape', 's')
    assert.deepEqual(afterRun(effect!, result, reopened, 0).state, reopened)
  }
})

for (const cols of [60, 80, 100, 120]) test(`login frames ${cols}`, t => {
  const base = { ...openSetup(CFG_SET), cols, rows: 24, setupField: 'login' as const }
  const ask = reduce(base, { name: 'return' }).state
  const launch = reduce(ask, { name: 'y' })
  const opened = afterRun(runs(launch.effects)[0]!, ok(''), launch.state, 0).state
  const refresh = reduce(opened, { name: 'return' })
  const signed = afterRun(runs(refresh.effects)[0]!, ok('Logged in as synthetic-test-identity'), refresh.state, 0).state
  const out = afterRun(runs(refresh.effects)[0]!, ok('Not logged in'), refresh.state, 0).state
  const missing = afterRun(runs(launch.effects)[0]!, { ...ok(''), code: 127, err: 'Dev Tunnels was not found on absolute PATH entries. Install devtunnel, then retry.' }, launch.state, 0).state
  for (const [name, state] of Object.entries({ base, ask, cancelled: press(ask, 'escape'), pending: launch.state, opened, refresh: refresh.state, signed, out, missing })) {
    const lines = frame(state, { color: false, ascii: true, plain: true })
    assert.ok(lines.length <= 24)
    for (const line of lines) assert.ok(cells(line) <= cols, line)
    const f = lines.join('\n')
    assert.doesNotMatch(f, /[^\x00-\x7f]/)
    assert.match(f, /\[ Sign in to Dev Tunnels \]/)
    assert.match(f, /\[ Refresh status \]/)
    if (name === 'ask') { assert.match(f, /y sign in/); assert.match(f, /n cancel/) }
    if (process.env.LOGIN_FRAMES === '1') t.diagnostic(name + '\n' + f)
  }
})

test('setup: the token is masked as typed and never in any frame; tab walks the fields; space toggles posts', () => {
  let s = openSetup(CFG_NONE)
  assert.equal(s.setupField, 'token')
  s = type(s, TOKEN)
  const f = text(s)
  assert.ok(!f.includes(TOKEN), 'the token is drawn')
  assert.ok(!f.includes(TOKEN.slice(0, 6)))
  assert.match(f, new RegExp(`Token +${'•'.repeat(10)}`))
  s = press(s, 'tab')
  assert.equal(s.setupField, 'url')
  s = type(s, 'https://prod.example/w?sig=abc')
  s = press(s, 'tab')
  assert.equal(s.setupField, 'port')
  assert.match(text(s), /Port +3978/)
  s = press(s, 'backspace', 'backspace', 'backspace', 'backspace')
  s = type(s, '4100')
  s = press(s, 'tab')
  assert.equal(s.setupField, 'posts')
  assert.match(text(s), /Status posts +\[ \] off/)
  s = press(s, { name: 'space', sequence: ' ' })
  assert.match(text(s), /Status posts +\[x\] on/)
  for (const x of [s, { ...s, cols: 40 }, { ...s, cols: 200 }]) assert.ok(!text(x).includes(TOKEN.slice(0, 6)))
  // ascii mode too
  assert.ok(!frame(s, { color: false, ascii: true, plain: true }).join('\n').includes(TOKEN.slice(0, 6)))
})

test('setup: Enter checks first - https, base64, port 1024-65535 - and saves over stdin, never argv', () => {
  let s = openSetup(CFG_NONE)
  // nothing typed, nothing saved: the token is required
  let st = reduce(s, { name: 'return' })
  assert.deepEqual(runs(st.effects), [])
  assert.match(text(st.state), /token: required/)
  s = type(s, 'not base64!')
  assert.match(text(reduce(s, { name: 'return' }).state), /token: not base64/)
  s = type(press(s, ...Array(11).fill('backspace')), TOKEN)
  s = type(press(s, 'tab'), 'http://prod.example/w')
  assert.match(text(reduce(s, { name: 'return' }).state), /workflow URL: must be an https URL/)
  s = type(press(s, ...Array(21).fill('backspace')), 'https://prod.example/w?sig=SECRETSIG')
  s = type(press(s, 'tab', 'backspace', 'backspace', 'backspace', 'backspace'), '80')
  assert.match(text(reduce(s, { name: 'return' }).state), /port: a number from 1024 to 65535/)
  s = type(press(s, 'backspace', 'backspace'), '4100')
  st = reduce(s, { name: 'return' })
  const [save] = runs(st.effects)
  assert.equal(save!.call, 'team-config-save')
  assert.deepEqual(save!.args, [])
  assert.deepEqual(JSON.parse(save!.stdin!), { token: TOKEN, workflowUrl: 'https://prod.example/w?sig=SECRETSIG', port: 4100, statusPosts: false })
  const done = settle(save!.then(ok('saved: /h/.skillator/teams.json (this user only)\n', ['node', 'team.mjs', 'config', 'save']))(st.state))
  assert.equal(done.state.setup, null)
  assert.match(done.state.toast ?? '', /✓ Teams settings saved/)
  assert.ok(!(done.state.toast ?? '').includes(TOKEN))
  assert.deepEqual(runs(done.effects).map(e => e.call), ['team-config-show'])
  // refused by teams-uhura: its words in the form, the form stays
  const no = settle(save!.then({ code: 1, out: '', err: 'team: refused: inside the repo', argv: ['node'] })(st.state)).state
  assert.ok(no.setup)
  assert.match(text(no), /refused: inside the repo/)
})

test('setup on re-open: the saved token only as set, the URL only as its host; empty fields keep them', () => {
  const s = openSetup(CFG_SET)
  const t = text(s)
  assert.match(t, /Token +\(set - type to replace\)/)
  assert.match(t, /Workflow URL +\(set: prod\.example - type to replace\)/)
  assert.match(t, /Port +4000/)
  assert.match(t, /Status posts +\[x\] on/)
  const [save] = runs(reduce(s, { name: 'return' }).effects)
  assert.deepEqual(JSON.parse(save!.stdin!), { token: '', workflowUrl: '', port: 4000, statusPosts: true })
})

test('setup: Clear asks y/n, then runs config clear; Esc cancels the form', () => {
  let s = openSetup(CFG_SET)
  s = press(s, 'tab', 'tab', 'tab', 'tab')
  assert.equal(s.setupField, 'clear')
  s = press(s, 'return')
  assert.match(text(s), /clear the saved Teams settings\? \(y\/n\)/)
  assert.equal(press(s, 'n').setup?.confirmClear, false)
  const st = reduce(s, { name: 'y' })
  assert.deepEqual(runs(st.effects).map(e => e.call), ['team-config-clear'])
  assert.equal(press(openSetup(CFG_SET), 'escape').setup, null)
})

test('an inbox over 4 MiB: the engine reads its tail through teams-uhura, never a blank tab', async () => {
  const calls: string[] = []
  const BOX = '/r/.git/skillator/team-inbox.jsonl'
  const host: Host = {
    win: false, skillsDir: '/s', repoRoot: '/r', inboxDir: '/r/.git/skillator',
    async run(call, args) {
      calls.push([call, ...args].join(' '))
      if (call === 'team-inbox-tail') return { code: 0, out: INBOX, err: '', argv: ['node', 'team.mjs', 'inbox', 'tail'] }
      return { code: 127, out: '', err: 'not here', argv: [] }
    },
    async stat(p) { return p === BOX ? { mtimeMs: 1, size: 5 * 1024 * 1024 } : null },
    async read(p) { throw new Error('read whole: ' + p) },
    gitEmail: async () => null,
  }
  const engine = makeEngine({ host, email: null, once: false, state: initial(80, 24, 0), onChange: () => {}, onQuit: () => {} })
  await engine.readAll()
  assert.deepEqual(engine.state.messages.map(m => m.id), ['1', '2', '3'])
  assert.ok(calls.includes('team-inbox-tail'))
})

test('validation rules and the unmask of a masked input', () => {
  const none = null
  assert.equal(setupError({ token: TOKEN, url: '', port: '3978', posts: false }, none), null)
  assert.match(setupError({ token: TOKEN, url: 'ftp://x', port: '3978', posts: false }, none)!, /https/)
  assert.match(setupError({ token: TOKEN, url: '', port: '1023', posts: false }, none)!, /1024/)
  assert.match(setupError({ token: TOKEN, url: '', port: '65536', posts: false }, none)!, /1024/)
  assert.match(setupError({ token: 'abc', url: '', port: '3978', posts: false }, none)!, /base64/)
  assert.equal(setupError(freshSetup({ path: '', token: true, workflowUrl: null, port: 3978, statusPosts: false, tokenOptional: false }), { path: '', token: true, workflowUrl: null, port: 3978, statusPosts: false, tokenOptional: false }), null)
  assert.equal(unmask('abc', '•••d'), 'abcd')
  assert.equal(unmask('abc', '••'), 'ab')
  assert.equal(unmask('', 'xyz'), 'xyz')
  assert.equal(unmask('abc', '•X••'), 'aXbc')
})


test('A175: unavailable host inbox never probes a guessed .git directory', async () => {
  const paths: string[] = []
  const host: Host = {
    repoRoot: '/nongit', inboxDir: null, win: false, skillsDir: null,
    async run() { return { code: 127, out: '', err: '', argv: [] } },
    async stat(p) { paths.push(p); return null },
    async read(p) { throw new Error('unexpected read: ' + p) },
    async gitEmail() { return null },
  }
  const engine = makeEngine({ host, state: initial(80, 24, 0), email: null, once: true, onChange() {}, onQuit() {} })
  await engine.readAll()
  assert.equal(paths.some(p => p.includes('/.git/')), false)
  assert.deepEqual(engine.state.messages, [])
})

test('F98a: setup check and first-time setup walk ask y/n, run through calls, and refresh status', () => {
  const base = openSetup(CFG_SET)
  // Setup check via pointer click
  const askCheck = point(base, { kind: 'setup-field', field: 'setupCheck' })
  assert.equal(askCheck.state.setup?.confirmCheck, true)
  assert.match(text(askCheck.state), /setup --check/)
  assert.equal(reduce(askCheck.state, { name: 'n' }).state.setup?.confirmCheck, false)
  const runCheck = reduce(askCheck.state, { name: 'y' })
  assert.equal(runs(runCheck.effects)[0]?.call, 'team-setup-check')
  const checked = afterRun(runs(runCheck.effects)[0]!, ok('node ok\ndevtunnel ok\n', ['bash', 'setup.sh', '--check']), runCheck.state, 0).state
  assert.match(text(checked), /node ok · devtunnel ok/)
  assert.match(text(checked), /Walk: bash setup\.sh/)

  // First-time setup walk via pointer click
  const askWalk = point(base, { kind: 'setup-field', field: 'setupWalk' })
  assert.equal(askWalk.state.setup?.confirmWalk, true)
  assert.match(text(askWalk.state), /first-time setup now\?/)
  const runWalk = reduce(askWalk.state, { name: 'y' })
  assert.equal(runs(runWalk.effects)[0]?.call, 'team-setup-walk')
  const walked = afterRun(runs(runWalk.effects)[0]!, ok('setup complete\n', ['bash', 'setup.sh']), runWalk.state, 0)
  assert.match(text(walked.state), /setup complete/)
  assert.deepEqual(runs(walked.effects).map(e => e.call), ['team-config-show', 'team-login-status'])
})

test('A235 7: only the saved: <path> line is a save; an exit 0 without it, or a refusal, toasts and keeps the form', () => {
  let s = openSetup(CFG_NONE)
  s = type(s, TOKEN)
  s = type(press(s, 'tab'), 'https://prod.example/w')
  const st = reduce(s, { name: 'return' })
  const [save] = runs(st.effects)
  const quiet = settle(save!.then(ok('', ['node', 'team.mjs', 'config', 'save']))(st.state))
  assert.ok(quiet.state.setup)
  assert.deepEqual(runs(quiet.effects), [])
  assert.match(quiet.state.toast ?? '', /^✗ Teams settings not saved: teams-uhura did not say it saved/)
  const no = settle(save!.then({ code: 1, out: '', err: 'team: refused: inside the repo', argv: ['node'] })(st.state)).state
  assert.ok(no.setup)
  assert.match(no.toast ?? '', /^✗ Teams settings not saved: refused: inside the repo/)
})

test('A235 8: config clear counts only with its cleared: / nothing saved line', () => {
  let s = press(openSetup(CFG_SET), 'tab', 'tab', 'tab', 'tab', 'return')
  const [clear] = runs(reduce(s, { name: 'y' }).effects)
  const quiet = settle(clear!.then(ok('', ['node', 'team.mjs', 'config', 'clear']))(s)).state
  assert.ok(quiet.setup)
  assert.match(quiet.setup!.result ?? '', /teams-uhura did not say it cleared/)
  const none = settle(clear!.then(ok('nothing saved at /h/.skillator/teams.json\n'))(s)).state
  assert.equal(none.setup, null)
  assert.match(none.toast ?? '', /^✓ Teams settings cleared - nothing saved at \/h\/\.skillator\/teams\.json/)
})

test('sent channel replies are visible without increasing unread, and opening an inbound message marks it read', () => {
  const sent = JSON.stringify({ ...JSON.parse(rec('sent-1', '@skillator', 'channel reply', 13)), sent: true })
  const mixed = INBOX + sent + '\n'
  for (const width of [40, 60, 80, 100, 120]) {
    const board = onInbox({ ...initial(width, 24, 0), tab: 'messages' }, mixed, '1')
    assert.equal(unreadCount(board.messages, board.msgRead), 2)
    const rows = frame(board, P)
    assert.ok(rows.some(row => row.includes('Sent') && row.includes('channel')))
    assert.ok(rows.every(row => cells(row) <= width))
    const step = reduce(press(board, 'down'), { name: 'return' })
    const [effect] = runs(step.effects)
    assert.equal(effect?.call, 'team-mark-read')
    assert.deepEqual(effect?.args, ['3'])
    const opened = afterRun(effect!, ok('read up to 3'), step.state, 0).state
    assert.equal(unreadCount(opened.messages, opened.msgRead), 0)
  }
})

// --- F240: the Graph backfill page of the setup form ---

const LINK = 'https://teams.microsoft.com/l/channel/19%3aa1b2c3d4e5f6%40thread.tacv2/General?groupId=0f9a1c2e-1111-4000-8000-00000000beef&tenantId=72f988bf-86f1-41af-91ab-2d7cd011db47'
const G_NONE = '{"configured":false,"missing":"team id: a GUID (paste the channel link: it carries it)","mode":"delegated","tenant":"organizations","clientId":"14d82eec-204b-4c2f-b7e8-296a70dab67e","teamId":null,"channelId":null,"clientSecret":false,"certPath":null,"signedIn":false}\n'
const G_DELEGATED = '{"configured":true,"missing":null,"mode":"delegated","tenant":"72f988bf-86f1-41af-91ab-2d7cd011db47","clientId":"14d82eec-204b-4c2f-b7e8-296a70dab67e","teamId":"t","channelId":"c","clientSecret":false,"certPath":null,"signedIn":false}\n'
const SECRET = 'zz-Graph-Secret-zz'

const openGraph = (graph: string) => {
  const st = reduce({ ...s0, tab: 'priorities' }, { name: 's' })
  const [show, gshow] = runs(st.effects)
  assert.deepEqual([show?.call, gshow?.call], ['team-config-show', 'team-graph-show'])
  let s = settle(gshow!.then(ok(graph))(settle(show!.then(ok(CFG_SET))(st.state)).state)).state
  assert.match(text(s), /\[ Microsoft Graph sign-in \]/)
  const page = reduce({ ...s, setupField: 'graph' }, { name: 'return' })
  assert.deepEqual(runs(page.effects).map(e => e.call), ['team-graph-show'])
  s = settle(runs(page.effects)[0]!.then(ok(graph))(page.state)).state
  assert.equal(s.setup?.page, 'graph')
  return s
}

test('F240: the Graph page shows what is missing; app mode saves over stdin, the secret masked and never drawn or on argv', () => {
  let s = openGraph(G_NONE)
  assert.match(text(s), /Graph backfill: not set up - team id/)
  assert.equal(s.setupField, 'gMode')
  assert.doesNotMatch(text(s), /Client secret/)                        // delegated: no secret field
  s = press(s, 'space')
  assert.equal(s.setup?.graph.mode, 'app')
  s = type(press(s, 'tab'), LINK)
  s = type(press(s, 'tab', 'tab'), '0f9a1c2e-2222-4000-8000-00000000beef')
  assert.equal(press(s, 'tab').setupField, 'gSecret')
  s = type(press(s, 'tab'), SECRET)
  for (const x of [s, { ...s, cols: 40 }, { ...s, cols: 200 }]) assert.ok(!text(x).includes(SECRET.slice(0, 6)))
  assert.match(text(s), new RegExp(`Client secret +${'•'.repeat(SECRET.length)}`))
  const st = reduce(s, { name: 'return' })
  const [save] = runs(st.effects)
  assert.equal(save!.call, 'team-graph-save')
  assert.deepEqual(save!.args, [])
  assert.deepEqual(JSON.parse(save!.stdin!), { mode: 'app', link: LINK, clientId: '0f9a1c2e-2222-4000-8000-00000000beef', clientSecret: SECRET, clearCert: true })
  const done = settle(save!.then(ok('saved: /h/.skillator/teams.json (graph app, this user only)\n', ['node', 'team.mjs', 'graph', 'save']))(st.state))
  assert.equal(done.state.setup?.page, 'graph')                        // the form stays: sign in next
  assert.equal(done.state.setup?.graph.secret, '')
  assert.match(done.state.toast ?? '', /✓ Graph settings saved/)
  assert.doesNotMatch(done.state.toast ?? '', /replies now/)
  // r3: the save moved replies back to the Workflows webhook (app mode cannot post): said
  const moved = settle(save!.then(ok('saved: /h/.skillator/teams.json (graph app, this user only; replies now go through the Workflows webhook - app mode cannot post)\n', ['node', 'team.mjs', 'graph', 'save']))(st.state))
  assert.match(moved.state.toast ?? '', /✓ Graph settings saved - replies now go through the Workflows webhook - app mode cannot post/)
  assert.deepEqual(runs(done.effects).map(e => e.call), ['team-graph-show'])
  assert.ok(!JSON.stringify(done.state).includes(SECRET))
  const no = settle(save!.then({ code: 1, out: '', err: 'team: client id: a GUID', argv: ['node'] })(st.state)).state
  assert.match(text(no), /client id: a GUID/)
  // app mode switched to with no client id: refused before saving
  const bare = reduce({ ...press(openGraph(G_NONE), 'space'), setupField: 'gSave' }, { name: 'return' })
  assert.deepEqual(runs(bare.effects), [])
  assert.match(text(bare.state), /client id: app mode needs/)
  // esc goes back to the main page, a second esc closes the form
  const back = press(s, 'escape')
  assert.equal(back.setup?.page, undefined)
  assert.equal(press(back, 'escape').setup, null)
})

test('F240: sign in - the URL and code shown and copyable, --wait run again while waiting, then signed in or the error', () => {
  let s = openGraph(G_DELEGATED)
  assert.match(text(s), /configured · delegated · not signed in/)
  s = press(s, 'tab', 'tab', 'tab', 'tab', 'tab', 'tab')
  assert.equal(s.setupField, 'gSignin')
  const st = reduce(s, { name: 'return' })
  const [start] = runs(st.effects)
  assert.equal(start!.call, 'team-graph-signin')
  assert.equal(start!.stdin, undefined)
  assert.deepEqual(runs(reduce(st.state, { name: 'return' }).effects), [])   // one sign-in at a time
  const coded = settle(start!.then(ok('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\nexpires=2026-12-04T10:15:00.000Z\n'))(st.state))
  assert.match(text(coded.state), /Open https:\/\/microsoft\.com\/devicelogin and enter the code/)
  assert.match(text(coded.state), /ABCD-1234/)
  const [wait] = runs(coded.effects)
  assert.equal(wait!.call, 'team-graph-wait')
  const copy = reduce({ ...coded.state, setupField: 'gCopy' }, { name: 'return' })
  assert.deepEqual(copy.effects.map(e => e.kind === 'copy' ? e.text : e.kind), ['ABCD-1234'])
  const device = reduce({ ...coded.state, setupField: 'gDevice' }, { name: 'return' })
  assert.deepEqual(runs(device.effects).map(e => [e.call, e.args]), [['team-graph-open-setup', ['device']]])
  assert.match(text({ ...device.state, rows: 12, cols: 52 }), /ABCD-1234/)
  const again = settle(wait!.then(ok('result=waiting\n'))(coded.state))
  assert.deepEqual(runs(again.effects).map(e => e.call), ['team-graph-wait'])
  const signed = settle(wait!.then(ok('result=signedin\n'))(again.state))
  assert.match(text(signed.state), /✓ signed in to Microsoft Graph/)
  assert.equal(signed.state.setup?.signin.busy, false)
  assert.deepEqual(runs(signed.effects).map(e => e.call), ['team-graph-show'])
  const failed = settle(wait!.then({ code: 1, out: 'result=failed\nwhy=sign-in not finished (access_denied)\n', err: '', argv: [] })(coded.state)).state
  assert.match(text(failed), /✗ sign-in not finished \(access_denied\)/)
  // the form closed while it waits: the sign-in is cancelled, a late answer changes nothing
  const closed = reduce(press(coded.state, 'escape'), { name: 'escape' })
  assert.equal(closed.state.setup, null)
  assert.deepEqual(runs(closed.effects).map(e => e.call), ['team-graph-cancel'])
  assert.deepEqual(settle(wait!.then(ok('result=signedin\n'))(closed.state)).state, closed.state)
  // typed but not saved: save first
  const typed = type({ ...s, setupField: 'gTenant' }, 'contoso.com')
  assert.match(text(reduce({ ...typed, setupField: 'gSignin' }, { name: 'return' }).state), /save the Graph settings first/)
})

test('Graph setup saves both Entra browser sign-in IDs and opens the registration and guide pages', () => {
  let s = press(openGraph(G_NONE), 'tab', 'space')
  assert.equal(s.setupField, 'gBrowser')
  assert.match(text(s), /Browser \(tenant app\)/)
  assert.match(text(s), /Open Entra App registrations/)
  assert.match(text(s), /Open browser setup guide/)
  const tab = (state: State, field: typeof state.setupField) => ({ ...state, setupField: field })
  for (const [field, page] of [['gEntra', 'entra'], ['gGuide', 'guide']] as const) {
    const [effect] = runs(reduce(tab(s, field), { name: 'return' }).effects)
    assert.deepEqual([effect?.call, effect?.args], ['team-graph-open-setup', [page]])
  }
  assert.match(text(reduce(tab(s, 'gSave'), { name: 'return' }).state), /Directory \(tenant\) ID/)
  const tenant = '72f988bf-86f1-41af-91ab-2d7cd011db47'
  const clientId = 'abc00000-0000-4000-8000-000000000001'
  s = type(tab(s, 'gTenant'), tenant)
  s = type(tab(s, 'gClient'), clientId)
  const [save] = runs(reduce(tab(s, 'gSave'), { name: 'return' }).effects)
  assert.deepEqual(JSON.parse(save!.stdin!), { mode: 'delegated', browserSignin: true, tenant, clientId })
})

test('F240: the board\'s delegated client id is graph.mjs DEFAULT_CLIENT_ID', async () => {
  const { DEFAULT_CLIENT_ID } = await import('../../hooks/lib/graphsetup')
  const p = new URL('../../../../skills/teams-uhura/scripts/graph.mjs', import.meta.url)
  const g = await import(p.href).catch(() => null)
  if (g) assert.equal(DEFAULT_CLIENT_ID, g.DEFAULT_CLIENT_ID)
})

for (const cols of [60, 80, 120]) test(`F240: the Graph page fits ${cols} columns`, () => {
  const s = { ...openGraph(G_DELEGATED), cols }
  const st = reduce({ ...s, setupField: 'gSignin' }, { name: 'return' })
  const coded = settle(runs(st.effects)[0]!.then(ok('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\n'))(st.state)).state
  for (const x of [s, coded, press(s, 'space')]) {
    const lines = frame(x, { color: false, ascii: true, plain: true })
    assert.ok(lines.length <= 24)
    for (const line of lines) assert.ok(cells(line) <= cols, line)
  }
})

// --- F245: Connect Teams ---
const C_TEAM = '0f9a1c2e-1111-4000-8000-00000000beef', C_CHAN = '19:a1b2c3d4e5f6@thread.tacv2'
const TEAMS_OK = `{"result":"ok","teams":[{"id":"${C_TEAM}","name":"Skillator"},{"id":"1f9a1c2e-1111-4000-8000-00000000beef","name":"Other"}],"more":0}\n`
const CHANS_OK = `{"result":"ok","channels":[{"id":"${C_CHAN}","name":"General","kind":"standard"}],"more":0}\n`
const LINK_OK = '{"result":"ok","linked":[{"handle":"@vidul","email":"vidul@x.com"}],"already":0,"kept":0,"noEmail":0,"others":[{"name":"Eve","email":"eve@x.com"}],"more":0}\n'
const bad = (out: string) => ({ code: 1, out, err: '', argv: ['node', 'team.mjs'] })
// prose in the box is word-wrapped: a phrase may run over a line end - matched with the box's line breaks folded
const flat = (s: State) => text(s).replace(/ *│\n *│ */g, ' ')
const one = (effs: Effect[]) => { const r = runs(effs); assert.equal(r.length, 1, r.map(e => e.call).join(',')); return r[0]! }

const openConnect = () => {
  const st = reduce({ ...s0, tab: 'priorities' }, { name: 's' })
  const [show, gshow] = runs(st.effects)
  const s = settle(gshow!.then(ok(G_NONE))(settle(show!.then(ok(CFG_NONE))(st.state)).state)).state
  assert.match(text(s), /\[ Connect Teams \]/)
  return reduce({ ...s, setupField: 'connect' }, { name: 'return' })
}

for (const connect of [false, true]) test(`Graph PKCE: ${connect ? 'Connect' : 'manual'} opens the browser wait, supports cancel, and handles success`, () => {
  const initial = connect ? openConnect() : reduce({ ...openGraph(G_DELEGATED), setupField: 'gSignin' }, { name: 'return' })
  const start = connect
    ? settle(one(initial.effects).then(bad('{"result":"failed","code":"not-signed-in","why":"not signed in"}\n'))(initial.state))
    : initial
  const browser = settle(one(start.effects).then(ok('result=browser\n'))(start.state))
  assert.match(flat(browser.state), /Complete Microsoft sign-in in your browser/)
  assert.deepEqual(browser.effects.map(e => e.kind === 'run' ? e.call : e.kind), ['team-graph-wait'])
  assert.equal(browser.state.setup?.signin.code, null)

  const cancelled = reduce(browser.state, { name: 'escape' })
  assert.equal(one(cancelled.effects).call, 'team-graph-cancel')
  const wait = one(browser.effects)
  assert.deepEqual(settle(wait.then(ok('result=signedin\n'))(cancelled.state)).state, cancelled.state)
  let reopened = press(cancelled.state, 'return')
  if (!connect) reopened = press({ ...reopened, setupField: 'gSignin' }, 'return')
  assert.deepEqual(settle(wait.then(ok('result=signedin\n'))(reopened)).state, reopened)
  const signed = settle(wait.then(ok('result=signedin\n'))(browser.state))
  assert.deepEqual(runs(signed.effects).map(e => e.call), connect ? ['team-graph-show', 'team-graph-teams'] : ['team-graph-show'])
  assert.equal(signed.state.setup?.signin.busy, false)
})

test('F245: Connect - probe, sign in with the browser opened and the code copied, pick, modes, save over stdin, link, pull', () => {
  const st = openConnect()
  assert.equal(st.state.setup?.page, 'connect')
  const probe = one(st.effects)
  assert.equal(probe.call, 'team-graph-teams')
  const need = settle(probe.then(bad('{"result":"failed","code":"not-signed-in","why":"not signed in"}\n'))(st.state))
  const start = one(need.effects)
  assert.equal(start.call, 'team-graph-signin-open')
  const coded = settle(start.then(ok('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\nopened=1\n'))(need.state))
  assert.deepEqual(coded.effects.map(e => e.kind === 'copy' ? 'copy:' + e.text : (e as { call?: string }).call), ['copy:ABCD-1234', 'team-graph-wait'])
  assert.match(text(coded.state), /Step 1 of 5 · Sign in/)
  assert.match(flat(coded.state), /enter the code ABCD-1234/)
  const wait = runs(coded.effects)[0]!
  const signed = settle(wait.then(ok('result=signedin\n'))(coded.state))
  assert.deepEqual(runs(signed.effects).map(e => e.call).sort(), ['team-graph-show', 'team-graph-teams'])
  const teams = settle(runs(signed.effects).find(e => e.call === 'team-graph-teams')!.then(ok(TEAMS_OK))(signed.state))
  assert.match(text(teams.state), /Step 2 of 5 · Team/)
  assert.match(text(teams.state), /› Skillator/)
  const picked = reduce(teams.state, { name: 'return' })
  const ch = one(picked.effects)
  assert.deepEqual([ch.call, ch.args], ['team-graph-channels', [C_TEAM]])
  const chans = settle(ch.then(ok(CHANS_OK))(picked.state))
  const modes = reduce(chans.state, { name: 'return' }).state
  assert.match(text(modes), /Messages in {3}Graph, when the board is open/)
  assert.match(text(modes), /Replies out {3}Graph, as you/)
  assert.match(text(modes), /Every minute {2}\[ \] off/)                                 // Q-1: a toggle, off by default
  const minute = press(modes, 'down', 'space')
  assert.match(text(minute), /Every minute {2}\[x\] on/)
  assert.match(text(minute), /once a day/)
  assert.doesNotMatch(text(press(modes, 'space')), /Every minute/)                       // Messages in -> the webhook: no toggle
  const go = reduce(press(modes, 'down', 'down', 'down'), { name: 'return' })
  const save = one(go.effects)
  assert.equal(save.call, 'team-graph-save')
  assert.deepEqual(save.args, [])
  assert.deepEqual(JSON.parse(save.stdin!), { mode: 'delegated', teamId: C_TEAM, channelId: C_CHAN, inbound: 'view', outbound: 'graph' })
  const saved = settle(save.then(ok('saved: /h/.skillator/teams.json (graph delegated, this user only)\n'))(go.state))
  const link = one(saved.effects)
  assert.equal(link.call, 'team-graph-link')
  const linked = settle(link.then(ok(LINK_OK))(saved.state))
  const pull = one(linked.effects)
  assert.equal(pull.call, 'team-pull')
  const done = settle(pull.then(ok('result=pulled\npulled=3\ndropped=0\npartial=0\n'))(linked.state))
  assert.match(text(done.state), /✓ Skillator \/ General · linked @vidul · pulled 3/)
  assert.match(done.state.toast ?? '', /pulled 3/)
  assert.deepEqual(runs(done.effects).map(e => e.call).sort(), ['team-config-show', 'team-graph-show'])
  // one press adds Eve, then links again
  const onAdd = { ...done.state, setupField: 'connect' as const, setup: { ...done.state.setup!, connect: { ...done.state.setup!.connect!, index: 0 } } }
  const add = reduce(onAdd, { name: 'return' })
  const meta = one(add.effects)
  assert.deepEqual([meta.call, meta.args], ['meta-team-add', ['@eve', 'Eve', 'eve@x.com']])
  assert.equal(one(settle(meta.then(ok('added\n'))(add.state)).effects).call, 'team-graph-link')
  // esc during the sign-in cancels it; a late answer changes nothing
  const closed = reduce(coded.state, { name: 'escape' })
  assert.deepEqual(runs(closed.effects).map(e => e.call), ['team-graph-cancel'])
  assert.equal(closed.state.setup?.page, undefined)
  assert.deepEqual(settle(wait.then(ok('result=signedin\n'))(closed.state)).state, closed.state)
})

test('F245: a refused list after a good sign-in offers the channel link; refused members and pull are notes with Grant as admin', () => {
  const st = openConnect()
  const need = settle(one(st.effects).then(bad('{"result":"failed","code":"consent","why":"Team.ReadBasic.All is not approved for your account"}\n'))(st.state))
  const coded = settle(one(need.effects).then(ok('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\nopened=0\n'))(need.state))
  assert.match(text(coded.state), /Open https:\/\/microsoft\.com\/devicelogin/)             // not opened: said so
  const signed = settle(runs(coded.effects)[0]!.then(ok('result=signedin\n'))(coded.state))
  const refused = settle(runs(signed.effects).find(e => e.call === 'team-graph-teams')!.then(bad('{"result":"failed","code":"forbidden","why":"Graph said 403"}\n'))(signed.state))
  assert.match(text(refused.state), /Your teams could not be listed \(Graph said 403\)/)
  const toLink = reduce(refused.state, { name: 'return' })                               // the only row: Paste the channel link
  assert.equal(toLink.state.setup?.page, 'graph')
  assert.equal(toLink.state.setupField, 'gLink')
  // blocked client at the start: named, no fallback row
  const blocked = settle(one(need.effects).then(bad('result=failed\ncode=blocked-client\nwhy=device sign-in: your organisation does not allow this sign-in app - register your own public client app and put its id in Client id (setup.md section 7)\n'))(need.state))
  assert.match(flat(blocked.state), /does not allow this sign-in app/)
})

test('F245: c with Graph inbound starts nothing; with nothing set up it opens Connect; the automatic pull effect', () => {
  const g = (inbound: string) => ({ configured: true, missing: null, mode: 'delegated' as const, tenant: 'organizations', clientId: 'c', teamId: 't', channelId: 'c', clientSecret: false, certPath: null, signedIn: true, inbound, outbound: 'graph' }) as State['graphCfg']
  const view = { ...s0, tab: 'messages' as const, graphCfg: g('view') }
  const c = reduce({ ...view, tab: 'priorities' }, { name: 'c' })
  assert.deepEqual(c.effects, [])
  assert.match(c.state.toast ?? '', /connected through Graph/)
  const bare = reduce({ ...s0, tab: 'priorities' as const, teamsCfg: parseCfgView(CFG_NONE), graphCfg: parseGraphView(G_NONE) }, { name: 'c' })
  assert.equal(bare.state.setup?.page, 'connect')
  assert.equal(autoPullEffect(view, true), null)                                         // view: not on the timer
  assert.equal((autoPullEffect(view, false) as { call?: string }).call, 'team-pull-auto')
  assert.equal((autoPullEffect({ ...view, graphCfg: g('poll') }, true) as { call?: string }).call, 'team-pull-auto')
  assert.equal(autoPullEffect({ ...view, graphCfg: g('webhook') }, false), null)
  const e = autoPullEffect(view, false) as Extract<Effect, { kind: 'run' }>
  assert.match(settle(e.then(ok('result=pulled\npulled=2\n'))(view)).state.toast ?? '', /✓ Teams: pulled 2/)
  assert.equal(settle(e.then(ok('result=pulled\npulled=0\n'))(view)).state.toast, view.toast)
})

test('F245: c before the setup views are read waits - no Connect, no browser; once both are read and empty it starts Connect', () => {
  const none = { cfg: parseCfgView(CFG_NONE), g: parseGraphView(G_NONE) }
  for (const [teamsCfg, graphCfg] of [[null, null], [none.cfg, null], [null, none.g]] as const) {
    const c = reduce({ ...s0, tab: 'priorities' as const, teamsCfg, graphCfg }, { name: 'c' })
    assert.equal(c.state.setup, null, 'no setup form opened')
    assert.ok(!runs(c.effects).some(e => /signin|team-graph-teams|team-arm$/.test(e.call)), runs(c.effects).map(e => e.call).join(','))
    assert.match(c.state.toast ?? '', /reading setup/)
  }
  const ready = reduce({ ...s0, tab: 'priorities' as const, teamsCfg: none.cfg, graphCfg: none.g }, { name: 'c' })
  assert.equal(ready.state.setup?.page, 'connect')
  assert.ok(runs(ready.effects).some(e => e.call === 'team-graph-teams'))
})

test('F245: policy (MFA-required refresh) offers a sign-in in Connect, as not-signed-in and consent do', () => {
  const st = openConnect()
  const need = settle(one(st.effects).then(bad('{"result":"failed","code":"policy","why":"blocked by your organisation sign-in rules (Conditional Access / MFA) - sign in again, or ask your admin"}\n'))(st.state))
  assert.equal(one(need.effects).call, 'team-graph-signin-open')
})

test('F245: Grant as admin says, on its sign-in step, what to do when the admin is not you', () => {
  const st = openConnect()
  const done = { ...st.state, setup: { ...st.state.setup!, connect: { ...st.state.setup!.connect!, step: 'done' as const, busy: null, askAdmin: true, notes: ['n'], index: 0 } } }
  const grant = reduce(done, { name: 'return' })
  assert.equal(one(grant.effects).call, 'team-graph-signin-admin')
  assert.match(flat(grant.state), /If the admin is not you: graph signout, then Connect again\./)
  const coded = settle(one(grant.effects).then(ok('result=code\nurl=https://microsoft.com/devicelogin\ncode=ABCD-1234\nopened=1\n'))(grant.state)).state
  assert.match(flat(coded), /If the admin is not you: graph signout, then Connect again\./)
  assert.doesNotMatch(flat(st.state), /If the admin is not you/)                          // not on the owner's own sign-in
})

test('F245 r3: an automatic pull holds pullBusy - p meanwhile says still pulling and runs nothing; the answer frees it', () => {
  const g = { configured: true, missing: null, mode: 'delegated' as const, tenant: 'organizations', clientId: 'c', teamId: 't', channelId: 'c', clientSecret: false, certPath: null, signedIn: true, inbound: 'view', outbound: 'graph' } as State['graphCfg']
  const enter = reduce({ ...s0, tab: 'tickets' as const, graphCfg: g }, { name: '4' })
  assert.equal(enter.state.pullBusy, true)
  const auto = runs(enter.effects).find(e => e.call === 'team-pull-auto')!
  assert.ok(auto)
  const p = reduce(enter.state, { name: 'p' })
  assert.deepEqual(runs(p.effects).map(e => e.call), [])
  assert.match(p.state.toast ?? '', /still pulling/)
  const done = settle(auto.then(ok('result=pulled\npulled=0\n'))(p.state)).state
  assert.equal(done.pullBusy, false)
  assert.equal(runs(reduce(done, { name: 'p' }).effects)[0]?.call, 'team-pull')
  // the engine's start and minute timer take the same step
  const st = autoPull({ ...s0, graphCfg: { ...g!, inbound: 'poll' } }, true)!
  assert.equal(st.state.pullBusy, true); assert.equal((st.effects[0] as { call?: string }).call, 'team-pull-auto')
  assert.equal(autoPull(st.state, true), null)                                            // one at a time
})

test('F245 r4: Connect with the backfill in app mode asks first - Cancel changes nothing; Switch saves delegated (said), then signs in', () => {
  const st = openConnect()
  const asked = settle(one(st.effects).then(bad('{"result":"failed","code":"mode","why":"mode: delegated (app mode has no sign-in)"}\n'))(st.state))
  assert.deepEqual(runs(asked.effects), [])                                                   // nothing saved on the refusal
  const page = text(asked.state)
  assert.match(page, /Graph backfill is in app mode\./)
  assert.equal(connectRows(asked.state.setup!.connect!).find(r => r.key === 'connect:app-note')?.text, 'Graph backfill is in app mode. Connect switches it to your own sign-in: this removes the saved app secret / certificate path and replaces the client id in teams.json.')
  assert.match(page, /\[ Switch and sign in \]/); assert.match(page, /\[ Cancel \]/)
  assert.deepEqual(connectFields(asked.state.setup!.connect!), ['connect:switch', 'connect:keep'])
  // Cancel: Connect ends, graph save never runs
  const kept = reduce(reduce(asked.state, { name: 'down' }).state, { name: 'return' })
  assert.deepEqual(runs(kept.effects), [])
  assert.equal(kept.state.setup?.connect?.step, 'failed')
  assert.match(kept.state.setup?.connect?.error ?? '', /nothing changed.*app mode/)
  // Switch: saves delegated over stdin, then the sign-in
  const sw = reduce(asked.state, { name: 'return' })
  const save = one(sw.effects)
  assert.equal(save.call, 'team-graph-save')
  assert.deepEqual(JSON.parse(save.stdin!), { mode: 'delegated', clientId: '14d82eec-204b-4c2f-b7e8-296a70dab67e' })
  const saved = settle(save.then(ok('saved: /h/.skillator/teams.json (graph delegated, this user only)\n'))(sw.state))
  assert.match(saved.state.toast ?? '', /removed from teams\.json.*client id/)
  assert.equal(one(saved.effects).call, 'team-graph-signin-open')
  const notSaved = settle(save.then(bad('team: tenant: a tenant id or domain'))(sw.state)).state
  assert.equal(notSaved.setup?.connect?.step, 'failed')
  assert.match(notSaved.setup?.connect?.error ?? '', /nothing removed from teams\.json.*client id/)
  // a 'mode' refusal for another reason (a bad tenant) is not an app-mode switch
  const other = settle(one(st.effects).then(bad('{"result":"failed","code":"mode","why":"tenant: a tenant id or domain"}\n'))(st.state))
  assert.equal(other.state.setup?.connect?.step, 'failed')
})

// --- F245 Q-3 / Q-1: mentions in their own colour, the mentions-only filter, the list follows the selection, e toggles every minute ---
const mrec = (id: string, min: number, mention: boolean) =>
  JSON.stringify({ ts: `2026-10-23T09:${String(min).padStart(2, '0')}:00.000Z`, from: '@asha', email: 'asha@x.com', ...(mention ? { mention: true } : {}), text: 'message ' + id, id })
const MANY = Array.from({ length: 60 }, (_, i) => mrec('n' + i, i % 60, i % 10 === 0)).join('\n') + '\n'   // n0, n10 … n50 are mentions
const sm = { ...onInbox(initial(80, 24, 0), MANY, 'n57'), tab: 'messages' as const }

test('F245 Q-3: a mention row carries an @ in the warning colour - a glyph, not colour alone - and an unread one stays bold', () => {
  const msgs = parseInbox(MANY)
  assert.equal(msgs.find(m => m.id === 'n50')?.mention, true)
  assert.equal('mention' in msgs.find(m => m.id === 'n51')!, false)
  assert.equal(parseInbox(mrec('q', 1, false).replace('"text"', '"mention":"yes","text"'))[0]?.mention, undefined)   // strictly true
  const lines = messageLines({ msgs, readId: 'n57', selected: 'n59', expanded: null, cols: 80 })
  const row = (id: string) => lines.find(l => l.key === 'row:' + id)!
  assert.deepEqual(row('n50').segs[1], { text: '@', color: 'warning', bold: true })
  assert.ok(row('n50').segs.some(x => x.text.startsWith('@asha') && x.color === 'warning'))
  assert.ok(!row('n51').segs.some(x => x.color === 'warning'))
  assert.equal(row('n58').segs[1]!.text, '●')                                           // unread, not a mention: the dot as before
})

test('F245 Q-3: mentions only - the list, the head, the selection and the read marker all follow the filter', () => {
  const msgs = parseInbox(MANY)
  assert.deepEqual(shownMsgs(msgs, true).map(m => m.id), ['n0', 'n10', 'n20', 'n30', 'n40', 'n50'])
  const lines = messageLines({ msgs, readId: 'n45', selected: null, expanded: null, cols: 80, mentionsOnly: true })
  assert.deepEqual(lines.filter(l => l.key.startsWith('row:')).map(l => l.key), ['row:n50', 'row:n40', 'row:n30', 'row:n20', 'row:n10', 'row:n0'])
  assert.ok(lines[0]!.segs.some(x => /mentions only \(6\)/.test(x.text) && x.color === 'warning'))
  assert.deepEqual(lines.map(l => l.key).slice(0, 4), ['head', 'row:n50', 'mark', 'row:n40'])   // n50 is after the marker: unread
  const none = messageLines({ msgs: msgs.filter(m => !m.mention), readId: null, selected: null, expanded: null, cols: 80, mentionsOnly: true })
  assert.match(none[0]!.segs.map(x => x.text).join(''), /no mentions - f shows every message/)
  // the board: f toggles, the selection lands inside the filtered list, arrows walk it, enter opens (and marks read) as before
  const f = reduce(sm, { name: 'f' })
  assert.equal(f.state.msgMentions, true)
  assert.equal(f.state.msgSelected, 'n50')
  assert.match(text(f.state), /mentions only \(6\)/)
  assert.doesNotMatch(text(f.state), /message n59/)
  const down = press(f.state, 'down', 'down')
  assert.equal(down.msgSelected, 'n30')
  const open = reduce(down, { name: 'return' })
  assert.equal(open.state.msgExpanded, 'n30')
  assert.equal(reduce(f.state, { name: 'f' }).state.msgMentions, false)
})

test('F245 Q-3: the list scrolls - the window follows the selection through 60 messages, top to bottom and back', () => {
  let s = sm
  assert.match(text(s), /message n59/); assert.doesNotMatch(text(s), /message n20\b/)
  for (let i = 0; i < 39; i++) s = reduce(s, { name: 'down' }).state
  assert.equal(s.msgSelected, 'n20')
  assert.match(text(s), /› .*message n20\b/)                                              // the selected row is on screen
  assert.doesNotMatch(text(s), /message n59/)
  for (let i = 0; i < 80; i++) s = reduce(s, { name: 'down' }).state
  assert.equal(s.msgSelected, 'n0'); assert.match(text(s), /message n0\b/)
  for (let i = 0; i < 80; i++) s = reduce(s, { name: 'k' }).state
  assert.equal(s.msgSelected, 'n59'); assert.match(text(s), /message n59/)
  // the pure window the pane uses: the head stays, the selection is inside, the rest is counted
  const lines = messageLines({ msgs: parseInbox(MANY), readId: null, selected: 'n20', expanded: null, cols: 80 })
  const w = windowLines(lines, 'row:n20', 10)
  assert.equal(w.lines[0]!.key, 'head'); assert.equal(w.lines.length, 11)
  assert.ok(w.lines.some(l => l.key === 'row:n20'))
  assert.equal(w.above + w.below + 10, lines.length - 1)
  assert.deepEqual(windowLines(lines.slice(0, 5), 'row:n59', 10), { lines: lines.slice(0, 5), above: 0, below: 0 })
})

test('F245 Q-1: e turns every minute on and off through graph save (stdin), says the terms, and needs Graph inbound', () => {
  const g = (inbound: string, configured = true) => ({ configured, missing: null, mode: 'delegated' as const, tenant: 'organizations', clientId: 'c', teamId: 't', channelId: 'c', clientSecret: false, certPath: null, signedIn: true, inbound, outbound: 'graph' }) as State['graphCfg']
  const on = reduce({ ...sm, tab: 'priorities', graphCfg: g('view') }, { name: 't' })
  const save = runs(on.effects)[0]!
  assert.deepEqual([save.call, save.args, save.stdin], ['team-graph-save', [], '{"inbound":"poll"}'])
  const said = settle(save.then(ok('saved: /h/.skillator/teams.json (graph delegated, this user only)\n'))(on.state))
  assert.match(said.state.toast ?? '', /every minute: on .*once a day/)
  assert.deepEqual(runs(said.effects).map(x => x.call), ['team-graph-show'])
  const off = reduce({ ...sm, tab: 'priorities', graphCfg: g('poll') }, { name: 't' })
  assert.equal(runs(off.effects)[0]!.stdin, '{"inbound":"view"}')
  for (const cfg of [g('webhook'), g('view', false), null]) {
    const no = reduce({ ...sm, tab: 'priorities', graphCfg: cfg }, { name: 't' })
    assert.deepEqual(no.effects, []); assert.match(no.state.toast ?? '', /need Graph inbound/)
  }
  assert.match(text({ ...sm, tab: 'priorities', graphCfg: g('poll') }), /every minute: on/)                 // the key row says the state
})

test('F283: Messages command bar stays pinned at top above a 50-message list', () => {
  const fifty = Array.from({ length: 50 }, (_, i) => rec(`m${i}`, '@asha', `msg body ${i}`, i % 60)).join('\n') + '\n'
  const st: State = { ...onInbox(initial(80, 24, 0), fifty, null), tab: 'messages' }
  const rows = frame(st, P)
  const connectY = rows.findIndex(l => l.includes('[c connect]'))
  const pullY = rows.findIndex(l => l.includes('[p pull]'))
  const firstMsgY = rows.findIndex(l => l.includes('msg body'))
  assert.ok(connectY === -1 && pullY >= 0, 'only pull visible')
  assert.ok(firstMsgY > 0, 'message list visible')
  assert.ok(pullY < firstMsgY, `expected commands (${connectY}, ${pullY}) above first message (${firstMsgY})`)
})
