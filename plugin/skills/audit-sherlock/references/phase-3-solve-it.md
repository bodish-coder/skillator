## Phase 3 — solve it

Report counts by severity **with their ticket IDs** and lead with the top
three concrete failures. Include the significant strengths, verified ticket
regressions, coverage gaps and owner decisions, plus links to the report files.
End an `--audit-only` run here. Otherwise, **ask what to fix** when there are
actionable findings. Do not start a 40-finding repair unasked.

**No one to ask** — subagent, batch run, "don't ask, just act"? Then the answer is
no, as it was at the board gate: the casefile and the report are the deliverable, so
end there and say `fixes: none (no user to direct them)`. A "go ahead" in the brief
that opened the audit authorised the *audit*; it cannot authorise a repair across
findings nobody has read yet.

Use the host's **build** tier for authorized repairs, working from the casefile:

- Small, batched by file so agents don't collide. One agent per file cluster,
  dispatched in parallel; findings in the same file are one job.
- Every fix carries its check — the smallest thing that fails if the bug returns.
  A fix with no way to tell it worked is not done.
- Fix the finding, not the neighbourhood. Anything an agent notices along the way
  is a new casefile entry, not scope creep.
- 4+ findings to fix and the user opted into a workflow ("ultracode", "use a
  workflow")? Use `tickets-zordon`'s scripted fan-out — fix and verify phases,
  structured verdicts back. Otherwise plain parallel dispatch.

**Architectural changes are only ever done on an explicit yes.** The user picks
an option; then design the change before writing it (`build-jarvis`
if it's substantial) and say what it breaks.
