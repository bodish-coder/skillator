# insta-write-loki upstream

Its sister skill `tube-write-loki` is the model for the shape and the shared rules. That
skill took ideas from one MIT repo and rewrote them. No upstream file is vendored.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | insta-write-loki files / sections |
|---|---|---|---|---|---|
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-script/SKILL.md`<br>`skills/yt-comment/SKILL.md`<br>`skills/yt-plan/SKILL.md` | `a2feb2104981a375ffd4f87ee04f4f5344ac43c6` | 2026-12-27 | `references/reel.md`; `references/reply.md`; `references/plan.md` |

## Modifications

- The upstream repo covers YouTube only. The caption, carousel and Story text and the
  caption check are new.
- The limits come from
  [Meta's API page](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media),
  checked 2026-12-27. Read it again before you change a limit.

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
