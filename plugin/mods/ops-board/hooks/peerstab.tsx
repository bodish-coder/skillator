import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, TextProps } from 'claude-code'
import { sendQuick } from './band'
import { plainText } from './lib/inbox'
import { isPeerCode, peerTabLines } from './lib/peers'
import { readPeers } from './messagestab'
import { tint } from './paint'

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>; Button: ElementConstructor<ButtonProps> }

// F279: the hand-over confirm - the live peer's code the owner pressed, or null. Cleared on a tab change.
const handoverA = atom({ plugin: 'ops-board', key: 'peersHandover' } as const, null)
const LABEL = 'hand over'
export const HANDOVER_TEXT = (code: string) => 'handover this session work to @' + code
export async function clearHandover($: EngineInterface) { await update($, handoverA, () => null) }

// F277: the Peers tab - text rows, already validated and stripped by hooks/lib/peers.ts, cut at
// cols - 3 as the Messages tab is. The host scrolls it. F279: each live row that is not this
// session ends with a `hand over` Button; the press asks first, and yes submits the fixed phrase
// to this session as if typed (sendQuick) - the mod runs no command and writes no peer file.
export async function PeersTab($: EngineInterface, els: Els, cols: number): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const lines = peerTabLines(await readPeers($), cols - 3, LABEL.length + 1)
  const live = new Set(lines.filter(l => l.handover && l.code).map(l => l.code!))
  const pending = await read($, handoverA)
  const confirm = pending && live.has(pending) && isPeerCode(pending) ? pending : null   // the peer left: no confirm
  const text = (segs: typeof lines[number]['segs']) =>
    <Text wrap="truncate-end">{segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{plainText(s.text)}</Text>)}</Text>
  const out: RenderElement[] = []
  for (const l of lines) {
    if (!(l.handover && l.code)) { out.push(<Box key={l.key}>{text(l.segs)}</Box>); continue }
    const code = l.code
    const button = <Button key={'peer-handover:' + code} plain onPress={() => { void update($, handoverA, () => code) }}>{tint(Text, LABEL)}</Button>
    out.push(l.below
      ? <Box key={'peer-row:' + code} flexDirection="column"><Box key={l.key}>{text(l.segs)}</Box><Box key={'peer-btn:' + code} paddingLeft={4}>{button}</Box></Box>
      : <Box key={'peer-row:' + code} flexDirection="row" gap={1}><Box key={l.key}>{text(l.segs)}</Box>{button}</Box>)
    if (confirm === code) out.push(
      <Box key="handover:confirm" flexDirection="row" gap={2}>
        <Text wrap="truncate-end" color="warning">{`  hand over to @${code}?`}</Text>
        <Button key="handover:yes" plain hotkey="y" onPress={() => {
          void clearHandover($).then(() => { if (isPeerCode(code)) sendQuick($, HANDOVER_TEXT(code)) })
        }}>{tint(Text, '[ yes ]')}</Button>
        <Button key="handover:no" plain hotkey="n" onPress={() => { void clearHandover($) }}>{tint(Text, '[ no ]')}</Button>
      </Box>,
    )
  }
  return out
}
