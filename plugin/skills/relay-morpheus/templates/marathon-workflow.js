// marathon-workflow.js - relay-morpheus's Workflow script template (F73).
// /gauntlet-plan copies it beside the run file - .skillator/run-<0000>-<slug>.md ->
// .skillator/run-<0000>-<slug>.workflow.js - and fills `meta` and `PLAN` (nothing below them).
// /gauntlet-run runs it for one phase at a time:
//   First: args = {phase: 1, triage: true, stages: [12]} (read-only, before dispatch).
//   After dispatch: args = {phase: 1, prepare: true, accepted, worktrees}.
//   After host build, checks and routing: args = {phase: 1, accepted, worktrees, checked, models}.
//   Last, once, after the final stage landed (F213): args = {shifu: true, repo, tickets: [{ticket, row}], models} - one fresh
//   verify-shifu verifier per PLAN ticket the run moved to Coded; returns {stage, id, verdict, evidence, checks, seatUsage} rows,
//   and for a ticket not in PLAN a row with verdict null, 'not verified (not in plan)' - no verifier runs for it.
// args.phase   - the phase to run, 1-based.
// args.worktrees - stage number -> the worktree `chain dispatch` named for it (a stage worktree
//                when another stage was in flight); missing = PLAN.runWorktree.
// PLAN.mode (F112) is the plan shape: 'sequential' = one ticket per phase, 'parallel' = file-disjoint tickets, 'parallel <N>' = at most N; the check below refuses a wider phase.
// PLAN.owners (F212) is data for the host: the owner handles /gauntlet-plan was given, passed as SKILLATOR_PICK_OWNERS on each chain next and
// chain dispatch call only (sh: SKILLATOR_PICK_OWNERS=@h sh relay-morpheus.sh chain next; PowerShell: set, run and Remove-Item Env: in one
// command line) - never set for the session; cleared when the run ends.
// Returns one row per ticket: {stage, code, ticket, worktree, verdict}; verdict null = the agent died.
// Agents: Workflow triages and verifies. The host keeps the implementer resumable across checks. Pure ASCII.
// The agents never touch the board: each ticket is [~] and claimed before its phase runs - chain dispatch
// claims it (F80), and RM board <ID> '~' claims an unowned one again on the flip, as ticket-meta start does (F106).
// A landed ticket goes to Coded [c] with ticket-meta coded <ID> (SKILLATOR_MODE=workflow TEAMS_STATUS_POSTS=off) - never done x: the closing verify-shifu
// pass selects it; PASS and OWNER move it to Testing [%] with a [verified:] tag, FAIL back to In progress [~]; done stays a separate close (live test or --no-live, F207).
// Hosts with no Workflow tool read meta and PLAN as data and never execute this file -
// relay-morpheus references/marathon.md, "Run without the Workflow tool".

export const meta = {
  name: 'marathon-RUN-0000',
  description: 'RUN-0000 <title> (<mode>): one implementer per ticket, phases serial where tickets share files, one verifier per ticket in its phase, then one closing verify-shifu pass',
  phases: [
    { title: 'Phase 1', detail: '<tickets in phase 1, e.g. F1 F2>' },
    { title: 'Verify', detail: 'verify-shifu: one fresh verifier per ticket the run moved to Coded (F213)' },
  ],
}

// One inner array per phase. Tickets in one phase share no file; a ticket sharing a file with an
// earlier one sits in a later phase (its `chain plan` has --after that stage). `prompt` is the
// stage's prompt file, verbatim - the same text `chain plan --prompt-file` stored in the run file.
// With grayskull-power on (.skillator/grayskull.md present) that text opens with this line (A155):
// Load skillator:code-yoda first (restraint, full): the smallest diff that meets the ticket - no speculative abstraction, no new dependency, no refactor outside the ticket, no ceremony; run its review lens on your diff before /code-review and cut what it flags.
const PLAN = {
  run: 'RUN-0000',
  runWorktree: '<the run worktree init printed>',
  mode: 'sequential', // 'sequential' | 'parallel' | 'parallel <N>' - the mode /gauntlet-plan or /gauntlet-run was given (F112)
  owners: [], // F212: the owner handles /gauntlet-plan was given, e.g. ['@sher'] - /gauntlet-run passes them as SKILLATOR_PICK_OWNERS per chain next / chain dispatch call
  phases: [
    [
      { stage: 0, code: 'XXXX', ticket: 'F0', files: ['<path>'], done: '<the ticket Done line>', prompt: '<prompt file text>' },
    ],
  ],
}

// ---- nothing below is edited per run ----

