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
- `fetched_at` is when your session retrieved the page (not the source publish date).

Human index: maintain `evidence-index.md` as a markdown table keyed by `id`.