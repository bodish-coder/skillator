import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readerEnv, parseLevel, readProfile, maxPct, eligible, headroom, rankPeers } from './quota.mjs'

test('parseLevel', () => {
  assert.deepEqual(parseLevel('src=claude-code 5h=40.0 7d=96.5 ctx=- max=96.5'), { src: 'claude-code', five: 40, seven: 96.5, note: null })
  assert.deepEqual(parseLevel('src=none 5h=- 7d=- note=no_cached_quota'), { src: 'none', five: null, seven: null, note: 'no_cached_quota' })
  assert.deepEqual(parseLevel('garbage'), { src: null, five: null, seven: null, note: null })
})

test('unknown is never eligible', async () => {
  const q = await readProfile({ name: 'w', cli: 'claude', dir: '/h/.claude-w' }, { run: async () => ({ out: '', err: 'boom', code: 1 }) })
  assert.equal(q.known, false); assert.equal(eligible(q, 85), false)
})

test('readProfile: src=none or both windows - is unknown; a reading is known', async () => {
  const p = { name: 'w', cli: 'claude', dir: '/h/.claude-w' }
  const at = out => ({ run: async () => ({ out, err: '', code: 0 }) })
  assert.equal((await readProfile(p, at('src=none 5h=- 7d=- ctx=- max=- note=no_cached_quota'))).known, false)
  assert.equal((await readProfile(p, at('src=codex 5h=- 7d=- ctx=- max=-'))).known, false)
  const q = await readProfile(p, at('src=claude-code 5h=10 7d=20 ctx=- max=20\n'))
  assert.deepEqual(q, { src: 'claude-code', five: 10, seven: 20, note: null, known: true })
})

test('readProfile passes the reader env and a 20 s timeout; a throw is unknown', async () => {
  let seen
  await readProfile({ name: 'w', cli: 'codex', dir: '/h/.codex-w' }, { base: { CODEX_THREAD_ID: 't' }, run: async (cmd, args, env, ms) => { seen = { env, ms }; return { out: 'src=codex 5h=1 7d=2', err: '', code: 0 } } })
  assert.equal(seen.ms, 20000); assert.equal(seen.env.CODEX_HOME, '/h/.codex-w'); assert.equal(seen.env.CODEX_THREAD_ID, undefined)
  const q = await readProfile({ name: 'w', cli: 'claude', dir: '/x' }, { run: async () => { throw new Error('timeout') } })
  assert.equal(q.known, false); assert.match(q.note, /timeout/)
})

test('eligible needs both windows <= max; missing 5h with known 7d counts as 0', () => {
  assert.equal(eligible({ known: true, five: 85, seven: 10 }, 85), true)
  assert.equal(eligible({ known: true, five: 86, seven: 10 }, 85), false)
  assert.equal(eligible({ known: true, five: null, seven: 50 }, 85), true)
  assert.equal(eligible({ known: true, five: 10, seven: null }, 85), false)
})

test('headroom = max - worst window', () => {
  assert.equal(headroom({ known: true, five: 10, seven: 30 }, 85), 55)
  assert.equal(headroom({ known: true, five: null, seven: 90 }, 85), -5)
  assert.equal(headroom({ known: false }, 85), null)
})

test('maxPct: 85 default, 1..99 else 85', () => {
  assert.equal(maxPct({}), 85)
  assert.equal(maxPct({ SKILLATOR_SHIFT_MAX_PCT: '70' }), 70)
  for (const v of ['0', '100', 'x', '-5', '']) assert.equal(maxPct({ SKILLATOR_SHIFT_MAX_PCT: v }), 85)
})

test('readerEnv sets the profile and strips session ids', () => {
  const e = readerEnv({ cli: 'claude', dir: '/h/.claude-w' }, { CLAUDE_CODE_SESSION_ID: 'x', CODEX_THREAD_ID: 'y' })
  assert.equal(e.CLAUDE_CONFIG_DIR, '/h/.claude-w'); assert.equal(e.SKILLATOR_CLI, 'claude')
  assert.equal(e.SKILLATOR_PROFILE_DIR, '/h/.claude-w'); assert.equal(e.CODEX_HOME, '/h/.claude-w/.ops-status-none')
  assert.equal(e.CLAUDE_CODE_SESSION_ID, undefined); assert.equal(e.CODEX_THREAD_ID, undefined)
})

test('rankPeers: headroom desc then code asc; unknown profile out', () => {
  const peers = [{ code: 'cc-bbbb', profile_dir: '/a' }, { code: 'cc-aaaa', profile_dir: '/a' }, { code: 'cx-zzzz', profile_dir: '/b' }, { code: 'cc-cccc', profile_dir: null }]
  const q = { '/a': { known: true, five: 10, seven: 20 }, '/b': { known: true, five: 5, seven: 5 } }
  assert.deepEqual(rankPeers(peers, q, 85).map(p => p.code), ['cx-zzzz', 'cc-aaaa', 'cc-bbbb'])
})

test('rankPeers: no headroom or unknown quota drops the peer', () => {
  const peers = [{ code: 'cc-a', profile_dir: '/full' }, { code: 'cc-b', profile_dir: '/unk' }, { code: 'cc-c', profile_dir: '/none' }]
  const q = { '/full': { known: true, five: 10, seven: 90 }, '/unk': { known: false } }
  assert.deepEqual(rankPeers(peers, q, 85), [])
})
