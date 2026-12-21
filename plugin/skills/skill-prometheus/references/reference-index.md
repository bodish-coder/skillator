# Reference index — cited search across skill refs

Techniques from **repomix-explorer** (pack and grep) and **Skill_Seekers**
(index + search with citations). Upstream packing for ports lives in
`skillator:port-prometheus` → `references/pack.md`; this reference is for **routing
SKILL.md files** that split depth into `references/*.md`.

## When

A skill's body is a router (see `references/7-structure-and-token-cost.md`) and the
agent must pick **one** reference without loading every file.

## Build the index

From the skill directory:

```sh
node scripts/reference-index.mjs build .
node scripts/reference-index.mjs search . "holdout split"
```

`build` writes `.skillator/reference-index.json` beside the skill (gitignored in consumer
repos; commit the script, not the cache).

Each row: `path`, first `#` heading, top `##` headings, and a short excerpt — enough to
cite `references/foo.md` in the reply.

## Rules

- Search is substring over path + headings + excerpt (MVP). SQLite cited search is a later
  step; do not vendor Skill_Seekers verbatim.
- Re-run `build` after reference files move or headings change.
- For oversized SKILL.md splits (landscape F-ticket), index **references** first; the router
  SKILL.md stays under the 20 KB compaction budget.