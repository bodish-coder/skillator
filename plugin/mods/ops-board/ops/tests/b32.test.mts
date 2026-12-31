import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { frame } from '../draw'
import { initial, onMachine, onUsage, reduce } from '../state'
import type { State } from '../state'
import { ownProfile } from '../status'
import { makeEngine } from '../engine'

// B32 (repro, RUN-0040 s310): the ops board as Antigravity (agy) opens it.

// The table `p` reads (`ops --status --refresh`), a claude and an agy profile with model rows.
const PROFILES = 'profile  5h used  7d used\nclaude   13%      94%\n  Opus   -        40%\n  Fable  -        43%\nagy      5%       20%\n  Gemini -        20%\n'
const MACHINE = 'DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=1\nMEM_FREE=5000000000\nHOLD=-\n'

test('B32: Health at 80x24 with the profiles table still shows every Machine row', () => {
  const s: State = { ...onMachine({ ...initial(80, 24, 0), tab: 'health' }, MACHINE, 0).state, profiles: PROFILES }
  const f = frame(s, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(f, /session /)
  assert.match(f, /\+2 more · ops --status lists every row/, 'the session line leaves one fewer profile row at 80×24')
  assert.match(f, /Stale locks/, 'the Health body is cut off below the profiles table:\n' + f)
})

test('B32: a board started from agy (ANTIGRAVITY_APP_DATA_DIR, as usage-watch reads it) names the agy profile', () => {
  const home = mkdtempSync(join(tmpdir(), 'b32-'))
  const dir = join(home, '.gemini', 'antigravity-cli').replace(/\\/g, '/')
  mkdirSync(dir, { recursive: true })
  assert.equal(ownProfile({ HOME: home, ANTIGRAVITY_APP_DATA_DIR: dir })?.cli, 'agy')
  assert.equal(ownProfile({
    HOME: home,
    SKILLATOR_CLI: 'agy',
    CLAUDE_CONFIG_DIR: join(home, '.claude-work'),
    ANTIGRAVITY_APP_DATA_DIR: dir,
  })?.dir, dir)
})

test('B32: the board reads the profile table once at open - a plain read, never --refresh - and says so meanwhile', async () => {
  const asked: boolean[] = []
  let done = (_: string) => {}
  const host = {
    win: false, skillsDir: '/s', repoRoot: '/r', inboxDir: '/common/skillator',
    stat: async () => ({ mtimeMs: 1, size: 20 }),
    read: async (p: string) => (p.endsWith('TICKETS.md') ? '- [ ] F1 — Example\n' : ''),
    run: async (call: string) => ({ code: 0, err: '', argv: [], out: call === 'pending-machine' ? MACHINE : '' }),
    git: async () => ({ code: 0, err: '', out: '', argv: [] }),
    write: async () => undefined,
    bins: async () => ({ npm: [], sh: null, ps: null, make: null }),
    gitEmail: async () => null,
    spawn: () => ({ stop() {} }),
    status: (refresh: boolean) => { asked.push(refresh); return new Promise<any>(r => { done = out => r({ code: 0, out, err: '', argv: [] }) }) },
  }
  const e = makeEngine({ host: host as any, state: { ...initial(80, 24, 0), tab: 'health' }, email: null, once: false, onChange: () => {}, onQuit: () => {} })
  try {
    await e.start()
    assert.deepEqual(asked, [false])
    assert.match(frame(e.state, { color: false, ascii: false, plain: true }).join('\n'), /reading every profile\.\.\./)
    done(PROFILES)
    await new Promise(r => setTimeout(r, 0))
    assert.equal(e.state.profiles, PROFILES)
  } finally { e.stop() }
})

test('B32: Health with a toast at 80x24 marks the rows it leaves out and keeps the Machine rows', () => {
  const s: State = { ...onMachine({ ...initial(80, 24, 0), tab: 'health' }, MACHINE, 0).state, profiles: PROFILES, toast: '↻ profiles read' }
  const f = frame(s, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(f, /\+\d+ more/)
  assert.match(f, /Stale locks/)
})

test('B32: the Health footer names p as the on-demand status read', () => {
  const s: State = { ...initial(80, 24, 0), tab: 'health' }
  assert.match(frame(s, { color: false, ascii: false, plain: true }).join('\n'), /p re-read status/)
})

// The agy profile of a person who also has other CLIs: its rows stand after theirs in the table.
const agyState = (cols: number, rows: number): State => {
  const s = onUsage(initial(cols, rows, 0), 'src=agy 5h=5.0 7d=20.0 ctx=- max=20.0\n', 0).state
  return { ...onMachine({ ...s, tab: 'health' }, MACHINE, 0).state, profiles: PROFILES }
}
for (const cols of [80, 120]) {
  test(`B32: Health in agy fills each row and shows the per-model table at ${cols} columns`, () => {
    const f = frame(agyState(cols, 50), { color: false, ascii: false, plain: true })
    for (const line of f) assert.ok([...line].length <= cols, line)
    const text = f.join('\n')
    for (const row of [/5-hour +.*5%/, /7-day +.*20%/, /Memory +4\.7 GB/, /Disk C: +84 GB/, /Hold +none/, /Stale locks +none/, /claude +13% +94%/, /Opus/, /Fable/, /agy +5% +20%/, /Gemini +- +20%/]) assert.match(text, row)
    assert.doesNotMatch(text, /not read yet|reading every|p reads every|\+\d+ more/)
  })
  test(`B32: Health in agy shows the quota rows of agy itself at ${cols} columns and 24 rows`, () => {
    const text = frame(agyState(cols, 24), { color: false, ascii: false, plain: true }).join('\n')
    assert.match(text, /agy +5% +20%/, text)
    assert.match(text, /Gemini +- +20%/, text)
  })
}

test('B32: with many profiles at 80x24 the own profile leads, then those near a limit, and the rest is counted', () => {
  const many = 'profile  5h used  7d used\n' + Array.from({ length: 12 }, (_, i) => `claude-${i}  ${i === 9 ? 91 : 4}%  10%\n  Opus  -  3%\n`).join('') + 'agy  5%  20%\n  Gemini  -  20%\n'
  const s: State = { ...agyState(80, 24), profiles: many }
  const f = frame(s, { color: false, ascii: false, plain: true }), text = f.join('\n')
  assert.equal(f.length, 24)
  assert.match(text, /profile +5h used +7d used\s+agy +5% +20%\s+Gemini +- +20%\s+claude-9 +91%/, text)
  assert.match(text, /\+\d+ more · ops --status lists every row/)
  assert.match(text, /Stale locks/)
  const other = frame({ ...s, profile: 'claude-3' }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(other, /7d used\s+claude-3 +4%/, 'the named profile is the own one, not the CLI of the reading')
  const wide = frame({ ...s, rows: 60 }, { color: false, ascii: false, plain: true }).join('\n')
  assert.ok(wide.indexOf('claude-0') < wide.indexOf('agy  '), 'a table that fits keeps the order of ops --status')
})

test('B32: at 80x24 the own model rows go before the update commands, also with a toast', () => {
  const s: State = { ...agyState(80, 24), profile: 'agy', versions: 'skillator 5.3.0', sessionId: 'f0f138f5-18e9-47c0-92dd-d96adcaa6098', profiles: PROFILES + '  Claude  -  20%\n  GPT  -  2%\n' }
  const text = (x: State) => frame(x, { color: false, ascii: false, plain: true }).join('\n')
  for (const row of [/agy +5% +20%/, /Gemini +- +20%/, /Claude +- +20%/, /GPT +- +2%/, /Stale locks/]) assert.match(text(s), row)
  for (const row of [/agy +5% +20%/, /Gemini +- +20%/, /Stale locks/]) assert.match(text({ ...s, toast: '↻ profiles read' }), row)
  assert.match(text({ ...s, profiles: 'profile  5h used  7d used\nagy  5%  20%\n' }), /skillator-update-all/)
})

test('B32: in a small window the own profile always shows, and +N more counts exactly the profile rows left out', () => {
  const extras: Partial<State>[] = [{}, { toast: '↻ profiles read' }, { sessionId: 'f0f138f5-18e9-47c0-92dd-d96adcaa6098', session: 'cc-osyb' },
    { toast: '↻ profiles read', sessionId: 'f0f138f5-18e9-47c0-92dd-d96adcaa6098', session: 'cc-osyb', versions: 'skillator 5.3.0' }]
  for (const [cols, rows] of [[60, 20], [80, 24], [100, 30], [60, 16]] as const) for (const n of [1, 3, 13]) for (const extra of extras) {
    const rowsOf = [...Array.from({ length: n - 1 }, (_, i) => [`claude-${i}  ${i === 9 ? 91 : 4}%  10%`, '  Opus  -  3%']).flat(), 'agy  5%  20%', '  Gemini  -  20%', '  GPT  -  2%']
    const f = frame({ ...agyState(cols, rows), profile: 'agy', profiles: ['profile  5h used  7d used', ...rowsOf].join('\n') + '\n', ...extra }, { color: false, ascii: false, plain: true })
    const text = f.join('\n'), at = `${cols}x${rows}, ${n} profiles, ${Object.keys(extra)}\n${text}`
    assert.equal(f.length, rows, at)
    assert.match(text, /^ +agy +5% +20%/m, at)
    const shown = rowsOf.filter(r => f.includes('  ' + r)).length + (n > 1 ? f.filter(l => l === '    Opus  -  3%').length - (f.includes('    Opus  -  3%') ? n - 1 : 0) : 0)
    assert.equal(Number(/\+(\d+) more · ops --status/.exec(text)?.[1] ?? 0), rowsOf.length - shown, at)
    if (rows > 16 && !extra.toast) assert.match(text, /Memory +4\.7 GB/, at)
  }
})

test('B32: p on Health reads the status again', () => {
  const s = agyState(80, 24)
  const step = reduce(s, { name: 'p', sequence: 'p' })
  assert.deepEqual(step.effects.map(e => [e.kind, (e as { refresh?: boolean }).refresh]), [['status', true]])
  const then = (step.effects[0] as { then: (r: unknown) => (s: State) => State | { state: State } }).then
  const after = then({ code: 0, out: 'profile  5h used  7d used\nagy      6%       21%\n', err: '', argv: [] })(step.state)
  assert.match(('state' in after ? after.state : after).profiles ?? '', /agy +6% +21%/)
})
