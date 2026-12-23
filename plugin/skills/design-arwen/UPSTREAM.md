# design-arwen upstreams

Arwen absorbs rules from six outside skills (F23, F149, F150). This file records what it took
and from which commit, so a later change upstream can be found and absorbed on
purpose. It is also the manifest that `practice/scripts/upstream-check.sh` (and
`.ps1`) reads. Keep the table below in its current shape: the script parses the
rows under `## Upstreams`, and a row it cannot parse is an error, not a skip.

Version numbers are not a signal. `frontend-design` stayed at 1.1.0 across a
content rewrite, and `ui-ux-pro-max`'s manifests say 2.13.0 while its tags reach
v2.15.0. The check compares commits: the latest commit that touches each watched
path, against the absorbed commit. A watched commit that is already an ancestor
of the absorbed one counts as unchanged.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | Arwen files / sections |
|---|---|---|---|---|---|
| frontend-design | `anthropics/claude-plugins-official` | `plugins/frontend-design/skills/frontend-design` | `44490cccaf6d9f82fdeec9416fbf7c9bd72575dc` | 2026-12-08 | SKILL.md Design memory (DESIGN.md example: no default mono), Phase 0.6 Read (`job`), Phase 1 Color strategy and the three looks (#D97757, #0B0B0B anchors); `craft.md` Color & type (two-family ceiling, mono only as Deliberate, serif line length), Layout & space (tiered radius/shadow, divider removal test), Motion (hover only on clickables); `build.md` section 2 Pass 1 Type, Layout (alignment, hero subject). Tell-list bans went to ticket A93 (`references/anti-slop.md`), not arwen |
| apple-design | `emilkowalski/skills` | `skills/apple-design` | `0f2e23b32bb1265e84cff8d3e75785fec953fb1b` | 2026-12-08 | `craft.md` Color & type (three-axis dark compensation, translucency contrast, tracking and leading by size), Layout & space (rem spacing), Interaction (press feedback within 100ms, continuous gesture feedback, wayfinding and mapping), Motion (durations, momentum-only bounce, springs for gestures, interruptible, same enter/exit path, vestibular triggers in Forbidden), Backgrounds & imagery (translucent materials), Native (iOS blur no longer iOS-only, same-frame haptics), UX copy (nav names); `verify.md` Contrast (worst case under translucency), Motion at 10% speed; `critique.md` section 3 item 3; SKILL.md ship gate row 9 |
| impeccable | `pbakaus/impeccable` | `skill` | `96376d862041ae75b72d1dd751907ded25ffe11e` | 2026-12-09 | `craft.md` Color & type (large text is 24px / 18.67px bold, explicit colours over alpha stacks, dark mode not inverted, ::selection/caret, three-axis dark compensation), Layout & space (more space above headings, halo shadow), Interaction (hover media queries, interrupted pointer), Motion (duration bands, reduced motion means fewer not none, loops stop offscreen), Native (8dp spacing, `sp`); `product-ui.md` Inputs (16px), slop test Q6 (count rule); `verify.md` The run (screenshot validity, bounded rounds), Contrast, Colour-blind check, Reduced motion, Mechanical scan (detect then judgment), Reporting (skipped/failed + fallback); `critique.md` sections 3-5 (counts, support tiebreak, evidence-step accounting, `impeccable critique` pointer); `redesign.md` section 2; `canvas.md` floors; SKILL.md Design memory (PRODUCT.md), ship gate rows 1, 9, 16 |
| ui-ux-pro-max | `nextlevelbuilder/ui-ux-pro-max-skill` | `.claude/skills/ui-ux-pro-max/SKILL.md`<br>`.claude/skills/ui-ux-pro-max/references/quick-reference.md`<br>`.claude/skills/ui-ux-pro-max/references/pro-rules.md`<br>`.claude/skills/ui-ux-pro-max/data/ux-guidelines.csv`<br>`.claude/skills/ui-ux-pro-max/data/app-interface.csv` | `a3cceff753ff78e86908584bf1c36e4fbfb4365b` | 2026-12-08 | `product-ui.md` Validation (error summary), Data tables (sticky header scroll-padding, 24px sort controls, chip overflow), Multi-step flows (redundant entry, consistent help); `craft.md` Interaction (sticky chrome never hides focus, 24 CSS px web target, drag alternative, press ≤100ms), Motion (interruptible, no transitionend-gated state, autoplay pause), Layout & space (dvh, long-token wrapping), Backgrounds & imagery (icon aria), Native (tab bar ≤5 labelled, web viewport never blocks zoom, heading sequence, route-change focus); `verify.md` The run (landscape), Targets and obscured focus; SKILL.md Design memory (MASTER.md), accessibility floor, ship gate rows 4, 8, 10 |
| design-critique | `anthropics/knowledge-work-plugins` | `design/skills/design-critique/SKILL.md` | `2574e29377c7173d0cecffef29a6ecbd7f8ccb5d` | 2026-11-05 | `references/critique.md` (design critique stages distinguishing exploration, refinement, implementation; evidence classification and explicit limits for screenshot-only, Figma-unavailable, and live-implementation reviews; barring fabricated interaction, performance, or accessibility measurements while preserving ranked evidence, concrete fixes, and rendering/accessibility gates) |
| design-handoff | `anthropics/knowledge-work-plugins` | `design/skills/design-handoff/SKILL.md` | `2574e29377c7173d0cecffef29a6ecbd7f8ccb5d` | 2026-11-05 | `references/handoff.md` (design-to-build handoff contract: components/variants/props, token references, interaction states, responsive behavior, content limits, motion, assets, accessibility expectations, open questions; Figma optional; labeled screenshot estimates; distinct specified vs verified a11y); also connected to `build-jarvis/references/handoff.md` |

Notes on the rows:

- **Sections column.** Where each upstream's rules landed in F23b (2026-09-24) and F149 (2026-11-05).
  The ruling on each contradiction, and why each row was or was not absorbed, is in
  `docs/plans/F23-upstream/<name>.md`.
- **impeccable** watches the source tree `skill/` (SKILL.src.md plus
  `reference/`). The built copy under `.claude/skills/impeccable/` is generated
  from it. It was read at tag `skill-v4.3.1`.
- **ui-ux-pro-max** was read at `dcc40ff`. The five watched files last changed at
  `a38d04c` (v2.15.0), an ancestor, so they check as unchanged. Watch only the
  `.claude/skills/` copy: the plugin ships that one, and `src/` differs from it.
  The other datasets (`styles.csv`, `typography.csv`, ...) are deliberately not
  watched; the report explains why arwen skips them.
- **design-critique** absorbs the stage framing (exploration, refinement, implementation)
  and mockup-versus-live evidence discipline from Anthropic's knowledge-work-plugins (F149).
  Reframed into arwen's ranked-severity list (P0/P1/P2) and "write no code" law. Strict
  evidence limits rule: screenshot-only and Figma-unavailable reviews must explicitly state
  limitations and never invent interaction, performance, or accessibility numbers.
- **design-handoff** absorbs the design-to-build handoff contract from Anthropic's knowledge-work-plugins (F150),
  connecting design-arwen to build-jarvis. Preserves strict artifact boundaries: DESIGN.md
  retains design decisions, handoff-cortana retains session status, and the handoff contract
  retains concrete UI implementation specifications. Enforces labeled screenshot estimates,
  leaving unknown measurements unspecified, keeping Figma optional, and distinguishing specified
  accessibility expectations from verified runtime behavior.
- **A94 reverts (2026-09-24).** Five F23b rulings were taken back out because a
  run gave them no failing test (the RED already passed 2/2) or the GREEN did not
  pass 2/2: sign-in paste + autocomplete, scrim only
  when blocking, flat fill default, motion answers a person (ambient sparingly),
  and the fresh render reviewer. Record: `practice/baselines/scenario-arwen-f23b-*.txt`.
- **Absorbed** is the date arwen took the content in, not the upstream commit date.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | Arwen files / sections |
|---|---|---|---|---|---|
| color-expert | `meodai/color-expert` | `SKILL.md`, `references/*` | re-expressed | 2026-12-22 | F293: `references/color.md` (gamut mapping, ramp test, derived tokens, chart-border trick); `scripts/gamut-safe-contrast.*`; pointers in `craft.md`, `verify.md`, `SKILL.md`. APCA advisory in `a11y-toph/references/checks.md`. Not installed as a skill — techniques re-authored |

## Absorbed 2026-12-08 — A262 A263 A264 A265

Rule-level changes on the watched paths since the commits above. A version bump, a
command-router trim, or a search-tool flag does not land.

| Ticket | Upstream change | Verdict | Where / why |
|---|---|---|---|
| A262 frontend-design | `anthropics/claude-code` deleted the skill at `10a5141` and pointed the marketplace at `anthropics/claude-plugins-official`. The SKILL.md bytes match the absorbed file (sha256 `d9197063…c1d3`). Latest commit on the new path is `44490ccc` | retarget | Watched repo is now `anthropics/claude-plugins-official`. No rule changed |
| A263 apple-design | Web spring house style is `bounce: 0`, not Motion `damping: 1.0` (Motion's damping is not Apple's ratio) | adapt | `craft.md` Motion |
| A263 | `will-change` only after a measured shift or dropped frames | adapt | `craft.md` Performance |
| A263 | At release, snap to the point nearest the projected endpoint. Inverse-cubic "mirror the easing" and the per-frame strobe threshold were removed upstream | adapt / already absent | `craft.md` Interaction. The removed lines were never in arwen |
| A264 impeccable | Side-stripe ban widened to any one-sided bar (border, inset shadow, or pseudo-element) | adapt | `references/anti-slop.md` §2 |
| A264 | Loaded symbols as ornament are a ban | adopt | `references/anti-slop.md` §2 |
| A264 | Hover motion stays on a child; the hovered element does not move. A delayed preview does not delay leave | adopt | `craft.md` Motion |
| A264 | Hard heading breaks only between phrases; `text-box` trim goes on the label, not the flex control | adopt | `craft.md` Color & type |
| A264 | Ask before replacing factual copy. Missing DESIGN.md is not greenfield | adapt | `redesign.md` §2 (refinement already preserved identity) |
| A264 | craft-floor.md, critique.md, polish.md, SKILL.src.md rewritten shorter; contrast, spacing, type, motion, and the P0 list restated | already held | no second copy of the same floors |
| A264 | `impeccable motion-capture`, `font-fetch`, `measure align`, critique sub-agents | reject | their harness, not a design rule. verify.md still delegates `impeccable detect` |
| A265 ui-ux-pro-max | IME Enter confirms composition, not submit. Clear a showing error as soon as the value is valid. Empty untouched fields are not errors on blur. Dirty forms ask before leave. Forgiving number and name formats. Focus returns to the dialog opener | adopt | `product-ui.md` Forms and Modals. Blur validation, keep-input-on-error, submit-not-pre-disabled, undo-over-confirm, and actionable errors were already there |
| A265 | Map attribution, text alternative, keyboard, not-color-alone, rate choropleth, text popups, clustering, reduced-motion camera | adopt | `product-ui.md` Maps. Library snippets stayed upstream |
| A265 | Never block paste | reject | A94 reverted the sign-in paste rule; the RED already passed |
| A265 | `--rtl` levels, `--tokens`, `--preview`, `--density` app-shell, search-script paths, guideline counts | reject | their search tool. RTL logical properties were already in product-ui |

## Absorbed 2026-12-09 — A267

Range `fe62323..96376d8`. Craft / craft-floor / colorize / layout sources were unchanged
on the watched `skill/` tree. CLI, live-mode, and harness diffs rejected; two reporting
disciplines adapted into arwen.

| Ticket | Upstream change | Verdict | Where / why |
|---|---|---|---|
| A267 impeccable | `SKILL.src.md`: drop `foundations` from utilities routing | reject | Impeccable CLI verb; arwen never absorbed foundations |
| A267 | `reference/foundations.md` removed | reject | project-roadmap CLI, not arwen craft/gate |
| A267 | `reference/critique.md`: Run Notes / Codex Run Notes wording | adapt (partial) / reject (rest) | Adapted: skipped/failed steps need reason + fallback in `critique.md` §5 and `verify.md` Reporting. Rejected: snapshot/persistence protocol for `impeccable critique`; arwen already points there and keeps its own P0–P2 list |
| A267 | `reference/doctor.md` compacted | reject | Artifact-drift maintenance CLI |
| A267 | `reference/generate.md` compacted | reject | Live-mode generate lane |
| A267 | `reference/hooks.md` rewritten (Stop deep pass, harness matrix) | adapt (partial) / reject (rest) | Adapted: two-tier mechanical-then-judgment into `verify.md` Mechanical scan. Rejected: detector hook install; arwen already delegates `detect` |
| A267 | `reference/init.md` compacted | reject | PRODUCT.md init flow; arwen only reads PRODUCT.md when present |
| A267 | `reference/live.md` / `live-setup.md` compacted | reject | Browser live HMR mode |
| A267 | `reference/visualize.md`: IMAGE_TOOLS probe line | reject | Image-tool plumbing |
| A267 | `agents/impeccable-manual-edit-applier.md` compacted | reject | Live Apply subagent |
| A267 | craft / craft-floor / colorize / layout / etc. | unchanged | Not in this `skill/` diff |

## When the check reports a change

`upstream-check.sh` only detects. It prints `changed <name> <old>..<new>` with a
compare URL and exits 1; grayskull-power's arming turns that into one A ticket,
`absorb <name> <old>..<new> into design-arwen`. Nothing edits arwen
automatically. Whoever takes that ticket:

1. **Read the diff.** Open the compare URL and read every change to a watched path,
   not only the commit messages. A version bump with no rule change still counts
   as absorbed; skip to step 5.
2. **Map it.** For each changed rule, name the arwen file and section it lands in,
   or say why it does not land (another skill owns it, it is a category default
   arwen refuses, it is a polish number). Use the F23a report's table as the
   template, and append the new rows to that report.
3. **RED, then GREEN, with `skill-prometheus`.** Write a scenario that today's arwen
   fails because the new rule is missing. Run it and keep the failing transcript.
   Then edit arwen in its own voice (depth in `references/`, SKILL.md within its
   budget) and rerun until it passes. The existing arwen GREENs are the
   regression set; they must still pass.
4. **Nothing changed in arwen?** That is allowed when step 2 found nothing that
   lands. Say so in the ticket.
5. **Bump this file.** Set the row's absorbed commit to `<new>` (the full SHA),
   set Absorbed to today, and update the sections column. Rerun
   `upstream-check.sh`. That upstream must now print `unchanged`. Close the ticket.

A watched path that moves or disappears upstream shows up as an `error` row and
exit 2. Find the new path, update the Watched paths cell, and treat whatever
changed in the move as a normal absorb.

## Modifications

In accordance with Section 4(b) of the Apache License, Version 2.0, the following
modifications were made to the absorbed upstream content:
- Adapted design critique stage model (exploration, refinement, implementation) into arwen's existing diagnosis checklist and ranked-finding reporting schema (`references/critique.md`).
- Added strict evidence classification distinguishing supplied mockup critique from verified live-interface findings.
- Mandated explicit evidence limit labeling for screenshot-only, Figma-unavailable, and static mockup scenarios.
- Barred fabricated interaction, performance, and accessibility measurements across all static critique modes.
- Retained arwen's strict P0/P1/P2 severity ranking, concrete one-sentence fixes, and "write no code" law.
- Adapted design handoff contract into arwen's reference architecture (`references/handoff.md`) and connected it to `build-jarvis` implementer workflow (`build-jarvis/references/handoff.md`).
- Established explicit artifact boundary separation: `DESIGN.md` retains design decisions, `handoff-cortana` retains session continuity, and the handoff contract specifies UI implementation details.
- Mandated explicit labeling for screenshot estimates (`[estimated from screenshot]`) and leaving unknown measurements unspecified (`[unspecified]`).
- Separated specified accessibility expectations from verified runtime accessibility.
- Made Figma optional, ensuring full handoff usability across screenshot, terminal, and code-first workflows.

## License

Derived in part from `anthropics/knowledge-work-plugins` (`design/skills/design-critique/SKILL.md` and `design/skills/design-handoff/SKILL.md`),
licensed under the Apache License, Version 2.0.

```
Copyright 2026 Anthropic, PBC.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, EXPRESS OR IMPLIED.
See the License for the specific language governing permissions and
limitations under the License.
```
