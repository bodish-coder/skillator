import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { extractRunGitMeta, parseRuns, resolveRunLifecycles } from '../../hooks/lib/runs'
import type { LifecycleIO } from '../../hooks/lib/runs'
import { finishedLine, LIFECYCLE_COLOR, runCollapseHead, runDotColor, runLifecycle, runLines, stageAfterLabel, stageModelLabel, stageStatusLabel, stageSummaryLine, stageSummaryParts } from '../../hooks/lib/runlines'
import { HEX } from '../../hooks/lib/board'
import type { RunView } from '../../types'
import { initial, onRuns, point, reduce, runsCursor, runsItems } from '../state'
import type { State } from '../state'
import { planExplorerAction } from '../explorer'
import { makeEngine } from '../engine'
import type { Host } from '../nodehost'
import { cells, screen } from '../draw'
import { headKey, wrapDescription } from '../../hooks/lib/ticketsmodel'
import { gitBin, tempRepo } from './gitrepo'

const key = (name: string) => ({ name })

const CHAIN = [
  '## Chain',
  '### AA01 - stage 1 - F46 tickets',
  'tickets: F46 build/sonnet',
  '### AA02 - stage 2 - F47 assign',
  'tickets: F47 cheap/sonnet . F48 deep/build',
  'after: 1',
].join('\n')

test('F273: tickets line parses seat/model onto Stage.model', () => {
  const r = parseRuns('RUN-0099  parse model  0/2 done\n', { 'RUN-0099': CHAIN })[0]!
  assert.equal(r.stages[0]!.model, 'build/sonnet')
  assert.equal(r.stages[1]!.model, 'cheap/sonnet')
  assert.equal(stageModelLabel({ n: 0, code: '', ticket: '', title: '', after: '', files: '', state: '' }), '—')
})

test('F273: stage summary shows status, after and model (right meta; flat line keeps them before title)', () => {
  const r = parseRuns('RUN-0099  parse model  0/2 done\n', { 'RUN-0099': CHAIN })[0]!
  const empty = { n: 0, code: '', ticket: '', title: '', after: '', files: '', state: '' }
  assert.equal(stageAfterLabel(empty), '—')
  assert.equal(stageAfterLabel(r.stages[1]!), '1')
  assert.equal(stageStatusLabel(r.stages[0]!, true), 'pending')
  const parts = stageSummaryParts(r, r.stages[1]!, null)
  const right = parts.right.map(s => s.text).join('')
  assert.match(right, /after 1/)
  assert.match(right, /cheap\/sonnet/)
  assert.match(right, /pending|landed|in flight|open|—/)
  const flat = stageSummaryLine(r, r.stages[1]!, null).segs.map(s => s.text).join('')
  const afterAt = flat.indexOf('after 1')
  const modelAt = flat.indexOf('cheap/sonnet')
  const titleAt = flat.indexOf(parts.left[parts.left.length - 1]!.text)
  assert.ok(afterAt >= 0 && modelAt >= 0 && titleAt >= 0)
  assert.ok(afterAt < titleAt && modelAt < titleAt)
})

test('F273: Enter toggles open run set; stage Enter toggles stageDetail', () => {
  const s0 = initial(80, 24, 0)
  const s = onRuns(reduce(s0, key('8')).state, 'RUN-0012  board  0/2 done\n', { 'RUN-0012': CHAIN })
  assert.deepEqual(s.openRunIds, [])
  const opened = reduce(s, key('return')).state
  assert.deepEqual(opened.openRunIds, ['RUN-0012'])
  assert.ok(runsItems(opened).includes('stage:RUN-0012:1'))
  const staged = reduce({ ...opened, runsSelected: 'stage:RUN-0012:1' }, key('return')).state
  assert.deepEqual(staged.stageDetail, { id: 'RUN-0012', n: 1 })
  const shut = reduce(staged, key('return')).state
  assert.equal(shut.stageDetail, null)
  assert.deepEqual(reduce({ ...opened, runsSelected: 'RUN-0012' }, key('return')).state.openRunIds, [])
})

