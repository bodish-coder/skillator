---
name: skill-prometheus
description: >-
  Use when writing a new agent skill, editing an existing one, or diagnosing
  a skill agents don't load or don't follow - a SKILL.md, slash command,
  reference file, or always-on file (CLAUDE.md, AGENTS.md, GEMINI.md). Also
  when the user says "write a skill", "make this a skill", "skillify this",
  "my skill isn't triggering", "the agent ignored the skill", "improve this
  skill", or asks why a rule keeps getting rationalized away. NOT for using
  a skill or installing one.
---

# Skill Prometheus

A skill is a **reference guide for a proven technique, pattern, or rule** —
something a future agent finds and applies. It is not a narrative about how you
solved something once.

Read `PRACTICE.md` §4 and §5 at the plugin root first: the test-first law and the
evidence gate apply here unchanged. A skill is code that runs on an agent.

```
NO SKILL WITHOUT A FAILING TEST FIRST
```

That binds **new skills and edits to existing ones**. Wrote it before testing?
Delete it and start over. No exceptions for "simple additions", "just adding a
section", or "documentation updates". Don't keep the untested draft as
reference, don't adapt it while running the tests. Delete means delete.

**Violating the letter of this is violating the spirit of it.**

---
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| 1. Does it deserve to exist? | [references/1-does-it-deserve-to-exist.md](references/1-does-it-deserve-to-exist.md) |
| 1b. Naming — a character, and the job | [references/1b-naming-a-character-and-the-job.md](references/1b-naming-a-character-and-the-job.md) |
| 2. The description decides everything | [references/2-the-description-decides-everything.md](references/2-the-description-decides-everything.md) |
| 3. Match the form to the failure | [references/3-match-the-form-to-the-failure.md](references/3-match-the-form-to-the-failure.md) |
| 4. Bulletproofing a discipline rule | [references/4-bulletproofing-a-discipline-rule.md](references/4-bulletproofing-a-discipline-rule.md) |
| 5. Test it before it ships | [references/5-test-it-before-it-ships.md](references/5-test-it-before-it-ships.md) |
| 6. Anti-patterns | [references/6-anti-patterns.md](references/6-anti-patterns.md) |
| 7. Structure and token cost | [references/7-structure-and-token-cost.md](references/7-structure-and-token-cost.md) |
| Checklist | [references/checklist.md](references/checklist.md) |
| A skill that queries an external service: capabilities, fallbacks, no result versus failed source | [references/connectors.md](references/connectors.md) |
| Related | [references/related.md](references/related.md) |
| Reference index (cited search) | [references/reference-index.md](references/reference-index.md) — `scripts/reference-index.mjs` |
