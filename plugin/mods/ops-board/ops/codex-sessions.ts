import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { MAX_CODEX_PROMPT_LENGTH } from './codex-contract'
import type { CodexSessionView } from './codex-contract'

export { MAX_CODEX_PROMPT_LENGTH } from './codex-contract'
export type { CodexSessionView } from './codex-contract'
const MAX_SESSIONS = 8
const MAX_OUTPUT = 4096
const MAX_LINE = 1024 * 1024
const REQUEST_TIMEOUT = 30_000
const CHILD_ENV = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC',
  'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP',
  'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM',
  'CODEX_HOME', 'OPENAI_API_KEY', 'CODEX_API_KEY',
])

export function codexEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source).filter(([key, value]) =>
    value !== undefined && CHILD_ENV.has(key.toUpperCase())))
}

type Message = { id?: number | string; method?: string; params?: any; result?: any; error?: { code?: number; message?: string } }
type Pending = { resolve: (result: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }
type Session = {
  view: CodexSessionView
  child?: ChildProcessWithoutNullStreams
  sequence: number
  pending: Map<number, Pending>
  threadId?: string
  turnId?: string
  startingTurn?: Message[]
  sending: boolean
  stopping: boolean
  requestNotice: string
}

function display(value: unknown, limit = MAX_OUTPUT): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(-limit)
    : ''
}

