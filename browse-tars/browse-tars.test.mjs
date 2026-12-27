import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

const directory = mkdtempSync(join(tmpdir(), 'browse-tars-test-'))
// Not the folder of a server that the user runs. The module reads this when it loads.
process.env.BROWSE_TARS_RUN_DIR = join(directory, 'run')
const { binary, connect, launch, run, start, stop } = await import('./browse-tars.mjs')
const requests = []
let site
let origin
let server
let browser
let pages

before(async () => {
  site = createServer((request, response) => {
    requests.push(request.headers)
    response.setHeader('content-type', 'text/html')
    response.end('<title>fixture</title><h1>fixture</h1>')
  }).listen(0, '127.0.0.1')
  await new Promise((done) => site.once('listening', done))
  origin = `http://127.0.0.1:${site.address().port}`
  server = await launch({ allowPrivateNetwork: true, directory })
  browser = await connect(server)
  pages = []
  for (let i = 0; i < 4; i++) {
    const page = await (await browser.newContext()).newPage()
    await page.goto(origin)
    pages.push(page)
  }
})

after(async () => {
  await browser?.close()
  if (server) {
    const exited = new Promise((done) => server.child.once('exit', done))
    server.child.kill()
    await exited
  }
  site?.close()
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** Read a value in four new sessions. Every session must report the same value. */
async function same(read) {
  const values = []
  for (const page of pages) values.push(await page.evaluate(read))
  for (const value of values) assert.deepEqual(value, values[0])
  return values[0]
}

test('navigator.webdriver reports automation', async () => {
  assert.equal(await same(() => navigator.webdriver), true)
})

test('pages see no Chrome claim', async () => {
  const seen = await same(() => ({
    ua: navigator.userAgent, version: navigator.appVersion, vendor: navigator.vendor,
    chrome: typeof window.chrome, brands: typeof navigator.userAgentData, plugins: navigator.plugins.length,
    voices: speechSynthesis.getVoices().length,
  }))
  assert.match(seen.ua, /browse-tars\/0\.2\.8/u)
  assert.doesNotMatch(seen.ua + seen.version + seen.vendor, /chrome|google|safari/iu)
  assert.deepEqual([seen.chrome, seen.brands, seen.plugins, seen.voices], ['undefined', 'undefined', 0, 0])
})

test('requests and CDP carry no Chrome claim', async () => {
  await pages[0].evaluate(() => fetch('/again').then((response) => response.text()))
  assert.ok(requests.length >= 5)
  for (const headers of requests) {
    assert.match(headers['user-agent'], /browse-tars/u)
    assert.doesNotMatch(JSON.stringify(headers), /chrome|sec-ch-ua/iu)
  }
  assert.doesNotMatch(browser.version(), /145/u)
})

test('screen is fixed', async () => {
  // Playwright emulates its own screen, so read a page that has no emulation.
  const read = () => {
    const { stdout } = spawnSync(binary, ['fetch', 'data:text/html,<p>x', '--eval', 'screen.width+"x"+screen.height'], { encoding: 'utf8' })
    return stdout.trim()
  }
  assert.deepEqual([read(), read(), read(), read()], Array(4).fill('1920x1080'))
})

test('CPU count is the real one', async () => {
  assert.equal(await same(() => navigator.hardwareConcurrency), availableParallelism())
})

test('memory is not reported', async () => {
  assert.deepEqual(await same(() => [typeof navigator.deviceMemory, typeof performance.memory]), ['undefined', 'undefined'])
})

test('audio values are the fixed defaults', async () => {
  assert.deepEqual(await same(async () => {
    const context = new AudioContext()
    const compressor = context.createDynamicsCompressor()
    const rendered = await new OfflineAudioContext(1, 5000, 44100).startRendering()
    return [context.sampleRate, context.baseLatency, compressor.threshold.value, compressor.knee.value, compressor.ratio.value,
      rendered.getChannelData(0).every((sample) => sample === 0)]
  }), [44100, 0, -24, 30, 12, true])
})

test('battery is not reported', async () => {
  assert.equal(await same(() => typeof navigator.getBattery), 'undefined')
})

test('time zone is the one of this computer, and no position is invented', async () => {
  const january = Date.UTC(2026, 0, 15)
  const july = Date.UTC(2026, 6, 15)
  const seen = await same(() => new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('position'), (error) => done(error.code)))
    .then((position) => [new Date(Date.UTC(2026, 0, 15)).getTimezoneOffset(), new Date(Date.UTC(2026, 6, 15)).getTimezoneOffset(), position]))
  assert.deepEqual(seen, [new Date(january).getTimezoneOffset(), new Date(july).getTimezoneOffset(), 1])
})

