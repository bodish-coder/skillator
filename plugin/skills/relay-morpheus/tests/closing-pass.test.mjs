// F213: the closing verify-shifu pass of a gauntlet, from the board to the report path, with the real board
// scripts and stub verifiers, and the rules for it in their own sections of the command texts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const plugin = resolve(import.meta.dirname, '../../..')
const read = path => readFileSync(join(plugin, path), 'utf8').replaceAll('\r\n', '\n')
const flat = text => text.replace(/\s+/g, ' ')
const win = process.platform === 'win32'
const scripts = join(plugin, 'skills/tickets-zordon/scripts')
const section = (text, from, to) => {
  const at = text.indexOf(from)
  assert.ok(at >= 0, 'no section ' + from)
  const end = text.indexOf(to, at + from.length)
  return flat(text.slice(at, end < 0 ? undefined : end))
}

test('F213: a fixture run goes from Coded tickets to verdicts on the board and ends with the report path', { timeout: 300_000 }, async t => {
  const repo = mkdtempSync(join(tmpdir(), 'f213-pass-'))
  t.after(() => rmSync(repo, { recursive: true, force: true, maxRetries: 5 }))
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'f@example.test')
  writeFileSync(join(repo, 'TICKETS.md'), '# Tickets\n\n- [c] F1 — one [priority: P3]\n- [c] F2 — two [priority: P3]\n- [c] F3 — three [priority: P3]\n- [ ] F4 — not in the run [priority: P3]\n')
  git('add', '-A'); git('commit', '-q', '-m', 'fixture')
  const shifu = (...args) => execFileSync(process.execPath, [join(scripts, 'shifu.mjs'), ...args], { cwd: repo, encoding: 'utf8' }).trim()
  const meta = (...args) => win
    ? execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(scripts, 'ticket-meta.ps1'), ...args], { cwd: repo, encoding: 'utf8', env })
    : execFileSync('sh', [join(scripts, 'ticket-meta.sh'), ...args], { cwd: repo, encoding: 'utf8', env })
  const env = { ...process.env, TEAMS_STATUS_POSTS: 'off' }

  const selected = JSON.parse(shifu('select', 'verify', 'F1', 'F2', 'F3')).tickets.filter(x => x.state === 'Coded')
  assert.deepEqual(selected.map(x => x.id), ['F1', 'F2', 'F3'])

  const driver = read('skills/relay-morpheus/templates/marathon-workflow.js').split('// ---- nothing below is edited per run ----')[1]
  const plan = { run: 'RUN-0001', runWorktree: 'w', mode: 'sequential', phases: ['F1', 'F2', 'F3'].map((ticket, i) => [{ stage: i + 1, code: 'AAA' + i, ticket, files: [], done: 'its test passes', prompt: ticket }]) }
  const workflow = new Function('args', 'agent', 'phase', 'log', 'pipeline', `return (async () => { const PLAN = ${JSON.stringify(plan)};\n${driver}\n})()`)
  const verdicts = { F1: 'PASS', F2: 'OWNER', F3: 'FAIL' }
  const seen = []
  const rows = await workflow({ shifu: true, repo, tickets: selected.map(x => ({ ticket: x.id, row: x.line })) },
    (prompt, { label }) => { const id = label.split(':')[1]; seen.push(id); assert.match(prompt, /Read and run tests only: never edit code, commit, or touch TICKETS\.md/); assert.match(prompt, /^Done = its test passes\nRe-check every Done criterion against evidence gathered now/m); return { id, verdict: verdicts[id], evidence: 'checked ' + id, checks: [] } },
    () => {}, () => {}, (items, seat) => Promise.all(items.map(item => seat(item))))
  assert.deepEqual(seen, ['F1', 'F2', 'F3'])

  for (const r of rows) meta('verify', r.id, r.verdict.toLowerCase(), r.evidence)
  const board = readFileSync(join(repo, 'TICKETS.md'), 'utf8')
  assert.match(board, /- \[%\] F1 .*\[verified: PASS \d{4}-\d\d-\d\d\]/)
  assert.match(board, /- \[%\] F2 .*\[verified: OWNER \d{4}-\d\d-\d\d\]/)
  assert.match(board, /- \[~\] F3 .*\[verified: FAIL \d{4}-\d\d-\d\d\]/)
  assert.match(board, /- \[ \] F4 — not in the run/)

  const after = JSON.parse(shifu('select', 'verify', 'F1', 'F2', 'F3')).tickets
  const json = join(repo, 'run.json')
  writeFileSync(json, JSON.stringify({ command: 'verify-shifu', deep: false, unavailable: [],
    results: rows.map(r => ({ id: r.id, verdict: r.verdict, previous: 'Coded', state: after.find(x => x.id === r.id)?.state, evidence: r.evidence, checks: r.checks })) }))
  const path = shifu('report', json)
  assert.ok(path.endsWith('.html') && existsSync(path), path)
  assert.match(readFileSync(path, 'utf8'), /3 selected · 1 PASS · 1 FAIL · 1 OWNER/)
})

