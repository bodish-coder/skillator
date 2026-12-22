# Live trigger evals and benchmarks

`SKILL.md` §5 covers subagent RED-GREEN tests. This reference is the **measurement harness** for whether a skill **loads on the right prompts** and **beats a baseline** on fixed tasks.

Every skill that ships evals keeps two files under `evals/`:

| File | Proves |
|---|---|
| `triggers.json` | The router or host loads the skill when the user is in a matching situation, and does **not** load it for neighbour tasks. |
| `evals.json` | On the same scripted scenario, **with-skill** outperforms **baseline** (no skill body). |

Run the harness from the skill directory root:

```sh
node scripts/trigger-eval.mjs .          # stub graders (CI-safe)
node scripts/trigger-eval.mjs . --live   # reserved: live agent calls
node scripts/trigger-eval.mjs . --json
```

Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/trigger-eval.ps1 .`

---

## Holdout split

`triggers.json` lists trigger cases. The runner splits them into **train** and **holdout**:

- Default: deterministic hash on `case.id` with `holdout.ratio` (often `0.25`) and `holdout.seed`.
- Pin a case with `"split": "train"` or `"split": "holdout"` when it must never move.

Tune wording on **train** only. **Holdout** is the gate — a pass there means the description still fires after edits.

---

## Agents: grader, comparator, analyzer

The full loop (ported from skill-creator, not installed as-is) uses three roles:

| Agent | Job |
|---|---|
| **Grader** | Scores one run against the task `rule` (pass/fail or rubric). |
| **Comparator** | Blind pick: which transcript better satisfies the rule — baseline or with-skill. |
| **Analyzer** | Summarises failures, suggests description or body fixes, never replaces the grader. |

`trigger-eval.mjs` runs this pipeline. **Stub mode** (default) reads expected outcomes from `evals.json` / per-case `stubPredictLoad` so CI can prove the runner wiring without calling models. **`--live`** is reserved for dispatching real subagents per `references/testing.md`.

---

## With-skill vs baseline benchmark

Each row in `evals.json` `tasks` is one **fixed scenario** and one **rule** to score.

1. **Baseline** — fresh subagent, no skill loaded; record transcript.
2. **With-skill** — same scenario, skill available; record transcript.
3. Grader scores both; comparator picks the winner; analyzer notes gaps.

MVP fixture uses stub graders. A green benchmark means **with-skill** wins the majority of tasks.

---

## Fixture shape

**`triggers.json`**

- `cases[].id` — stable name.
- `cases[].user` — user message (routing probe).
- `cases[].expectLoad` — whether the skill should load.
- Optional `stubPredictLoad` for negative cases in stub CI.

**`evals.json`**

- `tasks[].scenario` — scripted situation (not the rule).
- `tasks[].rule` — what the grader checks.
- `tasks[].expect.baseline.pass` / `expect.withSkill.pass` — stub expectations until live agents run.

Every `plugin/skills/<name>/` ships this pair under `evals/`. Copy it when you add a skill. The runner loads a skill when the user text names that skill, quotes a phrase from its description, or matches the skill-prometheus needles.

---

## Self-test

```sh
node --test tests/trigger-eval.test.mjs
# or
node scripts/trigger-eval.mjs selftest
```

Tests load the skill-prometheus fixtures and assert the runner completes with trigger and benchmark summaries.