test('F273: norun section header is on the cursor walk', () => {
  const s = onRuns(reduce(initial(80, 24, 0), key('8')).state, 'RUN-0012  x  0/1 done\n', {})
  const items = runsItems(s)
  assert.ok(items.includes(headKey('norun')))
  const wi = items.indexOf(headKey('workflows'))
  const ni = items.indexOf(headKey('norun'))
  assert.ok(wi >= 0 && ni > wi)
})
// F275 (owner): the Workflows actions match the other tabs' key rows - lowercase "k label" badges
// in the one footer, no "Start Run  [s]" bar, no per-run action line. A key that does nothing for
// the row under the cursor is not drawn; m (the run mode) is global and stays.
const P = { color: false, ascii: false, plain: true }
const ST = (rows: string[]) => ['## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|', ...rows, ''].join('\n')
const NOW = new Date(2026, 9, 18, 12, 0).getTime()
const LIVE = new Date(NOW - 5 * 60_000).toISOString().slice(0, 16) + 'Z'
const RUNS = 'RUN-0012  board sweep  1/3 done\nRUN-0013  driven run  0/2 done\nRUN-0011  done before  2/2 done\n'
const CHAINS = {
  'RUN-0012': ST(['| 1 | S1 F46 | x | build | - | abc |', '| 2 | S2 F47 | pending | - | - | |', '| 3 | S3 F48 | pending | - | - | |'])
    + '## Chain\ndriver: -     hold: -     mode: agents\n### S1 - stage 1 - F46 a\ntickets: F46\n### S2 - stage 2 - F47 b\ntickets: F47\n### S3 - stage 3 - F48 c\ntickets: F48\n',
  'RUN-0013': ST(['| 1 | T1 B2 | pending | - | - | |', '| 2 | T2 B3 | pending | - | - | |'])
    + `## Chain\ndriver: @cc-live ${LIVE}     hold: -     mode: agents\n### T1 - stage 1 - B2 a\ntickets: B2\n### T2 - stage 2 - B3 b\ntickets: B3\n`,
  'RUN-0011': ST(['| 1 | U1 F1 | x | build | - | a1 |', '| 2 | U2 F2 | x | build | - | a2 |'])
    + '## Chain\n### U1 - stage 1 - F1 a\ntickets: F1\n### U2 - stage 2 - F2 b\ntickets: F2\n',
}
const runsState = (cols = 120, rows = 30): State => ({ ...onRuns(reduce(initial(cols, rows, NOW), key('8')).state, RUNS, CHAINS), cols, rows, now: NOW })
const at = (s: State, sel: string) => screen({ ...s, runsSelected: sel }, P)
const footer = (lines: string[]) => lines.filter(l => /\[q quit\]/.test(l) || /\[(s|e|r|p|m) /.test(l)).join(' · ')

test('F275: no Start Run bar, no per-run action line, no Title-case badges', () => {
  const s = { ...runsState(), openRunIds: ['RUN-0012', 'RUN-0013', 'RUN-0011'] }
  const sc = at(s, 'RUN-0012')
  const all = sc.lines.join('\n')
  assert.doesNotMatch(all, /Start Run {2}\[s\]/)
  assert.doesNotMatch(all, /\[(s Start|Engage|Rerun|Push Pending|Mode: [^\]]*)\]/)
  assert.doesNotMatch(all, /\[d diagnose\]/)          // the standalone has no Diagnose; never hint a dead key
  // the engage/push hints are no longer drawn under each run: every e/p badge sits on the footer
  const ys = sc.hits.filter(h => h.action.kind === 'key' && ['e', 'p', 'r', 's', 'm'].includes((h.action as { key: { name: string } }).key.name)).map(h => h.y)
  assert.ok(ys.length > 0)
  assert.ok(ys.every(y => sc.lines[y - 1]!.includes('[q quit]') || sc.lines[y - 1]!.includes('[s start run]') || /\[(e|r|p|m) /.test(sc.lines[y - 1]!)), 'only footer badges')
  const runsStart = sc.lines.findIndex(l => l.includes('RUN-0011')) + 1
  assert.ok(runsStart > 0 && Math.max(...ys) < runsStart, `expected key row (${Math.max(...ys)}) above runs (${runsStart})`)
})

test('F275: one footer key row in the other tabs\' style, acting on the run under the cursor', () => {
  const s = runsState()
  // an active run with pending stages: every action
  assert.match(footer(at(s, 'RUN-0012').lines), /\[s start run\] · \[e engage\] · \[r rerun\] · \[p push pending\] · \[m mode: \|\|\/seq\]/)
  // a live driver: no engage; the refusal is said under the open run
  const driven = at({ ...s, openRunIds: ['RUN-0013'] }, 'RUN-0013')
  assert.doesNotMatch(footer(driven.lines), /\[e engage\]/)
  assert.match(footer(driven.lines), /\[s start run\] · \[r rerun\] · \[p push pending\] · \[m mode/)
  assert.ok(driven.lines.some(l => l.includes('RUN-0013 not engaged')), driven.lines.join('\n'))
  // a finished run: nothing to engage or push
  const fin = footer(at(s, 'RUN-0011').lines)
  assert.doesNotMatch(fin, /\[e engage\]|\[p push pending\]/)
  assert.match(fin, /\[s start run\] · \[r rerun\] · \[m mode/)
  // on a section header there is no run: start run and mode only
  const head = footer(at(s, headKey('runs')).lines)
  assert.doesNotMatch(head, /\[e engage\]|\[r rerun\]|\[p push pending\]/)
  assert.match(head, /\[s start run\] · \[m mode/)
  // a stage row acts on its run
  const opened = { ...s, openRunIds: ['RUN-0012'] }
  assert.match(footer(at(opened, 'stage:RUN-0012:2').lines), /\[enter detail\] · \[g run: RUN-0012 ▾\] · \[s start run\] · \[e engage\]/)
  // key row at 120 columns includes picker chip and all run actions on both run and stage rows
  for (const sel of ['RUN-0012', 'stage:RUN-0012:2']) {
    const joined = footer(at(opened, sel).lines)
    assert.match(joined, /\[↑↓ move\] · \[enter (expand|collapse|detail)\] · \[g run: RUN-0012 ▾\] · \[s start run\] · \[e engage\] · \[r rerun\] · \[p push pending\] · \[m mode: \|\|\/seq\] · \[q quit\]/)
  }
})

test('F275: the key badges are clickable and press their key', () => {
  const sc = at(runsState(), 'RUN-0012')
  for (const [k, label] of [['s', '[s start run]'], ['e', '[e engage]'], ['r', '[r rerun]'], ['p', '[p push pending]'], ['m', '[m mode: ||/seq]']] as const) {
    const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as { key: { name: string } }).key.name === k)
    assert.ok(hit, `hit for ${k}`)
    assert.equal(sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width), label)
  }
})

test('F275: the Workflows frame fits at 60, 80, 100 and 120 columns on every cursor row; ASCII fallback stays ASCII', () => {
  for (const cols of [60, 80, 100, 120]) {
    const s = { ...runsState(cols, 30), openRunIds: ['RUN-0012', 'RUN-0013', 'RUN-0011'] }
    for (const sel of runsItems(s)) {
      const sc = at(s, sel)
      for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cols} ${sel}: ${cells(l)} > ${cols}: ${l}`)
      const f = footer(sc.lines)
      assert.match(f, /\[s start run\]/, `${cols} ${sel}: start run on the key row`)
      const ascii = screen({ ...s, runsSelected: sel }, { color: false, ascii: true, plain: true }).lines.join('')
      const bad = [...ascii].filter(c => c.codePointAt(0)! > 127)
      assert.deepEqual(bad, [], `${cols} ${sel}: ascii fallback leaked ${bad.slice(0, 5).join('')}`)
    }
  }
})

// F281: run dot lifecycle colors (yellow active/planned, blue complete/unmerged, green merged/unpushed, white pushed)
const mkRun = (over: Partial<RunView>): RunView => ({
  id: 'RUN-0100', title: 'test run', done: 0, total: 2, owner: null, stages: [], planned: false,
  decisions: [], mode: null, driver: null, flights: [], phases: null, ...over,
})

test('F281: runLifecycle, runDotColor, runCollapseHead, finishedLine, runLines cover all 4 lifecycle states while stage dots keep stage colors', () => {
  assert.equal(HEX.white, '#ffffff')
  assert.deepEqual(LIFECYCLE_COLOR, {
    active: HEX.yellow,
    complete: HEX.blue,
    merged: HEX.green,
    pushed: HEX.white,
    unknown: 'inactive',
  })

  const planned = mkRun({ id: 'RUN-0101', done: 0, total: 2, planned: true })
  const running = mkRun({ id: 'RUN-0102', done: 1, total: 2, planned: false })
  const complete = mkRun({ id: 'RUN-0103', done: 2, total: 2, lifecycle: 'complete' })
  const merged = mkRun({ id: 'RUN-0104', done: 2, total: 2, lifecycle: 'merged' })
  const pushed = mkRun({ id: 'RUN-0105', done: 2, total: 2, lifecycle: 'pushed' })
  const defaultFin = mkRun({ id: 'RUN-0106', done: 2, total: 2 })

  assert.equal(runLifecycle(planned), 'active')
  assert.equal(runLifecycle(running), 'active')
  assert.equal(runLifecycle(complete), 'complete')
  assert.equal(runLifecycle(merged), 'merged')
  assert.equal(runLifecycle(pushed), 'pushed')
  assert.equal(runLifecycle(defaultFin), 'unknown')   // B62: git has not answered

  assert.equal(runDotColor(planned), HEX.yellow)
  assert.equal(runDotColor(running), HEX.yellow)
  assert.equal(runDotColor(complete), HEX.blue)
  assert.equal(runDotColor(merged), HEX.green)
  assert.equal(runDotColor(pushed), HEX.white)
  assert.equal(runDotColor(defaultFin), 'inactive')

  for (const [run, expected] of [
    [planned, HEX.yellow],
    [running, HEX.yellow],
    [complete, HEX.blue],
    [merged, HEX.green],
    [pushed, HEX.white],
  ] as const) {
    const head = runCollapseHead(run, false)
    assert.equal(head.segs[1]?.text, '●')
    assert.equal(head.segs[1]?.color, expected)
    assert.equal(head.segs[1]?.dim, undefined)
    const rl = runLines(run, null)[0]!
    assert.equal(rl.segs[0]?.text, '●')
    assert.equal(rl.segs[0]?.color, expected)
  }

  assert.equal(finishedLine(complete).segs[1]?.color, HEX.blue)
  assert.equal(finishedLine(merged).segs[1]?.color, HEX.green)
  assert.equal(finishedLine(pushed).segs[1]?.color, HEX.white)

  // Stage dots keep their own colors (green landed, red failed, yellow in flight, orange pending)
  const stageRun = mkRun({
    id: 'RUN-0107', done: 1, total: 4, planned: false,
    stages: [
      { n: 1, code: 'S1', ticket: 'F1', title: 'one', after: '-', files: '-', state: 'x' },
      { n: 2, code: 'S2', ticket: 'F2', title: 'two', after: '-', files: '-', state: '!' },
      { n: 3, code: 'S3', ticket: 'F3', title: 'three', after: '-', files: '-', state: '~' },
      { n: 4, code: 'S4', ticket: 'F4', title: 'four', after: '-', files: '-', state: 'pending' },
    ],
  })
  assert.equal(stageSummaryParts(stageRun, stageRun.stages[0]!, null).left[0]?.color, HEX.green)
  assert.equal(stageSummaryParts(stageRun, stageRun.stages[1]!, null).left[0]?.color, HEX.red)
  assert.equal(stageSummaryParts(stageRun, stageRun.stages[2]!, null).left[0]?.color, HEX.yellow)
  assert.equal(stageSummaryParts(stageRun, stageRun.stages[3]!, null).left[0]?.color, HEX.orange)
})

test('F281: parseChain captures branch (ignoring - prefix) and extractRunGitMeta parses branch and valid SHAs', () => {
  const txt = [
    '# Run 0200',
    'branch: relay/run-0200',
    '## Stages',
    '| # | stage | state | owner | heartbeat | landed |',
    '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | a1b2c3d |',
    '| 2 | S2 F2 | x | b | - | docs/out.md |',
    '| 3 | S3 F3 | x | b | - | blocked B15 (926eaad) |',
    '| 4 | S4 F4 | x | b | - | a1b2c3d |',
    '| 5 | S5 F5 | x | b | - | deadbeef |',
  ].join('\n')
  const meta = extractRunGitMeta(txt)
  assert.equal(meta.branch, 'relay/run-0200')
  assert.deepEqual(meta.shas, ['a1b2c3d', 'deadbeef'])

  const badBranch = extractRunGitMeta('branch: --evil\n## Stages\n')
  assert.equal(badBranch.branch, null)

  const parsed = parseRuns('RUN-0200  with branch  2/2 done\n', { 'RUN-0200': txt })[0]!
  assert.equal(parsed.branch, 'relay/run-0200')
})

// B62: the answer of `git rev-list --ignore-missing <ids> [^<ref>]` in a fixture: the known ids, less those on the ref
const asked = (args: string[], known: string[], main: string, remote: string) => {
  const off = args.includes('^refs/heads/main') ? main : args.includes('^refs/remotes/origin/main') ? remote : ''
  return known.filter(k => args.some(a => k.startsWith(a)) && !off.includes(k)).join('\n')
}

test('B62: old, new, open and unknown commits get the state that git merge-base gives, and more runs start no more git', async () => {
  const repo = await tempRepo()
  try {
    // main: 20100 commits after the first, so the oldest are not in the 20000 that are listed; origin/main is at 20050; side is open
    const commit = (ref: string, mark: number, from: string) => `commit ${ref}\nmark :${mark}\ncommitter t <t@t> ${1700000000 + mark} +0000\ndata 1\n${mark % 10}\nfrom ${from}\n\n`
    let text = ''
    for (let i = 1; i <= 20100; i++) text += commit('refs/heads/main', i, i === 1 ? 'refs/heads/main^0' : ':' + (i - 1))
    for (let i = 1; i <= 2; i++) text += commit('refs/heads/side', 30000 + i, i === 1 ? ':5' : ':30001')
    text += 'reset refs/remotes/origin/main\nfrom :20050\n\nreset refs/heads/landed\nfrom :10\n\n'
    const load = spawnSync(await gitBin(), ['fast-import', '--quiet', '--force'], { cwd: repo.dir, env: { ...process.env, ...repo.env }, input: text, encoding: 'utf8' })
    assert.equal(load.status, 0, load.stderr)
    const main = (await repo.ok('rev-list', '--reverse', 'main')).trim().split('\n'), side = (await repo.ok('rev-parse', 'side^')).trim()
    const blob = (await repo.ok('rev-parse', 'main:README.md')).trim()
    const tag = async (name: string, at: string) => { await repo.ok('tag', '-a', '-m', 'x', name, at); return (await repo.ok('rev-parse', name)).trim() }
    const openTag = await tag('t-open', side), oldTag = await tag('t-old', main[3]!), topTag = await tag('t-top', main[20090]!), nested = await tag('t-nested', 't-open')
    const short = (sha: string) => sha.slice(0, 12)
    const kinds: [branch: string | null, shas: string[]][] = [
      [null, [short(main[3]!)]], [null, [main[4]!, short(main[20080]!)]], [null, [short(side)]], [null, [main[3]!, side]],
      [null, ['0123456789ab']], [null, [blob, short(main[20090]!)]], ['side', []], ['landed', []], [null, [short(main[1500]!)]], ['main', []], ['gone', []],
      [null, [openTag]], [null, [short(oldTag)]], [null, [topTag]], [null, [nested]],
    ]
    const make = (n: number) => Array.from({ length: n }, (_, i): RunView => {
      const [branch, shas] = kinds[i % kinds.length]!
      return mkRun({ id: 'RUN-' + i, done: 2, branch, stages: shas.map((landed, k) => ({ n: k + 1, name: 's', state: 'x', landed }) as RunView['stages'][number]) })
    })
    const resolve = async (n: number) => {
      const calls: string[] = []
      const out = await resolveRunLifecycles(make(n), { repoRoot: repo.dir, git: async args => { calls.push(args[0]!); return repo.git(...args) } })
      return { out, calls }
    }
    const one = await resolve(kinds.length), many = await resolve(kinds.length * 20)
    // what one git merge-base per commit says
    const on = async (sha: string, ref: string) => (await repo.git('merge-base', '--is-ancestor', sha, ref)).code
    const pushed = async (shas: string[]) => { for (const x of shas) if (await on(x, 'origin/main')) return false; return true }
    for (const [i, [branch, shas]] of kinds.entries()) {
      const heads = branch && branch !== 'gone' ? [branch] : shas
      const codes = await Promise.all(heads.map(x => on(x, 'main'))), there = heads.filter((_, k) => codes[k] === 0)
      const want = codes.includes(1) ? 'complete' : await pushed(there.length ? there : ['main']) ? 'pushed' : 'merged'
      for (const r of [i, i + kinds.length * 7]) assert.equal(many.out['RUN-' + r], want, `${branch} ${shas}`)
      assert.equal(one.out['RUN-' + i], want)
    }
    assert.deepEqual(new Set(Object.values(one.out)), new Set(['complete', 'merged', 'pushed']))
    assert.deepEqual(many.calls, one.calls)
    assert.ok(one.calls.length <= 6, one.calls.join(' '))
  } finally { await repo.cleanup() }
})

test('B62: the runs are on the board while git is still at work', async () => {
  let go = () => {}
  const wait = new Promise<void>(r => { go = r })
  const host = {
    repoRoot: '/repo', stat: async () => null, read: async () => { throw new Error('ENOENT') }, list: async () => [],
    run: async (call: string) => ({ code: call === 'relay-list' ? 0 : 1, out: 'RUN-0032  complete one  2/2 done\n', err: '', argv: [] }),
    git: async (args: string[]) => { if (args[0] === 'for-each-ref') await wait; return { code: 1, out: '', err: '', argv: args } },
  } as unknown as Host
  let drawn = () => {}
  const shown = new Promise<void>(r => { drawn = r })
  const eng = makeEngine({ host, state: { ...initial(100, 30, NOW), tab: 'runs' }, email: null, once: true, onChange: () => { if (eng.state.runs.length) drawn() }, onQuit: () => {} })
  const all = eng.readAll()
  const first = await Promise.race([shown.then(() => 'runs'), new Promise(r => setTimeout(r, 5000, 'nothing'))])
  assert.deepEqual(eng.state.runs.map(runDotColor), ['inactive'])   // not the green of a merged run
  go()
  await all
  assert.equal(first, 'runs')
  assert.deepEqual(eng.state.runs.map(runDotColor), ['inactive'])   // for-each-ref failed
})

// B62: a repo as the fixture knows it - the recent lists hold nothing, so every commit needs the batch calls
const [ON_MAIN, ON_REMOTE, OPEN_SHA, OPEN_TIP, TAG_ID] = ['1', '2', '3', '4', '5'].map(c => c.repeat(40)) as [string, string, string, string, string]
const batchRepo = async (args: string[]) => {
  const ok = (out: string) => ({ code: 0, out })
  if (args[0] === 'for-each-ref') return ok([`refs/heads/main\t${ON_MAIN}\trefs/remotes/origin/main\t`, `refs/heads/open\t${OPEN_TIP}\t\t`,
    `refs/remotes/origin/main\t${ON_REMOTE}\t\t`, ...(args.includes('refs/tags') ? [`refs/tags/v1\t${TAG_ID}\t\t\t${OPEN_SHA}`] : [])].join('\n') + '\n')
  return ok(args[1] === '--ignore-missing' ? asked(args, [ON_MAIN, ON_REMOTE, OPEN_SHA, OPEN_TIP], [ON_MAIN, ON_REMOTE].join(), ON_REMOTE) : '')
}
const landed = (id: string, shas: string[], branch?: string) => mkRun({ id, done: 2, branch, stages: shas.map((x, k) => ({ n: k + 1, name: 's', state: 'x', landed: x }) as unknown as RunView['stages'][number]) })
const batchRuns = [landed('open-sha', [OPEN_SHA]), landed('open-short', [OPEN_SHA.slice(0, 9)]), landed('open-mixed', [ON_REMOTE, OPEN_SHA]), landed('open-unknown', ['abcdef12', OPEN_SHA]),
  landed('open-branch', [], 'open'), landed('open-tag', [TAG_ID.slice(0, 9)]), landed('merged', [ON_MAIN]), landed('pushed', [ON_REMOTE]), landed('none', [])]

test('B62: a git call that fails, stops or is cut never makes a run merged or pushed that git did not say is', async () => {
  const truth = await resolveRunLifecycles(batchRuns, { repoRoot: '/r', git: batchRepo })
  assert.deepEqual(truth, { 'open-sha': 'complete', 'open-short': 'complete', 'open-mixed': 'complete', 'open-unknown': 'complete', 'open-branch': 'complete', 'open-tag': 'complete', merged: 'merged', pushed: 'pushed', none: 'merged' })
  const bad = { null: null, '-1': { code: -1, out: ON_REMOTE + '\n' }, 128: { code: 128, out: '' }, cut: { code: -1, out: ON_REMOTE.slice(0, 20) } }
  let calls = 0
  await resolveRunLifecycles(batchRuns, { repoRoot: '/r', git: args => { calls++; return batchRepo(args) } })
  assert.equal(calls, 6)
  for (const [why, answer] of Object.entries(bad)) {
    for (const from of [0, 1, 2, 3, 4, 5]) for (const to of [from, calls]) {   // one call, and that call with all after it
      let n = 0
      const got = await resolveRunLifecycles(batchRuns, { repoRoot: '/r', git: async args => { const i = n++; return i >= from && i <= to ? answer : batchRepo(args) } })
      for (const [id, st] of Object.entries(got)) assert.equal(st, truth[id], `${id}, call ${from}-${to} answers ${why}`)
    }
  }
})

test('B62: with no answer from git a run keeps the state it had, and one with none is not drawn as merged', () => {
  const list = 'RUN-0032  one  2/2 done\nRUN-0033  two  2/2 done\n'
  const s = onRuns(initial(100, 30, NOW), list, {}, {}, { 'RUN-0032': 'complete' })
  const after = onRuns(s, list, {}, {}, {})
  assert.deepEqual(after.runs.map(runLifecycle), ['complete', 'unknown'])
})

test('B75: merged and pushed stay only for the same finished run with the same commits, and only until git fails', () => {
  const table = (...shas: string[]) => ST(shas.map((x, i) => `| ${i + 1} | S${i + 1} F${i + 1} | x | build | - | ${x} |`))
  const two = 'RUN-0032  one  2/2 done\n', three = 'RUN-0032  one  3/3 done\n'
  for (const st of ['merged', 'pushed'] as const) {
    const s = onRuns(initial(100, 30, NOW), two, {}, {}, { 'RUN-0032': st }, { 'RUN-0032': 'aaaaaaa bbbbbbb' })
    const now = (list: string, chains = {}, answers?: Record<string, never>) => runLifecycle(onRuns(s, list, chains, {}, answers).runs[0]!)
    assert.equal(now(two), st)                                                          // git is still at work
    assert.equal(now(two, { 'RUN-0032': table('BBBBBBB', 'aaaaaaa') }), st)             // opened: the same commits
    assert.equal(now(two, { 'RUN-0032': table('aaaaaaa', 'ccccccc') }), 'unknown')      // another commit landed
    assert.equal(now(three), 'unknown')                                                 // a stage was added and landed
    assert.equal(now(two, {}, {}), 'unknown')                                           // git did not answer
    const open = onRuns(s, 'RUN-0032  one  2/3 done\n', {})
    assert.equal(runLifecycle(onRuns(open, three, {}).runs[0]!), 'unknown')
    assert.equal(runLifecycle(onRuns(open, two, {}).runs[0]!), 'unknown')
  }
  // two run files with one id (B63) do not take the state from each other
  const both = 'RUN-0032  one  2/2 done\nRUN-0032  two  3/3 done\n'
  const b = onRuns(onRuns(initial(100, 30, NOW), both, {}, {}, { 'RUN-0032': 'merged' }), both, {})
  assert.deepEqual(b.runs.map(runLifecycle), ['merged', 'merged'])
})

test('B75: an added stage, or a branch that moved while git fails, is not known on the board', async () => {
  const main = '1'.repeat(40), tip = '2'.repeat(40)
  let list = 'RUN-0032  one  2/2 done\n', moved = false, down = false, wait: Promise<void> | null = null
  const seen: string[] = []
  const host = {
    repoRoot: '/repo', stat: async () => null, list: async () => ['run-0032-one.md'],
    read: async (p: string) => { if (p.endsWith('run-0032-one.md')) return 'branch: side\n' + ST(['| 1 | S1 F1 | x | build | - | 1111111 |']); throw new Error('ENOENT') },
    run: async (call: string) => ({ code: call === 'relay-list' ? 0 : 1, out: list, err: '', argv: [] }),
    git: async (args: string[]) => {
      if (args[0] === 'for-each-ref') { seen.push(runDotColor(eng.state.runs[0]!)); await wait }
      const out = args[0] === 'for-each-ref' ? `refs/heads/main\t${main}\t\t\nrefs/heads/side\t${moved ? tip : main}\t\t\n`
        : args[1] === '--ignore-missing' ? asked(args, [main, tip], main, '') : main
      return down ? { code: 128, out: '', err: 'fatal', argv: args } : { code: 0, out, err: '', argv: args }
    },
  } as unknown as Host
  const eng = makeEngine({ host, state: { ...initial(100, 30, NOW), tab: 'runs' }, email: null, once: true, onChange: () => {}, onQuit: () => {} })
  const poll = async () => { await eng.readAll(); return runDotColor(eng.state.runs[0]!) }
  assert.equal(await poll(), HEX.green)
  moved = down = true
  assert.equal(await poll(), 'inactive')
  moved = down = false
  assert.equal(await poll(), HEX.green)
  list = 'RUN-0032  one  3/3 done\n'; down = true; seen.length = 0
  assert.equal(await poll(), 'inactive')
  assert.equal(seen[0], 'inactive')          // and before git answers
})

test('B75: one ref with a lost object does not leave every run grey; git is asked one time more, and only then', async () => {
  const repo = await tempRepo()
  try {
    const sha = (await repo.ok('rev-parse', 'HEAD')).trim()
    await repo.ok('update-ref', 'refs/heads/main', sha)
    await repo.ok('tag', '-a', '-m', 'x', 'v1', sha)
    const tagId = (await repo.ok('rev-parse', 'v1')).trim()
    const runs = [landed('sha', [sha]), landed('tag', [tagId])]
    const ask = async () => {
      const calls: string[] = []
      return { out: await resolveRunLifecycles(runs, { repoRoot: repo.dir, git: async args => { calls.push(args.join(' ')); return repo.git(...args) } }), refs: () => calls.filter(c => c.startsWith('for-each-ref')) }
    }
    const well = await ask()
    assert.deepEqual(well.out, { sha: 'merged', tag: 'merged' })
    assert.equal(well.refs().length, 1)
    writeFileSync(join(repo.dir, '.git', 'refs', 'tags', 'lost'), 'e'.repeat(40) + '\n')
    const lost = await ask()
    assert.deepEqual(lost.out, { sha: 'merged' })     // the tag cannot be peeled: not known, never merged by guess
    assert.equal(lost.refs().length, 2)
    assert.doesNotMatch(lost.refs()[1]!, /\*objectname|refs\/tags/)
  } finally { await repo.cleanup() }
})

test('F281: resolveRunLifecycles handles zero finished runs, git unavailable, and all lifecycle cases', async () => {
  // Zero finished runs => 0 git calls
  let calls = 0
  const zeroIo: LifecycleIO = {
    repoRoot: '/repo',
    git: async () => { calls++; return { code: 0, out: '' } },
  }
  const activeOnly = [mkRun({ id: 'RUN-0001', done: 0, total: 2, planned: true }), mkRun({ id: 'RUN-0002', done: 1, total: 2 })]
  assert.deepEqual(await resolveRunLifecycles(activeOnly, zeroIo), {})
  assert.equal(calls, 0)

  // Git unavailable => graceful {}
  const noGitIo: LifecycleIO = {
    repoRoot: '/repo',
    git: async () => null,
  }
  assert.deepEqual(await resolveRunLifecycles([mkRun({ id: 'RUN-0003', done: 2, total: 2 })], noGitIo), {})

  // Full matrix:
  // - RUN-0010: local unmerged branch => 'complete'
  // - RUN-0011: local branch merged to main, ahead of origin/main => 'merged'
  // - RUN-0012: local branch merged to main and on origin/main => 'pushed'
  // - RUN-0013: deleted branch (via run file), landed SHA on main, not on origin/main => 'merged'
  // - RUN-0014: deleted branch (via run file), landed SHA on main and origin/main => 'pushed'
  // - RUN-0015: --here run with unmerged SHA (not on main) => 'complete'
  const MAIN_SHA = '1111111111111111111111111111111111111111'
  const REM_SHA = '2222222222222222222222222222222222222222'
  const UNMERGED_TIP = 'aaaa111111111111111111111111111111111111'
  const MERGED_TIP = 'bbbb111111111111111111111111111111111111'
  const PUSHED_TIP = 'cccc111111111111111111111111111111111111'
  const SHA_MERGED = 'dddd111111111111111111111111111111111111'
  const SHA_PUSHED = 'eeee111111111111111111111111111111111111'
  const SHA_UNMERGED = 'ffff111111111111111111111111111111111111'

  const forEachRef = [
    `refs/heads/main\t${MAIN_SHA}\trefs/remotes/origin/main\t`,
    `refs/heads/relay/run-0010\t${UNMERGED_TIP}\t\t`,
    `refs/heads/relay/run-0011\t${MERGED_TIP}\t\t`,
    `refs/heads/relay/run-0012\t${PUSHED_TIP}\t\t`,
    `refs/remotes/origin/HEAD\t${REM_SHA}\t\trefs/remotes/origin/main`,
    `refs/remotes/origin/main\t${REM_SHA}\t\t`,
  ].join('\n')

  const mainRevList = [MAIN_SHA, MERGED_TIP, SHA_MERGED, REM_SHA, PUSHED_TIP, SHA_PUSHED].join('\n')
  const remRevList = [REM_SHA, PUSHED_TIP, SHA_PUSHED].join('\n')

  const files: Record<string, string> = {
    '/repo/.skillator/run-0013-merged.md': ST(['| 1 | S1 F1 | x | b | - | dddd111 |']),
    '/repo/.skillator/run-0014-pushed.md': ST(['| 1 | S1 F2 | x | b | - | eeee111 |']),
    '/repo/.skillator/run-0015-here.md': ST(['| 1 | S1 F3 | x | b | - | ffff111 |']),
  }
  const gitCalls: string[][] = []
  const io: LifecycleIO = {
    repoRoot: '/repo',
    git: async args => {
      gitCalls.push(args)
      if (args[0] === 'for-each-ref') return { code: 0, out: forEachRef }
      if (args[0] === 'rev-list' && args[3] === 'refs/heads/main') return { code: 0, out: mainRevList }
      if (args[0] === 'rev-list' && args[3] === 'refs/remotes/origin/main') return { code: 0, out: remRevList }
      if (args[1] === '--ignore-missing') return { code: 0, out: asked(args, [MAIN_SHA, UNMERGED_TIP, SHA_MERGED, SHA_UNMERGED, MERGED_TIP], mainRevList, remRevList) }
      return { code: 1, out: '' }
    },
    listDir: async dir => (dir === '/repo/.skillator' ? ['run-0013-merged.md', 'run-0014-pushed.md', 'run-0015-here.md'] : []),
    readFile: async p => files[p] ?? '',
  }

  const runs = [
    mkRun({ id: 'RUN-0010', done: 1, total: 1, branch: 'relay/run-0010' }),
    mkRun({ id: 'RUN-0011', done: 1, total: 1, branch: 'relay/run-0011' }),
    mkRun({ id: 'RUN-0012', done: 1, total: 1, branch: 'relay/run-0012' }),
    mkRun({ id: 'RUN-0013', done: 1, total: 1 }),
    mkRun({ id: 'RUN-0014', done: 1, total: 1 }),
    mkRun({ id: 'RUN-0015', done: 1, total: 1 }),
  ]

  const res = await resolveRunLifecycles(runs, io)
  assert.deepEqual(res, {
    'RUN-0010': 'complete',
    'RUN-0011': 'merged',
    'RUN-0012': 'pushed',
    'RUN-0013': 'merged',
    'RUN-0014': 'pushed',
    'RUN-0015': 'complete',
  })

  // Also test no remote configured => merged stays 'merged'
  const noRemoteIo: LifecycleIO = {
    repoRoot: '/repo',
    git: async args => {
      if (args[0] === 'for-each-ref') return { code: 0, out: `refs/heads/main\t${MAIN_SHA}\t\t\n` }
      if (args[0] === 'rev-list' && args[3] === 'refs/heads/main') return { code: 0, out: `${MAIN_SHA}\n${SHA_MERGED}\n` }
      return { code: 1, out: '' }
    },
    listDir: async () => ['run-0013-merged.md'],
    readFile: async p => files[p] ?? '',
  }
  assert.deepEqual(await resolveRunLifecycles([mkRun({ id: 'RUN-0013', done: 1, total: 1 })], noRemoteIo), { 'RUN-0013': 'merged' })
})

test('F281: makeEngine readAll() on --tab runs populates all 4 lifecycles end-to-end and preserves them across pollSlow', async () => {
  const MAIN_SHA = '1111111111111111111111111111111111111111'
  const REM_SHA = '2222222222222222222222222222222222222222'
  const UNMERGED_TIP = 'aaaa111111111111111111111111111111111111'
  const SHA_MERGED = 'dddd111111111111111111111111111111111111'
  const SHA_PUSHED = 'eeee111111111111111111111111111111111111'

  const listOut = [
    'RUN-0031  running one  1/2 done  (stage 2 open)',
    'RUN-0032  complete one  2/2 done',
    'RUN-0033  merged one  2/2 done',
    'RUN-0034  pushed one  2/2 done',
    '',
  ].join('\n')

  const files: Record<string, string> = {
    '/repo/.skillator/run-0032-complete.md': 'branch: relay/run-0032\n' + ST(['| 1 | S1 F1 | x | b | - | aaaa111 |']),
    '/repo/.skillator/run-0033-merged.md': ST(['| 1 | S1 F2 | x | b | - | dddd111 |']),
    '/repo/.skillator/run-0034-pushed.md': ST(['| 1 | S1 F3 | x | b | - | eeee111 |']),
  }
  const forEachRef = [
    `refs/heads/main\t${MAIN_SHA}\trefs/remotes/origin/main\t`,
    `refs/heads/relay/run-0032\t${UNMERGED_TIP}\t\t`,
    `refs/remotes/origin/HEAD\t${REM_SHA}\t\trefs/remotes/origin/main`,
    `refs/remotes/origin/main\t${REM_SHA}\t\t`,
  ].join('\n')
  const mainRevList = [MAIN_SHA, SHA_MERGED, REM_SHA, SHA_PUSHED].join('\n')
  const remRevList = [REM_SHA, SHA_PUSHED].join('\n')

  const host: Host = {
    repoRoot: '/repo',
    stat: async () => null,
    read: async p => {
      if (files[p] !== undefined) return files[p]!
      throw new Error('ENOENT: ' + p)
    },
    list: async dir => (dir === '/repo/.skillator' ? ['run-0032-complete.md', 'run-0033-merged.md', 'run-0034-pushed.md'] : []),
    run: async (call, args) => {
      if (call === 'relay-list') return { code: 0, out: listOut, err: '', argv: [] }
      if (call === 'relay-resume' && args[0] === 'RUN-0031') return { code: 0, out: CHAIN, err: '', argv: [] }
      return { code: 1, out: '', err: '', argv: [] }
    },
    git: async args => {
      if (args[0] === 'for-each-ref') return { code: 0, out: forEachRef, err: '', argv: args }
      if (args[0] === 'rev-list' && args[3] === 'refs/heads/main') return { code: 0, out: mainRevList, err: '', argv: args }
      if (args[0] === 'rev-list' && args[3] === 'refs/remotes/origin/main') return { code: 0, out: remRevList, err: '', argv: args }
      if (args[1] === '--ignore-missing') return { code: 0, out: asked(args, [MAIN_SHA, UNMERGED_TIP, SHA_MERGED], mainRevList, remRevList), err: '', argv: args }
      return { code: 1, out: '', err: '', argv: args }
    },
  }

  const s0: State = { ...initial(100, 30, NOW), tab: 'runs' }
  const eng = makeEngine({ host, state: s0, email: null, once: true, onChange: () => {}, onQuit: () => {} })
  await eng.readAll()

  const byId = new Map(eng.state.runs.map(r => [r.id, r]))
  assert.equal(runLifecycle(byId.get('RUN-0031')!), 'active')
  assert.equal(byId.get('RUN-0032')?.lifecycle, 'complete')
  assert.equal(byId.get('RUN-0033')?.lifecycle, 'merged')
  assert.equal(byId.get('RUN-0034')?.lifecycle, 'pushed')

  // Preserved across pollSlow (when onRuns is called without lifecycles)
  const afterSlow = onRuns(eng.state, listOut, { 'RUN-0031': CHAIN })
  const slowById = new Map(afterSlow.runs.map(r => [r.id, r]))
  assert.equal(slowById.get('RUN-0032')?.lifecycle, 'complete')
  assert.equal(slowById.get('RUN-0033')?.lifecycle, 'merged')
  assert.equal(slowById.get('RUN-0034')?.lifecycle, 'pushed')
})

test('F283: top-bar run picker in standalone Workflows works across 25 runs, 40/60/80/120 cols, --ascii and --no-color', () => {
  const manyList = Array.from({ length: 25 }, (_, i) => `RUN-${String(i + 1).padStart(4, '0')}  batch run ${i + 1}  0/2 done`).join('\n') + '\n'
  const manyChains: Record<string, string> = {}
  for (let i = 1; i <= 25; i++) {
    const id = `RUN-${String(i).padStart(4, '0')}`
    manyChains[id] = ST(['| 1 | S1 F1 | pending | - | - | |']) + '## Chain\ndriver: -     hold: -     mode: agents\n### S1 - stage 1 - F1 a\ntickets: F1\n'
  }
  const base: State = { ...onRuns(reduce(initial(80, 24, NOW), key('8')).state, manyList, manyChains), now: NOW }
  // Closed picker shows [g run: RUN-0001 ▾] chip in top command bar and is clickable
  const closedSc = screen(base, P)
  const toggleHit = closedSc.hits.find(h => h.action.kind === 'run-picker-toggle')
  assert.ok(toggleHit, 'run-picker-toggle hit present')
  assert.ok(toggleHit.y < closedSc.lines.findIndex(l => l.includes('batch run 1')) + 1, 'picker chip above run list')

  // Open picker via g: compact dropdown at top with + Start new run and runs
  const opened = reduce(base, key('g')).state
  assert.equal(opened.runPickerOpen, true)
  const openSc = screen(opened, P)
  const openText = openSc.lines.join('\n')
  assert.match(openText, /Select run \(enter pick · e engage · esc close\)/)
  assert.match(openText, /\+ Start new run \(s\)/)
  assert.ok(openSc.hits.some(h => h.action.kind === 'run-picker-pick' && h.action.id === '__new__'))
  assert.ok(openSc.hits.some(h => h.action.kind === 'run-picker-pick' && h.action.id === 'RUN-0001'))

  // Width matrix 40/60/80/120 + --ascii + --no-color
  for (const cols of [40, 60, 80, 120]) {
    for (const st of [{ ...base, cols }, { ...opened, cols }]) {
      const sc = screen(st, P)
      assert.equal(sc.lines.length, st.rows)
      for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cols}: ${cells(l)} > ${cols}: ${l}`)
      for (const hit of sc.hits) {
        assert.ok(hit.x >= 1 && hit.y >= 1 && hit.y <= st.rows && hit.x + hit.width - 1 <= cols, `${cols}: hitbox out of bounds`)
      }
      const ascii = screen(st, { color: false, ascii: true, plain: true }).lines
      for (const l of ascii) assert.doesNotMatch(l, /[^\x20-\x7e]/, `${cols}: non-ASCII in ${l}`)
      const noColor = screen(st, { color: false, ascii: false }).lines
      for (const l of noColor) assert.doesNotMatch(l, /\x1b\[(?:[0-9;]*;)?(?:3\d|4\d|9\d)[;m]/)
    }
    if (cols === 40) {
      assert.match(screen({ ...base, cols }, P).lines.join('\n'), /\[g RUN-0001 ▾\]/)
    }
  }
})

