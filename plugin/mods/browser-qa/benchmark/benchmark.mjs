import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { firstAction, otherChecks, startFixture } from './fixtures.mjs'
import { sampleMemory } from './memory.mjs'

const playwrightVersion = '1.65.2'
const obscuraRelease = 'v0.2.8'
const timeoutMs = 5_000
const execute = promisify(execFile)
const host = '127.0.0.1'
const checkNames = ['html', ...Object.keys(otherChecks)]

function integer(name, value, min, max) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`--${name} must be an integer from ${min} to ${max}`)
  }
  return number
}

function readOptions() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean' },
      engine: { type: 'string', default: 'both' },
      obscura: { type: 'string' },
      sessions: { type: 'string', default: '20' },
      concurrency: { type: 'string', default: '4' },
    },
  })
  if (values.help) return null
  if (!['both', 'obscura', 'chromium'].includes(values.engine)) {
    throw new Error('--engine must be both, obscura, or chromium')
  }
  const engines = values.engine === 'both' ? ['chromium', 'obscura'] : [values.engine]
  if (engines.includes('obscura') && !values.obscura) {
    throw new Error(`Pass --obscura <path to the Obscura ${obscuraRelease} executable>`)
  }
  const concurrency = integer('concurrency', values.concurrency, 1, 32)
  const sessions = integer('sessions', values.sessions, concurrency, 1000)
  if (sessions % concurrency) throw new Error('--sessions must be a multiple of --concurrency')
  return { engines, obscura: values.obscura, concurrency, sessions }
}

function summarize(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  const percentile = (fraction) => sorted.length
    ? +sorted[Math.ceil(fraction * sorted.length) - 1].toFixed(2)
    : null
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }
}

const concise = (error) => (error instanceof Error ? error.message : String(error))
  .split('\n')[0].slice(0, 500)

async function inspectObscura(path) {
  const binary = resolve(path)
  const { stdout } = await execute(binary, ['--version'], { timeout: timeoutMs, windowsHide: true })
  const version = stdout.trim()
  if (!/(?:^|\s)v?0\.2\.8(?:\s|$)/u.test(version)) {
    throw new Error(`Expected the ${obscuraRelease} release binary, got ${version || 'no version output'}`)
  }
  const binarySha256 = createHash('sha256').update(await readFile(binary)).digest('hex')
  return { binary, version, binarySha256 }
}

