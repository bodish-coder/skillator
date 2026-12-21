# Pipeline — philosophy → reference → canvas → refine

## Philosophy (≈5 minutes)

Answer in prose before pixels:

- Who sees this and in what context (feed thumbnail, print wall, repo README)?
- One sentence signature — the shape, motif, or type move someone remembers.
- Hard constraints: exact pixels for OG, bleed/safe for print, brand colors from
  `DESIGN.md` if it exists.
- What must stay readable at the worst size (tiny OG crop, back of the room).

Stop when you can state the signature without adjectives like "modern" or "clean".

## Reference (≈10 minutes)

Collect **named** anchors — not a mood board dump:

| Anchor | What you steal |
|---|---|
| Composition | grid, asymmetry, focal point |
| Color | 3–5 values with roles (ground, ink, accent) |
| Type | one display + one text face from `assets/fonts/` or system fallback |

Write one line per anchor. If the user supplied references, cite paths or URLs.

## Canvas (build)

Pick the output stack:

| Mode | Typical stack | Export |
|---|---|---|
| `poster` | SVG or HTML → raster | PNG/PDF at target DPI |
| `og` | HTML or SVG at 1200×630 (or platform size) | PNG ≤ 8 MB |
| `generative` | p5 in `templates/viewer.html` | PNG sequence or still |

Rules:

- Embed or link OFL fonts from `assets/fonts/` with license files beside them.
- Generative: seed in URL or constant; document FIXED (layout chrome) vs VARIABLE
  (art parameters) in [generative.md](generative.md).
- Save sources under the user's output dir or `docs/art/` when the repo has no
  convention.

## Refine (loop)

Switch to [render-and-look.md](render-and-look.md). Refine means **measured**
changes: contrast, crop, type size at thumbnail, halos on OG text, generative
seed stability. Cap at three full loops unless the user asks for more; then
record the remaining flaw as an accepted tradeoff in one line.