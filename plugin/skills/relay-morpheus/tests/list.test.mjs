// B62: `list` in both ports prints the same lines as before it became one pass over the run files,
// and it stays quick with many runs. The expected text is the output of the shell port before that change.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const HOOKS = process.env.RELAY_HOOKS ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'hooks')
const win = process.platform === 'win32'
const SH = ['C:/Program Files/Git/bin/sh.exe', 'C:/Program Files/Git/usr/bin/sh.exe'].find(existsSync) ?? 'sh'
const ports = [['sh', SH, [join(HOOKS, 'relay-morpheus.sh').replaceAll('\\', '/'), 'list'], false],
  ['ps1', 'powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(HOOKS, 'relay-morpheus.ps1'), '-Mode', 'list'], !win]]

const stages = rows => ['| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|', ...rows.map(([n, st]) => `| ${n} | work | ${st} | - | - | - |`)]
const RUNS = {
  'run-1-first.md': ['# RUN-0001 - first run', 'plan: docs/one.md', 'owner: @vidul', 'worktree: /w/one', '', '## Stages', ...stages([[1, 'x'], [2, '~'], [3, '!'], [4, '?'], [5, ' '], [6, '>'], [7, '-']])],
  'run-0002-second.md': ['# RUN-0002 - a title that is longer than the column of forty-two cells', 'plan: none', '', '## Stages', ...stages([[8, 'x']]), 'owner: @after-the-header', 'worktree: /not/this'],
  'run-0010-third.md': ['# RUN-0010 - no stages', 'plan: ', 'seat: code-review', '', '## Stages'],
}
const WANT = `RUN-0001  first run                                   3/7 done  (stage 2,3,4 open)
          plan: docs/one.md
          owner: @vidul
          worktree: /w/one
          resume: continue RUN-0001
RUN-0002  a title that is longer than the column of forty-two cells  1/1 done
          plan: none
          resume: continue RUN-0002
RUN-0010  no stages                                   0/0 done
          plan: 
          gauntlet-usage: yes
          resume: continue RUN-0010
`

function fixture(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), 'relay-list-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 5 }))
  mkdirSync(join(cwd, '.skillator'))
  for (const [name, lines] of Object.entries(files)) writeFileSync(join(cwd, '.skillator', name), lines.join('\n') + '\n')
  return cwd
}
const list = (bin, args, cwd) => {
  const r = spawnSync(bin, args, { cwd, encoding: 'utf8', timeout: 120_000, env: { ...process.env, RELAY_DIR: '.skillator' } })
  assert.equal(r.status, 0, String(r.error ?? r.stderr))
  return r.stdout.replaceAll('\r\n', '\n')
}

test('B62 sh: list of 60 runs ends within the 30 seconds that the board gave it before', t => {
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['run-' + String(i + 1).padStart(4, '0') + '-many.md', RUNS['run-1-first.md']]))
  const at = Date.now()
  assert.equal(list(ports[0][1], ports[0][2], fixture(t, files)).match(/^RUN-/gm).length, 60)
  assert.ok(Date.now() - at < 30_000, 'took ' + (Date.now() - at) + ' ms')
})

for (const [port, bin, args, skip] of ports) {
  test(`B62 ${port}: list prints the same lines as before the change`, { skip }, t => {
    assert.equal(list(bin, args, fixture(t, RUNS)), WANT)
  })
  test(`B62 ${port}: list without a run says so`, { skip }, t => {
    assert.equal(list(bin, args, fixture(t, {})), 'no runs in .skillator\n')
  })
}
