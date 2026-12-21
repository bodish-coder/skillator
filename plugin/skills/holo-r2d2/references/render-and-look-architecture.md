# Render-and-look loop (architecture diagrams)

Mandatory before you call architecture / free-form diagram work done.

## Checklist

| Step | Action | Evidence |
|---|---|---|
| 1 | Render to a file (HTML with inline SVG, or standalone `--svg`) | Full absolute path on disk |
| 2 | Open the file in a real browser or image viewer | You inspected layout, not memory |
| 3 | List ≥3 concrete defects | Overlap, unreadable type, missing boundary, wrong arrow direction, orphan box |
| 4 | Fix the top defect | Edit source markdown or design file; re-run `holo.mjs` |
| 5 | Re-open the same path | Repeat until pass or tradeoff |

**Pass:** zero P0 defects (unlabeled arrows, illegible text at 100% zoom, missing
boxes named in the source prose, stage graph mismatch when a run is included).

**Tradeoff:** one line in the handover: what remains wrong and why the user accepts
it.

## After the visual pass

Run the [isomorphism test](isomorphism-test.md) on the **same** source markdown
and rendered artifact path. Do not sign off if isomorphism fails unless the user
explicitly accepts the gap list.

## What not to do

- Ship a prose-only architecture summary with no file path.
- Assert "looks good" without opening the render.
- Skip the loop because block diagrams "should" reflow correctly.