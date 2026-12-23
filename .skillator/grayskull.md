# grayskull-power is ON for this project

code-yoda: full

Load and follow `skillator:grayskull-power` before all work.
Claude Code: `Skill` tool. Antigravity: `/grayskull-power`. Pi: `/skill:grayskull-power`.
Codex/Cursor: read its `SKILL.md`. Print the banner once per session and route each request.

- Default to ASD-STE100 Simplified Technical English for user-facing CLI replies, including questions, progress updates, and summaries.
  Keep code, commands, paths, identifiers, quotations, and raw output exact.
  Preserve required formats and the user's requested language and style.
- Use `skillator:tickets-zordon` for `TICKETS.md`. Reproduce and map with `codegraph` first.
- Before every commit: regression sweep, then `/code-review` on the staged diff.
  In relay runs, implementer tests plus the single run sweep satisfy the test rule.
  Reserve `skillator:audit-sherlock` for whole-app reviews.
- Follow the six stops. With shift-cortana armed, 96% starts the shift.
  At 97% weekly, stop all agents and create a handoff.
  Otherwise continue and record rulings in `.skillator/run.md` before dispatch.
- Give each task to a fresh implementer. Serialize same-file tasks.
- Before each nontrivial step run `plugin/skills/grayskull-power/../watch-cortana/hooks/usage-watch.sh check`
  (Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File "plugin/skills/grayskull-power/../watch-cortana/hooks/usage-watch.ps1" -Mode check`).
  Follow `HANDOFF NOW`. Claude Code's Stop hook already checks.
