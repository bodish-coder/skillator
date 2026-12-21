## 2. The description decides everything

The description is the only part of your skill most agents ever read. It is
matched against the task to decide whether the body gets loaded at all. A body
nobody loads is a file, not a skill.

**Describe *when to use it*. Never summarize what it does.**

This is the counter-intuitive one and it is load-bearing. A description that
summarizes the workflow creates a shortcut the agent takes *instead of* reading
the body. A real case: a description saying "code review between tasks" produced
exactly one review, though the skill's body specified two. Cutting the summary
down to the trigger alone made the agent read the body and do both.

```yaml
# ❌ summarizes the workflow — the body becomes optional
description: Use when executing plans - dispatches a subagent per task with review between tasks

# ❌ process detail
description: Use for TDD - write test first, watch it fail, write minimal code, refactor

# ✅ triggering conditions only
description: Use when executing implementation plans with independent tasks in the current session
```

**Violating the letter of this is violating the spirit of it.** Enumerate the
procedure in any register and the agent has a plan before it has the body.
Three disguises, each produced by a real agent that had this section open:

- **Steps in trigger costume.** "Use when you need to freeze the changelog, when
  you need to tag a build, when you need to canary…" — six `Use when` clauses
  that are the six steps. A trigger is a situation someone is *in*, never a step
  they are *on*.
- **The step list recast as nouns.** "— changelog freeze, migration dry-run,
  tag, canary, error-budget watch, promote or roll back." Nouns instead of verbs
  is the same ordered summary. So is a `Covers:` or `Steps:` tail.
- **The summary plus a disclaimer.** "Thresholds and gates are in the body —
  follow it, never this line." A summary you have to warn the reader about is
  still a summary. Delete it; don't patch it.

| Rationalization | Reality |
|---|---|
| "That is exactly what a description is for: match on the situation, disclose the contents." | Half of that is the job. The field is a retrieval key injected into every turn's system prompt, not a table of contents. |
| "It never says what the skill *does* — a reader has no idea they are getting a freeze, a dry-run and a tag." | Correct, and intended. The reader who needs that opens the body. The description's only failure mode is not firing when it should. |
| "My skill is a Reference, not a procedure. There is no workflow to short-circuit, so §2's mechanism can't apply to my shape." | Then list the parameter names as *keywords* and stop there. "Reference for X, Y and Z with units, defaults and safe ranges" is a contents summary, and an agent that reads it decides it already knows the shape of the answer. No shape is exempt. |
| "Our harness loads the body eagerly, so 'the body becomes optional' cannot happen here." | The description sits in the system prompt; the body sits hundreds of lines down. The compressed ordered version wins on salience whether or not the long one is loaded. |
| "I named the phases as nouns rather than as an ordered how-to — that is the most of the instruction I can honour." | A partial summary is a summary. There is no compliant fraction of this. |
| "The three neighbouring skills all summarize their workflow; mine would be the odd one out." | Three bugs is not a convention. |
| "The exclusions belong in the body under a scope heading, not crammed into a frontmatter line." | The `NOT for` clause is the cheapest thing in the field and the only part that stops the skill stealing its neighbours' traffic. It stays. |
| "The description is also our catalog page / runbook widget, so it has to say what's inside." | Two readers, one field, and only one of them fails silently. Fix the generator or add a second field. Don't spend the retrieval key on the human. |

**Red flags — rewrite the description if you catch yourself thinking:** "they
should know what they're getting without opening the file" · "this shape doesn't
have the failure §2 describes" · "just the phases, not the steps" · "I'll name
them as nouns" · "our setup is different" · "one short `Covers:` tail is fine" ·
"it's only a summary if it's ordered".

Then make it *findable*:

- **Concrete triggers** — the symptoms and situations that signal it applies.
- **The words someone would actually type.** Error strings ("ENOTEMPTY", "hook
  timed out"), symptoms ("flaky", "hanging", "zombie"), synonyms
  ("timeout/hang/freeze", "cleanup/teardown/afterEach"), real command and
  library names.
- **The problem, not one language's symptom of it.** "Race conditions, timing
  dependencies, inconsistent pass/fail" — not "uses setTimeout". Unless the
  skill really is technology-specific, in which case say the technology in the
  trigger.
- **Third person**, always. It is injected into a system prompt.
- **A `NOT for…` clause.** The nearest neighbours it keeps getting confused with.

**Name it by what you do, or by the core insight.** Verb-first, active,
gerunds work well for processes: `condition-based-waiting` not
`async-test-helpers`, `root-cause-tracing` not `debugging-techniques`,
`creating-skills` not `skill-creation`. In skillator, `name:` must match the
folder name — several hosts require it.

---
