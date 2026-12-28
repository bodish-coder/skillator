---
name: copy-hermes
description: >-
  Write market-facing copy — positioning, a StoryBrand-style one-liner, offer
  and first price, landing/README/release text — then run seven editing sweeps.
  Use when launching, reframing a product, or fixing prose that sounds generic.
  NOT for customer discovery (discover-palantir), traceable specs (spec-watson),
  or cited research (research-palantir).
---

# copy-hermes — words before the launch

Landscape Top 10 #8 (`copy-draper` in the plan; this skill is `copy-hermes`).
Produces **resumable** copy artifacts under `docs/copy/<slug>/` and applies the
shared prose floor before handoff.

## When to use

| Situation | Load |
|---|---|
| Category and differentiation are fuzzy | Step 1 + [references/methods.md](references/methods.md) § Positioning |
| You need a single sentence that states the story | Step 2 + methods § SB7 one-liner |
| Packaging, guarantee, or first price is unset | Step 3 + methods § Offer and first price |
| Landing page, README, or release notes | Step 4 + methods § Surfaces |
| Draft exists but reads like template copy | Step 5 + [references/seven-sweeps.md](references/seven-sweeps.md) |
| Method sources and licence rows | [UPSTREAM.md](UPSTREAM.md) |

## Prose floor (required)

Before you finish any customer-facing text, read and apply
`references/plain-prose.md` beside the installed skills (`../references/plain-prose.md`,
else `../../references/plain-prose.md`; neither resolves → say so in one line).
Run the four passes from that file. When a file is in the repo, prefer:

```text
node plugin/practice/scripts/prose-lint.mjs <path>
```

## Pipeline (run in order; resume in `docs/copy/<slug>/state.md`)

Create `docs/copy/<slug>/` once (product or bet name). Append; do not delete prior steps.
Read `docs/copy/<slug>/voice.md` first if it exists: obey its words to use, words to avoid and
claims not to make (template: `tube-write-loki`, `references/voice-template.md`).

### 1. Positioning (five steps)

Capture competitive alternatives, unique attributes, value, target traits, and
market category in `positioning.md`. Rubric: methods § Positioning.

### 2. SB7 one-liner

Draft one sentence: who struggles, what is at stake, how you help, and the
success state. Save in `one-liner.md`. Dry-run the checklist on a JSON stub or
your scored criteria:

```text
node plugin/skills/copy-hermes/scripts/sb7-one-liner-score.mjs plugin/skills/copy-hermes/tests/fixtures/sample-one-liner.json
```

Details: methods § SB7 one-liner.

### 3. Offer and first price

Name the core offer, the first price (or free tier rules), guarantee, and what
is excluded. Output: `offer.md`. Use the value-equation checklist in methods §
Offer and first price.

### 4. Landing, README, and release copy

From the same spine — positioning → one-liner → offer — draft:

| Artifact | File | Notes |
|---|---|---|
| Landing hero + sections | `landing.md` | One promise per section; proof near claims |
| README opener | `readme-lead.md` | Paste-ready block for the repo README |
| Release / changelog voice | `release.md` | What changed, for whom, how to adopt |

Shared product facts live in `product-brief.md` (single source for all surfaces).

### 5. Seven sweeps

Run [references/seven-sweeps.md](references/seven-sweeps.md) on each surface file.
Fix in place; log sweep pass/fail in `sweep-log.md`. Re-run prose-lint on edited files.

Update `state.md` → `phase: ready` when sweeps pass and prose-lint is clean (or
lint is unavailable — note that in `state.md`).

## Related

- `plugin/references/plain-prose.md` — anti-AI-tell floor (F287)
- `skillator:discover-palantir` — evidence before positioning claims
- `skillator:launch-hermes` — store assets after copy is stable
- `docs/plans/skill-landscape-2026-12-17.md` — Top 10 #8 source
- `UPSTREAM.md` — marketingskills, wondelai, humanizer (MIT, re-expressed)