// F273, the mock docs/plans/mock-workflows-runs-collapse.html on the standalone board, by key and by mouse
const rowHit = (s: State, id: string) => {
  const sc = screen(s, P)
  const hit = sc.hits.find(h => h.action.kind === 'row' && h.action.area === 'runs' && h.action.id === id)
  assert.ok(hit, `no mouse target for ${id}\n${sc.lines.join('\n')}`)
  return { line: sc.lines[hit.y - 1]!, action: hit.action }
}
test('F273: each section opens and closes, no run starts closed, each run opens alone', () => {
  let s = runsState(120, 40)
  for (const [sec, word, open] of [['runs', 'Runs', true], ['workflows', 'Workflows', true], ['norun', 'no run', false], ['agents', 'Agents', false]] as const) {
    const id = headKey(sec)
    assert.ok(rowHit(s, id).line.includes(`${open ? '▾' : '▸'} ${word}`), rowHit(s, id).line)
    const pressed = reduce({ ...s, runsSelected: id }, key('return')).state
    assert.ok(rowHit(pressed, id).line.includes(`${open ? '▸' : '▾'} ${word}`), rowHit(pressed, id).line)
    assert.deepEqual(point(s, rowHit(s, id).action).state.runsOpen.toSorted(), pressed.runsOpen.toSorted(), `a click on ${word} does what Enter does`)
    assert.ok(rowHit(reduce(pressed, key('return')).state, id).line.includes(`${open ? '▾' : '▸'} ${word}`))
  }
  assert.ok(rowHit(s, 'RUN-0012').line.includes('▸ ● RUN-0012'))
  s = point(s, rowHit(s, 'RUN-0012').action).state
  assert.deepEqual(s.openRunIds, ['RUN-0012'])
  assert.ok(rowHit(s, 'RUN-0012').line.includes('▾ ● RUN-0012'))
  assert.ok(screen(s, P).lines.some(l => /s2 F47.*pending · after \S+ · —/.test(l)), 'its stages, with status, after and model')
  assert.ok(!screen(s, P).lines.some(l => /s1 B2/.test(l)), 'the other run stays closed')
  s = point(s, rowHit(s, 'RUN-0012').action).state
  assert.deepEqual(s.openRunIds, [])
})
test('F273: Enter on a stage shows and hides its details, and nothing shows them before', () => {
  const chain = CHAINS['RUN-0012'].replace('tickets: F47', 'tickets: F47 build/sonnet\nfiles: src/only-in-details.ts')
  const s: State = { ...onRuns(runsState(120, 40), RUNS, { ...CHAINS, 'RUN-0012': chain }), openRunIds: ['RUN-0012'], runsSelected: 'stage:RUN-0012:2' }
  const shown = (x: State) => screen(x, P).lines.join('\n').includes('only-in-details.ts')
  assert.equal(shown(s), false)
  const on = reduce(s, key('return')).state
  assert.equal(shown(on), true)
  assert.equal(shown(reduce(on, key('return')).state), false)
})
test('F273: the cursor never stops on a section that is not drawn', () => {
  const s = runsState(120, 40)
  assert.deepEqual(runsItems(s).filter(id => !at(s, id).lines.some(l => l.includes('›'))), [])
})
test('F273: one click on a stage selects it; details need a second click', () => {
  const s: State = { ...runsState(120, 40), openRunIds: ['RUN-0012'], runsSelected: 'RUN-0012' }
  const once = point(s, rowHit(s, 'stage:RUN-0012:2').action).state
  assert.equal(once.runsSelected, 'stage:RUN-0012:2')
  assert.equal(once.stageDetail, null, 'the mock: click stage = select, dblclick stage = details only')
  assert.deepEqual(point(once, rowHit(once, 'stage:RUN-0012:2').action).state.stageDetail, { id: 'RUN-0012', n: 2 })
})
// F273 deep check: a list longer than the screen. Every row must be drawn while the marker is on it.
const LONG_TITLE = 'a stage title that says more than forty characters can hold, down to its very LASTWORD'
const longRun = (id: string, code: string, n: number) => {
  const ns = Array.from({ length: n }, (_, i) => i + 1)
  return ST(ns.map(k => `| ${k} | ${code}${k} F${k} | pending | - | - | |`)) + '## Chain\ndriver: -     hold: -     mode: agents\n'
    + ns.map(k => `### ${code}${k} - stage ${k} - F${k} ${id} ${LONG_TITLE}\ntickets: F${k}\nfiles: src/${id}-${k}.ts\n`).join('')
}
const longState = (cols = 80, rows = 24): State => ({
  ...onRuns(reduce(initial(cols, rows, NOW), key('8')).state, 'RUN-0001  long one  1/20 done\nRUN-0002  long two  0/20 done\n',
    { 'RUN-0001': longRun('RUN-0001', 'L', 20), 'RUN-0002': longRun('RUN-0002', 'M', 20) }),
  cols, rows, now: NOW, openRunIds: ['RUN-0001', 'RUN-0002'], runsSelected: headKey('runs'),
})
const markedRow = (s: State) => {
  const sc = screen(s, P)
  const y = sc.lines.findIndex(l => l.startsWith('›')) + 1
  const hit = sc.hits.find(h => h.y === y)
  return hit?.action.kind === 'row' ? hit.action.id : null
}
for (const [cols, rows] of [[80, 24], [120, 40]] as const) {
  test(`F273: ${cols}x${rows}, 2 runs of 20 stages: the marked row is drawn at every step down and up, and Enter shows that stage's details`, () => {
    let s = longState(cols, rows)
    const items = runsItems(s)
    assert.ok(items.length > 40 && items.includes(headKey('agents')))
    for (const step of ['down', 'up']) {
      for (const id of step === 'down' ? items : items.toReversed()) {
        assert.equal(markedRow(s), id, screen(s, P).lines.join('\n'))
        const m = /^stage:(RUN-\d+):(\d+)$/.exec(id)
        if (m) {
          const lines = screen(reduce(s, key('return')).state, P).lines
          assert.ok(lines.some(l => l.includes(`files src/${m[1]}-${m[2]}.ts`)), `${id}\n${lines.join('\n')}`)
          assert.ok(lines.some(l => l.includes('LASTWORD')), `full title of ${id}\n${lines.join('\n')}`)
          assert.ok(lines.some(l => l.startsWith('›')), 'the stage stays in view with its details')
        }
        s = reduce(s, key(step)).state
      }
    }
  })
  test(`F273: ${cols}x${rows}, a click in a scrolled list keeps the list in place, so the second click shows that stage's details`, () => {
    let from = longState(cols, rows)
    for (let i = 0; i < 30; i++) from = reduce(from, key('down')).state
    const first = screen(from, P)
    const stages = first.hits.filter(h => h.action.kind === 'row' && h.action.id.startsWith('stage:') && h.x < 5)
    assert.ok(stages.length > 5)
    for (const h of stages) {
      const id = h.action.kind === 'row' ? h.action.id : ''
      const once = point(from, h.action).state
      assert.equal(markedRow(once), id)
      const same = screen(once, P).hits.find(x => x.y === h.y && x.x <= h.x && h.x < x.x + x.width)!
      const [, run, n] = /^stage:(RUN-\d+):(\d+)$/.exec(id)!
      if (once.runsSelected !== from.runsSelected) assert.equal(once.stageDetail, null)
      const twice = once.stageDetail ? once : point(once, same.action).state
      assert.deepEqual(twice.stageDetail, { id: run, n: Number(n) }, `the same place on the screen is still ${id}`)
      assert.ok(screen(twice, P).lines.some(l => l.includes(`files src/${run}-${n}.ts`)), id)
    }
  })
}
test('F273: details taller than the list keep their stage in view', () => {
  const s = { ...longState(40, 16), runsSelected: 'stage:RUN-0002:20', stageDetail: { id: 'RUN-0002', n: 20 } }
  assert.equal(markedRow(s), 'stage:RUN-0002:20', screen(s, P).lines.join('\n'))
})
test('F273: a click on a row outside the open run picker closes it and picks nothing', () => {
  const base: State = { ...runsState(120, 40), openRunIds: ['RUN-0012'], runsSelected: 'stage:RUN-0012:2' }
  const open = reduce(base, key('g')).state
  for (const id of ['stage:RUN-0012:2', 'stage:RUN-0012:3', 'RUN-0013', headKey('workflows'), headKey('commits')]) {
    for (const runPickerIndex of [0, 2]) {
      const r = point({ ...open, runPickerIndex }, rowHit(open, id).action)
      assert.deepEqual({ ...r.state, runPickerIndex: base.runPickerIndex }, { ...base, runPickerOpen: false, runPickerIndex: base.runPickerIndex }, id)
      assert.deepEqual(r.effects, [])
    }
  }
})
test('F273: with the auto-fetch question open only its own buttons say yes', () => {
  const base: State = { ...runsState(120, 40), openRunIds: ['RUN-0012'], runsSelected: 'stage:RUN-0012:2', runsOpen: ['runs', 'workflows', 'commits'] }
  const s: State = { ...base, gitActivity: { ...base.gitActivity, root: '/r' } }
  const auto = { kind: 'git-auto' } as const
  const ask = point(reduce(s, key('g')).state, auto).state
  assert.equal(ask.gitAutoAsk, true)
  assert.equal(ask.runPickerOpen, false, 'one question at a time')
  const no = (r: ReturnType<typeof point>, what: string) => {
    assert.equal(r.state.gitActivity.autoFetch, s.gitActivity.autoFetch, what)
    assert.equal(r.state.gitAutoAsk, false, what)
  }
  const rows = screen(ask, P).hits.filter(h => h.action.kind === 'row')
  assert.ok(rows.length > 8)
  for (const h of rows) no(point(ask, h.action), JSON.stringify(h.action))
  // the footer offers the answers, never "enter" for the row under the cursor
  const keys = screen(ask, P).lines.join('\n')
  assert.match(keys, /\[y enable auto-fetch\] · \[n cancel\]/)
  assert.doesNotMatch(keys, /\[enter /)
  no(point(ask, { kind: 'help' }), 'help')
  assert.equal(reduce(reduce(s, key('g')).state, key('7')).state.runPickerOpen, false, 'nor does the picker, by way of Help')
  // it does not follow the user to another tab, where a click on a row would answer it
  no(point(ask, { kind: 'tab', tab: 'tickets' }), 'tab')
  no(point(ask, auto), 'A290: a second click on the button closes the question')
  const yes = screen(ask, P).hits.find(h => h.action.kind === 'git-auto-yes')!
  assert.equal(point(ask, yes.action).state.gitActivity.autoFetch, true)
  no(point(s, yes.action), 'no question, no answer')
})
test('F273: a click on an Explorer row never confirms an open git action', () => {
  const s = runsState(120, 40)
  const action = { kind: 'push', args: ['push'], warn: [], result: null, branch: 'main', head: '1234567' } as unknown as State['explorer']['action']
  const x: State = { ...s, tab: 'explorer', explorer: { ...s.explorer, action } }
  const r = point(x, { kind: 'row', area: 'explorer', id: 'xs:files' })
  assert.deepEqual([r.state, r.effects], [x, []])
})
test('F273: the terminal board draws Agents as it draws Workflows: a header, and that it is not observable there', () => {
  const s = runsState(120, 40)
  const heads = screen(s, P).lines.filter(l => /^. [▾▸] (Runs|Workflows|no run|Agents|Commits)/.test(l)).map(l => l.slice(4).trim())
  assert.deepEqual(heads, ['Runs (3)', 'Workflows', 'no run', 'Agents', 'Commits'])
  const on = point(s, rowHit(s, headKey('agents')).action).state
  assert.match(screen(on, P).lines.join('\n'), /▾ Agents\n {4}not observable here - only the host that runs an agent sees it\n/)
})
test('F273: a run header says running only while a stage is in flight', () => {
  const heads = screen(runsState(120, 40), P).lines.filter(l => /● RUN-/.test(l)).map(l => l.trim().split('  ').at(-1))
  assert.deepEqual(heads, ['1/3 done', 'planned · 2 stages', '2/2 done'])
  const head = (state: string) => {
    const s = onRuns(runsState(120, 40), RUNS, { ...CHAINS, 'RUN-0012': CHAINS['RUN-0012'].replace('| 2 | S2 F47 | pending', `| 2 | S2 F47 | ${state}`) })
    return rowHit(s, 'RUN-0012').line
  }
  assert.match(head('~'), /1\/3 · running$/)
  for (const stopped of ['!', '?']) assert.match(head(stopped), /1\/3 done$/, 'a stopped run is not called running')
})

// --- F273 round 2: an opened finished run, read by the engine itself ---
const tableOnly = ST(['| 1 | U1 F1 one | x | build | - | a1 |', '| 2 | U2 F2 two | x | build | - | a2 |'])
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise(r => setImmediate(r)) }
async function board(list: string, files: Record<string, string>) {
  const w = { list, files, reads: [] as string[], other: [] as string[], hold: null as Promise<void> | null }
  const host: Host = {
    repoRoot: '/repo', stat: async () => null, read: async p => { throw new Error('ENOENT: ' + p) },
    run: async (call, args) => {
      if (call === 'relay-list') return { code: 0, out: w.list, err: '', argv: [] }
      if (call !== 'relay-resume') { w.other.push(call); return { code: 1, out: '', err: '', argv: [] } }
      w.reads.push(args[0]!)
      const out = w.files[args[0]!]
      if (w.hold) await w.hold
      return out === undefined ? { code: 1, out: '', err: 'no such run', argv: [] } : { code: 0, out, err: '', argv: [] }
    },
  }
  const eng = makeEngine({ host, state: { ...initial(100, 40, NOW), tab: 'runs' }, email: null, once: true, onChange: () => {}, onQuit: () => {} })
  await eng.readAll()
  const press = async (name: string) => { eng.key(key(name)); await settle() }
  const click = async (id: string) => { eng.point(rowHit(eng.state, id).action); await settle() }
  const poll = async () => { await press('2'); await press('8') }   // entering the tab polls the runs, as its timer does
  return { w, eng, press, click, poll, text: () => screen(eng.state, P).lines.join('\n') }
}
const DONE2 = 'RUN-0011  done before  2/2 done\nRUN-0010  older  2/2 done\n'

