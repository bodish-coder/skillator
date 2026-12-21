---
name: tune-reactor
description: >-
  Metric keep-or-revert loop — one atomic change per commit, Verify extracts the
  metric, Guard blocks regressions, fork-and-flush when the loop plateaus in one
  idea basin. Use when optimizing coverage, latency, bundle size, lint count, or
  any numeric target with a shell Verify command. NOT for dependency majors
  (upgrade-reactor), open-ended refactors without a metric, or vendoring
  autoresearch as-is.
---

# tune-reactor — metric keep-or-revert

Landscape Top 10 #10 (`tune-tars` in the plan; this skill is `tune-reactor`).
Runs a **modify → Verify → Guard → keep or revert** loop: each iteration is
**one explainable change**, **one git commit**, then a **regression verdict**
from before/after metrics.

Ported into skillator from autoresearch ideas (MIT, re-expressed); see
[UPSTREAM.md](UPSTREAM.md). Does not install the upstream plugin.

## When to use

| Situation | Load |
|---|---|
| Full loop (Goal, Scope, Metric, Verify, Guard) | Pipeline below + [references/loop.md](references/loop.md) |
| Verdict from baseline vs after + guard | `scripts/regression-verdict.mjs` |
| Fork-and-flush schedule and branch rules | [references/loop.md](references/loop.md) § Fork-and-flush |
| MIT sources | [UPSTREAM.md](UPSTREAM.md) |
| Landscape rationale | `docs/plans/skill-landscape-2026-12-17.md` Top 10 #10 |

## Contract (per run)

Define these before iteration 1:

| Field | Required | Role |
|---|---|---|
| **Goal** | Yes | Plain-language target; include a number when possible |
| **Scope** | Recommended | Globs the agent may edit |
| **Metric** | Yes | What number Verify tracks; state **higher** or **lower** is better |
| **Verify** | Yes | Shell command whose stdout (or exit) yields one numeric metric |
| **Guard** | Optional | Shell command that must exit 0 after every **keep** |
| **Iterations** | Optional | Default 25; `unlimited` only with an external stop |

Run Verify manually once for a **baseline** before the loop.

## Pipeline (each iteration)

Detailed steps and TSV columns: [references/loop.md](references/loop.md).

1. Read scope, `git log`, and the results log (TSV).
2. Pick one highest-impact change informed by prior **keep** / **discard** rows.
3. Make **one atomic change** — one sentence explains it.
4. **Commit** (message cites the hypothesis in one line).
5. Run **Verify**; extract the metric (`after`).
6. Run **Guard** if set.
7. **Regression verdict** — dry-run locally:

```text
node plugin/skills/tune-reactor/scripts/regression-verdict.mjs plugin/skills/tune-reactor/tests/fixtures/sample-iteration.json
```

8. Apply the verdict:
   - **keep** — leave the commit; log `keep` to TSV.
   - **revert** — `git revert` the iteration commit; log `discard`.
   - **rework** — guard failed but metric moved the right way: revert, adjust
     (max 2 rework attempts per iteration), re-commit, re-Verify; else **discard**.

Never bundle unrelated edits in one iteration commit.

## Fork-and-flush

When the loop keeps tuning inside one idea family, schedule **fork-and-flush**
rounds: protect the incumbent commit, spawn **K** fresh agents (default 4) with
**no chat history**, only Goal/Scope/Metric/Verify/Guard and artifacts (TSV +
`git log`). Merge the branch with the best metric.

Schedule (bounded **N** iterations): rounds at 33% and 66% when **N ≥ 12**; one
round at 50% when **N < 12**. Early round when **5** iterations pass with no
**keep**. Use `--no-fork` for mechanical sweeps (parameter grids). Full procedure:
[references/loop.md](references/loop.md).

## Dry-run (fixture)

```text
node plugin/skills/tune-reactor/scripts/regression-verdict.mjs --selftest
node plugin/skills/tune-reactor/scripts/regression-verdict.mjs <iteration.json>
```

Windows:

```text
powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/tune-reactor/scripts/regression-verdict.ps1 --selftest
```

## Related

- `skillator:upgrade-reactor` — researched dependency upgrades (not metric loops)
- `skillator:skill-prometheus` — trigger evals and benchmarks for skills
- `skillator:code-yoda` — restraint when the loop tempts speculative edits
- `UPSTREAM.md` — uditgoenka/autoresearch (MIT, re-expressed)