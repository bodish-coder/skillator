import type { StatusDraft } from '../types'
declare const console: { log(text: string): void }
import { test, expect, mock } from 'claude-code/testing'
import type { On, ProcessRunResult } from 'claude-code'
import type { Engine, MockClock, Mounted, Plugin } from 'claude-code/testing'

// F116: `c` on the Tickets tab - ticket-meta reconcile's proposals as a form inside the
// ops-board pane (B5: no second pane); accept all / pick / none, each accepted row
// written by its ticket-meta subcommand (the mod writes no file), a refusal in the
// toast, then the board re-read.

const BOARD = `# Tickets

## Open

- [~] F3 — cart drawer keeps items on reload [owner: @vidul] (@cc-4ae496)
- [!] B2 — /orders 500s past page 3 (blocked: F1)
- [ ] B1 — button focus ring missing
- [ ] B7 — pairing screen, needs an owner live look
- [~] F8 — sync worker
- [!] B9 — vendor SDK (blocked: the vendor fix)

## Closed

- [x] F1 — product grid on the home page
`
const PROPOSALS = `B2 [!] -> [ ]  blocked on F1, now done
B1 [ ] -> [~]  2 commits name it, newest abc1234
B7 [ ] -> [%]  code landed in abc1235; the owner must confirm: a live check
F8 [~] -> [!]  RUN-0001 stage 1 failed
B9 [!] -> [!]  evidence unclear: blocked on 'the vendor fix', no ticket to check
`
const META = '/s/skills/tickets-zordon/scripts/ticket-meta'
const sh = (...a: string[]) => ['/bin/sh', META + '.sh', ...a]

type World = {
  failOpen?: boolean
  files: Record<string, string>
  runs: (readonly string[])[]
  opens: { id: string; focus?: true; closeOnEscape?: true }[]
  closes: string[]
  toasts: string[]
  writes: string[]
  boardReads: number
  answer: (argv: readonly string[]) => ProcessRunResult | null | Promise<ProcessRunResult | null>
}
const ran = (stdout: string, exitCode = 0, stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

function world(on: On, files: Record<string, string>): [World, MockClock] {
  const w: World = { files: { ...files, [META + '.sh']: '#!/bin/sh\n', '/bin/node': 'node', '/s/skills/holo-r2d2/scripts/holo.mjs': 'holo' }, runs: [], opens: [], closes: [], toasts: [], writes: [], boardReads: 0, answer: () => null }
  const at = (p: string) => w.files[p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')]
  const clock = mock.clock(on, { now: 1_000_000 })
  mock.env(on, { SKILLATOR_ROOT: '/s', PATH: '/bin' })
  mock.store(on)
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.repo', () => ({ value: { root: '/r', remote: null, internal: false, name: 'r' } }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('fs.stat', ($, e) => {
    const f = at(e.path)
    return f !== undefined ? { value: { kind: 'file' as const, size: f.length, mtimeMs: 1000, isLink: false } } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.exists', ($, e) => ({ value: at(e.path) !== undefined }))
  on('fs.read', ($, e) => {
    if (e.path.replace(/\\/g, '/').endsWith('/TICKETS.md')) w.boardReads++
    const f = at(e.path)
    return f !== undefined ? { value: f } : { deny: 'ENOENT ' + e.path }
  })
  on('fs.write', ($, e) => { w.writes.push(e.path); return { deny: 'the mod must not write files' } })
  on('process.run', async ($, e) => {
    if (e.argv.join(' ') === 'git config user.email') return { value: ran('vidul@ikran.in\n') }
    // F245: the board opening reads the Teams inbound mode (graph show) - a background read, as pending's is
    if (e.argv.some(a => /(pending|relay-morpheus)\.(sh|ps1)$/.test(a)) || e.argv.includes('--git-common-dir') || e.argv.includes('@{upstream}..HEAD')
      || (/team\.mjs$/.test(e.argv[1] ?? '') && e.argv[2] === 'graph' && e.argv[3] === 'show')) return { value: ran('', 1, 'not in this test') }
    w.runs.push(e.argv)
    return { value: (await w.answer(e.argv)) ?? ran('', 1, 'unexpected call') }
  })
  on('ui.open', ($, e) => { if (w.failOpen) throw new Error('cannot open'); w.opens.push({ id: e.id, focus: e.focus, closeOnEscape: e.closeOnEscape }); return { value: { isPlaced: true as const } } })
  on('ui.close', ($, e) => { w.closes.push(e.id); return { value: undefined } })
  on('ui.toast', ($, e) => { w.toasts.push(e.text); return { value: undefined } })
  on('ui.status', () => ({ value: undefined }))
  on('ui.focus', { plugin: '*' }, () => ({}))
  return [w, clock]
}

// Another plugin closing the pane stands for Esc (the same ui.close chain); peek reads state.
const PEEK: Plugin = {
  name: 'peek',
  register(on) {
    on('command.run', { command: 'close' }, async ($, e) => { await $.ui.close({ id: e.args }); return { text: 'closed' } })
    on('command.run', { command: 'peek' }, async ($) => ({ text: JSON.stringify((await $.state.get({ plugin: 'ops-board', key: 'status' })).value ?? null) }))
  },
}
const WITH = { plugins: [PEEK] }
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 120 } }
const form = async ($: Engine) => JSON.parse((await $.command.run({ command: 'peek', args: '', ...RUN })).text ?? 'null') as unknown

