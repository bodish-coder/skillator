# Cold-reader test (doc-coauthoring Stage 3)

Before you call a handoff **done**, prove a reader who has **only** the Markdown file
can answer predictable questions — without the chat.

**Harness:** `plugin/practice/scripts/cold-reader.mjs` (F303). You supply a Q/A list:
each row has `id`, `question`, and `mustInclude` phrases that must appear in the document.

1. Draft the handoff from verified repo facts (`SKILL.md` prime directive).
2. Write 3–6 questions a fresh worker would ask (next action, branch, traps, open tickets).
3. Run the check on the file path:

```sh
node --test plugin/skills/handoff-cortana/tests/cold-reader.test.mjs
```

Extend the fixture Q/A in `tests/cold-reader.test.mjs` when you add a new golden handoff
shape — do not fork the checker.

**Live subagent optional:** dispatch a reader with only the file attached; compare answers to
the same `mustInclude` list. The deterministic gate above is the CI-safe minimum.