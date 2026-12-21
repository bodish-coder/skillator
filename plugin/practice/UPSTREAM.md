# practice upstreams — superpowers process fork

Skillator merges obra/superpowers process skills into `PRACTICE.md` and
`practice/` rather than installing that plugin at runtime. This file records
what v7.1 deltas were absorbed and from which commit, so silent drift can be
found on purpose. It is a manifest for `practice/scripts/upstream-check.sh`
(`.ps1`): keep the table shape; rows the script cannot parse are errors.

Version tags are not a signal. The check compares commits on each watched path
against the absorbed commit.

## Upstreams

| Name | Repo | Watched paths | Absorbed commit | Absorbed | Skillator files / sections |
|---|---|---|---|---|---|
| superpowers | `obra/superpowers` | `skills/subagent-driven-development/references/preflight.md`<br>`skills/subagent-driven-development/references/branch-guard.md`<br>`skills/subagent-driven-development/references/cannot-verify.md`<br>`skills/subagent-driven-development/scripts/review-package`<br>`skills/subagent-driven-development/scripts/sdd-workspace`<br>`skills/using-git-worktrees/SKILL.md` | `522986dabe61efd8bee711a6ffe30df679cf6195` | 2026-12-22 | F291 v7.0.2–v7.1.0 deltas: `practice/references/{preflight,branch-guard,cannot-verify}.md`; `practice/task-loop.md` setup + cannot-verify; `practice/scripts/taskwork.sh/.ps1` full commit messages, plan-path marker, review range guards; PRACTICE.md §8 worktree local-commit check; `tasks-sentinels` pointers |

## When the check reports a change

`upstream-check.sh` only detects. It prints `changed <name> <old>..<new>` with a
compare URL and exits 1; grayskull-power's arming turns that into an absorb
ticket. Nothing edits practice automatically. Whoever takes the ticket reads the
diff, maps each rule change into skillator's own words in the files above, bumps
this row's absorbed commit and date, and reruns the check until that upstream
prints `unchanged`.

## License

Derived in part from obra/superpowers (MIT). Copyright notices in the upstream
repository apply to absorbed techniques; skillator's merged text is rewritten in
this project's own voice.