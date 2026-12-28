# plain-prose - the shared prose floor

The floor every skill that writes words for a person stands on: README and
release copy, a landing page, a handoff, a Teams reply, a launch plan, a spec.
It is cited to **apply** (the skill reads it and follows it) and linted to
**enforce** (`prose-lint` fails verification when the floor is breached). This
file is the only copy; `anti-slop.md` is its visual-design sibling.

The point is not a word blacklist. It is that machine-written prose has tells —
turns of phrase a person under deadline does not reach for - and those tells
read as filler, hype or evasion. Cut them and the writing says what it means.

## How it is applied

| Layer | Mechanism |
|---|---|
| Apply | The producing skill's SKILL.md cites this file and the agent rewrites to meet it before finishing. Skills: `copy-hermes`, `launch-hermes`, `handoff-cortana`, `teams-uhura`, `spec-watson`, `tube-write-loki`, `insta-write-loki`, `auto-optimus`. |
| Enforce | `node plugin/practice/scripts/prose-lint.mjs <file>` (PowerShell: `prose-lint.ps1`) scans against the rules below and exits non-zero on a tell. Wire it as a `verify-shifu` gate: `gate: prose-lint run="node plugin/practice/scripts/prose-lint.mjs docs/launch/PLAN.md" pass=/0 tells/`. |

## The four passes (apply)

1. **Protect.** Mark the quotes, names, code, numbers and terms of art that must
   not be touched. The floor never rewrites those.
2. **Cut the tells.** Remove the catalogued patterns below. Each is a habit, not
   a single word: fix the habit, not only the one instance the linter caught.
3. **Say the thing.** Replace hype with the concrete claim underneath it
   ("boasts a 40% gain" → "runs 40% faster"). If there is no concrete claim, the
   sentence was filler - delete it.
4. **Read it cold.** One pass aloud. A sentence you would not say to the reader's
   face comes out.

## The catalogue (enforce)

Each rule is a habit the linter can see. `pattern` rules flag every match with
its line; the `density` rule flags overuse of a mark that is fine in moderation.
The fenced block below is the **single source of truth** - the runner parses it,
so editing the prose floor and editing the linter are the same act. Keep the
regexes in the common subset of ECMAScript and .NET (character classes,
alternation, `\b`, `?`, `+`, ``); both runners must agree.

```json prose-lint-rules
{
  "patterns": [
    { "id": "not-just", "re": "\\b(it'?s|its|it is|they'?re|we'?re|this isn'?t|this is not) not (just|only|merely|simply)\\b", "msg": "\"not just X, it's Y\" escalation - state the one claim that is true" },
    { "id": "in-todays", "re": "\\bin (today'?s|this) [a-z-]+ (world|landscape|era|age|economy|climate)\\b", "msg": "\"in today's fast-paced world\" throat-clearing - open on the point" },
    { "id": "dive-in", "re": "\\b(dive (in|into)|deep dive|let'?s dive|take a deep dive)\\b", "msg": "\"dive in\" filler - just make the point" },
    { "id": "marketing-verbs", "re": "\\b(leverage[sd]?|leveraging|seamless(ly)?|elevate[sd]?|unlock[sd]?|supercharge[sd]?|empower[sd]?)\\b", "msg": "hype verb - name the concrete action instead" },
    { "id": "superlatives", "re": "\\b(game[- ]?chang(er|ing)|cutting[- ]edge|state[- ]of[- ]the[- ]art|best[- ]in[- ]class|world[- ]class|revolutionary|groundbreaking|next[- ]gen(eration)?)\\b", "msg": "unearned superlative - show the fact that would earn it, or cut it" },
    { "id": "connective-opener", "re": "^[\\s>*-]*(moreover|furthermore|additionally|notably|importantly|crucially)\\b", "msg": "connective opener - start the sentence on its subject" },
    { "id": "delve", "re": "\\bdelv(e|es|ed|ing)\\b", "msg": "\"delve\" - use \"look at\", \"dig into\", or say what you actually do" },
    { "id": "ornamental-nouns", "re": "\\b(tapestry|realm|symphony|beacon of|treasure trove|a myriad of|plethora)\\b", "msg": "ornamental noun - plain word" },
    { "id": "whether-youre", "re": "\\bwhether you'?re (a|an|new|just)\\b", "msg": "\"whether you're a X or a Y\" audience-fan - address one reader" },
    { "id": "testament", "re": "\\b(a |is a )testament to\\b", "msg": "\"a testament to\" - state what it shows" },
    { "id": "boasts", "re": "\\bboasts?\\b", "msg": "\"boasts\" - \"has\", then the number" }
  ],
  "density": [
    { "id": "em-dash", "char": "—", "per": 1000, "max": 4, "msg": "em-dash overuse - some are commas, some are full stops" }
  ]
}
```

## Not mechanically checked (self-check in the Read-it-cold pass)

The linter cannot see these; the producing skill must.

- **Forced rule-of-three.** "Fast, reliable, and scalable." Three is a rhythm,
  not a law - use the number of things that are true.
- **Hollow symmetry.** "It's not about X, it's about Y" when both halves are vague.
- **Hedging stacks.** "It may perhaps in some cases be worth considering."
- **Restating the prompt** back to the reader before answering.
