---
name: port-prometheus
description: >-
  Use when absorbing an external skill or rule repo into skillator, mapping
  upstream changes into an existing skill, triaging licence before copying
  files, drafting or bumping a UPSTREAM.md row, or when the user says "port
  upstream", "absorb into skillator", "licence triage", or "upstream drift
  watch" for a new absorption. NOT for sweeping every manifest at once
  (skillator-sync), design-only work (design-arwen), or inventing a skill with
  no external source (skill-prometheus).
---

# port-prometheus — the porting machine

Landscape Top 10 #5 (`absorb-rogue` in the plan; this skill is
`port-prometheus`). Every engineering port in the landscape plan runs through
one procedure: **pack → map → licence triage → port → UPSTREAM.md row → watch
drift**.

`practice/scripts/upstream-check.{sh,ps1}` stays the single checker. This skill
does not fork it. Per-skill manifests (`skills/<name>/UPSTREAM.md`,
`practice/UPSTREAM.md`) stay the source of truth; `upstream-check` only detects
drift.

## When to load depth

| Step or question | Load |
|---|---|
| Pack or grep an upstream tree without cloning the whole repo | [references/pack.md](references/pack.md) |
| Which skillator skill owns each upstream rule | [references/map.md](references/map.md) |
| SPDX, attribution, Apache 4(b), copyleft stops | [references/licence.md](references/licence.md) |
| Row shape, absorbed commit, watched paths | [references/upstream-row.md](references/upstream-row.md) |
| After the port — `unchanged` / `changed` / daily stamp | [references/watch.md](references/watch.md) |

## 1. Pack

Produce a searchable snapshot of only the upstream paths you will read. No full
history dump. See `references/pack.md` for repomix-style packing and
in-pack grep.

## 2. Map

For each changed rule or file in the pack, record a verdict (`adopt`, `adapt`,
`reject`, `already held`, `retarget`) and the **one** local skill plus file or
section it lands in — or why it does not land. Use the F23 / design-arwen absorb
tables as the template (`references/map.md`).

## 3. Licence triage

Before copying bytes, read the upstream licence and the landscape plan's
verdict. Stop on copyleft or unknown licence until the owner rules. Record
attribution and §4(b) modifications where Apache-derived content is adapted
(`references/licence.md`).

## 4. Port

Edit in skillator's voice: `SKILL.md` within budget, depth in `references/`,
scripts only when execution beats prose. Run the target skill's checks. When a
**new behavioural rule** lands, run RED then GREEN with `skill-prometheus`
(design-arwen absorb pattern).

## 5. UPSTREAM.md row

Bump or add a row under `## Upstreams` in the **target skill's** manifest (or
`practice/UPSTREAM.md` for process forks). Set absorbed commit (full SHA),
absorbed date, watched paths, and the sections column. Shape must stay parseable
by `upstream-check` (`references/upstream-row.md`).

## 6. Watch

Rerun the checker for that manifest until the row prints `unchanged`:

- Unix: `sh plugin/practice/scripts/upstream-check.sh <path-to-UPSTREAM.md>`
- Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File plugin/practice/scripts/upstream-check.ps1 <path-to-UPSTREAM.md>`

For ongoing drift after arming, see `skillator:grayskull-power` and
`references/watch.md`. Changed rows become absorb tickets; the checker never
edits skills.

## Dry-run planner (fixture / smoke)

Validate a port plan without network or writes:

```text
node plugin/skills/port-prometheus/scripts/port-plan.mjs --dry-run plugin/skills/port-prometheus/tests/fixtures/sample-port.json
```

Exit `0` when the fixture passes licence triage and mapping gates; prints a
draft upstream row on stdout. Windows: `scripts/port-plan.ps1` with the same
args.

## Related

- `practice/scripts/upstream-check.{sh,ps1}` — shared drift detector (do not break callers)
- `skillator:skillator-sync` — sweep many manifests after ports land
- `skillator:skill-prometheus` — RED/GREEN when behaviour changes
- `docs/plans/skill-landscape-2026-12-17.md` — Top 10 #5 source