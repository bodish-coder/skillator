declare function setTimeout(callback: () => void, delay: number): unknown

import { test, expect } from 'claude-code/testing'
import type { ProcessRunResult } from 'claude-code'
import { register } from '../hooks/register'

// B53: "ops-board ignored its signal 2 times in a row: a runaway plugin in the hooks worker".
// A hook's next.signal aborts when the engine gives up on it: a ui.render hook whose $ calls
// held it 30 s in all (a slow, swapping host), a hook past its own 10 s, an interrupt. The
// engine has gone on by then; a hook still running 5 s later is counted as an overrun, and two
// in a row stop the hooks worker - every plugin's hooks with it, a tool call in flight refused.
// So each hook settles the moment its signal aborts; the work it started may finish unawaited.
//
// The registered hooks are driven here with a fake `$` whose calls are slow and a `next` whose
// signal the test aborts: the engine's own budgets are real time (30 s for a draw).

type Hook = (...args: unknown[]) => Promise<unknown>
type Reg = { pattern: string; matcher: Record<string, unknown> | undefined; hook: Hook }

function hooks(): Reg[] {
  const regs: Reg[] = []
  const on = (pattern: string, a: unknown, b?: unknown) => {
    const hook = (typeof a === 'function' ? a : b) as Hook
    regs.push({ pattern, matcher: typeof a === 'function' ? undefined : (a as Record<string, unknown>), hook })
    const reg = { catch: () => reg }
    return reg
  }
  ;(register as unknown as (on: unknown, options: unknown) => void)(on, {})
  return regs
}
const find = (regs: Reg[], pattern: string, matcher: Record<string, unknown>) =>
  regs.find(r => r.pattern === pattern && Object.entries(matcher).every(([k, v]) => r.matcher?.[k] === v))!.hook

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const ran = (stdout: string): ProcessRunResult => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
function nextOf(signal: AbortSignal) {
  return Object.assign(async (e: unknown) => e, { signal, budget: { ms: 10_000, remainingMs: 10_000 } })
}

// How long the hook ran on after its signal aborted (capped at `cap`).
async function ranOn(hook: Hook, $: unknown, e: unknown, abortAt: number, cap: number): Promise<number> {
  const stop = new AbortController()
  let settledAt = -1
  const t0 = Date.now()
  const run = hook($, e, nextOf(stop.signal)).then(() => { settledAt = Date.now() - t0 }, () => { settledAt = Date.now() - t0 })
  await wait(abortAt)
  stop.abort(new Error('ops-board: its $ ops held past 30000ms'))
  await Promise.race([run, wait(cap)])
  return settledAt < 0 ? cap : Math.max(0, settledAt - abortAt)
}

test('B53: the band above the prompt stops drawing when its signal aborts - a slow state read never holds it', { timeoutMs: 20_000 }, async () => {
  const band = find(hooks(), 'ui.render', { component: 'AbovePrompt' })
  let reads = 0
  const $ = {
    ui: { resolve: () => ({ Box: 'Box', Text: 'Text', Button: 'Button' }) },
    // every state read takes 1.5 s: the host the incident ran on was swapping
    state: { get: async () => { reads++; await wait(1500); return { value: undefined, version: 0 } } },
    clock: { now: async () => 0, after: () => ({ cancel: () => {} }) },
  }
  const e = { props: { hasSurvey: false, bodyColumns: 80 }, surface: 'terminal' }
  const after = await ranOn(band, $, e, 200, 4000)
  expect(after).toBeLessThan(500)
  expect(reads).toBeGreaterThan(0)
})

test('B53: /pending returns when its signal aborts - a stubbed slow process never holds the hook', { timeoutMs: 20_000 }, async () => {
  const pending = find(hooks(), 'command.run', { command: 'pending' })
  let started = 0, finished = 0
  const $ = {
    plugin: { root: '/s/mods/ops-board' },
    env: { get: async (name: string) => (name === 'PATH' ? '/usr/bin' : undefined) },
    fs: { exists: async () => true, read: async () => '', list: async () => [] },
    session: { repo: async () => ({ root: '/r' }), id: async () => 'sid', usage: async () => ({ rateLimits: [] }) },
    // pending as a slow child: 3 s, past the abort
    process: { run: async () => { started++; await wait(3000); finished++; return ran('ok\n') } },
  }
  const after = await ranOn(pending, $, { command: 'pending', args: '' }, 200, 2500)
  expect(started).toBe(1)
  expect(finished).toBe(0)                 // the child still ran when the hook returned
  expect(after).toBeLessThan(500)
})
