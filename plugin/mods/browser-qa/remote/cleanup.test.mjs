import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readlinkSync, symlinkSync } from 'node:fs'
import fsPromises, { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createRemoteBrowserService, defaultSpawnWorker } from './service.mjs'

const authToken = 'test-service-token-32bytes-long!'
const windows = process.platform === 'win32'
const { chromium } = createRequire(new URL('../runtime/package.json', import.meta.url))('playwright')

// Node runs the hooks of t.after in the order of registration, and stops at a failure. Here the last goes first, and all run.
const hooks = new WeakMap()
function later(t, hook) {
  if (!hooks.has(t)) {
    hooks.set(t, [])
    t.after(async () => {
      const errors = []
      for (const next of hooks.get(t).reverse()) { try { await next() } catch (error) { errors.push(error) } }
      if (errors.length) throw new AggregateError(errors, errors[0].message)
    })
  }
  hooks.get(t).push(hook)
}

const alive = pid => { try { return process.kill(pid, 0) } catch { return false } }
async function until(done, ms = 60_000) {
  for (const end = Date.now() + ms; Date.now() < end; await delay(50)) if (await done()) return true
  return false
}

function setEnv(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const old = process.env[name]
    process.env[name] = value
    later(t, () => { if (old === undefined) delete process.env[name]; else process.env[name] = old })
  }
}

// `root` holds the folders of the sessions, `tools` the scripts of the test.
async function folders(t) {
  const base = await mkdtemp(join(tmpdir(), 'skillator-remote-test-'))
  later(t, () => rm(base, { recursive: true, force: true, maxRetries: 10 }))
  const root = join(base, 'temp')
  await mkdir(root)
  setEnv(t, { TEMP: root, TMP: root, TMPDIR: root })
  return { base, root }
}

// Most tests here need no browser: this worker answers, waits, and ends when the channel closes.
async function standIn(base, { before = '', after = '' } = {}) {
  const workerModule = join(base, 'worker.mjs')
  await writeFile(workerModule, `import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
process.once('disconnect', () => process.exit())
${before}
process.stdout.write(JSON.stringify({ wsEndpoint: 'ws://127.0.0.1:9/stand-in', pid: process.pid }) + '\\n')
${after}
setInterval(() => {}, 1000)
`)
  return workerModule
}

async function start(t, options = {}) {
  const { cleanUpMs, ...rest } = options
  const workers = []
  const service = createRemoteBrowserService({
    authToken, sessionTtlMs: 120_000,
    spawnWorker: async given => {
      const worker = await defaultSpawnWorker({ ...given, ...(cleanUpMs ? { cleanUpMs } : {}) })
      workers.push(worker)
      return worker
    },
    ...rest,
  })
  await service.listen(0)
  later(t, async () => { await service.close(); for (const worker of workers) await worker.close() })
  const call = async (path, { method = 'GET', token = authToken, body } = {}) => {
    const response = await fetch(service.url() + path, { method, body, headers: { authorization: `Bearer ${token}` } })
    const text = await response.text()
    return { status: response.status, payload: text ? JSON.parse(text) : null }
  }
  return { service, workers, call, create: body => call('/v1/sessions', { method: 'POST', body }) }
}

function warnings(t) {
  const seen = []
  const add = warning => seen.push(warning.message)
  process.on('warning', add)
  later(t, () => process.off('warning', add))
  return seen
}

// Makes a folder that cannot be removed until release() is called.
async function hold(dir) {
  const inner = join(dir, 'held')
  await mkdir(join(inner, 'deep'), { recursive: true })
  if (!windows) {
    await chmod(inner, 0o500)
    return () => chmod(inner, 0o700).catch(() => {})
  }
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: join(inner, 'deep'), stdio: 'ignore', windowsHide: true })
  await new Promise(resolve => child.once('spawn', resolve))
  return () => { child.kill() }
}
const canHold = windows || process.getuid() !== 0   // root ignores the mode of a folder

