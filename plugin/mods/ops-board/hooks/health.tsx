import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, SelectProps, TextProps } from 'claude-code'
import { runSkill } from './helptab'
import { effortOptions, healthLines, modelOptions } from './lib/healthlines'
import { say } from './logtab'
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
const modelA = atom({ plugin: 'ops-board', key: 'model' } as const, null as string | null)
const effortA = atom({ plugin: 'ops-board', key: 'effort' } as const, null as string | number | null)
const settingWaitA = atom({ plugin: 'ops-board', key: 'settingWait' } as const, { model: { to: null, draws: 0 }, effort: { to: null, draws: 0 } } as Record<Setting, { to: string | null; draws: number }>)   // F312: the pick waiting for its answer
const WAITING = 'waiting:'                         // + the pick: the dropdown's value meanwhile, never sent

// One at a time: the poll, a step and a pick each write model then effort, and a late clear must not
// take a level a step has just noted.
let settingChain: Promise<unknown> = Promise.resolve()
function inTurn(fn: () => Promise<void>): Promise<void> {
  const run = settingChain.then(fn)
  settingChain = run.catch(() => {})
  return run
}

// F222: the session's model, as the engine says it; a failed read keeps the last. F312: another model's
// level may differ, so the strength is not known again until its next step.
export async function syncModel($: EngineInterface): Promise<void> {
  await inTurn(() => readModel($))
}
async function readModel($: EngineInterface): Promise<void> {
  try {
    const raw: unknown = await $.session.model()
    const model = typeof raw === 'string' && raw ? raw : null
    if (model === await read($, modelA)) return
    await update($, modelA, () => model)
    await update($, effortA, () => null)
  } catch { /* keep */ }
}

// F312: the effort a main-loop step carried; none (a model without effort) is not known.
export async function noteEffort($: EngineInterface, effort: string | number | null): Promise<void> {
  await inTurn(async () => {
    await readModel($)   // first: a switch the poll has not seen yet must not clear this level after it
    if (effort !== await read($, effortA)) await update($, effortA, () => effort)
  })
}

// F312: a dropdown's pick, run as the owner's own /model or /effort. It waits for the session to be idle,
// so no draw or press waits on it. The call resolves with no text (Claude Code 2.1.358); the engine's words
// are the transcript row that follows it, heard by hearCommand - also for a command the person typed.
// `asked`: the picks still waiting for theirs, oldest first. The last one per command is what the owner
// wants: picking the shown value again takes a queued change back.
type Setting = 'model' | 'effort'
type Asked = { command: Setting; to: string; hear: (text: string) => void; isHeard?: true }
let asked: Asked[] = []
const ANSWER_MS = 5000                             // the row comes just after the call; past this, none will
const wantedOf = (command: Setting) => asked.findLast(a => a.command === command)?.to

// What the engine said to a /model or /effort: only `Set effort level to` names the level now in force; the next step corrects the rest.
async function noteAnswer($: EngineInterface, command: Setting, text: string): Promise<void> {
  const level = command === 'effort' ? /^Set effort level to (low|medium|high|xhigh|max)\b/.exec(text)?.[1] : null
  if (level) await noteEffort($, level)
  else if (command === 'effort' && text.startsWith('Effort level set to')) await noteEffort($, null)   // auto: the next step names it
  else await syncModel($)
}

