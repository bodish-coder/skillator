import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { createServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, mkdtemp, readdir } from 'node:fs/promises'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createBrowserRuntime } from './index.mjs'
import { keepAllowedEnv, sandboxArgs, sandboxEnv } from './sandbox.mjs'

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
}, onUpgrade) {
  const server = createServer(handler)
  const upgraded = []   // closeAllConnections leaves these open
  if (onUpgrade) server.on('upgrade', (request, socket) => { upgraded.push(socket); onUpgrade(request, socket) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => {
    for (const socket of upgraded) socket.destroy()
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

test('sandbox env drops inherited secrets and an approved origin stays on loopback', async () => {
  const env = sandboxEnv({
    PATH: '/usr/bin', HOME: '/tmp', LANG: 'C', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright',
    AWS_SECRET_ACCESS_KEY: 'hidden', GITHUB_TOKEN: 'hidden', NPM_TOKEN: 'hidden', MY_PASSWORD: 'hidden',
  })
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/tmp', LANG: 'C', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright' })
  assert.ok((await sandboxArgs('http://127.0.0.1:9')).length)
  assert.deepEqual(await sandboxArgs(undefined), [])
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

test('F255: Chromium starts with its sandbox on and without one inherited secret', async t => {
  const root = await mkdtemp(join(tmpdir(), 'skillator-bqa-test-'))
  t.after(() => import('node:fs/promises').then(fs => fs.rm(root, { recursive: true, force: true })))
  const names = ['GITHUB_TOKEN', 'AWS_SECRET_ACCESS_KEY', 'SKILLATOR_FIXTURE_PASSWORD', 'UNKNOWN_FIXTURE_NAME']
  for (const name of names) {
    const old = process.env[name]
    process.env[name] = 'fixture-hidden-value'
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old })
  }
  const launch = t.mock.method(chromium, 'launch')
  for (const options of [{}, { allowedOrigin: 'http://127.0.0.1:9' }]) {
    const runtime = createBrowserRuntime({ artifactRoot: root, ...options })
    const session = await runtime.open()
    await session.close()
    await runtime.close()
  }
  assert.equal(launch.mock.callCount(), 2)
  for (const { arguments: [options] } of launch.mock.calls) {
    assert.equal(options.chromiumSandbox, true)
    assert.ok(!(options.args ?? []).some(arg => /no-sandbox|disable-setuid-sandbox/.test(arg)))
    assert.ok(options.env, 'without env, Playwright gives Chromium the whole parent environment')
    for (const name of names) assert.ok(!(name in options.env), name)
    assert.doesNotMatch(JSON.stringify(options.env), /fixture-hidden-value/)
  }
})

test('F255: scripts, frames, forms and sockets of an approved page cannot reach another port', async t => {
  let hits = 0
  const handler = (_request, response) => { hits++; response.writeHead(200, { 'access-control-allow-origin': '*' }).end('reached') }
  const denied = await fixture(t, handler, (request, socket) => {   // a real WebSocket answer, so only the limit can refuse it
    hits++
    socket.on('error', () => {})
    const accept = createHash('sha1').update(request.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
  })
  const port = new URL(denied).port
  const html = `<iframe src="${denied}/frame"></iframe><iframe name="target"></iframe>
<form id="form" method="post" target="target" action="${denied}/form"></form><p id="out">waiting</p><script>
const refused = work => work.then(() => 'reached', () => 'refused')
const socket = url => new Promise((resolve, reject) => { const s = new WebSocket(url); s.onopen = resolve; s.onclose = s.onerror = reject })
document.querySelector('#form').submit()
Promise.all([refused(fetch('${denied}/fetch', { mode: 'no-cors' })), refused(fetch('http://localhost:${port}/name', { mode: 'no-cors' })),
  refused(socket('ws://127.0.0.1:${port}/socket')), refused(fetch('/own'))])
  .then(all => { const p = document.createElement('p'); p.id = 'done'; p.textContent = all.join(' '); document.body.append(p) })
</script>`
  const origin = await fixture(t, (_request, response) => response.writeHead(200, { 'Content-Type': 'text/html' }).end(html))
  for (const allowedOrigin of [undefined, origin]) {
    hits = 0
    const runtime = createBrowserRuntime({ allowedOrigin })
    t.after(() => runtime.close())
    const session = await runtime.open()
    await session.goto(origin)
    const text = await session.text('#done')
    await delay(300)
    if (allowedOrigin) {
      assert.equal(text, 'refused refused refused reached')
      assert.equal(hits, 0)
    } else {
      assert.match(text, /^reached \S+ reached reached$/)   // the control: without the limit the same page does reach it
      assert.ok(hits >= 4, `${hits} hits`)
    }
    await runtime.close()
  }
})

test('F255: a download is not kept, during the session or after it', async t => {
  const root = await mkdtemp(join(tmpdir(), 'skillator-bqa-test-'))
  t.after(() => import('node:fs/promises').then(fs => fs.rm(root, { recursive: true, force: true })))
  let downloads = 0
  const origin = await fixture(t, (request, response) => {
    if (request.url === '/file') {
      downloads++
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="report.bin"' }).end('private download body')
    } else response.writeHead(200, { 'Content-Type': 'text/html' }).end('<a id="get" href="/file">Get</a>')
  })
  const runtime = createBrowserRuntime({ allowedOrigin: origin, artifactRoot: root })
  t.after(() => runtime.close())
  const session = await runtime.open()
  await session.goto(origin)
  await session.click('#get')
  for (let i = 0; i < 40 && !downloads; i++) await delay(50)
  assert.equal(downloads, 1)
  await delay(500)
  const [own] = await readdir(root)
  assert.ok(own, 'the session has its own directory')
  for (const entry of await readdir(join(root, own), { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) assert.fail(`kept ${entry.name}`)
  }
  await session.close()
  assert.deepEqual(await readdir(root), [])
})

test('F255: an allowlist decides the environment, and the case of a name does not matter', () => {
  const secrets = Object.fromEntries(['GOOGLE_APPLICATION_CREDENTIALS', 'PGPASSWORD', 'SSH_PRIVATE_KEY', 'DATABASE_URL', 'UNKNOWN_FIXTURE_NAME', 'HTTP_PROXY', 'NODE_OPTIONS'].map(name => [name, 'hidden']))
  const windows = { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', windir: 'C:\\Windows', ComSpec: 'cmd.exe' }   // a copy of process.env loses its case-insensitive lookup
  assert.deepEqual(sandboxEnv({ ...windows, ...secrets }, 'win32'), windows)
  assert.deepEqual(sandboxEnv({ HOME: '/tmp', home: 'other', Path: 'other' }, 'linux'), { HOME: '/tmp' })
  const worker = { PATH: '/usr/bin', HOME: '/home/node', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright', ...secrets }
  keepAllowedEnv(worker)
  assert.deepEqual(worker, { PATH: '/usr/bin', HOME: '/home/node', PLAYWRIGHT_BROWSERS_PATH: '/ms-playwright' })
})

// The folder cannot be removed while this holds it: on Windows a process works in it, elsewhere its parent is read-only.
async function hold(root, dir) {
  if (process.platform !== 'win32') { await chmod(root, 0o500); return () => chmod(root, 0o700) }
  const child = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  await once(child.stdout, 'data')
  return async () => { child.kill(); await once(child, 'exit') }
}
const noHold = process.getuid?.() === 0 && 'root can remove every folder'

test('A290: a download folder that cannot be removed is told, and never hides a launch error', { skip: noHold }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'bqa-held-'))
  const runtime = createBrowserRuntime({ artifactRoot: root })
  const launch = t.mock.method(chromium, 'launch', async () => ({ once() {}, close: async () => {}, newContext: async () => ({ newPage: async () => ({}) }) }))
  const session = await runtime.open()
  let free = await hold(root, launch.mock.calls[0].arguments[0].downloadsPath)
  try { await assert.rejects(session.close(), /EBUSY|EPERM|EACCES/) } finally { await free() }
  assert.equal(runtime.activeCount, 0)
  launch.mock.mockImplementation(async options => { free = await hold(root, options.downloadsPath); return { once() {}, close: async () => { throw new Error('the browser did not close') }, newContext: async () => ({ newPage: async () => ({}) }) } })
  const alive = await runtime.open()
  try { await assert.rejects(alive.close(), /the browser did not close/) } finally { await free() }
  launch.mock.mockImplementation(async options => { free = await hold(root, options.downloadsPath); throw new Error('the browser did not start') })
  try { await assert.rejects(runtime.open(), /the browser did not start/) } finally { await free() }
  assert.equal(runtime.activeCount, 0)
  const left = (await readdir(root)).length
  launch.mock.mockImplementation(async () => { throw new Error('the browser did not start') })
  await assert.rejects(runtime.open(), /did not start/)
  assert.equal((await readdir(root)).length, left, 'a failed launch leaves no folder')
  await assert.rejects(runtime.close(), error => error.errors.length === 3)   // also those that another error covered
})

test('F255: WebRTC, speculation rules and workers of an approved page contact no other address', async t => {
  const hits = new Set()
  async function listen(label, host = '127.0.0.1', udp = false) {   // one port for each way out, so a contact names its way
    const open = new Set()
    const server = udp ? createSocket('udp4', () => hits.add(label)) : createTcpServer(socket => {
      hits.add(label)
      open.add(socket.on('error', () => {}))
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      if (udp) server.bind(0, host, resolve)
      else server.listen(0, host, resolve)
    })
    t.after(() => { for (const socket of open) socket.destroy(); server.close() })
    return `${host}:${server.address().port}`
  }
  const udp = (label, host) => listen(label, host, true)
  const lan = Object.values(networkInterfaces()).flat().find(address => address.family === 'IPv4' && !address.internal)?.address
  if (!lan) t.diagnostic('this computer has no LAN address, so only loopback is tested')

  const ice = (url, scope = 'self') => `{ const peer = new (${scope}).RTCPeerConnection({ iceServers: [{ urls: '${url}', username: document.title, credential: 'c' }] })
    peer.createDataChannel('x'); peer.createOffer().then(offer => peer.setLocalDescription(offer)) }`
  const rules = (kind, url) => `<script type="speculationrules">${JSON.stringify({ [kind]: [{ urls: [url], eagerness: 'immediate' }] })}</script>`
  const contact = address => `fetch('http://${address}/', { mode: 'no-cors' }).catch(() => {})`
  const socket = address => `new WebSocket('ws://${address}/')`
  const headerTarget = await listen('Speculation-Rules header')
  const scripts = {
    '/shared-ws.js': socket(await listen('WebSocket in a shared worker')),
    '/shared-fetch.js': contact(await listen('fetch in a shared worker')),
    '/service.js': contact(await listen('service worker')),
  }
  const html = `<!doctype html><title>page text</title><body><p id="own">waiting</p>
${rules('prefetch', `http://${await listen('speculation prefetch')}/`)}
${rules('prerender', `http://${await listen('speculation prerender')}/`)}
${lan ? rules('prefetch', `https://${await listen('speculation prefetch, LAN', lan)}/`) : ''}
<iframe srcdoc="<script>${ice(`stun:${await udp('WebRTC in a srcdoc frame')}`).replaceAll('"', '&quot;')}</script>"></iframe>
<script>
const blank = document.body.appendChild(document.createElement('iframe')).contentWindow
${ice(`turn:${await udp('WebRTC over UDP')}`)}
${ice(`turn:${await listen('WebRTC over TCP')}?transport=tcp`)}
${ice(`stun:${await udp('WebRTC in an about:blank frame')}`, 'blank')}
${ice(`stun:${await udp('WebRTC in a popup')}`, "window.open('about:blank')")}
${lan ? ice(`turn:${await udp('WebRTC over UDP, LAN', lan)}`) + ice(`turn:${await listen('WebRTC over TCP, LAN', lan)}?transport=tcp`) : ''}
new Worker(URL.createObjectURL(new Blob([${JSON.stringify(socket(await listen('WebSocket in a blob worker')))}])))
new SharedWorker('/shared-ws.js')
new SharedWorker('/shared-fetch.js')
// a new frame has the browser's own register, before Playwright replaces it
blank.ServiceWorkerContainer.prototype.register.call(navigator.serviceWorker, '/service.js').catch(() => {})
fetch('/own').then(response => response.text()).then(text => { document.querySelector('#own').textContent = text })
</script>`
  const origin = await fixture(t, (request, response) => {
    if (request.url === '/own') response.end('reached')
    else if (request.url === '/rules') response.writeHead(200, { 'Content-Type': 'application/speculationrules+json' }).end(JSON.stringify({ prefetch: [{ urls: [`http://${headerTarget}/`], eagerness: 'immediate' }] }))
    else if (scripts[request.url]) response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(scripts[request.url])
    else response.writeHead(200, { 'Content-Type': 'text/html', 'Speculation-Rules': '"/rules"' }).end(html)
  })
  const ways = lan ? 15 : 12
  let wait = 0
  for (const allowedOrigin of [undefined, origin]) {
    hits.clear()
    const runtime = createBrowserRuntime({ allowedOrigin, sessionTtlMs: 180_000, actionTimeoutMs: 60_000, launchTimeoutMs: 60_000 })
    t.after(() => runtime.close())
    const session = await runtime.open()
    const start = Date.now()
    await session.goto(origin)
    if (!allowedOrigin) {   // the control: without the limit every way makes contact
      while (hits.size < ways && Date.now() - start < 60_000) await delay(100)
      wait = Date.now() - start + 2000
      assert.equal(hits.size, ways, `contact only from: ${[...hits].join('; ')}`)
    } else {
      await delay(wait)
      assert.deepEqual([...hits], [])
    }
    assert.equal(await session.text('#own'), 'reached')
    await runtime.close()
  }
})
