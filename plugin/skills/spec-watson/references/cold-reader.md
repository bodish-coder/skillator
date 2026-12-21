# Cold-reader test (doc-coauthoring Stage 3)

A spec is not shippable until a reader who sees **only** `specs/<slug>/spec.md` can answer
questions about requirements, scope, and evidence — without the conversation.

**Harness:** `plugin/practice/scripts/cold-reader.mjs` (F303). Each Q/A row lists phrases that
must appear in the spec (ids, `SATISFIES` paths, out-of-scope lines).

```sh
node --test plugin/skills/spec-watson/tests/cold-reader.test.mjs
```

Golden fixture: `tests/fixtures/cold-reader-spec.md` plus `tests/cold-reader.test.mjs`.

When the trace table changes shape, update the fixture and Q/A list together — the checker
stays shared; skills only own their documents and expected answers.