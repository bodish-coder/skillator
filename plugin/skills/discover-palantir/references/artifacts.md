# Resumable `docs/discovery/*` artifacts

## Folder

```text
docs/discovery/<slug>/
  state.md              # resume pointer — always update last
  interview-scores.md   # roll-up table
  interviews/<id>.md    # one file per conversation
  jtbd-forces.md
  assumptions.md
  red-team.md
  pre-mortem.md
  opportunity-tree.md
  handoff-to-spec.md    # after step 7 only
```

## `state.md` (required)

```markdown
# Discovery state — <slug>

- **phase:** interviews | jtbd | assumptions | red-team | pre-mortem | tree | handed-off
- **updated:** <ISO date>
- **owner:** <name or @handle>
- **bet:** <one sentence>
- **next:** <single instruction for the next session>
```

## `interview-scores.md`

```markdown
# Interview scores

| Id | Date | Participant | Score | Notes file |
|----|------|-------------|-------|------------|
| iv-01 | 2026-12-22 | role-only | 5/7 | interviews/iv-01.md |
```

## `interviews/<id>.md`

```markdown
# Interview <id>

- **Date:**
- **Role / segment:** (no PII unless policy allows)
- **Raw notes:**

## Score (X/7)

| # | Criterion | 0/1 |
|---|-----------|-----|
| 1 | Past behavior | |
| … | | |

## Quotes (for JTBD)

- "<quote>" — context
```

## `jtbd-forces.md`

```markdown
# JTBD — <slug>

**Job:** <sentence>

| Force | Evidence |
|-------|----------|
| Push | |
| Pull | |
| Anxiety | |
| Habit | |
```

## `assumptions.md`

```markdown
# Assumptions — <slug>

| Id | Statement | Type | Risk | Evidence | Test |
|----|-----------|------|------|----------|------|

## Test next

1.
```

## `handoff-to-spec.md`

```markdown
# Handoff to spec-watson — <slug>

## Outcome

## Audience

## Non-goals

## Requirements seeds (become R1… in spec-watson)

- 

## Open risks

- 

## Discovery evidence

| Topic | File |
|-------|------|
```