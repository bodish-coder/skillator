import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dashboardPanels, pluginVersions } from '../../hooks/lib/dashboard'
import { HEADING } from '../../hooks/lib/board'
import { frame } from '../draw'
import { initial } from '../state'

// F220: the Health panel title carries the skillator and ops-board versions
const NOW = 0   // F234: ticketInsights dates its Last 7d column from a clock
const manifest = (dir: string, version: string) => {
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true })
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'x', version }))
}
const versionsAt = (root: string) => pluginVersions(root, async p => readFileSync(p, 'utf8'), async d => readdirSync(d))
const withTemp = async (fn: (dir: string) => Promise<void>) => {
  const dir = mkdtempSync(join(tmpdir(), 'f220-'))
  try { await fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('F220: plugin cache layout - the highest skillator version beside ops-board', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  for (const v of ['4.36.0', '4.37.0', '4.4.0']) manifest(join(dir, 'skillator', 'skillator', v), v)
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator 4.37.0 · ops-board 0.25.0')
}))

test('F220: repo checkout layout - plugin/.claude-plugin beside plugin/mods/ops-board', () => withTemp(async dir => {
  manifest(join(dir, 'plugin'), '4.37.0')
  manifest(join(dir, 'plugin', 'mods', 'ops-board'), '0.25.0')
  assert.equal(await versionsAt(join(dir, 'plugin', 'mods', 'ops-board')), 'skillator 4.37.0 · ops-board 0.25.0')
}))

test('F220 review: an empty highest skillator dir falls back to the next one with a manifest', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  manifest(join(dir, 'skillator', 'skillator', '4.36.0'), '4.36.0')
  mkdirSync(join(dir, 'skillator', 'skillator', '4.37.0'), { recursive: true })
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator 4.36.0 · ops-board 0.25.0')
}))

test('F220: no skillator install reads ?', () => withTemp(async dir => {
  manifest(join(dir, 'skillator', 'ops-board', '0.25.0'), '0.25.0')
  assert.equal(await versionsAt(join(dir, 'skillator', 'ops-board', '0.25.0')), 'skillator ? · ops-board 0.25.0')
}))

// F226: the title alone, then two columns - RAM | Disk, 5h | 7d - the right column lined up.
// Owner 2026-12-03: the plugin versions moved off the Dashboard to the Health tab
test('F310: Dashboard Health lines start with session unknown when no id is known', () => {
  const health = { usage: null, machine: null, relay: null, now: 0 }
  const lines = dashboardPanels({ health, runs: null, unread: 0 })[0]!.lines!.map(l => l.text)
  assert.equal(lines[0], 'session unknown')
  assert.deepEqual(lines.slice(1), ['Machine facts unavailable', '5h unavailable     7d unavailable'])
})

test('F310: Dashboard Health shows full id and tag when both fit', () => {
  const health = { usage: null, machine: null, relay: null, now: 0,
    sessionId: '982c2a-ab12-cd34-EF56-session-full', session: 'cu-pend21', cols: 80 }
  const lines = dashboardPanels({ health, runs: null, unread: 0, room: 80 })[0]!.lines!.map(l => l.text)
  assert.deepEqual(lines.slice(0, 2), ['session 982c2a-ab12-cd34-EF56-session-full', 'code    cu-pend21'])
})