async function awaitPort(child, readyPath, readPort, diagnostics) {
  const deadline = performance.now() + 15_000
  let spawnError
  child.once('error', (error) => { spawnError = error })
  while (performance.now() < deadline) {
    if (spawnError) throw spawnError
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Engine exited before opening CDP (code ${child.exitCode}): ${diagnostics().trim()}`)
    }
    try {
      const port = readPort(await readFile(readyPath, 'utf8'))
      if (Number.isInteger(port) && port > 0 && port < 65_536) return port
    } catch (error) {
      if (!['ENOENT', 'EBUSY'].includes(error.code) && !(error instanceof SyntaxError)) throw error
    }
    await delay(15)
  }
  throw new Error(`CDP startup timed out: ${diagnostics().trim()}`)
}

async function stopEngine(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  const timeout = AbortSignal.timeout(5_000)
  const exited = once(child, 'exit', { signal: timeout })
  child.kill()
  await exited
}

async function withChromium(chromium, run) {
  const boot = performance.now()
  const server = await chromium.launchServer({
    headless: true, chromiumSandbox: true, host, timeout: 15_000,
  })
  try {
    const browser = await chromium.connect(server.wsEndpoint(), { timeout: timeoutMs })
    return await run({
      browser, version: browser.version(), coldConnectMs: +(performance.now() - boot).toFixed(2),
      pid: server.process().pid, protocol: 'Playwright',
    })
  } finally {
    await server.close()
  }
}

async function withObscura(settings, chromium, run) {
  const directory = await mkdtemp(join(tmpdir(), 'skillator-browser-bench-'))
  let child
  try {
    const readyPath = join(directory, 'ready.json')
    const details = await inspectObscura(settings.obscura)
    const args = ['serve', '--host', host, '--port', '0', '--ready-file', readyPath, '--allow-private-network']
    const readPort = (ready) => JSON.parse(ready).port
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
      !/^(OBSCURA_|(?:HTTP|HTTPS|ALL|NO)_PROXY$)/iu.test(key)))
    const boot = performance.now()
    child = spawn(details.binary, args, { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    child.stderr.on('data', (data) => { stderr = (stderr + data).slice(-2_000) })
    const port = await awaitPort(child, readyPath, readPort, () => stderr)
    // With an http address, Playwright sends its first request to the proxy of the shell.
    const browser = await chromium.connectOverCDP(`ws://${host}:${port}/devtools/browser`, { timeout: timeoutMs })
    const coldConnectMs = +(performance.now() - boot).toFixed(2)
    return await run({
      browser, version: details.version, coldConnectMs, pid: child.pid,
      binarySha256: details.binarySha256, protocol: 'CDP',
    })
  } finally {
    try {
      await stopEngine(child)
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}

async function runBatch(browser, origin, count, samples, record, memory) {
  const contexts = []
  try {
    await Promise.all(Array.from({ length: count }, async () => {
      const start = performance.now()
      let page
      try {
        const context = await browser.newContext()
        contexts.push(context)
        context.setDefaultTimeout(timeoutMs)
        page = await context.newPage()
        samples.startup.push(performance.now() - start)
      } catch (error) {
        samples.startupFailures.push(concise(error))
        return
      }
      const actionStart = performance.now()
      try {
        await firstAction(page, origin)
        samples.firstAction.push(performance.now() - actionStart)
        record('html')
      } catch (error) {
        record('html', error)
        return
      }
      for (const [name, check] of Object.entries(otherChecks)) {
        try {
          await check(page, origin)
          record(name)
        } catch (error) {
          record(name, error)
        }
      }
    }))
    await memory.capture()
  } finally {
    const closed = await Promise.allSettled(contexts.map((context) => context.close()))
    samples.closeFailures.push(...closed.filter(({ status }) => status === 'rejected')
      .map(({ reason }) => concise(reason)))
  }
}

async function benchmarkEngine(engine, settings, chromium, origin) {
  const measure = async ({ browser, version, coldConnectMs, pid, binarySha256, protocol }) => {
    const samples = { startup: [], firstAction: [], startupFailures: [], closeFailures: [] }
    const compatibility = Object.fromEntries(checkNames.map((name) =>
      [name, { passed: 0, failed: 0, skipped: 0, firstError: null }]))
    const record = (name, error) => {
      const result = compatibility[name]
      if (error) {
        result.failed++
        result.firstError ??= concise(error)
      } else {
        result.passed++
      }
    }
    const memory = sampleMemory(pid)
    let peakMemory
    try {
      for (let batch = 0; batch < settings.sessions / settings.concurrency; batch++) {
        await runBatch(browser, origin, settings.concurrency, samples, record, memory)
      }
    } finally {
      peakMemory = await memory.stop()
    }
    for (const result of Object.values(compatibility)) {
      result.skipped = settings.sessions - result.passed - result.failed
    }
    return {
      version,
      protocol,
      ...(binarySha256 && { release: obscuraRelease, binarySha256 }),
      coldConnectMs,
      sessionStartup: summarize(samples.startup),
      firstAction: summarize(samples.firstAction),
      startupFailures: { count: samples.startupFailures.length, firstError: samples.startupFailures[0] },
      closeFailures: { count: samples.closeFailures.length, firstError: samples.closeFailures[0] },
      peakMemory,
      compatibility,
    }
  }
  return engine === 'chromium'
    ? withChromium(chromium, measure)
    : withObscura(settings, chromium, measure)
}

async function main() {
  const settings = readOptions()
  if (!settings) {
    console.log('Usage: npm run benchmark -- --obscura <exe> [--engine both|chromium|obscura] [--sessions 20] [--concurrency 4]')
    return
  }
  const require = createRequire(import.meta.url)
  const installed = require('playwright/package.json').version
  if (installed !== playwrightVersion) {
    throw new Error(`Expected playwright ${playwrightVersion}, found ${installed}`)
  }
  const { chromium } = await import('playwright')
  const report = {
    host: {
      platform: platform(), release: release(), arch: arch(), node: process.version,
      cpu: cpus()[0]?.model, logicalCores: cpus().length, memoryBytes: totalmem(),
    },
    configuration: { playwright: installed, concurrency: settings.concurrency, sessions: settings.sessions, timeoutMs },
    engines: {},
  }
  const fixture = await startFixture()
  try {
    for (const engine of settings.engines) {
      try {
        report.engines[engine] = await benchmarkEngine(engine, settings, chromium, fixture.origin)
      } catch (error) {
        report.engines[engine] = { setupError: concise(error) }
        process.exitCode = 1
      }
    }
  } finally {
    await fixture.close()
  }
  console.log(JSON.stringify(report, null, 2))
}

main().catch((error) => {
  console.error(concise(error))
  process.exitCode = 1
})