test('there is no stealth mode', () => {
  const { status, stderr } = spawnSync(binary, ['serve', '--stealth'], { encoding: 'utf8', timeout: 10_000 })
  assert.notEqual(status, 0)
  assert.match(stderr, /unexpected argument '--stealth'/u)
})

test('only a loopback address is accepted, also with a token', () => {
  for (const command of [['serve', '--port', '0'], ['serve', '--port', '0', '--workers', '2'], ['mcp', '--http', '--port', '0']]) {
    const { status, stderr } = spawnSync(binary, [...command, '--host', '0.0.0.0'], {
      encoding: 'utf8', timeout: 10_000, env: { ...process.env, OBSCURA_CDP_TOKEN: 'x'.repeat(64), OBSCURA_MCP_TOKEN: 'x'.repeat(64) },
    })
    assert.equal(status, 1, command.join(' '))
    assert.match(stderr, /loopback/u)
  }
})

test('CDP needs the token and refuses a foreign web origin', async () => {
  const get = async (headers) => (await fetch(`${server.endpoint}/json/version`, { headers })).status
  const Authorization = `Bearer ${server.token}`
  assert.equal(await get({}), 401)
  assert.equal(await get({ Authorization: 'Bearer wrong' }), 401)
  assert.equal(await get({ Authorization, Origin: 'https://evil.example' }), 403)
  assert.equal(await get({ Authorization }), 200)
})

test('without the option, no engine sends a request to a private address', async () => {
  const before = requests.length
  let runs = 0
  await assert.rejects(run(async (current) => {
    runs++
    const page = await current.newPage()
    await page.goto(origin)
  }), /Chromium did not run/u)
  // A job that fails for another reason must not reach Chromium either.
  await assert.rejects(run(async () => {
    runs++
    throw new Error('failed on purpose')
  }), /failed on purpose.*Chromium did not run/u)
  assert.equal(runs, 2)
  // A page that is not private must not reach the address through a script, an image or a frame.
  await assert.rejects(run(async (current) => {
    const page = await current.newPage()
    await page.goto('data:text/html,<p>x')
    await page.setContent(`<img src="${origin}/image"><iframe src="${origin}/frame"></iframe>`)
    await page.evaluate((url) => fetch(url, { mode: 'no-cors' }), `${origin}/fetch`)
  }), /Chromium did not run/u)
  assert.equal(requests.length, before)
})

