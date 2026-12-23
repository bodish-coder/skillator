import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, SelectProps, TextProps } from 'claude-code'
import { runSkill } from './helptab'
import { healthLines } from './lib/healthlines'
import { tint } from './paint'
import type { HealthView } from './lib/healthlines'
export { healthLines, resetsText } from './lib/healthlines'
export type { HealthView } from './lib/healthlines'

// F49, design §8: the Health tab (mocks m-health, m-health-hold). Usage is this
// session's own reading (register.tsx polls it; nothing here polls), each figure with
// its age and marked stale past 15 minutes; the hold decision is relay-morpheus's own
// (`chain decide --level`, run by register.tsx on the same line shown here); credit is
// not available on this host, spend is said apart; machine words agree with colour.

const usageA = atom({ plugin: 'ops-board', key: 'usage' } as const, null)
const machineA = atom({ plugin: 'ops-board', key: 'machine' } as const, null)
const relayA = atom({ plugin: 'ops-board', key: 'relay' } as const, null)
const yodaA = atom({ plugin: 'ops-board', key: 'yoda' } as const, null)   // F219: as the band
const updateScopeA = atom({ plugin: 'ops-board', key: 'updateScope' } as const, 'profile')
// F176: the last `ops --status --refresh` table (p), and whether one is in flight
const profilesA = atom({ plugin: 'ops-board', key: 'profiles' } as const, null as { text: string | null; busy: boolean; at?: number } | null)
const sessionA = atom({ plugin: 'ops-board', key: 'session' } as const, null)
const sessionIdA = atom({ plugin: 'ops-board', key: 'sessionId' } as const, null)

// F225 review: the model rows are the Health tab's alone - the Dashboard's read leaves the cache unread
export async function readHealth($: EngineInterface, opts: { models?: boolean } = {}): Promise<HealthView> {
  return { usage: await read($, usageA), machine: await read($, machineA), relay: await read($, relayA), now: await $.clock.now(), profiles: (await read($, profilesA)) ?? { text: null, busy: false }, yoda: await read($, yodaA),
    sessionId: await read($, sessionIdA) as string | null, session: await read($, sessionA) as string | null, ...(opts.models ? { models: await readModels($) } : {}) }
}

// F225: the per-model 7-day windows (Fable, Opus, Sonnet...) watch-cortana's refresh writes to the
// hosting profile's quota-cache.json (`models: [{ name, 7d }]`). The profile is status.ts ownProfile's,
// env-only (a hook has no directory walk): SKILLATOR_PROFILE_DIR, else SKILLATOR_CLI's dir, else the first
// CLI dir set; none set, the CLI's home default. Its CLI is SKILLATOR_CLI, else the dir's (the variable
// that named it, or its basename as KINDS reads it); the cache counts only when its `src` is that CLI's.
// A figure is 0..100, rounded to 0.1, one per name (the last listed), aged by the cache's `at` (s),
// else the file's mtime; a reading older than the 7-day window is dropped. None or unreadable: [].
const WEEK_MS = 7 * 24 * 3600_000
const HOME_DIR: Record<string, string> = { claude: '.claude', codex: '.codex', cursor: '.cursor', agy: '.gemini/antigravity-cli', muse: '.muse' }
async function readModels($: EngineInterface): Promise<NonNullable<HealthView['models']>> {
  try {
    // the host lists what a module reads, so each name is written out ($.env.get takes a literal)
    const set = (await $.env.get('SKILLATOR_CLI')) || ''
    const home = ((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '').replace(/\\/g, '/').replace(/\/$/, '')
    const dirs: Record<string, string> = {
      claude: (await $.env.get('CLAUDE_CONFIG_DIR')) || '', codex: (await $.env.get('CODEX_HOME')) || '',
      muse: (await $.env.get('MUSE_CONFIG_DIR')) || '', agy: (await $.env.get('AGY_CONFIG_DIR')) || (await $.env.get('ANTIGRAVITY_APP_DATA_DIR')) || '',
    }
    const named = set ? (set === 'claude-code' ? 'claude' : set) : ['claude', 'codex', 'muse', 'agy'].find(c => dirs[c]) ?? ''
    const raw = (await $.env.get('SKILLATOR_PROFILE_DIR')) || (named ? dirs[named] : '') || (home && home + '/' + HOME_DIR[named || 'claude'])
    const dir = (raw || '').replace(/\\/g, '/').replace(/\/$/, '')
    if (!dir) return []
    const base = dir.split('/').pop() ?? ''
    const byBase = Object.keys(HOME_DIR).find(c => base === HOME_DIR[c]!.split('/').pop() || base.startsWith('.' + c + '-'))
    const cli = set ? (set === 'claude-code' ? 'claude' : set) : byBase ?? (named && raw === dirs[named] ? named : 'claude')
    const file = dir + '/quota-cache.json'
    const cache = JSON.parse((await $.fs.read(file)).replace(/^﻿/, '')) as { src?: unknown; at?: unknown; models?: unknown }
    if (cache.src !== (cli === 'claude' ? 'claude-code' : cli) || !Array.isArray(cache.models)) return []
    const at = typeof cache.at === 'number' && Number.isFinite(cache.at) ? cache.at * 1000 : (await $.fs.stat!(file)).mtimeMs
    if (!Number.isFinite(at) || (await $.clock.now()) - at > WEEK_MS) return []
    const byName = new Map<string, { name: string; pct: number; at: number }>()
    for (const m of cache.models) {
      const name = (m as { name?: unknown })?.name, pct = (m as Record<string, unknown>)?.['7d']
      if (typeof name === 'string' && name && typeof pct === 'number' && pct >= 0 && pct <= 100) byName.set(name, { name, pct: Math.round(pct * 10) / 10, at })
    }
    return [...byName.values()]
  } catch { return [] }
}

type Els = { Box: ElementConstructor<BoxProps>; Text: ElementConstructor<TextProps>;
  Button: ElementConstructor<ButtonProps>; Select: ElementConstructor<SelectProps> | null }

export async function HealthTab($: EngineInterface, els: Els, v: HealthView): Promise<RenderElement[]> {
  const { Box, Text, Button, Select } = els
  const scope = await read($, updateScopeA)
  return healthLines(v).flatMap(l => {
    if (Select && l.key === 'update:all') return []
    if (Select && l.key === 'update:profile') return [
      <Box key="update:controls" flexDirection="row" flexWrap="wrap" gap={1}>
        <Select key="update:scope" label="Skillator" value={scope}
          options={[{ value: 'profile', label: 'Current profile' }, { value: 'all', label: 'All hosts' }]}
          onSelect={value => update($, updateScopeA, () => value === 'all' ? 'all' : 'profile')} />
        <Button key="update:run" onPress={() => runSkill($, scope === 'all' ? 'skillator-update-all' : 'skillator-update', '')}>{tint(Text, 'Update', { active: true })}</Button>
      </Box>,
    ]
    return l.key
      ? [<Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{s.text}</Text>)}</Text></Box>]
      : [<Text> </Text>]
  })
}
