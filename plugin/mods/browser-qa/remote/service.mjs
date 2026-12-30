import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { execFile, spawn } from 'node:child_process'
import { lstat, readdir, readFile, readlink, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual, promisify } from 'node:util'
import { assertListenAllowed } from '../../../skills/audit-sherlock/scripts/listener-bind-guard.mjs'
import { createArtifactDir, sandboxEnv } from '../runtime/sandbox.mjs'

const defaultWorker = join(dirname(fileURLToPath(import.meta.url)), 'worker.mjs')

function boundedInteger(value, name, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${name} must be an integer between 1 and ${maximum}`)
  }
  return value
}

// The same rule as allowedOrigin in ../runtime/index.mjs. The value goes into a launch switch.
function isLoopbackOrigin(value) {
  return typeof value === 'string' && /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(value) && URL.canParse(value) && new URL(value).origin === value
}

function token() {
  return randomBytes(24).toString('base64url')
}

function safeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function parseBearer(header) {
  if (!header) return null
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match?.[1] ?? null
}

async function readJsonBody(request, limit = 4096) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('Request body too large'), { status: 413 })
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 })
  }
}

function json(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(payload))
}

async function awaitWorkerReady(child, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let buffer = ''
  let exitError
  child.once('exit', (code, signal) => {
    exitError = new Error(`Remote browser worker exited (${signal ?? code})`)
  })
  child.stdout.on('data', chunk => { buffer += chunk })
  while (Date.now() < deadline) {
    if (exitError) throw exitError
    const end = buffer.indexOf('\n')
    if (end !== -1) {
      let ready
      try { ready = JSON.parse(buffer.slice(0, end)) } catch { /* the message of this error shows a part of the line */ }
      if (ready?.wsEndpoint) return ready
      throw new Error('Remote browser worker gave no valid answer')
    }
    await delay(10)
  }
  throw new Error('Remote browser worker timed out')
}

// A killed worker cannot close its browser. That browser is the program with a
// Chromium name whose own argument puts its profile in the folder of the session.
async function killBrowser(dir) {
  const argument = `--user-data-dir=${join(dir, 'playwright_chromiumdev_profile-')}`
  if (process.platform === 'win32') {
    // Full paths and a small environment: Windows looks for a bare name in the current folder first.
    const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
    await promisify(execFile)(join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      `$ErrorActionPreference = 'Stop'
$own = '(^|[\\s"])' + [regex]::Escape($env:ARGUMENT)
Get-CimInstance Win32_Process -Filter "Name='chrome-headless-shell.exe' OR Name='headless_shell.exe' OR Name='chrome.exe'" |
  Where-Object { $_.CommandLine -cmatch $own } | ForEach-Object { & $env:TASKKILL /PID $_.ProcessId /T /F }
exit 0`],
    { env: { ...sandboxEnv(process.env), ARGUMENT: argument, TASKKILL: join(system32, 'taskkill.exe') }, windowsHide: true, timeout: 60_000 })
    return
  }
  // shortcut: needs /proc, use ps if macOS must be sure too
  for (const pid of (await readdir('/proc').catch(() => [])).filter(name => /^\d+$/.test(name)).map(Number)) {
    const [program, ...args] = (await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')).split('\0')
    if (pid === 1 || !/^(chrome-headless-shell|headless_shell|chrome)$/.test(basename(program)) || !args.some(arg => arg.startsWith(argument))) continue
    for (const target of [-pid, pid]) {   // Playwright makes the browser the leader of its own group
      try { process.kill(target, 'SIGKILL') } catch { /* it has ended, or it leads no group */ }
    }
  }
}

// Proof that a folder belongs to a session of a service. `space` tells containers apart, where one pid means two processes.
const ownerFile = 'session-owner.json'
async function owner() {
  return { app: 'skillator-remote-browser', host: hostname(), space: await readlink('/proc/self/ns/pid').catch(() => ''), pid: process.pid }
}

async function isEndedSession(dir) {
  try {
    const folder = await lstat(dir)
    if (!folder.isDirectory() || (process.getuid && folder.uid !== process.getuid())) return false
    const { pid, ...found } = JSON.parse(await readFile(join(dir, ownerFile), 'utf8'))
    const { pid: _own, ...expected } = await owner()
    if (!isDeepStrictEqual(found, expected) || !Number.isSafeInteger(pid) || pid < 1) return false
    try { process.kill(pid, 0) } catch (error) { return error.code === 'ESRCH' }
    return false
  } catch {
    return false
  }
}

// The proof goes last, so that a folder that is only partly removed keeps it.
async function removeFolder(dir) {
  const names = await readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error })
  for (const name of names) {
    if (name !== ownerFile) await rm(join(dir, name), { recursive: true, force: true })
  }
  await rm(dir, { recursive: true, force: true })
}

async function cleanUp(dir, closedItself, waitMs, retryMs = waitMs) {
  let queryAt = closedItself ? Infinity : 0   // when to look for the browser (again)
  let failedQueries = 0
  async function attempt() {
    if (Date.now() >= queryAt) {
      queryAt = Infinity
      try {
        await killBrowser(dir)
      } catch (error) {
        queryAt = Date.now() + 5_000
        if (++failedQueries === 1) process.emitWarning(`Remote browser process query failed (${error.killed ? 'time-out' : error.code ?? 'error'}), trying again: ${dir}`)
      }
    }
    try {
      await removeFolder(dir)
    } catch (error) {
      queryAt = Math.min(queryAt, Date.now() + 30_000)   // the browser can still live
      throw error
    }
    // The folder has gone. Only a few more tries for the query, and nobody waits for them.
    if (queryAt !== Infinity && failedQueries < 5) later()
  }
  const later = () => { setTimeout(() => attempt().catch(later), retryMs).unref() }

  // Under load, Windows can hold the files of an ended browser for minutes.
  for (const deadline = Date.now() + waitMs; ;) {
    try {
      return await attempt()
    } catch (error) {
      if (Date.now() >= deadline) {
        process.emitWarning(`Remote browser session folder not removed yet, trying again later: ${error.message}`)
        return later()
      }
      await delay(250)
    }
  }
}

// A service that was killed, or that ended before its last try, leaves folders for the next one.
async function removeEndedSessions(isStopping) {
  const root = tmpdir()
  for (const name of await readdir(root).catch(() => [])) {
    if (isStopping()) return   // the next service does the rest
    const dir = join(root, name)
    if (name.startsWith('skillator-bqa-') && await isEndedSession(dir)) await cleanUp(dir, false, 0, cleanUpWaitMs)
  }
}

const cleanUpWaitMs = 120_000

/** `cleanUpMs`: how long close() waits for the folder to go, and the time between later tries. */
export async function defaultSpawnWorker({ sessionTtlMs, allowedOrigin, workerModule = defaultWorker, cleanUpMs = cleanUpWaitMs }) {
  // The browser profile and all other temporary files of the session go in this folder.
  const dir = await createArtifactDir()
  try {
    await writeFile(join(dir, ownerFile), JSON.stringify(await owner()))
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => {})   // without the proof no later service removes it
    throw error
  }
  const child = spawn(process.execPath, [workerModule], {
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    env: { ...sandboxEnv(process.env), TEMP: dir, TMP: dir, TMPDIR: dir },
    windowsHide: true,
  })
  const ended = once(child, 'exit').catch(() => []).then(([code]) => cleanUp(dir, code === 0, cleanUpMs))

  // The worker closes its browser when the channel closes. A signal cannot ask
  // for that: on Windows, SIGTERM ends a process at once.
  async function close() {
    if (child.connected) child.disconnect()
    const timer = setTimeout(() => child.kill('SIGKILL'), 10_000)
    await ended
    clearTimeout(timer)
  }

  child.stdin.on('error', () => {})   // the worker can end before it reads this
  child.stdin.end(JSON.stringify({ sessionTtlMs, allowedOrigin }))
  child.stdout.setEncoding('utf8')
  child.stdout.resume()
  // The end of what the worker and its browser say, for the operator when the start fails.
  let said = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => {
    said += chunk
    if (said.length > 2000) said = said.slice(-2000).replace(/^\S*/, '')   // half an address would not be hidden below
  })
  child.stderr.unref()   // the browser has this pipe too, and can live longer than the worker
  const ready = await awaitWorkerReady(child, 20_000).catch(async error => {
    await close()
    process.emitWarning(`Remote browser worker did not start: ${error.message}\n${said.trim()}`.replace(/ws:\/\/\S+/g, 'ws://[hidden]'))
    throw error
  })
  return {
    pid: ready.pid ?? child.pid,
    wsEndpoint: ready.wsEndpoint,
    close,
    get exited() {
      return child.exitCode !== null || child.signalCode !== null
    },
  }
}

/**
 * Self-hosted loopback service: one dedicated CDP worker per remote session.
 * Service auth uses a long-lived bearer token; each session receives its own
 * short-lived CDP bearer for GET /v1/sessions/:id/cdp.
 */
export function createRemoteBrowserService({
  authToken,
  listenHost = '127.0.0.1',
  sessionTtlMs = 30_000,
  spawnWorker = defaultSpawnWorker,
  workerModule = defaultWorker,
} = {}) {
  if (typeof authToken !== 'string' || authToken.length < 16) {
    throw new TypeError('authToken must be a string of at least 16 characters')
  }
  assertListenAllowed({ host: listenHost, token: authToken })
  boundedInteger(sessionTtlMs, 'sessionTtlMs', 3_600_000)

  /** @type {Map<string, { sessionToken: string, expiresAt: number, worker: Awaited<ReturnType<typeof defaultSpawnWorker>>, timer: NodeJS.Timeout }>} */
  const sessions = new Map()
  const creating = new Set()
  /** @type {Map<string, Promise<void>>} */
  const ending = new Map()
  let stopping = false
  let http
  let baseUrl = ''

  async function endSession(id) {
    const session = sessions.get(id)
    if (!session) return ending.get(id)
    clearTimeout(session.timer)
    sessions.delete(id)
    const closing = session.worker.close().catch(() => {})
    ending.set(id, closing)
    await closing
    ending.delete(id)
  }

  async function endAll() {
    for (const id of sessions.keys()) void endSession(id)
    await Promise.all(ending.values())
  }

  function scheduleExpiry(id, expiresAt) {
    return setTimeout(() => {
      void endSession(id)
    }, expiresAt - Date.now())   // the start of the worker took a part of the time
  }

  function createSession(allowedOrigin) {
    if (stopping) throw Object.assign(new Error('Service is closing'), { status: 503 })
    const creation = launchSession(allowedOrigin).finally(() => creating.delete(creation))
    creating.add(creation)
    return creation
  }

  async function launchSession(allowedOrigin) {
    const id = token()
    const sessionToken = token()
    const expiresAt = Date.now() + sessionTtlMs
    const worker = await spawnWorker({ sessionTtlMs, allowedOrigin, workerModule })
    const timer = scheduleExpiry(id, expiresAt)
    timer.unref()
    sessions.set(id, { sessionToken, expiresAt, worker, timer })
    return { id, sessionToken, expiresAt, worker }
  }

  function requireServiceAuth(request) {
    const bearer = parseBearer(request.headers.authorization)
    if (!safeEqual(bearer ?? '', authToken)) {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    }
  }

  function requireSessionAuth(request, session) {
    const bearer = parseBearer(request.headers.authorization)
    if (!safeEqual(bearer ?? '', session.sessionToken)) {
      throw Object.assign(new Error('Forbidden'), { status: 403 })
    }
  }

  async function handle(request, response) {
    try {
      const url = new URL(request.url, baseUrl)
      const path = url.pathname

      if (request.method === 'POST' && path === '/v1/sessions') {
        requireServiceAuth(request)
        const body = await readJsonBody(request)
        // A limit under a wrong name must not give a session without a limit.
        if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'allowedOrigin')) {
          throw Object.assign(new Error('The body must be an object with no other key than allowedOrigin'), { status: 400 })
        }
        const { allowedOrigin } = body
        if (allowedOrigin !== undefined && !isLoopbackOrigin(allowedOrigin)) {
          throw Object.assign(new Error('allowedOrigin must be a canonical http://127.0.0.1 origin'), { status: 400 })
        }
        const { id, sessionToken, expiresAt } = await createSession(allowedOrigin)
        if (response.destroyed || request.socket.destroyed) return void await endSession(id)   // nobody can get the answer
        response.once('close', () => { if (!response.writableFinished) void endSession(id) })
        return json(response, 201, {
          id,
          expiresAt,
          allowedOrigin: allowedOrigin ?? null,
          cdp: { url: `${baseUrl}/v1/sessions/${id}/cdp`, token: sessionToken },
        })
      }

      const match = /^\/v1\/sessions\/([^/]+)(?:\/(cdp))?$/.exec(path)
      if (match) {
        const id = match[1]
        if (!match[2] && request.method === 'DELETE') {
          requireServiceAuth(request)
          if (!sessions.has(id) && !ending.has(id)) return json(response, 410, { error: 'Session expired or unknown' })
          await endSession(id)
          response.writeHead(204, { 'cache-control': 'no-store' })
          return response.end()
        }

        const session = sessions.get(id)
        if (!session || session.worker.exited || Date.now() >= session.expiresAt) {
          if (session) void endSession(id)
          return json(response, 410, { error: 'Session expired or unknown' })
        }

        if (match[2] === 'cdp' && request.method === 'GET') {
          requireSessionAuth(request, session)
          return json(response, 200, {
            wsEndpoint: session.worker.wsEndpoint,
            expiresAt: session.expiresAt,
            clientHints: remoteCdpClientHints(session.worker.wsEndpoint),
          })
        }
      }

      json(response, 404, { error: 'Not found' })
    } catch (error) {
      const status = error.status ?? 500
      if (status === 500) {
        json(response, status, { error: 'Remote browser service failed' })
      } else {
        json(response, status, { error: error.message })
      }
    }
  }

  return Object.freeze({
    get activeSessions() { return sessions.size },
    async listen(port = 0) {
      stopping = false
      void removeEndedSessions(() => stopping)
      http = createServer(handle)
      await once(http.listen(port, listenHost), 'listening')
      const address = http.address()
      baseUrl = `http://${listenHost}:${address.port}`
      return baseUrl
    },
    async close() {
      stopping = true
      const stopped = new Promise(resolve => http ? http.close(resolve) : resolve())
      // A connection that still has an answer to give becomes idle only later.
      const idle = setInterval(() => http?.closeIdleConnections(), 50)
      await Promise.allSettled(creating)   // also those whose client has gone
      await endAll()
      await stopped
      clearInterval(idle)
    },
    url: () => baseUrl,
  })
}

/** How common clients attach. The address is a CDP browser WebSocket. */
export function remoteCdpClientHints(wsEndpoint) {
  return {
    playwright: `import { chromium } from 'playwright'; const browser = await chromium.connectOverCDP(${JSON.stringify(wsEndpoint)});`,
    puppeteer: `import puppeteer from 'puppeteer-core'; const browser = await puppeteer.connect({ browserWSEndpoint: ${JSON.stringify(wsEndpoint)} });`,
    wsEndpoint,
  }
}