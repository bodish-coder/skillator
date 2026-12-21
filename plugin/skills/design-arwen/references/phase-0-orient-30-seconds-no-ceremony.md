## Phase 0 — Orient (30 seconds, no ceremony)

1. **Platform(s).** Web / iOS / Android / React Native / cross-platform. Decides
   which conventions in craft.md are law. Ask once if unclear.
2. **Register — this changes the rules below, so decide it first:**
   - **Brand** (marketing, landing, campaign, portfolio → design *is* the product):
     identity leads, be bolder, distinctive fonts mandatory, orchestrated motion allowed.
   - **Product** (app UI, dashboard, tool → design *serves* the product): usability
     leads. Its slop test isn't "looks AI-made" (familiarity is a *feature* here) —
     it's "would a user fluent in Linear/Figma/Notion/Stripe *trust* this, or pause
     at every subtly-off component?" **Register deltas for product:** familiar system
     sans (Inter, SF Pro, `system-ui`) is *permitted and often right* — this is the
     one explicit exception to the distinctive-font rule; use a **fixed rem type
     scale** (ratio 1.125–1.2), not fluid `clamp()`; motion is **150–250ms, state-only,
     no page-load show**; accent color reserved for primary action / current selection
     / state — never decoration; "modal as first thought" is a ban (exhaust inline &
     progressive disclosure first).
3. **What already exists.** Read current tokens/theme/one screen. Reuse a working
   system; branch out only where UX wins. **Identity-preservation beats novelty** —
   every reflex-reject/ban list — this file's and the shared floor's — applies to *new*
   choices only; an existing committed brand wins.
4. **Set the three dials** — the tunable part of every rule downstream, and the user can
   override any of them by asking ("make it calmer", "denser"):

   | Dial | 1–3 | 4–7 | 8–10 |
   |---|---|---|---|
   | **VARIANCE** (distance from convention) | conventional, trust-first | one clear point of view | experimental, award-bait |
   | **MOTION** (how much movement) | state-change only | purposeful reveals + micro-interactions | orchestrated, scroll-driven, ambient |
   | **DENSITY** (information per screen) | airy, one idea per view | balanced | dense, dashboard-grade |

   Presets: B2B SaaS product `3/3/7` · consumer landing `6/6/4` · agency or portfolio
   `8/7/3` · dashboard or tool `3/2/9` · public-sector or regulated `2/1/6` · campaign or
   event `9/8/4`. **Read the brief's vibe words and audience to place the dials, then
   state them.** Quiet constraints (accessibility-first audience, regulated industry,
   kids, trust-first commerce) **override aesthetic preference** — clamp VARIANCE and
   MOTION down regardless of what the vibe words say.

5. **Write one physical-scene sentence:** *who* uses this, *where*, under *what light*,
   in *what mood* ("a line cook glancing at a splattered tablet mid-rush"). If it
   doesn't force your theme/density/contrast, add detail until it does. Prevents 80% of
   generic output.

6. **Emit the Design Read — one line, before generating anything:**
   `Read: <page kind> · <register> · <audience> · job <primary job> · dials <V/M/D> · direction <lane> · scene <…>`
   It is a contract the user can correct in one word. **If the brief is genuinely
   ambiguous on an axis that changes the whole design, ask ONE question — never guess
   silently, and never ask three.**

   **No user to ask?** You are a subagent, or a batch run, or nobody is at the keyboard —
   `build.md` §4 dispatches this work to subagents, so this is a normal case, not an edge
   one. Then: **decide and build.** Take the register default, build straight through, and
   list every choice made on the user's behalf — the Design Read fields you picked rather
   than read — in your final report, so whoever reads it can overturn any of them cheaply:
   the `Chose for you:` line of `verify.md`'s Reporting block, in the final message itself
   (a Read printed mid-run does not count). That satisfies "never guess silently"
   regardless of where in the report the list lands. `assumed:` on
   a picked field is encouraged, not required. Blocking a subagent on a question nobody
   will answer is the one wrong move. Same rule for every "ask once" here and in its
   references: no user → default, build, report the choices.

---
