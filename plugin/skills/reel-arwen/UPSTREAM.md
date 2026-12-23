# reel-arwen upstream

reel-arwen re-expresses workflow ideas from `remotion-dev/skills` (router-style
SKILL, render discipline). No upstream SKILL.md is vendored wholesale. Remotion
packages are **not** dependencies of the skillator monorepo.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | reel-arwen files / sections |
|---|---|---|---|---|---|
| remotion skills | `remotion-dev/skills` | `skills/*` (router) | landscape ref; pin with upstream-check | 2026-12-22 | `SKILL.md` gate + preview path; `references/composition.md`, `render-and-look.md` |

## Modifications

- Skillator name `reel-arwen` (landscape alias `reel-walle`).
- **Explicit-ask gate** for any `remotion render` / encode — stricter than a
  casual "make a video" brief.
- **Preview mandatory path** through `live-friday`, not batch render-first.
- **No Remotion install** in `skillator2/` root — consumer projects only.
- `gate-selftest.mjs` is skillator-only (doc + path validation).

## Remotion licence caution

Remotion (the framework) is open source with a **special licence model**:

- Individuals and many small teams can use the open-source packages under the
  terms published at [https://www.remotion.dev/docs/license](https://www.remotion.dev/docs/license).
- **Company licence:** organisations with more than **three (3)** people who use
  Remotion for commercial video production typically need a **Remotion Company
  Licence** (paid). Headcount and use case rules change — read the current docs
  before billing a client or running CI renders.

**Skillator obligation:** this skill documents the caution; it does **not**
supply or substitute a Remotion licence. For teams over three, the repo owner or
legal contact must confirm compliance **before** you run production encodes or
wire Remotion into paid delivery pipelines.

When the user's org size is unknown, ask once before the first `remotion render`.

## License

### remotion-dev/skills (workflow reference)

Procedure and references are rewritten in skillator voice. Attribute the
remotion-dev skills project when redistributing substantial portions derived
from their public router pattern. Pin exact commit in the Upstreams table when
running `upstream-check`.

### Remotion framework (consumer projects)

When the user vendors Remotion in **their** app, they inherit Remotion's
licence terms directly from npm / remotion.dev — not from this skill folder.