import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, TextProps } from 'claude-code'
import { isPeerCode } from './lib/peers'
import { orchTabLines, orchView } from './lib/orch'
import type { Call } from './lib/calls'
import { runCall } from './lib/host'
import { readOrch, readPeers, pollOrch } from './messagestab'
import { plainText } from './lib/inbox'
import { say } from './logtab'
import { tint } from './paint'

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>; Button: ElementConstructor<ButtonProps> }

// F306b: the Orchestrator tab - shift-cortana's manual orchestrator (hooks/lib/orch.ts), drawn
// read-only: the pool, the lead chip (pinned vs auto), a route-around banner on a fallback, and
// one row per live participant with cli / profile / headroom / last-seen / assignment and whether
// it is listening or idle (an idle row is dim: it acts only at its next listen-loop turn). The
// four buttons (lead / switch / clear pin / off) shell a FIXED shift.mjs command (the band's
// shift-off precedent) - the code re-checked with isPeerCode at the press; the mod writes nothing.

// One fixed owner press: the call, a toast of its first line, then a re-read. One in flight.
let busy = false
async function press($: EngineInterface, call: Call, args: string[]): Promise<void> {
  if (busy) return
  if ((call === 'orchestrate-lead' || call === 'orchestrate-switch') && !isPeerCode(args[0] ?? '')) return
  busy = true
  try {
    const r = await runCall($, call, args)
    const line = (r.err.split(/\r?\n/).find(l => l.trim()) ?? r.out.split(/\r?\n/).find(l => l.trim()) ?? `orchestrate exited ${r.code}`)
      .replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, 200)
    say($, line || `orchestrate exited ${r.code}`, { timeoutMs: 8000 })
    await pollOrch($)
  } finally { busy = false }
}

export async function OrchestratorTab($: EngineInterface, els: Els, cols: number): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const pv = await readPeers($)
  const now = pv?.now ?? await $.clock.now()
  const view = orchView(await readOrch($), pv?.live ?? [], now)
  const lines = orchTabLines(view, cols - 3, now)
  const text = (segs: typeof lines[number]['segs']) =>
    <Text wrap="truncate-end">{segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{plainText(s.text)}</Text>)}</Text>
  const out: RenderElement[] = []
  if (view) {
    // header keys: off, and clear pin only when a pin is set
    out.push(
      <Box key="orch:keys" flexDirection="row" flexWrap="wrap" gap={2}>
        <Button key="orch:off" plain dimColor hotkey="o" onPress={() => { void press($, 'orchestrate-off', []) }}>{tint(Text, 'off', { dimColor: true })}</Button>
        {view.lead.pin && <Button key="orch:clear" plain dimColor hotkey="x" onPress={() => { void press($, 'orchestrate-clear', []) }}>{tint(Text, 'clear pin', { dimColor: true })}</Button>}
      </Box>,
    )
  }
  for (const l of lines) {
    if (!(l.code && !l.isLead)) { out.push(<Box key={l.key}>{text(l.segs)}</Box>); continue }
    const code = l.code
    // a pin already set -> switch; else -> lead (both re-validated and re-checked by shift.mjs)
    const sw = !!l.pinExists
    const button = (
      <Button key={(sw ? 'orch:switch:' : 'orch:lead:') + code} plain
        onPress={() => { void press($, sw ? 'orchestrate-switch' : 'orchestrate-lead', [code]) }}>
        {tint(Text, sw ? 'switch' : 'lead')}
      </Button>
    )
    out.push(
      <Box key={'orch:rowline:' + code} flexDirection="row" gap={1}><Box key={l.key}>{text(l.segs)}</Box>{button}</Box>,
    )
  }
  if (view) out.push(<Box key="orch:help"><Text dimColor wrap="truncate-end">add / drop / reassign: shift.mjs orchestrate add|drop|lead|switch (CLI)</Text></Box>)
  return out
}
