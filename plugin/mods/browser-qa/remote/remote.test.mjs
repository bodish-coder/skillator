import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { createRemoteBrowserService, defaultSpawnWorker, remoteCdpClientHints } from './service.mjs'

const { chromium } = createRequire(new URL('../runtime/package.json', import.meta.url))('playwright')

const serviceToken = 'test-service-token-32bytes-long!'

async function withService(options, run) {
  const service = createRemoteBrowserService({ authToken: serviceToken, ...options })
  await service.listen(0)
  try {
    return await run(service)
  } finally {
    await service.close()
  }
}

async function request(baseUrl, path, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(body)
  }
  const response = await fetch(`${baseUrl}${path}`, { method, headers, body })
  const text = await response.text()
  const payload = text ? JSON.parse(text) : null
  return { status: response.status, payload }
}

test('remote CDP client compatibility stub names Playwright connect', () => {
  const hints = remoteCdpClientHints('ws://127.0.0.1:1234/ws')
  assert.match(hints.playwright, /chromium\.connect/)
  assert.equal(hints.wsEndpoint, 'ws://127.0.0.1:1234/ws')
})

test('service refuses unauthenticated session creation', async () => {
  await withService({}, async service => {
    const denied = await request(service.url(), '/v1/sessions', { method: 'POST' })
    assert.equal(denied.status, 401)
    const wrong = await request(service.url(), '/v1/sessions', { method: 'POST', token: 'nope' })
    assert.equal(wrong.status, 401)
  })
})

test('service refuses wrong session token for CDP', async () => {
  let workers = 0
  const spawnWorker = async () => {
    workers += 1
    return {
      pid: workers,
      wsEndpoint: `ws://127.0.0.1:9${workers}/cdp`,
      exited: false,
      async close() {},
    }
  }
  await withService({ spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(created.status, 201)
    const denied = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: 'bad' })
    assert.equal(denied.status, 403)
    const ok = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: created.payload.cdp.token })
    assert.equal(ok.status, 200)
    assert.equal(ok.payload.wsEndpoint, 'ws://127.0.0.1:91/cdp')
  })
})

test('session expiry ends CDP access and stops the worker', async () => {
  let closed = false
  const spawnWorker = async () => ({
    pid: 42,
    wsEndpoint: 'ws://127.0.0.1:9242/ws',
    get exited() { return closed },
    async close() { closed = true },
  })
  await withService({ sessionTtlMs: 80, spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    await delay(120)
    const expired = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, {
      token: created.payload.cdp.token,
    })
    assert.equal(expired.status, 410)
    assert.equal(closed, true)
    assert.equal(service.activeSessions, 0)
  })
})

test('deleting a session cleans up its dedicated worker', async () => {
  let closed = false
  const spawnWorker = async () => ({
    pid: 7,
    wsEndpoint: 'ws://127.0.0.1:9243/ws',
    get exited() { return closed },
    async close() { closed = true },
  })
  await withService({ spawnWorker }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(service.activeSessions, 1)
    const removed = await request(service.url(), `/v1/sessions/${created.payload.id}`, { method: 'DELETE', token: serviceToken })
    assert.equal(removed.status, 204)
    assert.equal(closed, true)
    assert.equal(service.activeSessions, 0)
  })
})

// Processes whose command line names this folder. The query itself does not name it.
async function processesOf(dir) {
  if (process.platform === 'win32') {
    const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:TEST_DIR) }).ProcessId'],
    { env: { ...process.env, TEST_DIR: dir }, windowsHide: true })
    return stdout.split(/\s+/).filter(Boolean).map(Number)
  }
  const found = []
  for (const pid of (await readdir('/proc')).filter(name => /^\d+$/.test(name))) {
    if ((await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).includes(dir)) found.push(Number(pid))
  }
  return found
}

function setEnv(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const old = process.env[name]
    process.env[name] = value
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old })
  }
}

// Gives the sessions of one test their own temporary folder, so that leftovers can be counted.
async function ownTemp(t) {
  const root = await mkdtemp(join(tmpdir(), 'skillator-remote-test-'))
  t.after(async () => {
    for (const pid of await processesOf(root)) { try { process.kill(pid, 'SIGKILL') } catch {} }
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  })
  setEnv(t, { TEMP: root, TMP: root, TMPDIR: root })
  return root
}

