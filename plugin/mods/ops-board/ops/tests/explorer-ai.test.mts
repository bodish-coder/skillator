import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACTION_ARGS, EMPTY, MAX_DIFF_BYTES, modelDelegate, parseModelReview, parseStatus, pendingReview, reviewStagedCommit,
  reviewStagedCommitAsync, reviewSyncChangesAsync, stagedSignature, withIncoming, withReview, withUpstream, withWorktree,
} from '../../hooks/lib/explorer'
import type { Action, ModelAnswer, ModelAsk } from '../../hooks/lib/explorer'

// F151 / F152: the host model as the Explorer's review delegate - the request built over the
// real diff, the answer read, and every way it can fail said as a failure.

type Req = Parameters<ModelAsk>[0]
const asking = (answer: (r: Req) => ModelAnswer) => {
  const asked: Req[] = []
  const ask: ModelAsk = async r => { asked.push(r); return answer(r) }
  return { asked, delegate: modelDelegate(ask, 'claude-test') }
}
const json = (o: object): ModelAnswer => ({ isAnswered: true, text: JSON.stringify(o) })
const wt = withWorktree(EMPTY, parseStatus('M  src/a.ts\0'))
const SHA = '1234567' + 'a'.repeat(33)

test('F151 the commit review asks with the staged diff, files, repo instructions and a JSON schema; its draft becomes the argv', async () => {
  const { asked, delegate } = asking(() => json({ findings: ['debug log left in'], summary: ['adds a log'], draftMessage: 'F151: log start' }))
  const r = await reviewStagedCommitAsync(wt, { diff: '+console.log(1)\n', delegate, repoInstructions: 'Subjects start with the ticket id.' })
  assert.equal(asked.length, 1)
  assert.match(asked[0]!.prompt, /<diff>\n\+console\.log\(1\)\n\n<\/diff>/)
  assert.match(asked[0]!.prompt, /<files>\nsrc\/a\.ts\n<\/files>/)
  assert.match(asked[0]!.prompt, /<instructions>\nSubjects start with the ticket id\.\n<\/instructions>/)
  assert.ok(asked[0]!.schema && asked[0]!.timeoutMs > 0)
  assert.equal(r.status, 'ready')
  assert.equal(r.source, 'claude-test')
  assert.deepEqual(r.findings, ['debug log left in'])
  assert.equal(r.draftMessage, 'F151: log start')
  const plan: Action = { kind: 'commit', args: ACTION_ARGS.commit('feat: x'), warn: [], pick: null, result: null, branch: 'main', head: SHA, message: 'feat: x' }
  const shown = withReview(plan, r)
  assert.deepEqual(shown.args, ['commit', '-m', 'F151: log start'])
  assert.equal(shown.message, 'F151: log start')
  // a confirm already running is never changed by a late review
  assert.equal(withReview({ ...plan, runState: { status: 'running' } }, r).message, 'feat: x')
})

test('F151 a diff past the bound is cut and the model is told; local secret findings ride along', async () => {
  const { asked, delegate } = asking(() => json({ findings: [], summary: [], draftMessage: '' }))
  const big = '+ghp_' + 'a'.repeat(30) + '\n' + 'x'.repeat(MAX_DIFF_BYTES)
  const r = await reviewStagedCommitAsync(wt, { diff: big, delegate })
  assert.ok(asked[0]!.prompt.length < MAX_DIFF_BYTES + 2000)
  assert.match(asked[0]!.prompt, /The diff was cut at/)
  assert.equal(r.truncated, true)
  assert.ok(r.findings.some(f => /secret/.test(f)))
  assert.equal(r.draftMessage, 'feat: update a')                 // no draft from the model: the local one kept
})

test('F151/F152 every failure is an error review, never a completed one: api-error, empty reply, no JSON, a throw', async () => {
  const fails: ModelAnswer[] = [
    { isAnswered: false, reason: 'api-error', status: 529, error: 'overloaded' },
    { isAnswered: false, reason: 'empty-reply' },
    { isAnswered: false, reason: 'aborted' },
    { isAnswered: true, text: 'all good' },
  ]
  for (const f of fails) {
    const { delegate } = asking(() => f)
    const c = await reviewStagedCommitAsync(wt, { diff: '+a\n', delegate })
    assert.equal(c.status, 'error')
    assert.ok(c.error)
    const s = await reviewSyncChangesAsync(withUpstream(EMPTY, 'origin/main', '1\t0'), 'push', { diff: '+a\n', delegate })
    assert.equal(s.status, 'error')
    assert.ok(s.findings.some(x => x.startsWith('AI sync review failed')))
  }
  const { delegate } = asking(() => { throw new Error('host gone') })
  assert.equal((await reviewStagedCommitAsync(wt, { delegate })).error, 'host gone')
})

test('F152 the sync review names its direction, commits and diff; no upstream asks nothing; the refs line always leads', async () => {
  const { asked, delegate } = asking(() => json({ findings: ['drops a table'], summary: ['schema change'], draftMessage: '' }))
  let x = withUpstream(EMPTY, 'origin/main', '0\t1')
  x = withIncoming(x, `${SHA}\x1f1234567\x1f2026-12-03\x1fAsha\x1fa@example.test\0F9: incoming\n`)
  const pull = await reviewSyncChangesAsync(x, 'pull', { diff: '+drop table t;\n', delegate })
  assert.match(asked[0]!.prompt, /\(a pull\)/)
  assert.match(asked[0]!.prompt, /1234567 Asha: F9: incoming/)
  assert.match(asked[0]!.prompt, /\+drop table t;/)
  assert.equal(pull.status, 'ready')
  assert.deepEqual(pull.summary, ['refs: HEAD ↔ origin/main', 'schema change'])
  assert.deepEqual(pull.findings, ['drops a table'])
  const none = await reviewSyncChangesAsync(withUpstream(EMPTY, null, null), 'push', { delegate })
  assert.equal(none.status, 'unavailable')
  assert.equal(asked.length, 1)                                   // no upstream: the model not asked
  const noDelegate = await reviewSyncChangesAsync(x, 'pull', {})
  assert.equal(noDelegate.status, 'fallback')
  assert.ok(noDelegate.findings.some(f => /deterministic fallback/.test(f)))
})

test('F151 parseModelReview reads JSON or the first object in prose; control bytes and newlines are cleaned from what is drawn', () => {
  assert.deepEqual(parseModelReview('Here: {"findings":["a\\u001b[31mb"],"summary":["x\\ny"],"draftMessage":"m"} done'),
    { findings: ['ab'], summary: ['x y'], draftMessage: 'm' })
  assert.throws(() => parseModelReview('no json'), /no JSON review/)
  assert.throws(() => parseModelReview('{"verdict":"ok"}'), /no findings or summary/)
})

test('F151 the pending review is the local one, said as local; the staged signature sees an edit anywhere in the diff', () => {
  const local = reviewStagedCommit(wt, { diff: '+a\n' })
  const p = pendingReview(local, 'the session model')
  assert.equal(p.status, 'fallback')
  assert.equal(p.source, 'local · asking the session model…')
  assert.ok(!p.findings.some(f => /delegate unavailable/.test(f)))
  const head = 'x'.repeat(200)
  assert.notEqual(stagedSignature(wt.worktree, head + 'a' + head), stagedSignature(wt.worktree, head + 'b' + head))
})
