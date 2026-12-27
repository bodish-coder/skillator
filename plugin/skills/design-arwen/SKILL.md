---
name: design-arwen
description: >-
  Use for UI-only work on a UI/UX, native or web - redesign, improve or
  critique a page, screen, dashboard, form or design system; make it less
  generic, bolder, less AI-made; pick fonts/colors/layout/motion; fix
  hierarchy, spacing, contrast, a11y or UI performance; write UX copy and
  error states; one design language across native and web - or when this
  skill is named. NOT for a UI feature to build (build-jarvis runs this as
  its UI design step), backend or non-UI work.
user-invocable: true
argument-hint: "[build|redesign|improve|critique] [UI-only target]"
license: MIT
---

# design-arwen — signature design for native & web

Two failure modes kill interfaces. **Generic**: technically fine, instantly
forgettable, unmistakably AI-made. **Broken**: distinctive but unshippable —
fails contrast, ignores platform conventions, breaks on a real device. Arwen
refuses both. Every surface it touches ships **production-grade** *and* carries
**one unmistakable signature** — an ownable device someone remembers and could
not have guessed from the category alone.

It treats **web, iOS, Android, and React Native as equal citizens** — one design
identity, expressed idiomatically per platform, never lowest-common-denominator.
No setup ritual. Palette engineering → [references/color.md](references/color.md);
token contrast → `scripts/gamut-safe-contrast.mjs` (`.ps1` twin).

