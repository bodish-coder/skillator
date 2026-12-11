#!/usr/bin/env node
// F268: persist Codex hook trust for skillator-owned hooks via app-server RPCs.
// Codex remains the only hash authority (currentHash). Never forge trusted_hash.
// A268: --all-homes trusts every Codex profile (.codex, .codex-*, profiles file), not only $CODEX_HOME.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { StringDecoder } from 'node:string_decoder'

const SKILLATOR_RE = /skillator|usage-watch|session-owner|team-hook|self-update/i
const DEFAULT_TIMEOUT_MS = 20_000
const CLIENT = { name: 'skillator_codex_trust_hooks', title: 'Skillator Codex trust hooks', version: '1' }

export function hookCommand(hook) {
  if (!hook || typeof hook !== 'object') return ''
  const handler = hook.handler && typeof hook.handler === 'object' ? hook.handler : hook
  if (typeof handler.command === 'string') return handler.command
  if (typeof hook.command === 'string') return hook.command
  return ''
}

export function isSkillatorHook(hook) {
  if (!hook || typeof hook !== 'object') return false
  const pluginId = String(hook.pluginId ?? hook.plugin_id ?? '')
  const sourcePath = String(hook.sourcePath ?? hook.source_path ?? '')
  const command = hookCommand(hook)
  return SKILLATOR_RE.test(`${pluginId}\n${sourcePath}\n${command}`)
}

export function flattenHooks(listResult) {
  const data = listResult?.data ?? listResult?.hooks ?? listResult
  const rows = Array.isArray(data) ? data : []
  const out = []
  for (const row of rows) {
    const hooks = Array.isArray(row?.hooks) ? row.hooks : (Array.isArray(row) ? [] : [])
    if (Array.isArray(row?.hooks)) {
      for (const hook of hooks) out.push(hook)
    } else if (row && typeof row === 'object' && (row.key || row.currentHash || row.current_hash)) {
      out.push(row)
    }
  }
  if (!out.length && Array.isArray(listResult?.hooks)) {
    for (const hook of listResult.hooks) out.push(hook)
  }
  return out
}

export function selectSkillatorHooks(listResult) {
  const selected = []
  const skipped = []
  for (const hook of flattenHooks(listResult)) {
    const key = String(hook.key ?? '')
    const hash = String(hook.currentHash ?? hook.current_hash ?? '')
    if (!key || !hash) { skipped.push(hook); continue }
    if (isSkillatorHook(hook)) selected.push({ key, hash, hook })
    else skipped.push(hook)
  }
  return { selected, skipped }
}

export function trustStatus(hook) {
  return String(hook.trustStatus ?? hook.trust_status ?? '').toLowerCase()
}

function rpcErrorMessage(error) {
  if (!error) return ''
  if (typeof error === 'string') return error
  return String(error.message ?? error.data ?? JSON.stringify(error))
}

function isUnsupportedHooksApi(error) {
  const text = rpcErrorMessage(error).toLowerCase()
  return error?.code === -32601 || /method not found|unknown method|hooks\/list|not supported/.test(text)
}

class AppServer {
  constructor(child, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.child = child
    this.timeoutMs = timeoutMs
    this.nextId = 1
    this.pending = new Map()
    this.buffer = ''
    this.decoder = new StringDecoder('utf8')
    this.closed = new Promise(resolve => {
      child.once('exit', (code, signal) => resolve({ code, signal }))
      child.once('error', err => resolve({ code: -1, signal: null, error: err }))
    })
    child.stdout.on('data', chunk => this.#onData(chunk))
    child.stderr?.resume?.()
  }

  #onData(chunk) {
    this.buffer += this.decoder.write(chunk)
    for (;;) {
      const nl = this.buffer.indexOf('\n')
      if (nl < 0) break
      const line = this.buffer.slice(0, nl).trim()
      this.buffer = this.buffer.slice(nl + 1)
      if (!line) continue
      let message
      try { message = JSON.parse(line) } catch { continue }
      if (message?.id == null || !this.pending.has(message.id)) continue
      const pending = this.pending.get(message.id)
      this.pending.delete(message.id)
      clearTimeout(pending.timer)
      if (message.error) pending.reject(Object.assign(new Error(rpcErrorMessage(message.error) || 'RPC error'), { rpc: message.error }))
      else pending.resolve(message.result)
    }
  }

