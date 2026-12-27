# Claim-support checks

File: `docs/research/<slug>/claims.json`

```json
{
  "claims": [
    {
      "id": "c1",
      "text": "One sentence claim.",
      "evidence_ids": ["ev-01"],
      "anchor_quote": "optional substring from snippet",
      "confidence": "supported"
    }
  ]
}
```

Deterministic rules (enforced by `scripts/claim-support-check.mjs`):

| Code | Rule |
|------|------|
| `missing_evidence_ids` | Every claim has a non-empty `evidence_ids` array |
| `unknown_evidence_id` | Each id exists in `evidence.json` `items` |
| `anchor_not_found` | If `anchor_quote` is set, normalized quote appears in at least one linked snippet |
| `verified_needs_two` | If `confidence` is `verified`, at least two `evidence_ids` from different sources |
| `empty_snippet` | Linked evidence must have non-empty `snippet` when anchor or verified checks apply |

Normalization for anchors: lowercase, collapse whitespace, strip punctuation except
alphanumerics and spaces.

The checker prints JSON `{ ok, errors: [{ claim_id, code, message }] }` and exits
non-zero when `ok` is false.