test('F220/F226: the Dashboard Health panel - machine and usage as lined-up pairs; the versions on the Health tab', () => {
  const versions = 'skillator 4.37.0 · ops-board 0.25.0'
  const health = { usage: null, machine: null, relay: null, now: 0 }
  const panels = dashboardPanels({ health, runs: null, unread: 0 })
  assert.equal(panels[0]!.title, 'Health')
  assert.equal(panels[0]!.note, undefined)
  assert.deepEqual(panels[0]!.lines!.map(l => l.text), ['session unknown', 'Machine facts unavailable', '5h unavailable     7d unavailable'])
  const dash = frame({ ...initial(100, 30, 0), tab: 'dashboard', versions }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(dash, /^HEALTH\b/m)   // F232: panel titles drawn uppercase
  assert.doesNotMatch(dash, /skillator 4\.37\.0/, 'no versions on the Dashboard')
  const tab = frame({ ...initial(100, 30, 0), tab: 'health', versions }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(tab, /^ {2}Plugins +skillator 4\.37\.0 · ops-board 0\.25\.0$/m)
  const none = frame({ ...initial(100, 30, 0), tab: 'health', versions: null }, { color: false, ascii: false, plain: true }).join('\n')
  assert.doesNotMatch(none, /Plugins/)
})

test('F226: RAM | Disk pair, 5h | 7d pair; a hold word first and amber', () => {
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 1.4 * 2 ** 30, locks: [], hold: null }
  const usage = { five: { pct: 3, resetsAt: null, source: 'host' as const, at: 0 }, seven: { pct: 1, resetsAt: null, source: 'host' as const, at: 0 },
    spendLimitPct: null, costUsd: null, decision: null }
  const lines = dashboardPanels({ health: { usage, machine, relay: null, now: 0 }, runs: null, unread: 0 })[0]!.lines!
  assert.deepEqual(lines.map(l => l.text), [
    'session unknown',
    'RAM 1.4 GB free     Disk 97 GB free',
    '5h 3%               7d 1%'])
  const held = dashboardPanels({ health: { usage: { ...usage, decision: 'HOLD 91' }, machine, relay: null, now: 0 }, runs: null, unread: 0 })[0]!.lines!
  assert.deepEqual([held[1]!.text, held[1]!.warning], ['Relay hold', true])
})

// F226 review: a cramped board keeps Health's status, never the versions; a narrow cell joins a pair; watchdog is amber
test('F226 review: cramped boards keep RAM | Disk, not the versions', () => {
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 1.4 * 2 ** 30, locks: [], hold: null }
  for (const [cols, rows] of [[70, 9], [70, 14], [100, 12]] as const) {
    const text = frame({ ...initial(cols, rows, 0), tab: 'dashboard', machine, versions: 'skillator 4.39.0 · ops-board 0.26.0' },
      { color: false, ascii: false, plain: true }).join('\n')
    assert.match(text, cols === 100 ? /mem 1\.4 GB .*C: 97 GB free/ : /RAM 1\.4 GB free/, `${cols}x${rows}`)
  }
})

test('F226 review: a pair wider than its cell is joined by " · "; a watchdog word is amber', async () => {
  const { fitLine } = await import('../../hooks/lib/dashboard')
  const line = { text: '5h 45% cached (12m)'.padEnd(30) + '7d 45% cached (3h 12m)', pair: [[{ text: '5h 45% cached (12m)' }], [{ text: '7d 45% cached (3h 12m)' }]] as [{ text: string }[], { text: string }[]] }
  assert.equal(fitLine(line, 80), line.text)
  assert.equal(fitLine(line, 40), '5h 45% cached (12m) · 7d 45% cached (3h 12m)')
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 8 * 2 ** 30, locks: [], hold: null, watchdogOff: true }
  const first = dashboardPanels({ health: { usage: null, machine, relay: null, now: 0 }, runs: null, unread: 0 })[0]!.lines![1]!
  assert.deepEqual([first.text, first.warning], ['Watchdog off', true])
})