  request(method, params) {
    const id = this.nextId++
    const payload = { jsonrpc: '2.0', id, method, params }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`timeout waiting for ${method}`))
      }, this.timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.child.stdin.write(JSON.stringify(payload) + '\n')
      } catch (error) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(error)
      }
    })
  }

  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  }

  async close() {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('app-server closed'))
    }
    this.pending.clear()
    try { this.child.stdin.end() } catch {}
    const force = setTimeout(() => {
      try { this.child.kill() } catch {}
    }, 1500)
    await this.closed
    clearTimeout(force)
  }
}

export function resolveCodexBinary(env = process.env) {
  if (env.SKILLATOR_CODEX_BIN) return env.SKILLATOR_CODEX_BIN
  return process.platform === 'win32' ? 'codex.cmd' : 'codex'
}

export function spawnAppServer(bin, env, cwd = process.cwd()) {
  const listen = ['app-server', '--listen', 'stdio://']
  const opts = { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  if (/\.m?js$/i.test(bin)) return spawn(process.execPath, [bin, ...listen], opts)
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    return spawn(bin, listen, { ...opts, shell: true })
  }
  return spawn(bin, listen, opts)
}

export async function withAppServer(bin, env, fn, { timeoutMs = DEFAULT_TIMEOUT_MS, cwd = process.cwd() } = {}) {
  const child = spawnAppServer(bin, env, cwd)
  const server = new AppServer(child, { timeoutMs })
  try {
    await server.request('initialize', { clientInfo: CLIENT, capabilities: {} })
    server.notify('initialized', {})
    return await fn(server)
  } finally {
    await server.close()
  }
}

export async function grantTrust(server, { cwd = process.cwd() } = {}) {
  let listed
  try {
    listed = await server.request('hooks/list', { cwds: [cwd] })
  } catch (error) {
    if (isUnsupportedHooksApi(error.rpc ?? error)) {
      return { status: 'unsupported', message: 'Codex hooks/list unavailable — approve skillator hooks via interactive /hooks', selected: [], wrote: 0 }
    }
    throw error
  }

  const { selected, skipped } = selectSkillatorHooks(listed)
  if (!selected.length) {
    return { status: 'none', message: 'no skillator hooks discovered', selected, skipped, wrote: 0 }
  }

  const grant = selected
  const edits = grant.map(s => ({
    keyPath: `hooks.state.${JSON.stringify(s.key)}.trusted_hash`,
    mergeStrategy: 'replace',
    value: s.hash,
  }))
  await server.request('config/batchWrite', {
    edits,
    reloadUserConfig: true,
    reload_user_config: true,
  })

  let verified
  try {
    verified = await server.request('hooks/list', { cwds: [cwd] })
  } catch (error) {
    return { status: 'wrote-unverified', message: `wrote ${grant.length} trust entr${grant.length === 1 ? 'y' : 'ies'}; re-list failed: ${error.message}`, selected: grant, skipped, wrote: grant.length }
  }

  const after = selectSkillatorHooks(verified).selected
  const untrusted = after.filter(s => trustStatus(s.hook) !== 'trusted')
  if (untrusted.length) {
    return {
      status: 'verify-failed',
      message: `wrote trust but ${untrusted.length} skillator hook(s) still untrusted — approve via /hooks`,
      selected: grant,
      skipped,
      wrote: grant.length,
      untrusted: untrusted.map(s => s.key),
    }
  }

  return {
    status: 'trusted',
    message: `trusted ${grant.length} skillator hook(s)`,
    selected: grant,
    skipped,
    wrote: grant.length,
  }
}

