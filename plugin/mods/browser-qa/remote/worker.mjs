import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import dns from 'node:dns'
import { Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { keepAllowedEnv, sandboxArgs, sandboxEnv } from '../runtime/sandbox.mjs'

keepAllowedEnv()

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '../runtime/package.json'))
// Playwright knows its Chromium and the arguments for it, and it bundles `ws`. Its public launch does not share the CDP pipe.
const { server: playwright } = require('playwright-core/lib/coreBundle')
const { wsServer: WebSocketServer } = require('playwright-core/lib/utilsBundle')

async function readConfig() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))   // bad input must not start a browser without its limit
}

const { sessionTtlMs = 30_000, allowedOrigin } = await readConfig()

// The exit handler of launch() kills the browser at once. A normal close waits
// for the browser process to go, and Windows can take minutes for that.
const close = () => process.exit()

const maxMessage = 100 * 1024 * 1024   // the limit of Chromium's own debugging port

const expiry = setTimeout(close, sessionTtlMs)
expiry.unref()

// Chromium may connect to the approved address and port only. The last switch
// of a name wins, so the first rule here replaces the one in sandboxArgs.
async function limitArgs() {
  if (!allowedOrigin) return []
  const { hostname, port } = new URL(allowedOrigin)
  const target = `${hostname}:${port || 80}`
  return [...await sandboxArgs(allowedOrigin), `--host-resolver-rules=MAP ${target} ${target}, MAP * ~NOTFOUND`]
}

// A limited worker needs no connection of its own, so it makes none.
function refuseOwnConnections() {
  const refuse = () => { throw new Error('This session is limited to one origin') }
  Socket.prototype.connect = refuse
  dns.lookup = refuse
  dns.promises.lookup = async () => refuse()
}

// CDP goes through a pipe. A debugging port would tell its address to every local process.
async function launch() {
  const { chromium } = playwright.createPlaywright({ sdkLanguage: 'javascript' })
  const { executable, browserArguments } = await chromium._prepareToLaunch({ headless: true, chromiumSandbox: true, args: await limitArgs() }, false)
  const windows = process.platform === 'win32'
  const browser = spawn(executable, browserArguments, {
    stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'],
    detached: !windows,   // the leader of its own group, so that its children end with it
    env: sandboxEnv(process.env),
    windowsHide: true,
  })
  process.once('exit', () => {
    if (!browser.pid || browser.exitCode !== null || browser.signalCode !== null) return
    if (windows) spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', browser.pid, '/T', '/F'], { windowsHide: true })
    else try { process.kill(-browser.pid, 'SIGKILL') } catch { /* it has ended */ }
  })
  // The browser has gone: it crashed, or a client closed it.
  browser.once('error', error => { console.error(error.message); close() })
  browser.once('exit', close)
  browser.stdio[4].once('close', close)
  for (const pipe of [browser.stdio[3], browser.stdio[4]]) pipe.on('error', close)
  return browser
}

// The pipe has one CDP connection. Each client gets its own browser session on
// it, which looks to the client like a connection of its own.
function connectPipe([, , , input, output]) {
  const answers = new Map()   // id on the pipe -> what to do with the answer
  const clients = new Map()   // CDP session -> { socket, root }
  let lastId = 0

  function send(message, answer) {
    answers.set(++lastId, answer)
    input.write(`${JSON.stringify({ ...message, id: lastId })}\0`)
  }
  const call = (method, params) => new Promise((resolve, reject) => {
    send({ method, params }, ({ result, error }) => error ? reject(new Error(error.message)) : resolve(result))
  })

  // A client that does not read must not fill the memory. A close frame would wait behind the rest, so this ends the connection at once.
  function deliver(socket, message) {
    if (socket.bufferedAmount > 2 * maxMessage) socket.terminate()
    else socket.send(JSON.stringify(message))
  }

  function receive(message) {
    if (message.id) {
      answers.get(message.id)?.(message)
      answers.delete(message.id)
      return
    }
    const client = clients.get(message.sessionId)
    if (!client) return
    if (message.method === 'Target.attachedToTarget') clients.set(message.params.sessionId, client)
    if (message.method === 'Target.detachedFromTarget') clients.delete(message.params.sessionId)
    if (message.sessionId === client.root) delete message.sessionId
    deliver(client.socket, message)
  }

  let parts = []
  output.on('data', chunk => {
    for (let end; (end = chunk.indexOf(0)) !== -1; chunk = chunk.subarray(end + 1)) {
      receive(JSON.parse(Buffer.concat([...parts, chunk.subarray(0, end)]).toString('utf8')))
      parts = []
    }
    parts.push(chunk)
  })

  function serve(socket) {
    const attached = call('Target.attachToBrowserTarget').then(({ sessionId }) => {
      clients.set(sessionId, { socket, root: sessionId })
      return sessionId
    })
    attached.catch(() => socket.close(1011))
    socket.on('error', () => {})   // ws closes the socket itself
    socket.on('message', async data => {
      try {
        const message = JSON.parse(data)
        if (!message || typeof message !== 'object' || Array.isArray(message)) throw new TypeError('no object')
        const root = await attached
        send({ ...message, sessionId: message.sessionId ?? root }, answer => {
          deliver(socket, { ...answer, id: message.id, sessionId: message.sessionId })
        })
      } catch {
        socket.close(1007)
      }
    })
    // This also ends the browser contexts that the client made with disposeOnDetach.
    socket.once('close', () => attached.then(async root => {
      for (const [id, client] of clients) if (client.socket === socket) clients.delete(id)
      await call('Target.detachFromTarget', { sessionId: root })
    }).catch(() => {}))
  }
  return { call, serve }
}

if (process.connected === false) process.exit(1)
// The service closes the channel to end the session. It closes too when the service dies.
process.once('disconnect', close)
process.once('SIGTERM', close)

try {
  const { call, serve } = connectPipe((await launch()).stdio)
  await call('Browser.getVersion')   // the browser is up; if not, the service stops waiting
  const path = `/${randomBytes(24).toString('base64url')}`
  const server = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    path,
    maxPayload: maxMessage,
    // Web pages always send an Origin, CDP clients do not. The Host stops a name that an attacker points at 127.0.0.1.
    verifyClient: ({ req }) => req.headers.origin === undefined && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host),
  })
  server.on('connection', serve)
  await once(server, 'listening')
  if (allowedOrigin) refuseOwnConnections()
  process.stdout.write(`${JSON.stringify({ wsEndpoint: `ws://127.0.0.1:${server.address().port}${path}`, pid: process.pid })}\n`)
} catch (error) {
  console.error(String(error.message).split('\n', 1)[0])
  process.exit(1)
}
