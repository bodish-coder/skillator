# Ablation table (simplify by deletion)

Re-expressed from antfu-simplify (MIT, pattern only). Use after the diff is correct; this is not a substitute for tests.

## Procedure

1. **List candidates** — helpers, flags, branches, or modules the diff added or touched that look optional.
2. **Delete one candidate** (or comment out only when deletion would break the build structurally).
3. **Run the project's checks** — unit tests, typecheck, or the smoke the ticket already named.
4. **Record outcome** in the ablation table.
5. **Restore** if anything breaks; otherwise leave the deletion staged for the user to accept.
6. Repeat until the list is empty or timeboxed.

Never ablate in production-only paths without a test that covers them.

## Ablation table (fill per run)

| # | Candidate (path or symbol) | Deleted? | Checks run | Result | Keep? |
|---|---|---|---|---|---|
| 1 | `fooHelper` in `src/x.ts` | yes | `npm test` | pass | drop — tests green without it |
| 2 | `USE_LEGACY` env branch | yes | `npm test` | fail: `auth.test.ts` | keep |

**Keep-list:** symbols and files that failed ablation — the minimum the tests prove you need.

## Tie-in to review tags

- A row that **keeps** after green tests → often `delete:` or `yagni:` in [review.md](review.md).
- A row on the keep-list → do not tag `delete:`; note `keep-list: <symbol>` in the report footer.

## Footer line

After the numbered findings and `net:` line, add when ablation ran:

```
ablation: <n> tried, <k> kept on keep-list.
```