test('F273: a finished run is read when it is opened, not by a poll, and shows its stages', async () => {
  for (const [what, file] of [['with a chain', CHAINS['RUN-0011']], ['with only a stage table', tableOnly]] as const) {
    const b = await board(DONE2, { 'RUN-0011': file, 'RUN-0010': file })
    assert.deepEqual(b.w.reads, [], 'no poll reads the finished runs')
    let go = () => {}
    b.w.hold = new Promise(r => { go = r })
    await b.click('RUN-0011')
    assert.match(b.text(), /reading its stages/, what)
    go(); await settle()
    assert.match(b.text(), / s1 F1 .*landed/, what)
    assert.match(b.text(), / s2 F2 .*landed/, what)
    assert.doesNotMatch(b.text(), /reading its stages/)
    await b.poll(); await b.click('RUN-0011')
    await b.poll()
    assert.match((await b.click('RUN-0011'), b.text()), / s2 F2 /, 'kept over a poll and a close')
    b.w.reads.pop()                                  // the second opening's own read
    assert.deepEqual(b.w.reads, ['RUN-0011'], what)
  }
})
test('F273: a run opened and closed again before its read ends is read once and stays closed', async () => {
  const b = await board(DONE2, CHAINS)
  let go = () => {}
  b.w.hold = new Promise(r => { go = r })
  await b.click('RUN-0011'); await b.click('RUN-0011'); await b.click('RUN-0011'); await b.click('RUN-0011')
  go(); await settle()
  assert.deepEqual(b.w.reads, ['RUN-0011'])
  assert.doesNotMatch(b.text(), / s1 F1 /)
  await b.click('RUN-0011')
  assert.match(b.text(), / s1 F1 /)
  assert.deepEqual(b.w.reads, ['RUN-0011', 'RUN-0011'])
})
test('F273: a run that finishes while it is open keeps its stages, read once more', async () => {
  const b = await board('RUN-0011  done before  1/2 done\n', { 'RUN-0011': CHAINS['RUN-0011'].replace('| 2 | U2 F2 | x |', '| 2 | U2 F2 | ~ |') })
  await b.click('RUN-0011')
  assert.match(b.text(), / s2 F2 .*in flight/)
  Object.assign(b.w, { list: DONE2, files: CHAINS, reads: [] })
  await b.poll()
  assert.match(b.text(), / s2 F2 .*landed/)
  await b.poll()
  assert.deepEqual(b.w.reads, ['RUN-0011'])
})
test('F273: a run file with no stages says so', async () => {
  const b = await board(DONE2, { 'RUN-0011': '# Resuming x.md\n' })
  await b.click('RUN-0011')
  assert.match(b.text(), /no stages in its run file/)
})
test('F273: a failed read says so, r reads again and never queues the run for a rerun', async () => {
  const b = await board(DONE2, {})
  await b.click('RUN-0011')
  assert.match(b.text(), /stages not read .* r tries again/)
  assert.match(b.text(), /\[r read again\]/)
  assert.doesNotMatch(b.text(), /\[r rerun\]/)
  b.w.files = CHAINS
  let go = () => {}
  b.w.hold = new Promise(r => { go = r })
  await b.press('r'); await b.press('r')
  assert.match(b.text(), /reading its stages/)
  go(); await settle()
  assert.match(b.text(), / s1 F1 /)
  assert.deepEqual(b.w.reads, ['RUN-0011', 'RUN-0011'])
  assert.ok(!b.w.other.includes('relay-queue-add'))
})
test('F273: a finished run opened from the picker is read too', async () => {
  const b = await board(DONE2, CHAINS)
  const run = b.eng.state.runs[0]!.id
  b.w.files = { [run]: tableOnly }
  await b.press('g')
  b.eng.point({ kind: 'run-picker-pick', id: run }); await settle()
  assert.match(b.text(), / s1 F1 /)
})
test('F273: Enter does not answer the auto-fetch question, and a git button closes it', () => {
  const base = runsState(120, 40)
  const s: State = { ...base, runsOpen: ['runs', 'workflows', 'commits'], gitAutoAsk: true, gitActivity: { ...base.gitActivity, root: '/r' } }
  for (const k of ['return', 'enter']) {
    const r = reduce(s, key(k))
    assert.deepEqual([r.state.gitAutoAsk, r.state.gitActivity.autoFetch, r.effects], [true, false, []], k)
  }
  assert.equal(reduce(s, key('y')).state.gitActivity.autoFetch, true)
  const others = screen(s, P).hits.map(h => h.action).filter(a => a.kind.startsWith('git-') && a.kind !== 'git-auto-yes')
  assert.ok(['git-open', 'git-refresh', 'git-action', 'git-auto'].every(k => others.some(a => a.kind === k)), JSON.stringify(others))
  for (const a of others) {
    const r = point(s, a).state
    assert.equal(r.gitAutoAsk, false, JSON.stringify(a))
    assert.equal(reduce({ ...r, explorer: { ...r.explorer, action: null } }, key('y')).state.gitActivity.autoFetch, false, JSON.stringify(a))
  }
})
test('F273: a title of wide characters wraps to the terminal cells and keeps its end', () => {
  const title = '漢'.repeat(58) + '終わり'
  const s: State = { ...onRuns(runsState(80, 40), 'RUN-0011  done before  1/1 done\n', { 'RUN-0011': `## Chain\n### U1 - stage 1 - F1 ${title}\ntickets: F1\n` }), openRunIds: ['RUN-0011'], stageDetail: { id: 'RUN-0011', n: 1 } }
  const lines = screen(s, P).lines
  assert.match(lines.join('\n'), /終わり/)
  for (const l of lines) assert.ok(cells(l) <= 80, l)
  assert.deepEqual(wrapDescription('漢'.repeat(12), 10), ['漢'.repeat(5), '漢'.repeat(5), '漢漢'])
})
test('F273: the marker is on the selected row inside an open Commits section', () => {
  const base = runsState(80, 40)
  const c = (n: number) => ({ sha: `${n}`.repeat(40), short: `${n}`.repeat(7), date: '2026-10-18', author: 'A', email: 'a@b.c', subject: 'a subject far too long for one row of a terminal that is only eighty columns wide ' + n })
  const x = { ...base.explorer.x, commits: [c(1), c(2)], incoming: [c(3)], upstream: { name: 'origin/main', ahead: 2, behind: 1 }, open: ['xs:commits', 'xs:incoming'], selected: 'xf:other' } as State['explorer']['x']
  for (const commitView of ['local', 'incoming'] as const) {
    const s: State = { ...base, runsOpen: ['commits'], commitView, explorer: { ...base.explorer, x } }
    const items = runsItems(s).filter(i => /^x[sci]:/.test(i))
    assert.ok(items.length >= 3, items.join())
    for (const id of items) {
      const sc = screen({ ...s, runsSelected: id }, P)
      const marked = sc.lines.filter(l => l.startsWith('›'))
      assert.equal(marked.length, 1, id + '\n' + sc.lines.join('\n'))
      assert.equal(markedRow({ ...s, runsSelected: id }), id)
      for (const l of sc.lines) assert.ok(cells(l) <= 80, l)
    }
  }
})
test('F273: v reverts the commit under the marker, not the one opened before', () => {
  const base = runsState(80, 40)
  const c = (n: number) => ({ sha: `${n}`.repeat(40), short: `${n}`.repeat(7), date: '2026-10-18', author: 'A', email: 'a@b.c', subject: 's' + n })
  const x = { ...base.explorer.x, commits: [c(1), c(2)], worktree: [], open: ['xs:commits'], selected: 'xc:' + c(1).sha } as State['explorer']['x']
  const s: State = { ...base, runsOpen: ['commits'], runsSelected: 'xc:' + c(2).sha, explorer: { ...base.explorer, x } }
  const here = { branch: 'main', head: c(1).sha, dirty: 0 }
  assert.deepEqual(planExplorerAction(s, 'revert', here).explorer.action?.args, ['revert', '--no-edit', c(2).sha])
  const off = planExplorerAction({ ...s, runsSelected: 'xs:commits' }, 'revert', here)
  assert.deepEqual([off.explorer.action, off.toast], [null, '■ select a commit first'])
})
test('F273: two finished runs with one id: both show the file, read once', async () => {
  const b = await board('RUN-0025  first of two  8/8 done\nRUN-0025  second of two  7/7 done\n', { 'RUN-0025': tableOnly })
  await b.click('RUN-0025'); await b.poll()
  assert.equal(b.text().match(/ s1 F1 /g)?.length, 2, b.text())
  assert.match(b.text(), /first of two[^]*second of two/)
  assert.deepEqual(b.w.reads, ['RUN-0025'])
})
test('F273: a run that finishes during a poll and is opened before the poll ends is read at its end', async () => {
  const b = await board('RUN-0011  done before  1/2 done\nRUN-0012  board  1/3 done\n', CHAINS)
  Object.assign(b.w, { list: 'RUN-0011  done before  2/2 done\nRUN-0012  board  1/3 done\n', reads: [] })
  await b.press('2')
  let go = () => {}
  b.w.hold = new Promise(r => { go = r })
  await b.press('8')                                  // the poll now waits for RUN-0012
  assert.deepEqual(b.w.reads, ['RUN-0012'])
  await b.click('RUN-0011')
  go(); await settle()
  assert.match(b.text(), /RUN-0011 .*2\/2 done\n.* s1 F1 /)
  assert.deepEqual(b.w.reads, ['RUN-0012', 'RUN-0011'])
})

