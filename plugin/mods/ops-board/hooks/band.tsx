import { atom, read, update } from 'claude-code'
import type { Color, EngineInterface, RenderElement, RenderInput } from 'claude-code'
import { bandSegs, countsOf, NARROW_COLUMNS, shiftLine } from './lib/bandlines'
import type { BandInput, Seg } from './lib/bandlines'
import { gitBin, runCall } from './lib/host'
import { readShift, shiftKey, shiftOffToast, shiftToast } from './lib/shift'
import { pendingHandoffOf } from './lib/inbox'
import { quickText, quickWords } from './lib/dashboard'
import { once, say } from './logtab'
import { tint } from './paint'
export { bandLines, bandSegs, countsOf, NARROW_COLUMNS, statusText } from './lib/bandlines'
export type { BandInput, Counts, Seg } from './lib/bandlines'

// F48, design §7: the band above the prompt - always on, green when fine - the
// narrow two-line fold, the notes under it, and the status line's text.

const machineA = atom({ plugin: 'ops-board', key: 'machine' } as const, null)
const usageA = atom({ plugin: 'ops-board', key: 'usage' } as const, null)
const watchA = atom({ plugin: 'ops-board', key: 'watch' } as const, { level: 'green', reasons: [] })
const notesA = atom({ plugin: 'ops-board', key: 'notes' } as const, [])
const relayA = atom({ plugin: 'ops-board', key: 'relay' } as const, null)
const boardA = atom({ plugin: 'ops-board', key: 'board' } as const, null)
const narrowA = atom({ plugin: 'ops-board', key: 'narrow' } as const, false)
const meA = atom({ plugin: 'ops-board', key: 'me' } as const, null)
const sessionA = atom({ plugin: 'ops-board', key: 'session' } as const, null)
const teamA = atom({ plugin: 'ops-board', key: 'team' } as const, [])
const messagesA = atom({ plugin: 'ops-board', key: 'messages' } as const, [])
const msgReadA = atom({ plugin: 'ops-board', key: 'msgRead' } as const, null)
const yodaA = atom({ plugin: 'ops-board', key: 'yoda' } as const, null)
const modelA = atom({ plugin: 'ops-board', key: 'model' } as const, null)
const effortA = atom({ plugin: 'ops-board', key: 'effort' } as const, null)
const releaseA = atom({ plugin: 'ops-board', key: 'release' } as const, false)
const shiftA = atom({ plugin: 'ops-board', key: 'shift' } as const, null)   // F279: shift-cortana's arm, as read

// F279 (DESIGN 12b): read shift-cortana's `on` (read-only) - on the 60 s poll, on focus and after
// Shift off. A new arm (its `at`) toasts once; the board opening on an armed repo toasts too.
let shiftSeen: string | null = null
let shiftCommon: { root: string; dir: string } | null = null   // git's common dir per repo root, asked once
// `ask` false (on focus): only the common dir already known - no git run outside the polls.
export async function pollShift($: EngineInterface, ask = true): Promise<void> {
  const repo = await $.session.repo()
  let common: string | null = repo && shiftCommon?.root === repo.root ? shiftCommon.dir : null
  if (!common && !ask) return
  const bin = repo && !common ? await gitBin($) : null
  if (repo && bin) {
    const r = await $.process.run([bin, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: repo.root, timeoutMs: 10000 })
    if (r.exitCode === 0 && r.stdout.trim()) shiftCommon = { root: repo.root, dir: common = r.stdout.trim() }
  }
  if (!common) { if (await read($, shiftA)) await update($, shiftA, () => null); return }
  const v = await readShift(common, await $.clock.now(), { stat: p => $.fs.stat(p), read: p => $.fs.read(p) })
  const key = shiftKey(v)
  if (key !== null && key !== shiftSeen) say($, shiftToast(v), { timeoutMs: 8000 })
  shiftSeen = key ?? shiftSeen
  const cur = await read($, shiftA)
  if (JSON.stringify(cur) !== JSON.stringify(v)) await update($, shiftA, () => v)
}

// Shift off: one press, no confirm (disarm is the safe direction) - the fixed shift-off call
// (shift.mjs off --by ops-board), then a toast and a re-read. The mod never touches `on` itself.
let shiftBusy = false
export async function shiftOff($: EngineInterface): Promise<void> {
  if (shiftBusy) return
  shiftBusy = true
  say($, 'Turning shift off…')
  try {
    const r = await runCall($, 'shift-off', [])
    say($, shiftOffToast(r), { timeoutMs: 8000 })
    await pollShift($)
  } finally { shiftBusy = false }
}

