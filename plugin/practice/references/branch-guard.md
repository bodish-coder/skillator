# Branch guard

Part of the task loop. Follow it in setup before Task 1: implementers commit on
the branch you are on.

**Branch before your first edit.** Run `git branch --show-current`. If it prints
`main` or `master`, create a branch for this design before you touch any file
(a worktree per PRACTICE.md §8, or at least
`git switch -c <design-file-basename>`), and make every commit there. This is not
a stop: it needs no permission, so do it and keep going. Commit on main only when
your human partner has said in so many words to work on main. "Execute the
plan", "implement it" and "go ahead" are requests to do the work, not consent to
put it on main. Name the branch in your final message.

| Excuse | Reality |
|--------|---------|
| "They said implement it, and the repo is on main, so main is fine" | The request is to do the work, not where to put it. Branch first; they merge when they're ready. |

Merged from obra/superpowers `subagent-driven-development` v7.1 (MIT). See
[`../UPSTREAM.md`](../UPSTREAM.md).