import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ansi, cells, frame, frameSegs, plain, screen } from '../draw'
import { connectFields, initial, onBoard, onRuns, openHelp, openStartRun, reduce, onInbox } from '../state'
import type { State } from '../state'
import type { Box } from '../../types'
import { parseBoard } from '../../hooks/lib/board'
import { BOARD } from '../../tests/fixtures'
import { RELEASE_ARGS } from '../../hooks/lib/dashboard'
import { decideQuestionsPrompt } from '../../hooks/lib/calls'
import { connectRows, fallback, freshConnect } from '../../hooks/lib/teamsconnect'
import type { Connect } from '../../hooks/lib/teamsconnect'

const ALL: Box[] = ['~', '%', '!', '?', ' ', '>', 'x', '-']
const fresh = onBoard(initial(80, 24, 0), parseBoard(BOARD, 'T', 1, 1), [{ handle: '@asha', emails: [] }, { handle: '@vidul', emails: [] }], null)
const s: State = { ...fresh, open: ALL, selected: 'B2' }
const P = { color: false, ascii: false, plain: true }

const RUNS_BODY = `RUN-0012  the ops board  2/4 done
RUN-0026  marathon run   3/5 done
`
const withRuns = onRuns(s, RUNS_BODY, 0)

const VIEWPORT_WIDTHS = [40, 60, 80, 100, 120]
const TABS: State['tab'][] = ['tickets', 'runs', 'health', 'messages', 'explorer', 'run', 'help', 'dashboard', 'peers']   // F277: Peers swept too

