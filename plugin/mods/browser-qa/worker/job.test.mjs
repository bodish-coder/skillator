import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stripInheritedSecrets } from '../runtime/sandbox.mjs'
import { runJob, validateJob } from './job.mjs'

const fixture = {
  pages: { '/': '<h1>Local fixture</h1>', '/frame': '<p>Frame</p>' },
  actions: [{ type: 'goto', path: '/' }, { type: 'text', selector: 'h1' }],
}

test('worker strips inherited secrets before a browser can see them', () => {
  const env = { PATH: '/usr/bin', GITHUB_TOKEN: 'hidden', AWS_SECRET_ACCESS_KEY: 'hidden', LANG: 'C' }
  stripInheritedSecrets(env)
  assert.deepEqual(env, { PATH: '/usr/bin', LANG: 'C' })
})

test('worker refuses external navigation, unsupported actions, and oversized fixtures', () => {
  assert.throws(() => validateJob({ ...fixture, actions: [{ type: 'goto', path: 'https://example.com' }] }), /target a page/)
  assert.throws(() => validateJob({ ...fixture, pages: { '/..': 'outside' } }), /local path/)
  assert.throws(() => validateJob({ ...fixture, actions: [{ type: 'eval' }] }), /Unsupported/)
  assert.throws(() => validateJob({ ...fixture, pages: { '/': 'a'.repeat(256 * 1024 + 1) } }), /too large/)
})

test('worker supplies only its own fixture origin and releases the server and runtime', async () => {
  let origin, closed = false
  const results = await runJob(fixture, options => {
    origin = options.allowedOrigin
    assert.equal(options.maxSessions, 1)
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.deepEqual(Object.keys(options.browserEnv).sort(), ['HOME', 'LANG', 'PATH', 'PLAYWRIGHT_BROWSERS_PATH'])
    return {
      async open() {
        return {
          async goto(url) {
            assert.equal(url, `${origin}/`)
            const page = await fetch(url)
            assert.equal(await page.text(), fixture.pages['/'])
            const other = await fetch(`${origin}/outside`)
            assert.equal(other.status, 404)
          },
          async text() { return 'Local fixture' },
        }
      },
      async close() { closed = true },
    }
  })
  assert.deepEqual(results, [{ text: 'Local fixture' }])
  assert.equal(closed, true)
  await assert.rejects(fetch(origin))
})

test('worker releases its runtime on failed actions', async () => {
  let closed = false
  await assert.rejects(runJob(fixture, () => ({
    async open() { return { async goto() { throw new Error('action failed') } } },
    async close() { closed = true },
  })), /action failed/)
  assert.equal(closed, true)
})
