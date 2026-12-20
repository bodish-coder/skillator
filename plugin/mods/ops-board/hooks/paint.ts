// PAINT and paint live in lib/board.ts (pure, shared with the standalone ops app).
import type { Color, ElementConstructor, RenderElement, TextProps } from 'claude-code'
export { PAINT, paint } from './lib/board'

export const BUTTON_BG: Color = '#192638'
export const BUTTON_ACTIVE_BG: Color = '#92ccff'

export function tint(
  Text: ElementConstructor<TextProps>,
  text: string,
  opts?: { active?: boolean; color?: Color; dimColor?: boolean; bold?: boolean },
): RenderElement {
  return Text({
    backgroundColor: opts?.active ? BUTTON_ACTIVE_BG : BUTTON_BG,
    color: opts?.active ? '#0b2036' : opts?.color ?? '#dceaff',
    dimColor: opts?.dimColor,
    bold: opts?.active || opts?.bold,
    children: text,
  })
}
