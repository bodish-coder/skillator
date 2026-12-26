import { atom, read, update } from 'claude-code'
import type { BoxProps, ButtonProps, ElementConstructor, EngineInterface, RenderElement, RenderInput, TextProps } from 'claude-code'
import { HELP_ITEMS, filteredSkills, helpCommand } from '../ops/state'
import { copyHost, readSkillDocHost } from './lib/host'
import { cutTo, PANE_TABS, UNI } from './lib/ticketsmodel'
import { once, say } from './logtab'
import { tint } from './paint'

// F160 / A198 / F165: the Help tab in the Claude Code native pane - skill and command catalog,
// filter, synopsis, bounded doc viewer, clipboard copy, and direct session invocation.

const actionFocusA = atom({ plugin: 'ops-board', key: 'actionFocus' } as const, null)
const helpSelA = atom({ plugin: 'ops-board', key: 'helpSel' } as const, HELP_ITEMS[0]!.id)
const helpFilterA = atom({ plugin: 'ops-board', key: 'helpFilter' } as const, '')
const helpArgsA = atom({ plugin: 'ops-board', key: 'helpArgs' } as const, '')
const helpExpandedA = atom({ plugin: 'ops-board', key: 'helpExpanded' } as const, false)
const helpDocA = atom({ plugin: 'ops-board', key: 'helpDoc' } as const, null)

const PANE = 'ops-board'

const tabGuide: Record<typeof PANE_TABS[number]['id'], string> = {
  dashboard: 'Check project health, runs and messages at a glance.',
  tickets: 'Find, assign and update tickets.',
  health: 'Check installed versions and diagnose problems.',
  messages: 'Read your Teams inbox and pull new messages.',
  explorer: 'Browse files and review Git changes.',
  run: 'Choose a task to run and follow its output.',
  log: 'Review recent board actions and errors.',
  help: 'Find a skill or command, read its instructions or run it.',
  runs: 'Track workflows, runs and agents.',
  priorities: 'Edit priority rules and connect Microsoft Teams.',
  docs: 'Find documentation tickets and their files.',
  peers: 'See which sessions are active and what they are working on.',
  orchestrator: 'Choose a lead session and manage shared tickets.',
}

type Els = {
  Box: ElementConstructor<BoxProps>
  Text: ElementConstructor<TextProps>
  Button: ElementConstructor<ButtonProps>
  canType?: boolean
}

const cut = (s: string, room: number) => cutTo(s, room, UNI.cut)

export const isHelpItem = (el: string): boolean => el.startsWith('help:skill:')

export async function loadSkillDoc($: EngineInterface, skillId: string): Promise<void> {
  const res = await readSkillDocHost($, skillId)
  await update($, helpDocA, () => ({
    id: skillId,
    content: res.code === 0 ? res.out : null,
    error: res.code === 0 ? null : res.err || `exit ${res.code}`,
    path: res.path,
  }))
}

export async function enterHelp($: EngineInterface): Promise<void> {
  await update($, actionFocusA, () => null)
  const sel = (await read($, helpSelA)) || HELP_ITEMS[0]!.id
  await loadSkillDoc($, sel)
}

export async function focusHelp($: EngineInterface, el: string): Promise<void> {
  if (!isHelpItem(el)) return
  const id = el.slice('help:skill:'.length)
  if (!id) return
  const cur = await read($, helpSelA)
  if (cur !== id) {
    await update($, helpSelA, () => id)
    await loadSkillDoc($, id)
  }
}

export async function arrowHelp($: EngineInterface, by: number): Promise<boolean> {
  if (await read($, helpExpandedA)) return false
  const filter = await read($, helpFilterA)
  const skills = filteredSkills(filter)
  if (!skills.length) return true
  const rawSel = await read($, helpSelA)
  const at = skills.findIndex(x => x.id === rawSel)
  const idx = Math.max(0, Math.min(skills.length - 1, (at < 0 ? 0 : at) + by))
  const to = skills[idx]
  if (to && to.id !== rawSel) {
    await update($, helpSelA, () => to.id)
    void $.ui.focus({ requestId: PANE, key: `help:skill:${to.id}` }).catch(() => {})
    void loadSkillDoc($, to.id).catch(() => {})
  }
  return true
}

