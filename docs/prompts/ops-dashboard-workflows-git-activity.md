# Ops Board: Git activity in Dashboard and Workflows

Improve both the Claude pane and standalone terminal Ops Board. Preserve existing Git safety checks and keyboard/pointer parity.

## Goal

Make commits by other contributors and changes to the current branch visible without opening Explorer. Put commit history and related actions in Workflows, alongside runs, rather than duplicating them across tabs. A commit in this checkout and a commit pushed from a different clone are different events: the former changes local HEAD, the latter becomes visible only after fetch.

## Behavior

1. **Dashboard Git summary.** Show the active repository and branch with separate counts: `↑ N local` (commits on HEAD not on its upstream) and `↓ N incoming` (commits on the upstream not on HEAD). Also show a small **New local commits** indicator when HEAD advances since the board last saw it, even if those commits were already pushed and `↑` is zero. Dirty, uncommitted files are a separate indicator and never inflate a commit count. Each count/indicator opens Workflows → Commits with the matching list selected.
2. **Freshness and external changes.** When another person or process commits to this checkout or changes its checked-out branch, refresh its branch label, local history, counts, and new-activity indicator while the board is open or when it is reopened/refocused. A push from another clone is visible as incoming only after this checkout fetches. An explicit **Fetch** action uses the existing Git confirmation/error path; offer opt-in background fetch (off by default) for VS Code-like remote updates. Never silently pull, merge, reset, or switch branches. Label incoming counts as based on the *last fetch*, with its time when known; show “No upstream” or “Not checked” instead of a misleading zero.
3. **Workflows owns Commits.** Move Explorer’s local and incoming commit lists, per-commit file details, ahead/behind context, and commit-related actions into a collapsible **Commits** section in Workflows. Keep Explorer’s file tree, staging, and non-commit views. Reuse the existing Git model and confirmation gates, including exact command previews and refusal on unsafe actions; do not fork a second implementation.
4. **Runs and actions.** The **Runs** heading must have a visible expand/collapse affordance even when its body says **No runs**; collapsing it hides that empty state just as it hides run rows. Make **Engage**, Start, Rerun, Push Pending, and other run actions visually grouped and contextual to the selected run. Hide or disable unavailable actions with a short reason, rather than drawing buttons that do nothing. Preserve confirm/cancel, focus, keyboard shortcuts, and the distinction between runs and commit actions.
5. **Responsive presentation.** The Dashboard summary and Workflows sections must remain readable at 40, 60, 80, and 120 terminal columns and in the pane. Use a compact, consistent visual hierarchy; avoid wrapping a single action into an ambiguous control.

## Acceptance tests

- A commit made by a second local process appears without a manual Explorer visit. If it is immediately pushed, `↑` can be zero but **New local commits** still appears. Switching/advancing the checked-out branch externally updates the branch label and commit list.
- After an explicit fetch, or after opt-in background fetch, an incoming remote commit increments `↓` without changing the working tree; an unpushed local commit increments `↑`; diverged branches can show both counts.
- No upstream, offline/fetch failure, and stale remote-tracking data are identified honestly. With auto-fetch off, opening the board performs no network or mutating Git command.
- Clicking either Dashboard count opens the matching Workflows commit list; expanding a commit still shows its changed files, and existing confirm/cancel Git actions still work.
- Runs, Workflows, Agents, and Commits collapse independently, including a zero-run state. Engage and other run controls work by mouse and keyboard at the narrowest supported width.
- Add model, pane, and standalone tests for the above, including external local commits, fetch refresh, errors, and the width matrix. No regression in Explorer’s remaining file navigation or Git safety gates.
