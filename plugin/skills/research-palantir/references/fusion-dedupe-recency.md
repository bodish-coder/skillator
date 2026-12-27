# Rank fusion, dedupe, recency

Use after gather, before writing `evidence.json`.

## Normalize URL

Lowercase host. Strip trailing `/`. Remove `utm_*` query params. Treat `http` and
`https` with the same host+path as one URL. The `youtu.be/`, `watch?v=`, `shorts/`, `embed/`
and `live/` links of one YouTube id are one URL, whatever their `t=`: the
video is ranked once, by its `source`. Its timestamped rows are not duplicates - all of them stay in `evidence.json`.

## Dedupe

One evidence candidate per normalized URL. Keep the copy with the best (lowest) rank
in any list. Merge `rank_lists` labels when the same URL appeared in multiple lists.

## Reciprocal rank fusion (RRF)

For each URL, score:

```text
RRF(url) = sum over lists L of 1 / (k + rank_L(url))
```

Default `k = 60`. Rank within each list starts at 1. URLs missing from a list
contribute 0 for that list.

Sort descending by RRF. Ties break by earlier publish date when known, else stable
url sort.

## Recency window

Drop candidates with `published_at` older than `now - window_days` from the mode
dial. If date is unknown, keep the row but tag `recency: unknown` in notes; do not
use it as the sole support for **verified**.

## Outputs

- `fused-ranking.json` — array of `{ url, rrf, rank, rank_lists, published_at? }`
- `fused-ranking.md` — top N table for humans (N = 2× target claims for the mode)