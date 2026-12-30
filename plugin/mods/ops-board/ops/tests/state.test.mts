import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, reduce, runsCursor, onBoard, onMachine, onUsage, onRuns, dialogLines, decideLines, formLines, personArgs, personError, reconcileLines, viewOf, startHandle, settle, afterRun, point, activeUser, openHelp, filteredSkills, SKILLS, COMMANDS, HELP_ITEMS, startRunCommand, openStartRun, startRunLines } from '../state'
import type { State } from '../state'
import type { Box } from '../../types'
import { DECIDE_FROM, holderChips, parseBoard, priorityFilterOptions, withWorkingStates } from '../../hooks/lib/board'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { decideQuestionsPrompt, holoTicketCmd } from '../../hooks/lib/calls'
import { buildModel, isUserSectionOpen, sessionTickets, statusTargets } from '../../hooks/lib/ticketsmodel'
import { continuePrompt } from '../../hooks/lib/runlines'

// The board's groups run IN PROGRESS, BLOCKED, DECIDE, PENDING (buildModel):
// F3 [?] is drawn before F1 [ ], so the first row - the selection in force - is F3.
const BOARD = '- [ ] F1 — Dark mode [owner: @asha]\n- [?] F3 — Pick chart [decide: @asha]\n- [x] F4 — Done one\n'
const team = [{ handle: '@asha', emails: ['a@x'], name: 'Asha' }, { handle: '@vidul', emails: ['v@x'] }]
// F61: groups start collapsed; the row tests below run on every group open, F3 selected.
const ALL: Box[] = ['~', '%', '!', '?', ' ', '>', 'x', '-']
const s0: State = { ...onBoard(initial(80, 24, 0), parseBoard(BOARD, 'T', 1, 1), team, '@vidul'), open: ALL, selected: 'F3' }
const key = (name: string, extra = {}) => ({ name, ...extra })
const press = (s: typeof s0, ...names: string[]) => names.reduce((x, n) => reduce(x, key(n)).state, s)
const ok = (out: string, argv = ['sh', 'x']) => ({ code: 0, out, err: '', argv })
const GREEN = 'DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=1\nMEM_FREE=9000000000\nHOLD=-\n'
const RED = 'DRIVE=C:\nDISK_FREE=500000000\nDISK_TOTAL=1\nMEM_FREE=9000000000\nHOLD=-\n'
const RED_HELD = 'DRIVE=C:\nDISK_FREE=500000000\nDISK_TOTAL=1\nMEM_FREE=9000000000\nHOLD=2026-10-20T03:29Z disk\n'

test('initial: tickets tab, nothing selected, green watch, no dialog', () => {
  const s = initial(80, 24, 5)
  assert.equal(s.tab, 'tickets'); assert.equal(s.selected, null); assert.equal(s.dialog, null)
  assert.deepEqual(s.watch, { level: 'green', reasons: [] })
  assert.deepEqual([s.cols, s.rows, s.now, s.quit], [80, 24, 5, false])
})

test('viewOf feeds buildModel: rows in group order, filter mode shown as filterOpen', () => {
  const v = viewOf(s0)
  assert.deepEqual(buildModel(v).rows.map(t => t.id), ['F3', 'F1'])
  assert.equal(v.filterOpen, false)
  assert.equal(viewOf(reduce(s0, key('f')).state).filterOpen, true)
})

test('down/up (and j/k) move the selection over headers and visible rows, stopping at the ends; x shows done', () => {
  let { state } = reduce(s0, key('down'))
  assert.equal(state.selected, 'head: ')                 // F61: the Pending header between F3 and F1
  ;({ state } = reduce(state, key('down')))
  assert.equal(state.selected, 'F1')
  assert.equal(reduce(state, key('down')).state.selected, 'F1')
  ;({ state } = reduce(press(state, 'up'), key('up')))
  assert.equal(state.selected, 'F3')
  assert.equal(press(state, 'j', 'j').selected, 'F1')
  assert.equal(press(state, 'j', 'j', 'k', 'k').selected, 'F3')
  const done = reduce(state, key('x')).state
  assert.equal(done.filter.showDone, true)
  assert.deepEqual(buildModel(viewOf(done)).rows.map(t => t.id), ['F3', 'F1', 'F4'])
  assert.equal(reduce(done, key('x')).state.filter.showDone, false)
})

test('A288: the terminal filter has one entry for each app and person, and Down reaches them all', () => {
  const board = '- [ ] F1 — a [app: all]\n- [ ] F2 — b [app: web]\n- [ ] F3 — c [app: all, zeta]\n'
  const twice = [team[0]!, { handle: '@asha', emails: ['b@x'] }, team[1]!, { handle: '@zoe', emails: ['z@x'] }]
  const s = reduce({ ...onBoard(initial(80, 24, 0), parseBoard(board, 'T', 1, 1), twice, '@vidul'), open: ALL }, key('f')).state
  const walk = (from: typeof s, field: 'app' | 'who', name: string) => {
    const seen = [from.filter[field]]
    for (let x = from, i = 0; i < 6; i++) { x = reduce(x, key(name)).state; if (x.filter[field] !== seen.at(-1)) seen.push(x.filter[field]) }
    return seen
  }
  assert.deepEqual(walk(s, 'app', 'down'), [null, 'web', 'zeta'])                          // null = all: every ticket
  const who = reduce(s, key('right')).state
  assert.deepEqual(walk(who, 'who', 'down'), [null, '@asha', '@vidul', '@zoe'])
  assert.deepEqual(walk(press(who, 'down', 'down', 'down'), 'who', 'up'), ['@zoe', '@vidul', '@asha', null])
})

test('Enter toggles the raw line of the selected row', () => {
  const s = reduce(s0, key('return')).state
  assert.equal(s.expanded, 'F3')
  assert.equal(reduce(s, key('return')).state.expanded, null)
})

test('a opens the assign dialog on the selected row, starts on the owner, Enter runs meta-assign', () => {
  const { state } = reduce(press(s0, 'down', 'down'), key('a'))
  assert.equal(state.dialog?.id, 'F1'); assert.equal(state.dialog?.handle, '@asha'); assert.equal(state.dialog?.kind, 'owner')
  assert.deepEqual(dialogLines(state), [
    'Assign F1',
    '  Ticket  F1 · [ ] pending · Dark mode',
    '  (•) implementation   ( ) decision   ( ) tester   ( ) bench   ( ) live   a / d / t / b / l',
    '  › @asha     Asha',
    '    @vidul',
    '    + add person',
    '  Change  [ ] pending → [ ] pending, owner @asha',
    '  Runs    ticket-meta assign F1 @asha',
    '  Enter confirm · Esc cancel',
  ])
  const moved = reduce(state, key('down')).state
  assert.equal(moved.dialog?.handle, '@vidul'); assert.equal(moved.dialogIndex, 1)
  assert.equal(reduce(moved, key('down')).state.dialog?.handle, '@vidul')       // last person: the cursor goes to + add person
  const r = reduce(moved, key('return'))
  assert.equal(r.effects[0]?.kind, 'run')
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-assign', ['F1', '@vidul']])
  const after = settle(r.effects[0]!.then(ok('- [ ] F1 — Dark mode [owner: @vidul]\nwarning: x\n', ['sh', 'a b']))(r.state)).state
  assert.equal(after.dialog, null)
  // I5: the toast names the box ticket-meta printed back - assign keeps it (owner ruling Q2)
  assert.equal(after.toast, '✓ F1 assigned to @vidul, still pending: Dark mode\nwarning: x\nran: sh "a b"')
  const moved2 = settle(r.effects[0]!.then(ok('- [~] F1 — Dark mode [owner: @vidul]\n'))(r.state)).state
  assert.match(moved2.toast ?? '', /^✓ F1 now in progress, owned by @vidul: Dark mode/)
  const refused = settle(r.effects[0]!.then({ code: 1, out: '', err: 'not on the team\n', argv: [] })(r.state)).state
  assert.equal(refused.dialog?.result, 'not on the team')
  const slow = settle(r.effects[0]!.then({ code: -1, out: '', err: 'timed out after 30 s', argv: ['sh'] })(r.state)).state
  assert.equal(slow.toast, 'ticket-meta did not finish in 30 s'); assert.equal(slow.dialog?.id, 'F1')
})

test('dialog: Esc cancels, q does not quit, the result line shows a refusal', () => {
  const d = reduce(s0, key('a')).state
  assert.equal(reduce(d, key('escape')).state.dialog, null)
  const q = reduce(d, key('q'))
  assert.equal(q.effects.length, 0); assert.equal(q.state.dialog?.id, 'F3')
  const bad = { ...d, dialog: { ...d.dialog!, result: 'not on the team' } }
  assert.ok(dialogLines(bad).includes('  not on the team'))
})

