# Metric loop procedure

Lean steps for a tune-reactor run. Re-expressed from autoresearch; see
`../UPSTREAM.md`.

## Pre-flight

1. Clean tree on a dedicated branch (e.g. `tune/<metric-slug>`).
2. Record **baseline** metric (iteration 0 row).
3. Create or append `autoresearch-results.tsv` (path may differ; keep one file
   per run).

TSV header:

```text
iteration	commit	metric	delta	guard	status	description
```

## Phases 1–7 (one iteration)

| Phase | Action |
|---|---|
| 1 | Read codebase, scoped files, TSV, recent `git log` |
| 2 | Choose one change with the best expected metric delta |
| 3 | Edit only inside **Scope**; one logical change |
| 4 | `git commit` with a one-line why |
| 5 | Run **Verify**; parse a single number → `after` |
| 6 | Run **Guard** if configured; capture pass/fail |
| 7 | **Verdict** → keep, revert, or rework; update TSV |

**One change per commit.** If Verify needs multiple edits, split across
iterations.

### Regression verdict rules

Let `baseline` be the metric at the last **keep** (or iteration 0).
Let `direction` be `higher` or `lower` (lower is better for latency, errors, bytes).

| Guard | Metric vs baseline | Verdict | Git |
|---|---|---|---|
| pass | improved | **keep** | keep commit |
| pass | same or worse | **discard** | `git revert` HEAD |
| fail | improved | **rework** | revert, fix guard break, retry ≤2 |
| fail | not improved | **discard** | `git revert` HEAD |

Use `scripts/regression-verdict.mjs` for the same rules on a JSON stub.

## Verify and Guard

- **Verify** — must be deterministic enough for A/B on the same machine.
  Prefer one number via `grep`/`awk`/`jq`. Document how you parse it.
- **Guard** — regression shield while the metric moves (e.g. `npm test`,
  `tsc --noEmit`). Guard failure with a better metric → **rework**, not **keep**.

## Fork-and-flush (escape idea basins)

Single-threaded loops plateau when conversation context reinforces one family
of ideas.

1. Tag best commit: `git tag -f tune-reactor/incumbent <sha>`.
2. Fork **K** worktrees or fresh sub-agents at incumbent (default **K=4**).
3. Each branch gets only: Goal, Scope, Metric, Direction, Verify, Guard,
   iteration budget, TSV path, incumbent rule. **No** leader chat summary.
4. Run the core loop per branch; collect best metric.
5. Cherry-pick or fast-forward winner onto the main loop branch; delete losers.
6. Log `fork-{k}` rows and one `fork-select` row.

**Schedule (bounded N):**

| N | Rounds |
|---|---|
| N ≥ 12 | after ⌊N/3⌋ and ⌊2N/3⌋ |
| N < 12 | once at ⌊N/2⌋ |

**Early round:** 5 iterations with no **keep** since last round (replaces next
scheduled round).

**K=2** when Verify exceeds ~5 minutes or needs one shared resource.

**--no-fork** for ordered mechanical sweeps with no exploration.

### Guided fraction

Optional: `floor(K × R)` branches get a concrete experiment from a stateless
Advisor reading TSV + `git log` only; remaining branches are random. Default
**R=0.5**. Keep ≥1 random branch unless you have a reason not to.

## Handoff

End of run: report best metric, iteration count, TSV path, and incumbent sha.
If the goal is met early, stop. For skill work, pair with
`skillator:skill-prometheus` evals when the metric is trigger quality.