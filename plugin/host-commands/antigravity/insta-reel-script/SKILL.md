---
name: insta-reel-script
description: "Write a Reel: hooks to choose from, the spoken script and the on-screen text; also Story frames; never posts (insta-write-loki)"
---
Load the `insta-write-loki` skill ({{SKILLS}}/insta-write-loki/SKILL.md). Do its "Before every job" steps, then its `/insta-reel-script` job.
Arguments: the words typed after the command (the idea; none = ask for it).

Show the hooks first and let the user pick one before the full script. Headless: write the script with the first hook and say so.
