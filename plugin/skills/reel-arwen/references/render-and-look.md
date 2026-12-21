# Render-and-look loop (video)

Mandatory before you call reel-arwen work done. Two phases: **preview** (always)
and **encode** (explicit ask only).

## Preview loop (default)

| Step | Action | Evidence |
|---|---|---|
| 1 | Save composition source | Git diff or named files |
| 2 | Open Remotion Studio via live-friday | User can scrub timeline |
| 3 | Pause on **3** timestamps (start, middle, end) | List ≥3 concrete defects |
| 4 | Fix the top defect | Source edit |
| 5 | Reload Studio / hot reload | Repeat until pass or tradeoff |

**Pass:** zero P0 defects (clipped text, wrong aspect, unreadable type at 50%
zoom, frozen frame where motion was required).

**Tradeoff:** one line: what remains wrong and why the user accepts it.

## Encode loop (explicit ask only)

Run this table **only** after the user asks to render / export / ship mp4.

| Gate | Action |
|---|---|
| G0 | User message contains render intent (see SKILL.md explicit-ask table) |
| G1 | Preview loop passed or tradeoff documented |
| G2 | Output path and composition id confirmed in one line |
| G3 | Run `npx remotion render …` (or project script) |
| G4 | Open the mp4 in a real player; list ≥2 defects or sign off |

If G0 fails, stop at preview and describe the render command — do not run it.

## Team-size caution

Before G3 in a commercial repo, recall [UPSTREAM.md](../UPSTREAM.md#remotion-licence-caution)
when org size may exceed three people.

## What not to do

- Encode to prove a point during iterative design.
- Skip Studio because "the code is obvious."
- Block the user on a long render without warning about duration and disk use.