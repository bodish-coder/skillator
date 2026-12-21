---
name: canvas-arwen
description: >-
  Posters, Open Graph cards, cover art, and generative canvas pieces — not
  product UI. Use when the brief is mostly visual output (print, social
  preview, algorithmic art) or when this skill is named. Philosophy →
  reference → canvas → refine, with a mandatory render-and-look loop.
  Curated SIL OFL fonts live in assets/fonts/. Generative work loads vendored
  p5 from vendor/p5/ (no CDN). NOT for app screens or design-system UI
  (design-arwen), NOT for dependency or perf tuning (upgrade-reactor,
  tune-reactor).
user-invocable: true
argument-hint: "[poster|og|generative] [brief or output path]"
license: MIT
---

# canvas-arwen — posters, OG cards, generative art

Landscape plan: `canvas-design` + `algorithmic-art` → this skill (was
`canvas-rapunzel` in the plan). **Port into skillator — never install
third-party skills as-is.** MIT workflow is re-expressed; fonts keep SIL OFL
files beside them (see [UPSTREAM.md](UPSTREAM.md)).

**Bar:** ship a raster or SVG you actually opened and judged. Describing a
layout in chat is not delivery.

## When to use

| Situation | Mode | Read |
|---|---|---|
| Event poster, zine page, talk slide as still image | `poster` | [references/posters-og.md](references/posters-og.md) |
| `og:image`, social card, link preview asset | `og` | [references/posters-og.md](references/posters-og.md) |
| Seeded generative piece, p5 sketch, export loop | `generative` | [references/generative.md](references/generative.md) |
| Pipeline and phases | any | [references/pipeline.md](references/pipeline.md) |
| Render-and-look checklist | any (mandatory before done) | [references/render-and-look.md](references/render-and-look.md) |
| OFL font curation | any with custom type | [references/fonts.md](references/fonts.md) |

**Routing.** First token is `poster`, `og`, or `generative` → that mode; rest is
the brief. Otherwise infer from intent and say which mode in one line.

**Delegate UI work.** Screens, dashboards, and forms → `skillator:design-arwen`.
Read `DESIGN.md` when present; inherit palette and type unless the brief is
explicitly off-brand art.

## Pipeline (run in order)

1. **Philosophy** — one paragraph: audience, emotion, one memorable device, what
   must stay legible at thumbnail size (OG) or arm's length (poster).
2. **Reference** — gather 2–3 visual anchors (palette, composition, type rhythm);
   name them in one line each; no mystery mood boards.
3. **Canvas** — build the artifact (HTML canvas, SVG, or p5 sketch). Use
   `assets/fonts/` for OFL faces; load p5 only from
   `plugin/skills/canvas-arwen/vendor/p5/p5.min.js` after you vendor it (see
   [vendor/p5/README.md](vendor/p5/README.md)).
4. **Refine** — run the [render-and-look](references/render-and-look.md) loop
   until checklist passes or you document one accepted tradeoff.

Depth for each phase: [references/pipeline.md](references/pipeline.md).

## Render-and-look (non-negotiable)

```
RENDER TO FILE → OPEN THE FILE → LIST WHAT IS WRONG → FIX → REPEAT
```

Never mark done from model imagination alone. Use a real viewer (browser tab,
image preview, or `screenshot-argus` when wired). Full steps:
[references/render-and-look.md](references/render-and-look.md).

## p5 path (generative)

| Piece | Path |
|---|---|
| Vendored library (you add) | `vendor/p5/p5.min.js` |
| Stub / install notes | [vendor/p5/README.md](vendor/p5/README.md) |
| Local viewer shell | [templates/viewer.html](templates/viewer.html) |
| FIXED vs VARIABLE regions | [references/generative.md](references/generative.md) |

Do not load p5 from a CDN in shipped artifacts.

## Selftest (layout + loop checklist)

```text
node plugin/skills/canvas-arwen/scripts/render-loop-selftest.mjs --selftest
```

Windows:

```text
powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/canvas-arwen/scripts/render-loop-selftest.ps1 --selftest
```

## Related

- `skillator:design-arwen` — product UI, DESIGN.md, craft floors
- `docs/plans/skill-landscape-2026-12-17.md` — port map (`canvas-design`, `algorithmic-art`)
- [UPSTREAM.md](UPSTREAM.md) — MIT + SIL OFL attribution