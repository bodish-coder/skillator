# Seven sweeps

Run on each file in `docs/copy/<slug>/` that a customer will read (`landing.md`,
`readme-lead.md`, `release.md`, and `one-liner.md`). Mark pass/fail in
`sweep-log.md`. Re-run after substantive edits.

Inspired by marketingskills copy-editing passes (see [UPSTREAM.md](../UPSTREAM.md));
re-expressed for skillator + `plain-prose.md`.

| # | Sweep | Question | Fix if no |
|---|---|---|---|
| 1 | **Clarity** | Can a stranger state what this is in ten seconds? | Shorten the lead; move context below |
| 2 | **Specificity** | Are there concrete nouns, numbers, or limits? | Replace abstractions with one example |
| 3 | **Customer voice** | Is the hero the reader, not the vendor? | Rewrite "we" leads as "you" outcomes |
| 4 | **Benefit order** | Does each block lead with outcome before mechanism? | Invert sentences |
| 5 | **Objection** | Is the top doubt named or answered? | Add one line addressing it |
| 6 | **Proof** | Is there a verifiable claim near each strong promise? | Add link, metric, or scoped demo |
| 7 | **Plain prose** | Did you run the four passes (and prose-lint when wired)? | Cut tells; protect quotes and names |

**Three-question gate** (before calling sweeps done):

1. Does every sentence map to `product-brief.md` or positioning?
2. Would `discover-palantir` evidence support the strongest claim?
3. Does the one-liner still match the hero section?

**A/B/C diagnosis** (pick one primary problem per file):

- **A — Attention:** the right reader does not recognize themselves → fix
  character and problem in the lead.
- **B — Belief:** they bounce on trust → add proof and narrow the promise.
- **C — Action:** they agree but do not act → sharpen CTA and reduce effort.

Log which diagnosis applied in `sweep-log.md`.