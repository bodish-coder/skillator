# Composition checklist

Lean pass before you call a Remotion edit ready for preview (and before any
encode the user explicitly requested).

## Brief lock (one screen)

| Field | Rule |
|---|---|
| Duration | Target seconds; default cap **60s** unless brief says otherwise |
| Aspect | `16:9`, `9:16`, or `1:1` — pick one and set `width`/`height` on the Composition |
| FPS | Match template (often 30); do not change mid-project without saying why |
| Audio | None, bed track, or VO — state which; no mystery layers |

## Structure

| Step | Check |
|---|---|
| 1 | One `Composition` id per deliverable variant; id is stable for `remotion render` |
| 2 | `Sequence` boundaries align to beats (intro / body / CTA), not arbitrary 5s blocks |
| 3 | Text readable at **50%** player scale (social safe-zone) |
| 4 | Brand tokens from `DESIGN.md` when the repo has one |
| 5 | No secrets or production URLs in committed props |

## Props and data

- Prefer typed props / `defaultProps` over hard-coded copy in deep children.
- For dynamic data, document the single fetch or file the composition expects.
- Keep asset paths relative to the Remotion project root.

## What not to do

- Add `@remotion/*` to the skillator monorepo.
- Run `remotion render` because preview "looks fine" — wait for explicit ask.
- Ship a screen recording of Studio instead of a composition when the ask was code.