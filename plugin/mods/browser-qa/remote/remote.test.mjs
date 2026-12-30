import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest } from 'node:http'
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

test('remote CDP client hints name the CDP connect of Playwright and Puppeteer', () => {
  const hints = remoteCdpClientHints('ws://127.0.0.1:1234/ws')
  assert.match(hints.playwright, /chromium\.connectOverCDP\("ws:/)
  assert.match(hints.puppeteer, /browserWSEndpoint: "ws:/)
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
  return chromium.connectOverCDP(payload.wsEndpoint)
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
  const ways = ['/fetch', '/image', '/navigation', '/proxy', '/redirect', '/worker', 'WebRTC']
  await withService({ sessionTtlMs: 120_000 }, async service => {
    let wait = 0
    for (const body of [undefined, { allowedOrigin: own }]) {
      hits.clear()
      const browser = await connect(service, body)
      const page = await browser.newPage()
      const start = Date.now()
      await page.goto(own)
      await page.locator('#own', { hasText: 'reached' }).waitFor()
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

// A raw CDP client: calls with an optional flat session, and the events that came.
async function cdpClient(t, wsEndpoint) {
  const socket = new WebSocket(wsEndpoint)
  t.after(() => socket.close())
  const waiting = new Map()
  const events = []
  let id = 0
  const closed = new Promise(resolve => { socket.onclose = resolve })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id) waiting.get(message.id)(message)
    else events.push(message)
  }
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('refused')) })
  const call = async (method, params, sessionId) => {
    const answer = await new Promise((resolve, reject) => {
      waiting.set(++id, resolve)
      void closed.then(() => reject(new Error(`closed before the answer to ${method}`)))
      socket.send(JSON.stringify({ id, method, params, sessionId }))
    })
    assert.equal(answer.sessionId, sessionId)
    assert.equal(answer.error, undefined, `${method}: ${JSON.stringify(answer.error)}`)
    return answer.result
  }
  return { call, events, closed, socket }
}

// The status of a WebSocket handshake.
function handshake(address, headers = {}) {
  const { hostname, port, pathname } = new URL(address)
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest({ hostname, port, path: pathname, headers: {
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==', ...headers,
    } })
    outgoing.once('upgrade', (response, socket) => resolve({ status: 101, socket }))
    outgoing.once('response', response => { response.resume(); resolve({ status: response.statusCode }) })
    outgoing.once('error', reject)
    outgoing.end()
  })
}

test('F256: CDP clients work, and only with the address of their own session', async t => {
  await ownTemp(t)
  const site = createServer((incoming, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(`<title>Page ${incoming.url}</title>`))
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve))
  t.after(() => { site.closeAllConnections(); site.close() })
  const origin = `http://127.0.0.1:${site.address().port}`
  await withService({ sessionTtlMs: 240_000 }, async service => {
    const open = async () => {
      const { payload } = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
      const cdp = token => request(service.url(), `/v1/sessions/${payload.id}/cdp`, { token })
      return { token: payload.cdp.token, cdp, wsEndpoint: (await cdp(payload.cdp.token)).payload.wsEndpoint }
    }
    const [one, two] = [await open(), await open()]

    await t.test('Playwright connectOverCDP opens a page and reads its title, also a second time', async () => {
      for (const path of ['/first', '/second']) {
        const browser = await chromium.connectOverCDP(one.wsEndpoint)
        const page = await (await browser.newContext()).newPage()
        await page.goto(origin + path)
        assert.equal(await page.title(), `Page ${path}`)
        await browser.close()
      }
    })

    // The repo does not install Puppeteer. PUPPETEER_CORE names the folder of a puppeteer-core that is on the computer.
    await t.test('the real Puppeteer opens a page, disconnects, and connects again', { skip: !process.env.PUPPETEER_CORE }, async () => {
      const puppeteer = createRequire(import.meta.url)(process.env.PUPPETEER_CORE)
      for (const path of ['/puppeteer', '/again']) {
        const browser = await (puppeteer.default ?? puppeteer).connect({ browserWSEndpoint: one.wsEndpoint })
        const page = await browser.newPage()
        await page.goto(origin + path)
        assert.equal(await page.title(), `Page ${path}`)
        await page.close()
        await browser.disconnect()
      }
    })

    // The same without the library: these are its requests only.
    await t.test('the requests that Puppeteer sends at connect and newPage', async t => {
      const { call, events } = await cdpClient(t, one.wsEndpoint)
      assert.match((await call('Browser.getVersion')).product, /Chrome\//)
      await call('Target.getBrowserContexts')
      await call('Target.setDiscoverTargets', { discover: true, filter: [{}] })
      await call('Target.setAutoAttach', { waitForDebuggerOnStart: true, flatten: true, autoAttach: true, filter: [{ type: 'page', exclude: true }, {}] })
      const { targetId } = await call('Target.createTarget', { url: 'about:blank' })
      // Chromium attaches the new tab, and the tab attaches its page in the same way, one level down.
      const attached = async (wanted, from) => {
        const found = () => events.find(({ method, params, sessionId }) => method === 'Target.attachedToTarget' && sessionId === from && wanted(params.targetInfo))
        for (let i = 0; i < 100 && !found(); i++) await delay(100)
        assert.ok(found(), 'no attachedToTarget')
        return found().params.sessionId
      }
      const tab = await attached(({ type }) => type === 'tab')
      assert.ok(events.some(({ method, params }) => method === 'Target.targetCreated' && params.targetInfo.targetId === targetId))
      await call('Target.setAutoAttach', { waitForDebuggerOnStart: true, flatten: true, autoAttach: true, filter: [{}] }, tab)
      await call('Runtime.runIfWaitingForDebugger', {}, tab)
      const page = await attached(info => info.targetId === targetId, tab)
      await call('Page.enable', {}, page)
      await call('Runtime.runIfWaitingForDebugger', {}, page)
      await call('Page.navigate', { url: `${origin}/raw` }, page)
      for (let i = 0; i < 100 && !events.some(event => event.method === 'Page.loadEventFired' && event.sessionId === page); i++) await delay(100)
      assert.equal((await call('Runtime.evaluate', { expression: 'document.title' }, page)).result.value, 'Page /raw')
    })

    await t.test('two clients of one session use the same ids, and each gets its own answers and events', async t => {
      const [a, b] = await Promise.all([cdpClient(t, one.wsEndpoint), cdpClient(t, one.wsEndpoint)])
      await a.call('Target.setDiscoverTargets', { discover: true })
      const [made, version] = await Promise.all([a.call('Target.createBrowserContext', { disposeOnDetach: true }), b.call('Browser.getVersion')])
      assert.ok(made.browserContextId)
      assert.ok(version.product)
      assert.deepEqual(b.events, [])
      a.socket.close()
      let left
      for (let i = 0; i < 100; i++, await delay(100)) {
        left = (await b.call('Target.getBrowserContexts')).browserContextIds
        if (!left.includes(made.browserContextId)) break
      }
      assert.ok(!left.includes(made.browserContextId), 'the context of a client that has gone stays')
    })

    await t.test('no token, a wrong one, or the one of another session gives no address', async () => {
      for (const token of [undefined, 'bad', two.token, serviceToken]) assert.equal((await one.cdp(token)).status, 403)
    })

    await t.test('no CDP without the exact address, from a web page, or through another host name', async () => {
      const { host, pathname } = new URL(one.wsEndpoint)
      const base = `ws://${host}`
      assert.notEqual(pathname, new URL(two.wsEndpoint).pathname)
      for (const path of ['/', '/json/version', '/devtools/browser', `${pathname}x`, new URL(two.wsEndpoint).pathname]) {
        assert.equal((await handshake(base + path)).status, 400, path)
      }
      for (const path of ['/json/version', '/json/list', pathname]) {
        const answer = await fetch(`http://${host}${path}`)
        assert.equal(answer.status, 426, path)
        assert.ok(!(await answer.text()).includes(pathname.slice(1)))
      }
      for (const headers of [{ origin: 'http://evil.example' }, { origin: `http://${host}` }, { origin: 'null' }, { host: 'evil.example' }, { host: '127.0.0.1.evil.example' }]) {
        assert.equal((await handshake(one.wsEndpoint, headers)).status, 401, JSON.stringify(headers))
      }
      const control = await handshake(one.wsEndpoint)
      assert.equal(control.status, 101, 'the control: the exact address works')
      control.socket.destroy()
    })

    await t.test('a message that is too long or no JSON ends only its own connection', async t => {
      const other = await cdpClient(t, one.wsEndpoint)
      const { socket } = await handshake(one.wsEndpoint)
      t.after(() => socket.destroy())
      const header = Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])   // the start of a masked text of the given length
      header.writeBigUInt64BE(100n * 1024n * 1024n + 1n, 2)
      const answer = new Promise(resolve => socket.once('data', resolve))
      socket.write(header)
      assert.equal((await answer).readUInt16BE(2), 1009)
      for (const text of ['{', '"x"', '5', 'null', '[]']) {
        const bad = await cdpClient(t, one.wsEndpoint)
        bad.socket.send(text)
        const end = await Promise.race([bad.closed, delay(10_000, { code: 'none in 10 seconds' }, { ref: false })])
        assert.equal(end.code, 1007, text)
      }
      assert.ok((await other.call('Browser.getVersion')).product)
    })

    await t.test('a client that does not read loses its connection, but one large backlog is permitted', async t => {
      const other = await cdpClient(t, one.wsEndpoint)
      const { targetId } = await other.call('Target.createTarget', { url: 'about:blank' })
      const { sessionId } = await other.call('Target.attachToTarget', { targetId, flatten: true })
      const size = 40_000_000
      const evaluate = expression => JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression }, sessionId })
      for (const [count, stays] of [[2, true], [9, false]]) {
        const { socket } = await handshake(one.wsEndpoint)
        t.after(() => socket.destroy())
        socket.on('error', () => {})
        const text = Buffer.from(evaluate(`'x'.repeat(${size})`))
        const header = Buffer.from([0x81, 0xfe, 0, 0, 0, 0, 0, 0])   // a masked text, with a mask of zeros
        header.writeUInt16BE(text.length, 2)
        for (let i = 0; i < count; i++) socket.write(Buffer.concat([header, text]))
        // This call goes through the same page, so its answer comes after those of the client that does not read.
        await delay(1000)
        assert.equal((await other.call('Runtime.evaluate', { expression: '1' }, sessionId)).result.value, 1)
        let received = 0
        let ended = false
        socket.once('close', () => { ended = true })
        socket.on('data', chunk => { received += chunk.length })
        for (let i = 0; i < 300 && !ended && received < count * size; i++) await delay(100)
        assert.equal(ended, !stays, `${count} answers, ${received} bytes received`)
        assert.equal(received >= count * size, stays)
        socket.destroy()
      }
      await other.call('Target.closeTarget', { targetId })
    })
  })
})