// --- F273 round 4 ---
const commitRow = (n: number) => ({ sha: `${n}`.repeat(40), short: `${n}`.repeat(7), date: '2026-10-18', author: 'A', email: 'a@b.c', subject: 's' + n })
test('F273: every row that can hold the marker keeps it over a real poll; a row that is gone gives it to a near one', async () => {
  const b = await board('RUN-0012  board  1/2 done\n' + DONE2, { ...CHAINS, 'RUN-0011': tableOnly })
  await b.click('RUN-0011')
  const st = b.eng.state
  st.runsOpen = ['runs', 'workflows', 'norun', 'agents', 'commits']
  const explorer = { ...st.explorer, x: { ...st.explorer.x, commits: [commitRow(1), commitRow(2)], incoming: [commitRow(3)], upstream: { name: 'origin/main', ahead: 2, behind: 1 }, open: ['xs:commits', 'xs:incoming'] } as State['explorer']['x'] }
  st.explorer = explorer
  for (const side of ['local', 'incoming'] as const) {
    b.eng.state.commitView = side
    b.eng.state.explorer = explorer
    const items = runsItems(b.eng.state)
    assert.ok(items.includes(side === 'local' ? 'xc:' + commitRow(2).sha : 'xi:' + commitRow(3).sha) && items.includes('stage:RUN-0011:2'), items.join())
    for (const id of items) {
      Object.assign(b.eng.state, { runsSelected: id, explorer })
      const before = b.eng.state.runs
      // off a run, r polls the runs alone: a whole read would also ask this host for git, which it has not
      if (/^(RUN-|stage:)/.test(id)) await b.eng.readAll(); else await b.press('r')
      await settle()
      assert.notEqual(b.eng.state.runs, before, 'polled')
      assert.equal(runsCursor(b.eng.state), id)
      assert.equal(markedRow(b.eng.state), id)
    }
  }
  // gone: a commit gives the marker to its list's header, never to a run
  Object.assign(b.eng.state, { commitView: 'local', explorer })
  b.eng.state.runsSelected = 'xc:' + '9'.repeat(40)
  await b.press('r')
  assert.equal(runsCursor(b.eng.state), 'xs:commits')
  assert.equal(planExplorerAction(b.eng.state, 'revert', { branch: 'main', head: commitRow(1).sha, dirty: 0 }).explorer.action, null, 'no revert of a commit that is not marked')
  // a stage: to its run; a run: to the one now in its place
  b.eng.state.runsSelected = 'stage:RUN-0011:2'
  b.w.files['RUN-0011'] = ST(['| 1 | U1 F1 one | x | build | - | a1 |'])
  await b.press('r'); await settle()
  assert.equal(runsCursor(b.eng.state), 'RUN-0011')
  b.w.list = 'RUN-0012  board  1/2 done\nRUN-0010  older  2/2 done\n'
  await b.eng.readAll(); await settle()
  assert.equal(b.eng.state.runsSelected, 'RUN-0010')
})
test('F273: an unfinished run with only a stage table shows its stages', async () => {
  const b = await board('RUN-0012  board  1/3 done\n', { 'RUN-0012': ST(['| 1 | S1 F401 work item 1 | x | b | - | a1 |', '| 2 | S2 F402 work item 2 | ~ | b | - | |', '| 3 | S3 F403 work item 3 |  | b | - | |']) })
  await b.click('RUN-0012')
  assert.match(b.text(), / s1 F401 work item 1 .*landed/)      // the code and the ticket once
  assert.match(b.text(), / s2 F402 work item 2 .*in flight/)
  assert.match(b.text(), / s3 F403 work item 3 .*pending/)
  assert.doesNotMatch(b.text(), /no stages in its run file/)
  const title = (cell: string) => parseRuns('RUN-1  x  1/1 done\n', { 'RUN-1': ST([`| 1 | ${cell} | x | b | - | a |`]) })[0]!.stages[0]!.title
  assert.deepEqual(['AABA F81 reconcile', 'F81 reconcile', 'harness A87 A88', 'verify F81 build'].map(title), ['F81 reconcile', 'F81 reconcile', 'harness A87 A88', 'verify F81 build'])
})
test('F273: a finished run opened again, or r on it, reads its file again; a poll does not', async () => {
  const one = (title: string) => ST([`| 1 | U1 F1 ${title} | x | build | - | a1 |`])
  const b = await board('RUN-0011  done before  1/1 done\n', { 'RUN-0011': one('first') })
  await b.click('RUN-0011')
  b.w.files = { 'RUN-0011': one('second') }
  await b.poll()
  assert.match(b.text(), / s1 F1 first/)
  await b.click('RUN-0011'); await b.poll()
  assert.deepEqual(b.w.reads, ['RUN-0011'], 'no poll reads it, open or closed')
  await b.click('RUN-0011')
  assert.match(b.text(), / s1 F1 second/)
  b.w.files = { 'RUN-0011': one('third') }
  assert.match(b.text(), /\[r read again\]/)
  await b.press('r')
  assert.match(b.text(), / s1 F1 third/)
  assert.deepEqual([b.w.reads.length, b.w.other.includes('relay-queue-add')], [3, false])
  b.w.files = {}                                       // a read that fails keeps the stages and says so
  await b.press('r')
  assert.match(b.text(), / s1 F1 third/)
  assert.match(b.text(), /RUN-0011 not read again/)
  b.w.files = { 'RUN-0011': one('fourth') }            // A290: a good read takes the message away
  await b.press('r')
  assert.match(b.text(), / s1 F1 fourth/)
  await b.poll()
  assert.doesNotMatch(b.text(), /not read again/)
})
test('F273: a 0/0 run is read when it is opened, without a poll', async () => {
  const b = await board('RUN-0006  nostages  0/0 done\n', { 'RUN-0006': '# Resuming x.md\n' })
  await b.click('RUN-0006')
  assert.match(b.text(), /no stages in its run file/)
  assert.deepEqual(b.w.reads, ['RUN-0006'])
})
