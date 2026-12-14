#!/usr/bin/env node
// F279 test fixture: stands in for a launched session (the SKILLATOR_SHIFT_LAUNCHER target).
// argv: <cli> <code> <sid>; env = what the launch wrapper would set; cwd = the repo.
// It beats on peers every 5 s (F278's keepalive stand-in), accepts each handoff of a ticket on
// its owner's queue that names it as [working:], and stops on its own: 10 s with nothing on its
// queue -> `shift: nothing was handed to me` (the launch prompt's guard); else 30 s idle.
// FAKE_NO_BEAT=1 never beats; FAKE_NO_ACCEPT=1 never replies; FAKE_LATE_S=<n> sleeps first;
// FAKE_GUARD_S=<n> replaces the 10 s nothing-handed guard; FAKE_PID_DIR=<dir> gets <code>.pid
// (so a test can prove nothing killed it, then kill it itself) and <code>.log (its stdout).
// Hard cap 90 s: a fixture never outlives its test.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as P from '../../../peers-uhura/scripts/peers.mjs'

const PEERS = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'peers-uhura', 'scripts', 'peers.mjs')
const [cli, code, sid] = process.argv.slice(2)
if (!P.CODE_RE.test(code ?? '') || !sid) { process.stderr.write('usage: fake-session.mjs <cli> <code> <sid>\n'); process.exit(2) }
const repo = process.cwd()
const env = { ...process.env, SKILLATOR_PEERS_KEEPALIVE: 'off' }
if (cli === 'claude') { env.CLAUDE_CODE_SESSION_ID = sid; delete env.SKILLATOR_SESSION } else env.SKILLATOR_SESSION = '@' + code
const peers = (...a) => spawnSync(process.execPath, [PEERS, ...a], { cwd: repo, env, encoding: 'utf8', windowsHide: true })
const pidDir = process.env.FAKE_PID_DIR || null
if (pidDir) writeFileSync(join(pidDir, code + '.pid'), String(process.pid))
const say = l => { process.stdout.write(l + '\n'); if (pidDir) appendFileSync(join(pidDir, code + '.log'), l + '\n') }
const guardMs = /^\d+$/.test(process.env.FAKE_GUARD_S ?? '') ? +process.env.FAKE_GUARD_S * 1000 : 10_000
const sleep = ms => new Promise(r => setTimeout(r, ms))

function ownerOf() {
  try {
    const l = readFileSync(join(repo, '.skillator', 'sessions', code + '.owner'), 'utf8').split(/\r?\n/)
    return l[1] === `session: ${sid}` ? l[0] : '-'
  } catch { return '-' }
}
function onMyQueue(id) {
  let line
  try { line = readFileSync(join(repo, 'TICKETS.md'), 'utf8').split(/\r?\n/).find(l => new RegExp(`^- \\[.\\] ${id} `).test(l)) } catch { return false }
  if (!line || !new RegExp(`\\[working: @?${code}\\]`).test(line)) return false
  const o = /\[owner: (@[^\]\s]+)\]/.exec(line)?.[1] ?? '-'
  return o === ownerOf()
}

const t0 = Date.now()
if (/^\d+$/.test(process.env.FAKE_LATE_S ?? '')) await sleep(+process.env.FAKE_LATE_S * 1000)
const answered = new Set()
let lastWork = Date.now(), lastBeat = 0, had = false
const dir = P.peersDir(repo)?.dir
while (Date.now() - t0 < 90_000) {
  if (process.env.FAKE_NO_BEAT !== '1' && Date.now() - lastBeat >= 5000) { peers('beat'); lastBeat = Date.now() }
  for (const m of dir ? P.readBus(dir).map(P.cleanPeerMsg).filter(Boolean) : []) {
    if (m.to !== '@' + code || m.kind !== 'handoff' || !m.ticket || answered.has(m.id)) continue
    if (!onMyQueue(m.ticket)) continue
    answered.add(m.id); had = true; lastWork = Date.now()
    if (process.env.FAKE_NO_ACCEPT !== '1') peers('send', m.from, 'reply', '--re', m.id, '--ticket', m.ticket, '--text', 'accepted')
  }
  if (!had && Date.now() - lastWork > guardMs) { say('shift: nothing was handed to me'); break }
  if (had && Date.now() - lastWork > 30_000) break
  await sleep(500)
}
if (process.env.FAKE_NO_BEAT !== '1') peers('end')