async function connect(service, body) {
  const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken, body })
  assert.equal(created.status, 201)
  const { payload } = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: created.payload.cdp.token })
  return chromium.connect(payload.wsEndpoint)
}

test('A299: a session leaves the environment of the host process unchanged', async t => {
  await ownTemp(t)
  setEnv(t, { MY_TOKEN: 'fixture', AWS_REGION: 'fixture' })
  const names = () => Object.keys(process.env).sort()   // names only: a failure prints them, and values can be secrets
  const before = names()
  await withService({ sessionTtlMs: 120_000 }, async service => {
    const browser = await connect(service)
    await browser.close()
  })
  assert.deepEqual(names(), before)
  assert.equal(process.env.MY_TOKEN, 'fixture')
})

// On the code before A299, all four parts fail on Windows, but only "killed worker" fails
// on Linux: there SIGTERM did let the worker close its browser. The others guard that.
test('A299: no browser and no folder of a session stays after close, delete, expiry or a killed worker', async t => {
  const ends = {
    close: service => service.close(),
    delete: (service, _worker, id) => request(service.url(), `/v1/sessions/${id}`, { method: 'DELETE', token: serviceToken }),
    expiry: () => {},
    'killed worker': (_service, worker) => process.kill(worker.pid, 'SIGKILL'),
  }
  for (const [name, end] of Object.entries(ends)) {
    await t.test(name, async t => {
      const root = await ownTemp(t)
      let worker
      const service = createRemoteBrowserService({
        authToken: serviceToken,
        sessionTtlMs: name === 'expiry' ? 45_000 : 120_000,
        spawnWorker: async options => (worker = await defaultSpawnWorker(options)),
      })
      await service.listen(0)
      t.after(() => service.close())
      const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
      assert.equal(created.status, 201)
      const browser = await processesOf(root)
      assert.ok(browser.length, 'the control: the browser of this session is found')
      assert.ok((await readdir(root)).length, 'the control: the folder of this session is found')
      await end(service, worker, created.payload.id)
      if (name === 'expiry' || name === 'killed worker') {
        for (let i = 0; i < 2000 && (await readdir(root)).length; i++) await delay(100)
      }
      assert.deepEqual(await readdir(root), [])
      const alive = () => browser.filter(pid => { try { return process.kill(pid, 0) } catch { return false } })
      for (let i = 0; i < 50 && alive().length; i++) await delay(100)
      assert.deepEqual(alive(), [])
      assert.deepEqual(await processesOf(root), [])
    })
  }
})

test('A299: a worker that is killed while it starts leaves nothing, and the service reports the failure', async t => {
  const scripts = await mkdtemp(join(tmpdir(), 'skillator-remote-worker-'))
  t.after(() => rm(scripts, { recursive: true, force: true, maxRetries: 10 }))
  const workerModule = join(scripts, 'worker.mjs')
  const browser = join(scripts, process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell')
  await copyFile(process.execPath, browser)
  await writeFile(workerModule, `import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const profile = mkdtempSync(join(tmpdir(), 'playwright_chromiumdev_profile-'))   // a stand-in for the browser and its profile
spawn(${JSON.stringify(browser)}, ['-e', 'setInterval(() => {}, 1000)', '--', '--user-data-dir=' + profile], { detached: true, stdio: 'ignore', windowsHide: true })
  .once('spawn', () => process.kill(process.pid, 'SIGKILL'))
`)
  const root = await ownTemp(t)
  await withService({ workerModule }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(created.status, 500)
    assert.deepEqual(await readdir(root), [])
    assert.deepEqual(await processesOf(root), [])
  })
})

