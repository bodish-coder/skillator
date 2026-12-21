# tune-reactor upstream

tune-reactor re-expresses the autoresearch metric loop (MIT) into skillator's
skill voice. No upstream SKILL.md or plugin is vendored. This manifest records
method sources for attribution and optional `upstream-check` drift watch.

Keep the table under `## Upstreams` in its current shape if you extend it.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | tune-reactor files / sections |
|---|---|---|---|---|---|
| autoresearch-loop | `uditgoenka/autoresearch` | `guide/autoresearch.md`<br>`.claude/skills/autoresearch/references/fork-and-flush.md` | `3b18f5e030bb55a46ba4bab3b397e2bf49465cb0` | 2026-12-22 | `SKILL.md` Verify + Guard loop; `references/loop.md` phases, TSV, fork-and-flush schedule; `scripts/regression-verdict.mjs` keep/rework/discard rules |

Notes on the row:

- **Reframed, not copied.** Upstream ships platform plugins and `/autoresearch`
  commands; skillator documents an agent procedure plus a local verdict script.
- **Excluded:** upstream orchestrator shells, evals UI, Claude-specific `Agent`
  tool wiring, and installing the autoresearch plugin wholesale.
- **Landscape name:** plan table uses `tune-tars`; board and skill use `tune-reactor`.

## Modifications

- Verdict script implements keep / discard / rework on numeric JSON fixtures only.
- Fork-and-flush schedule is summarized; Advisor and orchestrator `plateau` hooks
  are described, not ported.
- Peer skill `upgrade-reactor` covers dependency majors from antfu-upgrade-deps.

## License

### uditgoenka/autoresearch (MIT)

Re-expressed procedures derived from `uditgoenka/autoresearch` (MIT). Retain this
notice when redistributing substantial portions of `SKILL.md` or `references/loop.md`.

```
MIT License

Copyright (c) uditgoenka/autoresearch contributors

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