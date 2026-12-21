# UPSTREAM.md row

`practice/scripts/upstream-check.{sh,ps1}` parses the table under `## Upstreams`.
A malformed row is an **error**, not a skip.

## Required columns

| Name | Repo | Watched paths | Absorbed commit | Absorbed | Local files / sections |
|---|---|---|---|---|---|

- **Name** — short id used in `changed <name>` output
- **Repo** — `` `owner/repo` ``
- **Watched paths** — backtick paths; `<br>` between multiple paths (design-arwen style)
- **Absorbed commit** — full 40-char SHA at absorb time
- **Absorbed** — `YYYY-MM-DD`
- **Local files / sections** — where content landed (for humans and absorb tickets)

## After edit

1. Rerun `upstream-check` on that manifest; row must print `unchanged <name> <sha7>`.
2. Append a dated absorb subsection when the port had rule-level changes (design-arwen
   pattern).
3. Do not hand-edit `TICKETS.md` for the absorb close — use `skillator:tickets-zordon`
   when a ticket is filed.

See [watch.md](watch.md) for ongoing drift.