---
name: tube-plan
description: "Plan video uploads that fit the hours available; never posts (tube-write-loki)"
---
Load the `tube-write-loki` skill ({{SKILLS}}/tube-write-loki/SKILL.md). Do its "Before every job" steps, then its `/tube-plan` job.
Arguments: the words typed after the command (the period and the hours; missing = ask).

Never plan more work than the hours that the user gave.
