---
name: audit-sherlock
description: >-
  Use when the user says "sherlock", "audit the app", "review everything",
  "find what's broken", "full code review", "what's wrong with this codebase",
  "check the whole thing", "sherlock #482", wants a full-system or ticket-aware
  audit, or is preparing for a release or handover. Use `/code-review` for
  a staged diff, `/security-review` for a security-only review, and
  `skillator:merge-smith` for merging or conflict resolution.
---

# audit-sherlock — the whole application, under a lens

The naked eye reads a file and sees what it *meant*. This skill reads it for
what it *does*. Investigators find; the detective verifies; Opus fixes.

Phases in order. Never skip to phase 3.

1. **Investigate** — map the system, trace ticket promises and examine paths nobody filed.
2. **Deduce** — deduplicate, verify, rank and render the casefile.
3. **Solve** — report the results and ask which repairs the owner wants.
4. **Report to the PR** — only if the scene was a PR, only on a yes.

Merging is out of scope throughout: that is `skillator:merge-smith`.

### Invocation

These are arguments to the **skill**. Accept equivalent plain language.

| Request | Scope and action |
|---|---|
| `sherlock --full-system max` or “Sherlock, full system, max” | Inventory the repository, then run all applicable code and lifecycle dimensions across it. |
| `sherlock --full-system max --audit-only` | Produce the complete casefile and match existing tickets. Leave proposed new tickets in the report and skip the repair question. |
| `sherlock --full-system max just the API` | Apply the full lifecycle review to the API, its callers and dependencies. Mark the rest out of scope. |
| `sherlock #482 --full-system max --audit-only` | Follow the PR's changes across the system. Attribute each finding to the diff and produce local reports. |

Without a named PR or slice the scope is the whole repository. Depth changes
the breadth of inspection. It never lowers the confidence threshold.
`--audit-only` leaves source, ticket boards and external services untouched
and ends after reporting. A local casefile is still a requested output.
## Reference index

Load the reference that matches the task. Frontmatter `description` triggers this skill; depth lives in the files below.

| Topic | Read |
|---|---|
| Phase 0 — the scene | [references/phase-0-the-scene.md](references/phase-0-the-scene.md) |
| Phase 1 — dispatch the investigators | [references/phase-1-dispatch-the-investigators.md](references/phase-1-dispatch-the-investigators.md) |
| Phase 2 — deduction | [references/phase-2-deduction.md](references/phase-2-deduction.md) |
| Phase 3 — solve it | [references/phase-3-solve-it.md](references/phase-3-solve-it.md) |
| Phase 4 — the PR, if there is one | [references/phase-4-the-pr-if-there-is-one.md](references/phase-4-the-pr-if-there-is-one.md) |
| The voice | [references/the-voice.md](references/the-voice.md) |
| Rules that don't bend | [references/rules-that-dont-bend.md](references/rules-that-dont-bend.md) |
| CI supply chain | [references/ci-supply-chain.md](references/ci-supply-chain.md) |
| SSRF / egress guard | [references/ssrf-egress-guard.md](references/ssrf-egress-guard.md) |
| Listener bind + token | [references/listener-bind-guard.md](references/listener-bind-guard.md) |