// F227: colour - figures by level, owners and apps a hue by name, sums bold; F232: every panel title in the one heading colour
test('F227: Health figures by level; F232: panel titles in the one heading colour', async () => {
  const { fitParts } = await import('../../hooks/lib/dashboard')
  const machine = { at: 0, drive: 'C:', diskFree: 97 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 1.4 * 2 ** 30, locks: [], hold: null }
  const w = (pct: number) => ({ pct, resetsAt: null, source: 'host' as const, at: 0 })
  const usage = { five: w(3), seven: w(75), spendLimitPct: null, costUsd: null, decision: null }
  const panels = dashboardPanels({ health: { usage, machine, relay: null, now: 0 }, runs: [], unread: 2 })
  assert.deepEqual(panels.map(p => p.color), [HEADING, HEADING, HEADING])
  assert.equal(panels[0]!.warning, true)   // 1.4 GB free memory is amber: Health warns under its heading
  const well = dashboardPanels({ health: { usage, machine: { ...machine, memFree: 8 * 2 ** 30 }, relay: null, now: 0 }, runs: [], unread: 0 })
  assert.equal(well[0]!.color, HEADING)
  assert.equal(well[0]!.warning, false)
  const color = (line: number, text: string) => fitParts(panels[0]!.lines![line]!, 80).find(p => p.text === text)?.color
  assert.equal(color(1, '1.4 GB'), 'warning')     // memory below 2 GB is amber
  assert.equal(color(1, '97 GB'), 'success')
  assert.equal(color(2, '3%'), 'success')
  assert.equal(color(2, '75%'), 'success')   // 7d: far from the 97% stop
  // F227 review: the Health tab's thresholds - 5h amber from 70 and red at the 80% hold; 7d amber from 87, red at 97
  const at = (five: number, seven: number) => {
    const p = dashboardPanels({ health: { usage: { ...usage, five: w(five), seven: w(seven) }, machine, relay: null, now: 0 }, runs: [], unread: 0 })
    const parts = fitParts(p[0]!.lines!.at(-1)!, 80)
    return [parts.find(x => x.text === five + '%')?.color, parts.find(x => x.text === seven + '%')?.color]
  }
  assert.deepEqual(at(75, 92), ['warning', 'warning'])
  assert.deepEqual(at(85, 97), ['error', 'error'])
  // a stale lock alone: an amber reason line; muted memory below 1 GB is amber, not red
  const locked = dashboardPanels({ health: { usage: null, machine: { ...machine, memFree: 8 * 2 ** 30, locks: ['x'] }, relay: null, now: 0 }, runs: [], unread: 0 })[0]!
  assert.equal(locked.color, HEADING)
  assert.equal(locked.warning, true)
  assert.ok(locked.lines!.some(l => l.warning && /lock/.test(l.text)))
  const muted = dashboardPanels({ health: { usage: null, machine: { ...machine, memFree: 0.5 * 2 ** 30, mute: '2026-12-02T10:00Z mem 0.5 GB free' }, relay: null, now: 0 }, runs: [], unread: 0 })[0]!
  assert.equal(fitParts(muted.lines!.find(l => /^RAM/.test(l.text))!, 80).find(x => /GB/.test(x.text))?.color, 'warning')
  assert.equal(fitParts(panels[2]!.lines![0]!, 80)[0]!.color, 'claude')   // 2 unread
  const none = dashboardPanels({ health: { usage: null, machine: null, relay: null, now: 0 }, runs: [], unread: 0 })
  assert.equal(fitParts(none[2]!.lines![0]!, 80)[0]!.dim, true)            // 0 unread is dim
})

test('F227: owners and apps keep one hue by name; Sum and Total lines are strong; F232: section titles in the one heading colour', async () => {
  const { hueOf, HUES, ticketInsights } = await import('../../hooks/lib/insights')
  assert.equal(hueOf('@ikran'), hueOf('@IKRAN'))
  assert.ok(HUES.includes(hueOf('ops-board')))
  const { parseBoard } = await import('../../hooks/lib/board')
  const board = parseBoard(['# Tickets', '- [ ] F1 — one [owner: @ikran] [app: ops-board] [priority: P1]',
    '- [~] F2 — two [owner: @asha] [app: skillator] [priority: P2]', ''].join('\n'), 'T', 1, 1)
  const m = ticketInsights(board, NOW)!
  const app = m.sections.find(s => s.id === 'app')!   // F235: no Owner section - the grid keeps the owner hue
  assert.equal(app.rows.find(r => r.label === 'ops-board')?.color, hueOf('ops-board'))
  assert.equal(app.rows.at(-1)!.strong, true)
  assert.deepEqual(m.sections.map(s => s.color), [HEADING, HEADING])
  assert.equal(m.grid.color, HEADING)
  assert.equal(m.grid.lines.find(l => l.owner.label === '@ikran')?.owner.color, hueOf('@ikran'))
  assert.ok(m.grid.sums.total.strong)
})

// F229: the Teams listener under Messages' unread count, in both surfaces
test('F229: the listener line - up green with the tunnel, down amber when the tunnel is hosted, not checked dim', async () => {
  const { listenerLine, fitParts } = await import('../../hooks/lib/dashboard')
  const arm = (listener: boolean, hosted: boolean) => ({ result: 'status', why: '', devtunnel: true, login: true, form: true, tunnel: true, hosted, listener,
    port: 3978, url: null, urlChanged: false, expires: null, note: null }) as never
  const up = fitParts(listenerLine(arm(true, true)), 80)
  assert.equal(up.map(p => p.text).join(''), '● listener up :3978 · tunnel hosted')
  assert.equal(up[0]!.color, 'success')
  const half = fitParts(listenerLine(arm(false, true)), 80)
  assert.equal(half[0]!.text, '○ listener down')
  assert.equal(half[0]!.color, 'warning')
  assert.equal(fitParts(listenerLine(arm(false, false)), 80)[0]!.dim, true)
  assert.equal(listenerLine(null).text, 'listener not checked')
  const text = frame({ ...initial(100, 30, 0), tab: 'dashboard', teamsArm: arm(true, false) }, { color: false, ascii: false, plain: true }).join('\n')
  assert.match(text, /● listener up :3978 · tunnel down/)
})

