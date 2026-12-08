# F261 execution ledger

- 2026-12-08 — Ticket F261 claimed by cx-g82p; branch `feat/ops-git-activity` from main at `7276ea3`. Existing untracked work outside this ticket is untouched.
- 2026-12-08 — Core design written and self-reviewed; `GitActivity` reduced to checkout identity/notice/fetch metadata so the existing `Explorer` remains the only owner of commits, upstream counts and worktree rows.
- 2026-12-08 — Pane and terminal UI passes prepared variants A/B. Owner approved **B: Git inside Health** for both surfaces; cost is lower Git prominence, mitigated by explicit subsection and count links. Other decisions in the design remain binding.
- 2026-12-08 — Pre-change baseline: terminal Explorer/viewport tests 120 passed, 0 failed; `claude plugin test plugin/mods/ops-board` 631 passed, 0 failed. No product-code edits yet.
- Ruling: execute four tasks sequentially with a fresh implementer per task, because the shared model and UI files overlap. Parent owns staging, review and commits; no real remote Git operations in tests.
