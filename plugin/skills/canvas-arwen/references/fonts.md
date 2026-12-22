# Curated OFL fonts

Landscape rule: **copy each font with its OFL license file beside it.**

## Layout

```
assets/fonts/
  <FamilyName>/
    <FontFile>.woff2   # or .ttf/.otf
    OFL.txt            # or LICENSE.txt from the foundry
```

## Curated pack

These families ship in `assets/fonts/`:

| Family | Use |
|---|---|
| Libre Baskerville | Display and poster titles |
| Source Sans 3 | Body and OG copy |
| Source Code Pro | Labels and code |

When you add a face:

1. Confirm SIL Open Font License.
2. Keep `OFL.txt` in the same folder as the font binary.
3. Note the family in the art handover and in `UPSTREAM.md`.

## CSS

```css
@font-face {
  font-family: 'DisplayName';
  src: url('../assets/fonts/FamilyName/File.woff2') format('woff2');
  font-display: swap;
}
```

Prefer woff2 for web exports; embed licenses in the repo either way.