## Pick the output

Every output carries the header, counts, the open decisions, the stage graph,
every stage and the design sections with their tables and visual block diagrams -
rendered from the run file by the script. Closed decisions (answered, ruled,
re-planned, moot) are on the page only. `--out <path>` overrides any default path.
**Always give the full resolved absolute file path** (e.g., `C:/.../RUN-12.html`
or `/abs/path/.skillator/holo/RUN-12.html`) in the chat reply - never a relative
path.

| Said | Output | Command | Show |
|---|---|---|---|
| "decision", "wizard", "decide" | Decision Wizard (HTML) | `holo.mjs RUN-12 decision` -> `RUN-12.wizard.html` | give the full absolute path |
| "anatomy", "machine", "bench" | Bench Machine Anatomy (HTML) | `holo.mjs RUN-12 anatomy --html` -> `RUN-12.html` + `RUN-12.wizard.html` | give the full absolute paths |
| "markdown", "md", "mermaid" | Markdown with Mermaid | `holo.mjs RUN-12 md` -> `RUN-12.md` | give the full absolute path |
| "understand", "architecture", "explore" | Understand Architecture Explorer (HTML) | `holo.mjs RUN-12 understand` -> `RUN-12.understand.html` | give the full absolute path |
| "artifact", "publish" | Artifact (published page) | `holo.mjs RUN-12` -> `RUN-12.artifact.html` | publish it (Show it, below) + full path |
| "html", "page", "file" | HTML file | `holo.mjs RUN-12 --html` -> `RUN-12.html` | give the full absolute path |
| "svg" | SVG | `holo.mjs RUN-12 --svg` -> `RUN-12.svg` | give the full absolute path |
| "timeline" | Timeline (HTML) | `holo.mjs RUN-12 --format=timeline` -> `RUN-12.timeline.html` | give the full absolute path |
| "executive", "summary" | Executive summary (HTML) | `holo.mjs RUN-12 --format=executive` -> `RUN-12.executive.html` | give the full absolute path |
| "runbook", "checklist" | Runbook checklist (HTML) | `holo.mjs RUN-12 --format=runbook` -> `RUN-12.runbook.html` | give the full absolute path |
| "mindmap", "tree" | Mindmap tree (HTML) | `holo.mjs RUN-12 --format=mindmap` -> `RUN-12.mindmap.html` | give the full absolute path |

The four formats (`--format=timeline|executive|runbook|mindmap`, also `--format <type>`) are standalone HTML only: one file, inline CSS/JS, no CDN, drawn offline. They are refused with `--md`/`--svg`/`--ascii`, the wizard, `--understand`, `--batch`, `--ticket`, `--anatomy` and on design-only runs, and there is no positional format word. `--theme=dark|light|contrast|print` (also `--theme <type>`) applies to the default page and to all four formats, and needs a standalone page (`--html` or a format); an explicit theme is locked on the page as `data-theme`. The timeline shows recorded times only: dispatched-to-heartbeat observed windows, points otherwise, and the critical path is the longest `after:` chain by stage count, labelled as such - no duration is invented. The runbook never invents a verify command: a step shows its recorded landed evidence or the line `Verify command: not recorded in the run file.`, and its checkmarks live in the page only. The mindmap reads the run file only: a ticket's parent is its id-suffix base only when that base is in the run, and dependencies stay separate from the tree.

- **Named in the request** -> that one.
- **Not named** -> ask once (`AskUserQuestion`, else a numbered list), offering the interactive modes (`decision`, `anatomy`, `md`, `understand`, or `HTML file` / `SVG` / `Artifact`). **Never offer `batch` (`--batch`) as an interactive user choice.**
- **The end batch and the away flow never ask**: `--batch` is strictly an automatic mode invoked by `relay-morpheus` marathon end batches and away flows; it draws its fixed set (Artifact page, standalone page, wizard, ASCII), printing the full resolved absolute path for every generated file.
- `--anatomy` is a page feature: with `--md` or `--svg` the script refuses.
