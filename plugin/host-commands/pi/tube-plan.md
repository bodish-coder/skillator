---
description: "Plan video uploads that fit the hours available; never posts (write-loki)"
argument-hint: "[week|month] [hours]"
---
Load the `write-loki` skill ({{SKILLS}}/write-loki/SKILL.md). Do its "Before every job" steps, then its `/tube-plan` job.
Arguments: `$ARGUMENTS` (the period and the hours; missing = ask).

Never plan more work than the hours that the user gave.
