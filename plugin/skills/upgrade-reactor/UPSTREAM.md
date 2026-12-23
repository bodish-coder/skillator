# upgrade-reactor upstream

upgrade-reactor re-expresses dependency-upgrade workflow from Anthony Fu's
`antfu-upgrade-deps` skill (MIT). No upstream SKILL.md is vendored wholesale;
this manifest records the source for attribution and optional drift watch.

Move a reference to `## Upstreams` when its absorbed commit is known.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | upgrade-reactor files / sections |
|---|---|---|---|---|---|
| antfu-upgrade-deps | `antfu/skills` | `antfu-upgrade-deps/SKILL.md` | `0ecc25a` (landscape ref; pin with upstream-check) | 2026-12-22 | `SKILL.md` pipeline; `references/procedure.md`; commit-per-major; changelog research; peer widen |

Notes on the row:

- **Reframed, not copied.** Upstream assumes taze, `antfu-create-pr`, and Anthony's
  check scripts. skillator names the skill `upgrade-reactor`, documents the same
  invariants (changelog per major, one commit per major, peer-range widening),
  adds `upgrade-plan.mjs` for fixture dry-runs, and points fixes at
  audit-sherlock findings.
- **Excluded:** Installing `@antfu/skills` or vendoring taze config from the pack;
  third-party skills stay upstream.
- **0.x rule** and **user-facing major ask** match upstream intent.

## Modifications

Procedure text is rewritten in skillator voice. `upgrade-plan.mjs` is skillator-only
(plan JSON + changelog stubs, no taze invocation).

## License

### antfu/skills — antfu-upgrade-deps (MIT)

Re-expressed workflow derived from `antfu/skills` (`antfu-upgrade-deps`, MIT).
Retain this notice when redistributing substantial portions of `SKILL.md` or
`references/procedure.md`.

```
MIT License

Copyright (c) Anthony Fu and antfu/skills contributors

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