test('A299: close waits for a session that is starting, also when its client has gone', async t => {
  const { base, root } = await folders(t)
  const { service, workers } = await start(t, { workerModule: await standIn(base, { before: 'await delay(1500)' }) })
  const request = httpRequest(`${service.url()}/v1/sessions`, { method: 'POST', headers: { authorization: `Bearer ${authToken}` } })
  request.on('error', () => {})
  request.end()
  assert.ok(await until(async () => (await readdir(root)).length))
  request.destroy()
  await delay(100)
  await service.close()
  assert.deepEqual(await readdir(root), [])
  assert.equal(workers.length, 1)
  assert.equal(alive(workers[0].pid), false)
})

test('A299: a session ends when its client goes away before the answer', async t => {
  const { base, root } = await folders(t)
  const { service, workers } = await start(t, { workerModule: await standIn(base, { before: 'await delay(1500)' }) })
  const request = httpRequest(`${service.url()}/v1/sessions`, { method: 'POST', headers: { authorization: `Bearer ${authToken}` } })
  request.on('error', () => {})
  request.end()
  assert.ok(await until(async () => (await readdir(root)).length))
  request.destroy()
  assert.ok(await until(() => workers.length))
  assert.ok(await until(async () => !(await readdir(root)).length, 20_000), 'the folder stays')
  assert.equal(service.activeSessions, 0)
})

test('A299: a folder that cannot be removed in time is removed later, and close does not wait for that', { skip: !canHold }, async t => {
  const { base, root } = await folders(t)
  const seen = warnings(t)
  const { create, service } = await start(t, { cleanUpMs: 500, workerModule: await standIn(base) })
  assert.equal((await create()).status, 201)
  const [name] = await readdir(root)
  const release = await hold(join(root, name))
  later(t, release)
  const begin = Date.now()
  await service.close()
  assert.ok(Date.now() - begin < 20_000)
  assert.ok(await until(() => seen.some(text => /not removed/.test(text)), 2000))
  assert.deepEqual(await readdir(root), [name], 'the control: the folder is still held')
  await release()
  assert.ok(await until(async () => !(await readdir(root)).length, 20_000), 'the folder stays')
})

