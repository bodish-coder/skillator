# Posters and Open Graph cards

## Poster mode

- **Intent:** single dominant visual idea; type supports, does not compete.
- **Safe area:** keep titles and credits inside ~90% of the frame unless bleed is
  explicit.
- **Type:** one display face from `assets/fonts/`; tabular figures for dates and
  numbers.
- **Export:** know target DPI (screen 144 vs print 300). Vector-first (SVG) when
  text must stay crisp.

## OG / social card mode

Default canvas: **1200×630** (safe for many platforms; confirm if the brief
names Twitter, LinkedIn, or Discord).

| Check | Why |
|---|---|
| Title readable at 400px wide preview | Feed thumbnails crop aggressively |
| Logo/mark not in bottom-right dead zone | Some overlays hide corners |
| Contrast ≥ 4.5:1 on primary text | OG is still text someone must read |
| File size | PNG often \< 1 MB; stay under host limits |

**Text density:** one headline, optional subline — not a paragraph.

## Shared craft

- Inherit `DESIGN.md` tokens when the card represents the product; poster art may
  break brand deliberately — say so in one line.
- Run [render-and-look.md](render-and-look.md) at **full size** and at **thumbnail
  width** (400px) before done.