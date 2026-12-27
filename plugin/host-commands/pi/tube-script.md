---
description: "Write a video script: hooks to choose from, then the spoken script with what is on screen; never posts (write-loki)"
argument-hint: "<idea>"
---
Load the `write-loki` skill ({{SKILLS}}/write-loki/SKILL.md). Do its "Before every job" steps, then its `/tube-script` job.
Arguments: `$ARGUMENTS` (the video idea; none = ask for it).

Show the hooks first and let the user pick one before the full script. Headless: write the script with the first hook and say so.
