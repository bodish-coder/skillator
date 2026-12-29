import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runJob, validateJob } from './job.mjs'

const fixture = {
  pages: { '/': '<h1>Local fixture</h1>', '/frame': '<p>Frame</p>' },
  actions: [{ type: 'goto', path: '/' }, { type: 'text', selector: 'h1' }],
}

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
            assert.equal(await (await fetch(`${origin}/frame?name=x`)).text(), fixture.pages['/frame'])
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

test('A290: a failed cleanup keeps the results, and the error of an action', async t => {
  const said = t.mock.method(console, 'error', () => {})
  const runtime = goto => () => ({ async open() { return { goto, async text() { return 'kept' } } }, async close() { throw new Error('folder in use') } })
  assert.deepEqual(await runJob(fixture, runtime(async () => {})), [{ text: 'kept' }])
  assert.match(said.mock.calls[0].arguments[0], /Cleanup failed: folder in use/)
  await assert.rejects(runJob(fixture, runtime(async () => { throw new Error('action failed') })), /action failed/)
})

// F255: the image holds only what the Dockerfile copies, so the worker must start from exactly those files.
test('F255: the files that the Dockerfile copies are enough to start the worker', t => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const image = mkdtempSync(join(tmpdir(), 'browser-qa-image-'))
  t.after(() => rmSync(image, { recursive: true, force: true }))
  // .dockerignore hides everything that it does not name, and the build stops at a hidden file.
  const sent = readFileSync(join(root, '.dockerignore'), 'utf8').split(/\r?\n/)
  assert.equal(sent[0], '**')
  let copied = 0
  for (const line of readFileSync(join(root, 'worker/Dockerfile'), 'utf8').split(/\r?\n/)) {
    if (!line.startsWith('COPY ')) continue
    const paths = line.trim().split(/\s+/).slice(1)
    const to = join(image, paths.pop())
    mkdirSync(to, { recursive: true })
    for (const path of paths) { assert.ok(sent.includes(`!${path}`), `.dockerignore hides ${path}`); copyFileSync(join(root, path), join(to, basename(path))); copied++ }
  }
  assert.ok(copied >= 4, `copied ${copied} files`)
  // npm ci puts Playwright here in the image; no browser starts in this test
  const playwright = join(image, 'runtime/node_modules/playwright')
  mkdirSync(playwright, { recursive: true })
  writeFileSync(join(playwright, 'package.json'), '{"name":"playwright","type":"module","exports":"./index.js"}')
  writeFileSync(join(playwright, 'index.js'), 'export const chromium = {}\nconsole.error(`env: ${Object.keys(process.env)};`)\n')
  const secrets = Object.fromEntries(['GOOGLE_APPLICATION_CREDENTIALS', 'PGPASSWORD', 'SSH_PRIVATE_KEY', 'DATABASE_URL', 'GITHUB_TOKEN'].map(name => [name, 'hidden']))
  const result = spawnSync(process.execPath, [join(image, 'worker/index.mjs')], { input: 'not a job', encoding: 'utf8', timeout: 30_000, env: { ...process.env, ...secrets } })
  assert.ifError(result.error)
  assert.doesNotMatch(result.stderr, /ERR_MODULE_NOT_FOUND/)
  const names = /^env: (.*);$/m.exec(result.stderr)?.[1].split(',')   // what is left when Playwright loads
  assert.ok(names?.some(name => name.toUpperCase() === 'PATH'), result.stderr)
  for (const name of Object.keys(secrets)) assert.ok(!names.includes(name), name)
  // Outside its container the worker starts, then refuses; inside one it reads the job and refuses that.
  assert.match(result.stderr, /non-root Linux container|JSON/)
  assert.equal(result.status, 1)
})
