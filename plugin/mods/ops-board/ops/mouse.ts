// B19: terminal mouse for the standalone app. SGR reports (CSI < b ; x ; y M/m) are taken
// out of stdin before readline sees it: a report's payload must never become typing, and
// typing must never be eaten as a report. Pure but for the two timers.
import type { Hit } from './draw'
import type { PointerAction } from './state'

export type Mouse = { x: number; y: number; button: number; release: boolean }
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h'
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l'

const WAIT_MS = 140     // a key or report split across reads arrives within this; after it a lone Esc is the Esc key
const STALE_MS = 1000   // the late rest of a timed-out key or report is still dropped within this, counted from its last part
const MAX = 32          // longer than any real report: garbage, never dispatched
const REPORT = /^\x1b\[<(\d{1,3});(\d{1,5});(\d{1,5})([Mm])$/
// What may still become a key sequence or a report: ESC, ESC O, ESC [, ESC [ [ and ESC [ with parameter bytes.
const OPENING = /^\x1b(O|\[(\[|[\x30-\x3f]*))?$/
// A300: the whole key sequences whose late rest is dropped: arrows, Home, End, F keys and their kin.
const KEY = /^\x1b(O[A-HP-Sa-e]|\[\[[A-E]|\[[\d;]*[A-HP-SZa-e~^$@])$/

export function mouseInput(keyboard: (text: string) => void, mouse: (event: Mouse) => void, wait = WAIT_MS, stale = STALE_MS) {
  let buf = ''        // a possible report, not yet decided
  let late = false    // buf timed out: what was not a report has gone to the keyboard; never dispatched
  let held = ''       // chars of a late tail before its '<' or final byte: given back if it proves to be typing
  let typed = true    // every part of that tail was one char, as typed keys are
  let esc = ''        // an Esc just before the one in buf: some terminals send alt+arrow as ESC ESC [ A
  let timer: ReturnType<typeof setTimeout> | undefined
  let out = ''
  const reset = () => { buf = ''; late = false; held = ''; typed = true; esc = '' }
  const expire = () => {
    timer = undefined
    if (!late) {
      // Escape alone stays a key; ESC [ < ... is a report cut short and never typing.
      const keys = buf.includes('<') ? esc : esc + buf
      if (keys) keyboard(keys)
      late = true
      held = esc = ''
      timer = setTimeout(expire, stale)
    } else {
      if (held && typed) keyboard(held)
      reset()
    }
  }
  const step = (ch: string) => {
    if (!buf) {
      if (ch === '\x1b') buf = ch
      else out += ch
      return
    }
    const next = buf + ch
    if (buf.includes('<') && ch >= '\x40' && ch <= '\x7e' && (!late || ch === 'M' || ch === 'm')) {
      // The CSI's final byte ends it: a report, or a control sequence dropped. A late tail
      // ends only on a report's own final - a letter typed after the wait stays typing.
      out += esc
      const m = REPORT.exec(next)
      if (m && !late && +m[2]! > 0 && +m[3]! > 0) {
        if (out) { keyboard(out); out = '' }
        mouse({ button: +m[1]!, x: +m[2]!, y: +m[3]!, release: m[4] === 'm' })
      }
      reset()
      return
    }
    // A300: the Esc went out as a key, so its late rest must not act as typed keys. shortcut: a [ or O and then such
    // a letter, typed this soon after Esc, looks the same and is dropped too. O alone is a command (shift off), but a
    // lost key is safer than a false D.
    if (late && KEY.test(next)) { reset(); return }
    if (OPENING.test(next)) {
      if (late && !buf.includes('<')) held += ch
      buf = next.length > MAX ? '\x1b[<' : next
      if (next.length > MAX) late = true
      return
    }
    if (!late && buf === '\x1b' && ch === '\x1b') { out += esc; esc = ch; return }
    // Not a report. Before '<' it is an ordinary key sequence (an arrow, alt+x): whole to
    // readline. After '<' it is a broken report: dropped, the char that broke it kept. A control
    // char ends a sequence cut short, which readline would join to it: dropped too.
    out += esc
    if (late) out += held
    else if (!buf.includes('<') && (buf === '\x1b' || ch >= ' ')) out += buf
    reset()
    step(ch)
  }
  return {
    write(chunk: string) {
      if (late && chunk.length > 1) typed = false
      clearTimeout(timer)
      timer = undefined
      for (const ch of chunk) step(ch)
      if (out) { keyboard(out); out = '' }
      // ESC [ or ESC O with no rest is no key: it waits for its last byte, however late.
      if (late || buf === '\x1b' || buf.includes('<')) timer = setTimeout(expire, late ? stale : wait)
    },
    close() { clearTimeout(timer); timer = undefined; reset(); out = '' },
  }
}

// What a report asks of the board drawn last: a left press on a drawn target, or the wheel
// as the arrow keys. Release, drag, other buttons, modifiers and off-screen are nothing.
export function mouseTarget(e: Mouse, hits: Hit[], cols: number, rows: number): PointerAction | null {
  if (e.release || e.x > cols || e.y > rows) return null
  if (e.button === 64 || e.button === 65) return { kind: 'key', key: { name: e.button === 64 ? 'up' : 'down' } }
  if (e.button !== 0) return null
  return hits.find(h => h.y === e.y && e.x >= h.x && e.x < h.x + h.width)?.action ?? null
}
