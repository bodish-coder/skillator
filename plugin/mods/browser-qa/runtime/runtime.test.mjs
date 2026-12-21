import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrowserRuntime } from './index.mjs'
import { sandboxArgs, sandboxEnv, stripInheritedSecrets } from './sandbox.mjs'

const page = `<!doctype html>
<title>Local Browser QA fixture</title>
<label>Name <input id="name"></label>
<button id="save">Save</button>
<output id="status"></output>
<script>
const status = document.querySelector('#status')
const saved = () => [localStorage.getItem('name') ?? '-', document.cookie || '-'].join(' / ')
status.textContent = saved()
document.querySelector('#save').onclick = () => {
  localStorage.setItem('name', document.querySelector('#name').value)
  document.cookie = 'saved=yes; Path=/'
  status.textContent = saved()
}
</script>`

async function fixture(t, handler = (_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html' }).end(page)
}) {
  const server = createServer(handler)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  return `http://127.0.0.1:${server.address().port}`
}

test('ariaSnapshot lists refs and clickRef drives the control', async t => {
  const origin = await fixture(t)
  const runtime = createBrowserRuntime()
  t.after(() => runtime.close())
  const session = await runtime.open()
  await session.goto(origin)
  const snap = await session.ariaSnapshot()
  assert.match(snap, /\[ref=e\d+\]/)
  assert.match(snap, /Save/)
  const saveLine = snap.split('\n').find(line => line.includes('Save'))
  const saveRef = saveLine?.match(/\[ref=(e\d+)\]/)?.[1]
  assert.ok(saveRef)
  await session.fill('#name', 'Robin')
  await session.clickRef(saveRef)
  assert.equal(await session.text('#status'), 'Robin / saved=yes')
  await session.close()
})

test('disposable browser sessions isolate cookies and local storage and capture screenshots in memory', async t => {
  const origin = await fixture(t)
  const runtime = createBrowserRuntime()
  t.after(() => runtime.close())
  const first = await runtime.open()
  const second = await runtime.open()
  const url = new URL('/', origin).href
  assert.deepEqual(await first.goto(url), { url, status: 200 })
  await first.fill('#name', 'Jamie')
  await first.click('#save')
  assert.equal(await first.text('#status'), 'Jamie / saved=yes')
  await second.goto(url)
  assert.equal(await second.text('#status'), '- / -')
  await first.goto(url)
  assert.equal(await first.text('#status'), 'Jamie / saved=yes')
  const screenshot = await first.screenshot()
  assert.ok(Buffer.isBuffer(screenshot))
  assert.deepEqual([...screenshot.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  await Promise.all([first.close(), second.close(), first.close()])
  assert.equal(runtime.activeCount, 0)
})

test('capacity is reserved during startup, restored after cancellation, and unavailable after runtime close', async t => {
  const origin = await fixture(t)
  const runtime = createBrowserRuntime({ maxSessions: 1 })
  t.after(() => runtime.close())
  const controller = new AbortController()
  const opening = runtime.open({ signal: controller.signal })
  assert.equal(runtime.activeCount, 1)
  await assert.rejects(runtime.open(), /session limit/)
  const session = await opening
  await session.goto(origin)
  const pending = session.text('#absent')
  await delay(50)
  controller.abort()
  await assert.rejects(pending, /cancelled/)
  assert.equal(runtime.activeCount, 0)
  await assert.rejects(runtime.open({ signal: controller.signal }), /cancelled/)
  const early = new AbortController()
  const cancelledOpening = runtime.open({ signal: early.signal })
  early.abort()
  await assert.rejects(cancelledOpening, /cancelled/)
  assert.equal(runtime.activeCount, 0)
  const replacement = await runtime.open()
  await runtime.close()
  assert.equal(runtime.activeCount, 0)
  await assert.rejects(runtime.open(), /runtime closed/)
  await assert.rejects(replacement.text('#status'), /session closed/)
})

test('an action deadline closes a session and TTL expires an idle session', async t => {
  const origin = await fixture(t)
  const runtime = createBrowserRuntime({ actionTimeoutMs: 1000 })
  t.after(() => runtime.close())
  const session = await runtime.open()
  await session.goto(origin)
  await assert.rejects(session.text('#absent'), /Timeout 1000ms/)
  assert.equal(runtime.activeCount, 0)

  const expiring = createBrowserRuntime({ sessionTtlMs: 3000 })
  t.after(() => expiring.close())
  const short = await expiring.open()
  await delay(3100)
  await assert.rejects(short.text('#status'), /session expired/)
  await short.close()
  assert.equal(expiring.activeCount, 0)
})

test('sandbox env drops inherited secrets and an approved origin stays on loopback', () => {
  const env = sandboxEnv({
    PATH: '/usr/bin', HOME: '/tmp', LANG: 'C', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright',
    AWS_SECRET_ACCESS_KEY: 'hidden', GITHUB_TOKEN: 'hidden', NPM_TOKEN: 'hidden', MY_PASSWORD: 'hidden',
  })
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/tmp', LANG: 'C', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright' })
  const parent = { PATH: '/usr/bin', GITHUB_TOKEN: 'hidden', AWS_SECRET_ACCESS_KEY: 'hidden' }
  stripInheritedSecrets(parent)
  assert.deepEqual(parent, { PATH: '/usr/bin' })
  assert.deepEqual(sandboxArgs('http://127.0.0.1:9'), ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
  assert.deepEqual(sandboxArgs(undefined), [])
})

test('approved origin blocks a forbidden host, and closing removes the download directory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'skillator-bqa-test-'))
  t.after(() => import('node:fs/promises').then(fs => fs.rm(root, { recursive: true, force: true })))
  const origin = await fixture(t)
  const runtime = createBrowserRuntime({ allowedOrigin: origin, artifactRoot: root })
  t.after(() => runtime.close())
  const session = await runtime.open()
  await session.goto(origin)
  await assert.rejects(session.goto('https://example.invalid/'), /outside the approved origin/)
  await session.close()
  assert.equal(runtime.activeCount, 0)
  assert.deepEqual(await readdir(root), [])
})

test('constrained browser blocks cross-origin requests and redirects before the destination is contacted', async t => {
  let deniedHits = 0
  const denied = await fixture(t, (_request, response) => {
    deniedHits++
    response.end()
  })
  const origin = await fixture(t, (request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { Location: denied }).end()
    } else {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<img src="${denied}/pixel"><p id="ok">Authorized</p>`)
    }
  })
  const runtime = createBrowserRuntime({ allowedOrigin: origin })
  t.after(() => runtime.close())
  const session = await runtime.open()
  await assert.rejects(session.goto(denied), /outside the approved origin/)
  await session.goto(origin)
  assert.equal(await session.text('#ok'), 'Authorized')
  await assert.rejects(session.goto(origin + '/redirect'), /ERR_BLOCKED_BY_CLIENT/)
  assert.equal(deniedHits, 0)
  assert.equal(runtime.activeCount, 0)
})