// F206: a quick word sent to the session as if typed - the Dashboard row and the band's row.
// F313: `label` names a long prompt in the toast.
export function sendQuick($: EngineInterface, word: string, label = word) {
  void once($, 'send:' + word, `Sending: ${label}`, () => $.prompt.submit({ text: word }).then(
    // A276: it answers once the prompt entered, or with why it was dropped (Esc over a running turn)
    r => { say($, r.drop === undefined ? `✓ Sent to session: ${label}` : `✗ Not sent: ${label} - ${r.drop}`, { timeoutMs: 8000 }) },
    err => { say($, `✗ Not sent: ${label} - ${String(err)}`, { timeoutMs: 8000 }) },
  ))
}

// The AbovePrompt hook's body: the band, then the notes, each with its own [ ok ].
export async function renderBand($: EngineInterface, e: RenderInput<'AbovePrompt'>): Promise<RenderElement> {
  const { Box, Text, Button } = $.ui.resolve(e)
  const cols = Math.max(20, e.props.bodyColumns)
  const narrow = (await read($, narrowA)) || (e.viewport !== undefined && e.viewport.columns < NARROW_COLUMNS)
  const handoff = pendingHandoffOf(await read($, messagesA), await read($, msgReadA), await read($, teamA))
  const v: BandInput = {
    watch: await read($, watchA), machine: await read($, machineA), usage: await read($, usageA),
    relay: await read($, relayA), counts: countsOf(await read($, boardA)), narrow, cols, now: await $.clock.now(),
    me: await read($, meA), session: await read($, sessionA), handoff, yoda: await read($, yodaA),
    model: await read($, modelA), effort: await read($, effortA),
  }
  const notes = await read($, notesA)
  const shift = await read($, shiftA)        // F279: read after the band's input (its line is drawn on its own)
  const seg = (s: Seg) => <Text color={s.color} dimColor={s.dim} inverse={s.inverse}>{s.text}</Text>
  const lines = bandSegs(v).map((l, i) => (
    <Box key={'line:' + i}><Text wrap={v.watch.level === 'red' ? 'wrap' : 'truncate-end'}>{l.map(seg)}</Text></Box>
  ))
  // F279: the shift line under the band (none when unarmed); armed, the [ shift off ] press after it
  const sl = shiftLine({ ...v, shift })
  if (sl) lines.push(
    <Box key="band-shift" flexDirection="row">
      <Text wrap="truncate-end">{sl.map(seg)}{shift?.state === 'armed' ? ' ' : ''}</Text>
      {shift?.state === 'armed' && <Button key="shift-off" plain onPress={() => { void shiftOff($).catch(() => {}) }}>{tint(Text, 'shift off')}</Button>}
    </Box>,
  )
  const noteEls = notes.map((n, i) => {
    const rows = n.split('\n')
    const head = rows[0] ?? ''
    const color: Color | undefined = head.startsWith('✓') ? 'success' : head.startsWith('▲') ? 'warning' : head.startsWith('■') ? 'error' : undefined
    return (
      <Box key={'note:' + i} flexDirection="row" gap={2}>
        <Box flexDirection="column">
          <Text wrap="wrap"><Text color={color}>{head.slice(0, 1)}</Text>{head.slice(1)}</Text>
          {rows.slice(1).map(r => <Text dimColor={r.startsWith('  ') && !r.startsWith('    ')} wrap="truncate-end">{r}</Text>)}
        </Box>
        <Button key={'ok:' + i} onPress={() => { void update($, notesA, xs => xs.filter((_, j) => j !== i)) }}>{tint(Text, 'ok')}</Button>
      </Box>
    )
  })
  // F206: the quick words under the band - press only, no hotkeys: the band sits above the prompt,
  // where a letter is typing; push joins them when a release is ready
  const quick = (
    <Box key="quick" flexDirection="row" flexWrap="wrap" gap={1}>
      {quickWords(await read($, releaseA)).map(([word]) => (
        <Button key={'band-quick:' + word} plain onPress={() => sendQuick($, quickText(word), word)}>{tint(Text, word)}</Button>
      ))}
    </Box>
  )
  return <Box flexDirection="column">{lines}{quick}{noteEls}</Box>
}
