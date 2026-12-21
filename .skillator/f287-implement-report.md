# F287 implement report (RUN-0057 stage 407)

## Files
- `plugin/references/plain-prose.md` — shared prose floor + `prose-lint-rules` catalogue
- `plugin/practice/scripts/prose-lint.mjs` / `.ps1` / `.sh` — runners (sh wraps mjs)
- `plugin/practice/scripts/prose-lint.test.mjs` — unit tests
- `.skillator/verify.md` — `gate: prose-lint` on the four producing skills' SKILL.md files
- `plugin/skills/handoff-cortana/SKILL.md`, `launch-hermes`, `teams-uhura`, `spec-watson` — cite `plain-prose.md`
- `copy-hermes` — not present (F295); no SKILL.md cite

## Commit
sha: 149d4c1a

## Verification
```
node --test plugin/practice/scripts/prose-lint.test.mjs
# tests 8, pass 8, fail 0

node plugin/practice/scripts/prose-lint.mjs plugin/skills/handoff-cortana/SKILL.md plugin/skills/launch-hermes/SKILL.md plugin/skills/teams-uhura/SKILL.md plugin/skills/spec-watson/SKILL.md
# prose-lint: 0 tells in 4 files
```

## Left
- Main session: flip F287 to coded on `TICKETS.md` (do not hand-edit per ticket line)
- `/code-review` on staged diff (grayskull pre-commit); verify-shifu when coded
- `copy-hermes` cite when F295 lands