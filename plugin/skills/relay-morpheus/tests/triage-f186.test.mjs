import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const root = resolve(import.meta.dirname, '..')
const template = readFileSync(join(root, 'templates/marathon-workflow.js'), 'utf8')
const scope = 'Keep export within the existing schema'
const results = [
  { ticket: 'F1', verdict: 'REJECT', scope: 'Export link', risk: 'low', why: 'Already available' },
  { ticket: 'F2', verdict: 'ACCEPT', scope, risk: 'high', why: 'The file format is a public contract' },
  { ticket: 'F3', verdict: 'NEEDS-INFO', scope: 'Report layout', risk: 'medium', why: 'The owner must choose a layout' },
]

const stages = results.map((result, i) => ({
  stage: i + 1, code: 'AAA' + (i + 1), ticket: result.ticket,
  files: [`file-${i}.md`], done: 'Check the published result', prompt: 'Implement ' + result.ticket,
}))

const driver = template.split('// ---- nothing below is edited per run ----')[1]
const workflow = new Function('args', 'agent', 'phase', 'log', 'pipeline',
  'return (async () => { const PLAN = ' + JSON.stringify({
    run: 'RUN-0001', runWorktree: 'run-root', mode: 'parallel', phases: [stages],
  }) + ';\n' + driver + '\n})()')

