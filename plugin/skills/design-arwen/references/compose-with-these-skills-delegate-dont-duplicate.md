## Compose with these skills (delegate, don't duplicate)

- **Handing a design to an implementer** → [references/handoff.md](references/handoff.md):
  components/variants/props, tokens, states, responsive rules, content limits, motion,
  assets, a11y expectations, open questions. Screenshot estimates are labeled; unknown
  measurements stay unspecified. `build-jarvis` consumes it.
- **Visual artboards before code** → [references/canvas.md](references/canvas.md) (the
  optional `/design` canvas gate, also used for requested marketing hero concepts).
  It is also skillator's visual companion for *any* design conversation: `PRACTICE.md` §1
  routes here whenever a question is clearer shown than described, even from outside this skill.
- **Charts / graphs / KPI tiles / series colors → `dataviz`.** It owns the validated
  light+dark chart palette and mark/axis/legend rules. Don't restate them here.
- **Poster / cover / print / static art object (90% visual) → `canvas-design`.**
- **Terminal surfaces (CLI / TUI / tmux) → [references/terminal.md](references/terminal.md)
  to design, `skillator:tui-tron` to prove.** Arwen owns what the screen should look like;
  tui-tron owns the width matrix, the ASCII-fallback scan and driving a TUI with no pty.
- **"Audit / profile my page's performance" → `web-perf`** (Chrome-DevTools workflow). Arwen
  carries the design-time perf rules; web-perf runs the measured audit.
- **Quick named theme for a static deck/report → `theme-factory`.** (Not for app design
  systems — arwen's token guidance is stronger.)
- **Motion craft → [references/ux-animation.md](references/ux-animation.md)** first.
  For deeper mechanics, use `emil-design-eng` or `apple-design` when available;
  `animate` and `find-animation-opportunities` remain optional specialist helpers.
- **Deep React/RN implementation → the Vercel skills:** `vercel-react-view-transitions`,
  `vercel-react-native-skills`, `vercel-composition-patterns`.

---
