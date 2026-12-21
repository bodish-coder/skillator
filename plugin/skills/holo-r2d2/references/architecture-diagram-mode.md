# Architecture / free-form diagram mode

Use when the user wants a **boxes-and-arrows** picture of a system, plan, or
design — not only a run projection. The diagram must **argue** (show boundaries,
flows, and failure paths), not decorate.

This mode **folds in** the landscape `blueprint-stark` idea and excalidraw-style
section builds. It does **not** install third-party skills; procedure lives here
and in sibling references.

## When to use

| Ask | Mode | Script entry |
|---|---|---|
| Show this run / ticket | Run projection (default) | `holo.mjs RUN-n` |
| Design doc sections as blocks | Design overlay | `holo.mjs --design path.md` |
| Causal graph from a run file | Understand explorer | `holo.mjs RUN-n understand` |
| Free-form architecture (this mode) | Architecture diagram | Build per tables below; render with `--design`, `--html`, or `--svg` |

Run projection rules still apply: **generate from source files**, never draw the
page by hand in chat.

## Build order (section-by-section)

Work one **section** at a time. Each section is a titled box group on the canvas.

| Phase | Action | Output |
|---|---|---|
| S0 | Name the claim in one sentence | Title line |
| S1 | List actors / stores / boundaries (nouns) | Node list |
| S2 | List flows and triggers (verbs on arrows) | Edge list with labels |
| S3 | Pick a [pattern](pattern-library.md) or admit a custom layout | Pattern id |
| S4 | Render to HTML or SVG on disk | Absolute path |
| S5 | Run [render-and-look](render-and-look-architecture.md) | Defect list or tradeoff |
| S6 | Run [isomorphism test](isomorphism-test.md) on the same paths | pass / fail + gaps |

Repeat S4–S6 until pass or a documented tradeoff.

## Boxes and arrows rules

- **Boxes** = named responsibilities; one primary label; optional subtitle for
  technology only when it changes the diagram.
- **Arrows** = data or control flow; every arrow has a short label (present
  tense).
- **Boundaries** = draw a frame for trust zones (client, server, third party).
- **No orphan boxes** — every box touches at least one arrow unless it is
  explicitly "out of scope".
- Prefer **left-to-right** or **top-down**; avoid spaghetti crossing when a
  pattern can untangle it.

## Source formats

| Source | How holo uses it |
|---|---|
| `docs/plans/*.md`, `docs/designs/*.md` | `--design` extracts headings, tables, and `A -> B` flow lines into block SVG |
| Run file + design | `RUN-n --design path` combines stage graph with design blocks |
| Plain architecture brief in chat | Agent writes a short `.md` sketch under `docs/plans/` or `.skillator/holo/`, then runs the script on that file |

## What not to do

- Type Mermaid or SVG into chat instead of running `holo.mjs`.
- Skip render-and-look because the markdown "looks fine".
- Copy excalidraw or blueprint skills wholesale — port patterns only (see
  [UPSTREAM.md](../UPSTREAM.md)).