test('F213: marathon.md has the rules of the pass in its own section', () => {
  const s = section(read('skills/relay-morpheus/references/marathon.md'), '### After the last phase: verify-shifu (F213)', '\n**Run** (')
  assert.match(s, /Once per gauntlet run, after the final stage's landing .* and before the push question/)
  assert.match(s, /`\/pending-sentinel` has no such pass/)
  assert.match(s, /It never gates: a FAIL or OWNER is reported and the push is still asked/)
  assert.match(s, /Verify only the selected `tickets` whose `state` is `Coded`/)
  assert.match(s, /List the others \(already verified Testing rows, and the `unavailable` IDs\) in the end report as not verified/)
  assert.match(s, /2\. One fresh verifier per ticket, read and run tests only - never an edit, a commit or TICKETS\.md/)
  assert.match(s, /3\. Record each verdict: `ticket-meta verify <ID> pass\|fail\|owner <evidence>`/)
  assert.match(s, /shifu\.mjs report <run\.json>` - it prints the HTML report's path/)
  assert.match(s, /5\. The end report carries one line, before the push question: `verify-shifu: <n> verified - <p> PASS, <f> FAIL, <o> OWNER - report: <path>`/)
})

test('F213: the steps of the run call the pass, and the plan template shows it as its last phase', () => {
  const run = section(read('skills/relay-morpheus/references/marathon.md'), '5. After the coding phases', '\n### ')
  assert.match(run, /After `--finish` and before the push question: \*\*After the last phase: verify-shifu\*\* above, once; its line goes in the end report/)
  const template = read('skills/relay-morpheus/templates/marathon-workflow.js')
  const meta = new Function(`return ${/^export const meta = (\{[\s\S]*?^\})/m.exec(template)[1]}`)()
  assert.equal(meta.phases.at(-1).title, 'Verify')
  assert.match(meta.phases.at(-1).detail, /verify-shifu: one fresh verifier per ticket the run moved to Coded/)
})

test('F213: gauntlet-run makes the pass once at the end, gauntlet-plan shows and counts it, pending-sentinel has none', () => {
  const run = section(read('commands/gauntlet-run.md'), '5. After the last phase', '\n6. ')
  assert.match(run, /^5\. After the last phase and the final stage's landing, before the push question/)
  assert.match(run, /\(F213\), once - one fresh verifier per ticket this run built and moved to Coded \(read and run tests only\), each verdict recorded with `ticket-meta verify`, the `shifu\.mjs report` HTML written/)
  assert.match(run, /It never gates the push question\./)
  assert.doesNotMatch(run, /\bstops?\b|\bblocks?\b/)
  const land = section(read('commands/gauntlet-run.md'), '4. Land each phase', '\n5. ')
  assert.match(land, /A landed ticket goes to Coded `\[c\]`/)
  assert.match(land, /never done `\[x\]`: the closing pass below selects it/)
  assert.match(run, /The end report carries `verify-shifu: <n> verified - <p> PASS, <f> FAIL, <o> OWNER - report: <path>`/)
  const plan = section(read('commands/gauntlet-plan.md'), '2. Phases follow the mode', '\n3. ')
  assert.match(plan, /The phases shown end with `Verify`, the closing verify-shifu pass `\/gauntlet-run` makes once after the last phase/)
  assert.match(plan, /the agent count of step 5 counts those verifiers/)
  assert.doesNotMatch(read('commands/pending-sentinel.md'), /ticket-meta verify|shifu\.mjs/)
})
