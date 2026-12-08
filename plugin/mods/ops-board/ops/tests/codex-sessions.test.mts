import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { codexEnvironment, createCodexSessions, MAX_CODEX_PROMPT_LENGTH } from '../codex-sessions.ts'
import type { CodexSessionView } from '../codex-sessions.ts'

const fixture = fileURLToPath(new URL('./fixtures/managed-codex.mjs', import.meta.url))
const binary = async () => [process.execPath, fixture]

test('managed Codex inherits only platform and explicit Codex auth variables', () => {
  const env = codexEnvironment({
    Path: 'C:\\bin', USERPROFILE: 'C:\\Users\\tester', CODEX_HOME: 'C:\\codex',
    OPENAI_API_KEY: 'codex-key', CODEX_API_KEY: 'codex-token',
    TEAMS_HMAC_TOKEN: 'teams-secret', TEAMS_WORKFLOW_URL: 'https://example.test/private',
    ANTHROPIC_API_KEY: 'other-secret', UNKNOWN_CREDENTIAL: 'other',
  })
  assert.equal(env.Path, 'C:\\bin')
  assert.equal(env.CODEX_HOME, 'C:\\codex')
  assert.equal(env.OPENAI_API_KEY, 'codex-key')
  assert.equal(env.CODEX_API_KEY, 'codex-token')
  for (const key of ['TEAMS_HMAC_TOKEN', 'TEAMS_WORKFLOW_URL', 'ANTHROPIC_API_KEY', 'UNKNOWN_CREDENTIAL']) {
    assert.equal(env[key], undefined)
  }
})

async function until(check: () => boolean) {
  for (let retry = 0; retry < 100; retry++) {
    if (check()) return
    await delay(10)
  }
  assert.fail('Codex update was not observed')
}

test('opens independent ephemeral sessions, starts an idle turn, steers only the chosen session and collects output', async t => {
  let latest: CodexSessionView[] = []
  const manager = createCodexSessions({ cwd: process.cwd(), binary, onChange: sessions => { latest = sessions } })
  t.after(() => manager.dispose())
  const first = await manager.launch()
  const second = await manager.launch()
  assert.notEqual(first.id, second.id)
  assert.deepEqual(latest.map(s => [s.title, s.status]), [['Codex 1', 'ready'], ['Codex 2', 'ready']])
  await manager.send(second.id, 'message two')
  assert.equal(manager.list()[0]?.output, '')
  assert.equal(manager.list()[1]?.status, 'running')
  assert.equal(manager.list()[1]?.output, 'before ack: message two')
  await manager.send(second.id, 'followup')
  await until(() => latest[1]?.status === 'ready')
  assert.equal(latest[1]?.output, 'before ack: message two\nfollowup')
  assert.equal(latest[1]?.detail, 'Turn completed.')
  await manager.send(first.id, 'complete before ack')
  assert.equal(latest[0]?.status, 'ready')
  assert.match(latest[0]?.output ?? '', /complete before ack/)
  await manager.close(second.id)
  assert.deepEqual(latest.map(s => s.id), [first.id])
  await assert.rejects(manager.send(second.id, 'closed'), /Choose a running Codex session/)
})

test('declines approvals, bounds display, rejects duplicate submissions while sending, and handles process exit', async t => {
  const manager = createCodexSessions({ cwd: process.cwd(), binary })
  t.after(() => manager.dispose())
  const session = await manager.launch()
  await assert.rejects(manager.send(session.id, 'x'.repeat(MAX_CODEX_PROMPT_LENGTH + 1)), /Enter a prompt/)
  const approval = manager.send(session.id, 'approval')
  await assert.rejects(manager.send(session.id, 'later'), /acknowledge/)
  await approval
  await until(() => manager.list()[0]?.status === 'ready')
  assert.match(manager.list()[0]?.output ?? '', /approval: decline/)
  assert.match(manager.list()[0]?.detail ?? '', /requested approval/)
  await manager.send(session.id, '\x1b' + 'x'.repeat(MAX_CODEX_PROMPT_LENGTH - 1))
  assert.equal(manager.list()[0]?.output.length, 4096)
  assert.doesNotMatch(manager.list()[0]?.output ?? '', /\x1b/)
  await manager.send(session.id, 'finish')
  await until(() => manager.list()[0]?.status === 'ready')
  await assert.rejects(manager.send(session.id, 'fail'), /model rejected/)
  await assert.rejects(manager.send(session.id, 'drop connection'), /Codex (closed|exited)/)
  assert.equal(manager.list()[0]?.status, 'failed')
  await manager.dispose()
  assert.deepEqual(manager.list(), [])
  await assert.rejects(manager.launch(), /Ops Board is closed/)
})

test('disposing rejects in-flight acknowledgements, closes stdin and reaps the managed host', async () => {
  const manager = createCodexSessions({ cwd: process.cwd(), binary })
  const session = await manager.launch()
  const pending = assert.rejects(manager.send(session.id, 'wait for close'), /Ops Board closed/)
  await manager.dispose()
  await pending
  assert.deepEqual(manager.list(), [])
})

test('missing, relative and script-only executables never start a process', async t => {
  for (const path of [null, 'codex', [process.execPath, 'relative.js']]) {
    const manager = createCodexSessions({ cwd: process.cwd(), binary: async () => path })
    t.after(() => manager.dispose())
    await assert.rejects(manager.launch(), /executable unavailable/)
    assert.equal(manager.list()[0]?.status, 'failed')
  }
})
