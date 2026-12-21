# copy-hermes methods (re-expressed)

Lean procedures ported from landscape § copy-draper. Upstream attribution:
[UPSTREAM.md](../UPSTREAM.md).

## Positioning (five steps)

Work in `docs/copy/<slug>/positioning.md`.

1. **Competitive alternatives.** What would the buyer do if you did not exist?
   Include status quo and adjacent tools — not only named competitors.
2. **Unique attributes.** What can you truthfully claim that alternatives lack?
   Tie each attribute to something verifiable in the product or repo.
3. **Value.** Translate each attribute into an outcome the buyer cares about.
   One row per attribute; delete rows with no outcome.
4. **Target market characteristics.** Who cares most about that value? Name a
   role, situation, and trigger — not "everyone."
5. **Market category.** Pick the frame that makes your value obvious. Wrong
   category forces you to explain; right category carries the story.

**Gate:** If step 1 is empty, stop — you are guessing. Send discovery work to
`discover-palantir` first.

## SB7 one-liner

StoryBrand seven elements compressed into **one sentence** (two only if the
reader must hear a named product). Elements:

| # | Element | One-liner job |
|---|---|---|
| 1 | Character | Who is the hero (the customer, not you) |
| 2 | Problem | External problem in plain words |
| 3 | Guide | You/your product as helper, not hero |
| 4 | Plan | Simple path or verb phrase |
| 5 | Call to action | Imperative or obvious next step |
| 6 | Failure | What they avoid if they act |
| 7 | Success | Concrete end state |

**Draft formula (trim to one breath):**  
*[Character]* who *[problem]* can *[plan]* with *[guide]* so they *[success]*
without *[failure]*.

Score a draft with `scripts/sb7-one-liner-score.mjs` — seven binary criteria in a
JSON fixture. Target **6/7** or **7/7** before you lock `one-liner.md`.

## Offer and first price

Work in `offer.md` alongside `positioning.md`.

**Value equation** (check each):

- Dream outcome — stated in the customer's words
- Perceived likelihood — proof, demo, guarantee, or social proof slot
- Time delay — how fast they see first value
- Effort and sacrifice — what they must do or give up

**First price rules:**

- One primary paid tier or one clear free boundary — not a matrix on day one.
- Price anchors to outcome, not feature count.
- Name what is **not** included to prevent silent disappointment.
- If price is unknown, write the **pricing hypothesis** and the signal that
  would confirm it — do not invent a number.

## Surfaces (landing, README, release)

**product-brief.md** holds stable facts: name, one-liner, category, audience,
proof points, links. Surface files only adapt tone and length — they do not
contradict the brief.

| Surface | Lead with | Avoid |
|---|---|---|
| Landing | Outcome headline + one proof | Feature laundry lists above the fold |
| README | What it is, who it is for, quick start | Marketing adjectives without commands |
| Release | User-visible change, migration | Internal ticket ids without user impact |

All surfaces obey `plugin/references/plain-prose.md` before publish.