// owner 2026-12-03: Health alone on its row, Workflows | Messages side by side (as Status | Priority);
// Disk and Planned in one column
test('Dashboard layout: Health alone, then Workflows | Messages; Disk over Planned', () => {
  const machine = { at: 0, drive: 'C:', diskFree: 77 * 2 ** 30, diskTotal: 500 * 2 ** 30, memFree: 2.2 * 2 ** 30, locks: [], hold: null }
  // F233 review: a long cached usage figure and the listener with its tunnel warning, at the narrowest side-by-side width
  const w = (pct: number) => ({ pct, resetsAt: null, source: 'watch-cortana' as const, at: 0 })
  const usage = { five: w(45), seven: w(12), spendLimitPct: null, costUsd: null, decision: null }
  const teamsArm = { result: 'status' as const, why: '', devtunnel: true, login: true, form: true, tunnel: true, hosted: false, listener: true,
    port: 3978, url: null, urlChanged: false, expires: null, note: null }
  for (const cols of [72, 76, 100]) {
    for (const extra of [{}, { usage, teamsArm, now: 12 * 60_000 }]) {
      const lines = frame({ ...initial(cols, 30, 0), tab: 'dashboard', machine, runsRead: true, runs: [], ...extra }, { color: false, ascii: false, plain: true })
      const tag = `${cols}${'usage' in extra ? ' cached' : ''}`
      assert.ok(lines.some(l => /^HEALTH$/.test(l.trimEnd())), `${tag}: HEALTH alone`)
      assert.ok(lines.some(l => /^WORKFLOWS +MESSAGES$/.test(l.trimEnd())), `${tag}: Workflows | Messages on one row`)
      const disk = lines.find(l => l.includes('Disk'))!.indexOf('Disk'), planned = lines.find(l => l.includes('Planned'))!.indexOf('Planned')
      assert.equal(disk, planned, `${tag}: Disk over Planned`)
      if ('usage' in extra) assert.ok(lines.some(l => l.includes('listener up :3978 · tunnel down')), `${tag}: the tunnel warning whole`)
    }
  }
  const narrow = frame({ ...initial(60, 40, 0), tab: 'dashboard', machine, runsRead: true, runs: [] }, { color: false, ascii: false, plain: true })
  assert.ok(narrow.some(l => /^WORKFLOWS$/.test(l.trimEnd())) && narrow.some(l => /^MESSAGES$/.test(l.trimEnd())), 'below 72 columns they stack')
  // F233 review: a short board keeps one line a panel, never more rows than it has
  const short = frame({ ...initial(80, 9, 0), tab: 'dashboard', machine, runsRead: true, runs: [] }, { color: false, ascii: false, plain: true })
  assert.ok(short.length <= 9)
})

test('F227: the colour steps are at 70 and 80 for 5h, 87 and 97 for 7d; a stale or unknown figure is dim', async () => {
  const { fitParts } = await import('../../hooks/lib/dashboard')
  const w = (pct: number, at = NOW) => ({ pct, resetsAt: null, source: 'host' as const, at })
  const colors = (five: ReturnType<typeof w> | null, seven: ReturnType<typeof w> | null, now = NOW) => {
    const usage = { five, seven, spendLimitPct: null, costUsd: null, decision: null }
    const pair = dashboardPanels({ health: { usage, machine: null, relay: null, now }, runs: [], unread: 0 })[0]!.lines!.at(-1)!
    const parts = fitParts(pair, 80).filter(p => /^\d+%|unavailable/.test(p.text))
    return parts.map(p => p.color ?? (p.dim ? 'dim' : 'plain'))
  }
  const steps: [number, number, string, string][] = [[0, 0, 'success', 'success'], [69, 86, 'success', 'success'], [70, 87, 'warning', 'warning'],
    [79, 96, 'warning', 'warning'], [80, 97, 'error', 'error'], [100, 100, 'error', 'error']]
  for (const [five, seven, a, b] of steps) assert.deepEqual(colors(w(five), w(seven)), [a, b], `${five}% ${seven}%`)
  assert.deepEqual(colors(null, null), ['dim', 'dim'])
  assert.deepEqual(colors(w(95), w(99), 30 * 24 * 3600_000), ['dim', 'dim'])
})