const SURFACES = ['terminal', 'desktop'] as const
type Surface = (typeof SURFACES)[number]
const PROPS = { title: 'ops board', isFocused: true, bodyColumns: 120, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 40 }, view: {} }

async function start($: Engine, clock: MockClock, surface: Surface): Promise<Mounted<Surface, 'Pane'>> {
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  await clock.settle()
  return $.ui.mount({ plugin: 'ops-board', surface, component: 'Pane', requestId: 'ops-board', props: PROPS })
}
const head = async (pane: Mounted<Surface, 'Pane'>, box: string) => (await pane.find({ key: 'head:' + box }))?.text


const ROW = '[>] F91 - Later [owner: @vidul] (deferred: after release) (@cc-old:vidul:run)'
const FIXTURE = '# Tickets\n\n- ' + ROW + '\n'
const focus = ($: Engine, element: string) => $.ui.focus({ component: 'Pane', requestId: 'ops-board', plugin: 'ops-board', element, origin: { kind: 'person' } })
async function typeId(pane: Mounted<Surface, 'Pane'> | Mounted<'terminal', 'Pane'> | Mounted<'desktop', 'Pane'>, id = 'f91') {
  await pane.input({ key: 'status:ticket', text: id, kind: 'change' })
}
for (const surface of SURFACES) {
  test(`${surface}: F116 typed status writes once, preserves snapshot and refreshes`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
    w.answer = argv => {
      if (argv[2] !== 'status') return null
      w.files['/r/TICKETS.md'] = FIXTURE.replace('[>]', '[ ]').replace(' (deferred: after release)', '')
      return ran('F91 pending')
    }
    const pane = await start($, clock, surface)
    expect((await pane.find({key:'key:status'}))?.props.hotkey).toBe('s')
    expect((await pane.find({key:'key:help'}))?.props.hotkey).toBe('h')
    await pane.press({key:'key:status'})
    await typeId(pane)
    expect(await pane.find({key:'key:status'})).toBeUndefined()
    await pane.press({key:'status:pending'})
    await pane.press({key:'status:apply'})
    expect(w.runs).toEqual([sh('status', 'F91', 'pending', ROW)])
    expect(await form($)).toBeNull()
    expect(await head(pane, '>')).toBeUndefined()
    expect(w.writes).toEqual([])
    await pane.unmount()
  })
  test(`${surface}: F116 reason literal argv and refusal keeps draft usable`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
    w.answer = () => ran('', 1, 'ticket-meta: owned by another person')
    const pane = await start($, clock, surface)
    await pane.press({key:'key:status'}); await typeId(pane)
    await pane.press({key:'status:deferred'})
    const reason = String.raw`waiting "quoted" C:\new\test --flag`
    await pane.input({key:'status:reason', text:reason, kind:'change'})
    await pane.press({key:'status:apply'})
    expect(w.runs).toEqual([sh('status','F91','deferred',ROW,reason)])
    expect(await form($)).toMatchObject({reason, target:'deferred', busy:false})
    expect((await pane.find({key:'status:result'}))?.text).toContain('owned by another person')
    expect(await pane.find({key:'status:apply'})).not.toBeUndefined()
    await pane.unmount()
  })
  test(`${surface}: F116 help only invokes allowlisted holo and retains path`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
    w.answer = () => ran('holo: ticket F91 -> /r/.skillator/holo/ticket-F91.html\n')
    const pane = await start($, clock, surface)
    await pane.press({key:'key:help'}); await typeId(pane)
    await pane.press({key:'status:help'})
    expect(w.runs).toEqual([['/bin/node','/s/skills/holo-r2d2/scripts/holo.mjs','--ticket','F91','--html']])
    expect((await pane.find({key:'status:path'}))?.text).toBe('/r/.skillator/holo/ticket-F91.html')
    expect(w.writes).toEqual([])
    await pane.unmount()
  })
}
for (const cols of [40,60,80,120]) test(`F116 focus and mounted status frames ${cols}`, WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
  await $.session.start({cwd:'/r',surface:'terminal',isInteractive:true}); await clock.settle()
  const pane = await $.ui.mount({plugin:'ops-board',surface:'terminal',component:'Pane',requestId:'ops-board',props:{...PROPS,bodyColumns:cols}})
  await pane.press({key:'key:status'})
  const capture = async (label: string) => console.log('F116 FRAME '+JSON.stringify({cols,label,mode:'mounted primitive tree',tree:await pane.drawn(),notChecked:'physical emulator/font/raw keys and live B15/B17'}))
  await capture('empty')
  await focus($,'status:ticket'); await typeId(pane,'pbdcsh')
  expect((await pane.findAll({type:'Button'})).filter(b=>b.props.hotkey)).toEqual([])
  expect(await form($)).toMatchObject({id:'pbdcsh'})
  await typeId(pane); await focus($,'status:deferred'); await pane.press({key:'status:deferred'})
  expect((await pane.find({key:'status:pending'}))?.props.hotkey).toBe('p')
  expect(await pane.find({key:'status:blocked'})).toBeUndefined()   // M7: [>] -> [!] is not drawn
  expect((await pane.find({key:'status:deferred'}))?.props.hotkey).toBe('d')
  await focus($,'status:reason'); await pane.input({key:'status:reason',text:'pbdcsh',kind:'change'})
  expect((await pane.findAll({type:'Button'})).filter(b=>b.props.hotkey)).toEqual([])
  expect(w.runs).toEqual([])
  await capture('reason input')
  await focus($,'status:apply'); await capture('choices and apply')
  w.answer = () => ran('',1,'refused: '+ 'long explanation '.repeat(12))
  await pane.input({key:'status:reason',text:'long reason '.repeat(16),kind:'change'})
  await pane.press({key:'status:apply'}); await capture('long reason and refusal')
  w.answer = () => ran('holo: ticket F91 -> /very/long/'+ 'folder/'.repeat(20)+'ticket-F91.html')
  await pane.press({key:'status:help'}); await capture('long help path')
  await pane.press({key:'status:cancel'}); expect(await form($)).toBeNull()
  await capture('cancel returns to tickets'); await pane.unmount()
})


