import { MAX_CODEX_PROMPT_LENGTH } from './codex-contract'
import type { CodexSessionView } from './codex-contract'
import type { Key, State, Step, Then } from './state'

export type CodexAction = { kind: 'launch' } | { kind: 'send'; id: string; text: string } | { kind: 'close'; id: string }
export type CodexControls = {
  sessions: CodexSessionView[]
  target: string | null
  panel?: { cursor: string | null; draft?: string }
  busy?: string
}

const quiet = (state: State): Step => ({ state, effects: [] })
const notice = (s: State, toast: string): Step => quiet({ ...s, toast })
const ready = (session: CodexSessionView | undefined) => session?.status === 'ready' || session?.status === 'running'
const withControls = (s: State, codex: CodexControls): State => ({ ...s, codex })
export const codexTarget = (s: State) => s.codex?.sessions.find(session => session.id === s.codex?.target)

export function onCodexSessions(s: State, sessions: CodexSessionView[]): State {
  const controls = s.codex
  if (!controls) return s
  const panel = controls.panel && controls.panel.cursor && !sessions.some(session => session.id === controls.panel!.cursor)
    ? { cursor: null } : controls.panel
  return withControls(s, { ...controls, panel, sessions })
}

export function openCodexPanel(s: State): Step {
  if (!s.codex || s.tab !== 'dashboard') return quiet(s)
  return quiet(withControls(s, { ...s.codex, panel: { cursor: codexTarget(s)?.id ?? null } }))
}

export function selectCodexTarget(s: State, id: string | null): Step {
  const controls = s.codex
  if (!controls?.panel || controls.panel.draft !== undefined || controls.busy) return quiet(s)
  const target = controls.sessions.find(session => session.id === id)
  if (id !== null && !ready(target)) return notice(s, 'Choose a ready or running Codex session.')
  return quiet({ ...withControls(s, { ...controls, target: id, panel: { cursor: id } }),
    toast: target ? `Dashboard target: ${target.title}` : 'Dashboard quick actions copy to the clipboard' })
}

function perform(s: State, action: CodexAction, busy: string, finish: Then): Step {
  if (!s.codex || s.codex.busy) return quiet(s)
  return { state: { ...withControls(s, { ...s.codex, busy }), toast: null }, effects: [{ kind: 'codex-session', action, then: r => x => {
    if (!x.codex) return x
    const done = withControls(x, { ...x.codex, busy: undefined })
    return r.code === 0 ? finish(r)(done) : { ...done, toast: r.err || 'Codex session action failed' }
  } }] }
}

export function sendCodexPrompt(s: State, id: string, raw: string, fromPanel = false): Step {
  const target = s.codex?.sessions.find(session => session.id === id)
  if (!target || !ready(target)) return notice(s, 'The selected Codex session is unavailable. Open Sessions to change the target.')
  const text = raw.trim()
  if (!text) return notice(s, 'Type a prompt before sending.')
  return perform(s, { kind: 'send', id, text }, `Sending to ${target.title}…`, () => x => {
    const controls = x.codex!
    return { ...withControls(x, fromPanel && controls.panel?.draft !== undefined
      ? { ...controls, panel: { cursor: id } } : controls), toast: `✓ Accepted by ${target.title}` }
  })
}

export function codexKey(s: State, k: Key): Step {
  const controls = s.codex!
  const panel = controls.panel!
  const updatePanel = (next: CodexControls['panel']): Step => quiet(withControls(s, { ...controls, panel: next }))
  const escape = k.name === 'escape' || (k.ctrl && k.name === 'c')
  if (escape) return updatePanel(panel.draft === undefined ? undefined : { cursor: panel.cursor })
  if (controls.busy || k.ctrl || k.meta) return quiet(s)
  const enter = k.name === 'return' || k.name === 'enter'
  if (panel.draft !== undefined) {
    if (enter && panel.cursor) return sendCodexPrompt(s, panel.cursor, panel.draft, true)
    if (k.name === 'backspace') return updatePanel({ ...panel, draft: [...panel.draft].slice(0, -1).join('') })
    if (k.sequence && /^[^\x00-\x1f\x7f-\x9f]+$/u.test(k.sequence)
      && panel.draft.length + k.sequence.length <= MAX_CODEX_PROMPT_LENGTH)
      return updatePanel({ ...panel, draft: panel.draft + k.sequence })
    return quiet(s)
  }
  if (k.name === 'down' || k.name === 'up') {
    const ids = [null, ...controls.sessions.map(session => session.id)]
    const index = Math.max(0, ids.indexOf(panel.cursor))
    return updatePanel({ cursor: ids[Math.max(0, Math.min(ids.length - 1, index + (k.name === 'down' ? 1 : -1)))]! })
  }
  if (enter) return selectCodexTarget(s, panel.cursor)
  if (k.name === 'n') return perform(s, { kind: 'launch' }, 'Starting Codex…', r => x => {
    const controls = x.codex!
    return { ...withControls(x, { ...controls, panel: controls.panel && { cursor: r.out } }), toast: 'Codex started. Select it as the Dashboard target.' }
  })
  if (k.name === 'm' && ready(codexTarget(s))) return updatePanel({ cursor: controls.target, draft: '' })
  if (k.name === 'x' && panel.cursor) return perform(s, { kind: 'close', id: panel.cursor }, 'Stopping Codex…', () => x => {
    const controls = x.codex!
    const target = controls.target === panel.cursor ? null : controls.target
    return { ...withControls(x, { ...controls, target, panel: controls.panel && { cursor: null } }), toast: 'Codex session stopped' }
  })
  return quiet(s)
}
