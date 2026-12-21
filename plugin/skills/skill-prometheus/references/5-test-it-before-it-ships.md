## 5. Test it before it ships

```
If you didn't watch an agent fail without the skill,
you don't know whether the skill prevents the right failure.
```

RED-GREEN-REFACTOR, on subagents with fresh context. The full procedure and the
scenario templates are in [references/testing.md](references/testing.md).

- **RED** — run the scenario on a subagent **without** the skill. Record the
  exact rationalizations, verbatim. They are your test case and your table rows.
- **GREEN** — write the minimum that addresses *those* failures. Run it again
  with the skill loaded.
- **REFACTOR** — find the new loophole, close it, re-verify the old ones still
  hold.

By shape: discipline skills need pressure scenarios (three pressures stacked);
techniques need an agent to actually execute the steps; patterns need an agent
to apply the mental model to a fresh problem; references need retrieval —
can an agent find the answer in it?

| Excuse for not testing | Reality |
|---|---|
| "It's obviously clear" | Clear to you is not clear to another agent. Test it. |
| "It's just a reference" | References have gaps and dead ends. Test retrieval. |
| "Testing is overkill" | Untested skills have issues. Always. Fifteen minutes saves hours. |
| "I'll test if problems emerge" | A problem is an agent that can't use the skill. That is after deployment. |
| "I'm confident it's good" | Overconfidence guarantees issues. |
| "Reading it through is enough" | Reading is not using. |
| "No time" | Deploying an untested skill costs more time than testing it. |
| "There isn't time before the freeze — the retrieval test is a follow-up ticket" | A follow-up ticket is "I'll test if problems emerge" with a due date nobody enforces. The skill is deployed by then, which is the thing the law forbids. Ship nothing rather than ship untested. |
| "It's a documentation fix, not a code change — don't put a 40-minute harness in front of a paragraph" | For a skill the paragraph *is* the code: it is the thing the agent executes. A README gets that exemption; a SKILL.md does not. |
| "I'll keep the draft open as a reference and run one quick check that it reads clearly" | Legibility was never the question — the wording that failed also read clearly. A draft you keep becomes the answer you look to confirm. |

**Red flags — you are skipping the test if you think:** "this one is small
enough" · "I'll baseline it after it lands" · "the deadline is the constraint,
not the process" · "a quick sanity read is enough this time".

**Stop after each skill.** Do not batch — write one, test it, deploy it, then
start the next. "Batching is more efficient" is how three untested skills ship
together.

---
