# Discovery methods (re-expressed)

These sections are skillator's own wording of public PM discovery practice.
They are **not** copies of upstream skill files. Use them while executing
`discover-palantir` steps.

## Mom Test (score X/7)

Score each criterion **1** if clearly met in the notes, else **0**. Sum for
X/7. A score under 4 means schedule another interview before you trust the bet.

| # | Criterion | Met when |
|---|-----------|----------|
| 1 | Past behavior | They describe what they **did**, not what they "would" do |
| 2 | Concrete incident | Named event with when/where (not generic habits) |
| 3 | Their problem | Pain in their words; you did not pitch the solution |
| 4 | Cost paid | They spent time, money, or reputation on this job already |
| 5 | No compliment hunt | You did not ask "would you buy" / "is this a good idea" |
| 6 | Drill-down | You asked why, how often, or what they tried next |
| 7 | Commitment | They offered data, intro, trial, or a firm next step |

Machine-readable scoring: JSON with `criteria` object keys matching
`scripts/mom-test-score.mjs` (run `--help`).

## JTBD forces of progress

| Force | Question |
|-------|----------|
| **Push** | What is wrong with the status quo right now? |
| **Pull** | What attracts them to a new way? |
| **Anxiety** | What could go wrong if they switch? |
| **Habit** | What keeps them on the current way? |

Every cell needs a quote or observation tagged with interview id. Empty force
with no evidence → write `UNKNOWN`, not a guess.

## Assumption triage

Columns per assumption:

| Field | Content |
|-------|---------|
| Id | A1, A2, … (stable for the slug) |
| Statement | One falsifiable sentence |
| Type | desirability \| feasibility \| viability \| usability |
| Risk | high \| medium \| low |
| Evidence | interview id, metric, or `none` |
| Test | Smallest experiment to learn |

Sort: high risk + `none` evidence first. **Test next** list: top three only.

## Strategy red-team

Roles: **skeptic** (attacks), **owner** (responds), **scribe** (records).
Three passes:

1. **Weakest link** — which assumption makes the whole bet collapse?
2. **Disconfirm** — what evidence would prove us wrong?
3. **Alternative** — cheaper way to get the same outcome?

Verdict per finding: **adopt** (change plan), **watch** (measure), **drop**
(reject the attack with cited evidence).

## Pre-mortem

Prompt: "It is six months later; we stopped. Why?"

| Class | Meaning |
|-------|---------|
| **Tiger** | Plausible, high impact — needs mitigation |
| **Paper tiger** | Sounds scary but unlikely — note and move on |
| **Elephant** | Team avoided saying it — name it anyway |

Mitigations only for tigers. Link each tiger to assumption id or force gap.

## Opportunity tree

Three levels only:

```text
Outcome (metric)
  └─ Opportunity (unmet need / gap)
       └─ Solution idea (hypothesis)
```

Mark each solution: `interview` | `spike` | `park`. Do not implement from the
tree alone — it ranks learning, not backlog commitment.