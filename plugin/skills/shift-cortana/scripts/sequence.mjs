// F279 shift-cortana: the owner's ordered target list (~/.skillator/shift) and the profile
// discovery it resolves names through. Pure reads; nothing here launches or writes.
import { existsSync, readdirSync, readFileSync } from 'node:fs'

export const TERMS = "shift-cortana moves your work between profiles you hold yourself. It does not create accounts, share or borrow credentials, or spread use across accounts where a provider's terms forbid it; each profile line in ~/.skillator/shift is your statement that the profile is yours to use under its provider's terms."

const norm = p => p.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')
export const profileKey = d => (process.platform === 'win32' ? norm(d).toLowerCase() : norm(d))

// ponytail: copy of mods/ops-board/ops/status.ts discover (KINDS + profiles file) - keep in step;
// sequence.test.mjs has a parity test. status.ts ships with the mod as TS, not importable here.
const KINDS = [
  ['claude', '.claude', '.claude-'], ['codex', '.codex', '.codex-'],
  ['cursor', '.cursor', '.cursor-'], ['agy', '.gemini/antigravity-cli', '.agy-'],
  ['muse', '.muse', '.muse-'], ['grok', '.grok', '.grok-'],
]

export function discover(home) {
  home = norm(home)
  let names = []
  try { names = readdirSync(home, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() } catch { /* no home */ }
  const out = []
  for (const [cli, def, prefix] of KINDS) {
    if (existsSync(`${home}/${def}`)) out.push({ name: cli, cli, dir: `${home}/${def}` })
    for (const n of names) if (n.startsWith(prefix)) out.push({ name: n.slice(1), cli, dir: `${home}/${n}` })
  }
  let text = ''
  try { text = readFileSync(`${home}/.skillator/profiles`, 'utf8') } catch { return out }
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)\s+(.+)$/.exec(line.trim())
    if (!m || m[1].startsWith('#')) continue
    const dir = norm(m[3].replace(/^~(?=$|[\\/])/, home))
    const i = out.findIndex(p => profileKey(p.dir) === profileKey(dir))
    if (m[1] === '-') { if (i >= 0) out.splice(i, 1) }
    else if (i >= 0) out[i] = { name: m[1], cli: m[2], dir: out[i].dir }
    else out.push({ name: m[1], cli: m[2], dir })
  }
  return out
}

export const sequenceFile = (env, home) => env.SKILLATOR_SHIFT_FILE || `${home}/.skillator/shift`

const HANDLE = /^@[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

// Fail soft: a bad or unknown line is reported and skipped, never fatal.
export function readSequence(text, profiles) {
  const entries = [], errors = []
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    let m = /^profile\s+(\S+)$/.exec(line)
    if (m) {
      const p = profiles.find(x => x.name === m[1])
      if (p) entries.push({ kind: 'profile', name: p.name, cli: p.cli, dir: p.dir })
      else errors.push(`unknown profile ${m[1]}`)
      return
    }
    m = /^team\s+(\S+)$/.exec(line)
    if (m && HANDLE.test(m[1])) { entries.push({ kind: 'team', handle: m[1] }); return }
    errors.push(`bad line ${i + 1}: ${line}`)
  })
  return { entries, errors }
}
