---
description: "Write title and thumbnail pairs for a video and check them; never posts (write-loki)"
argument-hint: "<video or draft title>"
---
Load the `write-loki` skill ({{SKILLS}}/write-loki/SKILL.md). Do its "Before every job" steps, then its `/tube-title` job.
Arguments: `$ARGUMENTS` (the video, or a title to check; none = ask for it).

Run the title check on every pair that you show, and report its fails and warnings.
