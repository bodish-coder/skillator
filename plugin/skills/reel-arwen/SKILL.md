---
name: reel-arwen
description: >-
  Short motion pieces (product clips, explainers, social reels) with Remotion —
  not live UI polish. Use when the brief is timed video output or this skill is
  named. Preview in the Remotion Studio through live-friday; full encode (mp4)
  only when the user explicitly asks to render or export. NOT for app screens
  (design-arwen), NOT for still posters (canvas-arwen). Optional — skip when the
  repo has no Remotion project.
user-invocable: true
argument-hint: "[preview|composition] [brief or Remotion project path]"
license: MIT
---

# reel-arwen — short video via Remotion

Landscape plan: `remotion-dev/skills` → this skill (plan alias `reel-walle`).
**Re-express in skillator — never add Remotion to the skillator monorepo root.**
Remotion lives in the **consumer** app the user owns. See [UPSTREAM.md](UPSTREAM.md).

**Bar:** ship a composition the user (or you) scrubbed in preview, or an mp4
only after an explicit render ask. Describing-keyframes-in-chat is not delivery.

## Explicit-ask gate (non-negotiable)

| Action | Default | Allowed when |
|---|---|---|
| `npx remotion studio` (or project dev script) | **Yes** — preview | User wants to see motion while you edit |
| `npx remotion render …` / `remotion bundle` / ffmpeg export | **No** | User clearly asks to **render**, **export**, **encode**, or **ship the mp4** |
| Add `@remotion/*` to skillator `package.json` | **Never** | — |

If the user did not ask to render, stop at preview + handover. Say what to run
to export; do not run it unless they confirm in the same thread.

## When to use

| Situation | Mode | Read |
|---|---|---|
| Timed reel, changelog clip, feature demo under ~60s | `preview` | [references/composition.md](references/composition.md) |
| New or changed `Composition` / sequences | `composition` | [references/composition.md](references/composition.md) |
| Preview and encode discipline | any | [references/render-and-look.md](references/render-and-look.md) |

**Routing.** First token `preview` or `composition` when present; otherwise infer
and state the mode in one line.

**Delegate stills.** Posters, OG cards, generative canvas → `skillator:canvas-arwen`.
Product UI → `skillator:design-arwen`.

## Remotion path (consumer repo only)

| Piece | Where |
|---|---|
| Remotion app | User's project with `@remotion/cli` (or template) — not `skillator2/` root |
| Entry | `src/Root.tsx` / `src/index.ts` per their template |
| Compositions | `src/**` — one `Composition` per deliverable variant |
| Preview | Remotion Studio — arm via `skillator:live-friday` (below) |
| Encode | `npx remotion render <composition-id> out.mp4` — **explicit ask only** |

If the tree has no `remotion.config.*` and no `@remotion/*` in `package.json`,
say so once and stop. Do not scaffold Remotion inside the skillator plugin tree.

## Preview through live-friday

1. **Detect** the consumer's dev script (`package.json` → often `remotion studio`
   or `npm run dev` when wired to Studio).
2. **Start in the background** per `skillator:live-friday` before the first edit.
3. **Opening line** (example):

   ```text
   live: http://localhost:3000 — Remotion Studio; scrub the timeline as edits land
   ```

4. **Work** on compositions; user watches frames, not a finished file.
5. **End state:** Studio still running unless they asked to stop; note how to
   export when they are ready (do not export until they ask).

Full live-friday rules: `plugin/skills/live-friday/SKILL.md`.

## Render-and-look (before you call preview work done)

```
EDIT → STUDIO PREVIEW → LIST WHAT IS WRONG → FIX → REPEAT
```

Encode loop adds **explicit user ask** between preview-pass and `remotion render`.
Details: [references/render-and-look.md](references/render-and-look.md).

## Licence note (teams > 3)

Remotion's company licence may apply when more than **three** people on a team
use Remotion for commercial work. Skillator does not grant that licence. Owner
must confirm compliance before production renders in a large org. Summary:
[UPSTREAM.md](UPSTREAM.md#remotion-licence-caution).

## Selftest (gate + checklist dry-run)

```text
node plugin/skills/reel-arwen/scripts/gate-selftest.mjs --selftest
```

Windows:

```text
powershell -NoProfile -ExecutionPolicy Bypass -File plugin/skills/reel-arwen/scripts/gate-selftest.ps1 --Selftest
```

## Related

- `skillator:live-friday` — Studio before first edit
- `skillator:canvas-arwen` — still raster/SVG deliverables
- `docs/plans/skill-landscape-2026-12-17.md` — `reel-walle` port map row
- [UPSTREAM.md](UPSTREAM.md) — remotion-dev/skills attribution + licence caution