---
name: tube-title
description: "Write title and thumbnail pairs for a video and check them; never posts (tube-write-loki)"
---
Load the `tube-write-loki` skill ({{SKILLS}}/tube-write-loki/SKILL.md). Do its "Before every job" steps, then its `/tube-title` job.
Arguments: the words typed after the command (the video, or a title to check; none = ask for it).

Run the title check on every pair that you show, and report its fails and warnings.