---
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| Phase 0 — Orient (30 seconds, no ceremony) | [references/phase-0-orient-30-seconds-no-ceremony.md](references/phase-0-orient-30-seconds-no-ceremony.md) |
| Phase 1 — Commit to a direction (no timid middles) | [references/phase-1-commit-to-a-direction-no-timid-middles.md](references/phase-1-commit-to-a-direction-no-timid-middles.md) |
| Phase 2 — Forge the signature (the heart of this skill) | [references/phase-2-forge-the-signature-the-heart-of-this-skill.md](references/phase-2-forge-the-signature-the-heart-of-this-skill.md) |
| Phase 3 — Cross-platform identity (when it ships more than once) | [references/phase-3-cross-platform-identity-when-it-ships-more-than-once.md](references/phase-3-cross-platform-identity-when-it-ships-more-than-once.md) |
| Ship gate & slop test | [references/ship-gate-slop-test.md](references/ship-gate-slop-test.md) |
| Compose with these skills (delegate, don't duplicate) | [references/compose-with-these-skills-delegate-dont-duplicate.md](references/compose-with-these-skills-delegate-dont-duplicate.md) |
| Principles that carry the whole skill | [references/principles-that-carry-the-whole-skill.md](references/principles-that-carry-the-whole-skill.md) |
## Modes — pick one, then read its reference

| Mode | When | Read |
|---|---|---|
| `build` | New UI, or a new surface in an existing app. Nothing to preserve. | [references/build.md](references/build.md) |
| `redesign` | An app that already exists and must get better. Audit-first, preservation rules, expert panel. | [references/redesign.md](references/redesign.md) |
| `improve` | Scoped pass on working UI: polish, bolder, quieter, adapt, typeset, colorize, animate, harden, optimize, clarify. | [references/improve.md](references/improve.md) |
| `critique` | Diagnosis only. Ranked findings, no code written. | [references/critique.md](references/critique.md) |

**Routing.** First word matches a mode → that mode, everything after is the target.
No mode given → infer from intent and *say which you picked in one line*:
"make it bolder / fix the spacing / the colors feel flat / add motion / fix the transition flash" → `improve` ·
"review this / what's wrong with it" → `critique` · existing app + "modernise, overhaul,
elevate" → `redesign` · otherwise `build`. Two modes could fit → ask once.
`build` is for UI-only builds: a restyle, polish, a static page with no behaviour. A new
UI feature with behaviour (state, data, actions) goes to `skillator:build-jarvis`, even
when this skill is named; it runs arwen as its design-only UI pass, and that pass follows
build-jarvis's prompt.

**Every mode reads Phase 0–2** in [references/phase-0-orient-30-seconds-no-ceremony.md](references/phase-0-orient-30-seconds-no-ceremony.md), [references/phase-1-commit-to-a-direction-no-timid-middles.md](references/phase-1-commit-to-a-direction-no-timid-middles.md), and [references/phase-2-forge-the-signature-the-heart-of-this-skill.md](references/phase-2-forge-the-signature-the-heart-of-this-skill.md). Phase 3 and the ship gate are in the reference index. `build`, `redesign`, and `improve` also read
[references/craft.md](references/craft.md) — the non-negotiable production rules
(color, type, layout, interaction, motion, native conventions, perf, UX copy).
`critique` reads craft.md as its checklist.

**Product register also reads [references/product-ui.md](references/product-ui.md)** —
forms, data tables, settings, multi-step flows, permissions, notifications, dashboards,
i18n/RTL. These are the surfaces real apps are made of and the ones generated UI most
reliably gets subtly wrong. Non-optional when the work touches any of them.

**UX animation → [references/ux-animation.md](references/ux-animation.md)** when motion
is part of the brief or a transition's motion is being designed, tuned, or debugged.
It is an opt-in recipe and evidence guide in the current mode, not a new mode.
A routine UI pass still uses the normal craft and verification references.

**Measured palette or color-role review → [references/color-critique.md](references/color-critique.md)**
when the brief calls for evidence about emphasis, palette or contrast. Routine UI work
stays on the normal craft reference and ship gate.

**OKLCH ramps, gamut, derived tokens → [references/color.md](references/color.md)** when
you define or refactor the palette, semantic colour roles, or chart edges. Run
`scripts/gamut-safe-contrast` on token pairs before render.

**Every mode that writes code ends in [references/verify.md](references/verify.md)** —
the ship gate, executed with a real browser or simulator. Not a checklist you assert.

**Handing a design to an implementer → [references/handoff.md](references/handoff.md)**
(components, tokens, states, responsive rules, open questions). `build-jarvis` reads it.

**Signature is not a mode.** Forging one (Phase 2) is doctrine on every build and
redesign. **Adapting across platforms is not a mode either** — [Phase 3](references/phase-3-cross-platform-identity-when-it-ships-more-than-once.md) applies whenever
the thing ships more than once.

---

## Design memory — read it, then leave one behind

**On entry, look for `DESIGN.md` at the repo root** (also `docs/DESIGN.md`, `.design/DESIGN.md`),
plus `PRODUCT.md` (impeccable's platform and register) and `design-system/*/MASTER.md` with
any matching `pages/<page>.md` override (ui-ux-pro-max's). Whoever wrote them — **read and obey**. It
records decisions already made: the theme, the type pairing, the token names, the
signature. Those beat every reflex-reject list arwen applies. Say in one line that you
found it and what you're inheriting.

**On exit, after a `build` or `redesign`, write or update it.** Ten lines, no ceremony,
no separate init flow — the Design Read, the dials, the direction, the signature
sentence, the font pairing, the token names, and anything you deliberately broke a rule
for and why. That last one is what stops the next session (or the next model) undoing
your decision because it looked like slop.

```markdown
# DESIGN
Read: dashboard · product · ops teams · dials 3/2/9 · direction terminal-dense · scene <…>
Signature: the run-status ribbon — same shape in the table row, the detail header, the empty state
Type: Söhne Kräftig / Söhne Buch. Color: OKLCH neutrals tinted +0.008 to hue 250, one accent.
Tokens: --bg --surface --ink --muted --accent --ring, spacing 4/8/12/16/24/40
Deliberate: mono for run IDs only (literal machine strings); numbers use tabular-nums
```

`improve` and `critique` read it and do not rewrite it. **Identity-preservation beats
novelty** — a committed decision on disk outranks anything this skill would pick fresh.

---