export async function runTrust({ bin = resolveCodexBinary(), env = process.env, cwd = process.cwd(), timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return withAppServer(bin, env, server => grantTrust(server, { cwd }), { timeoutMs, cwd })
}

/** Codex profile roots that may hold marketplace plugins / hooks.state (A268). */
export function discoverCodexHomes(env = process.env, userHome = env.USERPROFILE || env.HOME || homedir()) {
  const homes = []
  const seen = new Set()
  const add = (raw) => {
    if (!raw || typeof raw !== 'string') return
    const trimmed = raw.trim().replace(/^["']|["']$/g, '')
    if (!trimmed || trimmed === '-') return
    let abs
    try { abs = resolve(trimmed) } catch { return }
    const key = process.platform === 'win32' ? abs.toLowerCase() : abs
    if (seen.has(key)) return
    if (!existsSync(join(abs, 'config.toml')) && !existsSync(join(abs, 'plugins'))) return
    seen.add(key)
    homes.push(abs)
  }
  if (env.CODEX_HOME) add(env.CODEX_HOME)
  add(join(userHome, '.codex'))
  try {
    for (const ent of readdirSync(userHome, { withFileTypes: true })) {
      if (ent.isDirectory() && /^\.codex-/i.test(ent.name)) add(join(userHome, ent.name))
    }
  } catch { /* no home listing */ }
  const profiles = join(userHome, '.skillator', 'profiles')
  if (existsSync(profiles)) {
    try {
      for (const line of readFileSync(profiles, 'utf8').split(/\r?\n/)) {
        const t = line.trim()
        if (!t || t.startsWith('#')) continue
        const parts = t.split(/\s+/)
        // name cli path | - cli path
        if (parts.length >= 3 && parts[1] === 'codex') add(parts[2])
        else if (parts.length >= 2 && parts[0] === 'codex') add(parts[1])
      }
    } catch { /* ignore */ }
  }
  return homes
}

export async function runTrustAllHomes({ bin = resolveCodexBinary(), env = process.env, cwd = process.cwd(), timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const homes = discoverCodexHomes(env)
  if (!homes.length) {
    return [{ status: 'none', message: 'no Codex homes found', selected: [], skipped: [], wrote: 0, home: null }]
  }
  const results = []
  for (const home of homes) {
    const homeEnv = { ...env, CODEX_HOME: home }
    try {
      const result = await runTrust({ bin, env: homeEnv, cwd, timeoutMs })
      results.push({ ...result, home })
    } catch (error) {
      results.push({ status: 'error', message: error.message || String(error), selected: [], skipped: [], wrote: 0, home })
    }
  }
  return results
}

function printResult(result) {
  const prefix = result.home ? `codex-trust-hooks [${result.home}]:` : 'codex-trust-hooks:'
  console.log(`${prefix} ${result.message}`)
  if (result.selected?.length) {
    for (const s of result.selected) console.log(`  + ${s.key}`)
  }
  if (result.skipped?.length) {
    console.log(`  (left ${result.skipped.length} non-skillator hook(s) alone)`)
  }
}

function printRestartNote() {
  console.log('note: restart any live Codex session so it loads the new trust (in-memory approvals stay stale).')
}

async function selftest() {
  const root = mkdtempSync(join(tmpdir(), 'skillator-codex-trust-'))
  mkdirSync(root, { recursive: true })
  const stubPath = join(root, 'stub-app-server.mjs')
  const logPath = join(root, 'writes.json')

  writeFileSync(stubPath, `#!/usr/bin/env node
import { createWriteStream } from 'node:fs'
import readline from 'node:readline'
const log = process.env.SKILLATOR_TRUST_LOG
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
const hooks = [
  { key: 'stop:0:0', event_name: 'Stop', plugin_id: 'skillator@skillator', command: 'node usage-watch.mjs gate', current_hash: 'hash-skill-1', trust_status: 'untrusted' },
  { key: 'session_start:0:0', eventName: 'SessionStart', pluginId: 'other@marketplace', handler: { type: 'command', command: 'echo other' }, currentHash: 'hash-other', trustStatus: 'untrusted' },
  { key: 'user_prompt_submit:0:0', sourcePath: 'C:/users/me/.codex/hooks.json', handler: { command: 'powershell -File C:/mine/hook.ps1' }, currentHash: 'hash-user', trustStatus: 'untrusted' },
]
let phase = 'first'
for await (const line of readline.createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line)
  const { id, method, params } = msg
  if (method === 'initialize') { send({ id, result: {} }); continue }
  if (method === 'initialized') continue
  if (method === 'hooks/list') {
    const data = [{ cwd: (params?.cwds || ['.'])[0], hooks: hooks.map(h => ({ ...h })) }]
    if (phase === 'second') {
      for (const row of data[0].hooks) {
        if (/skillator|usage-watch/i.test(JSON.stringify(row))) {
          row.trust_status = 'trusted'
          row.trustStatus = 'trusted'
          row.trusted_hash = row.current_hash || row.currentHash
        }
      }
    }
    send({ id, result: { data } })
    continue
  }
  if (method === 'config/batchWrite') {
    const edits = params?.edits
    if (!Array.isArray(edits)) {
      send({ id, error: { code: -32600, message: 'Invalid request: missing field edits' } })
      continue
    }
  const skillRe = /skillator|usage-watch|session-owner|team-hook|self-update/i
    for (const edit of edits) {
      const kp = String(edit?.keyPath ?? '')
      const m = kp.match(/^hooks\\.state\\.(.+)\\.trusted_hash$/)
      if (!m) {
        send({ id, error: { code: -32000, message: 'invalid keyPath' } })
        continue
      }
      let hookKey
      try { hookKey = JSON.parse(m[1]) } catch {
        send({ id, error: { code: -32000, message: 'invalid keyPath' } })
        continue
      }
      const hook = hooks.find(h => h.key === hookKey)
      if (!hook || !skillRe.test(JSON.stringify(hook))) {
        send({ id, error: { code: -32000, message: 'refused foreign hook trust' } })
        continue
      }
    }
    if (log) createWriteStream(log, { flags: 'a' }).end(JSON.stringify({ edits }) + '\\n')
    phase = 'second'
    send({ id, result: { ok: true } })
    continue
  }
  send({ id, error: { code: -32601, message: 'Method not found' } })
}
`, 'utf8')

  const env = {
    ...process.env,
    SKILLATOR_CODEX_BIN: stubPath,
    SKILLATOR_TRUST_LOG: logPath,
  }

  const ok = await runTrust({ bin: stubPath, env, cwd: root })
  if (ok.status !== 'trusted' || ok.wrote !== 1 || ok.selected[0].key !== 'stop:0:0') {
    throw new Error(`grant failed: ${JSON.stringify(ok)}`)
  }
  if (ok.skipped.length !== 2) throw new Error(`expected 2 skipped, got ${ok.skipped.length}`)

  // Unsupported path
  writeFileSync(stubPath, `#!/usr/bin/env node
import readline from 'node:readline'
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
for await (const line of readline.createInterface({ input: process.stdin })) {
  const msg = JSON.parse(line)
  if (msg.method === 'initialize') { send({ id: msg.id, result: {} }); continue }
  if (msg.method === 'initialized') continue
  send({ id: msg.id, error: { code: -32601, message: 'Method not found: hooks/list' } })
}
`, 'utf8')
  const unsupported = await runTrust({ bin: stubPath, env, cwd: root })
  if (unsupported.status !== 'unsupported') throw new Error(`unsupported failed: ${JSON.stringify(unsupported)}`)

  // Unit: matcher
  if (!isSkillatorHook({ plugin_id: 'skillator@x', key: 'a', current_hash: 'h' })) throw new Error('plugin match')
  if (!isSkillatorHook({ handler: { command: 'usage-watch.ps1 -Mode gate' }, key: 'a', currentHash: 'h' })) throw new Error('command match')
  if (isSkillatorHook({ pluginId: 'loom@loom', handler: { command: 'echo hi' }, key: 'a', currentHash: 'h' })) throw new Error('foreign match')

  // A268: discoverCodexHomes finds .codex, .codex-*, and profiles lines
  const fakeHome = join(root, 'home')
  mkdirSync(join(fakeHome, '.codex'), { recursive: true })
  writeFileSync(join(fakeHome, '.codex', 'config.toml'), '# stub\n')
  mkdirSync(join(fakeHome, '.codex-bodish', 'plugins'), { recursive: true })
  mkdirSync(join(fakeHome, '.skillator'), { recursive: true })
  writeFileSync(join(fakeHome, '.skillator', 'profiles'), 'work codex ' + join(fakeHome, '.codex-work') + '\n')
  mkdirSync(join(fakeHome, '.codex-work'), { recursive: true })
  writeFileSync(join(fakeHome, '.codex-work', 'config.toml'), '# stub\n')
  const found = discoverCodexHomes({}, fakeHome)
  if (found.length !== 3) throw new Error(`discoverCodexHomes expected 3, got ${found.length}: ${found.join('|')}`)
  if (!found.some(h => /[\\/]\.codex$/i.test(h))) throw new Error('missing .codex')
  if (!found.some(h => /[\\/]\.codex-bodish$/i.test(h))) throw new Error('missing .codex-bodish')
  if (!found.some(h => /[\\/]\.codex-work$/i.test(h))) throw new Error('missing profiles .codex-work')

  console.log('ok')
}

async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--selftest') || argv.includes('selftest')) {
    await selftest()
    return 0
  }
  const allHomes = argv.includes('--all-homes') || argv.includes('all-homes')
  try {
    if (allHomes) {
      const results = await runTrustAllHomes()
      let worst = 0
      for (const result of results) {
        printResult(result)
        if (result.status === 'verify-failed' || result.status === 'error') worst = 1
      }
      printRestartNote()
      return worst
    }
    const result = await runTrust()
    printResult(result)
    printRestartNote()
    if (result.status === 'verify-failed') return 1
    return 0
  } catch (error) {
    if (/ENOENT|not found|spawn/i.test(String(error.message)) || error.code === 'ENOENT') {
      console.log('codex-trust-hooks: codex not on PATH — skip; approve via /hooks after install')
      return 0
    }
    console.error(`codex-trust-hooks: ${error.message}`)
    return 1
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  main().then(code => process.exit(code), err => { console.error(err); process.exit(1) })
}
