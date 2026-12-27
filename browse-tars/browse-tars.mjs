#!/usr/bin/env node
// browse-tars: build, start, test and stop the browser in ./source (Obscura, see UPSTREAM.md).
//   node browse-tars.mjs build | start [--allow-private-network] | test | stop
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const benchmark = join(here, '..', 'plugin', 'mods', 'browser-qa', 'benchmark')
const target = resolve(process.env.CARGO_TARGET_DIR || join(here, 'target'))
export const binary = join(target, 'release', process.platform === 'win32' ? 'obscura.exe' : 'obscura')
const runDir = resolve(process.env.BROWSE_TARS_RUN_DIR || join(here, '.run')) // the tests use their own
const stateFile = join(runDir, 'state.json')
const lockFile = join(runDir, 'lock')
const sessions = 20

// Settings and proxies of the calling shell must not change the guards.
const without = (pattern) => Object.fromEntries(Object.entries(process.env).filter(([key]) => !pattern.test(key)))
const cleanEnv = () => without(/^(OBSCURA_|(?:HTTP|HTTPS|ALL|NO)_PROXY$)/iu)

function build() {
  // Cargo can need the proxy of the calling shell.
  const env = { ...without(/^OBSCURA_/iu), CARGO_TARGET_DIR: target, OBSCURA_VERSION: '0.2.8' }
  env.CARGO_BUILD_JOBS ||= '2' // about 1 GB of memory for each job
  const args = ['build', '--release', '--locked', '-p', 'obscura-cli', '--bins', '--features', 'render']
  const { status, error } = spawnSync('cargo', args, { cwd: join(here, 'source'), env, stdio: 'inherit' })
  if (error) throw new Error(`cargo did not start: ${error.message}. Install Rust and the MSVC build tools.`)
  if (status !== 0) throw new Error(`cargo build failed with exit code ${status}`)
  return { binary }
}

// A child that a signal ended keeps exitCode null.
const alive = (child) => child.exitCode === null && child.signalCode === null

/** Start one server on a free loopback port. A new random token guards each server. */
export async function launch({ allowPrivateNetwork = false, directory, detached = false }) {
  if (!existsSync(binary)) throw new Error('browse-tars is not built. Run: node browse-tars/browse-tars.mjs build')
  mkdirSync(directory, { recursive: true })
  const ready = join(directory, 'ready.json')
  const log = join(directory, 'server.log')
  rmSync(ready, { force: true })
  const token = randomBytes(32).toString('hex')
  const args = ['serve', '--host', '127.0.0.1', '--port', '0', '--ready-file', ready]
  if (allowPrivateNetwork) args.push('--allow-private-network')
  const output = openSync(log, 'w')
  const child = spawn(binary, args, {
    detached, windowsHide: true, env: { ...cleanEnv(), OBSCURA_CDP_TOKEN: token }, stdio: ['ignore', 'ignore', output],
  })
  closeSync(output)
  let failure
  child.once('error', (error) => { failure = error })
  for (const end = Date.now() + 15_000; Date.now() < end; await delay(25)) {
    if (failure || !alive(child)) break
    try {
      const { port } = JSON.parse(readFileSync(ready, 'utf8'))
      if (port) return { child, pid: child.pid, endpoint: `http://127.0.0.1:${port}`, token }
    } catch { /* the ready file is not complete yet */ }
  }
  child.kill()
  throw new Error(`browse-tars did not start: ${failure?.message ?? readFileSync(log, 'utf8').trim().slice(-500)}`)
}

const headers = ({ token }) => ({ Authorization: `Bearer ${token}` })

function pidExists(pid) {
  try { return process.kill(pid, 0) } catch (error) { return error.code === 'EPERM' }
}

/** Read the version page. `fetch` can send the token to a proxy of the shell. A new agent (`agent: false`) never does. */
const readVersion = (state) => new Promise((done, fail) => {
  const signal = AbortSignal.timeout(3_000)
  get(`${state.endpoint}/json/version`, { agent: false, headers: headers(state), signal }, (response) => {
    let body = ''
    response.setEncoding('utf8').on('data', (data) => { body += data }).on('error', fail).on('end', () => done(body))
  }).on('error', fail)
})

/** True: our server answers. False: it is gone. A server that is only busy throws, so its state is kept. */
async function answers(state) {
  try {
    return /^browse-tars\//u.test(JSON.parse(await readVersion(state))?.Browser)
  } catch (error) {
    // Another service can have the port after a restart: its answer is not JSON (SyntaxError) or not HTTP (HPE_*).
    if (error instanceof SyntaxError || /^(ECONNREFUSED|HPE_)/u.test(error.code) || !pidExists(state.pid)) return false
    throw new Error(`browse-tars (pid ${state.pid}) does not answer. Its state stays in ${stateFile}`, { cause: error })
  }
}

function readState() {
  if (!existsSync(stateFile)) return null
  const text = readFileSync(stateFile, 'utf8')
  try {
    const state = JSON.parse(text)
    if (Number.isInteger(state.pid) && state.pid > 0 && URL.canParse(state.endpoint) && typeof state.token === 'string') return state
  } catch { /* the message below says what to do */ }
  throw new Error(`${stateFile} is damaged. If an obscura process still runs, stop it. Then delete the file`)
}

