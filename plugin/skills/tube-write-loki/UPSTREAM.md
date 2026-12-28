# tube-write-loki upstream

Ideas from one MIT repo, rewritten. No upstream file is vendored.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | tube-write-loki files / sections |
|---|---|---|---|---|---|
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-script/SKILL.md`<br>`skills/yt-package/SKILL.md`<br>`skills/yt-package/title.py`<br>`skills/yt-seo/SKILL.md`<br>`skills/yt-comment/SKILL.md`<br>`skills/yt-plan/SKILL.md`<br>`templates/voice.md` | `a2feb2104981a375ffd4f87ee04f4f5344ac43c6` | 2026-12-27 | `scripts/title-check.mjs`; `references/*.md` |

## Modifications

- The title check is new code. It fails on three thumbnail words exceeded (upstream
  accepted four), accepts a name without a digit, reads UTF-8 explicitly and gives no
  score. The 40 and 60 character cuts are upstream's figures, not verified.
- The voice file is per project, not in the home folder.
- Declined: `hookscore.py` (its author says it barely separates hits from misses) and
  `hooks.json` (examples with unsourced figures, patterns that miss their own examples).

## License

```
MIT License

Copyright (c) 2026 Jake Schincariol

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
