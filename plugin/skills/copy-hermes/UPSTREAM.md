# copy-hermes upstream

copy-hermes re-expresses marketing and positioning methods from marketingskills,
wondelai, and blader/humanizer (MIT). No upstream SKILL.md files are vendored
wholesale; this manifest records method sources for attribution and optional
`upstream-check` drift watch.

Move a reference to `## Upstreams` when its absorbed commit is known.

Version numbers are not a signal. The check compares commits, not versions.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | copy-hermes files / sections |
|---|---|---|---|---|---|
| wondelai-positioning | `wondelai/skills` | `obviously-awesome/SKILL.md`<br>`storybrand/SKILL.md`<br>`hundred-million-offers/SKILL.md` | `0dea03f507c913801c94516e352e6859116a02d5` | 2026-12-22 | `references/methods.md` five-step positioning, SB7 one-liner, value equation |

Notes on the rows:

- **Reframed, not copied.** Upstream packs are agent instructions; here they are
  a single pipeline, `docs/copy/*` artifacts, seven sweeps, and the shared
  plain-prose floor.
- **humanizer** does not ship inside this skill; F287 `plain-prose.md` is the
  enforceable floor. copy-hermes applies it on every surface.
- **marketingskills** and **humanizer** commits are placeholders until
  `absorb-rogue` or `upstream-check` pins them — methods are already re-expressed.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | copy-hermes files / sections |
|---|---|---|---|---|---|
| marketingskills-copy | `marketingskills/skills` (landscape ref) | `copywriting/SKILL.md`<br>`copy-editing/SKILL.md`<br>`product-marketing/SKILL.md`<br>`offers/SKILL.md`<br>`pricing/SKILL.md` | `pending-watch` | 2026-12-22 | `references/methods.md` surfaces, offer/first price; `references/seven-sweeps.md` sweeps, A/B/C, three-question gate |
| blader-humanizer | `blader/humanizer` | `SKILL.md` | `pending-watch` | 2026-12-22 | Cites `plugin/references/plain-prose.md` (floor absorbs humanizer pass pattern) |

## Modifications

Methods were rewritten in skillator voice. SB7 scoring uses seven explicit binary
criteria and `sb7-one-liner-score.mjs` instead of upstream wording.

## License

### wondelai/skills (MIT)

Re-expressed methods derived from `wondelai/skills` (MIT). Retain this notice
when redistributing substantial portions of `references/methods.md`.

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

### marketingskills (MIT)

Re-expressed methods derived from the marketingskills copy pack (MIT) named in
`docs/plans/skill-landscape-2026-12-17.md`. Retain this notice when
redistributing substantial portions of `references/seven-sweeps.md` or offer
sections in `references/methods.md`.

```
MIT License

Copyright (c) marketingskills contributors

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

### blader/humanizer (MIT)

The four-pass edit pattern and outcome-based tests are absorbed into
`plugin/references/plain-prose.md` (F287). Re-expressed use in copy-hermes does
not duplicate the upstream catalogue.

```
MIT License

Copyright (c) blader/humanizer contributors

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