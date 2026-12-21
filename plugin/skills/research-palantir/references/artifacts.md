# Resumable `docs/research/*` artifacts

## Folder

```text
docs/research/<slug>/
  state.md
  gather/                 # optional raw captures
  fused-ranking.json
  fused-ranking.md
  evidence.json
  evidence-index.md
  claims.json
  findings.md
  follow-ups.md
```

## `state.md` (required)

```markdown
# Research state — <slug>

- **phase:** preflight | gather | fuse | evidence | claims | confidence | follow-up | complete
- **mode:** quick | standard | deep
- **updated:** <ISO date>
- **owner:** <name or @handle>
- **question:** <one sentence>
- **validation_cycle:** <0-based count>
- **next:** <single instruction for the next session>
```

## `findings.md`

```markdown
# Findings — <slug>

## Question

<from state>

## Summary

<plain prose; no claim without id tag>

## Claims

| Id | Confidence | Claim | Evidence |
|----|------------|-------|----------|
| c1 | supported | … | ev-01 |

## Gaps

See `follow-ups.md`.
```

## `follow-ups.md`

```markdown
# Follow-ups — <slug>

| Gap | Related claims | Suggested gather |
|-----|----------------|------------------|
```