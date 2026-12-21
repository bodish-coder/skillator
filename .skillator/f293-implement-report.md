# F293 implement report — design-arwen colour + layout ports (RUN-0057 stage 413)

**Session:** @cu-pend21 · **Agent:** @sher · **Grade:** bounded MVP (Top 10 #6 subset)

## Delivered

| Item | Path |
|---|---|
| Colour engineering reference | `plugin/skills/design-arwen/references/color.md` |
| Gamut-safe WCAG script | `plugin/skills/design-arwen/scripts/gamut-safe-contrast.mjs` |
| Windows twin | `plugin/skills/design-arwen/scripts/gamut-safe-contrast.ps1` |
| Node tests | `plugin/skills/design-arwen/tests/gamut-safe-contrast.test.mjs` |
| SKILL + craft + verify pointers | `SKILL.md`, `references/craft.md`, `references/verify.md` |
| APCA advisory | `plugin/skills/a11y-toph/references/checks.md` §6 |
| Upstream note | `design-arwen/UPSTREAM.md` color-expert row (re-expressed, not installed) |

## Not in this MVP (full F293 / landscape #6 backlog)

- nothing-design font-budget / container ladder tables, Industrial monochrome style, data-dense form table
- `styles.md` 17th style, `anti-slop.md` frontend-design clusters
- `bundle-single-html` script
- Deferred to later tickets; pointers in `color.md` link to existing craft/product-ui.

## Collision avoidance

No edits under `.github/workflows/` or `plugin/practice/scripts/check-skill-size*`.

## Verification

```
node --test plugin/skills/design-arwen/tests/gamut-safe-contrast.test.mjs
node plugin/skills/design-arwen/scripts/gamut-safe-contrast.mjs selftest
```

5/5 tests pass; CLI selftest prints `ok`.

## Commit

Message: `F293: design-arwen colour + layout ports [cu-pend21]`