function stopChild(child: ChildProcessWithoutNullStreams): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return Promise.resolve()
  child.stdin.end()
  const pid = child.pid
  return new Promise(resolve => {
    const interrupt = setTimeout(() => {
      if (process.platform === 'win32') {
        const envRoot = process.env.SystemRoot
        const root = envRoot && /^[A-Za-z]:[\\/]/.test(envRoot) ? envRoot : 'C:\\Windows'
        const killer = spawn(`${root}\\System32\\taskkill.exe`, ['/pid', String(pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' })
        killer.on('error', () => child.kill())
        killer.on('exit', code => { if (code && child.exitCode === null) child.kill() })
        killer.unref()
      } else { try { process.kill(-pid, 'SIGTERM') } catch { child.kill() } }
    }, 350)
    const force = setTimeout(() => {
      if (process.platform === 'win32') child.kill()
      else { try { process.kill(-pid, 'SIGKILL') } catch { child.kill('SIGKILL') } }
    }, 1500)
    const limit = setTimeout(finish, 2000)
    function finish() {
      clearTimeout(interrupt)
      clearTimeout(force)
      clearTimeout(limit)
      child.off('exit', finish)
      resolve()
    }
    child.once('exit', finish)
  })
}

export function createCodexSessions({ cwd, binary, onChange }: {
  cwd: string
  binary: () => Promise<string | readonly string[] | null>
  onChange?: (sessions: CodexSessionView[]) => void
}) {
  const sessions = new Map<string, Session>()
  const cleanups = new Set<Promise<void>>()
  let serial = 0
  let disposed = false
  const list = (): CodexSessionView[] => Array.from(sessions.values(), session => ({ ...session.view }))
  const changed = () => { if (!disposed) onChange?.(list()) }

  function stop(session: Session, detail: string) {
    if (session.stopping) return Promise.resolve()
    session.stopping = true
    for (const pending of session.pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error(detail))
    }
    session.pending.clear()
    const closing = session.child ? stopChild(session.child) : Promise.resolve()
    cleanups.add(closing)
    void closing.finally(() => { cleanups.delete(closing) })
    return closing
  }

  function failed(session: Session, detail: string) {
    if (session.stopping) return
    session.view.status = 'failed'
    session.view.detail = detail
    stop(session, detail)
    changed()
  }

  function write(session: Session, message: Message) {
    if (session.stopping || !session.child?.stdin.writable) throw new Error('Codex session is closed.')
    session.child.stdin.write(JSON.stringify(message) + '\n')
  }

  function request(session: Session, method: string, params: unknown): Promise<any> {
    const id = ++session.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pending.delete(id)
        const message = 'Codex did not acknowledge the request. Open a new session before retrying.'
        reject(new Error(message))
        failed(session, message)
      }, REQUEST_TIMEOUT)
      timer.unref()
      session.pending.set(id, { resolve, reject, timer })
      try { write(session, { id, method, params }) } catch (error) {
        clearTimeout(timer)
        session.pending.delete(id)
        reject(error)
      }
    })
  }

  function serverRequest(session: Session, id: number | string, method: string) {
    let result: unknown
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') result = { decision: 'decline' }
    else if (method === 'execCommandApproval' || method === 'applyPatchApproval') result = { decision: 'denied' }
    else if (method === 'item/permissions/requestApproval') result = { permissions: {} }
    else if (method === 'mcpServer/elicitation/request') result = { action: 'decline', content: null }
    else if (method === 'item/tool/requestUserInput') result = { answers: {} }
    if (result) write(session, { id, result })
    else write(session, { id, error: { code: -32601, message: 'This request is unavailable in Ops Board.' } })
    session.requestNotice = 'Codex requested approval or input. Use the interactive Codex CLI for requests that need approval or a structured answer.'
    session.view.detail = session.requestNotice
    changed()
  }

  function receive(session: Session, message: Message) {
    const { id, method, params } = message
    if (session.stopping) return
    if (!method) {
      if (typeof id !== 'number') return
      const pending = session.pending.get(id)
      if (!pending) return
      session.pending.delete(id)
      clearTimeout(pending.timer)
      if (message.error) pending.reject(new Error(display(message.error.message, 240) || 'Codex rejected the request.'))
      else pending.resolve(message.result)
      return
    }
    if (id != null) {
      serverRequest(session, id, method)
      return
    }
    if (params?.threadId !== session.threadId) return
    if (method !== 'item/agentMessage/delta' && method !== 'item/completed' && method !== 'turn/completed') return
    const turnId = params?.turnId ?? params?.turn?.id
    if (!turnId) return
    if (session.startingTurn) {
      // The first turn events can arrive before the matching request response.
      if (session.startingTurn.length >= 1024) { failed(session, 'Too many events arrived before Codex acknowledged the prompt.'); return }
      if (method === 'item/agentMessage/delta') session.startingTurn.push({ method, params: { threadId: session.threadId, turnId, delta: display(params.delta) } })
      else if (method === 'item/completed' && params.item?.type === 'agentMessage') session.startingTurn.push({ method, params: { threadId: session.threadId, turnId, item: { type: 'agentMessage', text: display(params.item.text) } } })
      else if (method === 'turn/completed') session.startingTurn.push({ method, params: { threadId: session.threadId, turnId, turn: { status: display(params.turn?.status, 40) } } })
      return
    }
    if (turnId !== session.turnId) return
    if (method === 'item/agentMessage/delta') {
      session.view.output = (session.view.output + display(params.delta)).slice(-MAX_OUTPUT)
    } else if (method === 'item/completed' && params.item?.type === 'agentMessage') {
      session.view.output = display(params.item.text) || session.view.output
    } else if (method === 'turn/completed') {
      session.turnId = undefined
      session.view.status = 'ready'
      const status = params.turn?.status
      session.view.detail = session.requestNotice || (status === 'completed' ? 'Turn completed.'
        : status === 'interrupted' ? 'Turn interrupted.' : 'Turn failed. Check the Codex CLI sign-in and try again.')
    } else return
    changed()
  }

  async function launch(): Promise<CodexSessionView> {
    if (disposed) throw new Error('Ops Board is closed.')
    if (sessions.size >= MAX_SESSIONS) throw new Error(`Close a session before opening another (maximum ${MAX_SESSIONS}).`)
    const view: CodexSessionView = { id: randomUUID(), title: `Codex ${++serial}`, status: 'starting', detail: 'Starting Codex…', output: '' }
    const session: Session = { view, sequence: 0, pending: new Map(), sending: false, stopping: false, requestNotice: '' }
    sessions.set(view.id, session)
    changed()
    try {
      const resolved = await binary()
      const [exe, ...prefix] = typeof resolved === 'string' ? [resolved] : (resolved ?? [])
      if (session.stopping) throw new Error('Codex session closed before launch.')
      if (!exe || !isAbsolute(exe) || (process.platform === 'win32' && !/\.exe$/i.test(exe)) ||
          prefix.length > 1 || prefix.some(path => !isAbsolute(path) || !/\.m?js$/i.test(path))) {
        throw new Error('Codex executable unavailable. Install Codex and make its executable available on PATH.')
      }
       const child = session.child = spawn(exe, [...prefix, 'app-server', '--listen', 'stdio://'], {
         cwd, detached: process.platform !== 'win32', windowsHide: true, stdio: 'pipe', env: codexEnvironment(),
       })
      child.on('error', () => failed(session, 'Could not start the Codex executable.'))
      child.on('exit', () => failed(session, 'Codex exited. Open a new session to continue.'))
      child.stdin.on('error', () => failed(session, 'Codex closed its input. Open a new session to continue.'))
      child.stderr.resume()
      const decoder = new StringDecoder('utf8')
      let buffered = ''
      child.stdout.on('data', (chunk: Buffer) => {
        buffered += decoder.write(chunk)
        for (let newline = buffered.indexOf('\n'); newline >= 0; newline = buffered.indexOf('\n')) {
          if (newline > MAX_LINE) { failed(session, 'Codex sent an oversized response.'); return }
          const line = buffered.slice(0, newline)
          buffered = buffered.slice(newline + 1)
          let message: Message
          try { message = JSON.parse(line) } catch { continue }
          if (message && typeof message === 'object') receive(session, message)
        }
        if (buffered.length > MAX_LINE) failed(session, 'Codex sent an oversized response.')
      })
      await request(session, 'initialize', { clientInfo: { name: 'skillator_ops_board', title: 'Skillator Ops Board', version: '1' } })
      write(session, { method: 'initialized' })
      const { thread } = await request(session, 'thread/start', { cwd, sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user', ephemeral: true }) ?? {}
      if (typeof thread?.id !== 'string' || !thread.id || thread.ephemeral !== true) {
        throw new Error('This Codex version could not start an ephemeral session.')
      }
      session.threadId = thread.id
      view.status = 'ready'
      view.detail = 'Ready for a prompt.'
      changed()
      return { ...view }
    } catch (error) {
      failed(session, display((error as Error)?.message, 240) || 'Could not start Codex.')
      throw error
    }
  }

  async function send(id: string, text: string) {
    const session = sessions.get(id)
    if (!session?.threadId || session.stopping) throw new Error('Choose a running Codex session.')
    if (session.sending) throw new Error('Wait for Codex to acknowledge the previous prompt.')
    if (!text.trim() || text.length > MAX_CODEX_PROMPT_LENGTH) throw new Error(`Enter a prompt of 1–${MAX_CODEX_PROMPT_LENGTH} characters.`)
    const input = [{ type: 'text', text, text_elements: [] }]
    const turnId = session.turnId
    session.sending = true
    try {
      if (turnId) {
        await request(session, 'turn/steer', { threadId: session.threadId, expectedTurnId: turnId, input })
        if (session.turnId === turnId) session.view.detail = 'Follow-up accepted.'
      } else {
        session.startingTurn = []
        session.requestNotice = ''
        session.view.status = 'running'
        session.view.detail = 'Waiting for Codex to accept the prompt…'
        session.view.output = ''
        changed()
        const { turn } = await request(session, 'turn/start', { threadId: session.threadId, input }) ?? {}
        if (typeof turn?.id !== 'string' || !turn.id) {
          const detail = 'Codex did not return a turn ID. Open a new session before retrying.'
          failed(session, detail)
          throw new Error(detail)
        }
        const early = session.startingTurn
        session.startingTurn = undefined
        session.turnId = turn.id
        session.view.detail = session.requestNotice || 'Prompt accepted.'
        for (const message of early) receive(session, message)
      }
      changed()
    } catch (error) {
      if (!session.stopping) {
        session.view.status = session.turnId ? 'running' : 'ready'
        session.view.detail = display((error as Error)?.message, 240) || 'Codex rejected the prompt.'
        changed()
      }
      throw error
    } finally {
      session.sending = false
      session.startingTurn = undefined
    }
  }

  return {
    list,
    launch,
    send,
    async close(id: string) {
      const session = sessions.get(id)
      if (!session) return
      sessions.delete(id)
      const closing = stop(session, 'Codex session closed.')
      changed()
      await closing
    },
    async dispose() {
      disposed = true
      for (const session of sessions.values()) stop(session, 'Ops Board closed.')
      sessions.clear()
      await Promise.all(cleanups)
    },
  }
}

export type CodexSessions = ReturnType<typeof createCodexSessions>
