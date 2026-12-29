import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import dns from 'node:dns'
import { Socket } from 'node:net'
import { dirname, join } from 'node:path'
import { keepAllowedEnv, sandboxArgs, sandboxEnv } from '../runtime/sandbox.mjs'

keepAllowedEnv()

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '../runtime/package.json'))
const { chromium } = require('playwright')

async function readConfig() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  if (!chunks.length) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))   // bad input must not start a browser without its limit
}

const { sessionTtlMs = 30_000, allowedOrigin } = await readConfig()

// On exit, Playwright kills its browser at once, also during a launch. A normal
// close waits for the browser process to go, and Windows can take minutes for that.
const close = () => process.exit()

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

// Playwright sends the requests of context.request from this process, not from
// Chromium. A limited worker needs no connection of its own, so it makes none.
function refuseOwnConnections() {
  const refuse = () => { throw new Error('This session is limited to one origin') }
  Socket.prototype.connect = refuse
  dns.lookup = refuse
  dns.promises.lookup = async () => refuse()
}

if (process.connected === false) process.exit(1)
// The service closes the channel to end the session. It closes too when the service dies.
process.once('disconnect', close)
process.once('SIGTERM', close)

try {
  const server = await chromium.launchServer({
    headless: true,
    chromiumSandbox: true,
    host: '127.0.0.1',
    timeout: Math.min(15_000, sessionTtlMs),
    env: sandboxEnv(process.env),
    args: await limitArgs(),
  })
  server.once('close', close)   // the browser has gone: it crashed, or a client closed it
  if (allowedOrigin) refuseOwnConnections()
  process.stdout.write(`${JSON.stringify({ wsEndpoint: server.wsEndpoint(), pid: process.pid })}\n`)
} catch (error) {
  console.error(String(error.message).split('\n', 1)[0])
  process.exit(1)
}
