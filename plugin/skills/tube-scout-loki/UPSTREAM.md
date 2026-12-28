# tube-scout-loki upstream

The idea of ranking a video against its own channel comes from
Jakeschincariol/youtube-agent-skill. The list of jobs (transcript, search,
channel, playlist) comes from ZeroPointRepo/youtube-skills. Both are MIT. The
code and text here are new; no upstream file is vendored.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | tube-scout-loki files / sections |
|---|---|---|---|---|---|
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-viral/swipe.py`<br>`skills/yt-viral/SKILL.md` | `a2feb2104981a375ffd4f87ee04f4f5344ac43c6` | 2026-12-27 | `scripts/tube.mjs` trends |
| youtube-skills | `ZeroPointRepo/youtube-skills` | `skills/youtube-full/SKILL.md` | `4f7994b94e7d5e250c3b51102d609992e04d5d0d` | 2026-12-27 | the scope of `read` and `search` |

## Modifications

- Trends adjust views for age, read the fields that `yt-dlp` really prints, and
  report a missing view count as missing. `swipe.py` does none of these.
- The formula names that `swipe.py` gives to titles are left out: they do not
  predict results.
- TranscriptAPI.com, its key and its account setup are left out. The installed
  `yt-dlp` reads the same public pages.

## License

Both notices apply to the method sources above.

### youtube-agent-skill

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

### youtube-skills

```
MIT License

Copyright (c) 2026 TranscriptAPI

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
