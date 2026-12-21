import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { sandboxEnv, stripInheritedSecrets } from '../runtime/sandbox.mjs'

const defaultWorker = join(dirname(fileURLToPath(import.meta.url)), 'worker.mjs')

function boundedInteger(value, name, maximum) {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${name} must be an integer between 1 and ${maximum}`)
  }
  return value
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

async function stopWorker(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = delay(5_000).then(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  })
  await Promise.race([exited, timer])
}

export async function defaultSpawnWorker({ sessionTtlMs, workerModule = defaultWorker }) {
  stripInheritedSecrets()
  const child = spawn(process.execPath, [workerModule], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: sandboxEnv(process.env),
    windowsHide: true,
  })
  child.stdin.write(JSON.stringify({ sessionTtlMs }))
  child.stdin.end()
  child.stdout.setEncoding('utf8')
  child.stdout.resume()
  const ready = await awaitWorkerReady(child, 20_000)
  return {
    pid: ready.pid ?? child.pid,
    wsEndpoint: ready.wsEndpoint,
    async close() {
      await stopWorker(child)
    },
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
  let http
  let baseUrl = ''

  async function endSession(id, reason) {
    const session = sessions.get(id)
    if (!session) return false
    clearTimeout(session.timer)
    sessions.delete(id)
    await session.worker.close().catch(() => {})
    if (reason) return true
    return true
  }

  function scheduleExpiry(id) {
    return setTimeout(() => {
      void endSession(id, 'expired')
    }, sessionTtlMs)
  }

  async function createSession() {
    const id = token()
    const sessionToken = token()
    const expiresAt = Date.now() + sessionTtlMs
    const worker = await spawnWorker({ sessionTtlMs, workerModule })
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
        await readJsonBody(request)
        const { id, sessionToken, expiresAt } = await createSession()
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
          if (session) await endSession(id, 'expired')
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
      await Promise.all([...sessions.keys()].map(id => endSession(id)))
      await new Promise(resolve => http?.close(resolve))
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