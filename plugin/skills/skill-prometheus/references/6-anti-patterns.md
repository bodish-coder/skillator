## 6. Anti-patterns

- **Narrative.** "In session 2025-10-03 we found that…" — too specific, not
  reusable. Extract the technique; drop the story.
- **Multi-language dilution.** `example-js.js`, `example-py.py`, `example-go.go`
  — mediocre in each, and three files to maintain. One good example.
- **Code inside a flowchart.** Can't copy-paste, hard to read. Flowcharts carry
  decisions; code goes in a code block.
- **Generic labels.** `helper1`, `step3`, `pattern4`. Names carry meaning or
  they cost tokens for nothing.
- **`@`-links to other skills.** `@skills/foo/SKILL.md` force-loads immediately
  and burns context before you need it. Reference by name:
  `**REQUIRED:** use skillator:mergeprep-oracle`.
- **The body repeating the description.** Different jobs. The description is
  found; the body is followed.

---