test('Workflow triages every selected pending stage and verifies only ACCEPT with host checks', async () => {
  const calls = []
  let decision = 'APPROVE'
  const agent = (prompt, { label, model }) => {
    calls.push({ prompt, label, model })
    if (label.includes('triage:')) return results.find(result => label.endsWith('triage:' + result.ticket))
    return { ticket: 'F2', decision, evidence: 'Done check passes', why: 'Revise the changed file' }
  }
  const pipeline = (items, ...seats) => Promise.all(items.map(async item => {
    let previous
    for (const [i, seat] of seats.entries()) previous = await (i ? seat(previous, item) : seat(item))
    return previous
  }))
  const run = args => workflow({ phase: 1, ...args }, agent, () => {}, () => {}, pipeline)

  assert.deepEqual((await run({ triage: true, stages: [1, 2, 3] })).map(row => row.triage), results)
  assert.equal(calls.length, 3)
  assert.ok(calls.every(({ label, prompt }) => label.includes('triage:') && prompt.includes('Read only.')))
  await assert.rejects(run({}), /record triage/)
  await assert.rejects(run({ accepted: { 1: results[0] } }), /valid ACCEPT/)
  await assert.rejects(run({ accepted: { 3: results[2] } }), /valid ACCEPT/)
  const args = { accepted: { 2: results[1] }, worktrees: { 2: 'ticket-root' } }
  const prepared = await run({ ...args, prepare: true })
  assert.deepEqual(prepared.map(row => row.ticket), ['F2'])
  assert.match(prepared[0].prompt, new RegExp('high risk.*' + scope))
  assert.match(prepared[0].prompt, /ticket-root/)
  await assert.rejects(run(args), /requires the host's/)
  await assert.rejects(run({ ...args, checked: { 2: { report: 'Checks passed' } } }), /requires the host's/)
  await assert.rejects(run({ ...args, checked: { 2: { gate: { status: 'blocked' } } } }), /requires the host's/)
  assert.equal(calls.length, 3)
  const checked = { 2: { report: 'Build report', gate: { status: 'pass', exit: 0, log: 'gate.log' } } }
  await assert.rejects(run({ ...args, checked }), /requires the recorded reviewer route/)
  checked[2].route = {
    stage: 2, base: 'a'.repeat(40), risk: 'high', files: ['changed.tsx'],
    reviewers: [{ seat: 'code-review', tier: 'deep' }, { seat: 'a11y-toph', tier: 'build' }],
  }
  const reviewed = await run({ ...args, checked })
  assert.deepEqual(reviewed.map(row => row.ticket), ['F2'])
  assert.equal(reviewed[0].verdict.passed, true)
  assert.deepEqual(calls.slice(3).map(({ label, model }) => [label, model]), [
    ['AAA2 code-review:F2', 'fable'], ['AAA2 a11y-toph:F2', 'opus'],
  ])
  assert.match(calls[3].prompt, /Risk: high/)
  assert.match(calls[3].prompt, /Changed files: \["changed.tsx"\]/)
  assert.match(calls[3].prompt, /Host checks: passed \(log: gate.log\)/)
  checked[2].gate = { status: 'skip', reason: 'No .skillator/checks script configured' }
  decision = 'CHANGES'
  const [rework] = await run({ ...args, checked })
  assert.equal(rework.verdict, null)
  assert.deepEqual(rework.changes.map(change => change.seat), ['code-review', 'a11y-toph'])
  assert.match(calls.at(-1).prompt, /No .skillator\/checks script configured/)
})

test('F213: the closing verify-shifu pass runs one fresh verifier per Testing ticket and its rows feed the Shifu report', async t => {
  const calls = []
  const answers = {
    F1: { id: 'F1', verdict: 'PASS', evidence: 'Done check passes', checks: ['node --test: 3 pass'] },
    F2: { id: 'F2', verdict: 'OWNER', evidence: 'Needs the owner device' },
    F3: null,
  }
  const agent = (prompt, options) => { calls.push({ prompt, ...options }); return answers[options.label.split(':')[1]] }
  const pipeline = (items, seat) => Promise.all(items.map(item => seat(item)))
  const run = args => workflow(args, agent, () => {}, () => {}, pipeline)
  await assert.rejects(run({ shifu: true, tickets: [{ ticket: 'F1', row: 'row' }] }), /args\.shifu needs repo and tickets/)
  await assert.rejects(run({ shifu: true, repo: 'repo-root', tickets: [{ ticket: 'F1' }] }), /args\.shifu needs repo and tickets/)
  assert.deepEqual(await run({ shifu: true, repo: 'repo-root', tickets: [] }), [])
  const notInPlan = { stage: null, id: 'F9', verdict: null, evidence: 'not verified (not in plan)', checks: [], seatUsage: [] }
  assert.deepEqual(await run({ shifu: true, repo: 'repo-root', tickets: [{ ticket: 'F9' }] }), [notInPlan])
  assert.equal(calls.length, 0)
  const mixed = await run({ shifu: true, repo: 'repo-root', tickets: [{ ticket: 'F9' }, { ticket: 'F1', row: '- [%] F1 - Built' }] })
  assert.deepEqual(mixed.map(({ id, verdict }) => [id, verdict]), [['F1', 'PASS'], ['F9', null]])
  assert.deepEqual(mixed[1], notInPlan)
  assert.deepEqual(calls.map(({ label }) => label), ['AAA1 verify-shifu:F1'])
  calls.length = 0
  const rows = await run({
    shifu: true, repo: 'repo-root', usageId: 'shifu', models: { build: 'opus', deep: 'fable' },
    tickets: ['F1', 'F2', 'F3'].map(ticket => ({ ticket, row: `- [%] ${ticket} - Built (testing: owner check)` })),
  })
  assert.deepEqual(calls.map(({ label, model, phase }) => [label, model, phase]), [
    ['AAA1 verify-shifu:F1', 'opus', 'Verify'], ['AAA2 verify-shifu:F2', 'opus', 'Verify'], ['AAA3 verify-shifu:F3', 'opus', 'Verify'],
  ])
  assert.ok(calls.every(({ prompt, schema }) => prompt.includes('Read and run tests only') && prompt.includes('Repo root: repo-root') &&
    schema.properties.verdict.enum.join() === 'PASS,FAIL,OWNER'))
  assert.match(calls[0].prompt, /- \[%\] F1 - Built \(testing: owner check\)/)
  assert.deepEqual(rows.map(({ stage, id, verdict }) => [stage, id, verdict]), [[1, 'F1', 'PASS'], [2, 'F2', 'OWNER'], [3, 'F3', 'FAIL']])
  assert.equal(rows[2].evidence, 'verifier returned no usable result')
  assert.deepEqual(rows[0].checks, ['node --test: 3 pass'])
  assert.ok(rows.every(row => row.seatUsage.length === 1 && row.seatUsage[0].seat === 'verify-shifu'))
  await assert.rejects(run({}), /args\.phase must be 1\.\.1/)

  const repo = mkdtempSync(join(tmpdir(), 'f213 '))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', repo])
  writeFileSync(join(repo, 'TICKETS.md'), '- [%] F1 - Built [verified: PASS 2026-01-01]\n- [%] F2 - Built\n- [~] F3 - Built\n')
  const runJson = join(repo, 'run.json')
  writeFileSync(runJson, JSON.stringify({
    command: 'verify-shifu', deep: false, unavailable: [],
    results: rows.map(({ id, verdict, evidence, checks }) => ({ id, verdict, previous: 'Coded', evidence, checks })),
  }))
  const report = execFileSync(process.execPath, [join(root, '../tickets-zordon/scripts/shifu.mjs'), 'report', runJson], { cwd: repo, encoding: 'utf8' }).trim()
  assert.ok(existsSync(report) && report.endsWith('.html'))
  const page = readFileSync(report, 'utf8')
  assert.match(page, /3 selected · 1 PASS · 1 FAIL · 1 OWNER/)
  assert.match(page, /Coded → Testing/)   // F218: a PASS lands on Testing with a [verified:] tag
  assert.match(page, /Coded → In progress/)
})

test('F216: a landed gauntlet ticket goes to Coded [c], never done [x], so the verify-shifu pass selects it', () => {
  const land = 'ticket-meta coded <ID>'
  assert.ok(template.includes(land))
  const marathon = readFileSync(join(root, 'references/marathon.md'), 'utf8')
  assert.ok(marathon.includes('`RM stage <n> x workflow <sha>`, `' + land + '`'))
  assert.ok(marathon.includes('ticket-meta.sh coded <ID>') && marathon.includes('ticket-meta.ps1 coded <ID>'))
  assert.ok(!marathon.includes("verify-shifu next'"))
  assert.doesNotMatch(marathon, /`RM board <ID> x`/)
  assert.doesNotMatch(marathon, /`RM board <ID> '%'`/)
  const run = readFileSync(join(root, '../../commands/gauntlet-run.md'), 'utf8')
  assert.ok(run.includes(land) && !run.includes("verify-shifu next'"))
  assert.doesNotMatch(run, /RM board <ID> '%'/)
})

test('F213: a plan saved before F213 gets a Verify phase in its temporary copy; marathon.md selects only PLAN tickets', () => {
  const marathon = readFileSync(join(root, 'references/marathon.md'), 'utf8')
  assert.match(marathon, /no `Verify` entry[^;]*\{ title: 'Verify' \}/)
  assert.match(marathon, /every ticket ID in `PLAN\.phases` whose stage landed/)
  assert.match(marathon, /not verified \(not in plan\)/)
})

const windows = process.platform === 'win32'
const powershell = windows ? 'powershell.exe' : 'pwsh'
const gitSh = 'C:/Program Files/Git/bin/sh.exe'
const shell = windows ? gitSh : 'sh'
const boardStates = ['| 1 | F1 | - |', '| 2 | F2 | x |', '| 3 | F3 | ? |']
const relay = {
  ps: {
    available: windows || process.env.TEST_PWSH === '1',
    executable: powershell,
    prefix: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'hooks/relay-morpheus.ps1')],
    triage: (n, result) => ['-Mode', 'chain', '-Action', 'triage', '-N', n, '-Verdict', result.verdict,
      '-Risk', result.risk, '-Scope', result.scope, '-Why', result.why],
    park: ['-Mode', 'park', '-N', '3', '-Ticket', 'F3', '-Reason', 'taste', '-Header', 'Layout',
      '-Question', 'Which layout should ship?', '-Option1', 'Grid | dense | small labels', '-Option2',
      'List | readable | more scrolling', '-Default', 'List', '-Files', 'file-2.md', '-Blocks', 'F3', '-Stop', 'none'],
    dispatch: n => ['-Mode', 'chain', '-Action', 'dispatch', '-N', n, '-Driver', '@test'],
    landed: ['-Mode', 'stage', '-N', '2', '-State', 'x', '-Owner', 'test', '-Landed', 'a1b2c3d'],
    next: ['-Mode', 'chain', '-Action', 'next'],
  },
  sh: {
    available: !windows || existsSync(gitSh),
    executable: shell,
    prefix: [join(root, 'hooks/relay-morpheus.sh').replaceAll('\\', '/')],
    triage: (n, result) => ['chain', 'triage', n, result.verdict, result.risk, result.scope, result.why],
    park: ['park', '--stage', '3', '--ticket', 'F3', '--reason', 'taste', '--header', 'Layout',
      '--question', 'Which layout should ship?', '--option', 'Grid | dense | small labels', '--option',
      'List | readable | more scrolling', '--default', 'List', '--files', 'file-2.md', '--blocks', 'F3', '--stop', 'none'],
    dispatch: n => ['chain', 'dispatch', n, '--driver', '@test'],
    landed: ['stage', '2', 'x', 'test', 'a1b2c3d'],
    next: ['chain', 'next'],
  },
}

for (const [host, cli] of Object.entries(relay)) {
  test(`${host} records all triage verdicts in the ledger and queues the genuine decision`, { skip: !cli.available }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'relay-f186-'))
    try {
      const ledger = join(dir, 'run-0001-triage.md')
      writeFileSync(ledger, [
        '# RUN-0001 - triage fixture', '', '## Stages',
        '| # | stage | state | owner | heartbeat | landed |',
        '|---|---|---|---|---|---|',
        ...stages.map(it => `| ${it.stage} | ${it.ticket} |   | - | - | - |`),
        '', '## In flight', '', '## Chain', 'driver: -     hold: -     mode: workflow',
        ...stages.flatMap(it => [
          `### ${it.code} - stage ${it.stage} - ${it.ticket}`, `tickets: ${it.ticket}`,
          'files: ' + it.files[0], ...(it.stage === 2 ? ['after: 1'] : []),
          'prompt: |', '  ' + it.prompt,
        ]),
        '', '## Rulings', '',
      ].join('\n'))
      const run = args => execFileSync(cli.executable, [...cli.prefix, ...args], {
        cwd: dir, env: { ...process.env, RELAY_DIR: dir.replaceAll('\\', '/'), RELAY_LEVEL_CMD: 'echo src=host 5h=30 7d=30 ctx=- max=-' },
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      })
      assert.throws(() => run(cli.triage('1', { ...results[0], risk: 'critical' })))
      assert.throws(() => run(cli.triage('1', { ...results[0], scope: 'two\nlines' })))
      run(cli.triage('1', results[0]))
      run(cli.triage('1', results[0]))
      assert.throws(() => run(cli.dispatch('1')))
      run(cli.triage('2', results[1]))
      assert.throws(() => run(cli.triage('3', results[2])), /needs a parked decision/)
      assert.match(run(cli.park), /Q1/)
      run(cli.triage('3', results[2]))
      assert.throws(() => run(cli.dispatch('3')))
      assert.match(run(cli.next), /^NEXT 2 AAA2/m)
      run(cli.dispatch('2'))
      run(cli.landed)
      assert.match(run(cli.next), /^ASK 1 /m)
      const finalLedger = readFileSync(ledger, 'utf8')
      for (const state of boardStates) assert.ok(finalLedger.includes(state), finalLedger)
      for (const result of results) {
        const record = `triage: ${result.verdict} ${result.risk}\ntriage-scope: ${result.scope}\ntriage-why: ${result.why}\n`
        assert.ok(finalLedger.includes(record), finalLedger)
        assert.equal(finalLedger.split(record).length, 2)
      }
      assert.match(finalLedger, /\| 1 \| F1 \| - \| - \| [^|]+ \| - \|/)
      assert.match(finalLedger, /\| 2 \| F2 \| x \| test \| [^|]+ \| a1b2c3d \|/)
      assert.match(finalLedger, /### Q1 open .*\nparked: stage 3 \(AAA3\)\nticket: F3/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
}
