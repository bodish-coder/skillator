import { atom, read, update } from 'claude-code'
import type { EngineInterface, RenderElement, RenderInput } from 'claude-code'
import type { CloseChoice, StatusDraft, Ticket } from '../types'
import { STATE_NAME } from './lib/board'
import { decideQuestionsPrompt, holoTicketCmd } from './lib/calls'
import { closeArgs, closeChoices, closeLabel, CLOSE_KEYS, statusTargets } from './lib/ticketsmodel'
import { runCall } from './lib/host'
import { openAssign } from './assign'
import { say } from './logtab'
import { tint } from './paint'

const statusA = atom({ plugin: 'ops-board', key: 'status' } as const, null)
const flightA = atom({ plugin: 'ops-board', key: 'statusFlight' } as const, null)
const boardA = atom({ plugin: 'ops-board', key: 'board' } as const, null)
const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const assignA = atom({ plugin: 'ops-board', key: 'assign' } as const, null)
const personA = atom({ plugin: 'ops-board', key: 'person' } as const, null)
const reconcileA = atom({ plugin: 'ops-board', key: 'reconcile' } as const, null)
let generation = 0
const snapshot = (t: Ticket | null) => t ? `[${t.box}] ${t.line}` : null
const eligible = (t: Ticket | null) => statusTargets(t).length > 0
const isClose = (x: StatusDraft['target']): x is Exclude<CloseChoice, 'bench' | 'to-live'> => x === 'close' || x === 'close-system-test' || x === 'close-not-possible' || x === 'fail' || x === 'documented'
async function resolveTicket($: EngineInterface, id: string): Promise<Ticket | null> {
  const matches = (await read($, boardA))?.tickets.filter(t => t.id.toUpperCase() === id.trim().toUpperCase()) ?? []
  return matches.length === 1 ? matches[0]! : null
}
const fresh = (id: string, t: Ticket | null, mode: StatusDraft['mode']): StatusDraft =>
  ({ id, target: null, reason: '', expectedRow: snapshot(t), result: null, busy: false, helpPath: null, mode, generation: ++generation })
