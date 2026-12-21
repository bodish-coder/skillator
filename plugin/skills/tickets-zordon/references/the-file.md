## The file

Create it if missing, with exactly this shape:

```markdown
# TICKETS

Legend: `[ ]` pending · `[~]` in-progress · `[c]` coded · `[%]` dev testing · `[b]` bench testing · `[^]` live testing · `[!]` blocked · `[?]` decide · `[>]` deferred · `[x]` done · `[-]` cancelled
IDs are permanent — never reuse or renumber. Append new tickets at the end of
their section.

## Bugs

- [x] B1 — Login redirect loops on expired session
- [~] B2 — CSV export drops the last row
  - [x] B2a — off-by-one in the writer
  - [ ] B2b — add regression test
- [!] B3 — Avatar upload 500s over 5MB (blocked: needs S3 creds from ops)

## Features

- [ ] F1 — Dark mode
- [ ] F2 — Bulk delete in the table view

## Documentation

- [x] D1 — Capture the import format decision. Use CSV with headers. [Details](docs/research/D1-import-format.md)

## Agent-found

- [ ] A1 — Unhandled promise rejection in the upload worker (runtime)
- [>] A2 — `parseDate` silently returns Invalid Date on empty string (deferred: after the parser rewrite)
```

Line format, kept greppable: `- [<status>] <ID> — <one-line title>`. Optional
trailing ` (@owner)` or ` (branch: x)` if the user wants it, and the
`[app: ..] [src: ..] [decide: ..] [owner: ..] [by: ..]` tags of **Apps and people** before it; nothing
else. Sub-parts are indented two spaces under their parent.

The title comes first and is short: at most 60 characters, a name the owner
recognises, ending at the first `. ` or ` (` — /skillator-pending cuts it there — and the
detail follows. Write the title before the spec.
Good: `- [ ] F12 — CSV export. The table view gets an Export button; ...`.
Bad: `- [ ] F12 — The table view gets an Export button that writes the filtered rows ...`
(the title is the whole spec, and /skillator-pending shows a cut sentence).
`check-tickets.sh` warns on every open line whose title is over 60 or empty.
