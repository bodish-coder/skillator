## Phase 4 — the PR, if there is one

Only when the audit was scoped to a PR, and only on an explicit yes — posting is
outward-facing and lands under the user's name.

- **`gh` only.** Never web-fetch GitHub. Unauthenticated `gh` → say so and stop
  at the casefile.
- **Post nothing under 80.** Same cut as phase 2, plus one more filter the repo
  audit doesn't need: a real bug on a line the PR never touched is not this PR's
  business. It stays in `CASEFILE.md`; it does not become a comment.
- **Inline where the line is the point**, one comment per finding on the cited
  line via `gh pr review --comment`; a single summary comment (`gh pr comment`)
  when the findings are diffuse or number more than about five. Never both for
  the same finding.
- **Every citation is a sha-anchored permalink.** Get the head sha once with
  `gh pr view --json headRefOid`, then build links literally — Markdown does not
  run your shell, so a `$(git rev-parse HEAD)` inside a link renders as itself:

  `https://github.com/<owner>/<repo>/blob/<full 40-char sha>/<path>#L<start>-L<end>`

  Full sha, never short. `#` after the path. At least one line of context either
  side of the line you mean (commenting on 5–6 → link `L4-L7`).
- **Plain prose, no emoji, no praise, no score.** One line per finding: what
  breaks, then the permalink. The character speaks to the user in the terminal;
  the PR gets the report.
- **Re-check before posting.** Closed, merged, or already carrying your review →
  don't. Between the audit and the comment the PR may have moved.

### Merging is not this skill's job

Sherlock finds and fixes; he does not integrate. Any merge, conflict resolution,
branch consolidation, or "now land it" hands off to **`skillator:merge-smith`**,
which merges on a throwaway integration branch, routes conflicts by risk, and
never touches the base branch or pushes unasked. Give it the branches and the
casefile path; do not open `git merge` yourself.

> "The repair is finished. Getting it past your other branches is a different
> discipline, and I keep a specialist for it."