export async function runSkill($: EngineInterface, skillId: string, rawArgs?: string): Promise<void> {
  const curArgs = (rawArgs ?? (await read($, helpArgsA))).trim()
  const command = helpCommand(skillId)
  const cmd = `/${command}${curArgs ? ' ' + curArgs : ''}`
  await once($, 'send:' + cmd, `Sending: ${cmd}`, () => sendSkill($, command, curArgs, cmd))
}
async function sendSkill($: EngineInterface, command: string, curArgs: string, cmd: string): Promise<void> {
  try {
    await $.command.run({ command, ...(curArgs ? { args: curArgs } : {}) })
    say($, `✓ Sent to session: ${cmd}`)
  } catch {
    try {
      await $.prompt.submit({ text: cmd })
      say($, `✓ Sent to session: ${cmd}`)
    } catch {
      const r = await copyHost($, cmd)
      if (r.code === 0) say($, `✓ Ready to run: ${cmd} (copied to clipboard — paste into your CLI)`)
      else say($, `Paste into your CLI to run: ${cmd}`)
    }
  }
}

export async function HelpTab($: EngineInterface, e: RenderInput<'Pane'>, els: Els, cols: number): Promise<RenderElement[]> {
  const { Box, Text, Button } = els
  const t = $.ui.resolve(e)
  const Input = e.surface !== 'mobile' && 'Input' in t ? t.Input : null

  const focus = await read($, actionFocusA)
  const armed = focus !== 'help:filter' && focus !== 'help:args'
  const filter = await read($, helpFilterA)
  const items = filteredSkills(filter)
  const rawSel = await read($, helpSelA)
  const sel = items.some(x => x.id === rawSel) ? rawSel : (items[0]?.id ?? HELP_ITEMS[0]!.id)
  const expanded = await read($, helpExpandedA)
  const args = await read($, helpArgsA)
  const doc = await read($, helpDocA)
  const it = items.find(x => x.id === sel) ?? HELP_ITEMS.find(x => x.id === sel) ?? HELP_ITEMS[0]!
  const isCmd = it.kind === 'command'

  const setFilter = (v: string) => {
    void (async () => {
      await update($, helpFilterA, () => v)
      const nextSkills = filteredSkills(v)
      const curSel = await read($, helpSelA)
      if (nextSkills.length && !nextSkills.some(x => x.id === curSel)) {
        const nextId = nextSkills[0]!.id
        await update($, helpSelA, () => nextId)
        await loadSkillDoc($, nextId)
      }
    })()
  }

  const out: RenderElement[] = []

  if (!expanded && !filter) {
    out.push(
      <Box key="help:overview" flexDirection="column">
        <Text>A skill is a set of instructions the assistant follows to do a task.</Text>
        <Text>A command is a shortcut you type. For example, /ops help opens this guide.</Text>
        <Text bold>Ops board tabs</Text>
        {PANE_TABS.map(tab => (
          <Text key={`help:tab:${tab.id}`}>{`${tab.label} — ${tabGuide[tab.id]}`}</Text>
        ))}
      </Box>,
    )
  }

  out.push(
    <Box key="help:header" flexDirection="row" flexWrap="wrap" gap={2}>
      <Text bold>{`Help Guide (${items.length} skills & commands)`}</Text>
      {Input && (
        <Input
          key="help:filter"
          label="Filter "
          placeholder="Filter skills & commands..."
          value={filter}
          onInput={(v: string) => { setFilter(v) }}
          onSubmit={(v: string) => { setFilter(v) }}
        />
      )}
    </Box>,
  )

  out.push(
    <Box key="help:actions" flexDirection="row" flexWrap="wrap" gap={2}>
      <Button
        key="help:run"
        plain
        hotkey={armed ? 'r' : undefined}
        onPress={() => { void runSkill($, it.id) }}
      >
        {tint(Text, `Run /${helpCommand(it.id)}`)}
      </Button>
      {Input && (
        <Input
          key="help:args"
          label="Args "
          placeholder={it.hint || "Optional args (e.g. F12)"}
          value={args}
          onInput={(v: string) => { void update($, helpArgsA, () => v) }}
          onSubmit={(v: string) => {
            void (async () => {
              await update($, helpArgsA, () => v)
              await runSkill($, it.id, v)
            })()
          }}
        />
      )}
      <Button
        key="help:copy"
        plain
        hotkey={armed ? 'c' : undefined}
        onPress={() => {
          void (async () => {
            const refText = isCmd ? `/${it.id}` : `skillator:${it.id}`
            const r = await copyHost($, refText)
            if (r.code === 0) say($, `✓ Copied reference: ${refText}`)
            else say($, `✗ Copy failed: ${r.err || 'clipboard unavailable'} (reference: ${refText})`)
          })()
        }}
      >
        {tint(Text, 'Copy reference')}
      </Button>
      <Button
        key="help:toggle-doc"
        plain
        hotkey={armed ? 'd' : undefined}
        onPress={() => {
          void (async () => {
            const next = !(await read($, helpExpandedA))
            await update($, helpExpandedA, () => next)
            if (next) await loadSkillDoc($, it.id)
          })()
        }}
      >
        {tint(Text, expanded ? (isCmd ? 'Hide Command Doc' : 'Hide SKILL.md') : (isCmd ? 'View Command Doc' : 'View SKILL.md'))}
      </Button>
    </Box>,
  )

  out.push(
    <Box key="help:synopsis" flexDirection="column">
      <Text bold color="suggestion">{`${isCmd ? `[Cmd] /${it.id}` : `[Skill] ${it.id}`} [${it.category}]${it.aliases.length ? ` (aliases: ${it.aliases.join(', ')})` : ''}`}</Text>
      <Text>{cut(it.summary, cols - 2)}</Text>
      {it.hint && <Text color="permission">{`Argument hint: ${it.hint}`}</Text>}
      <Text dimColor>{`Triggers: ${it.triggers.join(' · ')}`}</Text>
      <Text dimColor>{`Examples: ${it.examples.join('  ')}`}</Text>
    </Box>,
  )
  // F279: shift-cortana's band line and its one press, in one line (the ops app's key is O)
  out.push(<Box key="help:shift"><Text dimColor wrap="truncate-end">{cut('Shift: the band line "shift armed by @<code>" - [ shift off ] disarms it (ops app: O)', cols - 2)}</Text></Box>)

  if (expanded) {
    const content = doc?.id === it.id ? doc.content : null
    const err = doc?.id === it.id ? doc.error : null
    const defaultDocPath = isCmd ? `plugin/commands/${it.id}.md` : `${it.id}/SKILL.md`
    const docLabel = doc?.path ?? defaultDocPath
    out.push(
      <Box key="help:doc" flexDirection="column">
        <Text bold dimColor>{`─── ${isCmd ? 'Command Documentation' : 'Installed SKILL.md'} (${docLabel}) ───`}</Text>
        {err ? (
          <Text color="warning">{`${isCmd ? 'Command documentation' : 'SKILL.md'} unavailable: ${err}`}</Text>
        ) : content ? (
          content.split('\n').slice(0, 80).map((line, i) => <Text key={`doc:${i}`}>{cut(line, cols - 2)}</Text>)
        ) : (
          <Text dimColor>{`Loading ${isCmd ? 'command documentation' : 'SKILL.md'}...`}</Text>
        )}
      </Box>,
    )
  } else {
    out.push(
      <Box key="help:list" flexDirection="column">
        {items.map(item => {
          const isSel = item.id === it.id
          const tag = item.kind === 'command' ? '[Cmd]' : '[Skill]'
          return (
            <Button
              key={`help:skill:${item.id}`}
              plain
              hotkey={isSel && armed ? 'o' : undefined}
              onPress={() => {
                void (async () => {
                  if (item.id === it.id) {
                    const next = !(await read($, helpExpandedA))
                    await update($, helpExpandedA, () => next)
                    if (next) await loadSkillDoc($, item.id)
                  } else {
                    await update($, helpSelA, () => item.id)
                    await loadSkillDoc($, item.id)
                  }
                })()
              }}
            >
              <Text inverse={isSel} bold={isSel}>
                {cut(`${isSel ? '› ' : '  '}${tag.padEnd(8)}${item.id.padEnd(18)} [${item.category}] ${item.summary}`, cols - 2 - (isSel && armed ? 3 : 0))}
              </Text>
            </Button>
          )
        })}
      </Box>,
    )
  }

  return out
}
