import { test, expect } from 'claude-code/testing'
import type { PeerLive } from '../../types'
import { parseOrch, orchView, orchTabLines, bannerText, chipText, orchPath, LISTEN_WINDOW_S } from './orch'

// F306b: hooks/lib/orch.ts is pure - no engine mount. These pin the five states the ticket names
// (no pool -> null; pinned lead; auto lead; stale lead showing the fallback banner; an idle
// participant drawn dim) and that parseOrch rejects control chars / overlong input.

const NOW = new Date('2026-12-18T12:00:00.000Z').getTime()
const iso = (agoS: number) => new Date(NOW - agoS * 1000).toISOString()
const peer = (code: string, agoS: number, host = 'claude'): PeerLive =>
  ({ code, sid: code, host, owner: '@sher', branch: 'main', ticket: null, files: 0, lastSeen: iso(agoS) })
const seen = (code: string, cli = 'claude', h7: number | null = 70, h5: number | null = 60) =>
  ({ cli, profile: 'C:/Users/me/.config/' + cli, h7, h5, at: iso(5) })

const file = (o: Record<string, unknown>) => JSON.stringify({ v: 1, ...o })

test('orchPath sits beside the peer channel under shift-cortana', () => {
  expect(orchPath('/r/.git/skillator')).toBe('/r/.git/skillator/shift-cortana/orchestrate.json')
  expect(orchPath('C:\\r\\.git\\skillator\\')).toBe('C:/r/.git/skillator/shift-cortana/orchestrate.json')
})

test('no pool -> null (off); a missing file -> null', () => {
  expect(orchView(parseOrch(null), [], NOW)).toBeNull()
  expect(orchView(parseOrch('{"v":1}'), [peer('cc-a', 1)], NOW)).toBeNull()        // armed off: no pool
  expect(orchTabLines(null, 60, NOW).map(l => l.key)).toEqual(['orch:nopool'])
})

test('pinned lead: the pin is live, no fallback -> chip pinned, that row is the lead', () => {
  const parsed = parseOrch(file({ pool: { tickets: ['F1'] }, lead: 'cc-b', lead_by: '@sher',
    seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b'), 'cc-c': seen('cc-c') } }))
  const v = orchView(parsed, [peer('cc-a', 2), peer('cc-b', 2), peer('cc-c', 2)], NOW)!
  expect(v.lead).toMatchObject({ code: 'cc-b', pinned: true, pin: 'cc-b', by: '@sher', fallback: null })
  expect(chipText(v.lead)).toBe('lead @cc-b pinned')
  expect(v.rows.find(r => r.code === 'cc-b')!.isLead).toBe(true)
  expect(v.rows.filter(r => r.isLead)).toHaveLength(1)
  // the head draws the pool and the pinned chip
  const head = orchTabLines(v, 120, NOW).find(l => l.key === 'orch:head')!
  expect(head.segs.map(s => s.text).join('')).toContain('tickets: F1')
  expect(head.segs.map(s => s.text).join('')).toContain('lead @cc-b pinned')
})

test('auto lead: no pin -> chip auto, the lowest live code is the lead', () => {
  const parsed = parseOrch(file({ pool: { run: 'RUN-0012' }, seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b') } }))
  const v = orchView(parsed, [peer('cc-b', 2), peer('cc-a', 2)], NOW)!
  expect(v.lead).toMatchObject({ code: 'cc-a', pinned: false, pin: null })
  expect(chipText(v.lead)).toBe('lead @cc-a auto')
  expect(v.rows.find(r => r.code === 'cc-a')!.isLead).toBe(true)
  expect(v.rows.find(r => r.code === 'cc-b')!.isLead).toBe(false)
})

test('stale lead shows the fallback banner: chip auto, the route-around names pin and to', () => {
  const parsed = parseOrch(file({ pool: { tickets: ['F1', 'F2'] }, lead: 'cc-b', lead_by: '@sher',
    fallback: { pin: 'cc-b', to: 'cc-c', reason: 'gone', at: iso(1) },
    seen: { 'cc-a': seen('cc-a'), 'cc-c': seen('cc-c') } }))
  // cc-b is gone (not in the live peers); cc-a and cc-c are live
  const v = orchView(parsed, [peer('cc-a', 2), peer('cc-c', 2)], NOW)!
  expect(v.lead).toMatchObject({ code: 'cc-c', pinned: false, pin: 'cc-b' })   // the pin is kept though it fell back
  expect(v.lead.fallback).toEqual({ pin: 'cc-b', to: 'cc-c', reason: 'gone' })
  expect(chipText(v.lead)).toBe('lead @cc-c auto')
  expect(v.rows.find(r => r.code === 'cc-c')!.isLead).toBe(true)
  expect(bannerText(v.lead.fallback!)).toBe('lead @cc-b \u2192 @cc-c (gone)')
  const banner = orchTabLines(v, 120, NOW).find(l => l.key === 'orch:fallback')!
  expect(banner.segs[0]!.text).toBe('lead @cc-b \u2192 @cc-c (gone)')
  expect(banner.segs[0]!.color).toBe('warning')
})

test('an idle participant (last seen beyond the listen window) is not listening and is drawn dim', () => {
  const parsed = parseOrch(file({ pool: { tickets: ['F1'] }, seen: { 'cc-a': seen('cc-a'), 'cc-b': seen('cc-b') } }))
  const v = orchView(parsed, [peer('cc-a', 3), peer('cc-b', LISTEN_WINDOW_S + 30)], NOW)!
  expect(v.rows.find(r => r.code === 'cc-a')!.listening).toBe(true)
  const idle = v.rows.find(r => r.code === 'cc-b')!
  expect(idle.listening).toBe(false)
  const line = orchTabLines(v, 120, NOW).find(l => l.key === 'orch:row:cc-b')!
  expect(line.segs[0]!.dim).toBe(true)
  expect(line.segs[0]!.text).toContain('idle - acts on next turn')
  // a listening row is not dim
  expect(orchTabLines(v, 120, NOW).find(l => l.key === 'orch:row:cc-a')!.segs[0]!.dim).toBe(false)
})

test('parseOrch rejects control chars, overlong and bad types; valid fields survive', () => {
  expect(parseOrch('not json')).toBeNull()
  expect(parseOrch('[]')).toBeNull()
  // a hostile reason and an overlong profile are stripped / rejected, the record kept safe
  const p = parseOrch(file({ pool: { tickets: ['F1'] }, lead: 'cc-b',
    fallback: { pin: 'cc-b', to: 'cc-c', reason: 'usage 92%\u001b[2J' },
    seen: { 'cc-b': { cli: 'bogus', profile: 'x'.repeat(5000), h7: 'NaN', h5: 61 } } }))!
  expect(p.lead).toBe('cc-b')
  expect(p.fallback!.reason).toBe('?')              // control char -> rejected to '?'
  expect(p.seen['cc-b']).toEqual({ cli: '?', profile: '?', h7: null, h5: 61, at: null })
  // a bad lead / bad pool is dropped
  expect(parseOrch(file({ pool: { tickets: ['f1'] }, lead: '@@bad' }))!.pool).toBeNull()
  // rows out of seen are joined from peers; a seen entry with no live peer never appears as a row
  const v = orchView(p, [peer('cc-b', 2)], NOW)!
  expect(v.rows.map(r => r.code)).toEqual(['cc-b'])
})
