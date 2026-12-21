## Draw it

`<SKILL>` is this skill's directory (`skills/holo-r2d2` in the skillator repo,
`~/.claude/skills/holo-r2d2` or the plugin cache when installed). From the
repo root:

```sh
node <SKILL>/scripts/holo.mjs                  # the live run -> .skillator/holo/RUN-n.artifact.html
node <SKILL>/scripts/holo.mjs RUN-12           # a named run (RUN-12, run-12 or 12, or a path)
node <SKILL>/scripts/holo.mjs RUN-12 decision  # first-class mode: decision wizard (--wizard / --decision) -> .skillator/holo/RUN-12.wizard.html
node <SKILL>/scripts/holo.mjs RUN-12 anatomy [--html]    # first-class mode: bench machine (--anatomy) -> .skillator/holo/RUN-12.html + .wizard.html
node <SKILL>/scripts/holo.mjs RUN-12 md        # first-class mode: Markdown + Mermaid (--md) -> .skillator/holo/RUN-12.md
node <SKILL>/scripts/holo.mjs RUN-12 understand          # first-class mode: interactive architecture & causal graph explorer (--understand) -> .skillator/holo/RUN-12.understand.html
node <SKILL>/scripts/holo.mjs RUN-12 --design docs/plans/PLAN-x.md   # + the design's sections
node <SKILL>/scripts/holo.mjs --design docs/plans/PLAN-x.md          # design only
node <SKILL>/scripts/holo.mjs --design docs/research/D2-design.md --html --out docs/research/D2-design.html
node <SKILL>/scripts/holo.mjs RUN-12 --html    # standalone page -> .skillator/holo/RUN-12.html
node <SKILL>/scripts/holo.mjs RUN-12 --html --format=timeline|executive|runbook|mindmap [--theme=dark|light|contrast|print]   # format page -> .skillator/holo/RUN-12.<format>.html
node <SKILL>/scripts/holo.mjs RUN-12 --html --theme=dark|light|contrast|print   # themed default page -> .skillator/holo/RUN-12.html
node <SKILL>/scripts/holo.mjs RUN-12 --svg     # standalone SVG -> .skillator/holo/RUN-12.svg
node <SKILL>/scripts/holo.mjs RUN-12 --ascii   # the same, for a terminal
node <SKILL>/scripts/holo.mjs RUN-12 --batch   # AUTOMATIC ONLY (end batch): page + standalone + wizard, ASCII and paths printed
node <SKILL>/scripts/holo.mjs --selftest
node --test <SKILL>/scripts/anatomy.test.mjs
node <SKILL>/scripts/answers.mjs [--root DIR]  # "check wizard answers": find + check the wizard's answers files
node --test <SKILL>/scripts/tests/answers.test.mjs
```

- **First-class modes (`decision | anatomy | md | understand`).** Each can be passed as a positional subcommand (`holo.mjs RUN-12 decision`, `holo.mjs RUN-12 anatomy`, `holo.mjs RUN-12 md`, `holo.mjs RUN-12 understand`) or as a flag (`--decision`/`--wizard`, `--anatomy`, `--md`, `--understand`).
- **The understand explorer (`understand` / `--understand`).** Inspired by [Understand-Anything](https://github.com/Egonex-AI/Understand-Anything), generates `.skillator/holo/RUN-n.understand.html`: a self-contained offline 4-lane Causal Conduit schematic mapping Pipeline Stages, Decision Gates, Files/Modules, and Target Tickets with interactive node inspection (`Why it matters`, Inbound Causes, Outbound Blast Radius), real-time search/filtering (`/`), and a 5-step Guided Tour walkthrough.
- **The anatomy view (`anatomy` / `--anatomy`).** The same page opens with the run drawn
  as a bench machine (isometric, after wheresryan22/anatomy, MIT): one
  station per stage on a rail in stage order, its lamp the state (pending
  grey, in flight amber and pulsing, landed green with the sha on its face,
  failed red, parked purple); a re-planned stage rides a bypass track behind
  the line to its replacement; `after:` lines are belts; each open or asked
  decision is a lever beside the station it holds, and the lever opens
  `RUN-n.wizard.html`, written beside the page. The card reads `stage n of m`,
  the newest heartbeat's age and the resume sentence, all from the run file.
  Reduced motion stills the pulse; `--ascii` is unchanged.

- **No run named.** The script takes the one live run (a `~` row or an open
  decision). Several live runs → it exits 2 and lists them: draw each of them
  (one command per run), never pick one silently, never ask which.
- **A ticket.** `grep -lw F39 .skillator/run-*.md` finds its run; the plan or
  design is the file under `docs/plans/` or `docs/designs/` that names it
  (`grep -lw F39 docs/plans/*.md docs/designs/*.md`). Pass that as `--design`.
  No run holds it → design only. Neither exists → say so in one line.
- **Every stage row is drawn with its state** (landed, in flight, parked,
  failed, re-planned, pending), in columns by `after:` depth: stages in one
  column may run side by side, each in its own lane; arrows are `after:`
  lines, the dashed arrow is the final stage's "after everything" convention,
  the dotted one a re-planned stage pointing at its replacement. A stage the
  run file lists no files for says so; the page never guesses them.
- **A card per open or asked decision**: question, header chip, ticket, what it
  blocks and which stages it holds, files, default; optional visual SVG block
  diagram (`diagram: Step A -> Step B -> Step C`); each option a visual flow
  with explicit action explanation (`What this action does`), structured **Pros**
  (`does` / `pros`, green-tinted card) and **Cons** (`hurts` / `tradeoff` / `cons`,
  red/amber-tinted card), and what it unblocks - with the recommended one
  marked. Answered, ruled, re-planned and moot decisions sit in one collapsed
  list below.
- **Visual SVG block diagrams (EdrawMax block-diagram style)**: Design sections
  (`--design`) with subsections (`###`), bullet steps, or flow arrows (`A -> B -> C`)
  and decision/option `diagram` fields render inline SVG block diagrams
  (`class="block-diagram"`) with concise headings, minimal text, colour-coded
  functional blocks (action flows, UI/workflow mockups, architecture blocks),
  and directional arrows instead of prose walls.

`.skillator/holo/` is generated output: the script writes a `.gitignore`
(`*`) into it on first use, so it never lands in a commit.