test('a page cannot take the URL of another site', async () => {
  const page = await (await browser.newContext()).newPage()
  const other = origin.replace('127.0.0.1', 'localhost')
  await page.goto(`${origin}/start`)
  await page.evaluate((url) => { globalThis.__virtualUrl = url }, `${other}/forged`)
  await page.evaluate(() => 1)
  assert.equal(page.url(), `${origin}/start`)
  await page.evaluate((url) => globalThis.__obscuraNavigateToFragment?.(url, false), `${other}/forged#x`)
  await page.evaluate(() => 1)
  assert.equal(page.url(), `${origin}/start`)
  // Normal routing of a single-page app still works.
  await page.goto(`${origin}/start`)
  await page.evaluate(() => history.pushState(null, '', '/next'))
  await page.waitForURL(`${origin}/next`, { timeout: 5_000 })
  // A refused address gives an error in the page, so its history and the browser's stay the same.
  const push = (url) => page.evaluate((to) => {
    try { history.pushState(null, '', to) } catch (error) { return error.name }
    return location.href
  }, url)
  assert.equal(await push(origin.replace('//', '//user@')), 'SecurityError')
  await page.goto('data:text/html,<p>x')
  assert.equal(await push('data:text/html,<p>y'), 'SecurityError')
  assert.match(await push('#part'), /^data:.*#part$/u)
  assert.match(await page.evaluate(() => location.href), /#part$/u)
})

test('an SVG cannot show a file of this computer', async () => {
  const file = join(directory, 'private.svg')
  writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50" fill="red"/></svg>')
  const page = await (await browser.newContext()).newPage()
  const shot = async (href) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="50" height="50"><image width="50" height="50" xlink:href="${href}"/></svg>`
    await page.setContent(`<body style="margin:0;background:#fff"><img width="50" height="50" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`)
    return page.screenshot({ clip: { x: 0, y: 0, width: 50, height: 50 } })
  }
  const empty = await shot('')
  assert.deepEqual(await shot(file.replaceAll('\\', '/')), empty)
  // The check can see a picture: one inside the SVG is still drawn.
  assert.notDeepEqual(await shot(`data:image/svg+xml;base64,${readFileSync(file).toString('base64')}`), empty)
})

test('a redirect to a private address is not followed', async () => {
  // The proxy plays a public server, so the first hop is allowed without internet access.
  const before = requests.length
  const hops = []
  const proxy = createServer((request, response) => {
    hops.push(request.url)
    response.writeHead(302, { location: `${origin}/redirected` }).end()
  }).listen(0, '127.0.0.1')
  await new Promise((done) => proxy.once('listening', done))
  try {
    const child = spawn(binary, ['fetch', 'http://93.184.215.14/', '--timeout', '10', '--proxy', `http://127.0.0.1:${proxy.address().port}`], { stdio: 'ignore' })
    const code = await new Promise((done) => child.once('exit', done))
    assert.notEqual(code, 0)
  } finally {
    proxy.close()
  }
  assert.deepEqual(hops, ['http://93.184.215.14/'])
  assert.equal(requests.length, before)
})

test('with the option, Chromium runs a job that browse-tars cannot do and says so', async () => {
  const result = await run(async (current) => {
    if (/^0\.2\.8/u.test(current.version())) throw new Error('not supported here')
    const page = await current.newPage()
    await page.goto(origin)
    return page.title()
  }, { allowPrivateNetwork: true })
  assert.deepEqual(result, { engine: 'chromium', fallback: true, fallbackReason: 'not supported here', value: 'fixture' })
})

test('a job that works stays in browse-tars', async () => {
  const result = await run(async (current) => {
    const page = await current.newPage()
    await page.goto(origin)
    return page.title()
  }, { allowPrivateNetwork: true })
  assert.deepEqual(result, { engine: 'browse-tars', fallback: false, value: 'fixture' })
})

test('start and stop', async () => {
  const { endpoint, tokenIn } = await start()
  const state = readFileSync(tokenIn, 'utf8')
  const busy = createServer(() => {}).listen(0, '127.0.0.1')
  await new Promise((done) => busy.once('listening', done))
  try {
    await assert.rejects(start(), /already runs/u)
    // A server that is busy keeps its state, so a later stop can still find it.
    writeFileSync(tokenIn, JSON.stringify({ ...JSON.parse(state), endpoint: `http://127.0.0.1:${busy.address().port}` }))
    await assert.rejects(stop(), /does not answer/u)
    await assert.rejects(start(), /does not answer/u)
  } finally {
    busy.close()
    busy.closeAllConnections()
    writeFileSync(tokenIn, state)
    assert.equal((await stop()).stopped, true)
  }
  await assert.rejects(fetch(endpoint))
  assert.deepEqual(await stop(), { stopped: false, reason: 'not running' })
})

test('two starts at the same time give one server, and a lock that is left says how to remove it', async () => {
  const results = await Promise.allSettled([start(), start()])
  try {
    assert.deepEqual(results.map(({ status }) => status).sort(), ['fulfilled', 'rejected'])
    assert.match(results.find(({ reason }) => reason).reason.message, /another start or stop is in progress/u)
  } finally {
    assert.equal((await stop()).stopped, true)
  }
  const { tokenIn } = results.find(({ value }) => value).value
  const lock = join(tokenIn, '..', 'lock')
  writeFileSync(lock, '')
  await assert.rejects(start(), (error) => error.message.includes(`delete ${lock}`))
  await assert.rejects(stop(), /in progress/u)
  rmSync(lock)
})

test('old state that now points to another service does not block stop', async () => {
  const { tokenIn } = await start()
  await stop()
  for (const answer of ['HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n<p>hello', 'SSH-2.0-other\r\n']) {
    const other = createTcpServer((socket) => { socket.on('error', () => {}); socket.once('data', () => socket.end(answer)) }).listen(0, '127.0.0.1')
    await new Promise((done) => other.once('listening', done))
    // This process stands for the unrelated program that now has the pid. It must stay alive.
    writeFileSync(tokenIn, JSON.stringify({ pid: process.pid, endpoint: `http://127.0.0.1:${other.address().port}`, token: 'x' }))
    assert.equal((await stop()).stopped, false)
    other.close()
  }
})

test('each server has its own random token', async () => {
  const other = await launch({ directory: join(directory, 'token') })
  const exited = once(other.child, 'exit')
  other.child.kill()
  await exited
  for (const { token } of [server, other]) assert.match(token, /^[0-9a-f]{64}$/u)
  assert.notEqual(other.token, server.token)
})

/** Run `action(address, urls)` with a proxy that answers each request itself and records it. */
async function withProxy(action) {
  const urls = []
  const proxy = createServer((request, response) => {
    urls.push(request.url)
    response.setHeader('content-type', 'text/html')
    response.end('<title>from the proxy</title>')
  }).listen(0, '127.0.0.1')
  proxy.on('connect', (request, socket) => {
    urls.push(request.url)
    socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
  })
  await once(proxy, 'listening')
  try { return await action(`http://127.0.0.1:${proxy.address().port}`, urls) } finally { proxy.close() }
}

test('proxies and settings of the shell do not reach the local requests or the server', () => withProxy(async (address, urls) => {
  const script = `
    const { run, start, stop } = await import(${JSON.stringify(new URL('browse-tars.mjs', import.meta.url).href)})
    const failure = (error) => error.message
    const title = async (browser) => {
      const page = await browser.newPage()
      await page.goto(${JSON.stringify(origin)})
      return page.title()
    }
    const { pid } = await start()
    const second = await start().catch(failure)
    const stopped = await stop().catch(failure)
    if (!stopped.stopped) process.kill(pid)
    const opened = await run(title, { allowPrivateNetwork: true })
    const refused = await run(title).catch(failure)
    console.log(JSON.stringify({ second, stopped: stopped.stopped, opened, refused }))`
  const env = {
    ...process.env, BROWSE_TARS_RUN_DIR: join(directory, 'proxied'), NO_PROXY: '', no_proxy: '',
    HTTP_PROXY: address, HTTPS_PROXY: address, ALL_PROXY: address, NODE_USE_ENV_PROXY: '1',
    OBSCURA_PROXY: address, OBSCURA_ALLOW_PRIVATE_NETWORK: '1',
  }
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  let output = ''
  child.stdout.on('data', (data) => { output += data })
  await once(child, 'close')
  const { second, stopped, opened, refused } = JSON.parse(output)
  assert.deepEqual(urls, [])
  assert.match(second, /already runs/u)
  assert.equal(stopped, true)
  assert.deepEqual(opened, { engine: 'browse-tars', fallback: false, value: 'fixture' })
  assert.match(refused, /Chromium did not run/u)
}))

test('a session with its own proxy is refused, and does not connect directly', () => withProxy(async (address) => {
  await assert.rejects(browser.newContext({ proxy: { server: address } }), /proxy of a browser context is not supported/u)
}))

test('fetch uses OBSCURA_PROXY, and --proxy wins', () => withProxy((address, urls) => withProxy(async (other, otherUrls) => {
  const fetchTitle = async (...options) => {
    const child = spawn(binary, ['fetch', 'http://93.184.215.14/', '--timeout', '10', '--eval', 'document.title', ...options],
      { env: { ...process.env, OBSCURA_PROXY: address }, stdio: ['ignore', 'pipe', 'ignore'] })
    let output = ''
    child.stdout.on('data', (data) => { output += data })
    await once(child, 'close')
    return output.trim()
  }
  assert.equal(await fetchTitle(), 'from the proxy')
  assert.deepEqual([urls, otherUrls], [['http://93.184.215.14/'], []])
  assert.equal(await fetchTitle('--proxy', other), 'from the proxy')
  assert.deepEqual([urls.length, otherUrls.length], [1, 1])
})))

test('a damaged state file says what to do, and is kept', async () => {
  const { tokenIn } = await start()
  const state = readFileSync(tokenIn, 'utf8')
  try {
    for (const damaged of ['', '{"pid":', 'null', '{}', JSON.stringify({ ...JSON.parse(state), endpoint: 'x' })]) {
      writeFileSync(tokenIn, damaged)
      for (const action of [start, stop]) {
        await assert.rejects(action(), (error) => error.message.includes(`${tokenIn} is damaged`) && error.message.includes('Then delete the file'), damaged)
      }
      assert.equal(readFileSync(tokenIn, 'utf8'), damaged)
    }
  } finally {
    writeFileSync(tokenIn, state)
    assert.equal((await stop()).stopped, true)
  }
})
