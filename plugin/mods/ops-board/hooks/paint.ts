// PAINT and paint live in lib/board.ts (pure, shared with the standalone ops app).
import type { Color, ElementConstructor, RenderElement, TextProps } from 'claude-code'
export { PAINT, paint } from './lib/board'

export const BUTTON_BG: Color = '#2a3340'
export const BUTTON_ACTIVE_BG: Color = '#354860'

export function tint(
  Text: ElementConstructor<TextProps>,
  text: string,
  opts?: { active?: boolean; color?: Color; dimColor?: boolean; bold?: boolean },
): RenderElement {
  return Text({
    backgroundColor: opts?.active ? BUTTON_ACTIVE_BG : BUTTON_BG,
    color: opts?.color,
    dimColor: opts?.dimColor,
    bold: opts?.bold,
    children: text,
  })
}
