## 7. Structure and token cost

```
skills/<name>/
  SKILL.md            frontmatter (name, description) + the body
  references/*.md     depth loaded on demand, not up front
  scripts/*           anything better executed than described
```

Only `name` and `description` are portable frontmatter — see `PLATFORMS.md`.
Anything else is dropped where unsupported, so it can never be load-bearing.

**Token budget — by what loads unconditionally, not by a flat cap.**

| What | Budget | Why |
|---|---|---|
| `description:` | ~80 words | Injected into the system prompt for *every* skill on disk, every turn. This is the expensive one. |
| Always-on files (`CLAUDE.md`, `AGENTS.md`, an activation block) | under 200 | Re-read every turn, forever |
| A router or session-opening skill | under 800 | Loaded once per session, but every session |
| An on-demand skill body | no hard cap — but depth belongs in `references/` | Paid once, inside the task that needed it |

A flat "under 500 words" figure travels around skill-writing advice and does not
survive contact with a real repo: every skill in skillator is over it, and
trimming an `audit-sherlock` down to 500 would delete the thing that makes it
work. The real question is *how often does this get loaded when it isn't
needed* — a description is read constantly, a body only when the router already
decided it was relevant.

Over the budget that applies to you → move depth into `references/`, point at
`--help` instead of documenting flags, cross-reference instead of restating, cut
the second example of the same pattern. `wc -w skills/*/SKILL.md | sort -rn`
shows where you sit against the rest of the repo, which is a better signal than
an absolute number.

The split is: **SKILL.md is the laws, `references/` is the mechanics.**
`PRACTICE.md` and its `practice/` directory are that pattern at repo scale.

**A rule several skills enforce lives once**, at the repo-root `references/` beside
`PRACTICE.md` and `PLATFORMS.md` — `references/anti-slop.md`, the shared design floor,
is the model. A skill that produces or signs off UI *cites* it, with both install
paths (`../references/anti-slop.md` first, the `install.sh` layout; then
`../../references/anti-slop.md`, git checkout or plugin cache; one level deeper from
the skill's own `references/*.md`; neither resolves → say so in one line) and adds only
its own exemptions. A ban restated in a second skill is a ban that drifts.

---