test('Dashboard opens with 1 and keeps its summaries and tab hitboxes visible at every width', () => {
  for (const cols of VIEWPORT_WIDTHS) {
    const initialFrame = screen({ ...withRuns, cols, rows: 18 }, P)
    for (const tab of TABS) {
      assert.ok(initialFrame.hits.some(h => h.action.kind === 'tab' && h.action.tab === tab), `${tab} is clickable at ${cols}`)
    }
    // F277: at 40 the chrome is two rows taller (Peers on a 3rd tab row, [f force resume] a 4th footer row): 20 rows keep the body of 18 before
    const selected = reduce({ ...withRuns, cols, rows: cols <= 40 ? 20 : 18 }, { name: '1' })
    // F229: the first Dashboard visit reads the Teams status for its listener line; F206: and whether a release is ready
    // F261: then a local git read (cache, no fetch/pull/push)
    const kinds = selected.effects.map(e => (e as { call?: string }).call ?? e.kind)
    assert.deepEqual(kinds.slice(0, 2), ['team-arm-status', 'git'])
    assert.ok(kinds.includes('git-cache'))
    assert.equal(selected.effects.some(e => e.kind === 'git' && ['fetch', 'pull', 'push'].includes(e.args[0] ?? '')), false)
    const { lines } = screen(selected.state, { ...P, ascii: true })
    const contents = lines.slice(2).join('\n')
    assert.doesNotMatch(contents, /open \/ \d+ blocked/)   // F224: no Tickets panel
    assert.match(contents, /Machine facts unavailable/)
    // F232: Workflows as Health is - label then figure, in pairs (a narrow cell joins them with ' . ')
    assert.match(contents, /Running 2( {2,}| \. )Planned 0/)
    assert.match(contents, /Completed 0/)
    assert.match(contents, /0 unread/)
    assert.doesNotMatch(contents, /[^\x20-\x7e\n]/)
    const overview = screen({ ...selected.state, rows: 24 }, { ...P, ascii: true })
    const overviewBody = overview.lines.slice(2).join('\n')
    assert.doesNotMatch(overviewBody, /^[=.+#!?]{30}(?: |$)/m, `F224: no ticket status bar at ${cols} columns`)
    for (const tab of ['health', 'runs', 'messages']) {
      assert.ok(overview.hits.some(h => h.y > 2 && h.action.kind === 'tab' && h.action.tab === tab), `overview links to ${tab} at ${cols} columns`)
    }
  }
})

test('Dashboard in a short split pane: Health and both Git counts stay, the frame never overflows (F261)', () => {
  const git = {
    ...withRuns.explorer,
    x: { ...withRuns.explorer.x, upstream: { name: 'origin/main' as const, ahead: 0, behind: 2 }, worktree: [] },
  }
  const activity = { root: 'C:/repo', branch: 'main', head: 'abc', lastFetchAt: null, fetchError: null, readError: null, headNotice: null, autoFetch: false }
  // F277: 14 rows - the 40-col chrome grew by two rows (a 3rd tab row, a 4th footer row); the body is the 12-row one before
  const lines = frame({ ...withRuns, tab: 'dashboard', cols: 40, rows: 14, explorer: git, gitActivity: activity }, { ...P, ascii: true }).slice(2).join('\n')
  assert.match(lines, /HEALTH/)
  assert.match(lines, /\[\^ 0 local\]/)
  assert.match(lines, /\[v 2 incoming\]/)
  for (const rows of [5, 6, 7, 8, 9, 10, 11, 12]) {
    const short = screen({ ...withRuns, tab: 'dashboard', cols: 40, rows, explorer: git, gitActivity: activity }, { ...P, ascii: true })
    assert.equal(short.lines.length, rows, `${rows} rows`)
    for (const l of short.lines) assert.ok(cells(l) <= 40, `${cells(l)} > 40: ${l}`)
    for (const hit of short.hits) {
      assert.ok(hit.x >= 1 && hit.y >= 1 && hit.y <= rows, `hit out of ${rows} rows`)
      assert.ok(hit.x + hit.width - 1 <= 40, `hit wider than 40`)
    }
  }
})

test('F266: wide Dashboard Health shows SYSTEM and GIT as peer columns on one row band (cols >= 72)', () => {
  const git = {
    ...withRuns.explorer,
    x: { ...withRuns.explorer.x, upstream: { name: 'origin/main' as const, ahead: 0, behind: 2 }, worktree: [] },
  }
  const activity = { root: 'C:/repo', branch: 'main', head: 'abc', lastFetchAt: null, fetchError: null, readError: null, headNotice: null, autoFetch: false }
  for (const cols of [80, 100, 120]) {
    const sc = screen({ ...withRuns, tab: 'dashboard', cols, rows: 24, explorer: git, gitActivity: activity }, { ...P, ascii: true })
    const body = sc.lines.slice(2).join('\n')
    assert.match(body, /HEALTH/)
    assert.match(body, /SYSTEM/)
    assert.match(body, /GIT/)
    assert.ok(sc.lines.slice(2).some(l => /SYSTEM/.test(l) && /\bGIT\b/.test(l)), `SYSTEM beside GIT label at ${cols} columns`)
    assert.ok(sc.lines.slice(2).some(l => /RAM|Machine/.test(l) && /\[(?:\^|v)/.test(l)), `machine facts beside Git badges at ${cols} columns`)
    for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cells(l)} > ${cols}: ${l}`)
  }
})

test('F261 Git count badges and deep-link hits at 40, 60, 80, 100 and 120', () => {
  const git = {
    ...withRuns.explorer,
    x: { ...withRuns.explorer.x, upstream: { name: 'origin/main' as const, ahead: 0, behind: 2 }, worktree: [] },
  }
  const activity = { root: 'C:/repo', branch: 'main', head: 'abc', lastFetchAt: null, fetchError: null, readError: null, headNotice: null, autoFetch: false }
  for (const cols of VIEWPORT_WIDTHS) {
    const sc = screen({ ...withRuns, tab: 'dashboard', cols, rows: 24, explorer: git, gitActivity: activity }, { ...P, ascii: true })
    const body = sc.lines.join('\n')
    assert.match(body, /\[\^ 0 local\]/, `local badge at ${cols}`)
    assert.match(body, /\[v 2 incoming\]/, `incoming badge at ${cols}`)
    assert.ok(sc.hits.some(h => h.action.kind === 'git-open' && h.action.side === 'local'), `local hit at ${cols}`)
    assert.ok(sc.hits.some(h => h.action.kind === 'git-open' && h.action.side === 'incoming'), `incoming hit at ${cols}`)
    assert.equal(sc.lines.length, 24)
    for (const l of sc.lines) assert.ok(cells(l) <= cols, `${cells(l)} > ${cols}: ${l}`)
    for (const hit of sc.hits) {
      assert.ok(hit.y <= 24 && hit.x >= 1 && hit.x + hit.width - 1 <= cols)
    }
  }
  const none = screen({
    ...withRuns, tab: 'dashboard', cols: 40, rows: 24,
    explorer: { ...git, x: { ...git.x, upstream: 'none' } },
    gitActivity: activity,
  }, { ...P, ascii: true })
  assert.match(none.lines.join('\n'), /\[v No upstream incoming\]/)
  const failed = screen({
    ...withRuns, tab: 'dashboard', cols: 80, rows: 24, explorer: git,
    gitActivity: { ...activity, fetchError: 'unable to access origin' },
  }, { ...P, ascii: true })
  const failedText = failed.lines.join('\n')
  assert.match(failedText, /Fetch failed: unable to access origin/)
  assert.match(failedText, /Stale tracking data/)
})

test('F310: Dashboard HEALTH and Health tab show this session id at 40/60/80/100/120', () => {
  const sid = '982c2a-ab12-cd34-EF56-session-full'
  for (const cols of VIEWPORT_WIDTHS) {
    const dash = screen({ ...withRuns, tab: 'dashboard', cols, rows: 36, session: 'cu-pend21', sessionId: sid }, { ...P, ascii: true })
    const health = screen({ ...withRuns, tab: 'health', cols, rows: 36, session: 'cu-pend21', sessionId: sid }, { ...P, ascii: true })
    const dBody = dash.lines.join('\n')
    const hBody = health.lines.join('\n')
    const healthAt = dash.lines.findIndex(l => /^HEALTH\b/.test(l))
    assert.ok(healthAt >= 0, `${cols}: no HEALTH`)
    assert.match(dash.lines[healthAt + 1] ?? '', /^session /, `${cols}: session line not under HEALTH\n${dBody}`)
    assert.match(dBody, /session /, `${cols}: dashboard missing session`)
    assert.match(hBody, /session /, `${cols}: health tab missing session`)
    assert.doesNotMatch(dBody, /session unknown/)
    for (const l of [...dash.lines, ...health.lines]) assert.ok(cells(l) <= cols, `${cols}: overflow ${l}`)
    if (cols >= 72) {
      assert.ok(dash.lines.some(l => /^session /.test(l) && !/\bGIT\b/.test(l)), `${cols}: session line stayed full width`)
    }
    if (cols === 40) assert.match(dash.lines[healthAt + 1]!, /\.\.\.$/)
    assert.match(dash.lines[healthAt + 2]!, /code    cu-pend21/)   // at every width, also where the id is cut
    assert.match(hBody, /code    cu-pend21/)
  }
  // A small window: the code line never costs another row, on the whole screen: ticket, profile and Credit rows too.
  const profiles = Array.from({ length: 12 }, (_, i) => `profile-${i}  5h 1%  7d 2%`).join('\n')
  const twins = Array.from({ length: 4 }, (_, i) => `profile-${i}\n  Opus   0%\n  Fable  0%`).join('\n')   // rows with the same text
  for (const [name, extra] of [['dashboard', {}], ['health', {}], ['health', { profiles }], ['health', { profiles: twins }]] as const) {
    let both = 0, alone = 0, spare = 0
    for (const cols of [40, 60, 80, 120]) for (let rows = 12; rows <= (name === 'health' ? 36 : 48); rows++) {
      const draw = (session: string | null) => screen({ ...withRuns, ...extra, tab: name, cols, rows, session, sessionId: sid }, { ...P, ascii: true })
        .lines.map(x => x.trimEnd()).filter(Boolean)
      const one = draw(null), two = draw('cu-pend21')
      const rest = two.filter(l => !/^ *code {4}/.test(l))
      if (two.length > rest.length) both++; else alone++
      // the one exception: a ticket list that ends in '...' in both gives up the entry above it
      const dots = one.findIndex(l => /^ *(\.\.\.|…)$/.test(l))
      const given = two.length > rest.length && dots > 0 && rest.length === one.length - 1
      if (given) spare++
      assert.deepEqual(rest, given ? one.filter((_, i) => i !== dots - 1) : one, `${name} ${cols}x${rows}`)
    }
    assert.equal(spare > 0, name === 'dashboard')
    assert.ok(both > 10 && alone > 5, `${name}: the code line shows in ${both} windows and leaves in ${alone}`)
  }
  const unk = screen({ ...withRuns, tab: 'dashboard', cols: 80, rows: 36, session: null, sessionId: null }, P)
  assert.match(unk.lines.join('\n'), /session unknown/)
  // a profile with the name 'code' looks like the code line and must not push it out
  const named = screen({ ...withRuns, tab: 'health', cols: 80, rows: 60, profiles: 'code     1%  2%', session: 'cu-pend21', sessionId: sid }, P)
  assert.match(named.lines.join('\n'), /code    cu-pend21[^]*code     1%/)
  const tagOnly = screen({ ...withRuns, tab: 'health', cols: 80, rows: 36, session: 'cu-pend21', sessionId: null }, P)
  assert.match(tagOnly.lines.join('\n'), /session cu-pend21/)
  assert.doesNotMatch(tagOnly.lines.join('\n'), /code {4}/)   // one known value is one line
})

test('F206: Dashboard quick row copies each word and its badges fit 40 columns', () => {
  const quick = [['n', 'next'], ['c', 'continue'], ['u', 'resume'], ['s', 'status']] as const
  const d: State = { ...withRuns, tab: 'dashboard', cols: 40, rows: 18 }
  for (const [k, word] of quick) {
    const step = reduce(d, { name: k })
    assert.deepEqual(step.effects.map(e => e.kind === 'copy' ? e.text : e.kind), [word], `${k} copies ${word}`)
  }
  const g = reduce(d, { name: 'g' })                    // F329: no go
  assert.deepEqual([g.effects, g.state.tab], [[], 'dashboard'])
  const sc = screen(d, P)
  assert.match(sc.lines.join('\n').replace(/\s+/g, ' '), /\[s status\][^[]*\[a ask\]/)
  assert.doesNotMatch(sc.lines.join('\n'), /\[g |MCQ/)
  for (const [k, word] of quick) {
    const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === k)
    assert.ok(hit, `${k} badge is clickable at 40 columns`)
    assert.equal(sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width), `[${k} ${word}]`)
  }
  sc.lines.forEach(l => assert.ok(cells(l) <= 40, `overflow: "${l}"`))
})

test('F313: a on the Dashboard copies the ask prompt - overview, insights and recent list alike', () => {
  const d: State = { ...withRuns, tab: 'dashboard', cols: 40, rows: 18 }
  for (const s of [d, { ...d, dashInsights: true }, { ...d, recent: { days: 7, sel: 0 } }] as State[]) {
    const [e, ...rest] = reduce(s, { name: 'a' }).effects as any[]
    assert.deepEqual([e.kind, e.text, rest.length], ['copy', decideQuestionsPrompt(), 0])
    assert.equal((e.then({ code: 0, out: '', err: '', argv: [] })(s) as State).toast, '✓ Copied: ask')
  }
  for (const [cols, badge] of [[40, '[a ask]'], [60, '[a ask]']] as const) {
    const sc = screen({ ...d, cols }, P)
    const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 'a')
    assert.ok(hit, `a badge is clickable at ${cols} columns`)
    assert.equal(sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width), badge)
    sc.lines.forEach(l => assert.ok(cells(l) <= cols, `overflow: "${l}"`))
  }
})

test('F206: push joins the quick row only when a release is ready, and p copies it', () => {
  const d: State = { ...withRuns, tab: 'dashboard', cols: 40, rows: 18 }
  assert.deepEqual(reduce(d, { name: 'p' }).effects.filter(e => e.kind === 'copy'), [], 'no push word before a release')
  assert.ok(!screen(d, P).lines.join('\n').includes('[p push]'))
  // the read: HEAD's subject, printed only while HEAD is ahead of its upstream
  const read = reduce({ ...withRuns, tab: 'tickets' }, { name: '1' }).effects.find(e => e.kind === 'git')!
  assert.deepEqual((read as { args: string[] }).args, RELEASE_ARGS)
  const then = (read as { then: (r: { code: number; out: string; err: string; argv: string[] }) => (s: State) => State }).then
  const ready = then({ code: 0, out: 'release: skillator 4.41.0\n', err: '', argv: [] })(d) as State
  assert.equal(ready.release, true)
  assert.equal((then({ code: 0, out: '', err: '', argv: [] })(d) as State).release, false, 'nothing ahead: not ready')
  assert.equal((then({ code: 0, out: 'F206: work\n', err: '', argv: [] })(d) as State).release, false, 'not a release commit')
  assert.equal((then({ code: 128, out: '', err: 'no upstream', argv: [] })(d) as State).release, false, 'no upstream: not ready')
  assert.deepEqual(reduce(ready, { name: 'p' }).effects.map(e => e.kind === 'copy' ? e.text : e.kind), ['push'])
  const sc = screen(ready, P)
  const hit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 'p')
  assert.ok(hit, 'p badge is clickable at 40 columns')
  assert.equal(sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width), '[p push]')
  sc.lines.forEach(l => assert.ok(cells(l) <= 40, `overflow: "${l}"`))
})

test('A165: Tui-tron exhaustive multi-width viewport validation across 40, 60, 80, 100, 120 columns', () => {
  for (const cols of VIEWPORT_WIDTHS) {
    for (const rows of [18, 24, 35]) {
      for (const tab of TABS) {
        const tabState: State = { ...withRuns, tab, cols, rows }
        const sc = screen(tabState, P)

        // 1. Frame height matches rows exactly
        assert.equal(sc.lines.length, rows, `Tab ${tab} at ${cols}x${rows} lines count mismatch`)

        // 2. No line exceeds column width
        sc.lines.forEach((l, idx) => {
          const width = cells(l)
          assert.ok(
            width <= cols,
            `Tab ${tab} at ${cols}x${rows} line ${idx + 1} overflowed (${width} > ${cols}): "${l}"`
          )
          // 3. No broken box drawing or mojibake characters
          assert.doesNotMatch(l, /[\uFFFD]|Γö|ΓöÇ/, `Mojibake or broken box character in tab ${tab} line ${idx + 1}`)
        })

        // 4. Hitbox coordinate validation
        for (const hit of sc.hits) {
          assert.ok(hit.x >= 1, `Hit x < 1 for ${JSON.stringify(hit.action)} at ${cols}x${rows}`)
          assert.ok(hit.y >= 1, `Hit y < 1 for ${JSON.stringify(hit.action)} at ${cols}x${rows}`)
          assert.ok(hit.y <= rows, `Hit y > rows (${hit.y} > ${rows}) for ${JSON.stringify(hit.action)} at ${cols}x${rows}`)
          assert.ok(hit.width >= 1, `Hit width < 1 for ${JSON.stringify(hit.action)} at ${cols}x${rows}`)
          assert.ok(
            hit.x + hit.width - 1 <= cols,
            `Hit x+width exceeds cols (${hit.x}+${hit.width}-1 > ${cols}) for ${JSON.stringify(hit.action)} at ${cols}x${rows}`
          )
        }
      }
    }
  }
})

test('A165: Modals layout and hitbox validation across 40, 60, 80, 100, 120 columns', () => {
  for (const cols of VIEWPORT_WIDTHS) {
    for (const rows of [24, 35]) {
      // 1. Start Run modal (F113)
      const srState = openStartRun({ ...withRuns, tab: 'runs', cols, rows }).state
      assert.ok(srState.startRun)
      const srScreen = screen(srState, P)
      assert.equal(srScreen.lines.length, rows)
      srScreen.lines.forEach((l, idx) => {
        assert.ok(cells(l) <= cols, `StartRun at ${cols}x${rows} line ${idx + 1} overflowed: "${l}"`)
      })
      for (const hit of srScreen.hits) {
        assert.ok(hit.x >= 1 && hit.x + hit.width - 1 <= cols, `StartRun hitbox out of bounds at ${cols} cols`)
      }

      // 2. Help modal (F127)
      const helpState = openHelp({ ...s, cols, rows }).state
      assert.ok(helpState.help)
      const helpScreen = screen(helpState, P)
      assert.equal(helpScreen.lines.length, rows)
      helpScreen.lines.forEach((l, idx) => {
        assert.ok(cells(l) <= cols, `Help at ${cols}x${rows} line ${idx + 1} overflowed: "${l}"`)
      })
      for (const hit of helpScreen.hits) {
        assert.ok(hit.x >= 1 && hit.x + hit.width - 1 <= cols, `Help hitbox out of bounds at ${cols} cols`)
      }

      // 3. Assign modal
      const assignState = reduce({ ...s, cols, rows }, { name: 'a' }).state
      if (assignState.dialog) {
        const assignScreen = screen(assignState, P)
        assert.equal(assignScreen.lines.length, rows)
        assignScreen.lines.forEach((l, idx) => {
          assert.ok(cells(l) <= cols, `Assign at ${cols}x${rows} line ${idx + 1} overflowed: "${l}"`)
        })
        for (const hit of assignScreen.hits) {
          assert.ok(hit.x >= 1 && hit.x + hit.width - 1 <= cols, `Assign hitbox out of bounds at ${cols} cols`)
        }
      }
    }
  }
})

test('A165: Bracketed button badges and focus highlight verification', () => {
  for (const cols of [60, 80, 100, 120]) {
    // F275: the cursor on a run, so its keys apply (a header has no run to engage)
    const rState = { ...withRuns, tab: 'runs' as const, cols, rows: 24, runsSelected: 'RUN-0012' }
    const sc = screen(rState, P)

    // F275: the other tabs' lowercase "k label" badges
    const fullText = sc.lines.join('\n')
    assert.match(fullText, /\[s start run\]/)
    assert.match(fullText, /\[e engage\]/)
    assert.match(fullText, /\[r rerun\]/)
    assert.match(fullText, /\[m mode:/)
    assert.doesNotMatch(fullText, /\[(s Start|Engage|Rerun|Push Pending|Mode:[^\]]*)\]/)

    // Verify badges match hit targets exactly
    const startHit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 's')
    assert.ok(startHit, `Start run hitbox found at ${cols} cols`)
    const line = sc.lines[startHit.y - 1]!
    const slice = line.slice(startHit.x - 1, startHit.x - 1 + startHit.width)
    assert.equal(slice, '[s start run]', `Hitbox text matches badge exactly at ${cols} cols`)

    const engageHit = sc.hits.find(h => h.action.kind === 'key' && (h.action as any).key.name === 'e')
    assert.ok(engageHit, `Engage hitbox found at ${cols} cols`)
    const engageLine = sc.lines[engageHit.y - 1]!
    const engageSlice = engageLine.slice(engageHit.x - 1, engageHit.x - 1 + engageHit.width)
    assert.equal(engageSlice, '[e engage]', `Hitbox text matches badge exactly at ${cols} cols`)
  }
})

test('Health tab bracketed action badges, cell budgets, hitboxes, and ASCII fallback across 40, 60, 80, 100, 120 columns', () => {
  for (const cols of VIEWPORT_WIDTHS) {
    for (const rows of [18, 24, 35]) {
      const hState: State = {
        ...withRuns,
        tab: 'health' as const,
        cols,
        rows,
        toast: '↻ Usage & health refreshed: 5h 41% · 7d 55%',
      }
      const sc = screen(hState, P)

      // 1. Frame height matches rows exactly
      assert.equal(sc.lines.length, rows)

      // 2. No line overflows cols and zero mojibake
      sc.lines.forEach((l, idx) => {
        const width = cells(l)
        assert.ok(width <= cols, `Health at ${cols}x${rows} line ${idx + 1} overflowed (${width} > ${cols}): "${l}"`)
        assert.doesNotMatch(l, /[\uFFFD]|Γö|ΓöÇ/, `Mojibake or broken box character in health line ${idx + 1}`)
      })

      // 3. F172: the health actions live only in the footer keys - no in-body Actions row
      assert.ok(!sc.lines.some(l => l.trim() === 'Actions'), `no in-body Actions header at ${cols}x${rows}`)

      // 4. Verify action hitboxes exist in the footer only and match exact badge text
      for (const [keyName, expectedText, expectedWidth] of [
        ['r', '[r refresh]', 11],
        ['R', '[R resume]', 10],
        ['c', '[c resume CLI]', 14],
        ['F', '[F force resume]', 16],
      ] as const) {
        const matchingHits = sc.hits.filter(h => h.action.kind === 'key' && (h.action as any).key.name === keyName)
        assert.equal(matchingHits.length, 1, `Expected exactly one hitbox for ${keyName} at ${cols}x${rows}`)
        for (const hit of matchingHits) {
          assert.equal(hit.width, expectedWidth)
          assert.ok(hit.x >= 1 && hit.x + hit.width - 1 <= cols)
          const slice = sc.lines[hit.y - 1]!.slice(hit.x - 1, hit.x - 1 + hit.width)
          assert.equal(slice, expectedText, `Hitbox slice mismatch for ${keyName} at ${cols}x${rows}`)
        }
      }

      // 5. Verify ASCII fallback (ascii: true) emits no codepoint > 127
      const asciiSc = screen(hState, { color: false, ascii: true, plain: true })
      asciiSc.lines.forEach((l, idx) => {
        assert.ok(cells(l) <= cols, `ASCII Health at ${cols}x${rows} line ${idx + 1} overflowed`)
        const bad = [...l].filter(ch => (ch.codePointAt(0) ?? 0) > 127)
        assert.deepEqual(bad, [], `ASCII fallback leaked non-ASCII at ${cols}x${rows} line ${idx + 1}: ${JSON.stringify(bad)}`)
      })
    }
  }
})


// F245: every Connect frame, every width, plain and ASCII - no line past the window, no codepoint
// above 127 in ASCII mode. A new overflow fails here; there is no quarantine list.
const CONNECT_WIDTHS = [40, 60, 80, 100, 120]
const LONG = 'A very long team name that goes on and on past every sensible width'
const T = (n: number) => ({ id: `0f9a1c2e-1111-4000-8000-0000000000${String(n).padStart(2, '0')}`, name: n === 0 ? LONG : 'Team ' + n })
const FOUR_NOTES = [fallback('members', 'consent', 'TeamMember.Read.All is not approved for your account - a tenant admin approves it once (Connect: Grant as admin)'),
  fallback('pull', '', 'ChannelMessage.Read.All is not approved for your account - a tenant admin approves it once (Connect: Grant as admin)'),
  'Instant inbound: 1 First-time setup hosts the tunnel · 2 Teams: Manage team > Apps > Create an outgoing webhook, paste the URL (y copies it) · 3 paste the security token in Token, Save · 4 c connects',
  'Replies: in the channel ... > Workflows > "Post to a channel when a webhook request is received" · paste its URL in Workflow URL, Save']
const FIFTY = Array.from({ length: 50 }, (_, i) => ({ name: 'Person ' + i, email: `p${i}@example.com` }))
const CONNECT_STATES: [string, Partial<Connect>][] = [
  ['probe', {}],
  ['code', { url: 'https://microsoft.com/devicelogin', code: 'ABCD-EFGH', copied: true, opened: true, busy: null }],
  ['team', { step: 'team', busy: null, teams: Array.from({ length: 30 }, (_, i) => T(i)), index: 29 }],
  ['team-top', { step: 'team', busy: null, teams: Array.from({ length: 30 }, (_, i) => T(i)), index: 0 }],
  ['channel', { step: 'channel', busy: null, channels: [{ id: '19:a@thread.tacv2', name: LONG, kind: 'private' }] }],
  ['modes-poll', { step: 'modes', busy: null, inbound: 'poll', outbound: 'workflow' }],
  ['working', { step: 'working', busy: 'Linking team members…' }],
  ['done', { step: 'done', busy: null, team: T(0), channel: { id: '19:a@thread.tacv2', name: LONG }, linked: ['@asha', '@vidul', '@a.very.long.handle'], pulled: 12, askAdmin: true,
    notes: ['Team members not read (TeamMember.Read.All is not approved for your account - a tenant admin approves it once). Link senders by hand: node team.mjs link <id> <email>.'],
    others: [{ name: LONG, email: 'someone.with.a.long.address@a-long-domain.example.com' }] }],
  // the Done page at its tallest: both consent notes, the webhook and the Workflows steps, Grant as admin - the cursor on each
  ...[0, 1].map((index): [string, Partial<Connect>] => [`done-4-notes-${index}`, { step: 'done', busy: null, team: T(1), channel: { id: '19:a@thread.tacv2', name: 'General' }, askAdmin: true, notes: FOUR_NOTES, index }]),
  ['done-2-notes', { step: 'done', busy: null, team: T(1), channel: { id: '19:a@thread.tacv2', name: 'General' }, askAdmin: true, notes: FOUR_NOTES.slice(0, 2) }],
  // team.mjs sends up to 50 unlinked members: the cursor on the first, a middle and the last add row, then on Done
  ...[0, 25, 49, 50].map((index): [string, Partial<Connect>] => [`done-50-others-${index}`, { step: 'done', busy: null, team: T(1), channel: { id: '19:a@thread.tacv2', name: 'General' }, pulled: 3, notes: ['note one'], others: FIFTY, index }]),
  ['done-50-others-4-notes', { step: 'done', busy: null, team: T(1), channel: { id: '19:a@thread.tacv2', name: 'General' }, askAdmin: true, notes: FOUR_NOTES, others: FIFTY, index: 30 }],
  ['failed', { step: 'failed', busy: null, error: 'device sign-in: your organisation does not allow this sign-in app - register your own public client app and put its id in Client id (setup.md section 7)', askLink: true }],
]
// The frame clips to its rows, so a row count proves nothing: what is drawn must hold the cursor
// row - the focusable row it stands on, found by its label - and, on the Done page, [ Done ] itself.
for (const cols of CONNECT_WIDTHS) for (const rows of [24, 30]) test(`F245: the Connect page fits ${cols}x${rows} in every state, plain and ASCII - the cursor row and [ Done ] drawn`, () => {
  const open = reduce({ ...s, tab: 'priorities', cols, rows }, { name: 's' }).state
  const inner = Math.max(4, Math.min(cols - 2, 67)) - 2
  for (const [name, patch] of CONNECT_STATES) {
    const c: Connect = { ...freshConnect(), ...patch }
    const st: State = { ...open, setupField: 'connect', setup: { ...open.setup!, page: 'connect', connect: c } }
    const keys = connectFields(c)
    const at = keys[Math.min(c.index, Math.max(0, keys.length - 1))]
    const r = at ? connectRows(c).find(x => x.key === at)! : null
    const label = r ? (r.kind === 'pick' || at === 'connect:inbound' || at === 'connect:outbound' ? r.text : `[ ${r.text} ]`) : null
    for (const ascii of [false, true]) {
      const lines = frame(st, { ...P, ascii })
      const f = lines.join('\n')
      const where = `${name} at ${cols}x${rows}${ascii ? ' ascii' : ''}`
      assert.equal(lines.length, rows, where)
      for (const line of lines) assert.ok(cells(line) <= cols, `${where}: ${cells(line)} cells: ${line}`)
      if (ascii) assert.doesNotMatch(f, /[^\x00-\x7f]/, `${where}: ASCII mode leaked a glyph`)
      assert.match(f, name === 'failed' ? /Not connected/ : /Step \d of 5/, `${where}: the step line is visible`)
      if (label) {
        const want = (ascii ? '|> ' : '│› ') + label.slice(0, inner - 4)
        assert.ok(lines.some(l => l.includes(want)), `${where}: the cursor row (${at}) is not drawn\n${f}`)
      }
      if (c.step === 'done') assert.match(f, /\[ Done \]/, `${where}: [ Done ] is not drawn\n${f}`)
      if (name.startsWith('done-50')) assert.match(f, ascii ? /[v^] \d+ more/ : /[↑↓] \d+ more/, `${where}: no more marker\n${f}`)
    }
  }
})

// F245: notes cannot take the cursor, so the Connect page scrolls: PgDn / PgUp move its body, every
// line of it is drawn in some frame they reach, [ Done ] stays drawn, and a cursor move brings the
// cursor back. The admin's sign-in step keeps its "admin is not you" line in every frame.
const ADMIN_CODE: Partial<Connect> = { step: 'signin', busy: null, admin: true, url: 'https://microsoft.com/devicelogin', code: 'ABCD-EFGH', copied: true, opened: true }
const DONE4: Partial<Connect> = { step: 'done', busy: null, team: { id: 'x', name: 'Engineering' }, channel: { id: 'c', name: 'General' }, askAdmin: true, notes: FOUR_NOTES }
const flatBox = (lines: string[]) => lines.map(l => l.replace(/^\s*[│|]/, '').replace(/[│|]\s*$/, '')).join(' ').replace(/\s+/g, ' ')
for (const [cols, rows] of [[40, 24], [80, 24], [60, 24], [40, 30]] as const) for (const [name, patch] of [['done-4-notes', DONE4], ['admin-code', ADMIN_CODE]] as const) {
  test(`F245: the ${name} Connect page at ${cols}x${rows} - PgDn / PgUp reach every line; [ Done ] and the admin line stay`, () => {
    const open = reduce({ ...s, tab: 'priorities', cols, rows }, { name: 's' }).state
    const c: Connect = { ...freshConnect(), ...patch }
    let st: State = { ...open, setupField: 'connect', setup: { ...open.setup!, page: 'connect', connect: c } }
    const words = new Set(connectRows(c).flatMap(r => r.text.split(/\s+/)).filter(w => w.length > 3))
    const seen = new Set<string>()
    const look = (x: State, ascii = false) => {
      const lines = frame(x, { ...P, ascii })
      const f = flatBox(lines)
      assert.equal(lines.length, rows)
      for (const w of words) if (f.includes(w)) seen.add(w)
      if (c.step === 'done') assert.match(lines.join('\n'), /\[ Done \]/, `${name} ${cols}x${rows}: [ Done ] not drawn`)
      if (c.admin) assert.ok(f.includes('If the admin is not you: graph signout, then Connect again.'), `${name} ${cols}x${rows}: the admin line is not drawn\n${lines.join('\n')}`)
      return lines
    }
    look(st); look(st, true)
    for (let i = 0; i < 30; i++) { st = reduce(st, { name: 'pagedown' }).state; look(st); look(st, true) }
    for (let i = 0; i < 30; i++) { st = reduce(st, { name: 'pageup' }).state; look(st) }
    assert.deepEqual([...words].filter(w => !seen.has(w)), [], `${name} ${cols}x${rows}: words never drawn`)
    if (c.step === 'done') {
      assert.ok(seen.has('linked') && seen.has('nobody'), 'the summary is reachable')
      const all: string[] = []
      let x = st
      for (let i = 0; i < 30; i++) { all.push(flatBox(frame(x, P))); x = reduce(x, { name: 'pagedown' }).state }
      assert.ok(all.some(f => f.includes('Link senders by hand')), 'the consent note is reachable')
    }
    // scrolled to the end, then a cursor move: the cursor row is drawn again
    let end = st
    for (let i = 0; i < 30; i++) end = reduce(end, { name: 'pagedown' }).state
    const moved = reduce(reduce(end, { name: 'up' }).state, { name: 'down' }).state
    const keys = connectFields(c)
    if (keys.length) assert.ok(frame(moved, P).some(l => l.includes('│› ')), `${name} ${cols}x${rows}: the cursor is not drawn after a move`)
  })
}

// F245 Q-3: the Messages tab with mentions, the filter and a long list - every width, plain and ASCII.
const MENTION_INBOX = Array.from({ length: 40 }, (_, i) => JSON.stringify({ ts: `2026-10-23T09:${String(i).padStart(2, '0')}:00.000Z`, from: i % 3 ? '@asha' : '@a.very.long.handle', email: 'a@x.com',
  ...(i % 4 === 0 ? { mention: true } : {}), text: 'a message that is long enough to need cutting at every narrow width, number ' + i, id: 'v' + i })).join('\n') + '\n'
for (const cols of [40, 60, 80, 100, 120]) test(`F245: Messages with mentions fits ${cols} columns - all, filtered, scrolled, opened`, () => {
  const base = { ...onInbox({ ...s, cols, rows: 24 }, MENTION_INBOX, 'v30'), tab: 'messages' as const }
  const filtered = reduce(base, { name: 'f' }).state
  let scrolled = base
  for (let i = 0; i < 25; i++) scrolled = reduce(scrolled, { name: 'down' }).state
  const opened = reduce(filtered, { name: 'return' }).state
  for (const [name, st] of [['all', base], ['filtered', filtered], ['scrolled', scrolled], ['opened', opened]] as const) for (const ascii of [false, true]) {
    const lines = frame(st, { ...P, ascii })
    assert.equal(lines.length, 24, `${name} at ${cols}: ${lines.length} rows`)
    for (const line of lines) assert.ok(cells(line) <= cols, `${name} at ${cols}${ascii ? ' ascii' : ''}: ${cells(line)} cells: ${line}`)
    if (ascii) assert.doesNotMatch(lines.join('\n'), /[^\x00-\x7f]/, `${name} at ${cols}: ASCII mode leaked a glyph`)
    assert.match(lines.join('\n'), /@ /, `${name} at ${cols}: the mention mark is drawn`)
  }
  assert.match(frame(scrolled, P).join('\n'), /› .*09:14Z/, `the selected row is on screen at ${cols}`)   // by its time: the text is cut below 120 columns
})