test('F116 two rapid Apply presses before completion issue one writer; error unlocks form', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
  let complete!: (r: ProcessRunResult) => void, entered!: () => void
  const started = new Promise<void>(r => { entered = r })
  const result = new Promise<ProcessRunResult>(r => { complete = r })
  w.answer = () => { entered(); return result }
  const pane = await start($,clock,'terminal')
  await pane.press({key:'key:status'}); await typeId(pane); await pane.press({key:'status:pending'})
  const first = pane.press({key:'status:apply'}), second = pane.press({key:'status:apply'})
  await started
  expect(w.runs).toHaveLength(1)
  complete(ran('',1,'timeout: check the board before retrying'))
  await Promise.all([first,second])
  expect(w.runs).toHaveLength(1)
  expect(await form($)).toMatchObject({busy:false,target:'pending',id:'f91'})
  expect(await pane.find({key:'status:apply'})).not.toBeUndefined()
  await pane.unmount()
})


test('F116 selected row resolves while collapsed header never targets hidden child; state exclusions do not execute', WITH, async ($, on) => {
  const [w,clock] = world(on,{'/r/TICKETS.md':FIXTURE+'- [~] F92 - Active\n'})
  const pane=await start($,clock,'terminal')
  await focus($,'row:F91')
  await pane.press({key:'key:status'})
  expect(await form($)).toMatchObject({id:''})
  await pane.press({key:'status:cancel'}); await pane.press({key:'head:>'}); await focus($,'row:F91')
  await pane.press({key:'key:status'}); expect(await form($)).toMatchObject({id:'F91',expectedRow:ROW,target:null})
  await typeId(pane,'F92'); expect(await pane.find({key:'status:pending'})).toBeUndefined()
  await typeId(pane,'unknown'); expect(await pane.find({key:'status:apply'})).toBeUndefined()
  expect(w.runs).toEqual([]); await pane.unmount()
})


