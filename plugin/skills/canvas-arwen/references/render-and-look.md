# Render-and-look loop

Mandatory before you call a canvas task done.

## Checklist

| Step | Action | Evidence |
|---|---|---|
| 1 | Render to a file (PNG, SVG, or PDF) | Path on disk |
| 2 | Open the file in a real viewer | You inspected pixels, not memory |
| 3 | List ≥3 concrete defects | Wording, contrast, crop, clutter, seed |
| 4 | Fix the top defect | Source edit |
| 5 | Re-render and re-open | Repeat until pass or tradeoff |

**Pass:** zero P0 defects (illegible text, wrong dimensions, broken seed, missing
font license file for embedded OFL).

**Tradeoff:** one line in the handover: what remains wrong and why the user accepts
it.

## OG-specific pass

After step 2, scale view to **400px width** (browser zoom or resize pane). Re-run
step 3 for headline legibility only.

## Generative-specific pass

Reload with the same seed; export twice; hashes or visual compare must match.

## What not to do

- Ship a Mermaid or prose description instead of the asset.
- Assert "looks good" without a file path.
- Skip the loop because the HTML source "should" work.