test('A299: a session limited to one origin contacts no other address', async t => {
  await ownTemp(t)
  const hits = new Set()
  async function listen(handler) {
    const server = createServer(handler)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => { server.closeAllConnections(); server.close() })
    return `http://127.0.0.1:${server.address().port}`
  }
  const other = await listen((incoming, response) => { hits.add(new URL(incoming.url, 'http://x').pathname); response.end('other') })
  const udp = createSocket('udp4', () => hits.add('WebRTC'))
  await new Promise(resolve => udp.bind(0, '127.0.0.1', resolve))
  t.after(() => udp.close())
  const own = await listen((incoming, response) => {
    if (incoming.url === '/redirect') response.writeHead(302, { location: `${other}/redirect` }).end()
    else if (incoming.url === '/own') response.end('reached')
    else response.writeHead(200, { 'content-type': 'text/html' }).end(`<p id="own"></p><img src="${other}/image"><img src="/redirect"><script>
fetch('${other}/fetch', { mode: 'no-cors' }).catch(() => {})
new Worker(URL.createObjectURL(new Blob(["fetch('${other}/worker', { mode: 'no-cors' }).catch(() => {})"])))
const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${udp.address().port}' }] })
peer.createDataChannel('x'); peer.createOffer().then(offer => peer.setLocalDescription(offer))
fetch('/own').then(response => response.text()).then(text => { document.querySelector('#own').textContent = text })
</script>`)
  })
  const ways = ['/fetch', '/image', '/navigation', '/node', '/proxy', '/redirect', '/worker', 'WebRTC']
  await withService({ sessionTtlMs: 120_000 }, async service => {
    let wait = 0
    for (const body of [undefined, { allowedOrigin: own }]) {
      hits.clear()
      const browser = await connect(service, body)
      const page = await browser.newPage()
      const start = Date.now()
      await page.goto(own)
      await page.locator('#own', { hasText: 'reached' }).waitFor()
      await page.request.get(`${other}/node`).catch(() => {})
      await (await browser.newPage()).goto(`${other}/navigation`).catch(() => {})
      const proxied = await browser.newContext({ proxy: { server: other } })
      await (await proxied.newPage()).goto('http://name.invalid/proxy').catch(() => {})
      if (!body) {   // the control: without the limit every way makes contact
        while (hits.size < ways.length && Date.now() - start < 30_000) await delay(100)
        wait = Date.now() - start + 1000
        assert.deepEqual([...hits].sort(), ways)
      } else {
        await delay(wait)
        assert.deepEqual([...hits], [])
      }
      await browser.close()
    }
  })
})

test('A299: a limit that is not one loopback origin is refused before a worker starts', async () => {
  const seen = []
  const spawnWorker = async options => { seen.push(options.allowedOrigin); return { pid: 1, wsEndpoint: 'ws://127.0.0.1:9/ws', async close() {} } }
  await withService({ spawnWorker }, async service => {
    for (const allowedOrigin of ['https://127.0.0.1:1', 'http://localhost:1', 'http://127.0.0.1:1/', 'http://127.0.0.1:1,MAP * 127.0.0.1', '', null, 5]) {
      const refused = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken, body: { allowedOrigin } })
      assert.equal(refused.status, 400, String(allowedOrigin))
    }
    const made = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken, body: { allowedOrigin: 'http://127.0.0.1:1' } })
    assert.equal(made.status, 201)
    assert.deepEqual(seen, ['http://127.0.0.1:1'])
  })
})

// F256 promises CDP access for Playwright and Puppeteer. Puppeteer sends this request first, on the same address.
test('F256: a plain CDP client can use the address of a session', async t => {
  await ownTemp(t)
  await withService({ sessionTtlMs: 120_000 }, async service => {
    const created = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    assert.equal(created.status, 201)
    const { payload } = await request(service.url(), `/v1/sessions/${created.payload.id}/cdp`, { token: created.payload.cdp.token })
    const socket = new WebSocket(payload.wsEndpoint)
    t.after(() => socket.close())
    const answer = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no answer to Browser.getVersion in 15 seconds')), 15_000)
      const end = (settle, value) => { clearTimeout(timer); settle(value) }
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Browser.getVersion' }))
      socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.id === 1) end(resolve, message) }
      socket.onclose = ({ code, reason }) => end(reject, new Error(`the address closed the CDP client: ${code} ${reason}`))
    })
    assert.match(String(answer.result?.product), /Chrome\//, JSON.stringify(answer).slice(0, 300))
  })
})

// 192.0.2.1 is a documentation address: no computer has it, so nothing opens to the network when the rule is missing.
test('F304: a service outside loopback needs a token of at least 32 bytes', async () => {
  const start = authToken => createRemoteBrowserService({ authToken, listenHost: '192.0.2.1' }).listen(0)
  await assert.rejects(async () => start('x-'.repeat(15) + 'x'), /32 bytes/)
  await assert.rejects(async () => start(Buffer.alloc(24, 0xfb).toString('base64url')), /32 bytes/, '24 random bytes in 32 characters')
  await assert.rejects(async () => start(Buffer.alloc(32, 0xfb).toString('base64url')), /EADDRNOTAVAIL/, 'the control: a long token gets as far as the address')
})