test('d on a row opens the Decide chooser; a opens the decision dialog; a / d in the dialog switch kind; D on a [?] row runs decided', () => {
  const chooser = reduce(s0, key('d')).state               // F3, the first row -> opens Decide chooser
  assert.equal(chooser.decide?.id, 'F3')
  assert.equal(chooser.decide?.field, 'choice')
  assert.equal(chooser.dialog, null)
  const state = reduce(chooser, key('a')).state            // (a) Assign a decider -> opens today's dialog
  assert.equal(state.decide, null)
  assert.equal(state.dialog?.kind, 'decide'); assert.equal(state.dialog?.handle, '@asha')
  assert.equal(dialogLines(state)[0], 'Assign F3 for a decision')
  assert.equal(dialogLines(state)[1], '  Ticket  F3 · [?] decide · Pick chart')
  assert.equal(dialogLines(state)[2], '  ( ) implementation   (•) decision   ( ) tester   ( ) bench   ( ) live   a / d / t / b / l')
  assert.ok(dialogLines(state).includes('  Change  [?] decide → [?] decide, decide @asha'))
  const flipped = reduce(state, key('a')).state
  assert.equal(flipped.dialog?.kind, 'owner'); assert.equal(dialogLines(flipped)[0], 'Assign F3')
  const toTester = reduce(state, key('t')).state
  assert.equal(toTester.dialog?.kind, 'tester')
  assert.equal(dialogLines(toTester)[0], 'Assign F3 for testing')
  assert.equal(dialogLines(toTester)[2], '  ( ) implementation   ( ) decision   (•) tester   ( ) bench   ( ) live   a / d / t / b / l')
  const rTester = reduce(toTester, key('return'))
  assert.deepEqual([rTester.effects[0]!.call, rTester.effects[0]!.args], ['meta-assign-tester', ['F3', '@asha']])
  const r = reduce(reduce(flipped, key('d')).state, key('return'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-decide', ['F3', '@asha']])
  assert.match(settle(r.effects[0]!.then(ok(''))(r.state)).state.toast ?? '', /^✓ F3 now decide, for @asha to decide: Pick chart/)
  const dd = reduce(state, key('escape')).state
  const dr = reduce(dd, key('D'))
  assert.deepEqual([dr.effects[0]!.call, dr.effects[0]!.args], ['meta-decided', ['F3']])
  assert.equal(settle(dr.effects[0]!.then(ok(''))(dr.state)).state.toast, '✓ F3 decided, now pending: Pick chart\nran: sh x')
  // I5: decided goes back where it came from - the toast names the box ticket-meta printed back
  assert.equal(settle(dr.effects[0]!.then(ok('- [~] F3 — Pick chart\n'))(dr.state)).state.toast, '✓ F3 decided, now in progress: Pick chart\nran: sh x')
  assert.match(settle(dr.effects[0]!.then({ code: 2, out: '', err: 'no', argv: ['sh'] })(dr.state)).state.toast ?? '', /^✗ ticket-meta decided F3 refused: no/)
  const notDecidable = reduce(press(s0, 'down', 'down'), key('D'))   // F1 is [ ]
  assert.equal(notDecidable.effects.length, 0); assert.ok(notDecidable.state.toast)
})

test('F174 state: Decide chooser routes (a) assign, (h) holo-ticket read-only, (q) CLI questions prompt + holo command, Esc and unknown-ID', () => {
  // 1. Selected ticket opens chooser on 'choice' with (a), (h), (q)
  const c0 = reduce(s0, key('d'))
  assert.equal(c0.effects.length, 0)
  assert.deepEqual(c0.state.decide, { id: 'F3', field: 'choice', choice: 'assign', path: null, result: null })
  const lines = decideLines(c0.state)
  assert.ok(lines.some(l => l.includes('Decide F3')))
  assert.ok(lines.some(l => /assign.*decider/i.test(l)))
  assert.ok(lines.some(l => /decision page/i.test(l) && l.includes(holoTicketCmd('F3'))))
  assert.ok(lines.some(l => l.includes('MCQ decision') && l.includes(decideQuestionsPrompt('F3'))))

  // 2. Esc cancels the chooser cleanly with no effects
  const esc = reduce(c0.state, key('escape'))
  assert.equal(esc.state.decide, null)
  assert.equal(esc.effects.length, 0)

  // 3. (h) Holo decision page runs holo-ticket ['F3'], shows generated path, and writes nothing to the board
  const holoStep = reduce(c0.state, key('h'))
  assert.equal(holoStep.effects.length, 1)
  assert.deepEqual([holoStep.effects[0]!.call, holoStep.effects[0]!.args], ['holo-ticket', ['F3']])
  const holoDone = settle(holoStep.effects[0]!.then(ok('ok -> /r/.skillator/holo/ticket-F3.html (standalone page)\n'))(holoStep.state))
  assert.equal(holoDone.effects.length, 0)                  // no refresh / no board write
  assert.equal(holoDone.state.decide?.path, '/r/.skillator/holo/ticket-F3.html')
  assert.equal(holoDone.state.decide?.result, 'Read-only decision support generated.')
  assert.equal(holoDone.state.toast, '/r/.skillator/holo/ticket-F3.html')
  assert.ok(decideLines(holoDone.state).some(l => l.includes('/r/.skillator/holo/ticket-F3.html')))

  // 4. (q) Decide by questions in CLI prints the exact prompt + holo command to paste, closes chooser, no board write
  const qStep = reduce(c0.state, key('q'))
  assert.equal(qStep.effects.length, 0)                     // no process call, no board write
  assert.equal(qStep.state.decide, null)
  assert.ok(qStep.state.toast?.includes(decideQuestionsPrompt('F3')))
  assert.ok(qStep.state.toast?.includes(holoTicketCmd('F3')))
  assert.doesNotMatch(decideQuestionsPrompt('F3'), /^\//)   // never a slash command

  // 5. No ticket selected (collapsed group header) opens chooser on 'ticket' field; letter keys type into ticket ID
  const onHeader = { ...s0, open: [] as Box[], selected: 'head:?' }
  const h0 = reduce(onHeader, key('d')).state
  assert.equal(h0.decide?.id, '')
  assert.equal(h0.decide?.field, 'ticket')
  const emptyEnter = reduce(h0, key('return'))
  assert.equal(emptyEnter.effects.length, 0)
  assert.equal(emptyEnter.state.decide?.result, 'type a ticket ID first')

  // Unknown ID ('F99') refuses (a), (h), and (q) with no effects
  const badTyped = press(h0, 'F', '9', '9')
  assert.equal(badTyped.decide?.id, 'F99')
  assert.ok(decideLines(badTyped).some(l => l.includes('no such ticket')))
  const badChoice = reduce(badTyped, key('tab')).state
  assert.equal(badChoice.decide?.field, 'choice')
  for (const ch of ['a', 'h', 'q'] as const) {
    const attempt = reduce(badChoice, key(ch))
    assert.equal(attempt.effects.length, 0)
    assert.equal(attempt.state.dialog, null)
    assert.match(attempt.state.decide?.result ?? '', /no such ticket/i)
  }

  // Typing valid ID 'f1' resolves F1 and routes to (q) or (a)
  const cleared = press(badTyped, 'backspace', 'backspace', 'backspace', 'f', '1')
  assert.equal(cleared.decide?.id, 'f1')
  const f1Assign = reduce(reduce(cleared, key('tab')).state, key('a')).state
  assert.equal(f1Assign.decide, null)
  assert.equal(f1Assign.dialog?.id, 'F1')
  assert.equal(f1Assign.dialog?.kind, 'decide')
})

test('a dialog on a ticket in progress warns; an empty team starts on no one and Enter runs nothing', () => {
  const b = parseBoard('- [~] F9 — Busy (@cc-1)\n', 'T', 1, 1)
  const s = reduce({ ...onBoard(initial(80, 24, 0), b, [], null), open: ['~'] as Box[], selected: 'F9' }, key('a')).state
  assert.equal(s.dialog?.handle, null)
  // Q2/O6: an owner assign keeps [~] - no move; a soft warning to tell the session
  assert.ok(dialogLines(s).includes('  Change  [~] in progress → [~] in progress, owner (pick someone)'), dialogLines(s).join('\n'))
  assert.ok(dialogLines(s).includes('  ! F9 is in progress under @cc-1 - the owner changes, the box stays; tell that session'), dialogLines(s).join('\n'))
  // a decide still moves [~] to [?]: that warns
  const dec = { ...s, dialog: { ...s.dialog!, kind: 'decide' as const } }
  assert.ok(dialogLines(dec).some(l => l.includes('F9 is in progress under @cc-1 - this moves it to decide')))
  // A143: ticket-meta keeps the session tag beside the owner; the warning must not say it drops
  assert.ok(dialogLines(dec).some(l => l.includes('the tag stays - tell that session')))
  assert.ok(!dialogLines(dec).some(l => l.includes('drops that tag')))
  assert.ok(dialogLines(s).some(l => l.includes('no .skillator/team.md yet')))
  assert.equal(reduce(s, key('return')).effects.length, 0)
  // F77: nothing selected (no board yet) opens the dialog on an empty Ticket field, no toast
  const none = reduce(initial(80, 24, 0), key('a')).state
  assert.equal(none.toast, null); assert.equal(none.dialog?.id, ''); assert.equal(none.dialogField, 'ticket')
})

test('startHandle: the ticket\'s own handle on the team, else me, else the first member', () => {
  const t = parseBoard('- [ ] F1 — x [owner: @VIDUL]\n- [ ] F2 — y [owner: @zed]\n', 'T', 1, 1).tickets
  assert.equal(startHandle(t[0]!, 'owner', team, null), '@vidul')
  assert.equal(startHandle(t[1]!, 'owner', team, '@vidul'), '@vidul')
  assert.equal(startHandle(t[1]!, 'owner', team, null), '@asha')
  assert.equal(startHandle(t[1]!, 'decide', [], null), null)
})

test('B49: a row holding a lone CR still parses, its tags read', () => {
  const t = parseBoard('- [ ] F1 — Stray\r [LANDED] [owner: @asha] [priority: P2]\n', 'T', 1, 1).tickets
  assert.equal(t.length, 1)
  assert.equal(t[0]!.owner, '@asha')
  assert.equal(t[0]!.priority, 'P2')
})

test('red machine facts hold through relay once; R resumes only on a fresh green reading', () => {
  const red = onMachine(s0, RED, 0)
  assert.equal(red.state.watch.level, 'red')
  assert.equal(red.effects[0]?.call, 'relay-hold')
  assert.deepEqual(red.effects[0]?.args, ['disk 0.5 GB free (below 1 GB)'])
  const held = settle(red.effects[0]!.then(ok('held'))(red.state)).state
  assert.equal(held.toast, '■ HOLD - disk 0.5 GB free (below 1 GB). New relay stages and GREEN runs are held. Free space, then R to resume.\nran: sh x')
  const again = onMachine(held, RED_HELD, 0)
  assert.equal(again.effects.length, 0)
  // An unchanged outcome toasts nothing new.
  const twice = onMachine({ ...held, toast: null }, RED, 0)
  assert.equal(settle(twice.effects[0]!.then(ok('held'))(twice.state)).state.toast, null)
  const failed = settle(red.effects[0]!.then({ code: 1, out: '', err: 'locked', argv: ['sh', 'x'] })(red.state)).state
  assert.match(failed.toast ?? '', /the watchdog hold could not be set: locked/)
  assert.ok(failed.notes.some(n => n.startsWith('■ watchdog hold not set: locked')))

  const rr = reduce(again.state, key('R'))
  assert.equal(rr.effects[0]?.call, 'pending-machine')
  const still = settle(rr.effects[0]!.then(ok(RED_HELD))(rr.state))
  assert.match(still.state.toast ?? '', /^still red: disk .* - not released$/)
  assert.ok(!still.effects.some(e => e.kind === 'run' && e.call === 'relay-release'))
  const none = settle(rr.effects[0]!.then({ code: 127, out: '', err: 'x', argv: [] })(rr.state))
  assert.equal(none.state.toast, 'could not read the machine facts - not released'); assert.equal(none.effects.length, 0)
  const green = settle(rr.effects[0]!.then(ok(GREEN.replace('HOLD=-', 'HOLD=2026-10-20T03:29Z disk')))(rr.state))
  const rel = green.effects.find(e => e.kind === 'run' && e.call === 'relay-release')
  assert.ok(rel && rel.kind === 'run')
  const freed = settle(rel.then(ok('released'))(green.state)).state
  assert.equal(freed.machine?.hold, null); assert.equal(freed.watch.level, 'green')
  assert.equal(freed.toast, 'released\nran: sh x')
  assert.match(settle(rel.then({ code: 1, out: '', err: 'nope', argv: ['sh'] })(green.state)).state.toast ?? '', /^release failed \(exit 1\): nope/)
})

// B45: a hold clears itself on a fresh green reading - R on it releases once, not twice.
test('B45: a held, green reading releases the hold; amber, red or an unknown figure keeps it; watchdog off never holds', () => {
  const HELD_GREEN = GREEN.replace('HOLD=-', 'HOLD=2026-10-20T03:29Z disk')
  const g = onMachine(s0, HELD_GREEN, 0)
  const rel = g.effects.find(e => e.kind === 'run' && e.call === 'relay-release')
  assert.ok(rel && rel.kind === 'run')
  const freed = settle(rel.then(ok('watchdog: released'))(g.state)).state
  assert.equal(freed.machine?.hold, null); assert.equal(freed.watch.level, 'green')
  assert.equal(freed.toast, 'watchdog: released\nran: sh x')
  const quiet = settle(rel.then({ code: 1, out: '', err: 'nope', argv: ['sh'] })(g.state)).state
  assert.equal(quiet.toast, g.state.toast); assert.notEqual(quiet.machine?.hold, null)   // no toast each poll
  const gone = settle(rel.then(ok('watchdog: not held'))(g.state)).state
  assert.equal(gone.toast, g.state.toast); assert.equal(gone.machine?.hold, null)       // quiet: nothing was held
  // review ruling: only a green reading releases - amber (near the line) keeps the hold, no flapping
  assert.equal(onMachine(s0, HELD_GREEN.replace('MEM_FREE=9000000000', 'MEM_FREE=1500000000'), 0).effects.length, 0)
  assert.equal(onMachine(s0, HELD_GREEN.replace('DISK_FREE=90000000000', 'DISK_FREE=4000000000'), 0).effects.length, 0)
  assert.equal(onMachine(s0, RED_HELD, 0).effects.length, 0)
  assert.equal(onMachine(s0, HELD_GREEN.replace('MEM_FREE=9000000000\n', ''), 0).effects.length, 0)
  const off = onMachine(s0, HELD_GREEN + 'WATCHDOG_OFF=1\n', 0)
  assert.ok(off.effects.some(e => e.kind === 'run' && e.call === 'relay-release'))
  const rr = reduce(s0, key('R'))
  const r2 = settle(rr.effects[0]!.then(ok(HELD_GREEN))(rr.state))
  assert.equal(r2.effects.filter(e => e.kind === 'run' && e.call === 'relay-release').length, 1)
})

test('R: the fresh reading is stamped with the clock when it lands, not the launch time', () => {
  const launched = initial(80, 24, 1000)
  const rr = reduce(launched, key('R'))
  const e = rr.effects[0]!
  assert.ok(e.kind === 'run')
  const later = afterRun(e, ok(GREEN), rr.state, 600000)
  assert.equal(later.state.machine?.at, 600000)
  assert.equal(later.state.now, 600000)
})

// F87: F on Health = /ops resume force; MUTE= is the line the engine appends from watchdog.mute.
const MEM_RED = 'DRIVE=C:\nDISK_FREE=90000000000\nDISK_TOTAL=1\nMEM_FREE=600000000\nHOLD=-\n'
const MUTED = 'MUTE=2026-10-25T09:00Z mem 0.6 GB free\n'
const health: State = { ...s0, tab: 'health' }

test('F87: F on Health releases whatever the reading - the mute written first, then relay release, then a poll', () => {
  const f = reduce({ ...health, now: Date.UTC(2026, 9, 25, 9, 0) }, key('F'))
  assert.equal(f.effects[0]?.kind === 'run' && f.effects[0].call, 'pending-machine')
  const read = f.effects[0]!
  assert.ok(read.kind === 'run')
  const wrote = settle(read.then(ok(MEM_RED + 'HOLD=2026-10-25T08:00Z mem\n'))(f.state))
  const mute = wrote.effects[0]!
  assert.ok(mute.kind === 'mute' && mute.then)
  assert.equal(mute.text, '2026-10-25T09:00Z mem 0.6 GB free')
  // the write failing: not released
  const nope = settle(mute.then({ code: 1, out: '', err: 'EACCES', argv: [] })(wrote.state))
  assert.equal(nope.state.toast, 'could not write .skillator/watchdog.mute: EACCES - not released'); assert.equal(nope.effects.length, 0)
  const rel = settle(mute.then({ code: 0, out: '', err: '', argv: [] })(wrote.state)).effects[0]!
  assert.ok(rel.kind === 'run' && rel.call === 'relay-release')
  const done = settle(rel.then(ok('watchdog: released'))({ ...wrote.state, machine: onMachine(s0, MEM_RED, 0).state.machine }))
  assert.equal(done.state.toast, 'watchdog: released\nwatchdog muted (forced 09:00Z), mem 0.6 GB free - memory red does not hold until memory reads green once, or /ops watchdog on; disk red still holds\nran: sh x')
  assert.equal(done.state.watch.level, 'amber')
  assert.deepEqual(done.effects, [{ kind: 'poll', what: 'slow' }])
  // F270: F on Dashboard matches Health; other tabs still ignore it
  assert.ok(reduce({ ...s0, tab: 'dashboard' }, key('F')).effects.some(e => e.kind === 'run' && e.call === 'pending-machine'))
  assert.ok(!reduce(s0, key('F')).effects.some(e => e.kind === 'run' && e.call === 'pending-machine'))
})

test('F270: Dashboard pointer force-resume uses the force path', () => {
  const dash: State = { ...s0, tab: 'dashboard' }
  const forced = point(dash, { kind: 'force-resume' })
  assert.equal(forced.effects[0]?.kind === 'run' && (forced.effects[0] as { call: string }).call, 'pending-machine')
})

test('F87: muted, memory red does not hold, disk red does; memory green once unmutes; plain R unchanged', () => {
  const muted = onMachine(s0, MEM_RED + MUTED, 0)
  assert.equal(muted.state.watch.level, 'amber')
  assert.ok(muted.state.watch.reasons.includes('watchdog muted (forced 09:00Z)'))
  assert.equal(muted.effects.length, 0)
  const disk = onMachine(s0, RED.replace('MEM_FREE=9000000000', 'MEM_FREE=600000000') + MUTED, 0)
  assert.equal(disk.state.watch.level, 'red')
  assert.equal(disk.effects[0]?.kind === 'run' && disk.effects[0].call, 'relay-hold')
  const green = onMachine(muted.state, GREEN + MUTED, 0)
  const unmute = green.effects[0]!
  assert.ok(unmute.kind === 'mute' && unmute.then)
  assert.equal(unmute.text, '')
  assert.equal(green.state.machine?.mute, muted.state.machine?.mute)
  const denied = settle(unmute.then({ code: 1, out: '', err: 'EACCES', argv: [] })(green.state))
  assert.equal(denied.state.machine?.mute, muted.state.machine?.mute)
  assert.equal(denied.state.toast, 'watchdog unmute failed: EACCES')
  const saved = settle(unmute.then(ok(''))(green.state))
  assert.equal(saved.state.machine?.mute, undefined)
  assert.equal(saved.state.toast, 'watchdog unmuted - memory reads green; memory red holds again')
  // not muted: memory red holds, and R still refuses on it
  const red = onMachine(s0, MEM_RED, 0)
  assert.equal(red.effects[0]?.kind === 'run' && red.effects[0].call, 'relay-hold')
  const rr = reduce(red.state, key('R'))
  assert.ok(rr.effects[0]?.kind === 'run')
  assert.match(settle(rr.effects[0].then(ok(MEM_RED))(rr.state)).state.toast ?? '', /^still red: mem 0\.6 GB free \(below 1 GB\) - not released$/)
})

test('stale locks are listed in one note, replaced when they change, never deleted', () => {
  const kv = GREEN + 'LOCK=.skillator/x.lock|22|pid 7\n'
  const a = onMachine(s0, kv, 0).state
  assert.equal(a.watch.level, 'amber')
  assert.equal(a.notes.filter(n => n.startsWith('▲ 1 stale lock, not deleted:')).length, 1)
  assert.equal(onMachine(a, GREEN, 0).state.notes.some(n => n.includes('stale lock')), false)
})

test('usage: a changed level line asks relay to decide; same line asks nothing; the answer is kept', () => {
  const a = onUsage(s0, 'src=codex 5h=41 7d=55 ctx=- max=-\n', 0)
  assert.deepEqual([a.effects[0]?.call, a.effects[0]?.args], ['relay-decide', ['src=watch-cortana 5h=41 7d=55 ctx=- max=-']])
  assert.equal(a.state.usage?.five?.pct, 41); assert.equal(a.state.usage?.seven?.source, 'watch-cortana')
  assert.equal(onUsage(a.state, 'src=codex 5h=41 7d=55 ctx=- max=-\n', 1).effects.length, 0)
  const d = settle(a.effects[0]!.then(ok('RELEASE 41\n'))(a.state)).state
  assert.equal(d.usage?.decision, 'RELEASE 41')
  const failed = settle(a.effects[0]!.then({ code: 1, out: '', err: '', argv: [] })(a.state)).state
  assert.equal(failed.usage?.decision, null); assert.equal(failed.decidedLine, null)
  const none = onUsage(s0, 'src=none 5h=- 7d=- ctx=- max=-\n', 0)
  assert.deepEqual(none.effects[0]?.args, ['src=none 5h=- 7d=- ctx=- max=-'])
})

const LIST = 'RUN-0012  Ops everywhere                               0/2 done\n  owner: @asha\nRUN-0013  Other                                      1/3 done  (stage 2 open)\n'
const CHAIN = '## Chain\n### S1 - stage 1 - F1 Dark mode\ntickets: F1\n### S2 - stage 2 - F3 Chart\ntickets: F3\nafter: 1\n'

test('runs: onRuns sets the runs and the relay text; up/down move; Enter expands; e engages (F85: a confirm, then queue-run add)', () => {
  const s = onRuns(reduce(s0, key('8')).state, LIST, { 'RUN-0012': CHAIN })
  assert.equal(s.runs.length, 2); assert.equal(s.relay, 'RUN-0012 0/2'); assert.equal(s.runsSelected, 'RUN-0012')
  assert.equal(reduce(s, key('down')).state.runsSelected, 'RUN-0013')
  assert.equal(reduce(press(s, 'down'), key('up')).state.runsSelected, 'RUN-0012')
  assert.deepEqual(reduce(s, key('return')).state.openRunIds, ['RUN-0012'])
  const asked = reduce(s, key('e'))
  assert.deepEqual(asked.effects, [])                              // F85: the confirm first
  assert.deepEqual(asked.state.engage, { id: 'RUN-0012', text: continuePrompt('RUN-0012'), queue: true })
  assert.equal(reduce(asked.state, key('escape')).state.engage, null)
  const r = reduce(asked.state, key('return'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['relay-queue-add', ['RUN-0012']])
  const q = settle(r.effects[0]!.then(ok('queued RUN-0012'))(r.state))
  assert.ok(q.state.toast?.startsWith('✓ RUN-0012 queued - queued RUN-0012.'))
  assert.ok(q.state.toast?.includes(continuePrompt('RUN-0012')))
  assert.deepEqual(q.effects, [{ kind: 'poll', what: 'runs' }])
  assert.match(settle(r.effects[0]!.then({ code: 1, out: '', err: 'busy', argv: ['sh'] })(r.state)).state.toast ?? '', /^■ RUN-0012 not queued: busy/)
})
// F99: e on a finished run is refused - nothing left to drive.
test('runs: e on a finished run is refused with a toast, no confirm', () => {
  const s = onRuns(reduce(s0, key('8')).state, 'RUN-0012  two  0/2 done\nRUN-0011  done before  3/3 done\n', {})
  assert.deepEqual(s.runs.map(r => r.id), ['RUN-0012', 'RUN-0011'])
  const r = reduce(press(s, 'down'), key('e'))
  assert.equal(r.state.engage, null)
  assert.equal(r.state.toast, '■ RUN-0011 not engaged: all 3 stages landed - nothing left to drive')
})

// F76: the Runs tab holds a Runs and a Workflows section that open and close as F61's
// groups: up/down walk the headers and the rows of an open section, Enter on a header
// opens or closes it (a run hidden in it shows as its header selected), s on a header runs nothing.
test('F76: runs and workflows sections - both start open, Enter on a header closes it, the cursor walks headers', () => {
  const s = onRuns(reduce(s0, key('8')).state, LIST, { 'RUN-0012': CHAIN })
  assert.deepEqual(s.runsOpen, ['runs', 'workflows'])
  assert.equal(runsCursor(s), 'RUN-0012')
  assert.equal(runsCursor(press(s, 'up')), 'head:runs')
  assert.equal(runsCursor(press(s, 'up', 'up')), 'head:runs')
  assert.equal(runsCursor(press(s, 'down', 'down')), 'head:workflows')
  assert.equal(runsCursor(press(s, 'down', 'down', 'down')), 'head:norun')
  assert.equal(runsCursor(press(s, 'down', 'down', 'down', 'down')), 'head:agents')
  assert.equal(runsCursor(press(s, 'down', 'down', 'down', 'down', 'down')), 'head:commits')
  // Enter on the Runs header closes it; the cursor stays on the header; down goes to Workflows
  const shut = press(s, 'up', 'return')
  assert.deepEqual(shut.runsOpen, ['workflows'])
  assert.equal(runsCursor(shut), 'head:runs')
  assert.equal(runsCursor(press(shut, 'down')), 'head:workflows')
  assert.deepEqual(press(shut, 'return').runsOpen, ['workflows', 'runs'])
  // e on a header engages nothing
  const onHead = reduce(press(s, 'up'), key('e'))
  assert.equal(onHead.effects.length, 0); assert.ok(onHead.state.toast)
  // closed with a run selected: the header shows selected; opening lands back on the run
  const hid = { ...s, runsSelected: 'RUN-0013', runsOpen: ['workflows' as const] }
  assert.equal(runsCursor(hid), 'head:runs')
  assert.equal(runsCursor(press(hid, 'return')), 'RUN-0013')
  // the Workflows header
  const wf = press(s, 'down', 'down', 'return')
  assert.deepEqual(wf.runsOpen, ['runs'])
  assert.equal(runsCursor(wf), 'head:workflows')
  // a new list keeps a header selection
  assert.equal(onRuns(press(s, 'up'), LIST, {}).runsSelected, 'head:runs')
})

test('F200: assigning a priority previews one ticket before applying', () => {
  const opened = reduce({ ...s0, selected: 'F1', open: [' '] }, key('p'))
  assert.equal(opened.state.priorityEdit?.id, 'F1')
  assert.equal(opened.effects.length, 0)
  const choice = reduce(opened.state, key('5'))
  const preview = choice.effects[0]
  assert.ok(preview?.kind === 'run')
  assert.deepEqual(preview.args, ['--current-worktree', 'preview', 'P5', 'id=F1'])
  assert.equal(reduce(choice.state, key('return')).effects.length, 0)
  const token = 'a'.repeat(64)
  const ready = settle(preview.then(ok(`F1       Unranked -> P5   Dark mode\nPreview token: ${token}\n`))(choice.state)).state
  assert.equal(reduce(ready, key('escape')).state.priorityEdit, undefined)
  const confirmation = reduce(ready, key('return'))
  const apply = confirmation.effects[0]
  assert.ok(apply?.kind === 'run')
  assert.deepEqual(apply.args, ['--current-worktree', 'apply', token, 'P5', 'id=F1'])
  const rejected = settle(apply.then({ ...ok(''), code: 1, err: 'Board changed' })(confirmation.state))
  assert.equal(rejected.state.priorityEdit?.message, 'Board changed')
  assert.equal(reduce(rejected.state, key('return')).effects.length, 0)
  const saved = settle(apply.then(ok('Applied'))(confirmation.state))
  assert.deepEqual(saved.effects, [{ kind: 'poll', what: 'board' }])
  assert.equal(saved.state.priorityEdit, undefined)
})

test('F200: filtered Auto-assign confirms the same scope and requires a fresh preview after rejection', () => {
  const board = parseBoard(
    '- [ ] B1 — First [app: ops-board] [owner: @sher] [release: Next release]\n' +
    '- [ ] F1 — Second [app: ops-board] [owner: @sher] [release: Next release]',
    'T', 1, 1,
  )
  const opened = press({ ...s0, board }, '9', 'a')
  const all = reduce(opened, key('p')).effects[0]
  assert.ok(all?.kind === 'run')
  assert.deepEqual(all.args, ['--current-worktree', 'auto-preview'])
  let current = press(opened, 'return', 'down', 'return')
  assert.equal(current.autoPriority?.filters.app, 'ops-board')
  const fields = priorityFilterOptions(board)
  const choose = (field: string, value: string) => {
    current = point(current, { kind: 'priority-filter', index: fields.findIndex(option => option.key === field) }).state
    current = point(current, { kind: 'priority-option', value }).state
  }
  choose('owner', '@sher')
  choose('release', '-')
  choose('release', 'next release')
  const started = reduce(current, key('p'))
  const preview = started.effects[0]
  const selectors = ['app=ops-board', 'owner=@sher', 'release=next release']
  assert.ok(preview?.kind === 'run')
  assert.deepEqual(preview.args, ['--current-worktree', 'auto-preview', ...selectors])
  assert.equal(reduce(started.state, key('return')).effects.length, 0)
  const token = '7'.repeat(64)
  const out = `2 ticket(s) would change.\nP1: 0 · P2: 1 · P3: 1 · P4: 0 · P5: 0\nB1       Unranked -> P2   First\nF1       Unranked -> P3   Second\nPreview token: ${token}\n`
  const ready = settle(preview.then(ok(out))(started.state)).state
  assert.equal(reduce(ready, key('down')).state.autoPriority?.preview?.offset, 1)
  assert.equal(reduce(ready, key('escape')).state.autoPriority, undefined)
  const reopened = press(ready, 'e', 'return')
  assert.ok(reopened.autoPriority?.editing)
  assert.deepEqual(reopened.autoPriority.filters, current.autoPriority?.filters)
  assert.equal(press(reopened, 'escape').autoPriority?.option, undefined)
  const confirming = reduce(ready, key('return'))
  const apply = confirming.effects[0]
  assert.ok(apply?.kind === 'run')
  assert.deepEqual(apply.args, ['--current-worktree', 'auto-apply', token, ...selectors])
  const rejected = settle(apply.then({ ...ok(''), code: 1, err: 'Board changed' })(confirming.state)).state
  assert.equal(rejected.autoPriority?.message, 'Board changed')
  assert.equal(reduce(rejected, key('return')).effects.length, 0)
  const retry = reduce(rejected, key('a')).effects[0]
  assert.ok(retry?.kind === 'run')
  assert.deepEqual(retry.args, preview.args)
  const saved = settle(apply.then(ok('2 ticket(s) assigned a priority.'))(confirming.state))
  assert.equal(saved.state.autoPriority, undefined)
  assert.equal(saved.state.toast, '2 ticket(s) assigned a priority.')
  assert.deepEqual(saved.effects, [{ kind: 'poll', what: 'board' }])
})

test('tabs, filter mode, team view, refresh, quit', () => {
  assert.equal(reduce(s0, key('8')).state.tab, 'runs')
  const openedRuns = reduce(s0, key('8'))
  assert.deepEqual(openedRuns.effects.map(e => e.kind), ['poll', 'git-cache'])
  assert.equal(openedRuns.effects.some(e => e.kind === 'git' && ['fetch', 'pull', 'push'].includes(e.args[0] ?? '')), false)
  assert.equal(reduce(s0, key('3')).state.tab, 'health')
  assert.equal(reduce(press(s0, '3'), key('2')).state.tab, 'tickets')
  assert.equal(reduce(s0, key('tab')).state.tab, 'health')
  assert.equal(reduce(s0, key('tab', { shift: true })).state.tab, 'dashboard')
  assert.equal(reduce(press(s0, '4'), key('tab')).state.tab, 'explorer')  // F75: Explorer after Messages
  assert.equal(reduce(press(s0, '5'), key('tab')).state.tab, 'run')
  assert.equal(reduce(press(s0, '6'), key('tab')).state.tab, 'help')
  assert.equal(reduce(press(s0, '7'), key('tab')).state.tab, 'runs')
  assert.equal(reduce(press(s0, '7'), key('1')).state.tab, 'dashboard')
  assert.equal(reduce(s0, key('9')).state.tab, 'priorities')
  assert.equal(reduce(press(s0, '8'), key('tab')).state.tab, 'priorities')
  assert.equal(reduce(press(s0, '9'), key('tab')).state.tab, 'docs')
  assert.equal(reduce(press(s0, '0'), key('tab')).state.tab, 'peers')        // F277: Peers last, no digit
  assert.equal(reduce(reduce(press(s0, '0'), key('tab')).state, key('tab')).state.tab, 'dashboard')
  assert.equal(reduce(press(s0, '3'), key('tab')).state.tab, 'messages')

  const f = reduce(s0, key('f')).state
  assert.equal(f.filterField, 'app')
  assert.equal(reduce(f, key('right')).state.filterField, 'who')
  assert.equal(reduce(f, key('left')).state.filterField, 'mine')
  const who = reduce(press(f, 'right'), key('down')).state
  assert.equal(who.filter.who, '@asha')
  assert.equal(reduce(who, key('down')).state.filter.who, '@vidul')
  assert.equal(reduce(who, key('up')).state.filter.who, null)
  const mine = reduce(press(f, 'right', 'right'), key('down')).state
  assert.equal(mine.filter.mine, true); assert.equal(mine.filter.who, null)
  assert.deepEqual(buildModel(viewOf(mine)).rows.map(t => t.id), [])        // @vidul owns nothing
  const app = reduce(onBoard(f, parseBoard('- [ ] F1 — a [app: web]\n- [ ] F2 — b [app: cli]\n', 'T', 1, 1), team, null), key('down')).state
  assert.equal(app.filter.app, 'cli')
  const reset = reduce(app, key('v')).state
  assert.equal(reset.filterField, null)
  assert.equal(reset.filter.app, null)
  assert.equal(reset.selected, null)
  assert.equal(reduce(f, key('escape')).state.filterField, null)
  assert.equal(reduce(f, key('return')).state.filterField, null)

  const t = reduce(s0, key('t')).state
  assert.equal(t.showTeam, true)
  assert.equal(reduce(t, key('escape')).state.showTeam, false)
  assert.equal(reduce(t, key('t')).state.showTeam, false)
  assert.equal(reduce(t, key('a')).state.dialog, null)

  assert.deepEqual(reduce(s0, key('r')).effects, [{ kind: 'poll', what: 'board' }, { kind: 'poll', what: 'slow' }])
  assert.equal(reduce(s0, key('q')).effects[0]?.kind, 'quit')
  assert.equal(reduce(s0, key('q')).state.quit, true)
  assert.equal(reduce(s0, key('c', { ctrl: true })).effects[0]?.kind, 'quit')
  assert.equal(reduce(reduce(s0, key('a')).state, key('c', { ctrl: true })).effects[0]?.kind, 'quit')
})

test('reduce is pure: the input state is never changed', () => {
  const before = JSON.stringify(s0)
  for (const n of ['down', 'a', 'down', 'return', 'x', 'f', 'right', 'down', 't', '2', 'R', 'q']) reduce(s0, key(n))
  assert.equal(JSON.stringify(s0), before)
})

// --- T7a: team add / remove (ticket-meta team add|remove is the only writer of team.md) ---

const type = (s: State, text: string) => [...text].reduce((x, ch) => reduce(x, { name: ch.toLowerCase(), sequence: ch }).state, s)

test('+ add person from the dialog: validation, then meta-team-add, back on the dialog with the new handle', () => {
  let { state } = reduce(s0, key('a'))                                      // F3, starts on me (@vidul)
  assert.equal(state.dialog?.handle, '@vidul')
  state = reduce(reduce(state, key('down')).state, key('down')).state          // to "+ add person", and it stays
  assert.ok(dialogLines(state).includes('  › + add person'))
  assert.ok(dialogLines(state).includes('    @vidul'))
  state = reduce(state, key('return')).state
  assert.equal(state.person?.back, 'assign'); assert.equal(state.dialog?.id, 'F3')
  state = type(state, 'Zed')
  assert.equal(state.person?.handle, 'Zed')
  let r = reduce(state, key('return'))
  assert.equal(r.effects.length, 0); assert.equal(r.state.person?.result, 'emails: at least one (a@x, b@y)')
  state = reduce(reduce(r.state, key('tab')).state, key('tab')).state       // to Emails
  assert.equal(state.personField, 'emails')
  state = type(state, 'z@x')
  assert.equal(state.person?.emails, 'z@x'); assert.equal(state.person?.result, null)
  r = reduce(state, key('return'))
  assert.equal(r.effects[0]?.kind, 'run')
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-team-add', ['@zed', 'zed', 'z@x']])
  const step = settle(r.effects[0]!.then(ok('- @zed: z@x\n  name: zed\n', ['sh', 'tm', 'team', 'add']))(r.state))
  const after = step.state
  assert.equal(after.person, null); assert.equal(after.dialog?.handle, '@zed'); assert.match(after.toast ?? '', /✓ @zed added to \.skillator\/team\.md/)
  assert.match(after.toast ?? '', /\nran: sh tm team add$/)
  assert.ok(dialogLines(after).includes('  › @zed'))                         // listed before the poll re-reads the team
  assert.deepEqual(step.effects, [{ kind: 'poll', what: 'board' }])          // the team is read again
  const un = 'board-fresh: origin/main unchecked (x) - y'                      // A305
  assert.ok(settle(r.effects[0]!.then(ok('- @zed: z@x\n' + un + '\n'))(r.state)).state.toast?.includes('\n' + un))
  // the re-read team has @zed: the cursor stays on it
  const reread = onBoard(after, after.board!, [...team, { handle: '@zed', emails: ['z@x'], name: 'zed' }], '@vidul')
  assert.ok(dialogLines(reread).includes('  › @zed      zed'))
  assert.deepEqual([reduce(reread, key('return')).effects[0]!.call, reduce(reread, key('return')).effects[0]!.args], ['meta-assign', ['F3', '@zed']])
})

test('add person: a refusal keeps the form open with ticket-meta\'s stderr; Esc goes back where it came from', () => {
  let state = type(press(s0, 't', 'n'), 'asha')
  state = type(press(state, 'tab', 'tab'), 'a@x')
  const r = reduce(state, key('return'))
  assert.deepEqual(r.effects[0]!.kind === 'run' && r.effects[0]!.args, ['@asha', 'asha', 'a@x'])
  const refused = settle(r.effects[0]!.then({ code: 1, out: '', err: 'ticket-meta: @asha is already in /r/.skillator/team.md\n', argv: ['sh'] })(r.state))
  assert.equal(refused.state.person?.result, 'ticket-meta: @asha is already in /r/.skillator/team.md')
  assert.equal(refused.effects.length, 0)
  const slow = settle(r.effects[0]!.then({ code: -1, out: '', err: 'timed out after 30 s', argv: ['sh'] })(r.state)).state
  assert.equal(slow.person?.result, 'ticket-meta did not finish in 30 s')
  const back = reduce(refused.state, key('escape')).state
  assert.equal(back.person, null); assert.equal(back.showTeam, true); assert.equal(back.dialog, null)
  // from the dialog, Esc returns to the dialog
  const fromDialog = press(s0, 'a', 'down', 'return')
  assert.equal(fromDialog.person?.back, 'assign')
  const d = reduce(fromDialog, key('escape')).state
  assert.equal(d.person, null); assert.equal(d.dialog?.id, 'F3')
  // the form owns the keys: q, 1, t type, never quit or switch
  const typed = type(press(s0, 't', 'n'), 'q1t')
  assert.equal(typed.person?.handle, 'q1t'); assert.equal(typed.quit, false); assert.equal(typed.tab, 'tickets')
  assert.equal(reduce(typed, key('backspace')).state.person?.handle, 'q1')
  assert.equal(reduce(typed, key('tab', { shift: true })).state.personField, 'emails')
  // A146: ctrl+c in a form with typed text cancels the form first; the board stays
  const cc = reduce(typed, key('c', { ctrl: true }))
  assert.equal(cc.state.quit, false); assert.deepEqual(cc.effects, [])
  assert.equal(cc.state.person, null); assert.equal(cc.state.showTeam, true)
  assert.equal(reduce(cc.state, key('c', { ctrl: true })).effects[0]?.kind, 'quit')   // a second one quits
  const ccDialog = reduce(type(press(s0, 'a', 'down', 'return'), 'z'), key('c', { ctrl: true }))
  assert.equal(ccDialog.state.quit, false); assert.equal(ccDialog.state.person, null); assert.equal(ccDialog.state.dialog?.id, 'F3')
  // an empty form holds nothing to lose: ctrl+c quits as anywhere else
  assert.equal(reduce(press(s0, 't', 'n'), key('c', { ctrl: true })).effects[0]?.kind, 'quit')
  // q from the Team view closes the board (its footer says so - draw.test)
  assert.equal(reduce(press(s0, 't'), key('q')).effects[0]?.kind, 'quit')
  // Name: given, it is passed as typed (trimmed)
  const named = type(press(type(press(type(press(s0, 't', 'n'), '@Ravi'), 'tab'), ' Ravi Menon '), 'tab'), 'r@x, r2@y')
  const nr = reduce(named, key('return'))
  assert.deepEqual(nr.effects[0]!.kind === 'run' && nr.effects[0]!.args, ['@ravi', 'Ravi Menon', 'r@x,r2@y'])
  assert.ok(formLines(named).includes('  Runs    ticket-meta team add @ravi "Ravi Menon" r@x,r2@y'))
})

test('team view: n opens the form (back=team); del asks, y removes, n keeps', () => {
  let { state } = reduce(s0, key('t'))
  assert.equal(reduce(state, key('n')).state.person?.back, 'team')
  assert.equal(reduce(state, key('down')).state.teamSelected, '@vidul')
  assert.equal(reduce(press(state, 'down', 'down'), key('up')).state.teamSelected, '@asha')
  state = reduce(state, key('delete')).state
  assert.equal(state.teamConfirm, '@asha')
  assert.equal(reduce(state, key('n')).state.teamConfirm, null)
  assert.equal(reduce(state, key('escape')).state.teamConfirm, null)
  assert.equal(reduce(state, key('q')).state.quit, false)                     // asking: only y / n / esc
  const r = reduce(state, key('y'))
  assert.equal(r.state.teamConfirm, null)
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-team-remove', ['@asha']])
  const done = settle(r.effects[0]!.then(ok('removed: @asha\nwarning: @asha is still named on open tickets: F1, F3 - reassign them\n', ['sh', 'tm']))(r.state))
  assert.equal(done.state.toast, '✓ @asha removed from .skillator/team.md\nwarning: @asha is still named on open tickets: F1, F3 - reassign them\nran: sh tm')
  assert.deepEqual(done.effects, [{ kind: 'poll', what: 'board' }])
  const no = settle(r.effects[0]!.then({ code: 1, out: '', err: 'ticket-meta: @asha is not in x', argv: ['sh'] })(r.state)).state
  assert.match(no.toast ?? '', /^✗ ticket-meta team remove @asha refused: ticket-meta: @asha is not in x\nran: sh$/)
  // backspace (a Mac's delete key) asks too; the selected member is the one asked about
  assert.equal(reduce(press(s0, 't', 'down'), key('backspace')).state.teamConfirm, '@vidul')
  // no team: nothing to remove
  const empty = reduce(onBoard(initial(80, 24, 0), s0.board!, [], null), key('t')).state
  assert.equal(reduce(empty, key('delete')).state.teamConfirm, null)
})

// F80: l makes the selected person lead - ticket-meta team lead, the only writer; its refusal is the toast.
test('F80 team view: l makes the selected person lead through ticket-meta; a refusal is the toast', () => {
  const r = reduce(press(s0, 't', 'down'), key('l'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-team-lead', ['@vidul']])
  const done = settle(r.effects[0]!.then(ok('lead: @vidul\n', ['sh', 'tm']))(r.state))
  assert.equal(done.state.toast, '✓ @vidul is the lead\nran: sh tm')
  assert.deepEqual(done.effects, [{ kind: 'poll', what: 'board' }])
  const no = settle(r.effects[0]!.then({ code: 1, out: '', err: 'ticket-meta: only the lead @asha may hand the lead over or clear it (you: @vidul)', argv: ['sh'] })(r.state)).state
  assert.match(no.toast ?? '', /^✗ ticket-meta team lead @vidul refused: ticket-meta: only the lead @asha may hand the lead over or clear it \(you: @vidul\)\nran: sh$/)
  assert.equal(reduce(onBoard(initial(80, 24, 0), s0.board!, [], null), key('t')).state.showTeam, true)
  assert.equal(reduce(reduce(onBoard(initial(80, 24, 0), s0.board!, [], null), key('t')).state, key('l')).effects.length, 0)
})

// F81: c - ticket-meta reconcile's proposals in a box; accept all / pick / none, each
// accepted row through its ticket-meta subcommand, a refusal in the toast, the board re-read.
const PROPOSALS = 'F1 [ ] -> [~]  2 commits name it, newest abc1234\nF3 [?] -> [?]  evidence unclear: x\nF9 [!] -> [ ]  blocked on F4, now done\n'
test('F81 c opens the reconcile box from ticket-meta reconcile; nothing to change or a refusal is a toast', () => {
  const r = reduce(s0, key('c'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-reconcile', []])
  const s = settle(r.effects[0]!.then(ok(PROPOSALS))(r.state)).state
  assert.deepEqual(s.reconcile?.picked, [])
  assert.equal(s.reconcile?.index, 0)
  assert.deepEqual(reconcileLines(s), ['Reconcile tickets - 2 to change',
    '› [ ] F1  pending → in progress  2 commits name it, newest abc1234',
    '      F3  decide stays - evidence unclear: x',
    '  [ ] F9  blocked → pending  blocked on F4, now done'])
  assert.equal(settle(r.effects[0]!.then(ok('no change: nothing to reconcile\n'))(r.state)).state.toast, 'reconcile - every [!] [ ] [~] row matches its evidence')
  const no = settle(r.effects[0]!.then({ code: 1, out: '', err: 'ticket-meta: no TICKETS.md at /r', argv: ['sh'] })(r.state)).state
  assert.equal(no.toast, '✗ ticket-meta reconcile refused: ticket-meta: no TICKETS.md at /r')
  assert.equal(no.reconcile, null)
})

test('A280 reconcile on a slow computer: c says it is checking, a second c starts nothing, a late answer never opens over other work', () => {
  const r = reduce(s0, key('c'))
  assert.equal(r.state.toast, 'Checking the board against its evidence…')
  const again = reduce(r.state, key('c'))
  assert.deepEqual([again.effects, again.state.toast], [[], 'ops board: still working - one moment'])
  const late = (s: State) => settle(r.effects[0]!.then(ok(PROPOSALS))(s)).state
  const ready = 'reconcile: 2 tickets to change - press c on Tickets to see them'
  for (const s of [press(r.state, 'a'), press(r.state, '1'), press(r.state, 'd'), press(r.state, 'f'), press(r.state, 't')]) {
    const x = late(s)
    assert.deepEqual([x.reconcile, x.toast, x.reconcileBusy], [null, ready, false])
    assert.deepEqual([x.dialog, x.tab, x.decide, x.filterField], [s.dialog, s.tab, s.decide, s.filterField])
  }
  assert.notEqual(late(press(r.state, 'down')).reconcile, null)          // a move on Tickets is not other work
  const no = settle(r.effects[0]!.then({ code: -1, out: '', err: 'timed out', argv: ['sh'] })(r.state)).state
  assert.equal(reduce(no, key('c')).effects.length, 1)                   // after a refusal c works again
})

test('A290 reconcile: opened late, an a meant for assign writes nothing; one Reconcile at a time; only "stays" rows open no box', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const c = reduce(s0, key('c'))
  t.mock.timers.setTime(1_060_000)
  const open = settle(c.effects[0]!.then(ok(PROPOSALS))(c.state)).state
  const early = reduce(open, key('a'))
  assert.deepEqual([early.effects, early.state.reconcile], [[], open.reconcile])
  assert.match(early.state.toast ?? '', /opened just now - nothing written/)
  t.mock.timers.setTime(1_062_000)
  const go = reduce(early.state, key('a'))
  assert.equal(go.effects.length, 3)
  assert.deepEqual(reduce(go.state, key('c')).effects, [])                 // its writes still run
  let x = go.state
  for (const e of go.effects.slice(0, 2)) x = settle((e as { then: (y: unknown) => (z: State) => State }).then(ok('done'))({ ...x, toast: 'another toast' })).state
  assert.equal(x.toast?.split('\n').length, 3)                             // both results, over a toast between them
  assert.equal(reduce(x, key('c')).effects.length, 1)
  const stays = settle(c.effects[0]!.then(ok("B9 [!] -> [!]  evidence unclear: x\n"))({ ...c.state, tab: 'health' })).state
  assert.deepEqual([stays.reconcile, stays.toast], [null, 'reconcile - nothing to change\nB9 stays - evidence unclear: x'])
})

test('A290: with mine on, Down in who starts from my own handle; two spellings of one handle are one entry', () => {
  const s = reduce({ ...onBoard(initial(80, 24, 0), parseBoard('- [ ] F1 — a\n', 'T', 1, 1), [team[0]!, { handle: '@Asha', emails: ['b@x'] }, team[1]!, { handle: '@zoe', emails: ['z@x'] }], '@vidul'), open: ALL }, key('f')).state
  const who = { ...reduce(s, key('right')).state, filter: { ...s.filter, mine: true } }
  assert.equal(reduce(who, key('down')).state.filter.who, '@zoe')
  assert.equal(reduce(who, key('up')).state.filter.who, '@asha')
})

test('A290: an app named twice or with an invisible letter is one app; a title with U+2028 is still a ticket', () => {
  const b = parseBoard('- [ ] F1 — a [app: web, web]\n- [ ] F2 — b\u2028c [app: we\u034fb\ufe0f, \u3164, \u2800]\n', 'T', 1, 1)
  assert.deepEqual(b.tickets.map(t => [t.id, t.title, t.apps]), [['F1', 'a', ['web']], ['F2', 'b c', ['web']]])
  assert.match(b.tickets[1]!.line, /b\u2028c/)                            // ticket-meta compares the row as the file has it
})

test('F81 reconcile: a accepts all - each row its subcommand, the toast says each, then the board is read', () => {
  const r0 = reduce(s0, key('c'))
  const s = settle(r0.effects[0]!.then(ok(PROPOSALS))(r0.state)).state
  const r = reduce(s, key('a'))
  assert.equal(r.state.reconcile, null)
  assert.deepEqual(r.effects.map(e => (e.kind === 'run' ? [e.call, e.args] : e)), [['meta-start', ['F1']], ['meta-unblock', ['F9']], { kind: 'poll', what: 'board' }])
  let x = r.state
  x = settle((r.effects[0] as { then: (y: unknown) => (z: State) => State }).then(ok('- [~] F1'))(x)).state
  x = settle((r.effects[1] as { then: (y: unknown) => (z: State) => State }).then({ code: 1, out: '', err: 'ticket-meta: F9 is [ ], not [!] - nothing to change', argv: ['sh'] })(x)).state
  assert.equal(x.toast, '✗ reconcile: 1 of 2 applied\n✓ F1 now in progress\n✗ F9 refused: ticket-meta: F9 is [ ], not [!] - nothing to change')
})

test('A305 reconcile: a row applied without a check for updates says so', () => {
  const r0 = reduce(s0, key('c'))
  const r = reduce(settle(r0.effects[0]!.then(ok(PROPOSALS))(r0.state)).state, key('a'))
  const un = 'board-fresh: origin/main unchecked (x) - the board is written as it is'
  const x = settle((r.effects[0] as { then: (y: unknown) => (z: State) => State }).then(ok('- [~] F1\n' + un + '\n'))(r.state)).state
  assert.equal(x.toast, '✗ reconcile: 1 of 2 applied\n✓ F1 now in progress\n' + un)
})

test('F81 reconcile: space picks, enter applies only the picked; a kept row is never picked; esc is none', () => {
  const r0 = reduce(s0, key('c'))
  const s = settle(r0.effects[0]!.then(ok(PROPOSALS))(r0.state)).state
  assert.deepEqual(press(s, 'down', 'space').reconcile?.picked, [])          // F3: evidence unclear
  const picked = press(s, 'down', 'down', 'space')
  assert.deepEqual(picked.reconcile?.picked, ['F9'])
  assert.deepEqual(press(picked, 'space').reconcile?.picked, [])
  const r = reduce(picked, key('return'))
  assert.deepEqual(r.effects.map(e => (e.kind === 'run' ? [e.call, e.args] : e.kind)), [['meta-unblock', ['F9']], 'poll'])
  assert.equal(reduce(s, key('return')).state.toast, 'nothing picked - space picks a row, a accepts all')
  assert.equal(reduce(s, key('return')).state.reconcile !== null, true)
  const none = reduce(s, key('escape'))
  assert.equal(none.state.reconcile, null)
  assert.deepEqual(none.effects, [])
  assert.equal(reduce(s, key('1')).state.reconcile !== null, true)          // the box holds the keys
})

test('F81 review: a proposal with no writer ([x], [>]) is never applied', () => {
  const r0 = reduce(s0, key('c'))
  const s = settle(r0.effects[0]!.then(ok('F1 [ ] -> [x]  done\nF3 [?] -> [>]  later\n'))(r0.state)).state
  assert.deepEqual(reduce(s, key('a')).effects.filter(e => e.kind === 'run'), [])
})

test('a bad handle never runs', () => {
  let { state } = reduce(reduce(s0, key('t')).state, key('n'))
  for (const ch of 'A B') state = reduce(state, { name: ch, sequence: ch }).state
  const r = reduce(reduce(reduce(state, key('tab')).state, key('tab')).state, { name: 'x', sequence: 'x' })
  const c = reduce(r.state, key('return'))
  assert.equal(c.effects.length, 0); assert.equal(c.state.person?.result, 'handle: lower-case a-z 0-9 _ - after the @')
})

test('personArgs / personError: as the mod\'s addArgs and its check', () => {
  const p = (handle: string, name: string, emails: string) => ({ handle, name, emails, result: null, back: 'team' as const })
  assert.deepEqual(personArgs(p(' @@Asha ', '', 'a@x; b@y  c@z')), ['@asha', 'asha', 'a@x,b@y,c@z'])
  assert.equal(personError(p('asha', '', 'a@x')), null)
  assert.equal(personError(p('', '', 'a@x')), 'handle: lower-case a-z 0-9 _ - after the @')
  assert.equal(personError(p('a.b', '', 'a@x')), 'handle: lower-case a-z 0-9 _ - after the @')
  assert.equal(personError(p('ab', 'x', ' , ')), 'emails: at least one (a@x, b@y)')
})

test('no team file: the dialog offers only + add person, the first add creates the file', () => {
  const s = reduce({ ...onBoard(initial(80, 24, 0), s0.board!, [], null), open: ALL, selected: 'F3' }, key('a')).state
  assert.equal(s.dialog?.handle, null)
  const ls = dialogLines(s)
  assert.ok(ls.includes('  no .skillator/team.md yet - + add person creates it'), ls.join('\n'))
  assert.ok(ls.includes('  › + add person'))
  const f = reduce(s, key('return')).state
  assert.equal(f.person?.back, 'assign')
  assert.equal(reduce(s, key('n')).state.person?.back, 'assign')         // n on + add person, too
})

// ---- F61: collapsible status groups ----

const fresh = onBoard(initial(80, 24, 0), parseBoard(BOARD, 'T', 1, 1), team, '@vidul')

test('F61: every group starts collapsed - headers only, the first one selected; counts are every ticket the filter shows', () => {
  assert.deepEqual(fresh.open, [])
  const m = buildModel(viewOf(fresh))
  assert.deepEqual(m.items, ['head:assigned', 'head:decide', 'head:?', 'head: '])
  assert.deepEqual(m.rows, [])
  assert.equal(m.selected, 'head:?')
  assert.deepEqual(m.groups.map(g => [g.box, g.tickets.length, g.open]), [['?', 1, false], [' ', 1, false]])
  assert.equal(reduce(fresh, key('down')).state.selected, 'head: ')
  assert.equal(press(fresh, 'down', 'down').selected, 'head: ')        // the end
  assert.equal(press(fresh, 'down', 'up').selected, 'head:?')
})

test('F61: Enter on a header opens and closes it; the selection stays on the header; Enter on a row still shows its line', () => {
  const o = reduce(fresh, key('return')).state
  assert.deepEqual(o.open, ['?'])
  assert.equal(o.selected, 'head:?')
  assert.equal(o.expanded, null)
  assert.deepEqual(buildModel(viewOf(o)).items, ['head:assigned', 'head:decide', 'head:?', 'F3', 'head: '])
  const row = press(o, 'down', 'return')
  assert.equal(row.selected, 'F3'); assert.equal(row.expanded, 'F3'); assert.deepEqual(row.open, ['?'])
  assert.deepEqual(press(o, 'return').open, [])
  // the open set is kept across board reloads (session state); B44: coming back from another tab collapses it
  assert.deepEqual(onBoard(o, parseBoard(BOARD, 'T', 2, 2), team, '@vidul').open, ['?'])
  assert.deepEqual(press(o, '8', '2').open, [])
})

test('F61: a / d / D on a header ask for a ticket; on a row they work as before', () => {
  // F77/F174: a on a header opens the assign dialog on an empty Ticket field; d opens the Decide chooser on an empty Ticket field
  const ra = reduce(fresh, key('a')).state
  assert.equal(ra.toast, null); assert.equal(ra.dialog?.id, ''); assert.equal(ra.dialogField, 'ticket')
  const rd = reduce(fresh, key('d')).state
  assert.equal(rd.toast, null); assert.equal(rd.decide?.id, ''); assert.equal(rd.decide?.field, 'ticket')
  const D = reduce(fresh, key('D'))
  assert.equal(D.effects.length, 0); assert.ok(D.state.toast)
  const onRow = press(fresh, 'return', 'down')
  assert.equal(reduce(onRow, key('d')).state.decide?.id, 'F3')
  assert.equal(press(onRow, 'd', 'a').dialog?.id, 'F3')
  assert.deepEqual(reduce(onRow, key('D')).effects.map(e => e.kind === 'run' ? e.call : e.kind), ['meta-decided'])
})

test('F61: the selected ticket in a group that closes shows as its header; reopening lands back on it', () => {
  const onF3 = press(fresh, 'return', 'down')
  const closed = { ...onF3, open: [] as Box[] }
  assert.equal(buildModel(viewOf(closed)).selected, 'head:?')
  assert.equal(closed.selected, 'F3')
  assert.equal(buildModel(viewOf({ ...closed, open: ['?'] as Box[] })).selected, 'F3')
  // from the header shown selected, down moves on from the header
  assert.equal(reduce(closed, key('down')).state.selected, 'head: ')
  // Enter on that header opens the group and lands back on the ticket
  const back = reduce(closed, key('return')).state
  assert.deepEqual(back.open, ['?']); assert.equal(buildModel(viewOf(back)).selected, 'F3')
  // a header Enter closes (the selection on it) stays on the header when opened again
  const shut = press(fresh, 'return', 'return', 'return')
  assert.equal(shut.selected, 'head:?'); assert.deepEqual(shut.open, ['?'])
})

test('F61: a filter keeps matching groups with their filtered counts; x adds Done and Cancelled collapsed', () => {
  const asha = { ...fresh, filter: { ...fresh.filter, who: '@asha' } }
  assert.deepEqual(buildModel(viewOf(asha)).groups.map(g => [g.box, g.tickets.length]), [['?', 1], [' ', 1]])
  const vidul = { ...fresh, filter: { ...fresh.filter, mine: true } }
  assert.deepEqual(buildModel(viewOf(vidul)).items, ['head:assigned', 'head:decide'])
  const done = reduce(fresh, key('x')).state
  assert.deepEqual(buildModel(viewOf(done)).items, ['head:assigned', 'head:decide', 'head:?', 'head: ', 'head:x'])
})

// F77: the ticket chosen by number in the dialog - selected, unselected, unknown, changed.
const typing = (st: State, text: string) => [...text].reduce((x, ch) => reduce(x, key(ch, { sequence: ch })).state, st)
test('F77: a ticket selected - the Ticket field is prefilled, the cursor on the people; tab reaches the field', () => {
  const d = reduce(s0, key('a')).state                              // F3 selected
  assert.equal(d.dialog?.id, 'F3'); assert.equal(d.dialogField, 'who')
  assert.equal(dialogLines(d)[1], '  Ticket  F3 · [?] decide · Pick chart')
  const onField = reduce(d, key('tab')).state
  assert.equal(onField.dialogField, 'ticket')
  assert.equal(dialogLines(onField)[1], '  Ticket  F3_ · [?] decide · Pick chart')
  assert.equal(reduce(onField, key('tab')).state.dialogField, 'who')
})
test('F77: no ticket selected - the dialog opens on an empty Ticket field; f1 resolves, Enter runs on F1', () => {
  const fresh0: State = { ...s0, selected: 'head:?' }
  let d = reduce(fresh0, key('a')).state
  assert.equal(d.toast, null); assert.equal(d.dialog?.id, ''); assert.equal(d.dialogField, 'ticket')
  assert.equal(dialogLines(d)[0], 'Assign a ticket')
  assert.equal(dialogLines(d)[1], '  Ticket  _ · type a ticket ID, e.g. F12')
  assert.ok(!dialogLines(d).some(l => l.startsWith('  Change')))
  assert.equal(reduce(d, key('return')).effects.length, 0)          // Assign waits for a ticket
  d = typing(d, 'fd1')                                               // a / d / j are text in the field, not keys
  assert.equal(d.dialog?.kind, 'owner'); assert.equal(d.dialog?.id, 'fd1')
  d = reduce(reduce(d, key('backspace')).state, key('backspace')).state
  d = typing(d, '1')
  assert.equal(d.dialog?.id, 'f1')
  assert.equal(dialogLines(d)[0], 'Assign F1')
  assert.equal(dialogLines(d)[1], '  Ticket  f1_ · [ ] pending · Dark mode')
  assert.ok(dialogLines(d).includes('  Runs    ticket-meta assign F1 @vidul'))
  const r = reduce(d, key('return'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-assign', ['F1', '@vidul']])
  assert.match(settle(r.effects[0]!.then(ok(''))(r.state)).state.toast ?? '', /^✓ F1 assigned to @vidul, still pending: Dark mode/)
})
test('F77: an unknown ID says no such ticket and Enter runs nothing', () => {
  const c = typing(reduce({ ...s0, selected: 'head:?' }, key('d')).state, 'F99')
  assert.equal(decideLines(c)[0], 'Decide a ticket')
  assert.equal(decideLines(c)[1], '  Ticket  F99_ · no such ticket')
  const rc = reduce(c, key('return'))
  assert.equal(rc.effects.length, 0); assert.equal(rc.state.decide?.result, 'no such ticket')
  const d = typing(press({ ...s0, selected: 'head:?' }, 'a', 'tab', 'd', 'tab'), 'F99')
  assert.equal(dialogLines(d)[0], 'Assign a ticket for a decision')
  assert.equal(dialogLines(d)[1], '  Ticket  F99_ · no such ticket')
  assert.ok(dialogLines(d).includes('  Runs    ticket-meta decide <ID> @vidul'))
  const r = reduce(d, key('return'))
  assert.equal(r.effects.length, 0); assert.equal(r.state.dialog?.result, 'no such ticket')
})
test('F77: a changed ID moves the dialog to that ticket; Enter runs on the new one', () => {
  let d = press(s0, 'd', 'a')                                        // F3 selected -> Decide chooser -> (a) Assign a decider
  d = reduce(d, key('tab')).state
  d = reduce(reduce(d, key('backspace')).state, key('backspace')).state
  d = typing(d, 'f1')
  assert.equal(dialogLines(d)[0], 'Assign F1 for a decision')
  assert.ok(dialogLines(d).includes('  Change  [ ] pending → [?] decide, decide @asha'))
  d = reduce(d, key('tab')).state
  const r = reduce(d, key('return'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-decide', ['F1', '@asha']])
})

// F85: the ops app shows a run's mode, its script's phases and the next one; e engages
// it - having no session, Enter prints the exact command to paste; another live driver
// refuses. Fixture run text and script only.
test('F85: a workflow run - mode, phases, next phase; e then Enter prints /skillator:gauntlet-run; a live driver refuses', async () => {
  const { engageLines } = await import('../state')
  const { frameSegs } = await import('../draw')
  const SEP = '     '
  const run20 = (driver: string) => ['# Resuming .skillator/run-0020-m.md', '',
    '## Stages', '| # | stage | state | owner | heartbeat | landed |', '|---|---|---|---|---|---|',
    '| 136 | AAA8 A155 yoda | x | w | - | a |', '| 137 | AAA9 B10 muse |   | - | - | - |', '',
    '## Chain', `driver: ${driver}${SEP}hold: -${SEP}mode: workflow`,
    '### AAA8 - stage 136 - A155 yoda', 'tickets: A155', '### AAA9 - stage 137 - B10 muse', 'tickets: B10', ''].join('\n')
  const script = 'const PLAN = {\n  "phases": [\n    [ { "stage": 136, "ticket": "A155" } ],\n    [ { "stage": 137, "ticket": "B10" } ]\n  ]\n}\n'
  const list = 'RUN-0020  marathon  1/2 done\n'
  const s = onRuns(reduce(s0, key('8')).state, list, { 'RUN-0020': run20('-') }, { 'RUN-0020': script })
  assert.deepEqual(s.runs[0]!.phases, [[{ n: 136, ticket: 'A155' }], [{ n: 137, ticket: 'B10' }]])
  const open = reduce(s, key('return')).state
  const staged = reduce({ ...open, runsSelected: 'stage:RUN-0020:137' }, key('return')).state
  const txt = frameSegs({ ...staged, rows: 40 }).map(l => l.map(x => x.text).join(''))
  assert.ok(txt.some(l => /RUN-0020  marathon.*1\/2 done/.test(l)), txt.join('\n'))
  assert.ok(txt.some(l => l.includes('phase 2') && l.includes('← next')), txt.join('\n'))
  const asked = reduce(open, key('e')).state
  assert.deepEqual(engageLines(asked), ['Engage RUN-0020?', 'Paste    /skillator:gauntlet-run RUN-0020'])
  assert.ok(frameSegs({ ...asked, rows: 40 }).some(l => l.map(x => x.text).join('').includes('Engage RUN-0020?')))
  const go = reduce(asked, key('return'))
  assert.deepEqual(go.effects, [])                                  // nothing queued for a script run
  assert.equal(go.state.toast, 'Paste into your CLI:\n/skillator:gauntlet-run RUN-0020')
  assert.equal(go.state.engage, null)
  // another driver's stamp 5 minutes old: refused, naming it, no confirm
  const now = Date.parse('2026-10-18T12:00:00Z')
  const live = onRuns({ ...reduce(s0, key('8')).state, now }, list, { 'RUN-0020': run20('@cc-live 2026-10-18T11:55Z') }, { 'RUN-0020': script })
  const refused = reduce(live, key('e')).state
  assert.equal(refused.engage, null)
  assert.equal(refused.toast, '■ RUN-0020 not engaged: driven by @cc-live (heartbeat 5m ago, stale at 20m) - never two drivers')
  // a stamp not in relay's shape fails closed
  const odd = onRuns({ ...reduce(s0, key('8')).state, now }, list, { 'RUN-0020': run20('@cc-odd 2026-10-18T11:55:30Z') }, { 'RUN-0020': script })
  assert.equal(reduce(odd, key('e')).state.toast, '■ RUN-0020 not engaged: driven by @cc-odd (heartbeat unreadable: 2026-10-18T11:55:30Z) - never two drivers')
  // a stale one (45 minutes) engages
  const stale = onRuns({ ...reduce(s0, key('8')).state, now }, list, { 'RUN-0020': run20('@cc-old 2026-10-18T11:15Z') }, { 'RUN-0020': script })
  assert.equal(reduce(stale, key('e')).state.engage?.text, '/skillator:gauntlet-run RUN-0020')
})

test('B20: r key triggers poll effects and sets reload toast; onBoard reconciles selected/expanded', () => {
  const r = reduce(s0, key('r'))
  assert.equal(r.state.toast, '↻ TICKETS.md reloaded')
  assert.deepEqual(r.effects, [{ kind: 'poll', what: 'board' }, { kind: 'poll', what: 'slow' }])

  const b1 = parseBoard('- [ ] F1 — a\n- [ ] F2 — b\n', 'T', 0, 0)
  const st1 = onBoard({ ...s0, open: [' '], selected: 'F1' }, b1, [], null)
  assert.equal(st1.selected, 'F1')

  const b2 = parseBoard('- [ ] F3 — c\n', 'T', 0, 0)
  const st2 = onBoard({ ...st1, selected: 'F2', expanded: 'F2' }, b2, [], null)
  assert.equal(st2.selected, 'head: ')
  assert.equal(st2.expanded, null)
})

// F128: Ops board Tickets: collapsible Assigned and Decide sections
test('F128: Assigned (N) and Decide (N) sections personalized to active user', () => {
  const b = parseBoard(
    '- [ ] F1 — Dark mode [owner: @asha]\n- [?] F3 — Pick chart [decide: @asha]\n- [ ] F5 — Other task [owner: @vidul]\n',
    'T', 1, 1
  )
  const tm = [{ handle: '@asha', emails: [] }, { handle: '@vidul', emails: [] }]
  const sAsha = onBoard(initial(80, 24, 0), b, tm, '@asha')
  const itemsAsha = buildModel(viewOf({ ...sAsha, open: ['unfold:assigned', 'unfold:decide'] })).items
  assert.equal(itemsAsha[0], 'head:assigned')
  assert.equal(itemsAsha[1], 'assigned:F1')
  assert.equal(itemsAsha[2], 'head:decide')
  assert.equal(itemsAsha[3], 'decide:F3')

  const sVidul = onBoard(initial(80, 24, 0), b, tm, '@vidul')
  const itemsVidul = buildModel(viewOf({ ...sVidul, open: ['unfold:assigned', 'unfold:decide'] })).items
  assert.equal(itemsVidul[0], 'head:assigned')
  assert.equal(itemsVidul[1], 'assigned:F5')
  assert.equal(itemsVidul[2], 'head:decide')
  assert.equal(itemsVidul[3], 'head:?')
})

test('F128: Enter, Space, and mouse click toggle expansion/folding of Assigned and Decide', () => {
  const b = parseBoard(
    '- [ ] F1 — Dark mode [owner: @asha]\n- [?] F3 — Pick chart [decide: @asha]\n',
    'T', 1, 1
  )
  const tm = [{ handle: '@asha', emails: [] }]
  let s = onBoard(initial(80, 24, 0), b, tm, '@asha')
  s.selected = 'head:assigned'
  assert.ok(!isUserSectionOpen(s.open, 'assigned'))   // F180: starts collapsed

  // Enter opens it
  s = reduce(s, key('return')).state
  assert.ok(isUserSectionOpen(s.open, 'assigned'))
  let items = buildModel(viewOf(s)).items
  assert.ok(items.includes('assigned:F1'))

  // Space folds it again
  s = reduce(s, key('space')).state
  assert.ok(!isUserSectionOpen(s.open, 'assigned'))
  items = buildModel(viewOf(s)).items
  assert.ok(!items.includes('assigned:F1'))

  // Mouse click via point opens decide
  s.selected = 'head:decide'
  assert.ok(!isUserSectionOpen(s.open, 'decide'))
  s = point(s, { kind: 'row', area: 'tickets', id: 'head:decide' }).state
  assert.ok(isUserSectionOpen(s.open, 'decide'))
  assert.ok(buildModel(viewOf(s)).items.includes('decide:F3'))

  // Click again folds decide
  s = point(s, { kind: 'row', area: 'tickets', id: 'head:decide' }).state
  assert.ok(!isUserSectionOpen(s.open, 'decide'))
  assert.ok(!buildModel(viewOf(s)).items.includes('decide:F3'))
})

test('F128: dynamically adapts when switching users in Team view (t)', () => {
  const b = parseBoard(
    '- [ ] F1 — Dark mode [owner: @asha]\n- [?] F3 — Pick chart [decide: @vidul]\n',
    'T', 1, 1
  )
  const tm = [{ handle: '@asha', emails: [] }, { handle: '@vidul', emails: [] }]
  let s = onBoard(initial(80, 24, 0), b, tm, '@asha')
  s = { ...s, open: ['unfold:assigned', 'unfold:decide'] as any }   // F180: opened, as the person would
  assert.equal(activeUser(s), '@asha')
  assert.ok(buildModel(viewOf(s)).items.includes('assigned:F1'))
  assert.ok(!buildModel(viewOf(s)).items.includes('decide:F3'))

  // Open team view with 't'
  s = reduce(s, key('t')).state
  assert.equal(s.showTeam, true)

  // Navigate to @vidul and press Enter to select
  s = reduce(s, key('down')).state
  assert.equal(s.teamSelected, '@vidul')
  s = reduce(s, key('return')).state
  assert.equal(s.showTeam, false)
  assert.equal(activeUser(s), '@vidul')
  assert.equal(s.me, '@vidul')

  // Tickets tab now adapts to @vidul
  const items = buildModel(viewOf(s)).items
  assert.ok(!items.includes('assigned:F1'))
  assert.ok(items.includes('decide:F3'))
})

test('F122: Workflows tab action bar operations (m mode, r rerun, p push pending, click triggers)', () => {
  const chainWithPending = [
    '## Stages',
    '| # | stage | state | owner | heartbeat | landed |',
    '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | sha1 |',
    '| 2 | S2 F2 | pending | b | - | |',
    '',
    '## Chain',
    '### S1 - stage 1 - F1 one',
    'tickets: F1',
    '### S2 - stage 2 - F2 two',
    'tickets: F2',
  ].join('\n')

  let s = onRuns(reduce(s0, key('8')).state, LIST, { 'RUN-0012': chainWithPending })
  assert.equal(s.tab, 'runs')
  assert.equal(s.runMode, 'parallel')

  // 1. m key toggles mode
  const modeStep = reduce(s, key('m'))
  assert.equal(modeStep.state.runMode, 'sequential')
  assert.match(modeStep.state.toast ?? '', /sequential/)

  const modeStep2 = reduce(modeStep.state, key('m'))
  assert.equal(modeStep2.state.runMode, 'parallel')
  assert.match(modeStep2.state.toast ?? '', /parallel/)

  // 2. r key reruns selected run
  s = { ...s, runsSelected: 'RUN-0012' }
  const rerunStep = reduce(s, key('r'))
  assert.match(rerunStep.state.toast ?? '', /Rerunning RUN-0012/)
  assert.equal(rerunStep.effects.length, 1)
  assert.equal(rerunStep.effects[0]!.kind, 'run')
  assert.equal((rerunStep.effects[0] as any).call, 'relay-queue-add')

  // 3. p key pushes pending stages via relay-push-pending and derives toast from FOLLOWUP output (A197)
  const pushStep = reduce(s, key('p'))
  assert.match(pushStep.state.toast ?? '', /Pushing 1 pending stages of RUN-0012/)
  assert.equal(pushStep.effects.length, 1)
  assert.equal(pushStep.effects[0]!.kind, 'run')
  assert.equal((pushStep.effects[0] as any).call, 'relay-push-pending')
  assert.deepEqual((pushStep.effects[0] as any).args, ['RUN-0012', 'parallel'])

  const pushOk = settle((pushStep.effects[0] as any).then(ok('FOLLOWUP RUN-0013 moved=1 stages=2 tickets=F2 mode=parallel from=RUN-0012\n'))(pushStep.state))
  assert.equal(pushOk.state.toast, '✓ Pushed 1 pending stage (F2) from RUN-0012 to follow-up RUN-0013 (parallel)')

  const pushFail = settle((pushStep.effects[0] as any).then({ code: 2, out: '', err: 'REFUSED: no eligible pending stages in RUN-0012 to push', argv: [] })(pushStep.state))
  assert.equal(pushFail.state.toast, '■ push pending failed: REFUSED: no eligible pending stages in RUN-0012 to push')

  const pushMissingFollowup = settle((pushStep.effects[0] as any).then(ok('RUN-0012\n'))(pushStep.state))
  assert.equal(pushMissingFollowup.state.toast, '■ push pending failed: RUN-0012')

  // 4. Pointer clicks route through point()
  const ptMode = point(s, { kind: 'key', key: { name: 'm' } })
  assert.equal(ptMode.state.runMode, 'sequential')
})

// ---- F127: Help & Skills Guide Viewer ----

test('F127: ? and 7 keys open Help modal with 31+ installed skills; Esc dismisses it', () => {
  assert.equal(s0.help, null)
  assert.ok(SKILLS.length >= 31, `Expected at least 31 skills, got ${SKILLS.length}`)

  // ? key opens help
  const sHelp = reduce(s0, { name: '?' }).state
  assert.ok(sHelp.help)
  assert.equal(sHelp.help!.selected, SKILLS[0]!.id)
  assert.equal(sHelp.help!.expanded, false)
  assert.equal(sHelp.help!.filter, '')

  // Esc dismisses help
  const sEsc = reduce(sHelp, { name: 'escape' }).state
  assert.equal(sEsc.help, null)

  // 7 key opens help
  const s7 = reduce(s0, { name: '7' }).state
  assert.ok(s7.help)

  // ? sequence opens help
  const sSeq = reduce(s0, { name: '', sequence: '?' }).state
  assert.ok(sSeq.help)
})

test('F127: list navigation with up/down/j/k and Enter to expand doc viewer', () => {
  let s = reduce(s0, { name: '?' }).state
  assert.ok(s.help)
  assert.equal(s.help!.selected, SKILLS[0]!.id)

  // j / down moves down
  s = reduce(s, { name: 'j' }).state
  assert.equal(s.help!.selected, SKILLS[1]!.id)
  s = reduce(s, { name: 'down' }).state
  assert.equal(s.help!.selected, SKILLS[2]!.id)

  // k / up moves up
  s = reduce(s, { name: 'k' }).state
  assert.equal(s.help!.selected, SKILLS[1]!.id)
  s = reduce(s, { name: 'up' }).state
  assert.equal(s.help!.selected, SKILLS[0]!.id)

  // Enter expands doc viewer
  s = reduce(s, { name: 'return' }).state
  assert.equal(s.help!.expanded, true)
  assert.equal(s.help!.scroll, 0)

  // Scrolling in doc viewer
  s = reduce(s, { name: 'down' }).state
  assert.equal(s.help!.scroll, 1)
  s = reduce(s, { name: 'j' }).state
  assert.equal(s.help!.scroll, 2)
  s = reduce(s, { name: 'k' }).state
  assert.equal(s.help!.scroll, 1)

  // Enter or Esc in doc viewer collapses back to list
  s = reduce(s, { name: 'return' }).state
  assert.equal(s.help!.expanded, false)
  assert.equal(s.help!.scroll, 0)
})

test('F127: fast keyboard filtering (/) searches skills, backspace edits, Enter finishes filter', () => {
  let s = reduce(s0, { name: '?' }).state
  assert.ok(s.help)

  // / starts filtering mode
  s = reduce(s, { name: '/' }).state
  assert.equal(s.help!.filtering, true)

  // Type 'zordon'
  for (const ch of 'zordon') {
    s = reduce(s, { name: ch, sequence: ch }).state
  }
  assert.equal(s.help!.filter, 'zordon')
  assert.equal(s.help!.selected, 'tickets-zordon')
  const filtered = filteredSkills(s.help!.filter)
  assert.equal(filtered.length, 4)  // F171: plus the archive-zordon, list-ticket-zordon and sync-zordon commands
  assert.equal(filtered[0]!.id, 'tickets-zordon')

  // Backspace removes character
  s = reduce(s, { name: 'backspace' }).state
  assert.equal(s.help!.filter, 'zordo')

  // Enter finishes filtering mode and leaves filter active
  s = reduce(s, { name: 'return' }).state
  assert.equal(s.help!.filtering, false)
  assert.equal(s.help!.filter, 'zordo')

  // Enter again expands the selected skill's doc
  s = reduce(s, { name: 'return' }).state
  assert.equal(s.help!.expanded, true)

  // c copies quick reference via copy effect (A198)
  const copyStep = reduce(s, { name: 'c' })
  const copyEff = copyStep.effects.find(e => e.kind === 'copy') as any
  assert.ok(copyEff, 'Expected copy effect on c')
  s = settle(copyEff.then(ok(''))(copyStep.state)).state
  assert.match(s.toast ?? '', /Copied reference: skillator:tickets-zordon/)

  // Esc in doc view goes back to list
  s = reduce(s, { name: 'escape' }).state
  assert.equal(s.help!.expanded, false)

  // Next Esc closes help
  s = reduce(s, { name: 'escape' }).state
  assert.equal(s.help, null)
})

test('F127: teams-uhura doc includes setup.ps1 wizard launch instructions', () => {
  let s = openHelp(s0, 'teams-uhura').state
  assert.equal(s.help!.selected, 'teams-uhura')
  const sk = SKILLS.find(x => x.id === 'teams-uhura')!
  assert.ok(sk.usage.includes('setup.ps1'))
  assert.ok(sk.examples.some(e => e.includes('setup.ps1')))
  assert.ok(sk.examples.some(e => e.includes('--check')))
})

test('F127: mouse point actions (help, help-skill, help-close)', () => {
  // Click 'help' toggles open
  let s = point(s0, { kind: 'help' }).state
  assert.ok(s.help)

  // Click on a skill selects it
  s = point(s, { kind: 'help-skill', id: 'relay-morpheus' }).state
  assert.equal(s.help!.selected, 'relay-morpheus')
  assert.equal(s.help!.expanded, false)

  // Clicking the same skill again expands it
  s = point(s, { kind: 'help-skill', id: 'relay-morpheus' }).state
  assert.equal(s.help!.expanded, true)

  // Click 'help-close' closes help
  s = point(s, { kind: 'help-close' }).state
  assert.equal(s.help, null)
})

test('F113: startRunCommand pins command text per choice (mode, runner, count, tickets)', () => {
  // 1. /pending-sentinel sequential, default open tickets
  assert.equal(
    startRunCommand({ runner: 'pending-sentinel', mode: 'sequential', count: null, tickets: '' }),
    '/pending-sentinel sequential',
  )

  // 2. /pending-sentinel parallel, default open tickets
  assert.equal(
    startRunCommand({ runner: 'pending-sentinel', mode: 'parallel', count: null, tickets: '' }),
    '/pending-sentinel parallel',
  )

  // 3. /pending-sentinel parallel with count 2
  assert.equal(
    startRunCommand({ runner: 'pending-sentinel', mode: 'parallel', count: 2, tickets: '' }),
    '/pending-sentinel parallel 2',
  )

  // 4. /pending-sentinel parallel with count 3 and typed tickets
  assert.equal(
    startRunCommand({ runner: 'pending-sentinel', mode: 'parallel', count: 3, tickets: 'F113 B20' }),
    '/pending-sentinel parallel 3 F113 B20',
  )

  // 5. /pending-sentinel sequential with typed ticket
  assert.equal(
    startRunCommand({ runner: 'pending-sentinel', mode: 'sequential', count: null, tickets: 'F113' }),
    '/pending-sentinel sequential F113',
  )

  // 6. /gauntlet-run sequential, default open tickets
  assert.equal(
    startRunCommand({ runner: 'gauntlet-run', mode: 'sequential', count: null, tickets: '' }),
    '/gauntlet-run sequential',
  )

  // 7. /gauntlet-run parallel, default open tickets
  assert.equal(
    startRunCommand({ runner: 'gauntlet-run', mode: 'parallel', count: null, tickets: '' }),
    '/gauntlet-run parallel',
  )

  // 8. /gauntlet-run parallel with count 2 and typed tickets
  assert.equal(
    startRunCommand({ runner: 'gauntlet-run', mode: 'parallel', count: 2, tickets: 'F113' }),
    '/gauntlet-run parallel 2 F113',
  )
})

test('F113: Workflows tab interactive start run flow (open, navigation, mode cycling, tickets editing, confirm & cancel)', () => {
  let s = reduce(s0, key('8')).state
  assert.equal(s.tab, 'runs')
  assert.equal(s.startRun, null)

  // 1. 's' key opens start run form
  s = reduce(s, key('s')).state
  assert.ok(s.startRun)
  assert.equal(s.startRun.runner, 'pending-sentinel')
  assert.equal(s.startRun.mode, 'parallel')
  assert.equal(s.startRun.count, null)
  assert.equal(s.startRun.tickets, '')
  assert.equal(s.startRun.field, 'mode')

  // Check lines
  assert.deepEqual(startRunLines(s), [
    'Start Run',
    '  Runner   pending-sentinel',
    '  Mode     parallel',
    '  Tickets  open ones',
    '  Command  /pending-sentinel parallel',
  ])

  // 2. Mode field cycling: space cycles parallel -> parallel 2 -> parallel 3 -> parallel 4 -> sequential -> parallel
  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.mode, 'parallel')
  assert.equal(s.startRun!.count, 2)
  assert.equal(startRunCommand(s.startRun!), '/pending-sentinel parallel 2')

  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.count, 3)
  assert.equal(startRunCommand(s.startRun!), '/pending-sentinel parallel 3')

  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.count, 4)

  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.mode, 'sequential')
  assert.equal(s.startRun!.count, null)
  assert.equal(startRunCommand(s.startRun!), '/pending-sentinel sequential')

  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.mode, 'parallel')
  assert.equal(s.startRun!.count, null)
  assert.equal(startRunCommand(s.startRun!), '/pending-sentinel parallel')

  // Direct shortcuts on mode field: 's' sets sequential, 'p' sets parallel, '3' sets parallel 3
  s = reduce(s, { name: 's', sequence: 's' }).state
  assert.equal(s.startRun!.mode, 'sequential')
  s = reduce(s, { name: 'p', sequence: 'p' }).state
  assert.equal(s.startRun!.mode, 'parallel')
  assert.equal(s.startRun!.count, null)
  s = reduce(s, { name: '3', sequence: '3' }).state
  assert.equal(s.startRun!.mode, 'parallel')
  assert.equal(s.startRun!.count, 3)
  // Backspace on mode clears count back to uncapped
  s = reduce(s, key('backspace')).state
  assert.equal(s.startRun!.count, null)

  // 3. Tab moves to tickets field
  s = reduce(s, key('tab')).state
  assert.equal(s.startRun!.field, 'tickets')

  // Type tickets
  s = reduce(s, { name: 'F', sequence: 'F' }).state
  s = reduce(s, { name: '1', sequence: '1' }).state
  s = reduce(s, { name: '1', sequence: '1' }).state
  s = reduce(s, { name: '3', sequence: '3' }).state
  assert.equal(s.startRun!.tickets, 'F113')
  assert.equal(startRunCommand(s.startRun!), '/pending-sentinel parallel F113')

  // Backspace deletes char
  s = reduce(s, key('backspace')).state
  assert.equal(s.startRun!.tickets, 'F11')
  s = reduce(s, { name: '3', sequence: '3' }).state
  assert.equal(s.startRun!.tickets, 'F113')

  // 4. Tab moves to runner field
  s = reduce(s, key('tab')).state
  assert.equal(s.startRun!.field, 'runner')

  // Space / 'm' switches to /gauntlet-run
  s = reduce(s, key('space')).state
  assert.equal(s.startRun!.runner, 'gauntlet-run')
  assert.equal(startRunCommand(s.startRun!), '/gauntlet-run parallel F113')

  // 'p' switches back to /pending-sentinel
  s = reduce(s, { name: 'p', sequence: 'p' }).state
  assert.equal(s.startRun!.runner, 'pending-sentinel')

  // 5. Esc cancels: closes startRun, nothing executed
  const cancelled = reduce(s, key('escape'))
  assert.equal(cancelled.state.startRun, null)
  assert.equal(cancelled.effects.length, 0)
  assert.equal(cancelled.state.toast, null)

  // 6. Confirm flow: Enter shows exact command to paste (ops app stays read-only)
  // Nothing runs without confirm
  const confirmed = reduce(s, key('return'))
  assert.equal(confirmed.state.startRun, null)
  assert.equal(confirmed.effects.length, 0)
  assert.equal(confirmed.state.toast, 'Paste into your CLI:\n/pending-sentinel parallel F113')
})

test('F113: mouse point action for start-run-field', () => {
  let s = reduce(s0, key('8')).state
  s = reduce(s, key('s')).state
  assert.equal(s.startRun!.field, 'mode')

  s = point(s, { kind: 'start-run-field', field: 'tickets' }).state
  assert.equal(s.startRun!.field, 'tickets')

  s = point(s, { kind: 'start-run-field', field: 'runner' }).state
  assert.equal(s.startRun!.field, 'runner')
})

test('Health tab: r forces fresh usage and machine poll, resets decidedLine, and toasts refreshed levels', () => {
  const sHealth: State = { ...s0, tab: 'health', decidedLine: 'src=host 5h=41 7d=55 ctx=- max=-' }
  const step = reduce(sHealth, { name: 'r' })
  assert.equal(step.state.decidedLine, null)
  assert.equal(step.effects.length, 1)
  assert.equal(step.effects[0]!.kind, 'run')
  assert.equal((step.effects[0] as any).call, 'usage-level')

  // Simulate usage-level returning fresh output
  const res = (step.effects[0] as any).then({ code: 0, out: 'src=host 5h=50 7d=60 ctx=- max=-\n', err: '', argv: [] })(step.state)
  const step2 = settle(res)
  assert.match(step2.state.toast ?? '', /↻ Usage & health refreshed: 5h 50% · 7d 60%/)
  assert.ok(step2.effects.some(e => e.kind === 'run' && (e as any).call === 'relay-decide'))
  assert.ok(step2.effects.some(e => e.kind === 'run' && (e as any).call === 'pending-machine'))
})

test('Health tab: c outputs CLI resume prompt in toast and releases active hold when machine is not red', () => {
  const sHealth: State = { ...s0, tab: 'health', relay: 'RUN-0042 1/3' }
  const step = reduce(sHealth, { name: 'c' })
  assert.equal(step.state.toast, 'Paste into your CLI:\ncontinue RUN-0042: drive its chain with skillator:relay-morpheus (chain next / chain dispatch)')

  // When a watchdog hold is set and machine reading is green/amber (not red), c also releases the hold via relay-release
  const heldGreen: State = {
    ...sHealth,
    machine: { at: 0, drive: 'C:', diskFree: 10 * 1073741824, diskTotal: 100 * 1073741824, memFree: 8 * 1073741824, locks: [], hold: '2026-11-02T00:00Z mem 0.5 GB free' },
    watch: { level: 'amber', reasons: ['held - /ops resume to release'] },
  }
  const stepHeld = reduce(heldGreen, { name: 'c' })
  assert.match(stepHeld.state.toast ?? '', /^Paste into your CLI:\ncontinue RUN-0042/)
  const relEff = stepHeld.effects.find(e => e.kind === 'run' && (e as any).call === 'relay-release') as any
  assert.ok(relEff, 'Expected relay-release effect when hold is active and machine is not red')
  const afterRel = settle(relEff.then({ code: 0, out: 'released', err: '', argv: ['relay-morpheus', 'release'] })(stepHeld.state))
  assert.equal(afterRel.state.machine?.hold, null)

  // When machine is red, c does NOT emit relay-release
  const heldRed: State = {
    ...sHealth,
    machine: { at: 0, drive: 'C:', diskFree: 10 * 1073741824, diskTotal: 100 * 1073741824, memFree: 0.4 * 1073741824, locks: [], hold: '2026-11-02T00:00Z mem 0.4 GB free' },
    watch: { level: 'red', reasons: ['mem 0.4 GB free (below 1 GB)'] },
  }
  const stepRed = reduce(heldRed, { name: 'c' })
  assert.ok(!stepRed.effects.some(e => e.kind === 'run' && (e as any).call === 'relay-release'))
  assert.match(stepRed.state.toast ?? '', /still red/)
})

test('F160/A198: Help is a first-class tab (7 Help), loads skill-doc, copies via effect, and runs skills with r', () => {
  // 1. Pressing 7 switches s.tab to 'help' and emits skill-doc effect
  const step7 = reduce(s0, { name: '7' })
  assert.equal(step7.state.tab, 'help')
  assert.ok(step7.state.help)
  const docEff = step7.effects.find(e => e.kind === 'skill-doc') as any
  assert.ok(docEff, 'Expected skill-doc effect on opening help')
  assert.equal(docEff.skillId, SKILLS[0]!.id)

  // 2. Folding skill-doc result stores docContent separate from synopsis
  const loaded = settle(docEff.then(ok('# a11y-toph\nReal SKILL.md content', ['plugin/skills/a11y-toph/SKILL.md']))(step7.state))
  assert.equal(loaded.state.help?.docContent, '# a11y-toph\nReal SKILL.md content')
  assert.equal(loaded.state.help?.docPath, 'plugin/skills/a11y-toph/SKILL.md')
  assert.equal(loaded.state.help?.docError, null)

  // 3. Pressing c emits copy effect; success sets Copied toast, failure sets honest error toast
  const stepCopy = reduce(loaded.state, { name: 'c' })
  const copyEff = stepCopy.effects.find(e => e.kind === 'copy') as any
  assert.ok(copyEff, 'Expected copy effect on c')
  assert.equal(copyEff.text, `skillator:${SKILLS[0]!.id}`)

  const copyOk = settle(copyEff.then(ok(''))(stepCopy.state))
  assert.match(copyOk.state.toast ?? '', /✓ Copied reference: skillator:a11y-toph/)

  const copyFail = settle(copyEff.then({ code: 1, out: '', err: 'no clipboard utility', argv: ['clip'] })(stepCopy.state))
  assert.match(copyFail.state.toast ?? '', /✗ Copy failed: no clipboard utility \(reference: skillator:a11y-toph/)

  // 4. Pressing r opens runPrompt, typing args and pressing Enter emits copy effect with /skillator:<id> <args>
  let sRun = reduce(loaded.state, { name: 'r', sequence: 'r' }).state
  assert.equal(sRun.help?.runPrompt, '')
  sRun = reduce(sRun, { name: 'F', sequence: 'F' }).state
  sRun = reduce(sRun, { name: '1', sequence: '1' }).state
  assert.equal(sRun.help?.runPrompt, 'F1')

  const execStep = reduce(sRun, { name: 'return' })
  assert.equal(execStep.state.help?.runPrompt, null)
  const runCopy = execStep.effects.find(e => e.kind === 'copy') as any
  assert.ok(runCopy, 'Expected copy effect when confirming run')
  assert.equal(runCopy.text, `/skillator:${SKILLS[0]!.id} F1`)

  const runDone = settle(runCopy.then(ok(''))(execStep.state))
  assert.match(runDone.state.toast ?? '', /✓ Ready to run: \/skillator:a11y-toph F1/)

  // 5. When tab === 'help' and help === null (e.g. initial --tab help before start poll), keys still route through helpKey
  const uninitHelp: State = { ...s0, tab: 'help', help: null }
  const stepDown = reduce(uninitHelp, { name: 'down' })
  assert.ok(stepDown.state.help)
  assert.equal(stepDown.state.help?.selected, SKILLS[1]!.id)

  // 6. Pressing / while expanded exits expanded doc view into filter list mode; scroll in expanded view clamps at maxScroll
  const expState: State = { ...loaded.state, help: { ...loaded.state.help!, expanded: true, scroll: 0 } }
  const endStep = reduce(expState, { name: 'end' })
  const maxScroll = endStep.state.help!.scroll
  const pastEnd = reduce(endStep.state, { name: 'pagedown' })
  assert.equal(pastEnd.state.help?.scroll, maxScroll)
  const slashFromExp = reduce(expState, { name: '/' })
  assert.equal(slashFromExp.state.help?.filtering, true)
  assert.equal(slashFromExp.state.help?.expanded, false)
})

import { eligibleRunTickets, parseFollowupOut, startRunCmd } from '../../hooks/lib/runlines'

test('A196 + A197: startRunCmd canonical parity, eligibleRunTickets, parseFollowupOut, and pushPendingRun blocked/landed handling', () => {
  // A196: startRunCmd canonical command builder matches startRunCommand
  assert.equal(startRunCmd('gauntlet-run', 'sequential', ['F1', 'B2']), '/gauntlet-run sequential F1 B2')
  assert.equal(startRunCmd('gauntlet-run', 'parallel', 'F1 B2', 2), '/gauntlet-run parallel 2 F1 B2')
  assert.equal(startRunCmd('pending-sentinel', 'parallel', ['A196']), '/pending-sentinel parallel A196')
  assert.equal(startRunCmd('pending-sentinel', 'sequential', []), '/pending-sentinel sequential')

  // A196: eligibleRunTickets filters only open [ ], [~], [?], [!] tickets
  const boardMix = parseBoard(
    '- [ ] F1 — Open\n- [~] F2 — In progress\n- [?] F3 — Decide\n- [!] B1 — Blocked\n- [%] F5 — Testing\n- [>] A4 — Deferred\n- [x] F4 — Done\n',
    'T', 1, 1,
  )
  assert.deepEqual(eligibleRunTickets(boardMix).map(t => t.id), ['F1', 'F2', 'F3', 'B1'])
  assert.deepEqual(eligibleRunTickets(null), [])

  // A197: parseFollowupOut parses structured FOLLOWUP line and rejects non-FOLLOWUP output
  assert.deepEqual(
    parseFollowupOut('FOLLOWUP RUN-0015 moved=2 stages=1,2 tickets=F1,F2 mode=parallel from=RUN-0012\n'),
    { id: 'RUN-0015', moved: 2, stages: ['1', '2'], tickets: ['F1', 'F2'], mode: 'parallel', from: 'RUN-0012' },
  )
  assert.equal(parseFollowupOut('queued: RUN-0012\n'), null)
  assert.equal(parseFollowupOut('FOLLOWUP RUN-0015 moved=0 stages= tickets= mode=parallel from=RUN-0012'), null)

  // A197: pushPendingRun refuses when all stages are landed/in-flight/moved
  const chainAllDone = [
    '## Stages',
    '| # | stage | state | owner | heartbeat | landed |',
    '|---|---|---|---|---|---|',
    '| 1 | S1 F1 | x | b | - | sha1 |',
    '| 2 | S2 F2 | ~ | b | - | |',
    '| 3 | S3 F3 | > | b | - | RUN-0014 stage 3 |',
    '',
    '## Chain',
    '### S1 - stage 1 - F1',
    'tickets: F1',
    '### S2 - stage 2 - F2',
    'tickets: F2',
    '### S3 - stage 3 - F3',
    'tickets: F3',
  ].join('\n')
  const sDone = { ...onRuns(reduce(s0, key('8')).state, 'RUN-0012  the ops board  1/3 done\n', { 'RUN-0012': chainAllDone }), runsSelected: 'RUN-0012' }
  const noPend = reduce(sDone, key('p'))
  assert.equal(noPend.effects.length, 0)
  assert.equal(noPend.state.toast, 'No pending stages left in RUN-0012 to push')
})

test('A221 state: Help Run copies a plugin command as /skillator:<id>; /ops stays bare', () => {
  for (const [id, want] of [['gauntlet-run', '/skillator:gauntlet-run'], ['ops', '/ops']]) {
    const s = reduce(openHelp(s0, id).state, { name: 'r' }).state
    const run = reduce(s, { name: 'return' }).effects.find(e => e.kind === 'copy') as any
    assert.equal(run?.text, want)
  }
})

test('F169 state: /verify-shifu help hint advertises --deep', () => {
  const item = HELP_ITEMS.find(i => i.id === 'verify-shifu')
  assert.ok(item?.hint?.includes('--deep'))
})

test('F165 state: Help catalog includes commands, supports command execution, copying, and filtering', () => {
  // 1. Catalog inventory
  assert.ok(COMMANDS.length >= 18)
  assert.ok(HELP_ITEMS.length >= 49)

  // 2. Open help with command selected
  let s = openHelp(s0, 'list-ticket-zordon').state
  assert.equal(s.help?.selected, 'list-ticket-zordon')

  // 3. Copy command reference via 'c'
  const copyStep = reduce(s, { name: 'c' })
  const copyEff = copyStep.effects.find(e => e.kind === 'copy') as any
  assert.ok(copyEff, 'Expected copy effect for command')
  assert.equal(copyEff.text, '/list-ticket-zordon')
  assert.doesNotMatch(copyEff.label, /alias/)  // F166: commands have no legacy aliases

  // Settle copy effect
  const sAfterCopy = settle(copyEff.then(ok(''))(copyStep.state)).state
  assert.match(sAfterCopy.toast ?? '', /Copied reference: \/list-ticket-zordon/)

  // 4. Run command with arguments via 'r'
  s = reduce(s, { name: 'r' }).state
  assert.equal(s.help?.runPrompt, '')

  // Type arguments '@sher status'
  for (const ch of '@sher status') {
    s = reduce(s, { name: ch, sequence: ch }).state
  }
  assert.equal(s.help?.runPrompt, '@sher status')

  // Press Enter to confirm run: a plugin command runs namespaced (A221)
  const runStep = reduce(s, { name: 'return' })
  assert.equal(runStep.state.help?.runPrompt, null)
  const runEff = runStep.effects.find(e => e.kind === 'copy') as any
  assert.ok(runEff, 'Expected clipboard copy effect for running command')
  assert.equal(runEff.text, '/skillator:list-ticket-zordon @sher status')

  // Settle run effect
  const sAfterRun = settle(runEff.then(ok(''))(runStep.state)).state
  assert.match(sAfterRun.toast ?? '', /Ready to run: \/skillator:list-ticket-zordon @sher status/)

  // 5. Expand command details and ensure skill-doc effect is emitted
  const enterStep = reduce(openHelp(s0, 'list-ticket-zordon').state, { name: 'return' })
  assert.equal(enterStep.state.help?.expanded, true)
  const docEff = enterStep.effects.find(e => e.kind === 'skill-doc') as any
  assert.ok(docEff, 'Expected skill-doc effect on expanding command')
  assert.equal(docEff.skillId, 'list-ticket-zordon')
})


test('F171 state: Help names commands every host has - /ops, /skillator-pending, /list-ticket-zordon', () => {
  const names = COMMANDS.map(c => c.name)
  for (const n of ['/verify-shifu', '/gauntlet-plan', '/gauntlet-run', '/engage-picard', '/archive-zordon', '/sync-zordon', '/pending-sentinel', '/skillator-sync', '/ops', '/skillator-pending', '/list-ticket-zordon', '/decision-matrix']) {
    assert.equal(names.filter(x => x === n).length, 1, n)
  }
  for (const n of ['/verify-subagent', '/marathon-plan', '/marathon-run', '/engage', '/archive-tickets', '/sync-tickets', '/pending-subagent', '/upstream-sync', '/skillator-ops', '/pending', '/list-tickets']) {
    assert.ok(!names.includes(n), n)
  }
  const by = (id: string) => COMMANDS.find(c => c.id === id)!
  assert.match(by('ops').usage, /\$skillator-ops/)
  assert.match(by('ops').usage, /Antigravity and OpenCode/)
  // Claude Code's board answers /pending and /list-tickets natively; pi registers only /ops
  for (const [id, native] of [['skillator-pending', '/pending'], ['list-ticket-zordon', '/list-tickets']]) {
    assert.ok(by(id).usage.includes(`On Claude Code the board also answers ${native}`), id)
    assert.doesNotMatch(by(id).usage, /\bpi\b/, id)
  }
})

test('F204 state: Help says /skillator-update refreshes the current profile and lists /skillator-update-all for every host', () => {
  const by = (id: string) => COMMANDS.find(c => c.id === id)
  const one = by('skillator-update'), all = by('skillator-update-all')
  assert.ok(one && all, 'both updaters are in the Help catalog')
  assert.equal(all!.name, '/skillator-update-all')
  for (const field of [one!.summary, one!.usage]) {
    assert.match(field, /current (CLI )?profile/)
    assert.doesNotMatch(field, /all CLIs|every other host/)
  }
  assert.match(all!.summary + all!.usage, /every (other )?host/)
  assert.ok(all!.triggers.includes('update all hosts'))
  // review 4, item 5: a clone source is /skillator-update-all's; /skillator-update shows no clone path
  // review 5, item 2: no clone-path hint on /skillator-update; the clone example is on -all's item
  assert.deepEqual(one!.examples, ['/skillator-update'])
  assert.equal(one!.hint, undefined)
  assert.ok(all!.examples.includes('/skillator-update-all <clone>'), '/skillator-update-all shows the clone example')
})

test('F175 state: Tickets-page u action prints board-wide decideQuestionsPrompt() and Help lists /decision-matrix', () => {
  const prompt = decideQuestionsPrompt()
  assert.doesNotMatch(prompt, /^\//)
  for (const needle of ['[?]', 'queue --all', '2-4 options', 'ticket-meta decided', 'ticket-meta defer', 'relay-morpheus answer', 'open question still unanswered in this chat', '(Recommended)', 'one short reason', 'never pre-selected']) {   // F244
    assert.ok(prompt.includes(needle), `decideQuestionsPrompt() missing ${needle}`)
  }
  const step = reduce(s0, key('u'))
  assert.equal(step.effects.length, 0)
  assert.equal(step.state.toast, `Paste into your CLI:\n${prompt}`)
  const dm = COMMANDS.find(c => c.id === 'decision-matrix')
  assert.ok(dm, 'COMMANDS includes decision-matrix')
  assert.equal(dm.name, '/decision-matrix')
  assert.match(dm.usage, /\$decision-matrix/)
})

test('F176: p on Health forces the profile read and keeps its table', () => {
  const sHealth: State = { ...s0, tab: 'health' }
  const step = reduce(sHealth, { name: 'p' })
  assert.equal(step.effects.length, 1)
  const e = step.effects[0] as any
  assert.equal(e.kind, 'status')
  assert.equal(e.refresh, true)
  assert.match(step.state.toast ?? '', /reading every profile/)
  const table = 'profile  5h used  7d used\nclaude   4%       20%\n  Fable  -        43%\n'
  const done = settle(e.then({ code: 0, out: table, err: '', argv: [] })(step.state))
  assert.equal(done.state.profiles, table)
  assert.deepEqual(reduce(step.state, { name: 'p' }).effects, [], 'a second p while one read runs starts nothing')
  const failed = settle(e.then({ code: 127, out: '', err: 'not on this host', argv: [] })(step.state))
  assert.equal(failed.state.profilesBusy, false)
  assert.equal(failed.state.profiles, null)
  assert.match(failed.state.toast ?? '', /not on this host/)
})

// F178: the ops app's 'This session (<code>)' section - only when it knows its session code
test('F178: This session section lists open tickets tagged with the app session code', () => {
  const b = parseBoard('- [ ] F1 — Dark mode [session: cc-1ir0]\n- [ ] F2 — Other [session: cc-zzzz]\n', 'T', 1, 1)
  const none = onBoard(initial(80, 24, 0), b, [], null)
  assert.ok(!buildModel(viewOf(none)).items.includes('head:session'))
  let s = onBoard({ ...initial(80, 24, 0), session: 'cc-1ir0' }, b, [], null)
  s = { ...s, selected: 'head:session' }
  if (!isUserSectionOpen(s.open as string[], 'session')) s = reduce(s, key('return')).state
  const items = buildModel(viewOf(s)).items
  assert.deepEqual(items.slice(0, 2), ['head:session', 'session:F1'])
  assert.ok(!items.includes('session:F2'))
})

// F238 repro: the '0' on This session. relay-morpheus's `board <ID> ~` flip (box, claim, stamp) leaves a [~] row
// with the session only in its trailing (@sid:owner:run) tag - no [working:] - so the section counted 0 while that
// session ran it. ticket-meta start on a [~] row now writes [working: <code>]: the row counts, the right code.
test('F238: a flipped [~] row counts 0 on This session until start claims it', () => {
  const flipped = parseBoard('- [~] F1 — Work [owner: @asha] (@cc-x4f1:asha:run)\n', 'T', 1, 1)
  assert.equal(flipped.tickets[0]!.workingSession, null)
  assert.equal(sessionTickets(flipped.tickets, 'cc-x4f1').length, 0)   // the '0'
  const claimed = parseBoard('- [~] F1 — Work [owner: @asha] [working: cc-x4f1] (@cc-x4f1:asha:run)\n', 'T', 1, 1)
  assert.deepEqual(sessionTickets(claimed.tickets, 'cc-x4f1').map(t => t.id), ['F1'])
  assert.equal(sessionTickets(claimed.tickets, 'cc-zzzz').length, 0)
})

// F238: holder, live/stale, partial progress and take over on the chips; out of [~] the last worker
test('F238: holder chips - working state, take over, partial, last worker', () => {
  const b = parseBoard('- [~] F1 — Work [owner: @asha] [working: cx-bbbb] [work-history: cx-aaaa] [progress: abc1234 stage 2 - tests left] (@cx-aaaa:asha:direct)\n- [c] F2 — Done [working: cx-bbbb]\n', 'T', 1, 1)
  const [t1, t2] = b.tickets
  assert.equal(t1!.title, 'Work')
  assert.equal(t1!.progress, 'abc1234 stage 2 - tests left')
  assert.deepEqual(holderChips(t1!), [['working', 'cx-bbbb'], ['partial', 'abc1234 stage 2 - tests left']])
  assert.deepEqual(holderChips({ ...t1!, workingState: 'stale' })[0], ['working', 'cx-bbbb (stale, take over)'])
  assert.deepEqual(holderChips({ ...t1!, workingState: 'ended' })[0], ['working', 'cx-bbbb (ended, take over)'])
  assert.deepEqual(holderChips({ ...t1!, workingState: 'active' })[0], ['working', 'cx-bbbb (active)'])
  assert.deepEqual(holderChips(t2!), [['last', 'cx-bbbb']])
})

// F180: a fresh board opens with every section and status group collapsed - headers only
test('F180: fresh ops board - every personal section and status group collapsed', () => {
  const b = parseBoard('- [~] F2 — Wip [owner: @asha]\n- [ ] F1 — Dark mode [owner: @asha] [session: cc-1ir0]\n- [?] F3 — Pick chart [decide: @asha]\n', 'T', 1, 1)
  const s = onBoard({ ...initial(80, 24, 0), session: 'cc-1ir0' }, b, [{ handle: '@asha', emails: [] }], '@asha')
  const items = buildModel(viewOf(s)).items
  assert.deepEqual(items, ['head:assigned', 'head:decide', 'head:session', 'head:~', 'head:?', 'head: '])
  for (const sec of ['assigned', 'decide', 'session'] as const) assert.ok(!isUserSectionOpen(s.open as string[], sec))
})

// F178 fix: a session draft runs ticket-meta assign-session <ID> <code>, never assign
test('F178: a session draft in the ops dialog runs meta-assign-session with the code', () => {
  const opened = reduce(press({ ...s0, session: 'cc-1ir0' }, 'down', 'down'), key('a')).state
  const s = { ...opened, dialog: { ...opened.dialog!, kind: 'session' as const, session: 'cc-1ir0' } }
  assert.equal(dialogLines(s)[0], 'Assign F1 to a session')
  assert.ok(dialogLines(s).includes('  Runs    ticket-meta assign-session F1 cc-1ir0'))
  const r = reduce(s, key('return'))
  assert.deepEqual([r.effects[0]!.call, r.effects[0]!.args], ['meta-assign-session', ['F1', 'cc-1ir0']])
  assert.match(settle(r.effects[0]!.then(ok(''))(r.state)).state.toast ?? '', /^✓ F1 assigned to session cc-1ir0: Dark mode/)
  assert.equal(startHandle(null, 'session', team, '@vidul'), '@vidul')
})

test('F190: an open board follows working-session transfers and shows heartbeat state', async () => {
  const { makeEngine } = await import('../engine.ts')
  const root = '/r'
  const boardPath = root + '/TICKETS.md'
  const files = new Map<string, { text: string; mtimeMs: number }>()
  const put = (path: string, text: string, mtimeMs = Date.now()) => files.set(path, { text, mtimeMs })
  const working = (code: string) => '- [~] F1 - Example [owner: @asha] [session: cc-one] [working: ' + code + '] (@cc-origin:asha:direct)'
  put(boardPath, '- [ ] F1 - Example', 1)
  for (const [code, pulse, age] of [['one', 'session', 0], ['two', 'ended', 0], ['three', 'session', 360_000]] as const) {
    const path = root + '/.skillator/sessions/cc-' + code
    put(path + '.owner', '@asha\nsession: ' + code + '\n')
    put(path + '.live', pulse + ': ' + code + '\n', Date.now() - age)
  }
  let notify = () => {}
  const host = {
    win: false, skillsDir: null, repoRoot: root,
    async stat(path: string) { const f = files.get(path); return f ? { mtimeMs: f.mtimeMs, size: f.text.length } : null },
    async read(path: string) { const f = files.get(path); if (!f) throw new Error('missing'); return f.text },
    async run() { return { code: 0, out: '', err: '', argv: [] } },
    async gitEmail() { return null },
  }
  const board = makeEngine({ host, email: null, once: true, state: { ...initial(80, 24, 0), session: 'cc-two' }, onChange: () => notify(), onQuit: () => {} })
  try {
    await board.start()
    for (const [index, code, expected] of [[2, 'cc-one', 'active'], [3, 'cc-two', 'ended'], [4, 'cc-three', 'stale']] as const) {
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('board did not refresh for ' + code)), 5000)
        notify = () => {
          if (board.state.board?.tickets[0]?.workingSession !== code) return
          clearTimeout(timeout)
          resolve()
        }
        put(boardPath, working(code), index)
      })
      const tickets = board.state.board!.tickets
      assert.equal(tickets[0]?.workingState, expected)
      assert.equal(tickets[0]?.owner, '@asha')
      assert.equal(sessionTickets(tickets, 'cc-two').length, Number(code === 'cc-two'))
    }
    const read = async (path: string) => path.endsWith('.owner') ? '@asha\nsession: real\n' : 'session: collision\n'
    const checked = await withWorkingStates(board.state.board!, root, Date.now(), host.stat, read)
    assert.equal(checked.tickets[0]?.workingState, 'unknown')
  } finally { board.stop() }
})

// F207: l picks the live tester kind; the people are only the designated live testers (owner P4)
test('F207 l picks the live tester in the assign dialog; Enter runs meta-live', () => {
  const lteam = [{ handle: '@asha', emails: ['a@x'], name: 'Asha', roles: ['live-tester'] }, { handle: '@vidul', emails: ['v@x'] }]
  const board = parseBoard('- [%] F7 — Built thing [owner: @vidul] (testing: unit run)\n', 'T', 0, 0)
  let s: State = { ...onBoard(initial(80, 24, 0), board, lteam, '@vidul'), selected: 'F7', open: ['%'] }
  s = reduce(s, key('a')).state
  s = reduce(s, key('l')).state
  assert.equal(s.dialog?.kind, 'live')
  assert.equal(s.dialog?.handle, '@asha')
  const lines = dialogLines(s)
  assert.equal(lines[0], 'Assign F7 for live testing')
  assert.equal(lines[2], '  ( ) implementation   ( ) decision   ( ) tester   ( ) bench   (•) live   a / d / t / b / l')
  assert.ok(!lines.some(l => l.includes('@vidul ')) && !lines.some(l => l.trim() === '@vidul'), lines.join('\n'))
  assert.ok(lines.includes('  Change  [%] dev testing → [^] live testing, live tester @asha'), lines.join('\n'))
  assert.ok(lines.includes('  Runs    ticket-meta live F7 @asha'), lines.join('\n'))
  const step = reduce(s, key('return'))
  const run = step.effects[0] as unknown as { kind: string; call: string; args: string[] }
  assert.deepEqual([run.kind, run.call, run.args], ['run', 'meta-live', ['F7', '@asha']])
  const after = settle(step.effects[0]!.then(ok('- [^] F7 — Built thing [owner: @vidul] [live-tester: @asha] (testing: unit run)\n'))(step.state)).state
  assert.equal(after.dialog, null)
  assert.ok(after.toast?.startsWith('✓ F7 now live testing, live tester @asha'), after.toast ?? '')
})

// A255: 'Mine to test' is drawn only while something waits on my test; when another person is
// picked in the Team view and it vanishes, the selection leaves its header for the model's
// fallback - the first status group's header
test('A255: a vanished Mine to test header gives way to the first status header', () => {
  const b = parseBoard('- [%] F1 — Built [tester: @asha]\n- [ ] F2 — Plain\n', 'T', 1, 1)
  const on = { ...onBoard(initial(80, 24, 0), b, team, '@asha'), selected: 'head:test' }
  assert.ok(buildModel(viewOf(on)).items.includes('head:test'))
  for (const [how, next] of [
    ['t', press({ ...on, showTeam: true, teamSelected: '@vidul' }, 't')],
    ['enter', press({ ...on, showTeam: true, teamSelected: '@vidul' }, 'return')],
    ['space', press({ ...on, showTeam: true, teamSelected: '@vidul' }, 'space')],
    ['click', point({ ...on, showTeam: true }, { kind: 'row', area: 'team', id: '@vidul' } as any).state],
  ] as const) {
    assert.equal(next.me, '@vidul', how)
    assert.equal(next.selected, 'head:%', how)
  }
  // a ticket in a collapsed group stays the one stored - opening the group lands back on it
  const kept = { ...on, selected: 'F2', open: [] }
  assert.equal(buildModel(viewOf(kept)).selected, 'head: ')
  assert.equal(press({ ...kept, showTeam: true, teamSelected: '@asha' }, 'space').selected, 'F2')
})

// B44: back on Tickets from another tab every group is collapsed and the selection is at the top (F202, as the pane)
test('B44 returning to Tickets collapses every group', () => {
  const opened: State = { ...s0, expanded: 'F3' }
  assert.ok(opened.open.length > 0)
  const away = point(opened, { kind: 'tab', tab: 'dashboard' }).state
  assert.deepEqual(away.open, opened.open)   // leaving does not touch Tickets
  const back = point(away, { kind: 'tab', tab: 'tickets' }).state
  assert.deepEqual(back.open, [])
  assert.equal(back.selected, null)
  assert.equal(back.expanded, null)
  const stay = point(opened, { kind: 'tab', tab: 'tickets' }).state
  assert.deepEqual(stay.open, opened.open)   // already on Tickets: nothing collapses
})

test('M7: the status dialog offers only the targets the flow draws from the box', () => {
  const at = (box: Box) => statusTargets(parseBoard(`- [${box}] F1 — x\n`, 'T', 1, 1).tickets[0]!)
  assert.deepEqual(at(' '), ['blocked', 'deferred'])
  assert.deepEqual(at('~'), ['blocked', 'deferred'])   // O2: [~] -> [>]; status blocked draws [~] -> [!]
  assert.deepEqual(at('!'), ['pending', 'blocked'])
  assert.deepEqual(at('>'), ['pending', 'deferred'])
  for (const b of ['c', '%', '^', '?', 'x', '-'] as Box[]) assert.deepEqual(at(b), [], b)
})

test('F216: a decision is refused up front on a box the flow does not draw it from ([c], [-]); [ ] and [?] go', () => {
  const b = parseBoard('- [c] F5 — Coded\n- [-] F6 — Gone\n- [ ] F1 — Open\n- [?] F3 — Pick\n', 'T', 1, 1)
  const base = { ...onBoard(initial(80, 24, 0), b, team, '@vidul'), open: [...ALL, 'c'] as Box[] }
  for (const [id, box, name] of [['F5', 'c', 'coded'], ['F6', '-', 'cancelled']]) {
    const d = reduce(reduce({ ...base, selected: id! }, key('a')).state, key('d')).state
    const msg = `${id} is [${box}] ${name} - decide is allowed from: [ ] pending, [~] in progress, [?] decide`
    assert.ok(dialogLines(d).includes('  ! ' + msg), dialogLines(d).join('\n'))
    assert.ok(!dialogLines(d).some(l => l.startsWith('  Runs ')), dialogLines(d).join('\n'))   // A259: nothing runs under a refusal
    const r = reduce(d, key('return'))
    assert.equal(r.effects.length, 0)
    assert.equal(r.state.dialog?.result, msg)
  }
  for (const id of ['F1', 'F3']) {
    const d = reduce(reduce({ ...base, selected: id }, key('a')).state, key('d')).state
    assert.ok(!dialogLines(d).some(l => l.includes('decide is allowed from')), dialogLines(d).join('\n'))
    assert.equal(reduce(d, key('return')).effects.length, 1)
  }
})

// A259: DECIDE_FROM is a hand copy of ticket-meta's decide rows; this pins it to FLOW_TABLE.
test('A259: DECIDE_FROM equals the from-boxes of ticket-meta flow\'s decide rows', () => {
  const meta = fileURLToPath(new URL('../../../../skills/tickets-zordon/scripts/ticket-meta.sh', import.meta.url))
  const rows = execFileSync('sh', [meta, 'flow'], { encoding: 'utf8' }).split(/\r?\n/).map(l => l.split('\t')).filter(r => r[0] === 'decide')
  assert.ok(rows.length > 0)
  assert.equal(rows.map(r => r[1]!.slice(1, -1)).join(''), DECIDE_FROM)
})

test('A259: a [session:] tag alone warns "tell that session" on an in-progress row', () => {
  const b = parseBoard('- [~] F9 — Busy [session: cc-1ir0]\n', 'T', 1, 1)
  const s = reduce({ ...onBoard(initial(80, 24, 0), b, team, null), open: ['~'] as Box[], selected: 'F9' }, key('a')).state
  assert.ok(dialogLines(s).includes('  ! F9 is in progress under cc-1ir0 - the owner changes, the box stays; tell that session'), dialogLines(s).join('\n'))
})

test('O6: assign does not offer a done [x] row as a reopen - it says to log a new ticket and runs nothing', () => {
  const d = reduce({ ...s0, selected: 'F4' }, key('a')).state
  assert.equal(d.dialog?.id, 'F4')
  const lines = dialogLines(d)
  assert.ok(!lines.some(l => l.includes('Change  [x]')), lines.join('\n'))
  assert.ok(lines.includes('  ! F4 is done - a failure after done is a new ticket with [src: F4]; assign reopens only a cancelled ticket'), lines.join('\n'))
  const r = reduce(d, key('return'))
  assert.equal(r.effects.length, 0)
  assert.equal(r.state.dialog?.result, 'F4 is done - a failure after done is a new ticket with [src: F4]; assign reopens only a cancelled ticket')
  // a decision on [x] is refused too (ticket-meta refuses decide from [x]); a tester assignment runs
  const dd = reduce(d, key('d')).state
  assert.equal(dd.dialog?.kind, 'decide')
  assert.ok(dialogLines(dd).includes('  ! F4 is done - a failure after done is a new ticket with [src: F4]; decide does not reopen it'), dialogLines(dd).join('\n'))
  assert.equal(reduce(dd, key('return')).effects.length, 0)
  assert.equal(reduce(reduce(d, key('t')).state, key('return')).effects.length, 1)
})

// F248: v on the Tickets tab puts the view back to its default
test('F248: v resets app, who, mine, done, only, the filter picker and the selection; a no-op toast when already default', () => {
  const dirty: State = { ...s0, filter: { app: 'web', who: '@asha', mine: true, showDone: true, only: 'owner:@asha' }, selected: 'F3', expanded: 'F3' }
  const r = reduce(dirty, key('v'))
  assert.deepEqual(r.state.filter, { app: null, who: null, mine: false, showDone: false })
  assert.equal(r.state.selected, null)
  assert.equal(r.state.expanded, null)
  assert.deepEqual(r.effects, [])
  const clean = reduce({ ...s0, selected: null }, key('v'))
  assert.equal(clean.state.toast, 'view already default')
})

test('F283: standalone Workflows run picker transitions (g, click, start new run, select run, e engage, Esc)', () => {
  const list = 'RUN-0011  first run  0/2 done\nRUN-0012  second run  0/2 done\n'
  const chain = '## Stages\n| # | stage | state | owner | heartbeat | landed |\n|---|---|---|---|---|---|\n| 1 | S1 F1 | pending | - | - | |\n## Chain\ndriver: -     hold: -     mode: agents\n### S1 - stage 1 - F1 a\ntickets: F1\n'
  const base = onRuns(reduce(initial(80, 24, 0), key('8')).state, list, { 'RUN-0011': chain, 'RUN-0012': chain })

  // g toggles picker open, Esc closes it
  const open1 = reduce(base, key('g')).state
  assert.equal(open1.runPickerOpen, true)
  assert.equal(open1.runPickerIndex, 1) // RUN-0011 is selected -> index 1
  const closed = reduce(open1, key('escape')).state
  assert.equal(closed.runPickerOpen, false)

  // pointer run-picker-toggle opens picker
  const open2 = point(base, { kind: 'run-picker-toggle' }).state
  assert.equal(open2.runPickerOpen, true)

  // Moving up to index 0 (__new__) and pressing return opens startRun modal
  const atNew = reduce(open2, key('up')).state
  assert.equal(atNew.runPickerIndex, 0)
  const started = reduce(atNew, key('return')).state
  assert.equal(started.runPickerOpen, false)
  assert.ok(started.startRun, 'startRun modal opened')

  // Moving down to RUN-0012 and pressing return selects + expands RUN-0012
  const at12 = reduce(open2, key('down')).state
  assert.equal(at12.runPickerIndex, 2)
  const picked = reduce(at12, key('return')).state
  assert.equal(picked.runPickerOpen, false)
  assert.equal(picked.runsSelected, 'RUN-0012')
  assert.ok(picked.openRunIds.includes('RUN-0012'))
  assert.ok(picked.runsOpen.includes('runs'))

  // Pressing e inside open picker opens engage confirm for that run
  const engaged = reduce(at12, key('e')).state
  assert.equal(engaged.runPickerOpen, false)
  assert.equal(engaged.engage?.id, 'RUN-0012')

  // Pointer run-picker-pick for __new__ and RUN-0012
  assert.ok(point(open2, { kind: 'run-picker-pick', id: '__new__' }).state.startRun)
  const clicked12 = point(open2, { kind: 'run-picker-pick', id: 'RUN-0012' }).state
  assert.equal(clicked12.runPickerOpen, false)
  assert.equal(clicked12.runsSelected, 'RUN-0012')
  assert.ok(clicked12.openRunIds.includes('RUN-0012'))
})
