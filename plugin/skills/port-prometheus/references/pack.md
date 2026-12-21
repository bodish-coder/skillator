# Pack — snapshot upstream for read/map

Goal: one artifact you can grep without checking out every branch.

## Inputs

- `owner/repo` (GitHub) or a local clone path
- Explicit **watched paths** (files or directories) — same list that will appear
  in the UPSTREAM.md row

## Procedure

1. **Shallow read at tip.** Prefer `gh api repos/<owner>/<repo>/contents/<path>`
   for single files, or a sparse checkout / `git archive` at `HEAD` for trees.
   Record the commit SHA you read; that is the candidate **absorbed commit** if
   this port lands unchanged.
2. **Pack.** Concatenate watched paths into one text bundle with clear path
   headers (`=== path/to/file ===`). Techniques borrowed from repomix-explorer:
   strip binaries, cap huge files, keep licences and README adjacent to the skill
   tree.
3. **Grep the pack.** Search for rule keywords, SKILL.md sections, and licence
   files before opening a browser diff. Note line counts and section headings for
   the map table.
4. **Do not** pack secrets, `.env`, or credentials. If the upstream ships them,
   stop and file a security note; do not copy.

## Outputs

- Pack text (session-local; do not commit upstream verbatim unless licence allows)
- Tip SHA and compare base (previous absorbed commit from the manifest row, if any)
- Compare URL: `https://github.com/<owner>/<repo>/compare/<old>...<new>`

Next: [map.md](map.md).