test('F116 rapid successful Apply refreshes once; detached completion cannot overwrite a reopened draft', WITH, async ($, on) => {
  const [w,clock]=world(on,{'/r/TICKETS.md':FIXTURE})
  let complete!: (r: ProcessRunResult) => void, entered!: () => void
  const started=new Promise<void>(r=>{entered=r}), result=new Promise<ProcessRunResult>(r=>{complete=r})
  w.answer=()=>{entered();return result}
  const pane=await start($,clock,'terminal')
  await pane.press({key:'key:status'});await typeId(pane);await pane.press({key:'status:pending'})
  const reads=w.boardReads
  const first=pane.press({key:'status:apply'}),second=pane.press({key:'status:apply'})
  await started
  console.log('F116 FRAME '+JSON.stringify({cols:120,label:'busy applying',mode:'mounted primitive tree',tree:await pane.drawn()}))
  await $.command.run({command:'close',args:'ops-board',...RUN})
  await pane.press({key:'key:status'});await typeId(pane)
  w.files['/r/TICKETS.md']=FIXTURE.replace('[>]','[ ]').replace(' (deferred: after release)','')
  complete(ran('updated'))
  await Promise.all([first,second])
  expect(w.runs).toHaveLength(1);expect(w.boardReads-reads).toBe(1)
  expect(await form($)).toMatchObject({id:'f91',target:null,busy:false,expectedRow:ROW,result:null})
  await pane.unmount()
})


test('F116 rapid help claims once and errors preserve an editable form', WITH, async ($, on) => {
  const [w,clock]=world(on,{'/r/TICKETS.md':FIXTURE})
  let complete!: (r: ProcessRunResult) => void, entered!: () => void
  const started=new Promise<void>(r=>{entered=r}), result=new Promise<ProcessRunResult>(r=>{complete=r})
  w.answer=()=>{entered();return result}
  const pane=await start($,clock,'terminal')
  await pane.press({key:'key:help'});await typeId(pane)
  const first=pane.press({key:'status:help'}),second=pane.press({key:'status:help'})
  await started;complete(ran('',127,'Node unavailable'));await Promise.all([first,second])
  expect(w.runs).toHaveLength(1);expect(await form($)).toMatchObject({busy:false,helpPath:null,result:'Node unavailable'})
  expect(await pane.find({key:'status:ticket'})).not.toBeUndefined();await pane.unmount()
})


