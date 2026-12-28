import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { execFile, spawn } from 'node:child_process'
import { readdir, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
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
    const line = buffer.split('\n')[0]
    if (line) {
      const ready = JSON.parse(line)
      if (ready?.wsEndpoint) return ready
    }
    await delay(10)
  }
  throw new Error('Remote browser worker timed out')
}

// A killed worker cannot close its browser. The command line of that browser
// names the folder of the session, so no other browser can match.
async function killBrowser(dir) {
  if (process.platform === 'win32') {
    // Full paths and a small environment: Windows looks for a bare name in the current folder first.
    const system32 = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
    await promisify(execFile)(join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:SESSION_DIR) } | ForEach-Object { & $env:TASKKILL /PID $_.ProcessId /T /F }; exit 0'],
    { env: { ...sandboxEnv(process.env), SESSION_DIR: dir, TASKKILL: join(system32, 'taskkill.exe') }, windowsHide: true, timeout: 30_000 })
    return
  }
  // shortcut: needs /proc, use ps if macOS must be sure too
  for (const pid of (await readdir('/proc')).filter(name => /^\d+$/.test(name))) {
    const command = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')
    if (command.includes(dir)) {
      try { process.kill(Number(pid), 'SIGKILL') } catch { /* it has ended */ }
    }
  }
}

async function cleanUp(dir, closedItself) {
  if (!closedItself) await killBrowser(dir).catch(() => {})
  // Under load, Windows can hold the files of an ended browser for a minute or more: try for two.
  // The maxRetries of rm is no limit, because it counts again at each folder level.
  const deadline = Date.now() + 120_000
  for (;;) {
    try {
      return await rm(dir, { recursive: true, force: true })
    } catch (error) {
      if (Date.now() >= deadline) return process.emitWarning(`Remote browser session folder not removed: ${error.message}`)
      await delay(250)
    }
  }
}

export async function defaultSpawnWorker({ sessionTtlMs, allowedOrigin, workerModule = defaultWorker }) {
  // The browser profile and all other temporary files of the session go in this folder.
  const dir = await createArtifactDir()
  const child = spawn(process.execPath, [workerModule], {
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
    env: { ...sandboxEnv(process.env), TEMP: dir, TMP: dir, TMPDIR: dir },
    windowsHide: true,
  })
  const ended = once(child, 'exit').catch(() => []).then(([code]) => cleanUp(dir, code === 0))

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
  const ready = await awaitWorkerReady(child, 20_000).catch(async error => {
    await close()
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
  boundedInteger(sessionTtlMs, 'sessionTtlMs', 3_600_000)

  /** @type {Map<string, { sessionToken: string, expiresAt: number, worker: Awaited<ReturnType<typeof defaultSpawnWorker>>, timer: NodeJS.Timeout }>} */
  const sessions = new Map()
  const ending = new Set()
  let http
  let baseUrl = ''

  async function endSession(id) {
    const session = sessions.get(id)
    if (!session) return
    clearTimeout(session.timer)
    sessions.delete(id)
    const closing = session.worker.close().catch(() => {})
    ending.add(closing)
    await closing
    ending.delete(closing)
  }

  async function endAll() {
    for (const id of sessions.keys()) void endSession(id)
    await Promise.all(ending)
  }

  function scheduleExpiry(id) {
    return setTimeout(() => {
      void endSession(id)
    }, sessionTtlMs)
  }

  async function createSession(allowedOrigin) {
    const id = token()
    const sessionToken = token()
    const expiresAt = Date.now() + sessionTtlMs
    const worker = await spawnWorker({ sessionTtlMs, allowedOrigin, workerModule })
    const timer = scheduleExpiry(id)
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
        const { allowedOrigin } = await readJsonBody(request) ?? {}
        if (allowedOrigin !== undefined && !isLoopbackOrigin(allowedOrigin)) {
          throw Object.assign(new Error('allowedOrigin must be a canonical http://127.0.0.1 origin'), { status: 400 })
        }
        const { id, sessionToken, expiresAt } = await createSession(allowedOrigin)
        return json(response, 201, {
          id,
          expiresAt,
          cdp: { url: `${baseUrl}/v1/sessions/${id}/cdp`, token: sessionToken },
        })
      }

      const match = /^\/v1\/sessions\/([^/]+)(?:\/(cdp))?$/.exec(path)
      if (match) {
        const id = match[1]
        const session = sessions.get(id)
        if (!session || Date.now() >= session.expiresAt) {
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

        if (!match[2] && request.method === 'DELETE') {
          requireServiceAuth(request)
          await endSession(id)
          response.writeHead(204, { 'cache-control': 'no-store' })
          return response.end()
        }
      }

      json(response, 404, { error: 'Not found' })
    } catch (error) {
      const status = error.status ?? 500
      if (status >= 500) {
        json(response, status, { error: 'Remote browser service failed' })
      } else {
        json(response, status, { error: error.message })
      }
    }
  }

  return Object.freeze({
    get activeSessions() { return sessions.size },
    async listen(port = 0) {
      http = createServer(handle)
      await once(http.listen(port, listenHost), 'listening')
      const address = http.address()
      baseUrl = `http://${listenHost}:${address.port}`
      return baseUrl
    },
    async close() {
      await endAll()
      await new Promise(resolve => http?.close(resolve))
      await endAll()   // a session whose creation was in progress
    },
    url: () => baseUrl,
  })
}

/** Document how common clients attach; Puppeteer needs the Playwright ws URL unchanged today. */
export function remoteCdpClientHints(wsEndpoint) {
  return {
    playwright: `import { chromium } from 'playwright'; const browser = await chromium.connect(${JSON.stringify(wsEndpoint)});`,
    puppeteerStub: 'Use the wsEndpoint value as browserWSEndpoint when your Puppeteer build accepts Playwright CDP URLs.',
    wsEndpoint,
  }
}