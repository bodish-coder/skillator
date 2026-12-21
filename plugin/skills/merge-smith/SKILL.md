---
name: merge-smith
description: >-
  Use when the user wants to combine/consolidate several GitHub branches into
  one integration branch, merge a feature branch into a base (main/develop),
  or reconcile divergent branches that touched the same code — and wants
  conflicts handled intelligently rather than by hand. The merge direction
  (`<source>` INTO `<destination>`) is confirmed before anything is touched;
  the base branch is never touched directly and nothing is pushed without
  explicit approval. NOT for a single trivial fast-forward, or non-git tasks.
---

# merge-smith — analyse branches, merge by risk

Agents do the reading and the routing; **git does the merging on a throwaway
integration branch**, so nothing is risked. The base branch (main/develop) is
never modified directly and nothing leaves the machine without an explicit yes.

**Model tiers (best model where being wrong is expensive, cheap everywhere
else):** branch **analysis → Sonnet**, **conflict classification, per hunk →
Opus**, **trivial hunk auto-resolve → Sonnet**, **semantic resolution proposed →
Fable** (plus a second Fable review where Phase 3 requires one), **approved text
applied → the main session**, **verification failures and rework → Opus**,
**an unexplained reconcile failure diagnosed → Fable**. Dispatch via the Agent
tool with the matching `model` override; payloads, return formats and timeouts:
[references/conflict-routing.md](references/conflict-routing.md).

Same split the rest of skillator uses — **Fable decides, Opus builds.** A bad
semantic merge is the worst failure this skill has: it exits 0, the tests pass,
and a change quietly disappears until production. *Deciding* what the merged hunk
should say is judgement, not lookup, so it goes to the strongest model
(`model: "fable"`; on another host, its top reasoning tier per §Other hosts).
*Pasting in* the approved text is not work for a fresh agent: the main session
already holds the hunk, the proposal and the approval. *Fixing* whatever
verification then catches is implementation — Opus's job, and handing it to the
deep tier is both worse and dearer.

**Neither tier touches the mechanical majority.** Fable sees only the semantic
conflict hunks — typically a handful, not the merge. Opus sees only the
classification and a failing check. Enumerating branches, regenerating a lockfile
and re-running a green suite stay on Sonnet.

**The aim:** the source's work arrives in the destination, and the destination
is not disturbed on the way in. Both halves are *verified* in Phase 4 — a merge
that lands the feature while silently reverting base's newer work is a failed
merge that reports success.

**Vocabulary, shared with `mergeprep-oracle`:** the **source** is the branch being
merged, the **destination** (`<base>`) is what it merges into. Same words, same
`apply --reverse --check` reconcile, same rule that a non-zero exit is evidence.

**Mechanism:** local git for all merge/conflict work; `gh` for PR context (titles,
descriptions, review/check state) and the optional final PR. If `gh` isn't
authenticated, fall back to pure git and say so.

---
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| Phase 0 — Orient & confirm | [references/phase-0-orient-confirm.md](references/phase-0-orient-confirm.md) |
| Malicious-PR gate (Phase 0) | [references/malicious-pr-gate.md](references/malicious-pr-gate.md) |
| Phase 1 — Analyse the branches (Sonnet, in parallel) | [references/phase-1-analyse-the-branches-sonnet-in-parallel.md](references/phase-1-analyse-the-branches-sonnet-in-parallel.md) |
| Phase 2 — Set up the integration branch | [references/phase-2-set-up-the-integration-branch.md](references/phase-2-set-up-the-integration-branch.md) |
| Phase 3 — Merge by risk | [references/phase-3-merge-by-risk.md](references/phase-3-merge-by-risk.md) |
| Phase 4 — Verify (ask at run time) | [references/phase-4-verify-ask-at-run-time.md](references/phase-4-verify-ask-at-run-time.md) |
| Phase 5 — End state (ask at run time) | [references/phase-5-end-state-ask-at-run-time.md](references/phase-5-end-state-ask-at-run-time.md) |
| Rules | [references/rules.md](references/rules.md) |
| Other hosts | [references/other-hosts.md](references/other-hosts.md) |
