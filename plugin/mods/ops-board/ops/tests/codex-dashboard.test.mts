import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { cells } from '../../hooks/lib/cells'
import type { CodexSessionView } from '../codex-sessions'
import { screen } from '../draw'
import { makeEngine } from '../engine'
import type { Host } from '../nodehost'
import { initial } from '../state'

const paint = { color: false, ascii: true, plain: true }
const success = { code: 0, out: '', err: '', argv: [] }

function fixture(cols = 80, rows = 24, once = false) {
  let views: CodexSessionView[] = []
  let onChange: (sessions: CodexSessionView[]) => void = () => {}
  let disposed = 0
  let managerCount = 0
  const sent: [string, string][] = []
  const copied: string[] = []
  const host: Host = {
    win: false, skillsDir: null, repoRoot: '/r',
    run: async () => success, stat: async () => null, read: async () => '', gitEmail: async () => null,
    copy: async text => { copied.push(text); return success },
    codexSessions: changed => {
      managerCount++
      onChange = changed
      return {
        list: () => views,
        async launch() {
          const view: CodexSessionView = { id: `a${views.length}`, title: `Codex ${views.length + 1}`, status: 'ready', detail: 'Ready', output: '' }
          views = [...views, view]
          onChange(views)
          return view
        },
        async send(id, text) {
          if (text === 'FAIL') throw new Error('Prompt rejected by fixture')
          sent.push([id, text])
          views = views.map(view => view.id === id ? { ...view, status: 'running', detail: 'Prompt accepted', output: 'Fixture Codex response' } : view)
          onChange(views)
        },
        async close(id) { views = views.filter(view => view.id !== id); onChange(views) },
        async dispose() { disposed++ },
      }
    },
  }
  const engine = makeEngine({ host, state: { ...initial(cols, rows, 0), tab: 'dashboard' }, email: null, once, onChange() {}, onQuit() {} })
  return { engine, copied, sent, get disposed() { return disposed }, get managerCount() { return managerCount }, notify: () => onChange([]) }
}

const press = (engine: ReturnType<typeof makeEngine>, name: string) => engine.key({ name })
async function type(engine: ReturnType<typeof makeEngine>, text: string) {
  for (const sequence of text) await engine.key({ name: sequence, sequence })
}

if (process.argv[2] === 'codex-capture-child') {
  Object.defineProperty(process.stdin, 'isTTY', { value: true })
  process.stdin.setRawMode = () => process.stdin
  Object.defineProperties(process.stdout, { isTTY: { value: true }, columns: { value: Number(process.argv[3]) }, rows: { value: 18 } })
  const { main } = await import('../app')
  await main(['--skills', process.cwd(), '--tab', 'dashboard', '--no-color'])
} else {
  test('Dashboard copies until a managed session is explicitly selected, then sends messages to the selected session', async () => {
    const f = fixture(), e = f.engine
    await press(e, 'n')
    assert.deepEqual(f.copied, ['next'])
    await press(e, 'j')
    await press(e, 'n')
    await press(e, 'n')
    assert.equal(e.state.codex?.target, null)
    await press(e, 'return')
    assert.equal(e.state.codex?.target, 'a1')
    await press(e, 'm')
    await type(e, 'Handle ticket F42')
    await press(e, 'return')
    assert.match(e.state.toast ?? '', /Accepted by Codex 2/)
    assert.match(screen(e.state, paint).lines.join('\n'), /Fixture Codex response/)
    await press(e, 'escape')
    await press(e, 'n')
    assert.deepEqual(f.sent, [['a1', 'Handle ticket F42'], ['a1', 'next']])
    assert.deepEqual(f.copied, ['next'])
    e.stop()
    const finalState = e.state
    f.notify()
    e.stop()
    assert.equal(e.state, finalState)
    assert.equal(f.disposed, 1)
  })

  test('compact Dashboard mouse targets open the picker, select a session and submit a prompt', async () => {
    const f = fixture(40, 14), e = f.engine
    const hit = async (find: (a: ReturnType<typeof screen>['hits'][number]['action']) => boolean) => {
      const frame = screen(e.state, paint)
      assert.equal(frame.lines.length, 14)
      assert.ok(frame.lines.every(line => cells(line) <= 40), frame.lines.join('\n'))
      const target = frame.hits.find(h => find(h.action))
      assert.ok(target, frame.lines.join('\n'))
      await e.point(target.action)
    }
    const key = (name: string) => (action: ReturnType<typeof screen>['hits'][number]['action']) => action.kind === 'key' && action.key.name === name
    await hit(key('j'))
    await hit(key('n'))
    await hit(a => a.kind === 'codex-target' && a.id === 'a0')
    await hit(key('m'))
    await type(e, 'FAIL')
    await hit(key('return'))
    assert.equal(e.state.codex?.panel?.draft, 'FAIL')
    assert.equal(e.state.toast, 'Prompt rejected by fixture')
    await press(e, 'escape')
    await hit(key('m'))
    await type(e, 'Hello')
    await hit(key('return'))
    assert.deepEqual(f.sent, [['a0', 'Hello']])
    await hit(key('x'))
    assert.equal(e.state.codex?.target, null)
    assert.deepEqual(e.state.codex?.sessions, [])
    e.stop()
  })

  test('--once never creates or targets a managed session', async () => {
    const f = fixture(80, 24, true), e = f.engine
    await press(e, 'j')
    await press(e, 'n')
    assert.equal(e.state.codex, undefined)
    assert.equal(f.managerCount, 0)
    e.stop()
  })

  for (const cols of [40, 60, 80, 100, 120]) test(`actual terminal key opens Codex sessions at ${cols} columns`, { timeout: 20000 }, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'ops-codex-capture-'))
    const board = join(dir, 'TICKETS.md')
    writeFileSync(board, '# Tickets\n')
    t.after(() => { unlinkSync(board); rmdirSync(dir) })
    const child = spawn(process.execPath, ['--import', pathToFileURL(resolve(import.meta.dirname, '../loader.mjs')).href,
      import.meta.filename, 'codex-capture-child', String(cols)], { cwd: dir, stdio: 'pipe' })
    let out = '', err = '', opened = false, done = false
    child.stderr.on('data', data => { err += data })
    child.stdout.on('data', data => {
      out += data
      if (!opened && out.includes('j sessions')) { opened = true; child.stdin.write('j') }
      if (!done && out.includes('Codex sessions')) {
        done = true
        child.stdin.write('\x03')
        child.stdin.write('\x03')
      }
    })
    const timer = setTimeout(() => child.kill(), 14000)
    const code = await new Promise<number | null>(done => child.on('exit', done))
    clearTimeout(timer)
    assert.equal(code, 0, err || out)
    const frames = out.split('\x1b[H').map(frame => frame.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, ''))
    const panel = frames.find(frame => frame.includes('Codex sessions'))
    assert.ok(panel, out)
    assert.match(panel, /Clipboard/)
    assert.ok(panel.split(/\r?\n/).every(line => cells(line) <= cols), panel)
  })
}