const VERDICT = {
  type: 'object',
  properties: {
    ticket: { type: 'string' },
    passed: { type: 'boolean' },
    sha: { type: 'string', description: 'the short sha of the commit that does the ticket, or empty' },
    evidence: { type: 'string', description: 'the check that ran now and what it printed' },
    why: { type: 'string', description: 'on passed:false, what is missing or wrong' },
    parked: {
      type: 'object',
      properties: {
        question: { type: 'string' }, header: { type: 'string', maxLength: 8 },
        options: { type: 'array', minItems: 2, maxItems: 4, items: { type: 'object', properties: { label: { type: 'string' }, does: { type: 'string' }, hurts: { type: 'string' } } } },
        recommended: { type: 'string' }, default: { type: 'string' }, reason: { enum: ['taste', 'fact', 'conflict'] },
        genuine: { type: 'boolean' }, gated: { type: 'string' }, files: { type: 'array', minItems: 1, items: { type: 'string' } },
        done: { type: 'string' }, stop: { enum: ['none', 'destructive', 'security', 'outside', 'scope', 'repro'] },
      },
      required: ['question', 'header', 'options', 'default', 'reason', 'genuine', 'gated', 'files', 'stop'],
    },
  },
  required: ['ticket', 'passed', 'sha', 'evidence'],
}

const cap = PLAN.mode === 'sequential' ? 1 : /^parallel \d+$/.test(PLAN.mode) ? Number(PLAN.mode.slice(9)) : PLAN.mode === 'parallel' ? Infinity : NaN
if (Number.isNaN(cap) || (PLAN.mode !== 'sequential' && PLAN.mode !== 'parallel' && (!Number.isSafeInteger(cap) || cap < 2))) throw new Error(`PLAN.mode must be 'sequential', 'parallel' or 'parallel <N>' - got ${JSON.stringify(PLAN.mode)}`)
PLAN.phases.forEach((p, i) => {
  if (p.length > cap) throw new Error(`PLAN.mode ${PLAN.mode} needs ${cap === 1 ? 'one ticket per phase' : `at most ${cap} tickets per phase`} - phase ${i + 1} holds ${p.length}`)
})

const shifu = !!args && args.shifu === true
const k = args && args.phase
if (!shifu && (!Number.isInteger(k) || k < 1 || k > PLAN.phases.length)) {
  throw new Error(`args.phase must be 1..${PLAN.phases.length}`)
}
const planned = shifu ? [] : PLAN.phases[k - 1]
const wts = (args && args.worktrees) || {}
const wtOf = it => wts[String(it.stage)] || PLAN.runWorktree
const title = shifu ? 'Verify' : `Phase ${k}`

const TRIAGE = {
  type: 'object',
  properties: {
    ticket: { type: 'string' },
    verdict: { enum: ['ACCEPT', 'NEEDS-INFO', 'REJECT'] },
    scope: { type: 'string', minLength: 1, maxLength: 500 },
    risk: { enum: ['low', 'medium', 'high'] },
    why: { type: 'string', minLength: 1, maxLength: 500 },
    parked: VERDICT.properties.parked,
  },
  required: ['ticket', 'verdict', 'scope', 'risk', 'why'],
}

const triage = it => `Triage ticket ${it.ticket} (stage ${it.stage}) in ${PLAN.run} before spec or build.
Read only. Inspect the ticket, its Done line, the planned files and enough of the repo to judge the work.
Do not edit, commit, write a spec, build, or ask the owner.
Done = ${it.done}
Planned files: ${it.files.join(', ')}. Worktree: ${PLAN.runWorktree}
Stage prompt (read as context only):
---
${it.prompt}
---
ACCEPT when the work is worth doing and its scope is actionable. Resolve routine choices from evidence.
NEEDS-INFO when scope or value depends on an owner-only decision. Include a genuine parked question with
2-4 options, default, and affected files. Stops must be reported with the existing parked.stop field.
REJECT when the work is already satisfied, superseded, or lacks a justified outcome. Give the specific reason.
Keep accepted scope inside the planned file boundary. Use the existing scope stop for a required expansion.
Report scope and why as single lines. Risk: low for local reversible work, medium for integration or
user-facing behavior, high for auth, money, concurrency, or shared contracts.`

const isAccepted = (it, result) => result?.ticket === it.ticket && result.verdict === 'ACCEPT' &&
  ['low', 'medium', 'high'].includes(result.risk) &&
  [result.scope, result.why].every(value => typeof value === 'string' && value.trim() &&
    value.length <= 500 && !/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value))

// Agent responses contain schema data. Metering comes from the host, outside that data.
const seatUsage = new Map()
const measuredAgent = async (it, seat, prompt, options) => {
  const startedAt = Date.now()
  const records = seatUsage.get(it.stage) ?? []
  const id = `workflow-${args.usageId ?? startedAt}-${it.stage}-${seat}-${records.length}`
  const record = { id, seat, startedAt, elapsedMs: null }
  records.push(record)
  seatUsage.set(it.stage, records)
  try {
    return await agent(prompt, options)
  } catch (error) {
    log(`${it.code} ${seat} did not return: ${error}`)
    return null
  } finally {
    const endedAt = Date.now()
    if (endedAt >= startedAt) record.elapsedMs = endedAt - startedAt
  }
}

