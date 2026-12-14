// F279 T12 (DESIGN 12b): shift-cortana's repo arm as the board sees it - read-only.
// <common git dir>/skillator/shift-cortana/on: armed iff present and its mtime is under 7 days
// (the same rule as arm.mjs readArm and usage-watch); the JSON inside (by/at/expires) is for
// display only and never extends the arm. Pure but for the injected reads: the mod (band.tsx)
// and the ops app (ops/engine.ts) both use it. The board never writes, deletes or arms `on`.

export type ShiftState = 'armed' | 'expired' | 'off'
export type ShiftView = { state: ShiftState; by: string | null; at: string | null; expires: string | null }
export type ShiftIO = { stat(p: string): Promise<{ mtimeMs: number } | null>; read(p: string): Promise<string> }

export const SHIFT_ARM_DAYS = 7
const DAY = 864e5
export const SHIFT_OFF: ShiftView = { state: 'off', by: null, at: null, expires: null }
export const shiftFile = (common: string) => common.replace(/\\/g, '/').replace(/\/+$/, '') + '/skillator/shift-cortana/on'

// A value from the file is shown only when short and plain; `by` only as a handle or a code.
const str = (v: unknown) => (typeof v === 'string' && v.length <= 64 && !/[\x00-\x1f\x7f-\x9f]/.test(v) ? v : null)
const BY_RE = /^@?[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export function parseShift(text: string, mtimeMs: number, now: number): ShiftView {
  const state: ShiftState = now - mtimeMs < SHIFT_ARM_DAYS * DAY ? 'armed' : 'expired'
  let j: Record<string, unknown> | null = null
  try { const v: unknown = JSON.parse(text); if (v && typeof v === 'object') j = v as Record<string, unknown> } catch { /* bad JSON: armed by mtime */ }
  const by = j ? str(j.by) : null
  return { state, by: by && BY_RE.test(by) ? by : '?', at: j ? str(j.at) : null, expires: j ? str(j.expires) : null }
}

export async function readShift(common: string, now: number, io: ShiftIO): Promise<ShiftView> {
  const f = shiftFile(common)
  let st: { mtimeMs: number } | null = null
  try { st = await io.stat(f) } catch { st = null }
  if (!st) return SHIFT_OFF
  let text = ''
  try { text = await io.read(f) } catch { /* unreadable: armed by mtime, by ? */ }
  return parseShift(text, st.mtimeMs, now)
}

export const shiftBy = (v: ShiftView) => (!v.by || v.by === '?' ? '?' : v.by.startsWith('@') ? v.by : '@' + v.by)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function until(v: ShiftView, now: number): string {
  const e = v.expires ? Date.parse(v.expires) : NaN
  const a = v.at ? Date.parse(v.at) : NaN
  const t = !Number.isNaN(e) ? e : !Number.isNaN(a) ? a + SHIFT_ARM_DAYS * DAY : now + SHIFT_ARM_DAYS * DAY
  const d = new Date(t)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

// The band's words: armed `shift armed by @<code> until <MMM D>` (narrow `shift on @<code>`),
// expired `shift expired - re-arm with shift on`, off null (no line).
export function shiftText(v: ShiftView | null, narrow: boolean, now: number): string | null {
  if (!v || v.state === 'off') return null
  if (v.state === 'expired') return 'shift expired - re-arm with shift on'
  return narrow ? `shift on ${shiftBy(v)}` : `shift armed by ${shiftBy(v)} until ${until(v, now)}`
}
export const shiftToast = (v: ShiftView) => `shift armed by ${shiftBy(v)}`
// The arm's identity for the toast: its at, else (bad JSON) nothing to compare - toast once.
export const shiftKey = (v: ShiftView | null) => (v && v.state === 'armed' ? v.at ?? '?' : null)
// The fixed call's result: exit 0 the disarm toast, else the first stderr (or stdout) line.
export const shiftOffToast = (r: { code: number; out: string; err: string }) =>
  r.code === 0 ? 'shift off - disarmed' : (r.err.split(/\r?\n/).find(l => l.trim()) ?? r.out.split(/\r?\n/).find(l => l.trim()) ?? `shift off failed (exit ${r.code})`).replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, 200)
