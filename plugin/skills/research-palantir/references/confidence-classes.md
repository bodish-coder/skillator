# Claim confidence classes

Tag every claim in `claims.json` and mirror in `findings.md`.

| Class | Meaning | Typical evidence |
|-------|---------|------------------|
| **verified** | Independent agreement | ≥ 2 distinct sources; anchors match snippets |
| **supported** | Single strong source | 1 primary source with anchor or official doc |
| **weak** | Plausible, thin support | 1 source, incomplete snippet, or `recency: unknown` only |
| **speculative** | Hypothesis for follow-up | Listed in `follow-ups.md`; not asserted as fact in summary |

Promotion rules:

- Do not label **verified** without two evidence ids passing the checker.
- Downgrade to **weak** when the only source is secondary commentary.
- **speculative** claims must not appear in the executive summary as settled fact.