// F213: the closing verify-shifu pass - one fresh verifier per ticket the run moved to Coded.
const SHIFU = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    verdict: { enum: ['PASS', 'FAIL', 'OWNER'] },
    evidence: { type: 'string', minLength: 1, description: 'one line, no parentheses or asterisks' },
    checks: { type: 'array', items: { type: 'string' }, description: 'each check that ran now and what it printed' },
  },
  required: ['id', 'verdict', 'evidence'],
}

const shifuPrompt = it => `You are a fresh verify-shifu verifier for one ticket of ${PLAN.run}. Read and run tests only: never edit code, commit, or touch TICKETS.md.
Ticket ${it.ticket}. Repo root: ${args.repo} - use git -C "<repo root>" and absolute paths, never cd.
Its board row, now in Coded:
---
${it.row}
---
Done = ${it.done}
Re-check every Done criterion against evidence gathered now, including its named tests, files, and relevant commits.
Return PASS, FAIL, or OWNER with concrete evidence. Preserve owner-only requirements such as an owner's visual check, account, or device as OWNER. Missing or failing checks are FAIL; say what failed and why when known.
Set id to ${it.ticket}. evidence is one line without parentheses or asterisks; list each check that ran in checks.`

if (shifu) {
  const all = PLAN.phases.flat()
  const inPlan = t => all.some(it => it.ticket === t.ticket)
  if (typeof args.repo !== 'string' || !args.repo || !Array.isArray(args.tickets) ||
      args.tickets.some(t => typeof t?.ticket !== 'string' || !t.ticket || (inPlan(t) && (typeof t.row !== 'string' || !t.row)))) {
    throw new Error('args.shifu needs repo and tickets [{ticket, row}]')
  }
  // A ticket not in PLAN (an owner-directed replacement stage's, say) gets no verifier: a row with
  // verdict null, reported as not verified, never recorded with ticket-meta verify nor put in the report.
  const outside = args.tickets.filter(t => !inPlan(t)).map(t => ({
    stage: null, id: t.ticket, verdict: null, evidence: 'not verified (not in plan)', checks: [], seatUsage: [],
  }))
  phase(title)
  if (outside.length) log(`${PLAN.run} ${title}: not verified (not in plan): ${outside.map(r => r.id).join(' ')}`)
  const items = args.tickets.filter(inPlan).map(t => ({ ...all.find(it => it.ticket === t.ticket), row: t.row }))
  if (!items.length) return outside
  log(`${PLAN.run} ${title}: ${items.map(it => it.ticket).join(' ')} - verify-shifu`)
  const results = await pipeline(items, it => measuredAgent(it, 'verify-shifu', shifuPrompt(it), {
    model: (args.models ?? { build: 'opus' }).build, label: `${it.code} verify-shifu:${it.ticket}`, phase: title, schema: SHIFU,
  }))
  return items.map((it, i) => {
    const r = results[i]
    const ok = r?.id === it.ticket && SHIFU.properties.verdict.enum.includes(r.verdict) && typeof r.evidence === 'string' && r.evidence.trim()
    return {
      stage: it.stage, id: it.ticket, verdict: ok ? r.verdict : 'FAIL',
      evidence: ok ? r.evidence : 'verifier returned no usable result',
      checks: ok && Array.isArray(r.checks) ? r.checks : [], seatUsage: seatUsage.get(it.stage) ?? [],
    }
  }).concat(outside)
}

if (args.triage === true) {
  if (!Array.isArray(args.stages) || args.stages.some(stage => !planned.some(it => it.stage === stage))) {
    throw new Error('args.stages must list pending stage numbers from the selected phase')
  }
  const items = planned.filter(it => args.stages.includes(it.stage))
  phase(title)
  const results = await pipeline(items,
    it => measuredAgent(it, 'triage', triage(it), { label: `${it.code} triage:${it.ticket}`, phase: title, schema: TRIAGE }))
  return items.map((it, i) => ({ stage: it.stage, ticket: it.ticket, triage: results[i] || null, seatUsage: seatUsage.get(it.stage) ?? [] }))
}

if (!args.accepted || typeof args.accepted !== 'object') {
  throw new Error('Run and record triage before dispatching this phase')
}
const items = planned.filter(it => Object.hasOwn(args.accepted, it.stage))
for (const it of items) {
  if (!isAccepted(it, args.accepted[it.stage])) throw new Error(`Stage ${it.stage} requires a valid ACCEPT triage`)
}
if (!items.length) return []