export async function clearStatus($: EngineInterface) { await update($, statusA, () => null) }
export async function openStatus($: EngineInterface, shown: string | null, canType = true, mode: StatusDraft['mode'] = 'status') {
  const t = shown ? await resolveTicket($, shown) : null
  if (!t && !canType) { say($, mode === 'decide' ? 'ops board: select a ticket first' : 'Select a ticket first; typing an ID needs a keyboard surface.'); return }
  await update($, actionFocusA, () => (mode === 'decide' && t ? 'decide:assign' : null))
  await update($, assignA, () => null)
  await update($, personA, () => null)
  await update($, reconcileA, () => null)
  await update($, statusA, () => fresh(t?.id ?? '', t, mode))
  await $.ui.open({ id: 'ops-board', title: 'ops board', closeOnEscape: true })
  void $.ui.focus({ requestId: 'ops-board', key: t ? (mode === 'decide' ? 'decide:assign' : 'status:help') : 'status:ticket' }).catch(() => {})
  if (mode === 'help' && t) await generateStatusHelp($)
}
export async function openDecide($: EngineInterface, shown: string | null, canType = true) {
  await openStatus($, shown, canType, 'decide')
}
async function cancel($: EngineInterface) {
  await clearStatus($)
  await update($, actionFocusA, () => null)
  await $.ui.open({ id: 'ops-board', title: 'ops board' })
}
// The atom update claims the operation before any process await. Old rendered buttons
// and completions must still match the draft generation, including after cancel/reopen.
async function claim($: EngineInterface): Promise<StatusDraft | null> {
  let acquired = false
  const token = ++generation
  await update($, flightA, x => { acquired = x === null; return acquired ? token : x })
  if (!acquired) { say($, 'ops board: still working - one moment'); return null }
  let claimed: StatusDraft | null = null
  await update($, statusA, x => {
    claimed = null // update may retry its callback after a version conflict
    if (!x || x.busy) return x
    claimed = { ...x, busy: true, result: null }
    return claimed
  })
  if (!claimed) await update($, flightA, x => x === token ? null : x)
  return claimed
}
async function finish($: EngineInterface, d: StatusDraft, result: string, helpPath: string | null = null) {
  await update($, flightA, () => null)
  await update($, statusA, x => x?.generation === d.generation ? { ...x, busy: false, result, helpPath } : x)
}
export async function applyStatus($: EngineInterface): Promise<boolean> {
  const d = await claim($)
  if (!d) return false
  const t = await resolveTicket($, d.id)
  // Both completion paths use the same snapshot guard.
  if (d.target === 'bench' || d.target === 'to-live') {
    if (!t || !d.expectedRow || !closeChoices(t).includes(d.target)) { await finish($, d, 'Choose a ticket and an available completion action.'); return false }
    if (d.expectedRow !== snapshot(t)) { await finish($, d, 'Board changed; reopen status and reselect the change.'); return false }
    await update($, flightA, () => null)
    await update($, statusA, x => x?.generation === d.generation ? null : x)
    await openAssign($, d.target === 'bench' ? 'bench' : 'live', t.id)
    return true
  }
  if (isClose(d.target)) {
    if (!t || !d.expectedRow || !closeChoices(t).includes(d.target)) { await finish($, d, 'Choose a ticket and an available completion action.'); return false }
    if (d.expectedRow !== snapshot(t)) { await finish($, d, 'Board changed; reopen status and reselect the change.'); return false }
    try {
      const r = await runCall($, d.target === 'documented' ? 'meta-done' : 'meta-tested', closeArgs(t.id, d.target, t.line))
      if (r.code !== 0) {
        await finish($, d, (r.err.trim() || r.out.trim() || `exit ${r.code}`) + '\nCheck the board before retrying; reopen to capture a new snapshot.'); return false
      }
      await update($, flightA, () => null)
      say($, r.out.trim() || `${t.id}: ${closeLabel(t, d.target)}`, { timeoutMs: 8000 })
      await update($, statusA, x => x?.generation === d.generation ? null : x)
      return true
    } catch (err) { await finish($, d, `${String(err)}\nCheck the board before retrying.`); return false }
  }
  if (!t || !d.target || !statusTargets(t).some(x => x === d.target) || !d.expectedRow) {
    await finish($, d, 'Choose a Pending, In progress, Blocked or Deferred ticket and a target.'); return false
  }
  if (d.expectedRow !== snapshot(t)) { await finish($, d, 'Board changed; reopen status and reselect the change.'); return false }
  if (d.target !== 'pending' && (!d.reason.trim() || /[\r\n()]/.test(d.reason))) {
    await finish($, d, 'Reason must be nonempty, one line, without parentheses.'); return false
  }
  const args = [t.id, d.target, d.expectedRow, ...(d.target === 'pending' ? [] : [d.reason])]
  try {
    const r = await runCall($, 'meta-status', args)
    if (r.code !== 0) {
      await finish($, d, (r.err.trim() || r.out.trim() || `exit ${r.code}`) + '\nCheck the board before retrying; reopen to capture a new snapshot.'); return false
    }
    await update($, flightA, () => null)
    say($, r.out.trim() || `${t.id}: status updated`, { timeoutMs: 8000 })
    // Completion only clears its own generation, even if update retries. It must
    // not reset focus or reopen the pane: another form may now own that UI.
    await update($, statusA, x => x?.generation === d.generation ? null : x)
    return true
  } catch (err) { await finish($, d, `${String(err)}\nCheck the board before retrying.`); return false }
}
export async function generateStatusHelp($: EngineInterface): Promise<void> {
  const d = await claim($)
  if (!d) return
  const t = await resolveTicket($, d.id)
  if (!t) { await finish($, d, 'Type a unique ticket ID first.'); return }
  try {
    const r = await runCall($, 'holo-ticket', [t.id])
    const path = r.code === 0 ? / -> (.+?)(?: \(standalone page\))?\s*$/.exec(r.out)?.[1]?.trim() : null
    if (!path) { await finish($, d, r.err.trim() || r.out.trim() || `holo exited ${r.code}`); return }
    await finish($, d, 'Read-only decision support generated.', path)
    say($, path, { timeoutMs: 10000 })
  } catch (err) { await finish($, d, String(err)) }
}
export async function decideStatusAssign($: EngineInterface): Promise<void> {
  const d = await read($, statusA)
  if (!d || d.busy) return
  const t = await resolveTicket($, d.id)
  if (!t) {
    await update($, statusA, x => x?.generation === d.generation ? { ...x, result: 'Type a unique ticket ID first.' } : x)
    return
  }
  await openAssign($, 'decide', t.id, true)
}
export async function decideStatusQuestions($: EngineInterface): Promise<void> {
  const d = await claim($)
  if (!d) return
  const t = await resolveTicket($, d.id)
  if (!t) { await finish($, d, 'Type a unique ticket ID first.'); return }
  const text = decideQuestionsPrompt(t.id)
  // A282: a drop or a refusal keeps the form, to press again; said as a toast too, the form may be closed by now
  const why = await $.prompt.submit({ text }).then(r => (r.drop === undefined ? null : r.drop), err => String(err))
  if (why !== null) { say($, `■ Not sent: ${why} - ${text}`, { timeoutMs: 8000 }); await finish($, d, `Not sent: ${why}`); return }
  say($, `✓ Sent to session: ${text}`, { timeoutMs: 8000 })
  await update($, flightA, () => null)
  if ((await read($, statusA))?.generation === d.generation) await cancel($).catch(() => {})   // only its own form: another may be up, or the board closed
}
export async function renderStatus($: EngineInterface, e: RenderInput<'Pane'>): Promise<RenderElement | null> {
  const d = await read($, statusA)
  if (!d) return null
  const els = $.ui.resolve(e), { Box, Text, Button } = els
  const Input = e.surface !== 'mobile' && 'Input' in els ? els.Input : null
  const t = await resolveTicket($, d.id), focus = await read($, actionFocusA)
  const armed = !d.busy && !!focus && ['status:pending', 'status:blocked', 'status:deferred', 'status:close', 'status:close-system-test', 'status:close-not-possible', 'status:fail', 'status:bench', 'status:to-live', 'status:documented', 'status:apply', 'status:help', 'status:cancel', 'decide:assign', 'decide:questions'].includes(focus)
  const setId = async (id: string) => {
    const tk = await resolveTicket($, id)
    await update($, statusA, x => x && !x.busy && x.generation === d.generation ? { ...fresh(id, tk, x.mode), generation: x.generation } : x)
  }
  if (d.mode === 'decide') {
    return <Box flexDirection="column">
      <Box key="status:title"><Text bold>{t ? `Decide ${t.id}` : 'Decide a ticket'}</Text><Text dimColor>{'  '}Esc cancels</Text></Box>
      <Text dimColor>Tab to actions; letters there. Esc cancels.</Text>
      {Input && !d.busy ? <Input key="status:ticket" label="Ticket " value={d.id} autoFocus={t ? undefined : true} onInput={v => { void setId(v) }} onSubmit={v => { void setId(v) }} /> : <Text wrap="wrap">{'Ticket: ' + (d.id || '(select a ticket first)')}</Text>}
      <Text key="status:current" wrap="wrap">{t ? `${t.id}: ${STATE_NAME[t.box]} - ${t.title}\n${t.line}` : d.id.trim() ? 'no such ticket — type a unique ticket ID.' : 'Type a unique ticket ID.'}</Text>
      {t && <Text key="decide:holo-cmd" dimColor wrap="wrap">{`Decision page  ${holoTicketCmd(t.id)} (read-only)`}</Text>}
      {t && <Text key="decide:questions-cmd" dimColor wrap="wrap">{`MCQ decision   ${decideQuestionsPrompt(t.id)}`}</Text>}
      {d.result && <Box key="status:result"><Text wrap="wrap">{d.result}</Text></Box>}
      {d.helpPath && <Box key="status:path"><Text wrap="wrap">{d.helpPath}</Text></Box>}
      <Box flexDirection="row" flexWrap="wrap" gap={2}>
        {d.busy ? <Text>Working; check status before retrying.</Text> : <Box flexDirection="row" flexWrap="wrap" gap={2}>
          {t && <Button key="decide:assign" plain variant="primary" hotkey={armed ? 'a' : undefined} onPress={() => { void decideStatusAssign($) }}>{tint(Text, 'Assign a decider', { active: true })}</Button>}
          {t && <Button key="status:help" plain hotkey={armed ? 'h' : undefined} onPress={() => { void generateStatusHelp($) }}>{tint(Text, 'Decision page')}</Button>}
          {t && <Button key="decide:questions" plain hotkey={armed ? 'q' : undefined} onPress={() => { void decideStatusQuestions($) }}>{tint(Text, 'MCQ decision')}</Button>}
          <Button key="status:cancel" plain hotkey={armed ? 'c' : undefined} onPress={() => { void cancel($) }}>{tint(Text, 'Cancel')}</Button>
        </Box>}
      </Box>
    </Box>
  }
  const set = (fn: (x: StatusDraft) => StatusDraft) => { void update($, statusA, x => x && !x.busy && x.generation === d.generation ? fn(x) : x) }
  return <Box flexDirection="column">
    <Text bold>{d.mode === 'help' ? 'Ticket decision help' : 'Ticket status'}</Text>
    <Text dimColor>Tab to actions; letters there. Esc cancels.</Text>
    {Input && !d.busy ? <Input key="status:ticket" label="Ticket " value={d.id} onInput={v => { void setId(v) }} onSubmit={v => { void setId(v) }} /> : <Text wrap="wrap">{'Ticket: ' + (d.id || '(select a ticket first)')}</Text>}
    <Text key="status:current" wrap="wrap">{t ? `${t.id}: ${STATE_NAME[t.box]} - ${t.title}\n${t.line}` : 'Type a unique ticket ID.'}</Text>
    {d.mode === 'status' && eligible(t) && !d.busy && <Box flexDirection="row" flexWrap="wrap" gap={2}>
      {statusTargets(t).map(target => <Button key={'status:' + target} plain hotkey={armed ? target[0] : undefined} onPress={() => set(x => ({ ...x, target, result: null }))}>{tint(Text, `${d.target === target ? '(*)' : '( )'} ${target}`, { active: d.target === target })}</Button>)}
    </Box>}
    {d.mode === 'status' && t?.box === '~' && (t.session || t.assignedSession) && <Box key="status:warn"><Text color="warning" wrap="wrap">{`! ${t.id} is in progress under ${t.session ?? t.assignedSession} - tell that session`}</Text></Box>}
    {d.mode === 'status' && t && !d.busy && closeChoices(t).length > 0 && <Box flexDirection="column">
      {closeChoices(t).map(c => <Button key={'status:' + c} plain hotkey={armed ? CLOSE_KEYS[c] : undefined} onPress={() => set(x => ({ ...x, target: c, result: null }))}>{tint(Text, `${d.target === c ? '(*)' : '( )'} ${closeLabel(t, c)}`, { active: d.target === c })}</Button>)}
    </Box>}
    {d.mode === 'status' && t && !eligible(t) && closeChoices(t).length === 0 && <Text wrap="wrap">Use the existing worker, verification, decision or reopen workflow for this state.</Text>}
    {d.target && !isClose(d.target) && d.target !== 'bench' && d.target !== 'to-live' && d.target !== 'pending' && (Input && !d.busy ? <Input key="status:reason" label="Reason " value={d.reason} onInput={v => set(x => ({ ...x, reason: v, result: null }))} onSubmit={v => set(x => ({ ...x, reason: v, result: null }))} /> : <Text wrap="wrap">{d.busy ? d.reason : 'A new wait reason needs a keyboard surface.'}</Text>)}
    {t && isClose(d.target) && <Text wrap="wrap">{`${STATE_NAME[t.box]} -> ${d.target === 'fail' ? 'in progress' : 'done'}. Runs ticket-meta ${d.target === 'documented' ? 'done' : 'tested'} ${closeArgs(t.id, d.target).join(' ')}`}</Text>}
    {t && (d.target === 'bench' || d.target === 'to-live') && <Text wrap="wrap">{`${STATE_NAME[t.box]} -> ${d.target === 'bench' ? 'bench testing' : 'live testing'}. Opens Assign to pick the ${d.target === 'bench' ? 'bench' : 'live'} tester.`}</Text>}
    {d.target && !isClose(d.target) && d.target !== 'bench' && d.target !== 'to-live' && <Text wrap="wrap">{`${t ? STATE_NAME[t.box] : '?'} -> ${d.target}. ${d.target === 'pending' ? 'Clear resolved managed wait notes.' : 'Record one wait reason; no parentheses.'} Ownership and existing session claims stay.`}</Text>}
    {d.result && <Box key="status:result"><Text wrap="wrap">{d.result}</Text></Box>}
    {d.helpPath && <Box key="status:path"><Text wrap="wrap">{d.helpPath}</Text></Box>}
    {d.mode === 'help' && <Text wrap="wrap">{`Read-only. Fallback: node <skills>/holo-r2d2/scripts/holo.mjs --ticket ${t?.id ?? '<ID>'} --html`}</Text>}
    <Box flexDirection="row" flexWrap="wrap" gap={2}>
      {d.busy ? <Text>Working; check status before retrying.</Text> : <Box flexDirection="row" flexWrap="wrap" gap={2}>
      {d.mode === 'status' && d.target && ((isClose(d.target) || d.target === 'bench' || d.target === 'to-live') ? !!t && closeChoices(t).includes(d.target) : statusTargets(t).some(x => x === d.target) && (d.target === 'pending' || !!Input)) && <Button key="status:apply" plain hotkey={armed ? 'a' : undefined} onPress={() => {}}>{tint(Text, d.busy ? 'Applying...' : 'Apply', { active: true })}</Button>}
      {t && <Button key="status:help" plain hotkey={armed ? 'h' : undefined} onPress={() => { void generateStatusHelp($) }}>{tint(Text, 'Help')}</Button>}
      <Button key="status:cancel" plain hotkey={armed ? 'c' : undefined} onPress={() => { void cancel($) }}>{tint(Text, 'Cancel')}</Button>
      </Box>}
    </Box>
  </Box>
}
