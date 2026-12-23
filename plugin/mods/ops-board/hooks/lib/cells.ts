// Terminal cells of a string: graphemes, with wide (East Asian, emoji) ones two cells and marks
// none. Shared by the ops app's drawing (ops/draw.ts) and the F215 insight rows (insights.ts).
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export const parts = (s: string) => [...graphemes.segment(s)].map(x => x.segment)
export const cellWidth = (s: string): number => {
  if (/^[\p{Mark}\u200d\ufe0e\ufe0f]+$/u.test(s)) return 0
  const c = s.codePointAt(0) ?? 0
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(s) || c >= 0x1100 && (c <= 0x115f || c >= 0x2329 && c <= 0x232a || c >= 0x2e80 && c <= 0xa4cf || c >= 0xac00 && c <= 0xd7a3 || c >= 0xf900 && c <= 0xfaff || c >= 0xfe10 && c <= 0xfe19 || c >= 0xfe30 && c <= 0xfe6f || c >= 0xff01 && c <= 0xff60 || c >= 0xffe0 && c <= 0xffe6 || c >= 0x20000) ? 2 : 1
}
export const cells = (s: string): number => parts(s).reduce((n, g) => n + cellWidth(g), 0)
export const prefix = (s: string, room: number): string => {
  let out = '', n = 0
  for (const g of parts(s)) { n += cellWidth(g); if (n > room) break; out += g }
  return out
}
export const cut = (s: string, room: number) => (cells(s) <= room ? s : prefix(s, Math.max(0, room - 1)) + '…')