/** One start or stop at a time, or the state of one server replaces the other and nothing can stop it. */
async function locked(action) {
  mkdirSync(runDir, { recursive: true })
  try { writeFileSync(lockFile, String(process.pid), { flag: 'wx' }) } catch (error) {
    if (error.code !== 'EEXIST') throw error
    throw new Error(`another start or stop is in progress. If none is, delete ${lockFile}`)
  }
  try { return await action() } finally { rmSync(lockFile, { force: true }) }
}

export const start = (options) => locked(() => startLocked(options))
export const stop = () => locked(stopLocked)

async function startLocked({ allowPrivateNetwork = false } = {}) {
  const running = readState()
  if (running && await answers(running)) throw new Error(`browse-tars already runs at ${running.endpoint} (pid ${running.pid})`)
  const { child, ...state } = await launch({ allowPrivateNetwork, directory: runDir, detached: true })
  try {
    writeFileSync(`${stateFile}.tmp`, JSON.stringify(state), { mode: 0o600 })
    renameSync(`${stateFile}.tmp`, stateFile)
  } catch (error) {
    child.kill() // without the state, stop cannot find this server
    throw error
  }
  child.unref()
  return { endpoint: state.endpoint, pid: state.pid, allowPrivateNetwork, tokenIn: stateFile }
}

async function stopLocked() {
  const state = readState()
  if (!state) return { stopped: false, reason: 'not running' }
  // The pid can belong to another program after a restart. The token proves that it is our server.
  const ours = await answers(state)
  if (ours) {
    process.kill(state.pid)
    for (const end = Date.now() + 5_000; pidExists(state.pid);) {
      if (Date.now() > end) throw new Error(`browse-tars (pid ${state.pid}) did not stop`)
      await delay(50)
    }
  }
  rmSync(stateFile, { force: true })
  return ours ? { stopped: true, pid: state.pid } : { stopped: false, reason: 'the recorded server no longer answers' }
}

function playwright() {
  return createRequire(join(benchmark, 'package.json'))('playwright').chromium
}

/** Connect with the ws address: for an http address, Playwright sends the token to the proxy of the shell. */
export const connect = (server) => playwright().connectOverCDP(`${server.endpoint.replace(/^http/u, 'ws')}/devtools/browser`, { headers: headers(server), timeout: 10_000 })

/**
 * Run `job(browser)` in browse-tars. With `allowPrivateNetwork`, a job that fails there runs once
 * more in Chromium. The result always names the engine, and says why when it is the fallback.
 * The job can run twice, so it must be safe to repeat.
 * Without `allowPrivateNetwork` there is no fallback: Chromium cannot block private addresses,
 * and a page could fail on purpose to get there.
 */
export async function run(job, { allowPrivateNetwork = false } = {}) {
  mkdirSync(runDir, { recursive: true })
  const directory = mkdtempSync(join(runDir, 'job-')) // deleted below, so never a folder of the caller
  let fallbackReason
  let server
  let browser
  try {
    server = await launch({ allowPrivateNetwork, directory })
    browser = await connect(server)
    return { engine: 'browse-tars', fallback: false, value: await job(browser) }
  } catch (error) {
    fallbackReason = error.message.split('\n')[0]
  } finally {
    await browser?.close().catch(() => {})
    if (server && alive(server.child)) {
      const exited = new Promise((done) => server.child.once('exit', done))
      server.child.kill()
      await exited
    }
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
  if (!allowPrivateNetwork) {
    throw new Error(`Failed in browse-tars (${fallbackReason}). Chromium did not run, because it cannot block private addresses`)
  }
  const chromium = await playwright().launch({ headless: true, chromiumSandbox: true })
  try {
    return { engine: 'chromium', fallback: true, fallbackReason, value: await job(chromium) }
  } catch (error) {
    throw new Error(`Failed in browse-tars (${fallbackReason}) and in the Chromium fallback (${error.message.split('\n')[0]})`, { cause: error })
  } finally {
    await chromium.close()
  }
}

function test() {
  const unit = spawnSync(process.execPath, ['--test', join(here, 'browse-tars.test.mjs')], { stdio: 'inherit' })
  if (unit.status !== 0) throw new Error('browse-tars tests failed')
  const { stdout, stderr } = spawnSync(process.execPath,
    [join(benchmark, 'benchmark.mjs'), '--engine', 'obscura', '--obscura', binary, '--sessions', String(sessions)],
    { encoding: 'utf8' })
  let result
  try { result = JSON.parse(stdout).engines.obscura } catch { throw new Error(`benchmark failed: ${stderr}`) }
  if (result.setupError) throw new Error(`benchmark failed: ${result.setupError}`)
  const checks = Object.entries(result.compatibility).map(([name, { passed, firstError }]) => ({ name, passed, firstError }))
  const pass = checks.length === 5 && checks.every(({ passed }) => passed === sessions)
  if (!pass) process.exitCode = 1
  return { pass, sessions, checks, report: JSON.parse(stdout) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2)
  const commands = { build, start: () => start({ allowPrivateNetwork: rest.includes('--allow-private-network') }), test, stop }
  const unknown = rest.filter((arg) => !(command === 'start' && arg === '--allow-private-network'))
  if (!Object.hasOwn(commands, command ?? '') || unknown.length) {
    console.error('usage: node browse-tars.mjs build | start [--allow-private-network] | test | stop')
    process.exit(2)
  }
  try {
    console.log(JSON.stringify(await commands[command](), null, 2))
  } catch (error) {
    console.error(`browse-tars: ${error.message}`)
    process.exitCode = 1
  }
}