const implement = it => {
  const wt = wtOf(it)
  const here = wt === PLAN.runWorktree ? '' :
    `\nThis stage works and commits in its own worktree: ${wt} - it replaces the run worktree wherever the prompt names it.`
  const { scope, risk } = args.accepted[it.stage]
  return it.prompt + `\n\nTriage ACCEPT (${risk} risk). Scope: ${scope}` + here +
    '\n\nTest your change and report the exact command and pass/fail counts. Stop after implementation and local tests, before review or commit. The host runs the deterministic gate and reviewer seats, and resumes this build session for requested changes or to commit the approved diff.'
}

const row = it => ({ stage: it.stage, code: it.code, ticket: it.ticket, worktree: wtOf(it) })
if (args.prepare === true) return items.map(it => ({ ...row(it), prompt: implement(it) }))

const focus = {
  'code-review': 'Check correctness and scope, check the reported Done command and pass/fail counts against the diff without repeating the suite. If the report says PARKED, verify the independent work, confirm the gated files hold no partial guess, and return the existing parked payload with the union of affected files.',
  'design-arwen': 'Apply the design-arwen review to the visible UI states, hierarchy, interaction and consistency.',
  'a11y-toph': 'Apply the a11y-toph review to the affected UI, including semantics, keyboard access and focus.',
  'security-review': 'Review the diff defensively for authorization, trust-boundary validation, cryptography and secret handling. Identify corrections without developing exploits or exposing secret values.',
}
const models = args.models ?? { build: 'opus', deep: 'fable' }

for (const it of items) {
  const { gate, route } = args.checked?.[it.stage] ?? {}
  const passed = gate?.status === 'pass' && gate.exit === 0 && typeof gate.log === 'string' && gate.log
  const skipped = gate?.status === 'skip' && typeof gate.reason === 'string' && gate.reason
  if (!passed && !skipped) throw new Error(`Stage ${it.stage} requires the host's passing or skipped check result before review`)
  if (route?.stage !== it.stage || route.risk !== args.accepted[it.stage].risk ||
      !Array.isArray(route.files) || !Array.isArray(route.reviewers) ||
      route.reviewers[0]?.seat !== 'code-review' ||
      route.reviewers.some(({ seat, tier }) => !Object.hasOwn(focus, seat) || !['build', 'deep'].includes(tier) || !models[tier])) {
    throw new Error(`Stage ${it.stage} requires the recorded reviewer route`)
  }
}

const REVIEW = {
  ...VERDICT,
  properties: {
    ...VERDICT.properties,
    decision: { enum: ['APPROVE', 'CHANGES'] },
  },
  required: ['ticket', 'decision', 'evidence'],
}

const verify = (it, { report, gate, route }, seat) => `You are the ${seat} reviewer for one ticket of ${PLAN.run}. Read and run only: never edit a file, commit, or touch TICKETS.md.
Ticket ${it.ticket} (stage ${it.stage}, ${it.code}). Done = ${it.done}
Planned files: ${JSON.stringify(it.files)}. Changed files: ${JSON.stringify(route.files)}.
Worktree: ${wtOf(it)} - use git -C "<worktree>" and absolute paths, never cd.
Triage scope: ${args.accepted[it.stage].scope}. Risk: ${args.accepted[it.stage].risk}.
Host checks: ${gate.status === 'pass' ? `passed (log: ${gate.log})` : gate.reason}.
The implementer's report:
---
${report == null ? '(none - the implementer returned nothing)' : report}
---
Review the current changes against base ${route.base}. Inspect staged, unstaged and listed untracked files.
${focus[seat]}
Return decision APPROVE or CHANGES with evidence. For CHANGES include actionable findings in why. Leave sha empty because the host commits only after approval.`

phase(title)
log(`${PLAN.run} ${title}: ${items.map(it => it.ticket).join(' ')} - routed review`)
const reviews = await pipeline(items, async it => {
  const checked = args.checked[it.stage]
  const results = []
  for (const { seat, tier } of checked.route.reviewers) {
    const result = await measuredAgent(it, seat, verify(it, checked, seat), {
      model: models[tier], label: `${it.code} ${seat}:${it.ticket}`, phase: title, schema: REVIEW,
    })
    results.push({ seat, result })
  }
  return results
})
return items.map((it, i) => {
  const reviewsForTicket = reviews[i] ?? []
  const changes = reviewsForTicket.filter(({ result }) => result?.ticket === it.ticket && result.decision === 'CHANGES')
  const code = reviewsForTicket[0]?.result
  const approved = reviewsForTicket.length === args.checked[it.stage].route.reviewers.length &&
    reviewsForTicket.every(({ result }) => result?.ticket === it.ticket && result.decision === 'APPROVE' && result.evidence?.trim())
  return { ...row(it), seatUsage: seatUsage.get(it.stage) ?? [], reviews: reviewsForTicket, changes, verdict: approved ? { ...code, passed: true, sha: '' } : null }
})
