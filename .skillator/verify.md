# verify-shifu sequence. One setting per line.
# Asked once by grayskull-power (2026-12-08): keep the default steps, run-all, code-vader on.
mode: run-all
gates: on
tests: on
code-review: on
code-vader: on
# Owner 2026-12-17: code-review on.
gate: prose-lint run="node plugin/practice/scripts/prose-lint.mjs plugin/skills/handoff-cortana/SKILL.md plugin/skills/launch-hermes/SKILL.md plugin/skills/teams-uhura/SKILL.md plugin/skills/spec-watson/SKILL.md" pass=/0 tells/
