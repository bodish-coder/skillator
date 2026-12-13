import type { BoxProps, ElementConstructor, EngineInterface, RenderElement, TextProps } from 'claude-code'
import { plainText } from './lib/inbox'
import { peerTabLines } from './lib/peers'
import { readPeers } from './messagestab'

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps> }

// F277: the Peers tab - read-only text rows (no Button, no hotkey), already validated and
// stripped by hooks/lib/peers.ts, cut at cols - 3 as the Messages tab is. The host scrolls it.
export async function PeersTab($: EngineInterface, els: Els, cols: number): Promise<RenderElement[]> {
  const { Box, Text } = els
  return peerTabLines(await readPeers($), cols - 3).map(l => (
    <Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{plainText(s.text)}</Text>)}</Text></Box>
  ))
}
