## Phase 2 — deduction

Nothing reaches the user unverified. Investigators are optimistic; you are not.

1. **Merge.** The same bug arrives from three dimensions. Collapse to one entry,
   keeping the sharpest evidence.
2. **Verify.** Open the cited `file:line` yourself, or dispatch verifier agents
   for the ones that would cost the most to be wrong about. Each verifier scores
   confidence 0–100 on the strength of the evidence. Trace the caller, the
   asserted invariant and possible guards or recovery paths. A focused local
   functional check with ordinary fixture data can resolve uncertainty. Cite
   the command and observed result, or the complete source path and why it
   proves the outcome. Label historical tests and checks not run in this audit.

   | Confidence | Basis |
   |---|---|
   | 0 | Evidence contradicts the claim. |
   | 1–79 | Plausible through strongly suggested. A material link such as a supported caller, the actual outcome or the applicability of the rule is unverified. |
   | 80–99 | Current evidence establishes each material link and the verifier checked plausible explanations. |
   | 100 | The exact failure is directly demonstrated by a decisive check or an unambiguous source trace. |

   **Discard every candidate below 80.** Count unique candidates rejected after
   deduplication. Confidence measures proof. Assess frequency and user impact
   separately when ranking. A rare, proven data-loss condition can rank high.

   Not findings, whatever an investigator claims: pre-existing issues outside
   the audited scope; anything a linter, typechecker or compiler already catches;
   nitpicks a senior engineer wouldn't raise; missing tests or docs as a general
   complaint; a rule violation the code explicitly silences with an ignore
   comment; deliberate design you merely disagree with. Use the existing CI
   evidence for routine build checks and record the revision it covers.
3. **Rank.** Data loss and silent-wrong-answer first, then crashes, then
   degradation, then correctness-adjacent debt. Within a tier, cheapest fix
   first.
4. **Document what works.** For each strength give a current source or check,
   the mechanism it demonstrates and the consequence for users or maintainers.
   Record only what you can substantiate. Empty strengths are valid.
5. **Identify decisions.** Put architectural trade-offs in proposals. Name the
   observable constraints, options (including retaining the current design
   when viable), costs and consequences. A proven defect still has its own
   finding when the remedy needs an architectural decision.

### Then put the findings on the board

A change-worthy verified defect should lead to exactly one place to work it.
Use `tickets-zordon` for board mutations. Immediately before allocating, check
both board files for the same failing behavior and underlying cause.

- **`--audit-only` or an explicit read-only board.** Only match existing IDs
  and record proposed actions in the casefile. Skip board creation and allocation.
- **An active ticket already tracks the repair.** Link its real ID, regardless
  of prefix, and its board reference. Preserve its state and owner. Multiple
  reports of that defect link to the same finding. A related ticket for a
  different behavior belongs in the evidence, with its relationship explained.
- **An old fix regressed.** Link the original ID, source file, historical fix
  evidence and current failure. Link an active successor if one exists.
  Otherwise flag the regression against the original ID for the owner to
  decide whether to reopen it or commission a successor. Preserve the archive.
  Respect recorded cancellations, deferrals and owner decisions.
- **A genuinely new defect needs an edit and `TICKETS.md` exists.** Allocate
  one `A` ticket with `tickets-zordon`, including the concrete impact. Cite
  its ID on the finding. Evidence-only notes, verified strengths, uncovered
  scope and undecided architectural proposals stay in the report.
- **No `TICKETS.md` and there are actionable findings** → **ask, once**: "`<N>` verified findings. Shall I open a
  ticket board (`TICKETS.md`) and log them as A-tickets?" On yes, create the file
  from `tickets-zordon`'s template and log them. On no, the casefile stands alone
  and say so plainly — the findings live only in that file.
- **No one to ask** — a subagent, a batch run, or a prompt that forbids questions
  ("don't ask, just act")? Then **do not create the board**: write the casefile,
  say `board: not created (no user to ask)` in the report, and list the findings
  the casefile holds. Creating a `TICKETS.md` nobody asked for plants a second
  board in a repo that may already have one elsewhere, and it was a tested agent
  under exactly that pressure that did it. The ask is a gate, not a formality —
  when it cannot be answered the answer is no.
- **New IDs come from `tickets-zordon` or not at all.** Use its allocator,
  which accounts for active and archived IDs. Never invent a private series (`N1`, `F1`, `S1`)
  for sherlock's findings: an ID that tickets-zordon does not define is one nobody
  can look up, and it silently collides the moment a real `A` ticket reaches that
  number. If you cannot allocate against a board, the finding has a casefile
  position and no ID — say that, rather than minting one.
- Either way this happens **before** the Phase 3 report, so the summary can cite
  ticket IDs (`A7`, `A8`) rather than casefile positions. An ID is what the user
  says back to you in the next session.
- The casefile line and the ticket line say the same thing in their own registers:
  the ticket is a plain one-line title, the casefile carries the evidence.
  Architectural proposals are **not** tickets — they are decisions, and they stay
  in their own section until the user picks one.

> "I have written it down twice: once as evidence, once as work. The first is for
> the record; the second is for whoever has to do something about it."

### Render and check the casefile

Keep the run data at the audited repo root in `CASEFILE.json`. Follow the
[worked data example](../scripts/example-casefile.json) for the renderer's format.
Use the evidence from this audit for every entry. Omit the example's
`preview: true` marker for real evidence.
Append each dated run to `runs` oldest first and use a unique run ID. Preserve
earlier evidence and real ticket references. Before the first migration, copy
the exact existing `CASEFILE.md` contents into `legacyMarkdown`. If a later run
confirms a fix, annotate the historical finding with its verified `fixed` SHA.

From the audited root, substitute the path to the loaded skill for `<skill>`.

```sh
node "<skill>/scripts/render-casefile.mjs" CASEFILE.json .
```

The two local reports, `CASEFILE.md` and `CASEFILE.html`, must agree on scope,
gaps, findings, discarded count, ticket references, strengths and proposals.
Open the HTML offline, exercise search and filters, and check a finding's
evidence and ticket history. For a PDF use the report's print control and
**Save as PDF**. The print layout must include the full audit despite an
active search, severity filter or collapsed section. Check the printed scope
and finding counts against the data for the represented runs. If PDF delivery
was requested, save `CASEFILE.pdf` and verify that file before linking it.
State any rendering or export failure precisely and retain the audit evidence.
