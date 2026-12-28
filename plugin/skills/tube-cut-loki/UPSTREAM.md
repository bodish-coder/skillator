# tube-cut-loki upstream

Ideas from one MIT repo, rewritten. No upstream file is vendored.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | tube-cut-loki files / sections |
|---|---|---|---|---|---|
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-edit/deadair.py`<br>`skills/yt-chapters/chapters.py`<br>`skills/yt-retention/retention.py`<br>`skills/yt-shorts/SKILL.md`<br>`skills/yt-audit/SKILL.md` | `a2feb2104981a375ffd4f87ee04f4f5344ac43c6` | 2026-12-27 | `scripts/tube-lists.mjs`; `references/*.md` |

## Modifications

- New code in Node. It reads transcripts through `research-palantir`.
- A one-word cue is a check, where upstream cut it. A first take that says other
  words than the second is also a check.
- Draft titles keep the order said when counts tie; upstream's could change between runs.
- A percent axis takes the length from the transcript; upstream printed no words
  without `--duration`. A short video on a seconds axis is not read as percent.
- Declined: the "under 25% is healthy" verdict, which has no source.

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
