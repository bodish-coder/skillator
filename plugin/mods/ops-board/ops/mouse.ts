// B19: terminal mouse for the standalone app. SGR reports (CSI < b ; x ; y M/m) are taken
// out of stdin before readline sees it: a report's payload must never become typing, and
// typing must never be eaten as a report. Pure but for the two timers.
import type { Hit } from './draw'
import type { PointerAction } from './state'

export type Mouse = { x: number; y: number; button: number; release: boolean }
export const MOUSE_ON = '\x1b[?1000h\x1b[?1006h'
export const MOUSE_OFF = '\x1b[?1006l\x1b[?1000l'

const WAIT_MS = 140     // a key or report split across reads arrives within this; after it a lone Esc is the Esc key
const STALE_MS = 1000   // the late rest of a timed-out key or report is still dropped within this, counted from its time-out
const MAX = 32          // longer than any real report: garbage, never dispatched
const REPORT = /^\x1b\[<(\d{1,3});(\d{1,5});(\d{1,5})([Mm])$/
// What may still become a key sequence or a report: ESC, ESC O, ESC O 5, ESC [, ESC [ [ and ESC [ with parameter bytes.
const OPENING = /^\x1b(O\d?|\[(\[|[\x30-\x3f]*))?$/
// A300: the whole key sequences whose late rest is dropped: arrows, Home, End, F keys and their kin.
const KEY = /^\x1b(O\d?[A-HP-Sa-e]|\[\[[A-E]|\[[\d;]*[A-HP-SZa-e~^$@])$/
// One read that looks like the rest of a key and goes on with 3 or more characters is pasted text. shortcut: a shorter
// paste this soon after Esc can lose its start; a form that turns on bracketed paste would tell them apart.
const PASTE = /^(O[A-Za-z]|\[[\d;]*[A-Za-z])[^\x00-\x1f]{3,}$/

export function mouseInput(keyboard: (text: string) => void, mouse: (event: Mouse) => void, wait = WAIT_MS, stale = STALE_MS) {
  let buf = ''        // a possible report, not yet decided
  let late = false    // buf timed out: what was not a report has gone to the keyboard; never dispatched
  let held = ''       // chars of a late tail before its '<' or final byte: given back if it proves to be typing
  let typed = true    // every part of that tail was one char, as typed keys are
  let before = 0      // how much of held came in earlier reads
  let keys = ''       // that part, if it was typed
  let lone = ''       // what came one char at a time after ESC [ or ESC O: given back if no key comes of it
  let esc = ''        // an Esc just before the one in buf: some terminals send alt+arrow as ESC ESC [ A
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = 0         // when the timer ends: a read can come first in a busy moment
  let out = ''
  const stop = () => { clearTimeout(timer); timer = undefined }
  const start = (ms: number) => { due = performance.now() + ms; timer = setTimeout(expire, ms) }
  const reset = () => { stop(); buf = ''; late = false; held = ''; typed = true; before = 0; keys = ''; lone = ''; esc = '' }
  const expire = () => {
    stop()
    if (!late && buf !== '\x1b' && !buf.includes('<')) {
      // ESC [ or ESC O whose rest never came is no key, only alt+[ or alt+shift+O, which the board does not use
      const first = esc + lone
      reset()
      if (first) keyboard(first)
    } else if (!late) {
      // Escape alone stays a key; ESC [ < ... is a report cut short and never typing.
      const sent = buf.includes('<') ? esc : esc + buf
      if (sent) keyboard(sent)
      late = true
      held = esc = ''
      start(stale)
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
    if (late) out += keys + (ch >= ' ' && !buf.includes('<') ? held.slice(before) : '')
    else if (!buf.includes('<') && (buf === '\x1b' || ch >= ' ')) out += buf
    reset()
    step(ch)
  }
  return {
    write(chunk: string) {
      if (timer && performance.now() >= due) expire()
      if (late && !held && PASTE.test(chunk)) reset()
      before = held.length
      keys = typed ? held : ''
      if (late && chunk.length > 1) typed = false
      if (!late) stop()
      const open = !late && buf.length > 1 && !buf.includes('<') ? buf : ''
      for (const ch of chunk) step(ch)
      if (open && buf === open + chunk) lone = chunk.length === 1 ? lone + chunk : ''
      if (out) { keyboard(out); out = '' }
      // The rest of ESC [ or ESC O may come later than that of a lone Esc: no key is lost by the wait.
      if (buf && !timer) start(!late && (buf === '\x1b' || buf.includes('<')) ? wait : stale)
    },
    close() { reset(); out = '' },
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
