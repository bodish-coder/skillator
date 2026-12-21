# Color engineering — OKLCH, gamut, ramps, derived tokens

Read this when you define or audit a palette, build semantic tokens, or check contrast
before anything renders. [craft.md](craft.md) states the contrast floors; this file
is *how* to engineer colors that survive sRGB screens and static checks.

**Static check:** `scripts/gamut-safe-contrast.mjs` (Windows twin: `.ps1`) — WCAG ratio
with sRGB gamut clipping for `oklch()` and hex. See [verify.md](verify.md) for pairs
to run and browser sampling.

---

## CSS Color 4/5 — what to use where

- **Author tokens in OKLCH** (`oklch(L C H)`). Lightness `L` is 0–1 (or `%`). It matches
  how you think about ramps and dark mode.
- **`color-mix(in oklch, …)`** for derived roles — borders, muted text, hover surfaces —
  without hand-maintaining twelve hex files.
- **`color(display-p3 …)`** only when you ship a wide-gamut asset path *and* keep an
  sRGB fallback that still passes contrast. P3 without a clipped sRGB twin is a gamble on
  cheap panels.
- **Never chain opaque tokens only through alpha** for text or borders you must prove —
  craft.md and the ship gate need resolved RGB pairs.

---

## Gamut mapping (sRGB is the contract)

Many OKLCH accents are **out of sRGB**. Browsers clip to the display gamut; your design
file does not warn you.

1. **Pick the intent in OKLCH** (hue, vividness, lightness target).
2. **Map to sRGB for the token file** — lower chroma at the same `L` and `H` until
   `gamut-safe-contrast` reports `gamutClipped: false`, or accept clip and re-check contrast.
3. **Document the clip** in DESIGN.md when the brand color had to dull for the web:
   `Deliberate: accent chroma 0.18 → 0.12 for sRGB; P3 optional later`.

Rule of thumb: if `C > 0.2` at `L` between 0.45 and 0.75, assume clip on sRGB. Neon
greens and electric blues are the usual failures.

---

## Ramp test (neutrals and accents)

Build an 11-step ramp from ink → page (or the reverse in dark mode). Steps at
`L` 0.15, 0.25, … 0.95 with shared hue and controlled chroma.

| Check | Pass |
|---|---|
| Lightness order | Every step is lighter than the previous (dark mode: darker) |
| Chroma curve | Chroma peaks mid-ramp; drops toward white *and* black (OKLCH does not keep vivid edges) |
| Hue drift | ΔH between neighbours ≤ 3° unless you are intentionally shifting |
| Pair contrast | Ink on page ≥ 7:1; muted on surface ≥ 4.5:1; placeholder ≥ 4.5:1 |
| Adjacent UI | Neighbouring surface steps ≥ 1.05:1 (1.4.11 non-text) when both carry meaning |

Sort steps by **perceived** order, not hex sort — run the script on each text/surface pair.
Rainbow out-of-order ramps fail choropleths and heatmaps ([product-ui.md](product-ui.md) maps).

---

## Derived tokens (semantic roles from few anchors)

Anchor roles only: `--ink`, `--page`, `--accent`, optional `--hue`. Derive the rest:

| Role | Recipe (OKLCH) |
|---|---|
| `--surface` | Same `H` as page, `L` between page and ink, chroma ≤ page |
| `--muted-ink` | `color-mix(in oklch, ink 72%, page)` then re-check 4.5:1 on surface |
| `--border` | `color-mix(in oklch, ink 12%, page)` — must hit ≥3:1 vs surface (non-text) |
| `--accent-subtle` | `color-mix(in oklch, accent 18%, page)` for tinted wells |
| `--ring` | Accent or ink at higher chroma; ≥3:1 vs **page** background, not only the button fill |
| `--danger` | Fixed hue (~25–30), separate from accent; do not reuse accent red |

Re-run **gamut-safe-contrast** after every mix. Mixing can push chroma back out of gamut.

**Product UI density:** keep border and muted recipes explicit in tokens — alpha stacks on
tinted cards fail static contrast (craft.md).

---

## Chart border trick

Adjacent series colours with similar `L` merge on projectors and inexpensive LCDs.
`dataviz` owns palettes; arwen owns the edge rule:

1. Give each fill a **1px stroke** in the *opposite luminance direction* of the fill
   (light fill → stroke at `L - 0.12`; dark fill → stroke at `L + 0.12`, same `H`).
2. Stroke must be ≥3:1 against **both** neighbouring fills where segments touch.
3. On dark dashboards, prefer stroke + slight inner highlight over glow halos (non-text
   contrast and chart clutter).

For donut and pie charts, stroke the sector edge **and** the outer rim against the card
surface.

---

## Layout pointers (colour-adjacent)

Full layout tables live in [product-ui.md](product-ui.md) and [craft.md](craft.md). When
colour and layout meet:

- **Container ladder:** page → max-width content → nested panels — each step gets its own
  surface token from the ramp, not the same `--surface` everywhere.
- **Font budget:** at product density, one sans + optional mono for machine strings; display
  face only in brand register ([SKILL.md](../SKILL.md) Phase 0).

---

## Workflow

1. Commit to hue and strategy (SKILL.md Phase 1).
2. Build ramps + derived tokens; run ramp test table.
3. Run `gamut-safe-contrast` on every gate pair (body, muted, placeholder, disabled,
   on-accent, border, ring).
4. Ship tokens; verify computed colours in browser per [verify.md](verify.md).