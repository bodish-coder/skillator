# Evidence store schema

File: `docs/research/<slug>/evidence.json`

```json
{
  "slug": "<slug>",
  "updated": "<ISO-8601>",
  "items": [
    {
      "id": "ev-01",
      "url": "https://example.com/page",
      "title": "Human title",
      "fetched_at": "2026-12-22",
      "published_at": "2026-06-01",
      "snippet": "Verbatim or faithfully trimmed excerpt used for anchor checks.",
      "rank_lists": ["web"],
      "notes": "optional"
    }
  ]
}
```

Rules:

- `id` is stable for the slug; never reuse ids for a different URL.
- `snippet` must be long enough for anchor checks (≥ 40 chars when possible).
- `source` (optional) names what the row was taken from, when several rows share it: every row
  of one video has `youtube:<id>`, of one local transcript `file:<hash of its text>`, so `verified` never counts one video twice.
  Without `source` the row's `url` is the source, so two rows of one page are one source too.
- `fetched_at` is when your session retrieved the page (not the source publish date).

Human index: maintain `evidence-index.md` as a markdown table keyed by `id`.