test('F227: workflow counts in the run colours, a zero dim; the name hues are never a state colour', async () => {
  const { fitParts } = await import('../../hooks/lib/dashboard')
  const { HUES } = await import('../../hooks/lib/insights')
  const { HEX } = await import('../../hooks/lib/board')
  const { statusColor } = await import('../../hooks/lib/runlines')
  const run = (id: string, done: number, planned: boolean) => ({ id, title: 'x', done, total: 2, owner: null, stages: [], planned, decisions: [], mode: null, driver: null, flights: [], phases: null })
  const counts = (runs: ReturnType<typeof run>[]) => {
    const p = dashboardPanels({ health: { usage: null, machine: null, relay: null, now: NOW }, runs, unread: 0 })[1]!
    return p.lines!.slice(0, 2).flatMap(l => fitParts(l, 80)).filter(x => /^\d+$/.test(x.text)).map(x => [x.text, x.color ?? (x.dim ? 'dim' : 'plain')])
  }
  assert.deepEqual(counts([run('RUN-0001', 1, false), run('RUN-0002', 0, true), run('RUN-0003', 0, true), run('RUN-0004', 2, false)]),
    [['1', statusColor('running')], ['2', statusColor('pending')], ['1', statusColor('completed')]])
  assert.deepEqual(counts([]), [['0', 'dim'], ['0', 'dim'], ['0', 'dim']])
  assert.equal(new Set([statusColor('running'), statusColor('pending'), statusColor('completed')]).size, 3)
  const states = [...Object.values(HEX), 'success', 'warning', 'error', HEADING] as string[]
  for (const hue of HUES) assert.ok(!states.includes(hue as string), String(hue))
})

test('F227: the terminal board draws it - owner hues, Unowned and zero cells dim, the Total line bold', async () => {
  const { screen } = await import('../draw')
  const board = ['# Tickets', '- [ ] F1 — one [owner: @ikran] [app: ops-board] [priority: P1]', '- [~] F2 — two [app: skillator] [priority: P2]', ''].join('\n')
  const { parseBoard } = await import('../../hooks/lib/board')
  const { hueOf } = await import('../../hooks/lib/insights')
  const s = { ...initial(120, 60, NOW), tab: 'dashboard' as const, board: parseBoard(board, 'T', 1, 1) }
  const lines = screen(s, { color: true, ascii: false, plain: false }).lines
  const row = (re: RegExp) => { const l = lines.find(x => re.test(x.replace(/\x1b\[[\d;]*m/g, ''))); assert.ok(l, String(re)); return l }
  // each run of text with the codes in force
  const runs = (l: string) => { const out: { t: string; c: string[] }[] = []; let c: string[] = []; for (const p of l.split(/(\x1b\[[\d;]*m)/)) { const m = /^\x1b\[([\d;]*)m$/.exec(p); if (m) c = m[1] === '0' || m[1] === '' ? [] : [...c, m[1]!]; else if (p) out.push({ t: p, c }) } return out }
  const xterm = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).map(v => (v < 95 ? 0 : (v - 55) / 40)); return `38;5;${16 + 36 * r! + 6 * g! + b!}` }
  const owner = runs(row(/^@ikran /))
  assert.ok(owner.find(x => x.t.includes('@ikran'))!.c.some(c => c.includes(xterm(hueOf('@ikran') as string))), JSON.stringify(owner[0]))
  const none = runs(row(/^Unowned /))
  assert.deepEqual(none.find(x => x.t.includes('Unowned'))!.c, ['2'])
  assert.ok(none.filter(x => x.t.includes('·')).every(x => x.c.includes('2')) && none.some(x => x.t.includes('·')), JSON.stringify(none))
  const total = runs(lines.filter(x => /^Total .*│/.test(x.replace(/\x1b\[[\d;]*m/g, '')))[0]!)
  assert.ok(total.find(x => x.t.includes('Total'))!.c.includes('1'), JSON.stringify(total[0]))
})
