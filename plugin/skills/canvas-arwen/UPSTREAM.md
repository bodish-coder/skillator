# canvas-arwen upstream

canvas-arwen re-expresses Anthropic's `canvas-design` and `algorithmic-art`
skills (MIT workflow; OFL fonts when bundled). No upstream SKILL.md is vendored
wholesale. This manifest records sources for attribution and later
`upstream-check` pins.

Move a reference to `## Upstreams` when its absorbed commit is known.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | canvas-arwen files / sections |
|---|---|---|---|---|---|
| canvas-design | `anthropics/skills` | `skills/canvas-design` | landscape ref; pin with upstream-check | 2026-12-22 | `SKILL.md` pipeline; `references/pipeline.md`, `posters-og.md`, `render-and-look.md`, `fonts.md` |
| algorithmic-art | `anthropics/skills` | `skills/algorithmic-art` | landscape ref; pin with upstream-check | 2026-12-22 | `references/generative.md`; `templates/viewer.html`; `vendor/p5/` path contract |

Notes on the rows:

- **Reframed, not copied.** Skillator names the skill `canvas-arwen` (landscape
  alias `canvas-rapunzel`). Poster + generative modes share one pipeline.
- **Fonts:** SIL OFL — each family keeps `OFL.txt` beside binaries in
  `assets/fonts/` (landscape licence row).
- **p5:** LGPL-2.1. `vendor/p5/p5.min.js` is p5.js v1.11.3; `LICENSE.txt` sits beside it.
- **Fonts:** Libre Baskerville, Source Sans 3, and Source Code Pro from `google/fonts`, each with `OFL.txt`.
- **Excluded:** Installing `anthropics/skills` as a plugin; CDN p5 in shipped
  artifacts.

## Modifications

Procedure and references rewritten in skillator voice. `render-loop-selftest.mjs`
is skillator-only (path + checklist validation, no renderer).

## License

### anthropics/skills — canvas-design / algorithmic-art (MIT)

Re-expressed workflow derived from Anthropic's public skills (MIT). Retain this
notice when redistributing substantial portions of `SKILL.md` or `references/*`.

```
MIT License

Copyright (c) Anthropic, PBC and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### SIL Open Font License 1.1 (fonts)

When you copy OFL fonts from an upstream skill bundle or a foundry:

- Keep the font's `OFL.txt` (or equivalent) **in the same directory** as the
  font files under `assets/fonts/`.
- Do not sell the fonts standalone; follow OFL reserved-name rules.
- Full text: [https://openfontlicense.org](https://openfontlicense.org)

### p5.js (when vendored)

Library file `vendor/p5/p5.min.js` is LGPL-2.1. When added, ship the upstream
copyright and license notice alongside the binary and note version in the
Upstreams table.