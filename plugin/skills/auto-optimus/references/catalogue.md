# The test catalogue

`.skillator/test-catalogue.md`, committed with the repo. It lists every test program, fixture,
simulator, benchmark and CI job, so that nobody writes the same test twice.

## Form

Group the rows under `##` headings by area. Each table has exactly these columns:

```markdown
| Program | Run | Covers | Safe | Last result | Proved |
|---|---|---|---|---|---|
| `test/cart.test.mjs` | `node --test test/cart.test.mjs` | Totals and discounts | yes | pass 2026-12-27 | F12 |
```

| Column | Rule |
|---|---|
| Program | Paths in backticks from the repo root. The first is the program. Then the fixtures and helpers it uses. `*` matches in one folder, `**` in all folders below. Keep a pattern as narrow as the files that the command runs |
| Run | One command in backticks, which starts in the repo root |
| Covers | What it proves, in one line |
| Safe | `yes`, or `no: <reason>`. Not safe: production, real messages, money, an account, or too heavy for this computer |
| Last result | `pass <date>`, `fail <date>: <what>` or `not run: <reason>`. More detail can follow a pass after `: ` |
| Proved | IDs of the tickets for which it proved a machine item, or `-` |

Write `\|` for a pipe in a cell. A file that only looks like a test goes in a last table, with a
reason:

```markdown
| Not a test program | Reason |
|---|---|
| `scripts/check-in.mjs` | The hotel check-in page |
```

## Make or repair it

1. Run `discover`. It finds test names, test and fixture folders, self-test flags, `node:test`
   and similar imports, `package.json` test scripts and CI files.
2. It cannot see a program with an unusual name, or a normal tool with a check mode, such as
   `generate.mjs --check`. Read each command that the CI files, the build files, a validator, the README
   and the notes of the project start. If it can fail, it needs a row.
3. Write one row for each program or for each folder that one command runs.
4. Read a program before you run it. Run each safe one once, with a time limit, at most two heavy
   ones at a time. Write the result and date that you saw.
5. A failure is a result. Write it, and log a ticket if the board has none. Do not repair it
   inside this step.
6. Run `check` until it reports 0 problems.
