import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { sandboxEnv, stripInheritedSecrets } from '../runtime/sandbox.mjs'

stripInheritedSecrets()

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '../runtime/package.json'))
const { chromium } = require('playwright')

async function readConfig() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

const { sessionTtlMs = 30_000 } = await readConfig()
let server
let shutdown

async function close(reason) {
  if (shutdown) return shutdown
  shutdown = (async () => {
    clearTimeout(expiry)
    await server?.close().catch(() => {})
    if (reason) process.exitCode = 1
  })()
  return shutdown
}

const expiry = setTimeout(() => close(new Error('remote browser worker expired')), sessionTtlMs)
expiry.unref()

try {
  server = await chromium.launchServer({
    headless: true,
    chromiumSandbox: true,
    host: '127.0.0.1',
    timeout: Math.min(15_000, sessionTtlMs),
    env: sandboxEnv(process.env),
  })
  process.stdout.write(`${JSON.stringify({ wsEndpoint: server.wsEndpoint(), pid: process.pid })}\n`)
} catch (error) {
  console.error(String(error.message).split('\n', 1)[0])
  process.exit(1)
}

process.stdin.resume()
process.stdin.on('end', () => close())
process.on('SIGTERM', () => close())