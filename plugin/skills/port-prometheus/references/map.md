# Map — upstream rule → skillator landing

## Pick the landing skill

| Upstream kind | Usually lands in |
|---|---|
| UI / design rules | `design-arwen` |
| Coding restraint / review | `code-yoda` |
| Skill authoring / evals | `skill-prometheus` |
| Practice / task loop / superpowers fork | `practice/`, `tasks-sentinels` |
| Whole app clone playbook | `clone-odo` |
| New domain with no home | New `plugin/skills/<purpose-name>/` after owner sign-off |

One upstream name maps to **one** primary skill manifest (`skills/<skill>/UPSTREAM.md`).
Split rows only when the same repo feeds unrelated skills with disjoint watched paths.

## Verdict table (required before edit)

For each hunk in a watched path:

| Upstream change | Verdict | Local file / section | Notes |
|---|---|---|---|
| (quote or summarize) | adopt / adapt / reject / already held / retarget / unchanged | `skills/...` or `practice/...` | Why |

Templates: `docs/plans/F23-upstream/*.md`, design-arwen absorb sections in
`skills/design-arwen/UPSTREAM.md`.

## Rules

- **Mechanical only upstream** (version bump, CLI rename with no rule change) →
  `unchanged` verdict; bump absorbed commit only.
- **Another skill owns it** → `reject` with the owning skill named; do not duplicate.
- **Category default arwen refuses** → `reject` with the design-arwen rationale.
- **Path moved upstream** → `retarget` watched paths in the manifest; treat content
  delta as a normal absorb.

Next: [licence.md](licence.md) before copying files.