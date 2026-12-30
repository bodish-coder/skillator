import { atom, read, update } from 'claude-code'
import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'
import type { Proposal } from '../types'
import { STATE_NAME } from './lib/board'
import { runCall } from './lib/host'
import { warningsIn } from './lib/calls'
import { appliedHead, appliedLine, applyOf, canApply, JUST_OPENED, LATE_MS, parseReconcile, reconcileReady } from './lib/ticketsmodel'
import { closeForm, isFormUp } from './assign'
import { paint, tint } from './paint'
import { say } from './logtab'

// F81: `c` on the Tickets tab - ticket-meta reconcile's proposals as a form in the
// ops-board pane (B5: never a second pane): accept all, pick, or none. Each accepted
// row is written by its ticket-meta subcommand; the mod writes no file. Esc and the
// form's close go through assign.tsx's form handling (isFormUp / clearForm see it);
// the two apply buttons are taken in register.tsx, which re-reads the board after.

const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const PANE = 'ops-board'
const PANE_NAME = 'ops board'
const reconcileA = atom({ plugin: 'ops-board', key: 'reconcile' } as const, null)   // assign.tsx's twin: the hooks scan reads only this file's consts

const tabA = atom({ plugin: 'ops-board', key: 'tab' } as const, 'tickets')
const teamViewA = atom({ plugin: 'ops-board', key: 'teamView' } as const, null)
let paneCloses = 0   // A280: how often the board was closed (register.tsx's ui.close says so)
export const notePaneClosed = () => { paneCloses++ }

const why = (r: { code: number; out: string; err: string }) => r.err.trim() || r.out.trim() || `exit ${r.code}`

export async function openReconcile($: EngineInterface) {
  const closes = paneCloses, asked = await $.clock.now()
  const r = await runCall($, 'meta-reconcile', [])
  if (r.code !== 0) { say($, `✗ ticket-meta reconcile refused: ${why(r)}`, { timeoutMs: 8000 }); return }
  const rows = parseReconcile(r.out)
  if (!rows.length) { say($, 'ops board: reconcile - every [!] [ ] [~] row matches its evidence'); return }
  if (!rows.some(canApply)) {   // B16: nothing pressable - say what reconcile said instead of a dead form
    say($, ['ops board: reconcile - nothing to change', ...rows.map(p => `${p.id} stays - ${p.why}`)].join('\n'), { timeoutMs: 10000 })
    return
  }
  // A280: an answer that comes late never opens over another tab, view or form, nor opens a closed board
  if (closes !== paneCloses || await read($, tabA) !== 'tickets' || await read($, teamViewA) !== null || await isFormUp($)) { say($, 'ops board: ' + reconcileReady(rows.filter(canApply).length)); return }
  const at = await $.clock.now()
  await update($, reconcileA, () => ({ rows, picked: [], ...(at - asked > LATE_MS ? { at } : {}) }))
  await $.ui.open({ id: PANE, title: PANE_NAME, closeOnEscape: true })
  const first = rows.find(canApply)
  void $.ui.focus({ requestId: PANE, key: first ? 'rec:' + first.id : 'reconcile:none' }).catch(() => {})
}

// all: every row that changes; else the picked ones. One toast says what each run did.
export async function applyReconcile($: EngineInterface, all: boolean) {
  const v = await read($, reconcileA)
  if (!v) return
  if (all && v.at !== undefined && await $.clock.now() - v.at < LATE_MS) { say($, 'ops board: ' + JUST_OPENED); return }
  const todo = v.rows.filter(p => canApply(p) && (all || v.picked.includes(p.id)))
  const lines: string[] = []
  for (const p of todo) {
    const { call, args } = applyOf(p)
    const r = await runCall($, call, args)
    lines.push(appliedLine(p, r.code === 0 ? null : why(r)), ...warningsIn(r.out))
  }
  const ok = lines.filter(l => l.startsWith('✓')).length
  say($, [appliedHead(ok, todo.length), ...lines].join('\n'), { timeoutMs: 10000 })
  // A298: a form opened while the writes ran is not ours to close (update sees the value now; read repeats the first one)
  let ours = false
  await update($, reconcileA, x => { ours = !!x; return x })
  if (ours) await closeForm($)
}

export async function renderReconcile($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement | null> {
  const v = await read($, reconcileA)
  if (!v) return null
  const { Box, Text, Button } = $.ui.resolve(e)
  const focus = await read($, actionFocusA)
  const current = v.rows.find(p => canApply(p) && 'rec:' + p.id === focus)?.id ?? v.rows.find(canApply)?.id
  const n = v.rows.filter(canApply).length
  const dot = (b: Proposal['to']) => <Text color={paint(b)}>{'● ' + STATE_NAME[b]}</Text>
  const rows = v.rows.map(p => {
    if (!canApply(p)) {
      return <Box key={'rec:' + p.id} flexDirection="row" flexWrap="wrap"><Text dimColor>{`    ${p.id}  `}</Text>{dot(p.from)}<Text dimColor wrap="wrap">{'  stays - ' + p.why}</Text></Box>
    }
    const on = v.picked.includes(p.id)
    const toggle = () => { void update($, reconcileA, x => (x ? { ...x, picked: on ? x.picked.filter(i => i !== p.id) : [...x.picked, p.id] } : x)) }
    return (
      <Button key={'rec:' + p.id} hotkey={p.id === current ? 'o' : undefined} plain onPress={toggle}>
        <Text color={on ? 'success' : undefined}>{on ? '[x]' : '[ ]'}</Text>{` ${p.id}  `}{dot(p.from)}{' -> '}{dot(p.to)}<Text dimColor wrap="wrap">{'  ' + p.why}</Text>
      </Button>
    )
  })
  return (
    <Box flexDirection="column">
      <Box key="form:title"><Text bold>Reconcile tickets</Text><Text dimColor>{'  Esc cancels'}</Text></Box>
      <Text dimColor>{`${n} to change, from ticket-meta reconcile - nothing is written until you apply`}</Text>
      <Text> </Text>
      {rows}
      <Text> </Text>
      <Box flexDirection="row" flexWrap="wrap" gap={4}>
        {n > 0 && <Button key="reconcile:all" plain hotkey={'a'} variant="primary" onPress={() => {}}>{tint(Text, 'Accept all', { active: true })}</Button>}
        {v.picked.length > 0 && <Button key="reconcile:picked" plain hotkey={'p'} onPress={() => {}}>{tint(Text, `Apply picked (${v.picked.length})`)}</Button>}
        <Button key="reconcile:none" plain hotkey={'n'} onPress={() => { void closeForm($) }}>{tint(Text, 'None')}</Button>
      </Box>
    </Box>
  )
}