test('A299: a new service removes only the folders of sessions whose service has ended', async t => {
  const { base, root } = await folders(t)
  const workerModule = await standIn(base)
  // Another service that lives, and one that is killed.
  const script = join(base, 'service.mjs')
  await writeFile(script, `import { createRemoteBrowserService } from ${JSON.stringify(new URL('./service.mjs', import.meta.url).href)}
const service = createRemoteBrowserService({ authToken: '${authToken}', workerModule: process.argv[2], sessionTtlMs: 120000 })
const url = await service.listen(0)
await fetch(url + '/v1/sessions', { method: 'POST', headers: { authorization: 'Bearer ${authToken}' } })
process.send('up')
process.once('message', () => service.close().then(() => process.exit()))
`)
  const names = async () => (await readdir(root)).sort()
  async function other() {
    const before = await names()
    const child = spawn(process.execPath, [script, workerModule], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
    later(t, () => child.kill('SIGKILL'))
    await new Promise(resolve => child.once('message', resolve))
    return { child, name: (await names()).find(name => !before.includes(name)) }
  }
  const lives = await other()
  const ended = await other()
  ended.child.kill('SIGKILL')
  await new Promise(resolve => ended.child.once('exit', resolve))
  assert.ok(existsSync(join(root, ended.name)), 'the control: the ended service leaves its folder')

  // Folders with the same kind of name that are no ended session.
  await mkdir(join(root, 'skillator-bqa-runtime'))
  await writeFile(join(root, 'skillator-bqa-runtime', 'artifact'), 'x')
  const target = join(base, 'target')
  mkdirSync(target)
  await writeFile(join(target, 'keep'), 'x')
  const owner = { app: 'skillator-remote-browser', host: hostname(), space: windows ? '' : readlinkSync('/proc/self/ns/pid'), pid: 2 ** 22 + 1 }
  await writeFile(join(target, 'session-owner.json'), JSON.stringify(owner))
  symlinkSync(target, join(root, 'skillator-bqa-link'), 'junction')
  await mkdir(join(root, 'skillator-bqa-elsewhere'))
  await writeFile(join(root, 'skillator-bqa-elsewhere', 'session-owner.json'), JSON.stringify({ ...owner, host: 'another-computer' }))
  await mkdir(join(root, 'skillator-bqa-broken'))
  await writeFile(join(root, 'skillator-bqa-broken', 'session-owner.json'), '{')
  await mkdir(join(root, 'other-name'))
  await writeFile(join(root, 'other-name', 'session-owner.json'), JSON.stringify(owner))
  const kept = (await names()).filter(name => name !== ended.name)

  await start(t, { workerModule })
  assert.ok(await until(() => !existsSync(join(root, ended.name))), 'the folder of the ended service stays')
  await delay(500)
  assert.deepEqual(await names(), kept)
  assert.ok(existsSync(join(target, 'keep')))
  lives.child.send('close')
  await new Promise(resolve => lives.child.once('exit', resolve))
  assert.ok(!existsSync(join(root, lives.name)))
})

test('A290: close() stops the removal of old folders between two of them', async t => {
  const { base, root } = await folders(t)
  setEnv(t, { SystemRoot: join(base, 'nothing') })   // the process query fails at once: a fast removal, also on Windows
  const seen = warnings(t)
  const owner = { app: 'skillator-remote-browser', host: hostname(), space: windows ? '' : readlinkSync('/proc/self/ns/pid'), pid: 2 ** 22 + 1 }
  const old = async count => {
    for (let i = 0; i < count; i++) {
      const dir = join(root, `skillator-bqa-old${i}`)
      await mkdir(dir)
      await writeFile(join(dir, 'session-owner.json'), JSON.stringify(owner))
    }
  }
  const service = createRemoteBrowserService({ authToken, sessionTtlMs: 120_000 })
  await old(3)
  await service.listen(0)
  assert.ok(await until(async () => !(await readdir(root)).length), 'the control: a service that stays removes them all')
  await service.close()
  await old(100)
  await service.listen(0)
  await service.close()
  await delay(200)   // the folder in work
  const left = (await readdir(root)).length
  assert.ok(left > 0)
  await delay(1000)
  assert.equal((await readdir(root)).length, left)
  assert.ok(seen.every(text => /process query/.test(text)), seen.join())
})

test('A290: a session whose owner file cannot be written leaves no folder', async t => {
  const { base, root } = await folders(t)
  const workerModule = await standIn(base)
  const real = fsPromises.writeFile
  later(t, () => { fsPromises.writeFile = real; syncBuiltinESMExports() })
  fsPromises.writeFile = async () => { throw new Error('disk full') }
  syncBuiltinESMExports()
  await assert.rejects(defaultSpawnWorker({ sessionTtlMs: 120_000, workerModule }), /disk full/)
  assert.deepEqual(await readdir(root), [])
})

test('A299: after a killed worker, only the browser of that session ends', async t => {
  const { base, root } = await folders(t)
  // A copy of Node with the name of the browser, so that this needs no Chromium.
  const browser = join(base, windows ? 'chrome-headless-shell.exe' : 'chrome-headless-shell')
  copyFileSync(process.execPath, browser)
  const { create, workers } = await start(t, { workerModule: await standIn(base) })
  assert.equal((await create()).status, 201)
  const dir = join(root, (await readdir(root))[0])
  const run = async (program, ...args) => {
    const child = spawn(program, ['-e', 'setInterval(() => {}, 1000)', '--', ...args], { stdio: 'ignore', detached: !windows, windowsHide: true })
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
    later(t, () => child.kill('SIGKILL'))
    return child.pid
  }
  const profile = 'playwright_chromiumdev_profile-x'
  const own = await run(browser, `--user-data-dir=${join(dir, profile)}`)
  const strangers = {
    'a program that names a file in the folder': await run(process.execPath, join(dir, 'notes.txt')),
    'a program with the argument of the browser': await run(process.execPath, `--user-data-dir=${join(dir, profile)}`),
    'a longer folder name': await run(process.execPath, `${dir}-other`),
    'the browser of a longer folder name': await run(browser, `--user-data-dir=${join(`${dir}-other`, profile)}`),
    'a browser that opens a file in the folder': await run(browser, join(dir, 'notes.txt')),
  }
  process.kill(workers[0].pid, 'SIGKILL')
  assert.ok(await until(() => !alive(own), 90_000), 'the browser of the session stays')
  assert.ok(await until(() => !existsSync(dir)), 'the folder stays')
  await delay(500)
  assert.deepEqual(Object.keys(strangers).filter(name => !alive(strangers[name])), [])
})

test('A299: a failed process query gives a warning and is tried again', { skip: !windows }, async t => {
  const { base, root } = await folders(t)
  const seen = warnings(t)
  const { create, workers } = await start(t, { cleanUpMs: 1000, workerModule: await standIn(base) })
  assert.equal((await create()).status, 201)
  const browser = join(base, 'chrome-headless-shell.exe')
  copyFileSync(process.execPath, browser)
  const own = spawn(browser, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${join(root, (await readdir(root))[0], 'playwright_chromiumdev_profile-x')}`], { stdio: 'ignore', windowsHide: true })
  later(t, () => own.kill('SIGKILL'))
  const system = process.env.SystemRoot
  process.env.SystemRoot = join(base, 'nothing')
  try {
    process.kill(workers[0].pid, 'SIGKILL')
    assert.ok(await until(() => seen.some(text => /process query/.test(text)), 10_000), 'no warning')
    assert.ok(alive(own.pid), 'the control: the query has not worked yet')
  } finally {
    process.env.SystemRoot = system
  }
  assert.ok(await until(() => !alive(own.pid), 90_000), 'the browser stays')
})

test('A299: a process query that never works does not hold up a DELETE', { skip: !windows }, async t => {
  const { base, root } = await folders(t)
  const seen = warnings(t)
  const { create, call, workers } = await start(t, { workerModule: await standIn(base) })
  const { payload } = await create()
  setEnv(t, { SystemRoot: join(base, 'nothing') })
  process.kill(workers[0].pid, 'SIGKILL')
  const begin = Date.now()
  assert.equal((await call(`/v1/sessions/${payload.id}`, { method: 'DELETE' })).status, 204)
  assert.ok(Date.now() - begin < 20_000)
  assert.deepEqual(await readdir(root), [])
  assert.deepEqual(seen.map(text => /process query failed/.test(text)), [true])
})

test('A299: close does not wait for a connection that has had its answer', async t => {
  const { base } = await folders(t)
  const { create, call, service } = await start(t, { workerModule: await standIn(base, { before: "process.removeAllListeners('disconnect'); process.once('disconnect', () => setTimeout(() => process.exit(), 500))" }) })
  const { payload } = await create()
  const deleted = call(`/v1/sessions/${payload.id}`, { method: 'DELETE' })
  await until(() => !service.activeSessions)
  const begin = Date.now()
  await service.close()
  assert.ok(Date.now() - begin < 2500, `${Date.now() - begin} ms`)
  assert.equal((await deleted).status, 204)
})

test('A299: a session whose worker has ended gives no address, and a second DELETE waits for the first', async t => {
  const { base, root } = await folders(t)
  const { create, call, workers } = await start(t, { workerModule: await standIn(base) })
  const first = await create()
  const cdp = `/v1/sessions/${first.payload.id}/cdp`
  assert.equal((await call(cdp, { token: first.payload.cdp.token })).status, 200)
  process.kill(workers[0].pid, 'SIGKILL')
  assert.ok(await until(() => workers[0].exited))
  assert.equal((await call(cdp, { token: first.payload.cdp.token })).status, 410)

  const second = await create()
  const path = `/v1/sessions/${second.payload.id}`
  const left = []
  const remove = async token => {
    const { status } = await call(path, { method: 'DELETE', token })
    left.push((await readdir(root)).length)
    return status
  }
  await until(async () => (await readdir(root)).length === 1)
  assert.deepEqual(await Promise.all([remove(authToken), remove(authToken)]), [204, 204])
  assert.deepEqual(left, [0, 0])
  assert.equal((await call(path, { method: 'DELETE' })).status, 410)
})

test('A299: a request that can miss its limit is refused, and the answer names the limit', async t => {
  const given = []
  const spawnWorker = async options => { given.push(options.allowedOrigin); return { pid: 1, wsEndpoint: 'ws://127.0.0.1:9/ws', exited: false, async close() {} } }
  const { create } = await start(t, { spawnWorker })
  const limit = 'http://127.0.0.1:3000'
  for (const body of [`{"allowed_origin":"${limit}"}`, `{"allowedorigin":"${limit}"}`, `{"allowedOrigin":"${limit}","x":1}`, `{"__proto__":{"allowedOrigin":"${limit}"}}`, `["${limit}"]`, `"${limit}"`, '5', 'null', 'true', '[]']) {
    assert.equal((await create(body)).status, 400, body)
  }
  assert.deepEqual(given, [])
  for (const [body, applied] of [[undefined, null], ['{}', null], [`{"allowedOrigin":"${limit}"}`, limit]]) {
    const { status, payload } = await create(body)
    assert.equal(status, 201)
    assert.equal(payload.allowedOrigin, applied)
  }
})

test('F256: the operator, not the client, gets the reason of a failed start, without the secret path', async t => {
  const { base, root } = await folders(t)
  const seen = warnings(t)
  const answer = { status: 500, payload: { error: 'Remote browser service failed' } }

  const reason = "console.error('x'.repeat(100_000) + ' the reason ws://127.0.0.1:9/secret-path')"
  const workerModule = await standIn(base, { before: `${reason}; process.exit(1)` })
  const { create } = await start(t, { workerModule })
  assert.deepEqual(await create(), answer)
  assert.ok(await until(() => seen.length, 5000), 'no warning')
  assert.match(seen[0], /did not start.*exited \(1\)[^]*the reason/)
  assert.ok(seen[0].length < 5000)
  assert.doesNotMatch(seen[0], /secret-path/)

  // An address that the length limit cuts in two has no ws:// any more.
  await standIn(base, { before: "console.error('ws://127.0.0.1:9/' + 'secret-path'.repeat(10) + ' ' + 'y'.repeat(1950)); process.exit(1)" })
  assert.deepEqual(await create(), answer)
  assert.ok(await until(() => seen.length > 1, 5000), 'no warning for the long text')
  assert.match(seen[1], /yyy/)
  assert.doesNotMatch(seen[1], /secret|path/)

  await writeFile(workerModule, `process.stdout.write('{"wsEndpoint":"ws://127.0.0.1:9/secret-path"x\\n'); setInterval(() => {}, 1000); process.once('disconnect', () => process.exit())`)
  assert.deepEqual(await create(), answer)
  assert.ok(await until(() => seen.length > 2, 5000), 'no warning for a broken answer')
  assert.doesNotMatch(seen[2], /secret|path/)

  // The real worker, on a computer without the browser.
  setEnv(t, { PLAYWRIGHT_BROWSERS_PATH: join(base, 'no-browsers') })
  const real = await start(t)
  assert.deepEqual(await real.create(), answer)
  assert.ok(await until(() => seen.length > 3, 5000), 'no warning of the real worker')
  assert.match(seen[3], /Executable doesn't exist/)
  assert.deepEqual(await readdir(root), [])
})

test('A299: a worker ends when its browser has gone', async t => {
  const { root } = await folders(t)
  const { create, workers } = await start(t)
  assert.equal((await create()).status, 201)
  const browser = await chromium.connectOverCDP(workers[0].wsEndpoint)
  const cdp = await browser.newBrowserCDPSession()
  await cdp.send('Browser.close').catch(() => {})
  // Windows can take minutes to let an ended browser go, and until then Playwright does not see the end.
  assert.ok(await until(() => workers[0].exited, windows ? 110_000 : 15_000), 'the worker stays')
  assert.ok(await until(async () => !(await readdir(root)).length, 60_000), 'the folder stays')
})
