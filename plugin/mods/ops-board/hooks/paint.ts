// PAINT and paint live in lib/board.ts (pure, shared with the standalone ops app).
import type { Color, ElementConstructor, RenderElement, TextProps } from 'claude-code'
export { PAINT, paint } from './lib/board'

// B70: light button fill stands off the Claude pane; tabs use a warm fill.
export const BUTTON_BG: Color = '#7eb6e8'
export const BUTTON_FG: Color = '#0b2036'
export const BUTTON_ACTIVE_BG: Color = '#92ccff'
export const TAB_BG: Color = '#8a6828'
export const TAB_FG: Color = '#fff6e0'
export const TAB_ACTIVE_BG: Color = '#e0b15a'
export const TAB_ACTIVE_FG: Color = '#1a1408'

export function tint(
  Text: ElementConstructor<TextProps>,
  text: string,
  opts?: { active?: boolean; color?: Color; bold?: boolean },
): RenderElement {
  return Text({
    backgroundColor: opts?.active ? BUTTON_ACTIVE_BG : BUTTON_BG,
    color: opts?.active ? BUTTON_FG : opts?.color ?? BUTTON_FG,
    bold: opts?.active || opts?.bold,
    children: text,
  })
}

export function tabTint(
  Text: ElementConstructor<TextProps>,
  text: string,
  opts?: { active?: boolean },
): RenderElement {
  return Text({
    backgroundColor: opts?.active ? TAB_ACTIVE_BG : TAB_BG,
    color: opts?.active ? TAB_ACTIVE_FG : TAB_FG,
    bold: opts?.active,
    children: text,
  })
}
