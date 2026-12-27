---
description: "Write an Instagram caption with hashtags and check it against Meta's limits; never posts (insta-write-loki)"
argument-hint: "<post, photo or draft caption>"
---
Load the `insta-write-loki` skill ({{SKILLS}}/insta-write-loki/SKILL.md). Do its "Before every job" steps, then its `/insta-caption` job.
Arguments: `$ARGUMENTS` (the post, or a caption to check; none = ask for it).

Run the caption check on every caption that you show, and report its fails and warnings.