test('F256: the worker of a limited session makes no connection of its own', async t => {
  await ownTemp(t)
  const dir = await mkdtemp(join(tmpdir(), 'wrapper-'))
  const server = createServer((_incoming, response) => response.end('reached'))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  const { port } = server.address()
  const workerModule = join(dir, 'worker.mjs')
  const result = join(dir, 'result.json')
  await writeFile(workerModule, `import dns from 'node:dns'
import { renameSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
await import(${JSON.stringify(new URL('./worker.mjs', import.meta.url).href)})
const ways = {
  get: () => new Promise((resolve, reject) => http.get('http://127.0.0.1:${port}', resolve).on('error', reject)),
  connect: () => new Promise((resolve, reject) => { const socket = net.connect(${port}, '127.0.0.1', resolve).on('error', reject) }),
  fetch: () => fetch('http://127.0.0.1:${port}'),
  lookup: () => dns.promises.lookup('127.0.0.1'),
}
const seen = {}
for (const [name, way] of Object.entries(ways)) {
  try { await way(); seen[name] = 'works' } catch (error) { seen[name] = (error.cause ?? error).message }
}
writeFileSync(${JSON.stringify(result + '.part')}, JSON.stringify(seen))
renameSync(${JSON.stringify(result + '.part')}, ${JSON.stringify(result)})
`)
  for (const [allowedOrigin, expected] of [[undefined, 'works'], ['http://127.0.0.1:9', 'This session is limited to one origin']]) {
    await rm(result, { force: true })
    const worker = await defaultSpawnWorker({ sessionTtlMs: 120_000, allowedOrigin, workerModule })
    try {
      let seen
      for (let i = 0; i < 300 && !seen; i++) { await delay(100); seen = await readFile(result, 'utf8').then(JSON.parse, () => undefined) }
      assert.deepEqual(seen, { get: expected, connect: expected, fetch: expected, lookup: expected })
    } finally {
      await worker.close()
    }
  }
})