let command: { name: Setting; args: string } | null = null   // the /model or /effort whose output row is next
// A transcript row at the `command` door (register.tsx): the command's own row, then its output's.
export async function hearCommand($: EngineInterface, row: string): Promise<void> {
  const name = /<command-name>\/?([^<]*)<\/command-name>/.exec(row)?.[1]?.trim()
  if (name !== undefined) {
    command = name === 'model' || name === 'effort' ? { name, args: (/<command-args>([^<]*)<\/command-args>/.exec(row)?.[1] ?? '').trim() } : null
    return
  }
  const out = /<local-command-std(?:out|err)>([\s\S]*?)<\/local-command-std(?:out|err)>/.exec(row)?.[1]
  if (out === undefined || !command) return
  const { name: of, args } = command, text = out.replace(/\x1b\[[0-9;]*m/g, '').trim()
  command = null
  await noteAnswer($, of, text)
  const pick = asked.find(a => a.command === of && a.to === args && !a.isHeard)   // the same value queued twice: each has its own row
  if (pick) { pick.isHeard = true; pick.hear(text) }
}

async function runSetting($: EngineInterface, command: Setting, args: string): Promise<void> {
  const cmd = `/${command} ${args}`
  let hear: (text: string) => void = () => {}
  const row = new Promise<string>(r => { hear = r })
  const mine: Asked = { command, to: args, hear }
  asked.push(mine)
  say($, `${cmd} queued - it runs when the session is idle`)
  try {
    await redraw($, command)
    const said = (await $.command.run({ command, args })).text?.trim()
    if (said) { mine.isHeard = true; await noteAnswer($, command, said) }
    const text = said || await Promise.race([row, $.clock.sleep(ANSWER_MS).then(() => '')])
    say($, text || `${cmd} was sent - its answer is in the transcript`)
  } catch (e) { say($, `■ ${cmd} not run: ${e instanceof Error ? e.message : String(e)}`) }
  finally {
    asked = asked.filter(a => a !== mine)
    await redraw($, command)
  }
}
// The terminal keeps a pick on screen, taken or not, until the Select's value changes. So every pick and every
// answer counts `draws` up, and the count is part of the value: a refused pick ends on a new value too.
async function redraw($: EngineInterface, command: Setting): Promise<void> {
  const to = wantedOf(command) ?? null
  await update($, settingWaitA, w => ({ ...w, [command]: { to, draws: w[command].draws + 1 } }))
}

// F225 review: the model rows are the Health tab's alone - the Dashboard's read leaves the cache unread
export async function readHealth($: EngineInterface, opts: { models?: boolean } = {}): Promise<HealthView> {
  return { usage: await read($, usageA), machine: await read($, machineA), relay: await read($, relayA), now: await $.clock.now(), profiles: (await read($, profilesA)) ?? { text: null, busy: false }, yoda: await read($, yodaA), model: await read($, modelA), effort: await read($, effortA),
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
  const model = v.model ?? null, effort = v.effort ?? null, wait = await read($, settingWaitA)
  const setting = (command: Setting, label: string, value: string, options: { value: string; label: string }[]) => {
    if (!Select) return null
    const { to, draws } = wait[command]
    const waiting = wantedOf(command) ? to : null   // `asked` too: a hot reload keeps the state, not the pick that would clear it
    const tag = (v: string) => (draws ? `${v}#${draws}` : v), labelOf = (v: string) => options.find(o => o.value === v)?.label ?? v
    return <Select key={'set:' + command} label={label} value={tag(waiting === null ? value : WAITING + waiting)}
      options={[...options.map(o => (o.value === value && waiting === null ? { ...o, value: tag(o.value) } : o)),
        ...(waiting === null ? [] : [{ value: tag(WAITING + waiting), label: `${labelOf(value)}, ${labelOf(waiting)} queued` }])]}
      onSelect={picked => {
        const pick = picked.replace(/#\d+$/, '')
        if (!pick || pick.startsWith(WAITING)) return
        if (pick !== (wantedOf(command) ?? value)) void runSetting($, command, pick).catch(() => {})
        else if (waiting !== null) void redraw($, command).catch(() => {})   // the queued one again: nothing to send, but its raw pick is on screen
      }} />
  }
  return healthLines(v).flatMap(l => {
    if (Select && l.key === 'set:effort') return []
    if (Select && l.key === 'set:model') return [
      <Box key="set:controls" flexDirection="row" flexWrap="wrap" gap={1}>
        {setting('model', 'model', model ?? '', modelOptions(model))}
        {setting('effort', 'strength', String(effort ?? ''), effortOptions(model, effort))}
      </Box>,
      <Box key="set:note"><Text dimColor wrap="wrap">A change also becomes your default for new sessions (max: this session only).</Text></Box>,
    ]
    if (Select && l.key === 'update:all') return []
    if (Select && l.key === 'update:profile') return [
      <Box key="update:controls" flexDirection="row" flexWrap="wrap" gap={1}>
        <Select key="update:scope" label="Skillator" value={scope}
          options={[{ value: 'profile', label: 'Current profile' }, { value: 'all', label: 'All hosts' }]}
          onSelect={value => update($, updateScopeA, () => value === 'all' ? 'all' : 'profile')} />
        <Button key="update:run" plain hotkey="d" onPress={() => runSkill($, scope === 'all' ? 'skillator-update-all' : 'skillator-update', '')}>{tint(Text, 'Update', { active: true })}</Button>
      </Box>,
    ]
    return l.key
      ? [<Box key={l.key}><Text wrap="truncate-end">{l.segs.map(s => <Text color={s.color} dimColor={s.dim} bold={s.bold}>{s.text}</Text>)}</Text></Box>]
      : [<Text> </Text>]
  })
}
