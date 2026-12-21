---
name: discover-palantir
description: >-
  Use when the team must decide whether to build something — customer interviews,
  JTBD forces, assumption triage, strategy red-team, pre-mortem, or an opportunity
  tree — and the discovery work must survive across sessions in docs/discovery/*.
  Also when the user asks for Mom Test scoring, forces of progress, or a handoff
  from discovery into requirements. NOT for writing traceable specs (spec-watson),
  market copy (copy-draper), or deep cited research (research-palantir).
---

# discover-palantir — see before you build

Landscape Top 10 #7 (`discovery-columbo` in the plan; this skill is
`discover-palantir`). Nothing here ships code. It produces **resumable**
`docs/discovery/<slug>/` artifacts and, when the bet is clear enough,
hands off to `skillator:spec-watson`.

## When to use

| Situation | Load |
|---|---|
| You have interview notes and need a pass/fail read | Step 1 + [references/methods.md](references/methods.md) § Mom Test |
| You know the job but not why people switch | Step 2 + methods § JTBD forces |
| Too many unknowns; need an order of experiments | Step 3 + methods § Assumption triage |
| The strategy feels right but nobody attacked it | Step 4 + methods § Red-team |
| You are about to commit; want failure modes first | Step 5 + methods § Pre-mortem |
| Outcomes exist but solution space is fuzzy | Step 6 + methods § Opportunity tree |
| Folder layout, resume pointer, templates | [references/artifacts.md](references/artifacts.md) |

## Pipeline (run in order; resume where `state.md` says)

All paths live under `docs/discovery/<slug>/`. Create `<slug>` once (product name or
bet). Do not delete prior steps when you resume — append and update `state.md`.

### 1. Interview score (Mom Test X/7)

For each interview, capture who, when, and notes. Score seven criteria (0 or 1
each). Details and rubric: `references/methods.md` § Mom Test.

Dry-run scorer (fixture or your JSON):

```text
node plugin/skills/discover-palantir/scripts/mom-test-score.mjs plugin/skills/discover-palantir/tests/fixtures/sample-interview.json
```

Write `interviews/<id>.md` and a roll-up line in `interview-scores.md`.

### 2. JTBD forces

Name the **job** in one sentence. Fill push, pull, anxiety, and habit from
customer evidence (quotes with source interview id). Output: `jtbd-forces.md`.

### 3. Assumption triage

List assumptions behind the bet. Tag each: **desirability**, **feasibility**,
**viability**, **usability**. Rank by risk × unknown. Output: `assumptions.md`
with a short **test next** list (max three).

### 4. Red-team

Assign a skeptic role. Attack the strategy doc (or `jtbd-forces.md` +
`assumptions.md`): weakest link, disconfirming evidence, cheaper alternative.
Output: `red-team.md` with **adopt**, **watch**, or **drop** per finding.

### 5. Pre-mortem

Imagine the launch failed. Classify causes: **tigers** (real threats), **paper
tigers** (feared but unlikely), **elephants** (unspoken). Output: `pre-mortem.md`
with mitigations for tigers only.

### 6. Opportunity tree

Root = measurable outcome. Branches = opportunities (needs/gaps), then solution
ideas (unvalidated). Output: `opportunity-tree.md`. Mark which nodes need
interviews vs spikes.

### 7. Handoff to spec-watson

When **adopt** items in `red-team.md` are addressed or accepted, and at least
one interview scores **5/7** or the job forces are evidenced:

1. Copy the stable product intent into `handoff-to-spec.md` (outcome, audience,
   non-goals, open risks).
2. Load `skillator:spec-watson` and create `specs/<slug>/spec.md` with `R1…`
   requirements traced to discovery files (Evidence column points at
   `docs/discovery/<slug>/…` until code exists).

Update `state.md` → `phase: handed-off`.

## Related

- `skillator:spec-watson` — requirements with ids after discovery
- `skillator:chief-fury` — red-team / pre-mortem as a seated review mode
- `docs/plans/skill-landscape-2026-12-17.md` — Top 10 #7 source
- `UPSTREAM.md` — MIT method sources (re-expressed)