test('F116 successful completion clear retries against a new generation without erasing it or reopening the pane', WITH, async ($, on) => {
  const [w,clock]=world(on,{'/r/TICKETS.md':FIXTURE})
  w.answer=()=>ran('updated')
  let replacement: StatusDraft | null=null, injected=false
  on('state.set', async ($,e,next)=>{
    if (!injected && replacement && e.plugin==='ops-board' && e.key==='status' && e.value===null && e.previous?.busy) {
      injected=true
      // A concurrent new draft wins the version before the old clear reaches storage.
      await next({...e,value:replacement})
      // The SDK returns isSet:false here and re-executes production's update callback.
    }
    return next(e)
  })
  const pane=await start($,clock,'terminal')
  await pane.press({key:'key:status'});await typeId(pane);await pane.press({key:'status:pending'})
  const original=await form($) as StatusDraft
  replacement={...original,generation:original.generation+100,target:'blocked',reason:'new unsent reason',busy:false}
  const opens=w.opens.length
  await pane.press({key:'status:apply'})
  expect(injected).toBe(true);expect(await form($)).toEqual(replacement)
  expect(w.runs).toHaveLength(1);expect(w.opens.length).toBe(opens)
  await pane.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: F174 Decide opens chooser and routes (a) assign, (h) holo-ticket read-only, (q) CLI questions prompt, Esc and unknown-ID`, WITH, async ($, on) => {
    const [w, clock] = world(on, { '/r/TICKETS.md': FIXTURE })
    const submits: string[] = []
    let drop: string | null = 'removed from the queue'
    let hold: Promise<void> | null = null
    on('prompt.submit', async ($, e) => { submits.push(e.text); await hold; return drop !== null ? { drop } : { text: e.text } })
    w.answer = argv => {
      if (argv.includes('--ticket')) return ran('ok -> /r/.skillator/holo/ticket-F91.html (standalone page)\n')
      return ran('')
    }
    const pane = await start($, clock, surface)

    // 1. No ticket selected (header focused) opens Decide chooser with empty autoFocus Ticket input and disarms hotkeys
    await focus($, 'head:>')
    await pane.press({ key: 'key:decide' })
    expect((await pane.find({ key: 'status:title' }))?.text).toBe('Decide a ticket  Esc cancels')
    expect((await pane.find({ key: 'status:ticket' }))?.props.value).toBe('')
    expect((await pane.find({ key: 'status:ticket' }))?.props.autoFocus).toBe(true)
    expect((await pane.find({ key: 'status:cancel' }))?.props.hotkey).toBeUndefined()
    expect(await pane.find({ key: 'decide:assign' })).toBeUndefined()
    expect(await pane.find({ key: 'status:help' })).toBeUndefined()
    expect(await pane.find({ key: 'decide:questions' })).toBeUndefined()

    // 2. Unknown ID shows no such ticket and offers no chooser actions
    await typeId(pane, 'F404')
    // The mock drops a Text's key (it keeps Box, Button and Input keys): match the text.
    expect(await pane.find({ type: 'Text', text: 'no such ticket' })).toBeTruthy()
    expect(await pane.find({ key: 'decide:assign' })).toBeUndefined()
    expect(await pane.find({ key: 'status:help' })).toBeUndefined()
    expect(await pane.find({ key: 'decide:questions' })).toBeUndefined()

    // 3. Esc cancels the chooser back to Tickets view
    await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
    expect(await pane.find({ key: 'status:title' })).toBeUndefined()

    // 4. Select F91 and press Decide -> chooser shows (a), (h) decision page, (q) MCQ decision with armed hotkeys
    await pane.press({ key: 'head:>' })
    await focus($, 'row:F91')
    await pane.press({ key: 'key:decide' })
    expect((await pane.find({ key: 'status:title' }))?.text).toBe('Decide F91  Esc cancels')
    expect((await pane.find({ key: 'decide:assign' }))?.props.hotkey).toBe('a')
    expect((await pane.find({ key: 'status:help' }))?.props.hotkey).toBe('h')
    expect((await pane.find({ key: 'status:help' }))?.text).toMatch(/decision page/i)
    expect((await pane.find({ key: 'decide:questions' }))?.props.hotkey).toBe('q')
    expect((await pane.find({ key: 'decide:questions' }))?.text).toBe('MCQ decision')
    expect((await pane.find({ key: 'status:cancel' }))?.props.hotkey).toBe('c')

    // 5. (h) Holo decision page runs holo.mjs --ticket F91 --html, shows path, and writes nothing to the board
    const runsBefore = w.runs.length
    await pane.press({ key: 'status:help' })
    const holoRuns = w.runs.slice(runsBefore).filter(a => a[0] !== 'git')
    expect(holoRuns).toEqual([['/bin/node', '/s/skills/holo-r2d2/scripts/holo.mjs', '--ticket', 'F91', '--html']])
    expect((await pane.find({ key: 'status:path' }))?.text).toBe('/r/.skillator/holo/ticket-F91.html')
    expect(w.toasts.at(-1)).toBe('/r/.skillator/holo/ticket-F91.html')
    expect(w.writes).toEqual([])

    // 6. (q) Decide by questions in CLI submits plain ticket-naming prompt via $.prompt.submit, closes chooser, no board write
    const runsBeforeQ = w.runs.length
    await pane.press({ key: 'decide:questions' })                 // A282: dropped - the form stays and says why
    expect(await pane.find({ type: 'Text', text: 'Not sent: removed from the queue' })).toBeTruthy()
    expect(w.toasts.some(t => t.startsWith('✓ Sent to session'))).toBe(false)
    // A282: the form closed while the prompt waited - the answer is said all the same, and a form opened since stays
    for (const reopened of [false, true]) for (const why of ['removed from the queue', null]) {
      let release = () => {}
      hold = new Promise<void>(r => { release = r }); drop = why
      const asked = pane.press({ key: 'decide:questions' })
      while (!submits.length) await clock.settle()
      await $.command.run({ command: 'close', args: 'ops-board', ...RUN })
      if (reopened) {
        await pane.press({ key: 'key:decide' })
        await pane.press({ key: 'decide:questions' })            // A290: ignored while the first waits, and says so
        expect(w.toasts.at(-1)).toBe('ops board: still working - one moment')
        expect(submits).toHaveLength(1)
      }
      const opens = w.opens.length
      release(); await asked; await clock.settle()
      expect(w.toasts.at(-1)!.startsWith(why ? `■ Not sent: ${why} - ` : '✓ Sent to session: ')).toBe(true)
      expect(w.opens.length).toBe(opens)
      expect((await pane.find({ key: 'status:title' })) !== undefined).toBe(reopened)
      if (!reopened) await pane.press({ key: 'key:decide' })
      submits.length = 0
    }
    // a prompt that entered is never said not sent, also when the board cannot be opened again after it
    hold = null; drop = null; submits.length = 0; w.failOpen = true
    const said = w.toasts.length
    await pane.press({ key: 'decide:questions' }).catch(() => {})
    await clock.settle()
    expect(w.toasts.slice(said).map(t => t.slice(0, 6))).toEqual(['✓ Sent'])
    w.failOpen = false; submits.length = 0
    if (!(await pane.find({ key: 'status:title' }))) await pane.press({ key: 'key:decide' })
    await pane.press({ key: 'decide:questions' })
    expect(w.runs.slice(runsBeforeQ).filter(a => a[0] !== 'git')).toEqual([])
    expect(submits).toHaveLength(1)
    expect(submits[0]).toContain('F91')
    expect(submits[0]).toContain('AskUserQuestion')
    expect(submits[0]).toContain('ticket-meta decided')
    expect(submits[0]).not.toMatch(/^\//)
    expect(await pane.find({ key: 'status:title' })).toBeUndefined()
    expect(w.writes).toEqual([])

    // 7. (a) Assign a decider routes into today's assign form with kind='decide'
    await pane.press({ key: 'key:decide' })
    await pane.press({ key: 'decide:assign' })
    expect((await pane.find({ key: 'form:title' }))?.text).toBe('Assign F91 for a decision  Esc cancels')
    expect((await pane.find({ key: 'kind:decision' }))?.text).toBe('(•) decision')
    await pane.press({ key: 'cancel' })

    // 8. F175: Tickets-page key:questions (u ask) submits the board-wide decideQuestionsPrompt() with no board write
    const askBtn = await pane.find({ key: 'key:questions' })
    expect(askBtn?.props.hotkey).toBe('u')
    expect(askBtn?.text).toBe('ask')
    await pane.press({ key: 'key:questions' })
    expect(submits).toHaveLength(2)
    expect(submits[1]).toContain('[?]')
    expect(submits[1]).toContain('queue --all')
    expect(submits[1]).toContain('ticket-meta decided')
    expect(submits[1]).toContain('relay-morpheus answer')
    expect(submits[1]).not.toMatch(/^\//)
    expect(w.writes).toEqual([])
    await pane.unmount()
  })
}


// F207: Close in the status dialog - a [%] ticket closes only with the reason there was no live
// test (owner P2: required), or fails; a [^] ticket closes or fails on the live tester's word. One argv each.
const LIVE_BOARD = '# Tickets\n\n- [%] F91 - Built [tester: @vidul] (testing: unit run)\n- [^] F92 - In live test [live-tester: @vidul]\n- [~] F93 - Working\n'
test('F207 Close: a [%] ticket offers the two no-live reasons or fail; "planned for system test" runs tested --no-live system-test', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': LIVE_BOARD })
  w.answer = argv => {
    if (argv[2] !== 'tested') return null
    w.files['/r/TICKETS.md'] = LIVE_BOARD.replace('- [%] F91 - Built [tester: @vidul] (testing: unit run)', '- [x] F91 - Built [tester: @vidul] (testing: unit run) (no live test: planned for system test)')
    return ran('- [x] F91 - Built [tester: @vidul] (testing: unit run) (no live test: planned for system test)')
  }
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'f91')
  expect(await pane.find({ key: 'status:pending' })).toBeUndefined()
  for (const k of ['status:close-system-test', 'status:close-not-possible', 'status:fail']) expect(await pane.find({ key: k })).toBeDefined()
  expect(await pane.find({ key: 'status:close' })).toBeUndefined()
  expect(await pane.find({ key: 'status:apply' })).toBeUndefined()
  await pane.press({ key: 'status:close-system-test' })
  expect(await form($)).toMatchObject({ target: 'close-system-test' })
  await pane.press({ key: 'status:apply' })
  expect(w.runs).toEqual([sh('tested', 'F91', 'pass', '--no-live', 'system-test')])
  expect(await form($)).toBeNull()
  expect(w.writes).toEqual([])
  await pane.unmount()
})
test('close a documentation ticket directly from the Ops Board status pane', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': '# Tickets\n\n- [ ] D2 — Analysis recorded [Findings](docs/findings.md)\n' })
  w.answer = argv => argv[2] === 'done' ? ran('- [x] D2 — Analysis recorded [Findings](docs/findings.md)') : null
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'd2')
  expect(await pane.find({ key: 'status:close-system-test' })).toBeUndefined()
  expect((await pane.find({ key: 'status:documented' }))?.text).toContain('Mark documentation complete')
  await pane.press({ key: 'status:documented' })
  await pane.press({ key: 'status:apply' })
  expect(w.runs).toEqual([sh('done', 'D2', 'Documented in docs/findings.md')])
  expect(await form($)).toBeNull()
  await pane.unmount()
})

test('F207 Close: a [^] ticket offers pass or fail only; fail runs tested fail; an in-progress ticket offers none', WITH, async ($, on) => {
  const [w, clock] = world(on, { '/r/TICKETS.md': LIVE_BOARD })
  w.answer = argv => (argv[2] === 'tested' ? ran('- [~] F92 - In live test [live-tester: @vidul]') : null)
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'F93')
  for (const k of ['status:close', 'status:fail', 'status:apply']) expect(await pane.find({ key: k })).toBeUndefined()
  await typeId(pane, 'F92')
  expect(await pane.find({ key: 'status:close' })).toBeDefined()
  expect(await pane.find({ key: 'status:close-system-test' })).toBeUndefined()
  expect(await pane.find({ key: 'status:close-not-possible' })).toBeUndefined()
  await pane.press({ key: 'status:fail' })
  await pane.press({ key: 'status:apply' })
  expect(w.runs).toEqual([sh('tested', 'F92', 'fail')])
  await pane.unmount()
})

test('A259 status on an in-progress ticket with only a [session:] tag warns to tell that session', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD.replace('- [~] F8 — sync worker', '- [~] F8 — sync worker [session: cc-1ir0]') })
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'F8')
  expect((await pane.find({ key: 'status:warn' }))?.text).toBe('! F8 is in progress under cc-1ir0 - tell that session')
  await pane.unmount()
})

test('F216 status on an in-progress ticket held by a session warns to tell that session; one with no session does not', WITH, async ($, on) => {
  const [, clock] = world(on, { '/r/TICKETS.md': BOARD })
  const pane = await start($, clock, 'terminal')
  await pane.press({ key: 'key:status' })
  await typeId(pane, 'F3')
  expect((await pane.find({ key: 'status:warn' }))?.text).toBe('! F3 is in progress under @cc-4ae496 - tell that session')
  await typeId(pane, 'F8')
  expect(await pane.find({ key: 'status:warn' })).toBeUndefined()
  await pane.unmount()
})