test('F256: expiry closes a CDP connection that is open', async t => {
  const root = await ownTemp(t)
  await withService({ sessionTtlMs: 45_000 }, async service => {
    const { payload } = await request(service.url(), '/v1/sessions', { method: 'POST', token: serviceToken })
    const { payload: { wsEndpoint } } = await request(service.url(), `/v1/sessions/${payload.id}/cdp`, { token: payload.cdp.token })
    const { call, closed } = await cdpClient(t, wsEndpoint)
    assert.ok((await call('Browser.getVersion')).product, 'the control: the connection works')
    await closed
    const late = Date.now() - payload.expiresAt
    assert.ok(late > -1000 && late < 5000, `closed ${late} ms after the expiry`)
    await assert.rejects(handshake(wsEndpoint), /ECONNREFUSED|ECONNRESET/)
    for (let i = 0; i < 600 && (await readdir(root)).length; i++) await delay(100)
    assert.deepEqual(await readdir(root), [])
    assert.deepEqual(await processesOf(root), [])
  })
})

// 192.0.2.1 is a documentation address: no computer has it, so nothing opens to the network when the rule is missing.
test('F304: a service outside loopback needs a token of at least 32 bytes', async () => {
  const start = authToken => createRemoteBrowserService({ authToken, listenHost: '192.0.2.1' }).listen(0)
  await assert.rejects(async () => start('x-'.repeat(15) + 'x'), /32 bytes/)
  await assert.rejects(async () => start(Buffer.alloc(24, 0xfb).toString('base64url')), /32 bytes/, '24 random bytes in 32 characters')
  await assert.rejects(async () => start(Buffer.alloc(32, 0xfb).toString('base64url')), /EADDRNOTAVAIL/, 'the control: a long token gets as far as the address')
})
