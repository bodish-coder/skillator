# research-palantir upstream

research-palantir re-expresses research workflow patterns from 199-bio deep-research,
mvanhorn/last30days fusion utilities, claude-ads source-verifier confidence ideas, and
PleasePrompto/notebooklm gap-driven follow-up methods. No upstream SKILL.md files are
vendored wholesale; this manifest records sources for attribution and optional
`upstream-check` drift watch.

Move a reference to `## Upstreams` when its absorbed commit is known.

Version numbers are not a signal. The check compares commits, not versions.

## Unpinned references

| Name | Repo | Watched paths | Absorbed commit | Absorbed | research-palantir files / sections |
|---|---|---|---|---|---|
| 199-bio-deep-research | `199-bio/claude-deep-research` | `schemas/*`<br>`verify_claim_support.py` (or equivalent) | *at import* — pin on next port | 2026-12-22 | `references/evidence-schema.md`, `references/claim-support.md`, `scripts/claim-support-check.mjs` |
| last30days-fusion | `mvanhorn/last30days` | `fusion.py` (RRF, dedupe, recency) | *at import* — pin on next port | 2026-12-22 | `references/fusion-dedupe-recency.md` |
| claude-ads-verifier | `AgriciDaniel/claude-ads` | source-verifier / confidence patterns | *method only* | 2026-12-22 | `references/confidence-classes.md` |
| youtube-agent-skill | `Jakeschincariol/youtube-agent-skill` | `skills/yt-edit/deadair.py` | `a2feb210` | 2026-12-27 | `scripts/transcript.mjs` (rewritten: the idea of one reader for SRT, VTT and Whisper JSON; MIT, Copyright (c) 2026 Jake Schincariol) |
| notebooklm-loop | `PleasePrompto/notebooklm` | follow-up / gap loop (method) | *method only* | 2026-12-22 | `SKILL.md` follow-up step; `references/artifacts.md` `follow-ups.md` |

Notes on the rows:

- **Reframed, not copied.** Upstream packs are agent instructions or app scripts; here
  they are a single pipeline, `docs/research/*` artifacts, and a local JSON checker.
- **199-bio** `verify_claim_support.py` inspired deterministic rules; skillator uses
  Node with no Python dependency and a smaller rule set for MVP.
- **last30days** RRF constants and URL normalization are described in prose; no
  `fusion.py` is vendored.
- **claude-ads** and **notebooklm** contribute naming and loop shape only.

## Modifications

Evidence and claims schemas were rewritten in skillator voice. Claim-support checking
uses exported functions plus `--selftest` instead of upstream Python.

Max validation cycles and mode dial are skillator-specific (aligned with landscape
Top 10 #9 ticket scope).

## License

### Method sources (MIT or public practice)

Re-expressed workflow derived from the repos named in the table. Retain this notice
when redistributing substantial portions of `references/*` or the checker script.

Where upstream licenses differ, skillator's port is limited to technique description
and original schemas/scripts in this skill directory — not full upstream trees.