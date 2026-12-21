# Isomorphism test (diagram vs prose)

The diagram and its source must describe the **same** system: same named parts,
same directed relationships. This is a **stub gate** for agents and dry-run
fixtures; it does not replace human review.

## Inputs

| Field | Meaning |
|---|---|
| `sourcePath` | Markdown or design file that names components and flows |
| `renderPath` | HTML or SVG holo wrote |
| `nodes` | `{ id, label }[]` extracted from prose |
| `edges` | `{ from, to, label }[]` extracted from prose |

Fixture shape: `scripts/fixtures/architecture-isomorphism-stub.json`.

## Procedure

1. **Extract** nouns and `A -> B` (or table) flows from `sourcePath` into
   `nodes` and `edges`.
2. **Inventory** the render: every visible box label and arrow label must map to
   an entry (case-insensitive, trim whitespace).
3. **Orphans:** fail if the render shows a labeled box or arrow not in the
   inventory.
4. **Ghosts:** fail if prose names a component or flow with no box or arrow in
   the render (unless listed in `acceptedGaps`).
5. **Record** `verdict`: `pass`, `fail`, or `pass-with-gaps` with `gaps[]`
   strings.

## Stub automation

```sh
node <SKILL>/scripts/architecture-selftest.mjs --dry-run <SKILL>/scripts/fixtures/architecture-isomorphism-stub.json
```

The dry-run checks JSON shape and checklist linkage only — it does not parse
HTML yet. A future ticket may add pixel or DOM inventory.

## Pass criteria (MVP)

- `verdict` is `pass` or `pass-with-gaps` with every gap explained in one line.
- Render-and-look already passed or has a tradeoff on file.