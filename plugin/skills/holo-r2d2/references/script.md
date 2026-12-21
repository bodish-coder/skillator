## Script

`scripts/holo.mjs` - node, no npm dependencies, inline SVG only (the page
draws offline, light and dark, at phone width: the stage graph scrolls inside
its own box, the cards and lists reflow). `--selftest` renders fixture runs
covering every stage state and every decision state and asserts each stage
row of the table - read by a regex of its own, not by the parser - appears in
the graph, the list and the ASCII with its state; it also validates every
`--format` in every `--theme` as a standalone offline page (hostile, cyclic,
empty and 60-stage runs included) and pins the default output byte-identical
by SHA-256 when `--format`/`--theme` are absent. `--fixture <DIR>` builds the
RED/GREEN repo (`practice/baselines/scenario-holo-f41.txt`). Run the selftest
after touching the script.
