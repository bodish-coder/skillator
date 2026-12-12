---
name: snap-thanos
description: >-
  Use when the user says "snap", "thanos", "snap-thanos", "clean up the repo",
  "what can I delete", "free up space", "disk bloat", "stale worktrees",
  "old branches piling up", "leftover test output", "the repo is huge", or a
  checkout is full of untracked scratch, caches, build output or worktrees
  nobody uses. NOT for code bloat or over-engineering (`code-yoda`), NOT for
  rewriting git history, gc, remote branches or caches outside the repo.
---

# snap-thanos — gather the stones, then snap only what was approved

**First line of your reply on invoke, before any tool call, verbatim:**

```markdown
## 🟣 Perfectly balanced, as all things should be. Gathering the stones.
```

The film's snap was random and took half. This one is neither: it removes
exactly the items the owner approved, by id, and nothing else. The script does
every deletion; you never type `rm`, `git worktree remove` or `git branch -d`
yourself.

`<skill>` below is this skill's directory. Windows without Git Bash: run the
`.ps1` twin — `powershell -NoProfile -ExecutionPolicy Bypass -File
<skill>/scripts/snap.ps1 <mode> ...` — same arguments, same output.

## 1. Scan (read-only)

```sh
sh <skill>/scripts/snap.sh scan            # --days N: stale-worktree threshold (default 14)
```

One tab-separated line per item, then a `TOTAL` line per rating:

```
ID  category  rating  bytes  age  path  reason
```

Categories: `worktrees` (w), `branches` (b), `scratch` (s), `builds` (d),
`big` (g). Ratings: `safe` (regenerable or already merged), `review` (the
owner decides item by item), `keep` (referenced by an open ticket or a run
file, or locked — never removed). The `keep` rule covers every category: a
worktree path, branch name, file or directory (as the scan prints it; scratch
also by its bare file name) named as a whole word in an open `TICKETS.md` row
or a `.skillator/run*.md` is `keep`.
A detached worktree whose commits no branch holds, and a build-named directory
(`dist/`, `out/` ...) that is untracked but not ignored, are `review`, never
`safe`. The scan also writes
`.skillator/snap-last.tsv`, which is what `apply` resolves ids against. It
changes nothing else.

The never-list is hard-coded in the script and is not yours to widen or narrow:
tracked files, `.git/`, `TICKETS*.md`, `.skillator/run*.md`, `team.md`,
`sessions/`, `grayskull.md`, `tiers.local.md`, `priority-rules.md`,
`docs/handoffs/`, `docs/sessions/`, `.env*`, `.claude/`, the main worktree, and
any directory holding a `.env*`, a `.git` or a ticket board.

## 2. Report, then ask once

Show the scan grouped by category: a heading per category with its item count
and human-readable total (bytes → KB/MB/GB), then a row per item —
id, rating, size, age, path, reason. Close with the three totals. Empty scan?
Say "Nothing to snap — the repo is already balanced." and stop.

Then **one** question (AskUserQuestion where the host has it, otherwise one
plain question), with these options:

1. **Snap all safe** — `apply safe`
2. **Pick** — the owner names categories (`scratch`, `builds` ...) and/or ids;
   a category takes only its `safe` items, a `review` item goes only by its id
3. **Report only** — stop here; nothing is removed

A `keep` item is never offered. Silence, "later" or an unclear answer is
**Report only**.

## 3. Apply — the snap

```sh
sh <skill>/scripts/snap.sh apply safe            # or: apply scratch builds s3 w2
```

Pass exactly what the owner chose — never add ids, never turn a category into
its review items. The script re-scans and acts only on items whose category,
path, rating and size still match the recorded scan; anything changed is
`refused ... changed since scan` — re-run the scan and ask again, do not retry
blindly. It removes worktrees with `git worktree remove` (no force: a dirty one
fails and stays; one holding ignored `.env*` files is rated `review`, since the
remove would delete them silently), branches with `git branch -d` (never `-D`), files and
directories by path. It prints `snapped`/`refused`/`failed` lines and a
`FREED <bytes>` total, and exits non-zero if anything was refused or failed.

Never work around a refusal or a failure: no `--force`, no `-D`, no hand-typed
delete. Report it with the script's reason.

## 4. Read back

Run `scan` again and report: what was snapped, bytes freed (human-readable),
what was refused or failed and why, and what is left by rating. With
`--report` from the owner, also write that read-back to
`.skillator/snap-<YYYY-MM-DD>.md`.

## Voice

Light, optional, one line at most per reply — "The hardest choices require the
strongest wills." before the question; "I am inevitable." is reserved for the
read-back after a clean apply. Never let the voice replace a number.

## Selftest

`sh <skill>/scripts/snap.sh selftest` (and the `.ps1` twin) builds a throwaway
repo with every category, a dirty and a locked worktree and protected files,
and asserts the ratings and that `apply` never touches protected, keep, dirty
or changed items. With PowerShell present the sh selftest also checks that both
twins print the same scan.
