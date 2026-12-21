## 1b. Naming — a character, and the job

Skillator skills are named **`purpose-name`**, purpose **always** first. The
purpose is the job in one or two plain words; the name is drawn from fantasy or
science fiction and may be a **character, artefact, concept, place or weapon**.

When no character fits the job cleanly, the artefact or the concept usually
does, and is often sharper: `watch-rampancy` (an AI counting down its own
remaining life) says more about a usage watcher than any character would, and
`watch-palantir` beats naming whoever happened to look into it.

| Skill | Reads as |
|---|---|
| `design-arwen` | the job, then who does it |
| `audit-sherlock` | " |
| `relay-morpheus` | carries the message through, whatever happens to the carrier |
| `tasks-sentinels` | many units, one job each |
| `watch-cortana` | rampancy: an AI that knows it is running out of time |

**Purpose first, without exception.** An agent scanning a list of twenty skills
matches on the first token, so every skill doing the same kind of work has to
sort together - `handoff-`, `merge-`, `build-`, `spec-`, `tui-`. A name-first
spelling scatters them, and the character is the half carrying no information
about when to load the skill. An earlier version of this section allowed either
order; that was wrong for exactly this reason and is withdrawn.

**Exceptions are recorded, never inferred.** Two names in this library do not
follow the rule — `grayskull-power` (it is the invocation) and `deploy-niyoj`.
They are listed here so a reader meeting
one of them cannot conclude the convention is optional. Adding a third needs
the same kind of reason, written down.

The name has to earn it — pick one whose *defining trait is the job*, not one
that merely sounds good. `watch-cortana` is right for a usage watcher because
rampancy is an AI counting down its own remaining life; it would be wrong for a
linter. A name that needs a sentence of explanation before the joke lands is
the wrong name.

**One origin per family.** Skills that are one job in several parts take their
names from one story — `handoff-cortana` / `resume-cortana` / `watch-cortana`,
or `mergeprep-oracle` / `merge-smith` / `relay-morpheus` / `tasks-sentinels`.
That is worth more than one-character-one-skill: the shared origin says *these
belong together* in the one place an agent looks first.

**The purpose half is not decoration.** The description does the triggering
(§2), but the name is read first, and `arwen` alone says nothing about UI.
Both halves, always.

Renaming an existing skill is a breaking change: the directory, the `name:`
frontmatter, every `skillator:<name>` reference, the `scenario-<skill>.txt` and
`green-<skill>.txt` baselines, and the plugin version. Fixture names in
`practice/scripts/baseline-harness.sh` do **not** follow — they name a fixture,
not a skill, and the recorded verdicts cite them by their old names.
Use `practice/scripts/rename-skill.py <old> <new> [--dry-run]` for the
mechanical pass — it exits non-zero and lists what's left (headings, bare
cross-references) for the manual pass; `--selftest` proves its guards.
