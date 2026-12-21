## Fetching state

Whole board: read `TICKETS.md`. Just the open ones:

```
grep -nE '^\s*- \[[ ~c%v^!?]\]' TICKETS.md
```

`[x]` and `[-]` are the closed states, so neither shows up there; `[c]`, `[%]`, `[^]`, `[!]`
and `[?]` do.

When the user says a bare ID ("do B3", "what's F12"), grep for it and act on
that line — in `TICKETS-archive.md` if the board does not have it.
