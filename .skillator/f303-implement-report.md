# F303 implement report — RUN-0057 stage 423

## Goal

Four quick wins from `docs/plans/skill-landscape-2026-12-17.md`: declarative
version bump, cold-reader tests, AI-crawler check, full commit messages in
taskwork review.

## Landed

| Win | Where |
|-----|-------|
| Declarative version bump | `plugin/practice/scripts/version-bump.json`, `bump-version.mjs` + `.ps1`/`.sh`, `bump-version.test.mjs` |
| Cold-reader tests | `plugin/practice/scripts/cold-reader.mjs`; `handoff-cortana/tests/cold-reader.test.mjs` + fixture; `spec-watson/tests/cold-reader.test.mjs` + fixture |
| AI-crawler readiness | `plugin/skills/launch-hermes/scripts/check-ai-crawlers.mjs` + twins + test |
| Full commit messages in review | Already `git log --format=medium` (F291); strengthened `taskwork-review.test.mjs` with multi-line body assertion |

## Verification

- `node --test plugin/practice/scripts/bump-version.test.mjs` → 3/3
- `node --test plugin/practice/scripts/taskwork-review.test.mjs` → 14/14
- `node --test plugin/skills/handoff-cortana/tests/cold-reader.test.mjs` → 1/1
- `node --test plugin/skills/spec-watson/tests/cold-reader.test.mjs` → 7/7 (includes spec-outcomes re-export)
- `node --test plugin/skills/launch-hermes/scripts/check-ai-crawlers.test.mjs` → 2/2
- `node plugin/practice/scripts/bump-version.mjs check skillator` → `ok skillator 4.57.0`
- `node plugin/practice/scripts/bump-version.mjs check ops-board` → `ok ops-board 0.42.0`

## Left

- Wire bump script into release docs / rules-orko pointer (optional; memory rule still describes bands).
- Run `check-ai-crawlers` against a real deploy root in a launch-hermes SKILL.md step (follow-up; script only).
- Ticket-count → patch/minor/major bands not automated in bump script (manual `bump … patch|minor|major` only).

## Out of scope

- holo-r2d2 render-and-look (F302)
- TICKETS.md hand edit; board written via ticket-meta only