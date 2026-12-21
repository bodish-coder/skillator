---
name: holo-r2d2
description: >-
  Use when the user says "Help me, Obi-Wan", "help me obiwan" or "help me obi
  wan kenobi" - alone, with a run (RUN-12) or ticket (F39); "draw it";
  or to show a run, its decisions, a
  plan or design diagram: Artifact, HTML file, Markdown with
  Mermaid or an SVG; free-form architecture (boxes and arrows) with
  render-and-look — or when several owner decisions
  need answering - the decision wizard; "check wizard answers" or "r2d2
  answers" finds the wizard's saved answers. NOT for answering or ruling decisions (`relay-morpheus`), NOT the
  ticket board (`tickets-zordon`).
---

# holo-r2d2 - the run, projected

"Help me, Obi-Wan" is a command, not a plea. It means: **show me the run as a
picture** - every decision still waiting on me with its options drawn side by
side, and every stage of the run in its lanes with its state. The run file is
the message; this skill is the projector.

```
THE PAGE IS GENERATED FROM THE RUN FILE BY THE SCRIPT - NEVER DRAWN BY HAND.
IT DECIDES NOTHING AND ASKS NOTHING.
```

Without this skill, two isolated runs given "Help me, Obi-Wan" on a run with
two parked decisions (`practice/baselines/scenario-holo-f41.txt`) read the run
file and answered with a prose list of the two questions, then asked for
picks - no picture of the options, no stage graph, and an offer to record the
answers and build. That is the failure: the user asked to *see* the run, and
got the end batch in chat instead.

**Violating the letter of this is violating the spirit of it.** A Mermaid
block typed into chat, an SVG composed from memory of the run, a table you
wrote yourself - each is a hand-drawn page, and a hand-drawn page drops or
invents stages. Run the script.
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| When it fires | [references/when-it-fires.md](references/when-it-fires.md) |
| Draw it | [references/draw-it.md](references/draw-it.md) |
| Pick the output | [references/pick-the-output.md](references/pick-the-output.md) |
| Show it | [references/show-it.md](references/show-it.md) |
| Answers from the page | [references/answers-from-the-page.md](references/answers-from-the-page.md) |
| The decision wizard - several decisions, answered where they are read | [references/the-decision-wizard-several-decisions-answered-where-they-are-read.md](references/the-decision-wizard-several-decisions-answered-where-they-are-read.md) |
| What it never does | [references/what-it-never-does.md](references/what-it-never-does.md) |
| Script | [references/script.md](references/script.md) |
| Individual ticket evidence (F116) | [references/individual-ticket-evidence-f116.md](references/individual-ticket-evidence-f116.md) |
| Architecture / free-form diagrams (F302) | [references/architecture-diagram-mode.md](references/architecture-diagram-mode.md) |
| Render-and-look (architecture) | [references/render-and-look-architecture.md](references/render-and-look-architecture.md) |
| Diagram pattern library | [references/pattern-library.md](references/pattern-library.md) |
| Isomorphism test (diagram vs prose) | [references/isomorphism-test.md](references/isomorphism-test.md) |
