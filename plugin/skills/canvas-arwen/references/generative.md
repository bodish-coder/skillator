# Generative mode (p5)

## Setup

1. Vendor p5 into `vendor/p5/p5.min.js` per [vendor/p5/README.md](../vendor/p5/README.md).
2. Open [templates/viewer.html](../templates/viewer.html) locally (file:// or static
   server). Script tag must point at `../vendor/p5/p5.min.js`, not a CDN.
3. Implement sketch in the marked VARIABLE region; keep chrome (title, seed
   display, export hint) in FIXED.

## FIXED vs VARIABLE

| Region | Holds | Changes per iteration |
|---|---|---|
| FIXED | Page title, seed readout, margin frame, export button label | Rarely |
| VARIABLE | `setup`/`draw`, palette functions, noise params, geometry | Every art pass |

Document VARIABLE knobs in a short comment block at top of the sketch so refine
loops know what to tune.

## Seeded randomness

- Use `randomSeed()` / `noiseSeed()` from a single integer seed.
- Surface seed in the UI and in exported filename (`art-seed-42.png`).
- Same seed must reproduce the same still after reload.

## Export

- MVP: user saves frame from browser or adds a `saveCanvas()` hook on keypress.
- Before done: one exported PNG on disk, opened in [render-and-look](render-and-look.md).