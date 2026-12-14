// F279 shift-cortana: the repo arm file and the shift log (DESIGN 4b).
// Armed iff <common>/skillator/shift-cortana/on exists and its mtime is under ARM_DAYS old;
// the JSON inside (by/at/expires) is for display only. Disarm is the absence of `on`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const ARM_DAYS = 7
const DAY = 864e5

export const shiftDir = common => join(common, 'skillator', 'shift-cortana')
const onFile = common => join(shiftDir(common), 'on')

// `by` lands in a log line and in JSON the board renders: anything odd becomes @unknown.
const cleanBy = by => (typeof by === 'string' && /^@?[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(by) ? by : '@unknown')

export function logLine(common, text, now = new Date()) {
  mkdirSync(shiftDir(common), { recursive: true })
  appendFileSync(join(shiftDir(common), 'log'), `${now.toISOString()} ${String(text).replace(/[\r\n]+/g, ' ')}\n`)
}

export function readArm(common, now = new Date()) {
  let st
  try { st = statSync(onFile(common)) } catch { return { state: 'off', by: null, at: null, expires: null } }
  const state = +now - st.mtimeMs < ARM_DAYS * DAY ? 'armed' : 'expired'
  let j = null
  try { j = JSON.parse(readFileSync(onFile(common), 'utf8')) } catch { /* bad JSON: armed by mtime */ }
  const str = v => (typeof v === 'string' && v.length <= 64 && !/[\x00-\x1f\x7f]/.test(v) ? v : null)
  return { state, by: (j && str(j.by)) || '?', at: j && str(j.at), expires: j && str(j.expires) }
}

const noteExpired = (common, prior, now) => {
  if (prior.state === 'expired') logLine(common, `expired (armed by ${prior.by} at ${prior.at ?? '?'})`, now)
}

export function arm(common, { by, now = new Date() } = {}) {
  const prior = readArm(common, now)
  noteExpired(common, prior, now)
  by = cleanBy(by)
  const at = now.toISOString(), expires = new Date(+now + ARM_DAYS * DAY).toISOString()
  const f = onFile(common), tmp = `${f}.${process.pid}.tmp`
  mkdirSync(shiftDir(common), { recursive: true })
  writeFileSync(tmp, JSON.stringify({ v: 1, by, at, expires }) + '\n')
  utimesSync(tmp, now, now)   // the mtime is the arm clock; keep it on the injected now
  renameSync(tmp, f)
  const rearmed = prior.state === 'armed'
  logLine(common, `${rearmed ? 're-armed' : 'armed'} by ${by} until ${expires}`, now)
  return { by, at, expires, rearmed }
}

export function disarm(common, { by, now = new Date() } = {}) {
  if (!existsSync(onFile(common))) return 'not armed'
  noteExpired(common, readArm(common, now), now)
  try { unlinkSync(onFile(common)) } catch (e) { if (e.code === 'ENOENT') return 'not armed'; throw e }
  logLine(common, `disarmed by ${cleanBy(by)}`, now)
  return 'disarmed'
}
