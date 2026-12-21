# discover-palantir upstream

discover-palantir re-expresses discovery methods from wondelai and phuryn skill
packs (MIT). No upstream SKILL.md files are vendored wholesale; this manifest
records method sources for attribution and optional `upstream-check` drift watch.

Keep the table under `## Upstreams` in its current shape if you extend it.

Version numbers are not a signal. The check compares commits, not versions.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | discover-palantir files / sections |
|---|---|---|---|---|---|
| wondelai-discovery | `wondelai/skills` | `mom-test/SKILL.md`<br>`jobs-to-be-done/SKILL.md`<br>`continuous-discovery/references/assumption-mapping.md` | `0dea03f507c913801c94516e352e6859116a02d5` | 2026-12-22 | `references/methods.md` Mom Test, JTBD forces, opportunity tree; `scripts/mom-test-score.mjs` X/7 rubric |
| phuryn-pm-discovery | `phuryn/pm-skills` | `pm-execution/skills/strategy-red-team/SKILL.md`<br>`pm-execution/skills/pre-mortem/SKILL.md`<br>`pm-product-discovery/skills/prioritize-assumptions/SKILL.md` | `8202bdd7f172f55636102768083461e43b6ec359` | 2026-12-22 | `references/methods.md` red-team, pre-mortem, assumption triage |

Notes on the rows:

- **Reframed, not copied.** Upstream packs are agent skill instructions; here they
  are a single pipeline, `docs/discovery/*` artifacts, and a handoff contract to
  `spec-watson`.
- **Absorbed commit** on the phuryn row is the tip at import time for
  `strategy-red-team`; pre-mortem and prioritize-assumptions were read at
  `67ee404c01bec2b31db41ac545721e2a71ff2430` and
  `a372bee16dc2275e26078ca70a2eb7614ea316f7` respectively — absorb together on
  the next phuryn port.
- **deanpeters/Product-Manager-Skills** (NC-SA) is landscape **re-express only**;
  synthesis moves are not copied from that repo.

## Modifications

Methods were rewritten in skillator voice. Mom Test scoring uses seven explicit
binary criteria and a local JSON scorer instead of upstream wording or X/10
quick diagnostics.

## License

### wondelai/skills (MIT)

Re-expressed methods derived from `wondelai/skills` (MIT). Retain this notice
when redistributing substantial portions of `references/methods.md` or the scorer.

```
MIT License

Copyright (c) wondelai/skills contributors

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

### phuryn/pm-skills (MIT)

Re-expressed methods derived from `phuryn/pm-skills` (MIT). Retain this notice
when redistributing substantial portions of `references/methods.md`.

```
MIT License

Copyright (c) phuryn/pm-skills contributors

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